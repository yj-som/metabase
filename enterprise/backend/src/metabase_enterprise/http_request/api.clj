(ns metabase-enterprise.http-request.api
  "`/api/ee/http-request/` endpoints: the secrets and variables that HTTP requests refer to by name. Superusers only,
  and outside the data-app scope."
  (:require
   [clojure.string :as str]
   [metabase-enterprise.http-request.core :as http-request]
   [metabase-enterprise.http-request.db :as http-request.db]
   [metabase-enterprise.http-request.models :as models]
   [metabase-enterprise.http-request.schema :as http-request.schema]
   [metabase.api.common :as api]
   [metabase.api.macros :as api.macros]
   [metabase.api.routes.common :refer [+auth]]
   [metabase.users.schema]
   [metabase.util.malli.registry :as mr]
   [metabase.util.malli.schema :as ms]))

(set! *warn-on-reflection* true)

(mr/def ::defaults
  "What the items that use the name of a variable fall back to while it isn't set, each once, sorted. Only a name
  that every one of them has a default for has them, as an item without one fails instead."
  [:sequential :string])

(mr/def ::stored
  "What a response adds to the columns of a stored secret or variable: its creator, and whether it is set, which one
  with no value, kept for a name that items use, is not. The items that use it are its dependents in the dependency
  graph."
  [:map {:closed true}
   [:set     :boolean]
   [:creator {:optional true} [:maybe :metabase.users.schema/user]]])

(mr/def ::not-set
  "A name that items use and no stored secret or variable has. The items that use it are left out, as those of a stored
  one are."
  [:map {:closed true}
   [:name     :string]
   [:set      [:= false]]
   [:defaults {:optional true} ::defaults]])

(mr/def ::secret
  "A secret as the API returns it, without its value."
  [:merge ::http-request.schema/secret ::stored])

(mr/def ::variable
  "A variable as the API returns it, with the defaults of the items that use its name."
  [:merge ::http-request.schema/variable ::stored [:map [:defaults {:optional true} ::defaults]]])

