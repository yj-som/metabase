(ns metabase-enterprise.http-request.models-test
  (:require
   [clojure.test :refer :all]
   [metabase-enterprise.http-request.core :as http-request]
   [metabase-enterprise.http-request.models :as models]
   [metabase.app-db.core :as mdb]
   [metabase.events.test-util :as events.tu]
   [metabase.test :as mt]
   [metabase.util.encryption :as encryption]
   [metabase.util.encryption-test :as encryption-test]
   [toucan2.core :as t2]))

(defn- secret-row
  [secret-name]
  {:name secret-name :value "token-123" :allowed_hosts ["https://api.example.com"]})

(defn- raw-value
  "The `value` column of the HttpRequestSecret with `id`, read past the model's transforms."
  [id]
  (t2/select-one-fn :value (t2/table-name :model/HttpRequestSecret) :id id))

(deftest secret-encrypted-test
  ;; Isolated app DB, set up under the key: the shared test DB holds values that the key cannot decrypt.
  (mt/with-temp-empty-app-db [_conn :h2]
    (encryption-test/with-secret-key "secret-key-for-http-request-secrets"
      (mdb/setup-db! :create-sample-content? false)
      (let [[{:keys [id]}] (models/create-http-request-secrets! [(secret-row "crm_api_token")])]
        (testing "the stored value is not the plaintext"
          (is (not= "token-123" (raw-value id)))
          (is (encryption/decryptable-string? (raw-value id))))
        (testing "the sender reads the plaintext"
          (is (= {"crm_api_token" {:value "token-123" :allowed_hosts ["https://api.example.com"]}}
                 (http-request/secret-values ["crm_api_token"]))))))))

(deftest secret-stored-before-a-key-is-encrypted-test
  ;; Isolated app DB: an encryption key is set, so nothing here may touch the shared test DB.
  (mt/with-temp-empty-app-db [_conn :h2]
    (mdb/setup-db! :create-sample-content? false)
    (let [[{:keys [id]}] (encryption-test/with-secret-key nil
                           (models/create-http-request-secrets! [(secret-row "crm_api_token")]))]
      (is (= "token-123" (raw-value id)))
      (encryption-test/with-secret-key "secret-key-for-http-request-secrets"
        (testing "the startup heal encrypts a value stored before the key was set"
          (mdb/encrypt-plaintext-columns!)
          (is (encryption/decryptable-string? (raw-value id)))
          (is (= "token-123" (get-in (http-request/secret-values ["crm_api_token"]) ["crm_api_token" :value]))))))))

(deftest default-select-has-no-value-test
  (mt/with-temp [:model/HttpRequestSecret {id :id} (secret-row "crm_api_token")]
    (is (=? {:name "crm_api_token" :allowed_hosts ["https://api.example.com"]}
            (t2/select-one :model/HttpRequestSecret :id id)))
    (is (not (contains? (t2/select-one :model/HttpRequestSecret :id id) :value)))))

