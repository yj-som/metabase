(ns ^:mb/driver-tests metabase.driver.redshift.static-experiment-test
  "THROWAWAY, not for merge. Semantics and timing experiments for sharing static test datasets on Redshift.
  Every result is printed as one `EXPERIMENT {...}` line in the job log. Nothing here asserts on Redshift's behaviour:
  the point is to learn it, and a failed assertion would stop the run early."
  (:require
   [clojure.java.jdbc :as jdbc]
   [clojure.string :as str]
   [clojure.test :refer :all]
   [metabase.driver.sql-jdbc.connection :as sql-jdbc.conn]
   [metabase.driver.sql-jdbc.execute :as sql-jdbc.execute]
   [metabase.driver.sql-jdbc.sync :as sql-jdbc.sync]
   [metabase.driver.sql.test-util.unique-prefix :as sql.tu.unique-prefix]
   [metabase.test :as mt]
   [metabase.test.data.dataset-definitions :as defs]
   [metabase.test.data.interface :as tx]
   [metabase.test.data.redshift :as redshift.tx]
   [metabase.test.data.sql-jdbc.execute :as execute]
   [metabase.test.data.sql-jdbc.load-data :as load-data]
   [metabase.test.data.sql.ddl :as ddl])
  (:import
   (java.sql Connection SQLException)))

(set! *warn-on-reflection* true)

;;; ------------------------------------------------- helpers -------------------------------------------------

(defn- open! ^Connection []
  (jdbc/get-connection (sql-jdbc.conn/connection-details->spec :redshift (tx/dbdef->connection-details :redshift))))

(defn- exec! [^Connection conn ^String sql]
  (with-open [stmt (.createStatement conn)]
    (.execute stmt sql)))

(defn- scalar [^Connection conn ^String sql]
  (with-open [stmt (.createStatement conn)
              rs   (.executeQuery stmt sql)]
    (when (.next rs)
      (.getObject rs 1))))

(defn- ms-since [^long t0]
  (long (/ (- (System/nanoTime) t0) 1e6)))

(defn- attempt
  "Call `f`. A map with `:ok` (its value) or `:error` and `:sqlstate`, and always `:ms`."
  [f]
  (let [t0 (System/nanoTime)]
    (try
      {:ok (f)
       :ms (ms-since t0)}
      (catch SQLException e
        {:error    (str/replace (str (ex-message e)) #"\s+" " ")
         :sqlstate (.getSQLState e)
         :ms       (ms-since t0)})
      (catch Throwable e
        {:error (str (.getName (class e)) ": " (ex-message e))
         :ms    (ms-since t0)}))))

(defn- ok? [result]
  (contains? result :ok))

(defn- on-new-conn
  "Run `(f conn)` on a fresh autocommit connection in another thread. `{:blocked true}` when it has not returned
  within `timeout-ms`."
  [timeout-ms f]
  (let [fut (future
              (attempt #(with-open [c (open!)]
                          (f c))))]
    (deref fut timeout-ms {:blocked true})))

