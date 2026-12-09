(ns ^:synchronized metabase-enterprise.http-actions.api-test
  (:require
   [clojure.java.io :as io]
   [clojure.string :as str]
   [clojure.test :refer :all]
   [java-time.api :as t]
   [metabase-enterprise.http-actions.provider-test-util :as provider-tu]
   [metabase-enterprise.http-actions.test-util :as actions-rest.tu]
   [metabase.actions.core :as actions]
   [metabase.analytics.snowplow-test :as snowplow-test]
   [metabase.app-db.core :as mdb]
   [metabase.dashboards.models.dashboard-card :as dashboard-card]
   [metabase.dependencies.core :as dependencies]
   [metabase.events.test-util :as events.tu]
   [metabase.remote-sync.core :as remote-sync]
   [metabase.remote-sync.worktree-test-util :as worktree.tu]
   [metabase.serialization.core :as serialization]
   [metabase.test :as mt]
   [metabase.util.json :as json]
   [metabase.util.yaml :as yaml]
   [toucan2.core :as t2])
  (:import
   (clojure.lang ExceptionInfo)))

(set! *warn-on-reflection* true)

(use-fixtures :once provider-tu/do-with-fixture-providers!)

(use-fixtures :each (fn [thunk]
                      (mt/with-premium-features #{:data-apps}
                        (mt/with-model-cleanup [:model/HttpRequestSecret :model/HttpRequestVariable]
                          (thunk)))))

(def ^:private params
  {:deal_id 5 :discount_pct 10})

(defn- draft
  "[[actions-rest.tu/request-discount]] as the editor sends a draft: its type and definition."
  []
  (select-keys (actions-rest.tu/request-discount) [:type :http_action]))

(defn- test-run [user status body & request-options]
  (apply mt/user-http-request user :post status "ee/http-action/test" (concat request-options [body])))

