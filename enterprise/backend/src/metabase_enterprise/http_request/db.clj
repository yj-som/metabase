(ns metabase-enterprise.http-request.db
  "Application database queries for the http-request module."
  (:require
   [metabase-enterprise.http-request.schema :as http-request.schema]
   [metabase.app-db.core :as mdb]
   [metabase.users.schema]
   [metabase.util :as u]
   [metabase.util.malli :as mu]
   [metabase.util.malli.schema :as ms]
   [toucan2.core :as t2]))

(def ^:private Model
  [:enum :model/HttpRequestSecret :model/HttpRequestVariable])

(def ^:private StoredRow
  [:or ::http-request.schema/secret ::http-request.schema/variable])

(mu/defn stored-rows :- [:sequential StoredRow]
  "Every row of `model`, a secret without its value, in name order."
  [model :- Model]
  (t2/select model {:order-by [[:name :asc]]}))

(mu/defn stored-row :- [:maybe StoredRow]
  "The row of `model` with `id`, a secret without its value, or nil."
  [model :- Model
   id    :- ms/PositiveInt]
  (t2/select-one model :id id))

(mu/defn stored-names :- [:sequential :string]
  "The name of each row of `model` named one of `names`, as the app DB compares names: on MySQL, ignoring case."
  [model :- Model
   names :- [:sequential :string]]
  (mdb/select-batched #(t2/select-fn-vec :name [model :name] :name [:in %]) names))

(mu/defn named-ignoring-case :- [:sequential [:map {:closed true} [:id ms/PositiveInt] [:name :string]]]
  "The id and name of each row of `model` whose lower-cased name is one of `lower-names`."
  [model       :- Model
   lower-names :- [:sequential :string]]
  (mdb/select-batched #(t2/select [model :id :name] {:where [:in [:lower :name] %]}) lower-names))

(mu/defn rows-with-values :- [:sequential [:map [:name :string] [:value :string]]]
  "The name and value of each row of `model` named one of `names`, a secret's allowed hosts too, as the app DB compares
  names: on MySQL, ignoring case."
  [model :- Model
   names :- [:sequential :string]]
  (let [columns (cond-> [model :name :value] (= model :model/HttpRequestSecret) (conj :allowed_hosts))]
    (mdb/select-batched #(t2/select columns :name [:in %]) names)))

(mu/defn ids-named :- [:sequential [:map {:closed true} [:id ms/PositiveInt] [:name :string]]]
  "The id and name of each row of `model` named one of `names`, as the app DB compares names: on MySQL, ignoring case."
  [model :- Model
   names :- [:sequential :string]]
  (mdb/select-batched #(t2/select [model :id :name] :name [:in %]) names))

(mu/defn dependency-items :- [:maybe :map]
  "The query of the rows of `model` the dependencies lists hold for `opts`, as `entity_id`, `name` and `location`: all
  of them for a superuser, none for anyone else."
  [model                   :- Model
   {:keys [is-superuser?]} :- :metabase.dependencies.items/items-opts]
  (when is-superuser?
    (let [column #(u/qualified-key (t2/table-name model) %)]
      {:select [[(column :id) :entity_id] [(column :name) :name] [nil :location]]
       :from   [(t2/table-name model)]})))

(mu/defn hydrate-creators :- [:sequential [:map [:creator {:optional true} [:maybe :metabase.users.schema/user]]]]
  "`rows`, HttpRequestSecrets or HttpRequestVariables, each with the User who created it as `:creator`, read for all
  of them at once."
  [rows :- [:sequential [:or ::http-request.schema/secret ::http-request.schema/variable]]]
  (t2/hydrate rows :creator))