(defn- host []
  (first (str/split (str (:host @redshift.tx/db-connection-details)) #"\.")))

(defn- report! [exp m]
  #_{:clj-kondo/ignore [:discouraged-var]}
  (println "EXPERIMENT" (pr-str (assoc m :exp exp :host (host)))))

(defn- schema-count-sql [schema]
  (format "select count(*) from pg_catalog.pg_namespace where nspname = '%s'" schema))

(defn- table-names-sql [schema]
  (format (str "select c.relname from pg_catalog.pg_class c"
               " join pg_catalog.pg_namespace n on n.oid = c.relnamespace"
               " where n.nspname = '%s' and c.relkind = 'r' order by 1")
          schema))

(defn- table-names [^Connection conn schema]
  (mapv :relname (jdbc/query {:connection conn} [(table-names-sql schema)])))

(defn- drop-schema! [schema]
  (attempt #(with-open [c (open!)]
              (exec! c (format "DROP SCHEMA IF EXISTS \"%s\" CASCADE" schema)))))

(defn- small-dataset-sql
  "What the loader sends for a two-table dataset: schema, tables, rows, foreign key, comment."
  [schema]
  [(format "CREATE SCHEMA \"%s\"" schema)
   (format "CREATE TABLE \"%s\".parent (id INTEGER IDENTITY(1,1), name VARCHAR(1024), PRIMARY KEY (id))" schema)
   (format "CREATE TABLE \"%s\".child (id INTEGER IDENTITY(1,1), parent_id INTEGER, PRIMARY KEY (id))" schema)
   (format "INSERT INTO \"%s\".parent (name) VALUES ('a'), ('b'), ('c')" schema)
   (format "INSERT INTO \"%s\".child (parent_id) VALUES (1), (2)" schema)
   (format "ALTER TABLE \"%s\".child ADD CONSTRAINT fk_child_parent FOREIGN KEY (parent_id) REFERENCES \"%s\".parent (id)"
           schema schema)
   (format "COMMENT ON TABLE \"%s\".parent IS 'experiment'" schema)])

(defmacro ^:private reporting-errors [exp & body]
  `(try
     ~@body
     (catch Throwable e#
       (report! ~exp {:experiment-threw (str (.getName (class e#)) ": " (ex-message e#))}))))

;;; ------------------------------- 1. do DDL and inserts commit and roll back together? -------------------------------

(deftest transactional-ddl-test
  (mt/test-driver :redshift
    (doseq [end [:commit :rollback]]
      (reporting-errors :transactional-ddl
        (let [schema (sql.tu.unique-prefix/unique-prefix (str "exp_txn_" (name end)))]
          (try
            (with-open [a (open!)]
              (.setAutoCommit a false)
              (let [load   (attempt #(doseq [sql (small-dataset-sql schema)]
                                       (exec! a sql)))
                    before (on-new-conn 20000 #(scalar % (schema-count-sql schema)))
                    ended  (attempt #(case end
                                       :commit   (.commit a)
                                       :rollback (.rollback a)))
                    after  (on-new-conn 20000 #(scalar % (schema-count-sql schema)))
                    tables (on-new-conn 20000 #(table-names % schema))
                    rows   (when (= end :commit)
                             (on-new-conn 20000 #(scalar % (format "select count(*) from \"%s\".child" schema))))]
                (report! :transactional-ddl
                         {:end                         end
                          :load                        load
                          :schemas-seen-before-the-end before
                          :ended                       ended
                          :schemas-seen-after          after
                          :tables-after                tables
                          :child-rows-after            rows})))
            (finally
              (drop-schema! schema))))))
    (is true)))

;;; ----------------------------- 2. two connections create the same schema at the same time -----------------------------

(deftest concurrent-create-schema-test
  (mt/test-driver :redshift
    (doseq [a-end [:commit :rollback]]
      (reporting-errors :concurrent-create
        (let [schema (sql.tu.unique-prefix/unique-prefix (str "exp_race_" (name a-end)))
              create (format "CREATE SCHEMA \"%s\"" schema)]
          (try
            (with-open [a (open!)]
              (.setAutoCommit a false)
              (exec! a create)
              (exec! a (format "CREATE TABLE \"%s\".from_a (x INTEGER)" schema))
              (let [b-fut   (future
                              (attempt
                               #(with-open [b (open!)]
                                  (.setAutoCommit b false)
                                  (let [created (attempt (fn [] (exec! b create)))]
                                    (if-not (ok? created)
                                      (do
                                        (attempt (fn [] (.rollback b)))
                                        {:create created})
                                      (let [table  (attempt (fn [] (exec! b (format "CREATE TABLE \"%s\".from_b (x INTEGER)"
                                                                                    schema))))
                                            commit (attempt (fn [] (.commit b)))]
                                        {:create created
                                         :table  table
                                         :commit commit}))))))
                    b-early (deref b-fut 15000 :still-waiting-after-15s)
                    a-ended (attempt #(case a-end
                                        :commit   (.commit a)
                                        :rollback (.rollback a)))
                    b-final (deref b-fut 60000 :still-waiting-60s-after-a-ended)]
                (when-not (realized? b-fut)
                  (future-cancel b-fut))
                (report! :concurrent-create
                         {:a-end                a-end
                          :b-while-a-is-open    b-early
                          :a-ended              a-ended
                          :b-final              b-final
                          :tables-after         (on-new-conn 20000 #(table-names % schema))
                          :create-after-it-exists (on-new-conn 20000 #(exec! % create))})))
            (finally
              (drop-schema! schema))))))
    (is true)))

;;; ------------------------------------------- 3. the staging + rename fallback -------------------------------------------

(deftest rename-schema-test
  (mt/test-driver :redshift
    (reporting-errors :rename
      (let [final    (sql.tu.unique-prefix/unique-prefix "exp_final")
            staging1 (sql.tu.unique-prefix/unique-prefix "exp_staging1")
            staging2 (sql.tu.unique-prefix/unique-prefix "exp_staging2")
            make!    (fn [^Connection conn schema]
                       (exec! conn (format "CREATE SCHEMA \"%s\"" schema))
                       (exec! conn (format "CREATE TABLE \"%s\".t (x INTEGER)" schema))
                       (exec! conn (format "INSERT INTO \"%s\".t VALUES (1)" schema)))
            rename   (fn [from to]
                       (format "ALTER SCHEMA \"%s\" RENAME TO \"%s\"" from to))]
        (try
          (let [in-one-txn (attempt #(with-open [c (open!)]
                                       (.setAutoCommit c false)
                                       (make! c staging1)
                                       (exec! c (rename staging1 final))
                                       (.commit c)))
                rows       (on-new-conn 20000 #(scalar % (format "select count(*) from \"%s\".t" final)))
                _          (attempt #(with-open [c (open!)]
                                       (make! c staging2)))
                onto-taken (on-new-conn 20000 #(exec! % (rename staging2 final)))]
            (report! :rename
                     {:create-and-rename-in-one-transaction in-one-txn
                      :rows-under-the-final-name            rows
                      :rename-onto-a-taken-name             onto-taken}))
          (finally
            (run! drop-schema! [final staging1 staging2])))))
    (is true)))

;;; --------------------------------------- 4. loading test-data: now vs one transaction ---------------------------------------

(defn- load-in-one-transaction!
  "The statements [[load-data/create-db!]] sends, on one connection with autocommit off and a single commit. Calls
  `(before-commit)` once everything has been sent."
  [dbdef before-commit]
  (with-open [conn (open!)]
    (.setAutoCommit conn false)
    (exec! conn "SET TIMEZONE TO 'UTC'")
    (doseq [sql (ddl/create-db-tables-ddl-statements :redshift dbdef)]
      (execute/execute-sql! :redshift conn sql))
    (mt/with-database-timezone-id nil
      (doseq [tabledef (:table-definitions dbdef)
              :let     [identifier (#'load-data/table-identifier :redshift dbdef tabledef)]]
        (reduce (fn [_ chunk]
                  (doseq [sql-args (ddl/insert-rows-dml-statements :redshift identifier chunk)]
                    (jdbc/execute! {:connection conn}
                                   sql-args
                                   {:transaction?   false
                                    :set-parameters (fn [stmt params]
                                                      (sql-jdbc.execute/set-parameters! :redshift stmt params))}))
                  nil)
                nil
                (#'load-data/reducible-chunks :redshift dbdef tabledef))))
    (let [seen (before-commit)]
      (.commit conn)
      seen)))

(defn- prefixed-table-count-sql [database-name]
  (let [prefix (str database-name "_")]
    (format "select count(*) from pg_catalog.pg_tables where schemaname = '%s' and left(tablename, %d) = '%s'"
            (redshift.tx/unique-session-schema)
            (count prefix)
            prefix)))

(deftest load-timing-test
  (mt/test-driver :redshift
    (reporting-errors :load-timing
      (let [base (tx/get-dataset-definition defs/test-data)]
        (doseq [how (shuffle [:per-statement :one-transaction])]
          (let [database-name (case how
                                :per-statement   "exp_old"
                                :one-transaction "exp_new")
                dbdef         (assoc base :database-name database-name)
                count-sql     (prefixed-table-count-sql database-name)
                seen-early    (atom nil)
                result        (attempt #(case how
                                          :per-statement   (load-data/create-db! :redshift dbdef)
                                          :one-transaction (load-in-one-transaction!
                                                            dbdef
                                                            (fn []
                                                              (reset! seen-early (on-new-conn 20000 (fn [c] (scalar c count-sql))))))))]
            (report! :load-timing
                     {:how                        how
                      :ms                         (:ms result)
                      :error                      (:error result)
                      :tables-seen-before-commit  @seen-early
                      :tables-after               (on-new-conn 20000 #(scalar % count-sql))
                      :orders-rows                (on-new-conn 60000 #(scalar % (format "select count(*) from \"%s\".\"%s_orders\""
                                                                                        (redshift.tx/unique-session-schema)
                                                                                        database-name)))})))))
    (is true)))

;;; ------------------------------------ 5. the "is it loaded?" probe and the sync queries ------------------------------------

(defn- time-query
  "Run `sql-args` `n` times on `conn`; row count and each duration in ms."
  [^Connection conn n sql-args]
  (let [runs (vec (repeatedly n #(attempt (fn [] (count (jdbc/query {:connection conn} sql-args))))))]
    {:rows  (:ok (first runs))
     :error (:error (first runs))
     :ms    (mapv :ms runs)}))

(def ^:private pk-subquery
  (str "select tc.table_schema, tc.table_name, kc.column_name"
       " from information_schema.table_constraints tc"
       " join information_schema.key_column_usage kc"
       "   on tc.constraint_name = kc.constraint_name"
       "  and tc.table_schema = kc.table_schema"
       "  and tc.table_name = kc.table_name"
       " where tc.constraint_type = 'PRIMARY KEY'"))

(defn- describe-fields-with-filtered-pks [schema table]
  [(str "select c.column_name as name, c.data_type as database_type, c.ordinal_position - 1 as database_position,"
        " c.table_schema, c.table_name, pk.column_name is not null as pk,"
        " case when c.remarks <> '' then c.remarks else null end as field_comment"
        " from svv_columns c"
        " left join (" pk-subquery " and tc.table_schema = ? and tc.table_name = ?) pk"
        "   on c.table_schema = pk.table_schema and c.table_name = pk.table_name and c.column_name = pk.column_name"
        " where c.table_schema = ? and c.table_name = ?"
        " order by c.table_schema, c.table_name, c.ordinal_position")
   schema table schema table])

(deftest catalog-query-timing-test
  (mt/test-driver :redshift
    (reporting-errors :catalog-timing
      ;; `test-data` gives these queries eight real tables with primary and foreign keys to find
      (let [_      (mt/db)
            schema (redshift.tx/unique-session-schema)
            table  "test_data_venues"]
        (with-open [conn (open!)]
          (doseq [[label sql-args]
                  [[:probe-pg-class                        [(table-names-sql schema)]]
                   [:probe-pg-tables                       [(format "select tablename from pg_catalog.pg_tables where schemaname = '%s'" schema)]]
                   [:describe-fields-one-table             (sql-jdbc.sync/describe-fields-sql :redshift :schema-names [schema] :table-names [table])]
                   [:describe-fields-whole-schema          (sql-jdbc.sync/describe-fields-sql :redshift :schema-names [schema])]
                   [:describe-fields-one-table-pks-filtered (describe-fields-with-filtered-pks schema table)]
                   [:svv-columns-alone-one-table           ["select column_name, data_type, ordinal_position, remarks from svv_columns where table_schema = ? and table_name = ?"
                                                            schema table]]
                   [:pk-subquery-alone-unfiltered          [pk-subquery]]
                   [:pk-subquery-alone-one-table           [(str pk-subquery " and tc.table_schema = ? and tc.table_name = ?") schema table]]
                   [:describe-fks-whole-schema             (sql-jdbc.sync/describe-fks-sql :redshift :schema-names [schema])]
                   [:describe-fks-one-table                (sql-jdbc.sync/describe-fks-sql :redshift :schema-names [schema] :table-names [table])]
                   [:trivial-select-1                      ["select 1"]]]]
            (report! :catalog-timing (assoc (time-query conn 3 sql-args) :query label))))))
    (is true)))