(deftest test-draft-test
  (testing "a draft runs: the request as sent, the raw response and the result, with the secret masked"
    (actions-rest.tu/do-with-http-setup!
     actions-rest.tu/approved {}
     (fn [base-url requests]
       (let [action-count (t2/count :model/Action)
             run          (test-run :crowberto 200 {:action (draft) :parameters params})]
         (is (=? {:request  {:method  "POST"
                             :url     (str base-url "/api/v2/deals/5/discounts")
                             :headers {:Authorization     "Bearer ***"
                                       :X-Idempotency-Key string?
                                       :Content-Type      "application/json"}
                             :body         {:discount 10 :priority "normal" :source "metabase"
                                            :requested_by {:id (mt/user->id :crowberto) :email "crowberto@metabase.com"}}
                             :content_type "application/json"}
                  :response {:status       201
                             :headers      {:Content-Type #"application/json.*" :X-Echo "***"}
                             :body         {:id "req-1" :status "approved" :token "***"}
                             :content_type "application/json"
                             :truncated    false}
                  :result   {:request_id "req-1" :status "approved"}}
                 run))
         (is (not (contains? run :error)))
         (testing "the upstream got the real secret"
           (is (= "Bearer token-123" (get-in (last @requests) [:headers "authorization"]))))
         (testing "nothing is saved"
           (is (= action-count (t2/count :model/Action)))))))))

(deftest test-upstream-error-test
  (testing "an upstream failure is a 200 with the request, the raw response and the error, all masked"
    (actions-rest.tu/do-with-http-setup!
     (constantly (actions-rest.tu/json-response 422 {:error {:message "Too large for token-123"}})) {}
     (fn [_base-url _requests]
       (let [run (test-run :crowberto 200 {:action (draft) :parameters params})]
         (is (=? {:request  {:headers {:Authorization "Bearer ***"}}
                  :response {:status 422}
                  :error    {:message "Too large for ***" :error-code "upstream-rejected"}}
                 run))
         (is (not (str/includes? (json/encode (:response run)) "token-123")))
         (is (not (contains? run :result))))))))

(deftest test-response-body-test
  (testing "a whole body of a JSON media type comes as JSON; any other comes as text, with its media type"
    (doseq [[case-name response expected]
            [["JSON"
              (actions-rest.tu/json-response 201 {:n 12})
              {:body {:n 12} :content_type "application/json"}]
             ["JSON null"
              {:status 201 :headers {"Content-Type" "application/json"} :body "null"}
              {:body nil :content_type "application/json"}]
             ["a +json media type, with parameters"
              {:status 201 :headers {"Content-Type" "Application/Problem+JSON; charset=utf-8"} :body "{\"title\":\"t\"}"}
              {:body {:title "t"} :content_type "application/json"}]
             ["HTML"
              {:status 201 :headers {"Content-Type" "text/html; charset=utf-8"} :body "<p>Hi</p>"}
              {:body "<p>Hi</p>" :content_type "text/html"}]
             ["JSON text under another media type"
              {:status 201 :headers {"Content-Type" "text/plain"} :body "{\"n\":12}"}
              {:body "{\"n\":12}" :content_type "text/plain"}]
             ["JSON that doesn't parse"
              {:status 201 :headers {"Content-Type" "application/json"} :body "{\"n\":"}
              {:body "{\"n\":" :content_type "text/plain"}]
             ["JSON with more after it"
              {:status 201 :headers {"Content-Type" "application/json"} :body "{\"n\":1} {\"n\":2}"}
              {:body "{\"n\":1} {\"n\":2}" :content_type "text/plain"}]
             ["a secret in a key that escapes it"
              {:status 201 :headers {"Content-Type" "application/json"} :body "{\"\\u0074oken-123\":1}"}
              {:body {:*** 1} :content_type "application/json"}]
             ["no media type"
              {:status 201 :body "ok"}
              {:body "ok" :content_type nil}]]]
      (testing case-name
        (actions-rest.tu/do-with-http-setup!
         (constantly response) {}
         (fn [_base-url _requests]
           (is (= expected (select-keys (:response (test-run :crowberto 200 {:action (draft) :parameters params}))
                                        [:body :content_type])))))))))

(deftest test-cut-or-masked-json-body-test
  (testing "JSON cut at the cap, as text"
    (actions-rest.tu/do-with-http-setup!
     (constantly (actions-rest.tu/json-response 201 {:s (apply str (repeat (* 3 1024 1024) "a"))})) {}
     (fn [_base-url _requests]
       (let [{:keys [body] :as response} (:response (test-run :crowberto 200 {:action (draft) :parameters params}))]
         (is (=? {:content_type "text/plain" :truncated true} response))
         (is (str/starts-with? body "{\"s\":\"aaa"))))))
  (testing "a secret in a number, which masking leaves as text"
    (actions-rest.tu/do-with-http-setup!
     (constantly (actions-rest.tu/json-response 201 {:n 12345})) {:secret-value "12345"}
     (fn [_base-url _requests]
       (is (= {:body "{\"n\":***}" :content_type "text/plain"}
              (select-keys (:response (test-run :crowberto 200 {:action (draft) :parameters params}))
                           [:body :content_type])))))))

(deftest test-request-body-test
  (testing "a request without a body has no media type, and a text body its own"
    (actions-rest.tu/do-with-http-setup!
     (constantly (actions-rest.tu/json-response 201 {})) {}
     (fn [_base-url _requests]
       (doseq [[case-name body expected] [["no body" nil {:body nil :content_type nil}]
                                          ["a text body" {:type "text" :content "Hi"}
                                           {:body "Hi" :content_type "text/plain"}]]]
         (testing case-name
           (is (= expected
                  (select-keys (:request (test-run :crowberto 200
                                                   {:action     (update-in (draft) [:http_action :request]
                                                                           #(if body (assoc % :body body) (dissoc % :body)))
                                                    :parameters params}))
                               [:body :content_type])))))))))

(deftest test-before-the-request-test
  (testing "what stops the request from being built is an error of the endpoint, and nothing is sent"
    (actions-rest.tu/do-with-http-setup!
     actions-rest.tu/approved {:secret-name "other_token"}
     (fn [_base-url requests]
       (testing "invalid parameters"
         (is (=? {:error-code "invalid-parameters" :errors {:discount_pct string?}}
                 (test-run :crowberto 400 {:action (draft) :parameters (assoc params :discount_pct 60)}))))
       (testing "an invalid draft, which needs no name"
         (let [errors (:errors (test-run :crowberto 400 {:action (assoc-in (draft) [:http_action :request :url]
                                                                           "{{variables.crm_base_url}}/{{params.nope}}")
                                                         :parameters params}))]
           (is (=? {:http_action.parameters string?} errors))
           (is (not (contains? errors :name)))))
       (testing "a secret that isn't set"
         (is (=? {:error-code "not-configured" :message #".*crm_api_token.*"}
                 (test-run :crowberto 400 {:action (draft) :parameters params}))))
       (is (empty? @requests))))))

(deftest test-request-shape-test
  (actions-rest.tu/do-with-http-action!
   (actions-rest.tu/request-discount) actions-rest.tu/approved
   (fn [action requests]
     (testing "a saved action, a draft, or both"
       (test-run :crowberto 400 {:parameters params}))
     (testing "an action that isn't an HTTP action, alone or with a draft"
       (mt/with-temp [:model/Action {other-id :id} {:type :implicit :name "Create venue"}
                      :model/ImplicitAction _ {:action_id other-id :kind "row/create" :table_id (mt/id :venues)}]
         (test-run :crowberto 400 {:action_id other-id})
         (test-run :crowberto 400 {:action_id other-id :action (draft) :parameters params})))
     (testing "an invalid draft of a saved action, which is checked as a draft alone is"
       (is (=? {:errors {:http_action.parameters string?}}
               (test-run :crowberto 400 {:action_id  (:id action)
                                         :action     (assoc-in (draft) [:http_action :request :url]
                                                               "{{variables.crm_base_url}}/{{params.nope}}")
                                         :parameters params}))))
     (testing "an action that doesn't exist"
       (test-run :crowberto 404 {:action_id Integer/MAX_VALUE}))
     (is (empty? @requests)))))

(deftest test-draft-of-saved-action-test
  (testing "a draft sent with a saved action's id runs as that action, with the draft's definition"
    (actions-rest.tu/do-with-http-action!
     (assoc-in (actions-rest.tu/request-discount) [:http_action :request :headers :X-Action] "{{action.entity_id}}")
     actions-rest.tu/approved
     (fn [action requests]
       (let [edited (assoc-in (select-keys action [:type :http_action]) [:http_action :request :headers :X-Draft] "yes")]
         (test-run :crowberto 200 {:action_id (:id action) :action edited :parameters params})
         (testing "the request is the draft's, with the action's entity id"
           (is (=? {"x-draft" "yes" "x-action" (:entity_id action)} (:headers (last @requests)))))
         (testing "the audit row names the action"
           (is (= (:id action)
                  (t2/select-one-fn :action_id :model/QueryExecution {:order-by [[:id :desc]]})))))))))

(defn- github-draft [definition]
  {:action {:type                 "http_action_provider"
            :http_action_provider (merge {:template "github/create_issue"
                                          :config   {:owner "metabase" :repo "support"}}
                                         definition)}})

(defn- generate [status contents]
  (mt/user-http-request :crowberto :post status "ee/http-action/generate" {:contents contents}))

(defn- synced-file
  "The text of the file remote sync compares with git for the Action with `id`: its row as the remote sync object job
  selects it, exported."
  [id]
  (serialization/entity-yaml
   (first (serialization/export-batch :model/Action (t2/select (into [:model/Action] (serialization/columns :model/Action))
                                                               :id id)))))

(deftest generate-test
  (mt/with-premium-features #{:data-apps}
    (mt/with-model-cleanup [:model/Action]
      (doseq [[file-name path] [["request_discount.yaml" "collections/data_actions/requestdiscount.yaml"]
                                ["file_bug_report.yaml" "collections/data_actions/filebugreport.yaml"]]
              :let [text      (slurp (io/resource (str "http_actions/" file-name)))
                    entity    (serialization/parse-entity-yaml text)
                    generated (generate 200 text)]]
        (testing (str file-name ": nothing is saved")
          (is (not (t2/exists? :model/Action :entity_id (:entity_id entity)))))
        (testing (str file-name ": the hand-written file as remote sync writes it once a pull reads it, at its path")
          (is (not= text (:contents generated)))
          (is (= {:path path :contents (synced-file (:id (first (serialization/load :model/Action [entity]))))}
                 generated)))
        (testing (str file-name ": a generated file comes back as it is")
          (is (= generated (generate 200 (:contents generated)))))))))

(deftest generate-in-folder-test
  (mt/with-premium-features #{:data-apps}
    (mt/with-temp [:model/Collection {folder-eid :entity_id} {:namespace "data-actions" :name "Discounts"}]
      (let [entity    (assoc (actions-rest.tu/request-discount-entity) :collection_id folder-eid)
            generated (generate 200 (yaml/generate-string entity))]
        (testing "an action in a data actions folder is written in its folder's directory"
          (is (= "collections/data_actions/discounts/requestdiscount.yaml" (:path generated))))
        (testing "and keeps its folder"
          (is (= folder-eid (:collection_id (serialization/parse-entity-yaml (:contents generated))))))
        (is (not (t2/exists? :model/Action :entity_id (:entity_id entity))))))))

(deftest generate-unknown-folder-test
  (mt/with-premium-features #{:data-apps}
    (let [entity (assoc (actions-rest.tu/request-discount-entity) :collection_id "aFolderNotOnTheInstnc")]
      (testing "an action in a folder the instance doesn't have yet is refused, naming the folder: its path depends on it"
        (is (=? #".*aFolderNotOnTheInstnc.*" (generate 400 (yaml/generate-string entity)))))
      (is (not (t2/exists? :model/Action :entity_id (:entity_id entity)))))))

(deftest generate-refused-test
  (mt/with-premium-features #{:data-apps}
    (let [entity (actions-rest.tu/request-discount-entity)
          file   (fn [f & args] (yaml/generate-string (apply f entity args)))]
      (testing "text that isn't YAML"
        (generate 400 "name: [unclosed"))
      (testing "a file of another type of action"
        (generate 400 (file assoc :type "query")))
      (testing "a key a pull would drop without a word"
        (is (=? #".*colection_id.*" (generate 400 (file assoc :colection_id "abc")))))
      (testing "what a save refuses: a key the definition doesn't declare, and a name that isn't an identifier"
        (is (=? {:errors {(keyword "http_action.parameters[0].hiden") "disallowed key"}}
                (generate 400 (file assoc-in [:http_action :parameters 0 :hiden] true))))
        (is (=? {:errors {:name string?}}
                (generate 400 (file assoc :name "request discount")))))
      (testing "a template that doesn't exist, which a save refuses though a pull keeps it"
        (is (=? {:errors {:http_action_provider.template string?}}
                (generate 400 (yaml/generate-string
                               (assoc-in (actions-rest.tu/request-discount-entity "file_bug_report.yaml")
                                         [:http_action_provider :template] "nope/nothing"))))))
      (testing "a file the Action's schema refuses"
        (is (=? #".*neither query nor implicit.*" (generate 400 (file assoc :query [])))))
      (testing "a file without an entity id, which a pull would give a new one each time"
        (is (=? #".*entity_id.*" (generate 400 (file dissoc :entity_id)))))
      (is (not (t2/exists? :model/Action :entity_id (:entity_id entity)))))))

(defn- admin-only-routes
  "Each admin-only route of the HTTP action endpoints, as `[method path body]`, one clearing the cache of `action`."
  [action]
  [[:post "ee/http-action/test" {:action (draft) :parameters params}]
   [:post "ee/http-action/resolve" (github-draft {})]
   [:get "ee/http-action/template" {}]
   [:post (format "ee/http-action/%d/cache/invalidate" (:id action)) {}]
   [:post "ee/http-action/generate" {:contents @actions-rest.tu/request-discount-yaml}]])

(deftest admin-only-routes-refused-test
  (actions-rest.tu/do-with-http-action!
   (actions-rest.tu/request-discount) actions-rest.tu/approved
   (fn [action requests]
     (doseq [[method path body] (admin-only-routes action)]
       (testing (str method " " path)
         (testing "for a non-admin"
           (mt/user-http-request :rasta method 403 path body))
         (testing "for a request a data app sends, even an admin's"
           (mt/user-http-request :crowberto method 403 path
                                 {:request-options {:headers {"x-metabase-client" "data-app"}}} body))
         (testing "without the data apps feature"
           (mt/with-premium-features #{}
             (mt/user-http-request :crowberto method 402 path body)
             (testing "to a non-admin too, as every /api/ee/ route checks the feature first"
               (mt/user-http-request :rasta method 402 path body))))))
     (is (empty? @requests))
     (is (nil? (t2/select-one-fn :cache_invalidated_at :model/Action :id (:id action)))))))

(defn- action-events!
  "The data of the action events the fake collector got since the last call, which clears it."
  []
  (filterv #(str/starts-with? (get % "event") "action_") (map :data (snowplow-test/pop-event-data-and-user-id!))))

(deftest snowplow-test
  (testing "running an HTTP action sends an event its schema accepts"
    (actions-rest.tu/do-with-http-action!
     (actions-rest.tu/request-discount) actions-rest.tu/approved
     (fn [action _requests]
       (snowplow-test/with-fake-snowplow-collector
         (testing "from a data app, for a call that fails after it too"
           (actions-rest.tu/call! :rasta 200 action)
           (actions-rest.tu/call! :rasta 400 action {"deal_id" "five"})
           (let [[data :as events] (action-events!)]
             (is (= (repeat 2 {"event"     "action_executed"
                               "source"    "data_app"
                               "type"      "http_action"
                               "action_id" (:id action)})
                    events))
             (is (nil? (snowplow-test/schema-violation :snowplow/action data)))))
         (testing "from the test of a saved action, of a draft of it, and of a draft, which has no id"
           (test-run :crowberto 200 {:action_id (:id action) :parameters params})
           (test-run :crowberto 200 {:action_id (:id action) :action (draft) :parameters params})
           (test-run :crowberto 200 {:action (draft) :parameters params})
           (let [[saved _ drafted :as events] (action-events!)]
             (is (= [{"event" "action_executed" "source" "admin_test" "type" "http_action" "action_id" (:id action)}
                     {"event" "action_executed" "source" "admin_test" "type" "http_action" "action_id" (:id action)}
                     {"event" "action_executed" "source" "admin_test" "type" "http_action"}]
                    events))
             (is (nil? (snowplow-test/schema-violation :snowplow/action saved)))
             (is (nil? (snowplow-test/schema-violation :snowplow/action drafted)))))
         (testing "creating one sends an event its schema accepts too"
           (mt/with-model-cleanup [:model/Action]
             (mt/user-http-request :crowberto :post 200 "action" (actions-rest.tu/request-discount))
             (let [[created :as events] (action-events!)]
               (is (=? [{"event" "action_created" "type" "http_action"}] events))
               (is (nil? (snowplow-test/schema-violation :snowplow/action created))))))))))
  (testing "the action schema accepts every action type"
    (doseq [action-type ["implicit" "query" "http_action" "http_action_provider"]]
      (is (nil? (snowplow-test/schema-violation :snowplow/action
                                                {"event" "action_created" "type" action-type "action_id" 1}))))))

(defn- dashcard
  [action-id]
  {:id -1 :size_x 4 :size_y 4 :row 0 :col 0 :card_id nil :action_id action-id})

(deftest dashcard-save-refused-test
  (testing "a dashcard can't hold an HTTP action, which runs only in data apps"
    (actions-rest.tu/do-with-http-action!
     (actions-rest.tu/request-discount) actions-rest.tu/approved
     (fn [action _requests]
       (mt/with-temp [:model/Dashboard     {dashboard-id :id}           {}
                      :model/Action        {implicit-id :id}            {:type :implicit :name "Create venue"}
                      :model/ImplicitAction _                           {:action_id implicit-id :kind "row/create"
                                                                         :table_id  (mt/id :venues)}
                      :model/DashboardCard {dashcard-id :id :as stored} {:dashboard_id dashboard-id
                                                                         :action_id    implicit-id}]
         (let [path (str "dashboard/" dashboard-id)]
           (testing "when added"
             (is (=? #".*HTTP action.*"
                     (mt/user-http-request :crowberto :put 400 path
                                           {:dashcards [(select-keys stored [:id :size_x :size_y :row :col :action_id])
                                                        (dashcard (:id action))]
                                            :tabs      []}))))
           (testing "when an existing dashcard is pointed at one"
             (mt/user-http-request :crowberto :put 400 path
                                   {:dashcards [(assoc (dashcard (:id action)) :id dashcard-id)] :tabs []}))
           (is (= [implicit-id] (t2/select-fn-vec :action_id :model/DashboardCard :dashboard_id dashboard-id)))
           (testing "when imported"
             (is (=? {:status-code 400}
                     (try
                       (dashboard-card/create-dashboard-cards! [{:dashboard_id dashboard-id :action_id (:id action)
                                                                 :row 0 :col 0 :size_x 4 :size_y 4}]
                                                               {:writer :import})
                       nil
                       (catch ExceptionInfo e
                         (ex-data e))))))
           (testing "while other actions still go on dashcards"
             (mt/user-http-request :crowberto :put 200 path {:dashcards [(dashcard implicit-id)] :tabs []}))))))))

(deftest dependencies-test
  (testing "an HTTP action depends on the stored secret and variable it names"
    (actions-rest.tu/do-with-http-action!
     (actions-rest.tu/request-discount) actions-rest.tu/approved
     (fn [action _requests]
       (let [{:keys [hydrate] :as spec} (dependencies/entity-spec :action)
             hydrated                   (first (hydrate [(actions/select-action :id (:id action))]))]
         (is (= {:http-action-secret   #{(t2/select-one-pk :model/HttpRequestSecret :name "crm_api_token")}
                 :http-action-variable #{(t2/select-one-pk :model/HttpRequestVariable :name "crm_base_url")}}
                ((:dependencies spec) hydrated))))))))

;;; ------------------------------------------------ action/resolve -------------------------------------------------

(defn- resolve-request [user status body & request-options]
  (apply mt/user-http-request user :post status "ee/http-action/resolve" (concat request-options [body])))

(deftest resolve-github-draft-test
  (let [{:keys [http_action variable_defaults]} (resolve-request :crowberto 200 (github-draft {}))]
    (is (=? {:request   {:method "POST"
                         :url    "{{variables.github_api_url}}/repos/metabase/support/issues"}
             :secrets   ["github_token"]
             :variables ["github_api_url"]}
            http_action))
    (is (= {:github_api_url "https://api.github.com"} variable_defaults))))

(deftest resolve-binding-test
  (let [{:keys [http_action variable_defaults]}
        (resolve-request :crowberto 200 (github-draft {:variables {:github_api_url "ghes_api_url"}}))]
    (is (= {:ghes_api_url "https://api.github.com"} variable_defaults))
    (is (= ["ghes_api_url"] (:variables http_action)))))

(deftest resolve-errors-test
  (testing "an unknown template"
    (is (=? {:errors {:http_action_provider.template string?}}
            (resolve-request :crowberto 400 (github-draft {:template "github/nope"}))))))

(deftest resolve-cache-refusal-test
  (let [resolved #(resolve-request :crowberto 200 {:action %})
        refusal  #(:cache_refusal (resolved (update-in (draft) [:http_action :request] %)))]
    (testing "a draft whose request can't cache answers why, though it sets no cache"
      (is (= "A PUT request writes, so it can't cache its result."
             (refusal #(-> % (assoc :method "PUT") (update :headers dissoc :X-Idempotency-Key)))))
      (is (= "A request that sends {{request.id}}, an idempotency key, can't cache its result."
             (refusal identity))))
    (testing "a GET draft answers none"
      (is (not (contains? (resolved {:type "http_action_provider" :http_action_provider {:template "github/get_issue"}})
                          :cache_refusal))))))

(defn- invalidate-cache
  "The answer to `user`'s request to clear the result cache of the action with `id`, its id or entity id."
  [user status id & request-options]
  (apply mt/user-http-request user :post status (format "ee/http-action/%s/cache/invalidate" id) request-options))

(defn- answered-at
  "The `cache_invalidated_at` of the API answer `response`, as an instant."
  [response]
  (t/instant (t/offset-date-time (:cache_invalidated_at response))))

(defn- cache-invalidated-at
  "When the result cache of the action with `id` was last cleared, as an instant, or nil."
  [id]
  (some-> (t2/select-one-fn :cache_invalidated_at :model/Action :id id) t/instant))

(deftest invalidate-cache-endpoint-test
  (mt/with-premium-features #{:data-apps}
    ;; a past update time, since the test's transaction would give a write through the model the same `now()`
    (mt/with-temp [:model/Action {id :id eid :entity_id} (assoc (actions-rest.tu/request-discount)
                                                                :updated_at (t/offset-date-time "2026-01-01T00:00:00Z"))
                   :model/Action {query-id :id}          {:type :query :name "Query action"}]
      (let [updated-at (t2/select-one-fn :updated_at :model/Action :id id)]
        (testing "a superuser's clear sets the time to now and answers it"
          (let [before   (t/instant)
                response (volatile! nil)
                topics   (events.tu/published-topics! #(vreset! response (invalidate-cache :crowberto 200 id)))
                cleared  (answered-at @response)]
            (is (= [:cache_invalidated_at] (keys @response)))
            (is (not (t/before? cleared (t/minus before (t/millis 1)))))
            (is (not (t/after? cleared (t/instant))))
            (is (= cleared (cache-invalidated-at id)))
            (testing "as runtime state: the action's update time stays and no update event is published"
              (is (= updated-at (t2/select-one-fn :updated_at :model/Action :id id)))
              (is (not (some #{:event/action-update} topics))))
            (testing "a later clear, by entity id, moves it forward"
              (let [later (answered-at (invalidate-cache :crowberto 200 eid))]
                (is (t/after? later cleared))
                (is (= later (cache-invalidated-at id)))))))
        (testing "the action shows when its cache was last cleared"
          (is (= (cache-invalidated-at id) (answered-at (mt/user-http-request :crowberto :get 200 (str "action/" id))))))
        (testing "an update of the action can't set the time"
          (let [cleared (cache-invalidated-at id)]
            (mt/user-http-request :crowberto :put 200 (str "action/" id)
                                  {:description "Asks for a discount" :cache_invalidated_at "2020-01-01T00:00:00Z"})
            (is (= cleared (cache-invalidated-at id)))))
        (testing "only for an HTTP action"
          (invalidate-cache :crowberto 404 query-id)
          (is (nil? (cache-invalidated-at query-id))))
        (testing "only for an action that exists"
          (invalidate-cache :crowberto 404 Integer/MAX_VALUE))
        (testing "an instance where remote sync keeps HTTP actions read-only still clears, as the time isn't synced"
          (mt/with-dynamic-fn-redefs [remote-sync/current-worktree-read-only? (constantly true)]
            (is (false? (:can_write (mt/user-http-request :crowberto :get 200 (str "action/" id)))))
            (invalidate-cache :crowberto 200 id)))))))

(deftest invalidate-cache-worktree-test
  (worktree.tu/with-worktree [worktree-id]
    (mt/with-additional-premium-features #{:data-apps}
      (mdb/with-worktree-scope worktree-id
        (mt/with-temp [:model/Action {id :id} (actions-rest.tu/request-discount)]
          (testing "the main app finds no action of another worktree to clear"
            (invalidate-cache :crowberto 404 id)
            (is (nil? (cache-invalidated-at id))))
          (testing "a request in the worktree clears it there"
            (invalidate-cache :crowberto 200 id (worktree.tu/worktree-request-options worktree-id))
            (is (some? (cache-invalidated-at id)))))))))
