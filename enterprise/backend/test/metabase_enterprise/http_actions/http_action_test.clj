(ns ^:synchronized metabase-enterprise.http-actions.http-action-test
  (:require
   [clojure.set :as set]
   [clojure.test :refer :all]
   [metabase-enterprise.dependencies.test-util :as deps.test]
   [metabase-enterprise.http-actions.provider-test-util :as provider-tu]
   [metabase-enterprise.http-actions.test-util :as http-actions.tu
    :refer [call! create! file-bug-report graphql-action request-discount thrown]]
   [metabase-enterprise.http-request.core :as http-request]
   [metabase-enterprise.http-request.models :as http-request.models]
   [metabase.actions.core :as actions]
   [metabase.actions.models :as actions.models]
   [metabase.collections.models.collection :as collection]
   [metabase.dependencies.core :as dependencies]
   [metabase.events.test-util :as events.tu]
   [metabase.permissions.core :as perms]
   [metabase.permissions.test-util :as perms.test-util]
   [metabase.remote-sync.core :as remote-sync]
   [metabase.task.core :as task]
   [metabase.test :as mt]
   [metabase.test.util :as tu]
   [metabase.util :as u]
   [metabase.util.json :as json]
   [toucan2.core :as t2]))

(set! *warn-on-reflection* true)

(use-fixtures :once provider-tu/do-with-fixture-providers!)

(use-fixtures :each (fn [thunk]
                      (mt/with-premium-features #{:data-apps}
                        (mt/with-model-cleanup [:model/Action :model/HttpRequestSecret :model/HttpRequestVariable]
                          (thunk)))))

(defn- named
  "`action` with a name no other action has."
  [action]
  (assoc action :name (str "a" (mt/random-name))))

(def ^:private as-data-app
  "Request options that mark a request as a data app's."
  {:request-options {:headers {"x-metabase-client" "data-app"}}})

(defn- data-actions-root
  "The data actions root Collection, for granting permissions on it."
  []
  (assoc collection/root-collection :namespace (name collection/data-actions-ns)))

(deftest insert-and-select-test
  (testing "an http_action round-trips, with NULL parameters, mappings and settings stored and its parameters computed"
    (let [action (request-discount)
          {:keys [id]} (create! action)]
      (is (= {:parameters nil :parameter_mappings nil :visualization_settings nil :http_action_provider nil}
             (t2/query-one {:select [:parameters :parameter_mappings :visualization_settings :http_action_provider]
                            :from   [:action]
                            :where  [:= :id id]})))
      (testing "and the model reads the NULLs back as nil, not as empty values"
        (is (= {:parameters nil :parameter_mappings nil :visualization_settings nil}
               (select-keys (t2/select-one :model/Action :id id)
                            [:parameters :parameter_mappings :visualization_settings]))))
      (is (=? {:id          id
               :name        (:name action)
               :type        :http_action
               :http_action (:http_action action)
               :parameters  [{:id       "deal_id"
                              :slug     "deal_id"
                              :name     "Deal ID"
                              :type     :number/=
                              :target   [:variable [:template-tag "deal_id"]]
                              :required true}
                             {:id "discount_pct" :type :number/= :required true}
                             {:id "reason" :type :string/= :required false}
                             {:id                   "priority"
                              :type                 :string/=
                              :values_source_type   :static-list
                              :values_source_config {:values ["low" "normal" "high"]}}]}
              (actions/select-action :id id)))))
  (testing "a template action is stored too"
    (let [action (named file-bug-report)
          {:keys [id]} (create! action)]
      (is (=? {:type                 :http_action_provider
               :http_action          nil
               :http_action_provider (:http_action_provider action)}
              (actions/select-action :id id))))))

(defn- error-keys!
  "The keys of the `:errors` of the 400 that creating `action` gives."
  [action]
  (set (keys (:errors (create! action 400)))))

