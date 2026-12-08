(ns metabase-enterprise.http-actions.api
  "`/api/ee/http-action/` endpoints, and the data apps feature's side of `POST /api/action/:id/execute` for an HTTP
  action."
  (:require
   [clojure.string :as str]
   [metabase-enterprise.http-actions.cache :as http-actions.cache]
   [metabase-enterprise.http-actions.execute :as execute]
   [metabase-enterprise.http-actions.limits :as limits]
   [metabase-enterprise.http-actions.providers :as providers]
   [metabase-enterprise.http-actions.resolve :as resolve]
   [metabase-enterprise.http-actions.schema :as http-actions.schema]
   [metabase.actions.core :as actions]
   [metabase.actions.models :as actions.models]
   [metabase.actions.schema :as actions.schema]
   [metabase.analytics.core :as analytics]
   [metabase.api.common :as api]
   [metabase.api.macros :as api.macros]
   [metabase.api.routes.common :refer [+auth]]
   [metabase.data-apps.core :as data-apps]
   [metabase.eid-translation.core :as eid-translation]
   [metabase.premium-features.core :refer [defenterprise]]
   [metabase.serialization.core :as serialization]
   [metabase.util :as u]
   [metabase.util.api-error :as api-error]
   [metabase.util.i18n :refer [tru]]
   [metabase.util.malli.schema :as ms])
  (:import
   (clojure.lang ExceptionInfo)))

(set! *warn-on-reflection* true)

(api.macros/defendpoint :get "/template" :- [:sequential ::http-actions.schema/provider]
  "The providers of the templates that HTTP actions of type `http_action_provider` use, each with its secret and
  variable slots and its templates. Superusers only, with the data apps feature that HTTP actions need."
  []
  (api/check-superuser)
  (providers/all))

(defn- track-http-action-executed!
  "Send the Snowplow event of a run of the HTTP `action`, saved or a draft, under the grant `http-grant`, which is its
  source."
  [action http-grant]
  (analytics/track-event! :snowplow/action
                          (cond-> {:event  :action-executed
                                   :source http-grant
                                   :type   (keyword (:type action))}
                            (:id action) (assoc :action_id (:id action)))))

(defn- retry-after-response
  "The error response to `e`, an error of an HTTP action's call that says when to retry, with that as its `Retry-After`
  header and as `retry-after` in its body, as the API's error handling would answer `e` otherwise."
  [^ExceptionInfo e]
  (let [{:keys [status-code retry-after] :as data} (ex-data e)]
    {:status  status-code
     :headers {"Retry-After" (str retry-after)}
     :body    (merge {:message (ex-message e) :retry-after retry-after} (api-error/response-data data))}))

(defenterprise execute-http-action!
  "Run the HTTP `action`, which `request` names by `action-id` (its id or entity id), with `parameters` and the body's
  `fresh` and `read` under the grant a data app's `request` gives, in place of the read check, which only admins pass.
  The grant is checked before the archived 404. An error with `:retry-after` gets a `Retry-After` header, and the same
  seconds as `retry-after` in its body."
  :feature :data-apps
  [request action action-id parameters {:keys [fresh read]}]
  (let [grant             (data-apps/http-action-grant request action action-id)
        _                 (api/check-404 (not (:archived action)))
        client-request-id (get-in request [:headers "x-metabase-request-id"])]
    (try
      (limits/check-call!)
      (track-http-action-executed! action (:http-grant grant))
      ;; a Ring response, as the result's fields come from the upstream: returned as they are, `status`, `body` and
      ;; `headers` fields would make the response
      (let [result (actions/execute-action! action parameters (assoc grant
                                                                     :client-request-id client-request-id
                                                                     :fresh?            fresh
                                                                     :read?             read))]
        {:status 200 :body result :headers (::http-actions.cache/headers (meta result))})
      (catch ExceptionInfo e
        (if (:retry-after (ex-data e))
          (retry-after-response e)
          (throw e))))))

(api.macros/defendpoint :post "/test" :- [:map {:closed                  true
                                                :openapi/response-schema ::http-actions.schema/http-action.test-run}
                                          [:status [:= 200]]
                                          [:body   ::http-actions.schema/http-action.test-run]]
  "Run an HTTP action, the saved one with `action_id`, the draft `action`, or both, a draft of the saved action, with
  `parameters`, and return the request as sent, the raw response and the result, or the error when the request failed
  once rendered, with secrets masked. A draft is checked as a save would check it, but for its name. Superusers only.
  A data app never calls it: its code would see raw responses."
  [_route-params
   _query-params
   {:keys [action_id parameters] draft :action}
   :- [:map {:closed true}
       [:action_id  {:optional true} [:maybe ::actions.schema/id]]
       [:action     {:optional true} [:maybe ::http-actions.schema/http-action.draft]]
       [:parameters {:optional true} [:maybe ::actions.schema/execute-parameter-values]]]]
  (api/check-superuser)
  (api/check-400 (or action_id draft) (tru "Give action_id, action, or both."))
  (let [saved  (when action_id
                 (api/check-404 (actions/select-action :id action_id :archived false)))
        ;; a draft of a saved action runs as that action, so that its audit row and `{{action.entity_id}}` name it
        action (cond
                 (nil? draft) saved
                 (nil? saved) draft
                 :else        (merge (dissoc saved :http_action :http_action_provider) draft))]
    (api/check-400 (every? actions/http-type? (keep identity [saved draft])) (tru "Only an HTTP action can be tested."))
    (track-http-action-executed! action :admin-test)
    (some-> draft resolve/check-draft)
    ;; a Ring response of its own, so that nothing of the upstream's answer, which the body holds, can be read as one
    {:status 200
     ;; the grant the superuser check above earns
     :body   (execute/test-http-action! action (update-keys parameters name) {:http-grant :admin-test})}))

