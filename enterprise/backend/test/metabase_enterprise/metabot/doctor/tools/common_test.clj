(ns metabase-enterprise.metabot.doctor.tools.common-test
  (:require
   [clojure.string :as str]
   [clojure.test :refer :all]
   [metabase-enterprise.metabot.doctor.tools.common :as doctor.common]))

(deftest ^:parallel error-text-test
  (testing "a multi-line error becomes one line"
    (is (= "ERROR: relation \"x\" does not exist Hint: check it Position: 15"
           (doctor.common/error-text "ERROR: relation \"x\" does not exist\n  Hint: check it\r\n  Position: 15\n"))))
  (testing "an error over the cap is shortened and ends with ..."
    (let [out (doctor.common/error-text (apply str (repeat 600 "e")))]
      (is (= 500 (count out)))
      (is (str/ends-with? out "e..."))))
  (testing "an error at the cap is not changed"
    (let [error (apply str (repeat 500 "e"))]
      (is (= error (doctor.common/error-text error))))))

(deftest ^:parallel format-time-test
  (testing "a time is shown to the second, and nil as `not yet`"
    (is (= "2026-12-01T10:15:30Z" (doctor.common/format-time #t "2026-12-01T10:15:30.123Z")))
    (is (= "not yet" (doctor.common/format-time nil)))))

(defn- redact
  "`text` as the function of [[doctor.common/redactor]] for `values` gives it."
  [text values]
  ((doctor.common/redactor values) text))

(deftest ^:parallel redactor-test
  (testing "each value is replaced, ignoring case, the longest first"
    (is (= "connect to [redacted] at [redacted] failed"
           (redact "connect to SMTP.example.com at https://h.example.com/T0K failed"
                   ["smtp.example.com" "h.example.com" "https://h.example.com/T0K"]))))
  (testing "nil and blank values are skipped"
    (is (= "a b" (redact "a b" [nil "" "  "])))
    (is (= "a b" (redact "a b" nil)))))

(deftest ^:parallel redactor-one-pass-test
  (testing "a shorter value does not match inside an earlier [redacted]"
    (is (= "login [redacted] refused" (redact "login secret-password refused" ["secret-password" "red"]))))
  (testing "a value is trimmed, and it also matches a part of a word"
    (is (= "[redacted]istrator" (redact "administrator" [" admin "])))))

(deftest ^:parallel redactor-cut-text-test
  (testing "at the end of a text cut with `...`, the start of a value is replaced"
    (is (= "connect to [redacted]..." (redact "connect to hooks.exa..." ["hooks.example.com"]))))
  (testing "a start of fewer than 4 characters stays"
    (is (= "connect to hoo..." (redact "connect to hoo..." ["hooks.example.com"]))))
  (testing "a text that is not cut keeps the start of a value"
    (is (= "connect to hooks.exa" (redact "connect to hooks.exa" ["hooks.example.com"])))))