(deftest validation-test
  (let [valid (request-discount)]
    (testing "the fixture is valid"
      (create! valid))
    (testing "the collection must be one an HTTP action may be in"
      (is (contains? (error-keys! (named (assoc valid :collection_id
                                                (t2/select-one-pk :model/Collection
                                                                  :personal_owner_id (mt/user->id :crowberto)))))
                     :collection_id)))
    (testing "a duplicate name, ignoring case"
      (is (contains? (error-keys! (update valid :name #(.toUpperCase ^String %))) :name)))
    (testing "the write function checks the definition, so an import does too"
      (is (=? {:status-code 400 :errors {:http_action.secrets some?}}
              (thrown #(actions.models/create-actions! [(-> (request-discount)
                                                            (update :type keyword)
                                                            (assoc-in [:http_action :request :headers :X-Key]
                                                                      "{{secrets.undeclared}}"))]
                                                       {:writer :import})))))
    (testing "a template action is checked against its template on create, update and import"
      (let [action (named (assoc-in file-bug-report [:http_action_provider :parameters :title :max_length] 300))
            {:keys [id]} (create! (named file-bug-report))]
        (is (contains? (error-keys! action) :http_action_provider.parameters.title))
        (is (=? {:errors {:http_action_provider.parameters.title some?}}
                (mt/user-http-request :crowberto :put 400 (str "action/" id)
                                      {:http_action_provider (:http_action_provider action)})))
        (is (=? {:status-code 400 :errors {:http_action_provider.parameters.title some?}}
                (thrown #(actions.models/create-actions! [(update action :type keyword)] {:writer :import}))))))))

(deftest failure-condition-test-run-only-test
  (testing "a matched condition is named in the admin test's error, and not in the app's"
    (http-actions.tu/do-with-http-action!
     (assoc-in (request-discount) [:http_action :response]
               {:error_message "error" :failure_when [{:path "ok" :equals false}]})
     (constantly (http-actions.tu/json-response 200 {:ok false :error "not_in_channel"}))
     (fn [action _requests]
       (let [params {:deal_id 5 :discount_pct 10}]
         (is (= {:message "not_in_channel" :error-code "upstream-rejected" :upstream-status 200}
                (:body (call! :rasta 400 action params))))
         (is (=? {:response {:status 200}
                  :error    {:message           "not_in_channel"
                             :error-code        "upstream-rejected"
                             :failure-condition {:index 0 :path "ok"}}}
                 (mt/user-http-request :crowberto :post 200 "ee/http-action/test"
                                       {:action_id (:id action) :parameters params}))))))))

(deftest graphql-defaults-test
  (testing "an answer with data and errors fails by default"
    (http-actions.tu/do-with-http-action!
     (graphql-action {:result {:a {:path "data.a" :type "integer"}}})
     (constantly (http-actions.tu/json-response 200 {:data {:a 1} :errors [{:message "x"}]}))
     (fn [action _requests]
       (is (= {:message "x" :error-code "upstream-rejected" :upstream-status 200}
              (:body (call! :rasta 400 action {:team "ENG" :first 5}))))))))

(deftest placement-test
  (mt/with-temp [:model/Collection {folder-id :id}   {:namespace "data-actions" :name "Discounts"}
                 :model/Collection {other-id :id}    {:namespace "data-actions" :name "Other"}
                 :model/Collection {app-coll-id :id} {:namespace "data-apps"}
                 :model/Collection {regular-id :id}  {}]
    (let [collection-id #(t2/select-one-fn :collection_id :model/Action :id %)]
      (testing "an HTTP action can be created in a data actions folder"
        (let [{:keys [id]} (create! (assoc (request-discount) :collection_id folder-id))]
          (is (= folder-id (collection-id id)))
          (testing "moved to another one"
            (mt/user-http-request :crowberto :put 200 (str "action/" id) {:collection_id other-id})
            (is (= other-id (collection-id id))))
          (testing "and moved to the data actions root"
            (mt/user-http-request :crowberto :put 200 (str "action/" id) {:collection_id nil})
            (is (nil? (collection-id id))))))
      (testing "an HTTP action can't go in a regular collection"
        (is (contains? (error-keys! (assoc (request-discount) :collection_id regular-id)) :collection_id)))
      (testing "nor in a data app's collection"
        (is (re-find #"must be an implicit action"
                     (create! (assoc (request-discount) :collection_id app-coll-id) 400)))))))

(deftest update-test
  (testing "PUT replaces the definition, checks it, and keeps an HTTP action one"
    (let [{:keys [id]} (create! (request-discount))
          path         (str "action/" id)
          definition   (assoc-in (:http_action (request-discount)) [:request :method] "PUT")]
      (is (=? {:http_action {:request {:method "PUT"}}}
              (mt/user-http-request :crowberto :put 200 path {:http_action definition})))
      (is (=? {:name "renamed"} (mt/user-http-request :crowberto :put 200 path {:name "renamed"})))
      (is (=? {:errors {:http_action.secrets some?}}
              (mt/user-http-request :crowberto :put 400 path
                                    {:http_action (assoc-in definition [:request :headers :X-Key]
                                                            "{{secrets.x}}")})))
      (is (=? {:errors {:type some?}}
              (mt/user-http-request :crowberto :put 400 path {:type "query"}))))))

(deftest detach-test
  (testing "PUT detaches a template action: it becomes an http_action with what the template resolves to"
    (let [{:keys [id]}          (create! (named file-bug-report))
          path                  (str "action/" id)
          {:keys [http_action]} (mt/user-http-request :crowberto :post 200 "ee/http-action/resolve"
                                                      {:action (select-keys file-bug-report
                                                                            [:type :http_action_provider])})]
      (testing "a PUT is refused while the template's map is still set, and changes nothing"
        (is (=? {:errors {:http_action_provider some?}}
                (mt/user-http-request :crowberto :put 400 path {:type "http_action" :http_action http_action})))
        (is (=? {:type                 :http_action_provider
                 :http_action          nil
                 :http_action_provider (:http_action_provider file-bug-report)}
                (t2/select-one [:model/Action :type :http_action :http_action_provider] :id id))))
      (is (=? {:type "http_action" :http_action http_action :http_action_provider nil}
              (mt/user-http-request :crowberto :put 200 path {:type                 "http_action"
                                                              :http_action          http_action
                                                              :http_action_provider nil})))
      (is (=? {:type :http_action :http_action http_action :http_action_provider nil}
              (t2/select-one [:model/Action :type :http_action :http_action_provider] :id id))))))

(deftest non-http-action-has-no-definition-test
  (testing "a query action can't be given the definition of an HTTP action"
    (mt/with-temp [:model/Action {:keys [id]} {:name "Plain" :type :query}]
      (testing "through the API"
        (is (=? {:errors {:http_action some?}}
                (mt/user-http-request :crowberto :put 400 (str "action/" id)
                                      {:http_action (:http_action (request-discount))}))))
      (testing "or by an import, which updates"
        (is (=? {:status-code 400 :errors {:http_action_provider some?}}
                (thrown #(actions.models/update-actions!
                          [{:id id :http_action_provider (:http_action_provider file-bug-report)}]
                          {:writer :import})))))
      (is (= {:http_action nil :http_action_provider nil}
             (t2/select-one [:model/Action :http_action :http_action_provider] :id id)))))
  (testing "or by an import that creates it"
    (is (=? {:status-code 400 :errors {:http_action some?}}
            (thrown #(actions.models/create-actions! [{:name        "Plain"
                                                       :type        :query
                                                       :http_action (:http_action (request-discount))}]
                                                     {:writer :import}))))))

(deftest archive-keeps-stored-definition-test
  (testing "archiving and restoring an HTTP action don't check its stored definition, which a later rule may refuse"
    (let [{:keys [id]} (create! (request-discount))
          path         (str "action/" id)]
      (t2/update! :action :id id {:http_action (json/encode (assoc-in (:http_action (request-discount))
                                                                      [:request :timeout_ms] 40000))})
      (is (=? {:archived true} (mt/user-http-request :crowberto :put 200 path {:archived true})))
      (is (=? {:archived false} (mt/user-http-request :crowberto :put 200 path {:archived false})))
      (is (=? {:description "Now described"}
              (mt/user-http-request :crowberto :put 200 path {:description "Now described"})))
      (testing "while a rename checks it"
        (is (=? {:errors {:http_action.request.timeout_ms some?}}
                (mt/user-http-request :crowberto :put 400 path {:name (str "a" (mt/random-name))})))))))

(deftest read-archived-http-action-test
  (testing "an admin reads an archived HTTP action, whose page offers Restore and Delete permanently"
    (let [{:keys [id]} (create! (request-discount))
          path         (str "action/" id)]
      (mt/user-http-request :crowberto :put 200 path {:archived true})
      (is (=? {:id id :archived true :status {:status some?}}
              (mt/user-http-request :crowberto :get 200 path))))))

(deftest dashcard-hides-http-action-test
  (testing "a dashcard that points at an HTTP action shows no action, so no reader of the dashboard sees its definition"
    (let [{action-id :id} (create! (request-discount))]
      (mt/with-temp [:model/Dashboard     {dashboard-id :id} {}
                     :model/DashboardCard _                  {:dashboard_id dashboard-id :action_id action-id}]
        (doseq [user [:rasta :crowberto]]
          (testing user
            (let [[dashcard] (:dashcards (mt/user-http-request user :get 200 (str "dashboard/" dashboard-id)))]
              (is (= action-id (:action_id dashcard)))
              (is (not (contains? dashcard :action))))))))))

(deftest feature-gating-test
  (testing "without the data apps feature, creating an HTTP action is refused"
    (mt/with-premium-features #{}
      (create! (request-discount) 402)))
  (doseq [action [(request-discount) (named file-bug-report)]
          :let   [{:keys [id]} (create! action)
                  path         (str "action/" id)
                  stored       #(t2/select-one :model/Action :id id)
                  before       (stored)]]
    (testing (str "without the feature, a stored " (:type action) " is refused")
      (mt/with-premium-features #{}
        (doseq [[method route & args] [[:post (str path "/execute") {:parameters {}}]
                                       [:get "action" :type (:type action)]
                                       [:get path]
                                       [:put path {:name "renamed"}]
                                       [:delete path]]]
          (testing (str method " " route " " (pr-str args))
            (mt/assert-has-premium-feature-error
             "HTTP actions"
             (apply mt/user-http-request :crowberto method 402 route args))))
        (testing "to a non-admin as before"
          (mt/user-http-request :rasta :get 403 path)
          (mt/user-http-request :rasta :put 403 path {:name "mine"})
          (mt/user-http-request :rasta :delete 403 path)))
      (testing "and stays as it was"
        (is (= before (stored)))))
    (testing (str "with the feature, an admin deletes a stored " (:type action))
      (mt/user-http-request :crowberto :delete 204 path)
      (mt/user-http-request :crowberto :get 404 path)
      (is (nil? (stored))))))

(deftest hooks-without-feature-test
  (let [{:keys [id]} (create! (request-discount))
        stored       #(t2/select-one :model/Action :id id)
        before       (stored)
        new-action   #(update (request-discount) :type keyword)
        unchecked    (assoc-in (:http_action (request-discount)) [:request :headers :X-Key] "{{secrets.undeclared}}")]
    (mt/with-premium-features #{}
      (testing "without the data apps feature, the write functions refuse to create or update an HTTP action"
        (is (=? {:status-code 402} (thrown #(actions.models/create-actions! [(new-action)]))))
        (is (=? {:status-code 402}
                (thrown #(actions.models/update-actions!
                          [{:id id :http_action (assoc-in (:http_action (new-action)) [:request :method] "PUT")}]))))
        (is (= before (stored))))
      (testing "an import creates and updates one without checking it"
        (let [[{imported-id :id}] (actions.models/create-actions! [(assoc (new-action) :http_action unchecked)]
                                                                  {:writer :import})]
          (is (= unchecked (t2/select-one-fn :http_action :model/Action :id imported-id))))
        (actions.models/update-actions! [{:id id :http_action unchecked}] {:writer :import})
        (is (= unchecked (:http_action (stored)))))
      (testing "an HTTP action has no parameters, as nothing computes them"
        (is (= [] (:parameters (actions/select-action :id id)))))
      (testing "running one is refused, whatever the grant"
        (is (=? {:status-code 402}
                (thrown #(mt/with-test-user :crowberto
                           (actions/execute-action! (actions/select-action :id id) {} {:http-grant :admin-test}))))))
      (testing "the list of actions leaves HTTP actions out"
        (is (not-any? (comp #{id} :id) (mt/user-http-request :crowberto :get 200 "action")))))))

(deftest query-action-without-feature-test
  (testing "a query action is created, read, listed, updated and deleted without the data apps feature"
    (mt/with-actions-enabled
      (mt/with-premium-features #{}
        (let [{:keys [id]} (mt/user-http-request :crowberto :post 200 "action"
                                                 {:name          "Rename venue"
                                                  :type          "query"
                                                  :dataset_query {:database (mt/id)
                                                                  :type     "native"
                                                                  :native   {:query "UPDATE venues SET name = 'x' WHERE id = 1"}}})
              path         (str "action/" id)]
          (is (=? {:id id :type "query"} (mt/user-http-request :crowberto :get 200 path)))
          (is (some #{id} (map :id (mt/user-http-request :crowberto :get 200 "action"))))
          (is (=? {:name "Renamed"} (mt/user-http-request :crowberto :put 200 path {:name "Renamed"})))
          (testing "while making it an HTTP action is refused, with or without the feature"
            (mt/user-http-request :crowberto :put 400 path {:type "http_action"})
            (is (= :query (t2/select-one-fn :type :model/Action :id id))))
          (mt/user-http-request :crowberto :delete 204 path)
          (is (not (t2/exists? :model/Action :id id))))))))

(deftest admin-in-app-scope-test
  (let [action       (request-discount)
        {:keys [id]} (create! action)
        path         (str "action/" id)]
    (testing "outside the data-app scope, an admin reads the definition"
      (is (=? {:http_action (:http_action action)} (mt/user-http-request :crowberto :get 200 path))))
    (testing "inside it, even an admin is refused"
      (mt/user-http-request :crowberto :get 403 path as-data-app))
    (testing "and the list leaves it out"
      (is (not-any? #{id} (map :id (mt/user-http-request :crowberto :get 200 "action" as-data-app
                                                         :type "http_action")))))))

(deftest read-policy-test
  (testing "a user with read on the data actions root can't read an HTTP action"
    (perms.test-util/with-restored-perms!
      (perms/grant-collection-read-permissions! (perms/all-users-group) (data-actions-root))
      (let [{:keys [id]} (create! (request-discount))]
        (mt/user-http-request :rasta :get 403 (str "action/" id))
        (is (not-any? #{id} (map :id (mt/user-http-request :rasta :get 200 "action" :type "http_action"))))
        (testing "nor write it"
          (mt/user-http-request :rasta :put 403 (str "action/" id) {:name "mine"}))))))

(deftest read-only-remote-sync-test
  (testing "where remote sync keeps HTTP actions read-only, even an admin can't create, change or delete one"
    (let [action          (request-discount)
          {:keys [id]}    (create! action)
          {archived :id}  (create! (request-discount))
          _               (mt/user-http-request :crowberto :put 200 (str "action/" archived) {:archived true})
          path            (str "action/" id)
          stored          #(t2/select-one :model/Action :id %)
          before          (stored id)
          archived-before (stored archived)
          new-action      (request-discount)]
      (mt/with-dynamic-fn-redefs [remote-sync/current-worktree-read-only? (constantly true)]
        (is (false? (:can_write (mt/user-http-request :crowberto :get 200 path))))
        (testing "create"
          (create! new-action 403))
        (testing "rename"
          (mt/user-http-request :crowberto :put 403 path {:name (str "a" (mt/random-name))}))
        (testing "edit the definition"
          (mt/user-http-request :crowberto :put 403 path
                                {:http_action (assoc-in (:http_action action) [:request :timeout_ms] 5000)}))
        (testing "archive"
          (mt/user-http-request :crowberto :put 403 path {:archived true}))
        (testing "take out of the archive"
          (mt/user-http-request :crowberto :put 403 (str "action/" archived) {:archived false}))
        (testing "delete"
          (mt/user-http-request :crowberto :delete 403 path)))
      (is (= before (stored id)))
      (is (= archived-before (stored archived)))
      (is (not (t2/exists? :model/Action :name (:name new-action)))))))

(defn- listed!
  "The ids of the actions `GET /api/action` with `params` lists to an admin."
  [& params]
  (set (map :id (apply mt/user-http-request :crowberto :get 200 "action" params))))

(defn- item-ids
  "The ids of the actions in the items of the data actions collection `collection-id`, `root` for the root, that
  `user` gets."
  [user collection-id]
  (set (keep #(when (= "action" (:model %)) (:id %))
             (:data (mt/user-http-request user :get 200 (str "collection/" collection-id "/items")
                                          :namespace "data-actions")))))

(deftest list-filters-test
  (mt/with-temp [:model/Collection {folder-id :id} {:namespace "data-actions"}]
    (let [{:keys [id]}          (create! (request-discount))
          {folder-action :id}   (create! (assoc (request-discount) :collection_id folder-id))]
      (testing "the action list leaves HTTP actions out"
        (is (not (contains? (listed!) id))))
      (testing "an admin lists them by their type"
        (is (contains? (listed! :type "http_action") id)))
      (testing "an admin gets them in the items of the data actions root and its folders"
        (is (contains? (item-ids :crowberto "root") id))
        (is (contains? (item-ids :crowberto folder-id) folder-action)))
      (testing "a user who can read the root and the folder doesn't, as only an admin can open them"
        (perms.test-util/with-restored-perms!
          (perms/grant-collection-read-permissions! (perms/all-users-group) (data-actions-root))
          (perms/grant-collection-read-permissions! (perms/all-users-group) folder-id)
          (is (not (contains? (item-ids :rasta "root") id)))
          (is (not (contains? (item-ids :rasta folder-id) folder-action))))))))

(defn- listed-row
  "The row of the action `id` in the list `GET /api/action` with `args` gives `user`, nil when it isn't there."
  [user id & args]
  (some #(when (= id (:id %)) %) (apply mt/user-http-request user :get 200 "action" args)))

(deftest include-http-list-test
  (let [action       (request-discount)
        {:keys [id]} (create! action)]
    (testing "with include-http, an admin's list holds HTTP actions with their definitions"
      (is (=? {:id id :type "http_action" :http_action (:http_action action)}
              (listed-row :crowberto id :include-http true))))
    (testing "without it, none"
      (is (nil? (listed-row :crowberto id))))
    (testing "a non-admin's list holds none, even with read on the data actions root"
      (perms.test-util/with-restored-perms!
        (perms/grant-collection-read-permissions! (perms/all-users-group) (data-actions-root))
        (is (nil? (listed-row :rasta id :include-http true)))))
    (testing "a data app's list holds none, even an admin's"
      (is (nil? (listed-row :crowberto id as-data-app :include-http true))))))

(deftest include-http-without-feature-test
  (doseq [action [(request-discount) (named file-bug-report)]
          :let   [{:keys [id]} (create! action)]]
    (mt/with-premium-features #{}
      (testing (str "without the data apps feature, an admin's list with include-http holds a " (:type action)
                    " without its definition, so the tree can show it locked")
        (let [row (listed-row :crowberto id :include-http true)]
          (is (=? {:id id :type (:type action) :name (:name action) :collection_id nil} row))
          (is (not (contains? row :http_action)))
          (is (not (contains? row :http_action_provider))))))))

(deftest dependency-items-test
  (let [{:keys [id]} (create! (request-discount))
        items        (fn [user superuser?]
                       (set (map :entity_id
                                 (t2/query ((:items (dependencies/spec :model/Action))
                                            {:user-id                       (mt/user->id user)
                                             :is-superuser?                 superuser?
                                             :include-archived              :exclude
                                             :include-personal-collections? false
                                             :include-internal?             false
                                             :include-sample-databases?     false})))))]
    (testing "the dependency lists hold an HTTP action for an admin"
      (is (contains? (items :crowberto true) id)))
    (testing "and not for a user who can read the data actions root"
      (perms.test-util/with-restored-perms!
        (perms/grant-collection-read-permissions! (perms/all-users-group) (data-actions-root))
        (is (not (contains? (items :rasta false) id)))))))

(defn- dependency-edges!
  "The entities the dependency graph stores the Action with `action-id` as depending on, by type, once the dependency
  job ran with the data apps feature, which HTTP actions need."
  [action-id]
  (deps.test/synchronously-run-dependency-job! #{:data-apps})
  (u/group-by :to_entity_type :to_entity_id conj #{}
              (t2/select :model/Dependency :from_entity_type "action" :from_entity_id action-id)))

(defn- create-secret!
  "Create the secret `secret-name` with the write function, returning its id."
  [secret-name]
  (:id (first (http-request.models/create-http-request-secrets!
               [{:name secret-name :value "token-123" :allowed_hosts ["https://crm.example.com"]}]))))

(deftest used-names-kept-test
  (testing "a secret or a variable that isn't set is kept for each name that HTTP actions use, so that it is an entity
            of the dependency graph"
    (let [unset           #(t2/select-fn-set :name % :value nil)
          _               (create-secret! "KEPT_CLASH_TOKEN")
          {action-id :id} (create! (-> (request-discount)
                                       (update-in [:http_action :secrets] conj "kept_token" "kept_clash_token")
                                       (update-in [:http_action :variables] conj "kept_url")))]
      (testing "once an action that uses them is created"
        (is (set/subset? #{"crm_api_token" "kept_token"} (unset :model/HttpRequestSecret)))
        (is (set/subset? #{"crm_base_url" "kept_url"} (unset :model/HttpRequestVariable))))
      (testing "except a name that differs only in case from a stored one, which can't be created"
        (is (not (t2/exists? :model/HttpRequestSecret :name "kept_clash_token"))))
      (create-secret! "crm_api_token")
      (testing "once the action is archived, those that nobody uses go, and those that are set stay"
        (mt/user-http-request :crowberto :put 200 (str "action/" action-id) {:archived true})
        (is (not (contains? (unset :model/HttpRequestSecret) "kept_token")))
        (is (not (contains? (unset :model/HttpRequestVariable) "kept_url")))
        (is (t2/exists? :model/HttpRequestSecret :name "crm_api_token")))
      (testing "and come back once it is restored"
        (mt/user-http-request :crowberto :put 200 (str "action/" action-id) {:archived false})
        (is (contains? (unset :model/HttpRequestSecret) "kept_token")))
      (testing "and go once it is deleted"
        (mt/user-http-request :crowberto :delete 204 (str "action/" action-id))
        (is (not (contains? (unset :model/HttpRequestSecret) "kept_token")))
        (is (not (contains? (unset :model/HttpRequestVariable) "kept_url")))))))

(deftest dependency-edges-test
  (mt/with-premium-features #{:data-apps :dependencies}
    (mt/with-model-cleanup [:model/HttpRequestSecret :model/HttpRequestVariable]
      (let [{action-id :id} (create! (update-in (request-discount) [:http_action :secrets] conj "missing_token"))
            missing-id      (t2/select-one-pk :model/HttpRequestSecret :name "missing_token" :value nil)
            token-id        (create-secret! "crm_api_token")
            [{url-id :id}]  (http-request.models/create-http-request-variables! [{:name  "crm_base_url"
                                                                                  :value "https://crm.example.com"}])
            pending?        #(deps.test/dependency-pending? :action action-id)]
        (testing "an HTTP action depends on a secret or variable for each name it declares, kept for a name that isn't set"
          (is (some? missing-id))
          (is (= {:http-action-secret #{token-id missing-id} :http-action-variable #{url-id}}
                 (dependency-edges! action-id))))
        (testing "setting a secret it names keeps that row, and so the edge"
          (is (= missing-id (create-secret! "missing_token")))
          (is (not (pending?))))
        (testing "deleting the secret makes them stale, and the job drops the edge"
          (http-request.models/delete-http-request-secrets! [missing-id])
          (is (pending?))
          (is (= {:http-action-secret #{token-id} :http-action-variable #{url-id}} (dependency-edges! action-id))))
        (testing "renaming a secret drops the edge of the old name"
          (http-request.models/update-http-request-secrets! [{:id token-id :name "other_token"}])
          (is (pending?))
          (is (= {:http-action-variable #{url-id}} (dependency-edges! action-id))))
        (testing "and renaming it back adds it again"
          (http-request.models/update-http-request-secrets! [{:id token-id :name "crm_api_token"}])
          (is (= {:http-action-secret #{token-id} :http-action-variable #{url-id}} (dependency-edges! action-id))))
        (testing "changing only values and allowed hosts makes nothing stale"
          (http-request.models/update-http-request-secrets! [{:id token-id :value "token-456"}])
          (http-request.models/update-http-request-secrets! [{:id            token-id
                                                              :value         "token-789"
                                                              :allowed_hosts ["https://other.example.com"]}])
          (http-request.models/update-http-request-variables! [{:id url-id :value "https://other.example.com"}])
          (is (not (pending?))))
        (testing "deleting a variable drops its edge"
          (http-request.models/delete-http-request-variables! [url-id])
          (is (pending?))
          (is (= {:http-action-secret #{token-id}} (dependency-edges! action-id))))))))

(deftest secret-nodes-visibility-test
  (mt/with-premium-features #{:data-apps :dependencies}
    (mt/with-model-cleanup [:model/HttpRequestSecret :model/HttpRequestVariable]
      (let [{action-id :id :as action} (create! (request-discount))
            token-id                   (create-secret! "crm_api_token")
            unused-id                  (create-secret! "unused_token")
            _                          (dependency-edges! action-id)
            unreferenced               (fn [user]
                                         (into #{}
                                               (map (juxt :type :id))
                                               (:data (mt/user-http-request user :get 200 "ee/dependencies/graph/unreferenced"
                                                                            :types "http-action-secret"
                                                                            :types "http-action-variable"))))]
        (testing "a superuser sees the actions that use a secret, and the secret in the graph of an action"
          (is (=? [{:id action-id :type "action" :data {:name (:name action)}}]
                  (mt/user-http-request :crowberto :get 200 "ee/dependencies/graph/dependents"
                                        :id token-id :type "http-action-secret")))
          (let [node (u/seek #(= ["http-action-secret" token-id] [(:type %) (:id %)])
                             (:nodes (mt/user-http-request :crowberto :get 200 "ee/dependencies/graph"
                                                           :id action-id :type "action")))]
            (is (=? {:data {:name "crm_api_token"}} node))
            (is (not (contains? (:data node) :value))))
          (is (contains? (unreferenced :crowberto) ["http-action-secret" unused-id])))
        (testing "anyone else sees no secret"
          (mt/user-http-request :rasta :get 403 "ee/dependencies/graph/dependents"
                                :id token-id :type "http-action-secret")
          (is (= #{} (unreferenced :rasta))))))))

(deftest users-of-a-written-secret-or-variable-test
  (testing "GET /graph/dependents and /graph of a secret or variable compute what a write left pending of the HTTP
           actions first, on a node whose scheduler runs too, so they read its users right after the write"
    (mt/with-premium-features #{:data-apps :dependencies}
      (mt/with-model-cleanup [:model/HttpRequestSecret :model/HttpRequestVariable :model/Dependency :model/DependencyStatus]
        (tu/do-with-unstarted-temp-scheduler!
         (fn []
           (mt/with-dynamic-fn-redefs [task/scheduler-disabled? (constantly false)]
             (let [{action-id :id} (create! (request-discount))
                   create!         (fn [kind body]
                                     (:id (mt/user-http-request :crowberto :post 200 (str "ee/http-request/" kind) body)))
                   rename!         (fn [id new-name]
                                     (mt/user-http-request :crowberto :put 200 (str "ee/http-request/secret/" id)
                                                           {:name new-name}))
                   users           (fn [type id]
                                     (into #{}
                                           (map (juxt :type :id))
                                           (mt/user-http-request :crowberto :get 200 "ee/dependencies/graph/dependents"
                                                                 :id id :type type)))
                   counts          (fn [type id]
                                     (-> (mt/user-http-request :crowberto :get 200 "ee/dependencies/graph"
                                                               :id id :type type)
                                         :nodes first :dependents_count))
                   token-id        (create! "secret" {:name          "crm_api_token"
                                                      :value         "token-123"
                                                      :allowed_hosts ["https://crm.example.com"]})]
               (testing "a secret created after the action that names it"
                 (testing "is read as stored in read-only mode"
                   (mt/with-temporary-setting-values [read-only-mode true]
                     (is (= #{} (users "http-action-secret" token-id)))))
                 (mt/with-temp [:model/Card {card-id :id} {}]
                   (is (= {:action 1} (counts "http-action-secret" token-id)))
                   (is (= #{["action" action-id]} (users "http-action-secret" token-id)))
                   (testing "which leaves the other pending entities to the job"
                     (is (deps.test/dependency-pending? :card card-id)))))
               (dependency-edges! action-id)
               (testing "a secret renamed away from the name an action uses"
                 (rename! token-id "other_token")
                 (is (= #{} (users "http-action-secret" token-id))))
               (dependency-edges! action-id)
               (testing "and renamed back"
                 (rename! token-id "crm_api_token")
                 (is (= {:action 1} (counts "http-action-secret" token-id)))
                 (is (= #{["action" action-id]} (users "http-action-secret" token-id))))
               (testing "a variable created after the action that names it"
                 (let [url-id (create! "variable" {:name "crm_base_url" :value "https://crm.example.com"})]
                   (is (= {:action 1} (counts "http-action-variable" url-id)))
                   (is (= #{["action" action-id]} (users "http-action-variable" url-id)))))))))))))

(deftest archived-actions-are-not-dependents-test
  (mt/with-premium-features #{:data-apps :dependencies}
    (mt/with-model-cleanup [:model/HttpRequestSecret]
      (let [{kept-id :id}     (create! (request-discount))
            {archived-id :id} (create! (assoc (request-discount) :name "requestArchivedDiscount"))
            token-id          (create-secret! "crm_api_token")
            archive!          #(mt/user-http-request :crowberto :put 200 (str "action/" archived-id) {:archived %})
            dependents        #(into #{}
                                     (map :id)
                                     (mt/user-http-request :crowberto :get 200 "ee/dependencies/graph/dependents"
                                                           :id token-id :type "http-action-secret"
                                                           :dependent-types "action"))]
        (archive! true)
        (dependency-edges! kept-id)
        (testing "an archived action is not among the actions that use a secret"
          (is (= #{kept-id} (dependents))))
        (testing "and is again once restored"
          (archive! false)
          (dependency-edges! kept-id)
          (is (= #{kept-id archived-id} (dependents))))))))

(deftest archive-test
  (let [{:keys [id]} (create! (request-discount))
        path         (str "action/" id)]
    (testing "archiving takes the action out of execution"
      (is (=? {:archived true :archived_directly true}
              (mt/user-http-request :crowberto :put 200 path {:archived true})))
      (is (nil? (actions/select-action :id id :archived false)))
      (is (contains? (listed! :type "http_action" :archived true) id))
      (is (not (contains? (listed! :type "http_action") id)))
      (testing "while an admin still reads it, to restore or delete it"
        (is (=? {:id id :archived true :can_write true :status {:status string?}}
                (mt/user-http-request :crowberto :get 200 path)))))
    (testing "restoring brings it back"
      (is (=? {:archived false :archived_directly false}
              (mt/user-http-request :crowberto :put 200 path {:archived false})))
      (is (=? {:id id} (actions/select-action :id id :archived false))))
    (testing "an archived action uses nothing"
      (mt/user-http-request :crowberto :put 200 path {:archived true})
      (is (not-any? #{{:id id :name (t2/select-one-fn :name :model/Action :id id)}}
                    (get-in (http-request/usages :actions) [:secrets "crm_api_token"]))))))

(deftest definitionless-action-broken-test
  (doseq [action-type ["http_action" "http_action_provider"]]
    (testing (str "an action of type " action-type " whose row holds no definition is broken")
      (let [id (t2/insert-returning-pk! :action {:type       action-type
                                                 :name       (str "a" (mt/random-name))
                                                 :entity_id  (u/generate-nano-id)
                                                 :created_at [:now]
                                                 :updated_at [:now]})]
        (is (=? {:status {:status "broken" :reasons [(re-pattern (str ".*needs its " action-type ".*"))]}}
                (mt/user-http-request :crowberto :get 200 (str "action/" id))))))))

(deftest public-uuid-refused-test
  (mt/with-temporary-setting-values [enable-public-sharing true]
    (let [{:keys [id]} (create! (request-discount))]
      (testing "an HTTP action can't be made public"
        (mt/user-http-request :crowberto :post 400 (format "action/%d/public_link" id))
        (is (nil? (t2/select-one-fn :public_uuid :model/Action :id id))))
      (testing "nor written with a public UUID"
        (is (thrown-with-msg? clojure.lang.ExceptionInfo #"HTTP action"
                              (actions.models/update-actions! [{:id id :public_uuid (str (random-uuid))}]
                                                              {:writer :import})))))))

(deftest usages-test
  (testing "an HTTP action uses the secrets and variables it declares, and a template action those it binds"
    (let [discount (create! (request-discount))
          bug      (create! (named file-bug-report))
          usages   (http-request/usages :actions)
          item     (fn [action] {:id (:id action) :name (:name action)})]
      (is (some #{(item discount)} (get-in usages [:secrets "crm_api_token"])))
      (is (some #{(item discount)} (get-in usages [:variables "crm_base_url"])))
      (is (some #{(item bug)} (get-in usages [:secrets "github_token_support"])))
      (is (not-any? #{(item discount)} (get-in usages [:secrets "crm_base_url"])))
      (is (every? #(= #{:id :name} (set (keys %))) (mapcat val (:secrets usages))))
      (testing "a variable a template action reads carries the default of its slot, which applies while it isn't set"
        (is (some #{(assoc (item bug) :default "https://api.github.com")}
                  (get-in usages [:variables "github_api_url"]))))
      (testing "a variable an HTTP request reads has no default"
        (is (some #{(item discount)} (get-in usages [:variables "crm_base_url"])))
        (is (not-any? #(and (= (:id discount) (:id %)) (contains? % :default))
                      (mapcat val (:variables usages))))))))

(deftest write-statement-counts-test
  (testing "creating HTTP actions runs as many statements for 2 as for 6"
    (let [create  (fn [n]
                    (actions.models/create-actions!
                     (mapv (fn [_] (-> (request-discount) (update :type keyword))) (range n))))
          counted (fn [n] (events.tu/statement-count! #(create n)))]
      (counted 1)
      (is (= (counted 2) (counted 6))))))
