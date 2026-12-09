(ns metabase-enterprise.search.scoring
  (:require
   [metabase.premium-features.core :as premium-features :refer [defenterprise]]
   [metabase.search.appdb.scoring :as appdb.scoring]
   [metabase.search.config :as search.config]
   [metabase.search.in-place.scoring :as scoring]
   [metabase.search.scoring :as search.scoring]))

(defn- official-collection-columns
  "The columns of [[search.scoring/official-collection-columns]], qualified by the `search_index` table."
  []
  (mapv #(keyword (str "search_index." (name %))) (search.scoring/official-collection-columns)))

;; Each `:expr` is built per search, because its cast depends on the app DB type and its columns on the active features.
(def ^:private enterprise-scorers
  {:official-collection {:expr #(search.scoring/official-collection-score-expr (official-collection-columns))
                         :pred #(seq (official-collection-columns))}
   :verified            {:expr #(search.scoring/truthy :verified)
                         :pred #(premium-features/has-feature? :content-verification)}})

(defn- additional-scorers
  "Which additional scorers are active?"
  []
  (into {}
        (keep (fn [[k {:keys [expr pred]}]]
                (when (pred)
                  [k (expr)])))
        enterprise-scorers))

(defenterprise scorers
  "Return the select-item expressions used to calculate the score for each search result."
  :feature :none
  [search-ctx view-count-percentiles]
  (merge (appdb.scoring/base-scorers search-ctx view-count-percentiles) (additional-scorers)))

;; ------------ LEGACY ----------

(defn- official-collection-score
  "1 for an item in an official collection while the official collections feature is active, or in a remote-synced
  collection while the remote sync feature is active, else 0."
  [{:keys [collection_authority_level collection_is_remote_synced]}]
  (let [columns (set (search.scoring/official-collection-columns))]
    (if (or (and (columns :official_collection) (= "official" collection_authority_level))
            (and (columns :is_remote_synced) (contains? #{true 1} collection_is_remote_synced)))
      1
      0)))

(defn- verified-score
  "A scorer for verified items."
  [{:keys [moderated_status]}]
  (if (contains? #{"verified"} moderated_status)
    1
    0))

(def ^:private legacy-scorers
  {:official-collection official-collection-score
   :verified            verified-score})

(defn- legacy-name [k]
  (if (= k :official-collection)
    "official collection score"
    (name k)))

(defn- legacy-score-result [k result]
  {:name   (legacy-name k)
   :score  (let [f (get legacy-scorers k)]
             (f result))
   :weight (search.config/weight {} k)})

(defenterprise score-result
  "Scoring implementation that adds the official collection score (items in official or remote-synced collections)
  and the verified score, each while its feature is active."
  :feature :none
  [result]
  (into (scoring/weights-and-scores result)
        (map #(legacy-score-result % result))
        (keys (additional-scorers))))