(deftest exact-names-test
  (mt/with-temp [:model/HttpRequestSecret   _ (secret-row "crm_api_token")
                 :model/HttpRequestSecret   _ (assoc (secret-row "other_token") :value "token-456")
                 :model/HttpRequestVariable _ {:name "crm_base_url" :value "https://crm.example.com"}
                 :model/HttpRequestVariable _ {:name "other_url" :value "https://other.example.com"}]
    (testing "only the names asked for, exactly"
      (doseq [[f names expected]
              [[http-request/secret-values ["crm_api_token" "CRM_API_TOKEN" "missing_token"]
                {"crm_api_token" {:value "token-123" :allowed_hosts ["https://api.example.com"]}}]
               [http-request/secret-values [] {}]
               [http-request/variable-values #{"crm_base_url" "CRM_BASE_URL" "missing_url"}
                {"crm_base_url" "https://crm.example.com"}]
               [http-request/variable-values [] {}]
               [http-request/set-names {:secrets   ["crm_api_token" "CRM_API_TOKEN"]
                                        :variables #{"crm_base_url" "missing_url"}}
                {:secrets #{"crm_api_token"} :variables #{"crm_base_url"}}]
               [http-request/set-names {} {:secrets #{} :variables #{}}]]]
        (testing [f names]
          (is (= expected (f names))))))))

(deftest ids-by-name-test
  (mt/with-temp [:model/HttpRequestSecret   {secret-id :id}   (secret-row "crm_api_token")
                 :model/HttpRequestVariable {variable-id :id} {:name "crm_base_url" :value "https://crm.example.com"}]
    (testing "the id of each row named exactly one of the names, for each kind given"
      (is (= {:secrets {"crm_api_token" secret-id}}
             (http-request/ids-by-name {:secrets ["crm_api_token" "CRM_API_TOKEN" "missing_token"]})))
      (is (= {:secrets {"crm_api_token" secret-id} :variables {"crm_base_url" variable-id}}
             (http-request/ids-by-name {:secrets #{"crm_api_token"} :variables ["crm_base_url"]}))))
    (testing "no statement for no names"
      (is (= {:secrets {} :variables {}} (http-request/ids-by-name {:secrets [] :variables []})))
      (is (zero? (events.tu/statement-count! #(http-request/ids-by-name {:secrets [] :variables []})))))))

(deftest allowed-hosts-normalized-test
  (testing "the hosts are kept lower-cased, each once, in order, on create and on update"
    (mt/with-model-cleanup [:model/HttpRequestSecret]
      (let [hosts          ["HTTPS://New.Example.com" "https://new.example.com" "http://Localhost:8080"]
            normalized     ["https://new.example.com" "http://localhost:8080"]
            stored         #(t2/select-one-fn :allowed_hosts :model/HttpRequestSecret :id %)
            [{:keys [id]}] (models/create-http-request-secrets! [(assoc (secret-row "crm_api_token")
                                                                        :allowed_hosts hosts)])]
        (is (= normalized (stored id)))
        (models/update-http-request-secrets! [{:id id :value "token-456" :allowed_hosts ["https://other.example.com"]}])
        (models/update-http-request-secrets! [{:id id :value "token-789" :allowed_hosts hosts}])
        (is (= normalized (stored id)))))))

(deftest names-unique-ignoring-case-test
  (mt/with-model-cleanup [:model/HttpRequestSecret :model/HttpRequestVariable]
    (let [[{secret-id :id}]   (models/create-http-request-secrets! [(secret-row "crm_api_token")])
          [{variable-id :id}] (models/create-http-request-variables!
                               [{:name "crm_base_url" :value "https://crm.example.com"}])]
      (testing "two rows of one call with the same name are refused"
        (is (thrown-with-msg? clojure.lang.ExceptionInfo #"A secret named other_token already exists\."
                              (models/create-http-request-secrets! [(secret-row "other_token")
                                                                    (secret-row "OTHER_TOKEN")]))))
      (testing "a row keeps its own name in another case"
        (models/update-http-request-secrets! [{:id secret-id :name "CRM_API_TOKEN"}])
        (models/update-http-request-variables! [{:id variable-id :name "CRM_BASE_URL"}])
        (is (= "CRM_API_TOKEN" (t2/select-one-fn :name :model/HttpRequestSecret :id secret-id)))
        (is (= "CRM_BASE_URL" (t2/select-one-fn :name :model/HttpRequestVariable :id variable-id)))))))

(deftest write-function-statement-counts-do-not-grow-with-rows-test
  (mt/with-model-cleanup [:model/HttpRequestSecret :model/HttpRequestVariable]
    (doseq [[model create! update! delete! row]
            [[:model/HttpRequestSecret
              models/create-http-request-secrets! models/update-http-request-secrets! models/delete-http-request-secrets!
              #(secret-row (mt/random-name))]
             [:model/HttpRequestVariable
              models/create-http-request-variables! models/update-http-request-variables!
              models/delete-http-request-variables!
              #(hash-map :name (mt/random-name) :value "https://crm.example.com")]]]
      (testing model
        (let [rows        #(vec (repeatedly % row))
              created     #(mapv :id (create! (rows %)))
              update-ids! (fn [ids] (update! (mapv #(hash-map :id % :value "same") ids)))]
          (testing "creating rows"
            (let [measure (fn [n] (let [rows (rows n)] (events.tu/statement-count! #(create! rows))))]
              (measure 1)
              (is (= (measure 2) (measure 6)))))
          (testing "updating rows, some already holding the new value"
            (let [measure (fn [n]
                            (let [ids (created n)]
                              (update-ids! (take-nth 2 ids))
                              (events.tu/statement-count! #(update-ids! ids))))]
              (measure 1)
              (is (= (measure 2) (measure 6)))))
          (testing "deleting rows"
            (let [measure (fn [n] (let [ids (created n)] (events.tu/statement-count! #(delete! ids))))]
              (measure 1)
              (is (= (measure 2) (measure 6))))))))))

(deftest create-sets-a-row-that-isnt-set-test
  (mt/with-model-cleanup [:model/HttpRequestSecret :model/HttpRequestVariable]
    (let [secret-id   (t2/insert-returning-pk! :model/HttpRequestSecret {:name "crm_api_token" :allowed_hosts []})
          variable-id (t2/insert-returning-pk! :model/HttpRequestVariable {:name "crm_base_url"})]
      (testing "creating a name that has a row without a value sets that row, which keeps its id"
        (is (=? [{:id secret-id :name "crm_api_token" :allowed_hosts ["https://api.example.com"]}
                 {:name "other_token"}]
                (models/create-http-request-secrets! [(secret-row "crm_api_token") (secret-row "other_token")])))
        (is (=? [{:id variable-id :name "crm_base_url" :value "https://crm.example.com"}]
                (models/create-http-request-variables! [{:name "crm_base_url" :value "https://crm.example.com"}])))
        (is (= {"crm_api_token" {:value "token-123" :allowed_hosts ["https://api.example.com"]}}
               (select-keys (http-request/secret-values ["crm_api_token"]) ["crm_api_token"]))))
      (testing "a name that differs only in case from a row without a value is still taken"
        (t2/insert! :model/HttpRequestVariable {:name "billing_url"})
        (is (thrown-with-msg? clojure.lang.ExceptionInfo #"A variable named BILLING_URL already exists"
                              (models/create-http-request-variables! [{:name "BILLING_URL" :value "x"}])))))))