(defn- presented
  "`rows`, stored secrets or variables of `model`, as the API returns them: with their creator, and whether they are
  set."
  [model rows]
  (let [unset (http-request.db/unset-ids model)]
    (mapv #(assoc % :set (not (contains? unset (:id %)))) (http-request.db/hydrate-creators rows))))

(defn- with-defaults
  "`row` with the `:defaults` of `used-by`, the items of [[http-request/usages]] that use its name, when every one of
  them has a default."
  [row used-by]
  (cond-> row
    (and (seq used-by) (every? :default used-by)) (assoc :defaults (vec (sort (distinct (map :default used-by)))))))

(defn- listed
  "`rows`, stored secrets or variables of `model`, as the API lists them, followed by a not-set row for each name of
  `name->used-by` that none of them has, each with the defaults of the items that use its name when `defaults?`."
  [model rows name->used-by defaults?]
  (let [stored   (into #{} (map :name) rows)
        finished (fn [row used-by] (cond-> row defaults? (with-defaults used-by)))]
    (into (mapv #(finished % (name->used-by (:name %))) (presented model rows))
          (for [[used-name used-by] (sort-by key name->used-by)
                :when               (not (contains? stored used-name))]
            (finished {:name used-name :set false} used-by)))))

(def ^:private secrets
  "The secrets: their model, their key in [[http-request/all-usages]], and their write functions."
  {:model   :model/HttpRequestSecret
   :usages  :secrets
   :create! models/create-http-request-secrets!
   :update! models/update-http-request-secrets!
   :delete! models/delete-http-request-secrets!})

(def ^:private variable-values
  "The variables: their model, their key in [[http-request/all-usages]], that a read one has the defaults of the items
  that use its name, and their write functions."
  {:model     :model/HttpRequestVariable
   :usages    :variables
   :defaults? true
   :create!   models/create-http-request-variables!
   :update!   models/update-http-request-variables!
   :delete!   models/delete-http-request-variables!})

(defn- list-rows
  "The stored rows of `kind` as the API lists them, followed by the names that items use and none of them has."
  [{:keys [model usages defaults?]}]
  (listed model (http-request.db/stored-rows model) (usages (http-request/all-usages)) defaults?))

(defn- present
  "The stored row of `kind` with `id` as the API returns it, a variable with the defaults of the items that use its
  name; a 404 for no row."
  [{:keys [model usages defaults?]} id]
  (let [row (first (presented model [(api/check-404 (http-request.db/stored-row model id))]))]
    (cond-> row
      defaults? (with-defaults (get (usages (http-request/all-usages)) (:name row))))))

(defn- create-row!
  "Create a row of `kind` from `body`, as the current user's, and return it as the API does."
  [{:keys [create!] :as kind} body]
  (let [[{:keys [id]}] (create! [(assoc body :creator_id api/*current-user-id*)])]
    (present kind id)))

(defn- update-row!
  "Apply `body` to the row of `kind` with `id`, a 404 for no row, keep a row for a name that items use and that the
  update renames away, and return it as the API does."
  [{:keys [model update!] :as kind} id body]
  (api/check-404 (http-request.db/stored-row model id))
  (update! [(assoc body :id id)])
  (http-request/sync-used-names!)
  (present kind id))

(defn- delete-row!
  "Delete the row of `kind` with `id`, a 404 for no row, and keep a row with no value for its name when items use it."
  [{:keys [model delete!]} id]
  (api/check-404 (http-request.db/stored-row model id))
  (delete! [id])
  (http-request/sync-used-names!)
  api/generic-204-no-content)

(api.macros/defendpoint :get "/secret" :- [:sequential [:or ::secret ::not-set]]
  "The secrets that HTTP requests can use, without their values, followed by the names that items use and no secret
  has."
  []
  (list-rows secrets))

(api.macros/defendpoint :get "/secret/:id" :- ::secret
  "The secret with `id`, without its value."
  [{:keys [id]} :- [:map {:closed true}
                    [:id ms/PositiveInt]]]
  (present secrets id))

(api.macros/defendpoint :post "/secret" :- ::secret
  "Create a secret, which HTTP requests send only to its allowed hosts and which is never returned."
  [_route-params
   _query-params
   body :- [:map {:closed true}
            [:name          ::http-request.schema/name]
            [:value         ms/NonBlankString]
            [:allowed_hosts ::http-request.schema/allowed-hosts]]]
  (create-row! secrets body))

(api.macros/defendpoint :put "/secret/:id" :- ::secret
  "Update a secret. A blank or missing value keeps the stored one, unless the allowed hosts change: then the value is
  required."
  [{:keys [id]} :- [:map {:closed true}
                    [:id ms/PositiveInt]]
   _query-params
   body :- [:map {:closed true}
            [:name          {:optional true} ::http-request.schema/name]
            [:value         {:optional true} [:maybe :string]]
            [:allowed_hosts {:optional true} ::http-request.schema/allowed-hosts]]]
  (update-row! secrets id (cond-> body (str/blank? (:value body)) (dissoc :value))))

(api.macros/defendpoint :delete "/secret/:id" :- ::api/generic-204-no-content
  "Delete a secret. Items that use its name see it as not set."
  [{:keys [id]} :- [:map {:closed true}
                    [:id ms/PositiveInt]]]
  (delete-row! secrets id))

(api.macros/defendpoint :get "/variable" :- [:sequential [:or ::variable ::not-set]]
  "The variables that HTTP requests can use, followed by the names that items use and no variable has."
  []
  (list-rows variable-values))

(api.macros/defendpoint :get "/variable/:id" :- ::variable
  "The variable with `id`."
  [{:keys [id]} :- [:map {:closed true}
                    [:id ms/PositiveInt]]]
  (present variable-values id))

(api.macros/defendpoint :post "/variable" :- ::variable
  "Create a variable."
  [_route-params
   _query-params
   body :- [:map {:closed true}
            [:name  ::http-request.schema/name]
            [:value :string]]]
  (create-row! variable-values body))

(api.macros/defendpoint :put "/variable/:id" :- ::variable
  "Update a variable. A nil value is one that isn't set."
  [{:keys [id]} :- [:map {:closed true}
                    [:id ms/PositiveInt]]
   _query-params
   body :- [:map {:closed true}
            [:name  {:optional true} ::http-request.schema/name]
            [:value {:optional true} [:maybe :string]]]]
  (update-row! variable-values id body))

(api.macros/defendpoint :delete "/variable/:id" :- ::api/generic-204-no-content
  "Delete a variable. Items that use its name see it as not set."
  [{:keys [id]} :- [:map {:closed true}
                    [:id ms/PositiveInt]]]
  (delete-row! variable-values id))

(def routes
  "`/api/ee/http-request` routes."
  (api.macros/ns-handler *ns* api/+check-superuser +auth))
