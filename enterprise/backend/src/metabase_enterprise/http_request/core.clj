(ns metabase-enterprise.http-request.core
  (:require
   [metabase-enterprise.http-request.db :as http-request.db]
   [metabase-enterprise.http-request.identity]
   [metabase-enterprise.http-request.mask]
   [metabase-enterprise.http-request.render]
   [metabase-enterprise.http-request.response]
   [metabase-enterprise.http-request.send]
   [metabase-enterprise.http-request.settings]
   [metabase.util.malli :as mu]
   [metabase.util.malli.schema :as ms]
   [potemkin :as p]))

(p/import-vars
 [metabase-enterprise.http-request.identity
  identity-setup-errors
  sign-identity]
 [metabase-enterprise.http-request.mask
  mask]
 [metabase-enterprise.http-request.render
  config-value-error
  fill-config
  graphql-writes?
  host-placeholders-ok?
  literal-text
  path-parameter-names
  render-request
  request-template-errors
  template-names]
 [metabase-enterprise.http-request.response
  effective-response
  map-response
  max-retry-after-seconds]
 [metabase-enterprise.http-request.send
  allowed-origin?
  check-secret-origins!
  origin
  origin-string
  request-headers
  send!]
 [metabase-enterprise.http-request.settings
  http-request-allowed-networks
  http-request-identity-allowed-origins])

(defmulti usages
  "The names of the secrets and env values that `consumer`, the keyword of a module whose items send HTTP requests,
  uses, each with the items that use it: `{:secrets {name [{:id :name}]} :env {name [{:id :name :default?}]}}`, an env
  item's `:default` being what it falls back to while the env value isn't set. Each consumer implements it for its own
  keyword. The API lists from it the names that are used and that no row has, which can't be entities of the
  dependency graph; the items that use a stored row are its dependents there."
  {:arglists '([consumer])}
  identity)

(defn all-usages
  "What every consumer of [[usages]] answers, merged: each name with the items of every consumer that use it."
  []
  (transduce (map usages)
             (partial merge-with (partial merge-with into))
             {}
             (keys (methods usages))))

(def ^:private Names
  [:or [:set :string] [:sequential :string]])

(mu/defn secret-values :- [:map-of :string [:map {:closed true}
                                            [:value         :string]
                                            [:allowed_hosts [:sequential :string]]]]
  "The value and allowed hosts of each secret named exactly one of `names`, by name. Only the sender of HTTP requests
  reads them."
  [names :- Names]
  (let [names (set names)]
    (into {}
          (keep (fn [{secret-name :name :keys [value allowed_hosts]}]
                  (when (names secret-name)
                    [secret-name {:value value :allowed_hosts allowed_hosts}])))
          (http-request.db/secrets-with-values (vec names)))))

(mu/defn set-names :- [:map {:closed true}
                       [:secrets [:set :string]]
                       [:env     [:set :string]]]
  "Which of `names`, the names of secrets and env values as `{:secrets names :env names}`, this instance has set, in
  the same shape, matching names exactly. Reads no value, and runs one statement for each kind it is given names of."
  [{:keys [secrets env]} :- [:map {:closed true}
                             [:secrets {:optional true} Names]
                             [:env     {:optional true} Names]]]
  (let [stored (fn [names select-names]
                 (let [names (set names)]
                   (if (seq names)
                     (into #{} (filter names) (select-names (vec names)))
                     #{})))]
    {:secrets (stored secrets http-request.db/secret-names)
     :env     (stored env http-request.db/env-names)}))

(def ^:private kind-models
  {:secrets :model/HttpRequestSecret
   :env     :model/HttpRequestEnv})

(mu/defn ids-by-name :- [:map-of (into [:enum] (keys kind-models)) [:map-of :string ms/PositiveInt]]
  "The id of each secret and env value named exactly one of `names`, `{:secrets names :env names}`, by name, in the
  same shape. Runs one statement for each kind it is given names of."
  [names :- [:map {:closed true}
             [:secrets {:optional true} Names]
             [:env     {:optional true} Names]]]
  (into {}
        (map (fn [[kind kind-names]]
               [kind (into {}
                           (map (juxt :name :id))
                           (exactly-named kind-names (partial http-request.db/ids-named (kind-models kind))))]))
        names))

(mu/defn env-values :- [:map-of :string :string]
  "The value of each env value named exactly one of `names`, by name."
  [names :- Names]
  (let [names (set names)]
    (into {}
          (keep (fn [{env-name :name :keys [value]}]
                  (when (names env-name)
                    [env-name value])))
          (http-request.db/envs-with-values (vec names)))))
