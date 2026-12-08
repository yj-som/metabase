(ns metabase-enterprise.metabot.doctor.tools.common
  "What all doctor tools share. The doctor's tools are read-only. Each namespace under `doctor.tools` holds the tools
  of one area of the instance, for example `instance`, `warehouse` and `notification`. The doctor gets one tool more
  for each problem that it learns to diagnose.

  Each tool requires `agent:doctor:read`. No Metabot permission grants this scope, so only a superuser, whose scope set
  is unrestricted, gets these tools. The profile also refuses other users, but the scope keeps the tools closed if a
  different profile lists one of them.

  The tools read instance state only through the `:api` functions of the modules that own it (for example
  `premium-features`), never through app-DB queries of their own, so the rules of that state stay in its module.

  Everything a tool returns goes to the AI provider and into the saved conversation. So an output never holds a
  secret that a tool reads, and it holds a setting value only when its area names that setting. A log line from
  `read_logs` can quote a setting value, for example the host of a failed SMTP or LDAP test. [[tool-output]] puts the
  whole text through [[redact/redact]], which does not change the text yet. A tool that knows configured secrets an
  error can quote replaces them with [[redactor]] first."
  (:require
   [clojure.string :as str]
   [java-time.api :as t]
   [metabase-enterprise.metabot.doctor.redact :as redact]
   [metabase.api-scope.core :as api-scope]
   [metabase.util :as u]
   [metabase.util.i18n :refer [deferred-tru]]
   [metabase.util.malli :as mu]
   [metabase.util.malli.schema :as ms]
   [metabase.util.string :as u.str])
  (:import
   (java.util.regex Pattern)))

(set! *warn-on-reflection* true)

(api-scope/defscope agent-doctor-read "agent:doctor:read"
  (deferred-tru "Read the health of this Metabase instance"))

(mu/defn tool-output :- [:map {:closed true} [:output :string]]
  "The result of a doctor tool, with `text` as its output. It redacts the whole text, so a field that a tool adds is
  redacted too. Each tool returns its result through this function."
  [text :- :string]
  {:output (redact/redact text)})

(def ^:private max-error-length
  "The longest error text that a doctor tool shows for one task, send, connection test or query run."
  500)

(mu/defn error-text :- :string
  "`error` as one line of at most [[max-error-length]] characters. It joins the lines of a multi-line driver error, so
  the error stays on its line of the output, and it ends a shortened error with `...`. It does not remove secrets."
  [error :- [:maybe :string]]
  (u.str/elide (str/trim (str/replace (str error) #"\s+" " ")) max-error-length))

(mu/defn label :- :string
  "The name and the id of a database, a table or a question, as a tool shows it."
  [{:keys [id name]} :- [:map [:id pos-int?] [:name :string]]]
  (str name " (id " id ")"))

(mu/defn format-time :- :string
  "`time` to the second, or `not yet` when it is nil."
  [time :- [:maybe ms/TemporalInstant]]
  (if time
    (str (t/truncate-to (t/offset-date-time time) :seconds))
    "not yet"))

(def ^:private min-cut-length
  "The shortest start of a value that [[redactor]] replaces at the end of a cut text. A shorter start also
  matches the end of many texts that do not quote the value."
  4)

(defn- cut-start-pattern
  "A pattern of the starts of `value`, from [[min-cut-length]] characters to all characters but one, at the end of a
  text that ends with `...`. It is nil when `value` is too short."
  [value]
  (when (> (count value) min-cut-length)
    (Pattern/compile (str "(?:" (str/join "|" (for [n (range (dec (count value)) (dec min-cut-length) -1)]
                                                 (Pattern/quote (subs value 0 n))))
                          ")(?=\\.\\.\\.$)")
                     Pattern/CASE_INSENSITIVE)))

(mu/defn redactor :- ifn?
  "A function that gives a text with each match of the `values` replaced with `[redacted]`. It compiles the patterns
  once, so a tool that redacts many texts with the same values calls it once. It trims each value and skips nil and
  blank values. A match ignores case and can be a part of a word, so a short value also changes the words that hold it.
  It replaces all values in one pass, the longest first at each place, so a host does not break up the URL that holds
  it and no value matches inside an earlier `[redacted]`.

  When a text ends with `...`, as a text that [[u.str/elide]] cut does, it also replaces the start of a value at that
  end, from [[min-cut-length]] characters on."
  [values :- [:maybe [:sequential [:maybe :string]]]]
  (let [values (->> values (keep u/trimmed-string) distinct (sort-by count >))]
    (if (empty? values)
      identity
      (let [whole (Pattern/compile (str/join "|" (map #(Pattern/quote %) values)) Pattern/CASE_INSENSITIVE)
            cuts  (vec (keep cut-start-pattern values))]
        (fn [text]
          (let [text (str/replace text whole "[redacted]")]
            (if (str/ends-with? text "...")
              (reduce #(str/replace-first %1 %2 "[redacted]") text cuts)
              text)))))))
