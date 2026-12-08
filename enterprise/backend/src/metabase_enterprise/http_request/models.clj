(ns metabase-enterprise.http-request.models
  "The HttpRequestSecret model, a named secret that HTTP requests send only to its allowed hosts, whose value only
  [[metabase-enterprise.http-request.core/secret-values]] reads; and the HttpRequestVariable model, a named value that
  HTTP requests can use anywhere, such as the base URL of a service, readable and bound to no host."
  (:require
   [metabase-enterprise.http-request.db :as http-request.db]
   [metabase-enterprise.http-request.schema :as http-request.schema]
   [metabase.app-db.copy-spec :as app-db-copy]
   [metabase.app-db.core :as app-db]
   [metabase.dependencies.core :as dependencies]
   [metabase.events.core :as events]
   [metabase.models.interface :as mi]
   [metabase.util :as u]
   [metabase.util.i18n :refer [tru]]
   [metabase.util.malli :as mu]
   [metabase.util.malli.schema :as ms]
   [methodical.core :as methodical]
   [toucan2.core :as t2]
   [toucan2.tools.default-fields :as t2.default-fields]))

(set! *warn-on-reflection* true)

;;; --------------------------------------------------- Definition ---------------------------------------------------

(methodical/defmethod t2/table-name :model/HttpRequestSecret [_model] :http_request_secret)

(methodical/defmethod t2/table-name :model/HttpRequestVariable [_model] :http_request_variable)

(doseq [model [:model/HttpRequestSecret :model/HttpRequestVariable]]
  (doto model
    (derive :metabase/model)
    (derive :hook/timestamped?)
    (derive ::mi/read-policy.superuser)
    (derive ::mi/write-policy.superuser)))

(events/derive! ::event :metabase/event)
(doseq [topic [:event/http-request-secret-create :event/http-request-secret-update :event/http-request-secret-delete
               :event/http-request-variable-create :event/http-request-variable-update
               :event/http-request-variable-delete]]
  (events/derive! topic ::event))

(defn- normalize-origins
  "`origins` lower-cased, each once, in order."
  [origins]
  (into [] (comp (map u/lower-case-en) (distinct)) origins))

(t2/deftransforms :model/HttpRequestSecret
  {:value         (mi/transform-encrypted-text "http_request_secret.value")
   :allowed_hosts {:in  (comp mi/json-in normalize-origins)
                   :out mi/json-out-without-keywordization}})

(t2.default-fields/define-default-fields :model/HttpRequestSecret
  [:id :name :allowed_hosts :creator_id :created_at :updated_at])

;;; ---------------------------------------------------- Writes ------------------------------------------------------

(defn- check-names
  "Throw a 400 unless, ignoring case, no two of `rows` give the same name and no other stored row of `model` has a name
  one of them gives."
  [model rows]
  (when-let [taken (mi/taken-name-ignoring-case rows #(http-request.db/named-ignoring-case model %))]
    (throw (ex-info (case model
                      :model/HttpRequestSecret   (tru "A secret named {0} already exists." taken)
                      :model/HttpRequestVariable (tru "A variable named {0} already exists." taken))
                    {:status-code 400 :name taken}))))

(defn- check-allowed-hosts-changes
  "Throw a 400 unless each of `updates` that changes the allowed hosts of a secret of `id->stored` gives its value too,
  so that no stored value can be sent to a new host by someone who does not know it."
  [updates id->stored]
  (when (some (fn [{:keys [id allowed_hosts] :as update}]
                (when-let [stored (id->stored id)]
                  (and allowed_hosts
                       (not (contains? update :value))
                       (not= (set (normalize-origins allowed_hosts)) (set (:allowed_hosts stored))))))
              updates)
    (throw (ex-info (tru "Changing the allowed hosts of a secret requires its value.") {:status-code 400}))))

(mu/defn create-http-request-secrets! :- [:sequential ::http-request.schema/secret]
  "Insert the HttpRequestSecret `rows`, publishing their create event, and return them, without their values, in the
  order of `rows`."
  [rows :- [:sequential ::http-request.schema/secret.create]]
  (app-db/create-batched! :model/HttpRequestSecret rows
                          {:before-create #(check-names :model/HttpRequestSecret %)
                           :after-create  #(events/publish-event! :event/http-request-secret-create
                                                                  (events/create-event %))}))

(mu/defn update-http-request-secrets! :- :nil
  "Apply `updates`, each the `:id` of an HttpRequestSecret with the columns to change, publishing their update event.
  An update that changes the allowed hosts of a secret gives its value too."
  [updates :- [:sequential ::http-request.schema/secret.update]]
  (app-db/update-batched! :model/HttpRequestSecret updates
                          {:before-update (fn [updates id->stored]
                                            (check-names :model/HttpRequestSecret updates)
                                            (check-allowed-hosts-changes updates id->stored))
                           ;; the rows as read again, which hold no value, so that the event never carries one
                           :reread?       true
                           :after-update  (fn [updates id->stored id->updated]
                                            (events/publish-event! :event/http-request-secret-update
                                                                   (events/update-event id->stored updates
                                                                                        {:objects id->updated})))}))

(mu/defn delete-http-request-secrets! :- :nil
  "Delete the HttpRequestSecrets with `ids`, publishing their delete event."
  [ids :- [:sequential ms/PositiveInt]]
  (app-db/delete-batched! :model/HttpRequestSecret ids
                          {:before-delete #(events/publish-event! :event/http-request-secret-delete
                                                                  (events/delete-event %))}))

(mu/defn create-http-request-variables! :- [:sequential ::http-request.schema/variable]
  "Insert the HttpRequestVariable `rows`, publishing their create event, and return them in the order of `rows`."
  [rows :- [:sequential ::http-request.schema/variable.create]]
  (app-db/create-batched! :model/HttpRequestVariable rows
                          {:before-create #(check-names :model/HttpRequestVariable %)
                           :after-create  #(events/publish-event! :event/http-request-variable-create
                                                                  (events/create-event %))}))

(mu/defn update-http-request-variables! :- :nil
  "Apply `updates`, each the `:id` of an HttpRequestVariable with the columns to change, publishing their update
  event."
  [updates :- [:sequential ::http-request.schema/variable.update]]
  (app-db/update-batched! :model/HttpRequestVariable updates
                          {:before-update (fn [updates _id->stored] (check-names :model/HttpRequestVariable updates))
                           :after-update  (fn [updates id->stored _id->updated]
                                            (events/publish-event! :event/http-request-variable-update
                                                                   (events/update-event id->stored updates)))}))

(mu/defn delete-http-request-variables! :- :nil
  "Delete the HttpRequestVariables with `ids`, publishing their delete event."
  [ids :- [:sequential ms/PositiveInt]]
  (app-db/delete-batched! :model/HttpRequestVariable ids
                          {:before-delete #(events/publish-event! :event/http-request-variable-delete
                                                                  (events/delete-event %))}))

;;; ----------------------------------------------------- Specs ------------------------------------------------------

(defmethod app-db-copy/spec :model/HttpRequestSecret [_model]
  {:skip? false})

(defmethod app-db-copy/spec :model/HttpRequestVariable [_model]
  {:skip? false})

(defmethod dependencies/spec :model/HttpRequestSecret [_model]
  {:type  :http-action-secret
   :items (partial http-request.db/dependency-items :model/HttpRequestSecret)})

(defmethod dependencies/spec :model/HttpRequestVariable [_model]
  {:type  :http-action-variable
   :items (partial http-request.db/dependency-items :model/HttpRequestVariable)})
