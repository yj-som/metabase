(ns metabase-enterprise.http-request.api-test
  (:require
   [clojure.string :as str]
   [clojure.test :refer :all]
   [metabase-enterprise.http-request.core :as http-request]
   [metabase.api.macros :as api.macros]
   [metabase.api.open-api :as open-api]
   [metabase.mcp.v2.test-util :as mcp.tu]
   [metabase.test :as mt]
   [toucan2.core :as t2])
  (:import
   (clojure.lang MultiFn)))

(set! *warn-on-reflection* true)

(use-fixtures :each (fn [thunk] (mt/with-premium-features #{:data-apps} (thunk))))

(def ^:private secret-body
  {:name "crm_api_token" :value "token-123" :allowed_hosts ["https://api.example.com"]})

(defn- do-with-usages
  "Call `thunk` with a consumer of [[http-request/usages]] that answers `result`."
  [result thunk]
  (.addMethod ^MultiFn http-request/usages ::test-consumer (constantly result))
  (try
    (thunk)
    (finally
      (remove-method http-request/usages ::test-consumer))))

(defn- listed
  "The item named `item-name` that `user` gets from the list at `path`."
  [user path item-name]
  (some #(when (= item-name (:name %)) %) (mt/user-http-request user :get 200 path)))

(defn- stored-value
  "The value of the secret named `secret-name`, as the sender reads it."
  [secret-name]
  (get-in (http-request/secret-values [secret-name]) [secret-name :value]))

(deftest secret-value-never-returned-test
  (mt/with-model-cleanup [:model/HttpRequestSecret]
    (let [created   (mt/user-http-request :crowberto :post 200 "ee/http-request/secret" secret-body)
          path      (str "ee/http-request/secret/" (:id created))
          responses {"POST"     created
                     "GET list" (mt/user-http-request :crowberto :get 200 "ee/http-request/secret")
                     "GET"      (mt/user-http-request :crowberto :get 200 path)
                     "PUT"      (mt/user-http-request :crowberto :put 200 path {:value "token-456"})}]
      (doseq [[route response] responses]
        (testing route
          (is (not-any? #(contains? % :value) (if (map? response) [response] response)))
          (is (not (str/includes? (pr-str response) "token-123")))
          (is (not (str/includes? (pr-str response) "token-456")))))
      (is (= "token-456" (stored-value "crm_api_token"))))))

(deftest secret-crud-test
  (mt/with-model-cleanup [:model/HttpRequestSecret]
    (let [{:keys [id] :as created} (mt/user-http-request :crowberto :post 200 "ee/http-request/secret" secret-body)
          path                     (str "ee/http-request/secret/" id)]
      (testing "a created secret is set, with its creator and hosts"
        (is (=? {:name          "crm_api_token"
                 :allowed_hosts ["https://api.example.com"]
                 :set           true
                 :creator       {:id (mt/user->id :crowberto)}}
                created))
        (is (=? {:id id :name "crm_api_token" :set true} (mt/user-http-request :crowberto :get 200 path))))
      (testing "a secret needs a value and an allowed host"
        (mt/user-http-request :crowberto :post 400 "ee/http-request/secret" (assoc secret-body :name "other" :value ""))
        (mt/user-http-request :crowberto :post 400 "ee/http-request/secret" (assoc secret-body :name "other" :allowed_hosts [])))
      (testing "a rename without a value keeps it"
        (is (=? {:name "crm_token"} (mt/user-http-request :crowberto :put 200 path {:name "crm_token" :value ""})))
        (is (= "token-123" (stored-value "crm_token"))))
      (testing "a deleted secret is gone"
        (mt/user-http-request :crowberto :delete 204 path)
        (is (not (t2/exists? :model/HttpRequestSecret :id id)))
        (mt/user-http-request :crowberto :get 404 path)
        (mt/user-http-request :crowberto :put 404 path {:value "x"})
        (mt/user-http-request :crowberto :delete 404 path)))))

(deftest allowed-hosts-are-origins-test
  (mt/with-model-cleanup [:model/HttpRequestSecret]
    (testing "a host without a scheme, or an origin with a path, is refused, naming the field"
      (doseq [hosts [["api.github.com"] ["https://api.github.com/"] ["https://api.github.com/repos"]
                     ["ftp://api.github.com"] ["https://api.github.com\n"]]]
        (testing (pr-str hosts)
          (is (=? {:errors {:allowed_hosts string?}}
                  (mt/user-http-request :crowberto :post 400 "ee/http-request/secret"
                                        (assoc secret-body :allowed_hosts hosts)))))))))

(deftest changing-hosts-needs-value-test
  (mt/with-model-cleanup [:model/HttpRequestSecret]
    (let [{:keys [id]} (mt/user-http-request :crowberto :post 200 "ee/http-request/secret" secret-body)
          path         (str "ee/http-request/secret/" id)
          hosts        #(:allowed_hosts (mt/user-http-request :crowberto :get 200 path))]
      (testing "new hosts without the value are refused, naming the reason"
        (doseq [body [{:allowed_hosts ["https://evil.example.com"]}
                      {:allowed_hosts ["https://evil.example.com"] :value ""}
                      {:allowed_hosts ["https://evil.example.com"] :value nil}]]
          (testing (pr-str body)
            (is (= "Changing the allowed hosts of a secret requires its value."
                   (mt/user-http-request :crowberto :put 400 path body)))))
        (is (= ["https://api.example.com"] (hosts))))
      (testing "the same hosts in another case and order need no value"
        (mt/user-http-request :crowberto :put 200 path {:allowed_hosts ["HTTPS://API.EXAMPLE.COM"]})
        (is (= "token-123" (stored-value "crm_api_token"))))
      (testing "new hosts with the value are kept"
        (mt/user-http-request :crowberto :put 200 path {:allowed_hosts ["https://new.example.com"] :value "token-456"})
        (is (= ["https://new.example.com"] (hosts)))
        (is (= "token-456" (stored-value "crm_api_token")))))))

(deftest name-format-test
  (mt/with-model-cleanup [:model/HttpRequestSecret :model/HttpRequestVariable]
    (doseq [[path body kind] [["ee/http-request/secret" secret-body "A secret"]
                              ["ee/http-request/variable"
                               {:name "crm_api_token" :value "https://crm.example.com"}
                               "A variable"]]]
      (testing path
        (doseq [bad ["1abc" "_abc" "crm-api-token" "crm.api" "abc\n" ""]]
          (testing (pr-str bad)
            (mt/user-http-request :crowberto :post 400 path (assoc body :name bad))))
        (is (=? {:name "crm_api_token"} (mt/user-http-request :crowberto :post 200 path body)))
        (testing "a second one with the same name, in any case, is refused"
          (is (= (str kind " named CRM_API_TOKEN already exists.")
                 (mt/user-http-request :crowberto :post 400 path (assoc body :name "CRM_API_TOKEN")))))))))

(deftest ^:parallel openapi-test
  (let [paths     (:paths (open-api/open-api-spec (api.macros/ns-handler 'metabase-enterprise.http-request.api)
                                                  "/api/ee/http-request"))
        required  #(set (map name (get-in paths [% :post :requestBody :content "application/json" :schema :required])))
        responses #(pr-str (get-in paths [%1 %2 :responses]))]
    (testing "secrets and variables have routes of their own, each documenting the body it takes"
      (is (= #{"name" "value" "allowed_hosts"} (required "/api/ee/http-request/secret")))
      (is (= #{"name" "value"} (required "/api/ee/http-request/variable"))))
    (testing "and answering with its own kind only"
      (doseq [[path method] [["/api/ee/http-request/secret" :get] ["/api/ee/http-request/secret/{id}" :get]]]
        (is (str/includes? (responses path method) "http-request.api.secret"))
        (is (not (str/includes? (responses path method) "http-request.api.variable")))))))

(deftest variable-crud-test
  (mt/with-model-cleanup [:model/HttpRequestVariable]
    (let [{:keys [id] :as created} (mt/user-http-request :crowberto :post 200 "ee/http-request/variable"
                                                         {:name "crm_base_url" :value "https://crm.example.com"})
          path                     (str "ee/http-request/variable/" id)]
      (testing "a variable is readable"
        (is (=? {:name "crm_base_url" :value "https://crm.example.com" :set true
                 :creator {:id (mt/user->id :crowberto)}}
                created))
        (is (=? {:value "https://crm.example.com"} (listed :crowberto "ee/http-request/variable" "crm_base_url")))
        (is (= {"crm_base_url" "https://crm.example.com"} (http-request/variable-values ["crm_base_url"]))))
      (testing "an update replaces the value, also with an empty one"
        (is (=? {:value "https://staging.example.com"}
                (mt/user-http-request :crowberto :put 200 path {:value "https://staging.example.com"})))
        (is (=? {:value ""} (mt/user-http-request :crowberto :put 200 path {:value ""}))))
      (testing "a deleted value is gone"
        (mt/user-http-request :crowberto :delete 204 path)
        (mt/user-http-request :crowberto :get 404 path)))))

(deftest not-set-rows-test
  (mt/with-model-cleanup [:model/HttpRequestSecret :model/HttpRequestVariable]
    (let [used-by          [{:id 1 :name "Create ticket"}]
          variable-used-by (conj used-by {:id 2 :name "Post a message" :default "https://crm.example.com"})]
      (do-with-usages
       {:secrets {"crm_api_token" used-by} :variables {"crm_base_url" variable-used-by}}
       (fn []
         (testing "a used name that is not set is listed by its name, without the items that use it"
           (is (= {:name "crm_api_token" :set false}
                  (listed :crowberto "ee/http-request/secret" "crm_api_token")))
           (is (= {:name "crm_base_url" :set false}
                  (listed :crowberto "ee/http-request/variable" "crm_base_url"))))
         (testing "once set, it is listed once, without the items that use it, which the dependency graph holds"
           (let [{secret-id :id}   (mt/user-http-request :crowberto :post 200 "ee/http-request/secret" secret-body)
                 {variable-id :id} (mt/user-http-request :crowberto :post 200 "ee/http-request/variable"
                                                         {:name "crm_base_url" :value "https://crm.example.com"})]
             (doseq [[path id row-name] [["ee/http-request/secret" secret-id "crm_api_token"]
                                         ["ee/http-request/variable" variable-id "crm_base_url"]]]
               (testing path
                 (let [row (listed :crowberto path row-name)]
                   (is (=? {:id id :set true} row))
                   (is (not (contains? row :used_by))))
                 (is (= 1 (count (filter (comp #{row-name} :name) (mt/user-http-request :crowberto :get 200 path)))))
                 (is (not (contains? (mt/user-http-request :crowberto :get 200 (str path "/" id)) :used_by))))))))))))

(deftest variable-defaults-test
  (mt/with-model-cleanup [:model/HttpRequestVariable]
    (let [all-default [{:id 1 :name "Create an issue" :default "https://b.example.com"}
                       {:id 2 :name "List issues" :default "https://a.example.com"}
                       {:id 3 :name "Get an issue" :default "https://b.example.com"}]
          defaults    ["https://a.example.com" "https://b.example.com"]
          path        "ee/http-request/variable"]
      (do-with-usages
       {:variables {"api_url" all-default}}
       (fn []
         (testing "a name that every item using it has a default for has those defaults, each once, sorted"
           (is (= {:name     "api_url"
                   :set      false
                   :defaults defaults}
                  (listed :crowberto path "api_url"))))
         (testing "and so does the stored variable of that name, listed and read"
           (let [{:keys [id] :as created} (mt/user-http-request :crowberto :post 200 path
                                                                {:name "api_url" :value "https://c.example.com"})]
             (is (=? {:defaults defaults} created))
             (is (=? {:id id :defaults defaults} (listed :crowberto path "api_url")))
             (is (=? {:defaults defaults} (mt/user-http-request :crowberto :get 200 (str path "/" id))))))))
      (do-with-usages
       {:variables {"api_url" (conj all-default {:id 4 :name "Raw request"})} :secrets {"crm_api_token" all-default}}
       (fn []
         (testing "an item without a default leaves the name without defaults, as that item fails instead"
           (let [{:keys [id] :as row} (listed :crowberto path "api_url")]
             (is (not (contains? row :defaults)))
             (is (not (contains? (mt/user-http-request :crowberto :get 200 (str path "/" id)) :defaults)))))
         (testing "a secret has no defaults"
           (is (not (contains? (listed :crowberto "ee/http-request/secret" "crm_api_token") :defaults)))))))))

(defn- routes
  "Each route of the secret and variable endpoints, as `[method path body]`, for the stored secret and variable."
  [secret-id variable-id]
  [[:get    "ee/http-request/secret"                      nil]
   [:post   "ee/http-request/secret"                      (assoc secret-body :name "other_token")]
   [:get    (str "ee/http-request/secret/" secret-id)     nil]
   [:put    (str "ee/http-request/secret/" secret-id)     {:value "token-456"}]
   [:delete (str "ee/http-request/secret/" secret-id)     nil]
   [:get    "ee/http-request/variable"                    nil]
   [:post   "ee/http-request/variable"                    {:name "other_url" :value "https://other.example.com"}]
   [:get    (str "ee/http-request/variable/" variable-id) nil]
   [:put    (str "ee/http-request/variable/" variable-id) {:value "https://other.example.com"}]
   [:delete (str "ee/http-request/variable/" variable-id) nil]])

(deftest routes-refused-test
  (mt/with-temp [:model/HttpRequestSecret   {secret-id :id}   {:name          "crm_api_token"
                                                               :value         "token-123"
                                                               :allowed_hosts ["https://api.example.com"]}
                 :model/HttpRequestVariable {variable-id :id} {:name "crm_base_url" :value "https://crm.example.com"}]
    (let [stored (fn [] [(t2/select :model/HttpRequestSecret) (t2/select :model/HttpRequestVariable)])
          before (stored)]
      (doseq [[method path body] (routes secret-id variable-id)
              :let [request (fn [user status & request-options]
                              (apply mt/user-http-request user method status path
                                     (concat request-options (some-> body vector))))]]
        (testing (str method " " path)
          (testing "is refused to a non-admin"
            (is (= "You don't have permissions to do that." (request :rasta 403))))
          (testing "is refused to a data app's request, even an admin's"
            (is (= "scope_not_permitted"
                   (:error (request :crowberto 403 {:request-options {:headers {"x-metabase-client" "data-app"}}})))))
          (testing "is refused to an MCP client's token, even an admin's holding every MCP scope"
            (mcp.tu/do-with-bearer-token!
             mcp.tu/all-scopes
             (fn [headers]
               (is (= "scope_not_permitted"
                      (:error (apply mt/client method 403 path {:request-options {:headers headers}}
                                     (some-> body vector))))))))
          (mt/with-premium-features #{}
            (testing "is refused to an admin without the data apps feature, named as the /api/ee/ routes name it"
              (mt/assert-has-premium-feature-error "Data Apps" (request :crowberto 402)))
            (testing "and to a non-admin, as every /api/ee/ route checks the feature first"
              (request :rasta 402)))))
      (testing "a non-admin's invalid body is refused as a non-admin's, before the body is checked"
        (doseq [path ["ee/http-request/secret" "ee/http-request/variable"]]
          (is (= "You don't have permissions to do that."
                 (mt/user-http-request :rasta :post 403 path {:name "1abc"})))))
      (testing "and nothing changes"
        (is (= before (stored)))
        (is (= "token-123" (stored-value "crm_api_token")))
        (is (= {"crm_base_url" "https://crm.example.com"} (http-request/variable-values ["crm_base_url"])))))))

(deftest unset-rows-test
  (mt/with-model-cleanup [:model/HttpRequestSecret :model/HttpRequestVariable]
    (let [secret-id   (t2/insert-returning-pk! :model/HttpRequestSecret {:name "unset_token" :allowed_hosts []})
          variable-id (t2/insert-returning-pk! :model/HttpRequestVariable {:name "unset_url"})
          used-by     [{:id 1 :name "Create ticket"}]]
      (do-with-usages
       {:secrets {"unset_token" used-by} :variables {"unset_url" used-by}}
       (fn []
         (testing "a stored secret or variable without a value is listed and read by its id, as not set"
           (is (=? {:id secret-id :set false} (listed :crowberto "ee/http-request/secret" "unset_token")))
           (is (=? {:id variable-id :set false :value nil}
                   (mt/user-http-request :crowberto :get 200 (str "ee/http-request/variable/" variable-id)))))
         (testing "a secret that isn't set takes allowed hosts with a value, and is set"
           (is (=? {:set true :allowed_hosts ["https://api.example.com"]}
                   (mt/user-http-request :crowberto :put 200 (str "ee/http-request/secret/" secret-id)
                                         {:value "token-123" :allowed_hosts ["https://api.example.com"]}))))
         (testing "a variable is set by a value, and unset by none"
           (is (=? {:set true :value "https://a.example.com"}
                   (mt/user-http-request :crowberto :put 200 (str "ee/http-request/variable/" variable-id)
                                         {:value "https://a.example.com"})))
           (is (=? {:id variable-id :set false :value nil}
                   (mt/user-http-request :crowberto :put 200 (str "ee/http-request/variable/" variable-id)
                                         {:value nil}))))
         (testing "deleting a secret that is used keeps one that isn't set for its name"
           (mt/user-http-request :crowberto :delete 204 (str "ee/http-request/secret/" secret-id))
           (is (=? {:set false} (listed :crowberto "ee/http-request/secret" "unset_token")))))))))
