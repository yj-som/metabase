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
  "Throw a 400 unless each of `updates` that changes the allowed hosts of a secret of `id->stored` that has a value
  gives its value too, so that no stored value can be sent to a new host by someone who does not know it."
  [updates id->stored]
  (when-let [host-changes (not-empty (filterv (fn [{:keys [id allowed_hosts] :as update}]
                                                (when-let [stored (id->stored id)]
                                                  (and allowed_hosts
                                                       (not (contains? update :value))
                                                       (not= (set (normalize-origins allowed_hosts))
                                                             (set (:allowed_hosts stored))))))
                                              updates))]
    (when (some (complement (http-request.db/unset-ids :model/HttpRequestSecret)) (map :id host-changes))
      (throw (ex-info (tru "Changing the allowed hosts of a secret requires its value.") {:status-code 400})))))

(mu/defn delete-http-request-secrets! :- :nil
  "Delete the HttpRequestSecrets with `ids`, publishing their delete event."
  [ids :- [:sequential ms/PositiveInt]]
  (app-db/delete-batched! :model/HttpRequestSecret ids
                          {:before-delete #(events/publish-event! :event/http-request-secret-delete
                                                                  (events/delete-event %))}))

(mu/defn delete-http-request-variables! :- :nil
  "Delete the HttpRequestVariables with `ids`, publishing their delete event."
  [ids :- [:sequential ms/PositiveInt]]
  (app-db/delete-batched! :model/HttpRequestVariable ids
                          {:before-delete #(events/publish-event! :event/http-request-variable-delete
                                                                  (events/delete-event %))}))

(defn- delete-unset-named!
  "Delete with `delete!` the rows of `model` that aren't set and that `rows`, other than themselves, name exactly, so
  that a write gives their names to `rows`."
  [model rows delete!]
  (let [ids   (into #{} (keep :id) rows)
        unset (into [] (comp (map :id) (remove ids))
                    (http-request.db/unset-named model (into [] (keep :name) rows)))]
    (when (seq unset)
      (delete! unset))))

(defn- create-or-set!
  "Insert `rows` of `model` with `insert!`, except that a row named exactly as a stored row that isn't set sets that row
  with `update!`, so that it keeps its id. Returns the rows as stored, in the order of `rows`."
  [model rows insert! update!]
  (t2/with-transaction [_conn]
    (let [name->unset-id (into {} (map (juxt :name :id)) (http-request.db/unset-named model (mapv :name rows)))
          fills          (into [] (keep #(some->> (name->unset-id (:name %)) (assoc % :id))) rows)
          inserted       (insert! (into [] (remove (comp name->unset-id :name)) rows))]
      (when (seq fills)
        (update! fills))
      (let [name->row (into {} (map (juxt :name identity))
                            (concat inserted (http-request.db/rows-with-ids model (mapv :id fills))))]
        (mapv (comp name->row :name) rows)))))

(defn- insert-http-request-secrets!
  [rows]
  (app-db/create-batched! :model/HttpRequestSecret rows
                          {:before-create #(check-names :model/HttpRequestSecret %)
                           :after-create  #(events/publish-event! :event/http-request-secret-create
                                                                  (events/create-event %))}))

(mu/defn update-http-request-secrets! :- :nil
  "Apply `updates`, each the `:id` of an HttpRequestSecret with the columns to change, publishing their update event.
  An update that changes the allowed hosts of a secret that is set gives its value too. An update that names a secret
  as one that isn't set takes that name, deleting the secret that had it."
  [updates :- [:sequential ::http-request.schema/secret.update]]
  (t2/with-transaction [_conn]
    (delete-unset-named! :model/HttpRequestSecret updates delete-http-request-secrets!)
    (app-db/update-batched! :model/HttpRequestSecret updates
                            {:before-update (fn [updates id->stored]
                                              (check-names :model/HttpRequestSecret updates)
                                              (check-allowed-hosts-changes updates id->stored))
                             ;; the rows as read again, which hold no value, so that the event never carries one
                             :reread?       true
                             :after-update  (fn [updates id->stored id->updated]
                                              (events/publish-event! :event/http-request-secret-update
                                                                     (events/update-event id->stored updates
                                                                                          {:objects id->updated})))})))

(mu/defn create-http-request-secrets! :- [:sequential ::http-request.schema/secret]
  "Create the HttpRequestSecret `rows`, publishing their create event, and return them, without their values, in the
  order of `rows`. A row named as a secret that isn't set sets it, publishing its update event."
  [rows :- [:sequential ::http-request.schema/secret.create]]
  (create-or-set! :model/HttpRequestSecret rows insert-http-request-secrets! update-http-request-secrets!))

(defn- insert-http-request-variables!
  [rows]
  (app-db/create-batched! :model/HttpRequestVariable rows
                          {:before-create #(check-names :model/HttpRequestVariable %)
                           :after-create  #(events/publish-event! :event/http-request-variable-create
                                                                  (events/create-event %))}))

(mu/defn update-http-request-variables! :- :nil
  "Apply `updates`, each the `:id` of an HttpRequestVariable with the columns to change, publishing their update
  event. An update that names a variable as one that isn't set takes that name, deleting the variable that had it."
  [updates :- [:sequential ::http-request.schema/variable.update]]
  (t2/with-transaction [_conn]
    (delete-unset-named! :model/HttpRequestVariable updates delete-http-request-variables!)
    (app-db/update-batched! :model/HttpRequestVariable updates
                            {:before-update (fn [updates _id->stored] (check-names :model/HttpRequestVariable updates))
                             :after-update  (fn [updates id->stored _id->updated]
                                              (events/publish-event! :event/http-request-variable-update
                                                                     (events/update-event id->stored updates)))})))

(mu/defn create-http-request-variables! :- [:sequential ::http-request.schema/variable]
  "Create the HttpRequestVariable `rows`, publishing their create event, and return them in the order of `rows`. A row
  named as a variable that isn't set sets it, publishing its update event."
  [rows :- [:sequential ::http-request.schema/variable.create]]
  (create-or-set! :model/HttpRequestVariable rows insert-http-request-variables! update-http-request-variables!))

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