(api.macros/defendpoint :post "/resolve" :- ::http-actions.schema/http-action.resolved
  "Resolve `action`, a saved HTTP action's map or a draft, to the `http_action` definition it runs as, with the variable
  slot defaults it relies on as `variable_defaults`, for the editor's resolved view and detaching, and, when its request
  can't cache, why as `cache_refusal`. It is checked as a save would check it, but for its name. Superusers only."
  [_route-params
   _query-params
   {:keys [action]} :- [:map {:closed true}
                        [:action ::http-actions.schema/http-action.draft]]]
  (api/check-superuser)
  (resolve/resolve-draft action))

(api.macros/defendpoint :post "/:id/cache/invalidate" :- [:map {:closed true}
                                                          [:cache_invalidated_at ms/TemporalInstant]]
  "Clear the result cache of the HTTP action with `id`, its id or entity id, on every node, and answer the time of the
  clear. Superusers only, also where remote sync keeps HTTP actions read-only, as the time is runtime state that no
  export holds."
  [{:keys [id]} :- [:map {:closed true}
                    [:id [:or ::actions.schema/id ms/NanoIdString]]]]
  (api/check-superuser)
  {:cache_invalidated_at (api/check-404 (actions.models/invalidate-http-action-cache!
                                         (eid-translation/->id-or-404 :action id)))})

(defn- parsed-file
  "The entity of the HTTP action file whose text is `contents`, read as a pull reads it."
  [contents]
  (let [entity (try
                 (serialization/parse-entity-yaml contents)
                 (catch Exception e
                   (throw (ex-info (tru "The file isn''t valid YAML: {0}" (ex-message e)) {:status-code 400} e))))]
    (api/check-400 (and (map? entity) (actions/http-type? entity))
                   (tru "The file isn''t an HTTP action: its type is neither http_action nor http_action_provider."))
    entity))

(defn- import-error
  "`e`, thrown while an action file is read as a pull reads it, as a 400 when the file names a row the instance doesn't
  have, such as its collection, on which the file's path depends."
  [e]
  (if (serialization/target-not-found? e)
    (let [{:keys [model id]} (ex-data e)]
      (ex-info (tru "{0} {1} isn''t on this instance yet. Import the repository with it first: the file''s path depends on it."
                    (name model) (pr-str id))
               {:status-code 400}
               e))
    e))

(defn- action-file
  "The `{:path :contents}` of the file of the HTTP action whose file text is `contents`, as an export writes it once a
  pull reads `contents`. Throws a 400 for an action a save refuses, and for a key a pull would drop."
  [contents]
  (let [entity  (parsed-file contents)
        dropped (remove (set (keys (serialization/external-entity :model/Action entity))) (keys entity))]
    (api/check-400 (empty? dropped)
                   (tru "An HTTP action file has no {0}." (str/join ", " (sort (map u/qualified-name dropped)))))
    ;; a pull would give an action without one a new entity id each time, so its file would never match git
    (api/check-400 (some? (:entity_id entity)) (tru "An HTTP action file needs an entity_id."))
    (resolve/validate! entity false)
    (try
      (serialization/check-entity :model/Action (serialization/external-entity :model/Action entity))
      (catch ExceptionInfo e
        (throw (ex-info (ex-message e) {:status-code 400} e))))
    ;; the import and export transforms of a pull and the export after it, without saving the row in between
    (let [exported (first (try
                            (serialization/export-batch :model/Action (serialization/import :model/Action [entity]))
                            (catch ExceptionInfo e
                              (throw (import-error e)))))]
      (when (instance? Throwable exported)
        (throw exported))
      {:path     (first (serialization/entity-file-paths (serialization/file-namer) [exported]))
       :contents (serialization/entity-yaml exported)})))

(api.macros/defendpoint :post "/generate" :- [:map {:closed true}
                                              [:path     ms/NonBlankString]
                                              [:contents :string]]
  "The file of the HTTP action whose file text is `contents`, as Metabase writes it: its `path` in the synced repository
  and its `contents`, those an export writes once a pull reads `contents`, so remote sync finds it unchanged. It is
  checked as a save checks it, and a key a pull would drop is refused. Nothing is saved. Superusers only."
  [_route-params
   _query-params
   {:keys [contents]} :- [:map {:closed true}
                          [:contents ms/NonBlankString]]]
  (api/check-superuser)
  (action-file contents))

(def routes
  "`/api/ee/http-action` routes."
  (api.macros/ns-handler *ns* +auth))
