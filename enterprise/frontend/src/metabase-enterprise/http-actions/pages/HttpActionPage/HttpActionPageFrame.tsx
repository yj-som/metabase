import { useFormikContext } from "formik";
import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { match } from "ts-pattern";
import { jt, t } from "ttag";

import { getErrorMessage } from "metabase/api/utils";
import { isRootCollection } from "metabase/common/collections/utils";
import { LeaveRouteConfirmModal } from "metabase/common/components/LeaveConfirmModal";
import { Link } from "metabase/common/components/Link";
import {
  type PillTab,
  PillTabNavigation,
} from "metabase/common/components/PillTabNavigation";
import { DataStudioBreadcrumbs } from "metabase/common/data-studio/components/DataStudioBreadcrumbs";
import { MoreMenuButton } from "metabase/common/data-studio/components/MoreMenuButton";
import { PageContainer } from "metabase/common/data-studio/components/PageContainer";
import {
  PaneHeader,
  PaneHeaderActions,
  PaneHeaderInput,
} from "metabase/common/data-studio/components/PaneHeader";
import { useCollectionPath } from "metabase/common/data-studio/hooks/use-collection-path/useCollectionPath";
import { useMetadataToasts } from "metabase/common/hooks";
import { getIsCurrentWorktreeReadOnly } from "metabase/common/remote-sync/selectors";
import { MoveActionModal } from "metabase/data-studio/actions/components/ActionHeader/ActionMoreMenu/MoveActionModal";
import { EntityList } from "metabase/data-studio/common/components/EntityList";
import { usePageTitle } from "metabase/hooks/use-page-title";
import { useSelector } from "metabase/redux";
import { type Location, Navigate, useNavigate } from "metabase/router";
import {
  Alert,
  Box,
  Button,
  Code,
  Group,
  Icon,
  Menu,
  Stack,
  Text,
} from "metabase/ui";
import * as Urls from "metabase/urls";
import {
  useCreateHttpActionMutation,
  useUpdateHttpActionMutation,
} from "metabase-enterprise/api";
import type { CollectionId, DataApp, HttpAction } from "metabase-types/api";

import { ChangeConfirmModal } from "../../components/ChangeConfirmModal";
import {
  type HttpActionArchiveChange,
  HttpActionArchiveModal,
  getHttpActionChangeLabel,
} from "../../components/HttpActionArchiveModal";
import {
  ErrorList,
  HttpActionFormFields,
  type HttpActionFormState,
  getErrorMessages,
  getSaveErrors,
} from "../../components/HttpActionForm";
import { HttpActionUsageItem } from "../../components/HttpActionUsageItem";
import { ManagedInGitBanner } from "../../components/ManagedInGitBanner";
import {
  HTTP_ACTION_ICON_NAMES,
  HTTP_ACTION_NAME_MAX_LENGTH,
} from "../../utils";

import { SaveHttpActionModal } from "./SaveHttpActionModal";
import {
  type HttpActionPageTab,
  getHttpActionPageTab,
  getHttpActionPageTabLabel,
  getHttpActionPageTabUrl,
  hasHttpActionPageTabErrors,
} from "./tabs";

type HttpActionPageFrameProps<V, T> = {
  action: HttpAction | undefined;
  apps: DataApp[];
  /** The tabs `children` renders, Definition first; a saved action also gets Used by. */
  tabs: readonly T[];
  /** The URL's `:tab` segment. */
  tabSegment: string | undefined;
  /** The template a new action starts from, `provider/template`. */
  newTemplateRef?: string;
  /** The state of the page's form, inside whose `FormProvider` the frame is. */
  form: HttpActionFormState<V>;
  /** Whether the draft turns off the cache that the saved action has, which a save confirms when an app lists it. */
  isTurningCacheOff: boolean;
  /** Shown after the archived banner. */
  banners?: ReactNode;
  children: (tab: T) => ReactNode;
};

/**
 * The page of an action around the tab `tabSegment` names: the header, banners, save, archive and leave confirmation,
 * and the Used by tab. Another segment redirects to the Definition tab.
 */
export function HttpActionPageFrame<
  V extends { name: string },
  T extends Exclude<HttpActionPageTab, "used-by">,
>({
  action,
  apps,
  tabs: pageTabs,
  tabSegment,
  newTemplateRef,
  form: { draft, errors, isDirty, saveBlocker, onSaved, onSaveRefused, cancel },
  isTurningCacheOff,
  banners,
  children,
}: HttpActionPageFrameProps<V, T>) {
  usePageTitle(action?.name ?? t`New HTTP action`);
  const type =
    action?.type ??
    (newTemplateRef === undefined ? "http_action" : "http_action_provider");
  const isRemoteSyncReadOnly = useSelector(getIsCurrentWorktreeReadOnly);
  const { values, setFieldValue } = useFormikContext<V>();
  const setName = (name: string) => setFieldValue("name", name);
  const [createHttpAction, { isLoading: isCreating }] =
    useCreateHttpActionMutation();
  const [updateHttpAction, { isLoading: isUpdating }] =
    useUpdateHttpActionMutation();
  const { sendSuccessToast, sendErrorToast } = useMetadataToasts();
  const navigate = useNavigate();
  const isLeavingRef = useRef(false);
  const [archiveChange, setArchiveChange] = useState<HttpActionArchiveChange>();
  const [isConfirmingCacheOff, setIsConfirmingCacheOff] = useState(false);
  const [isMoving, setIsMoving] = useState(false);
  const [isPickingFolder, setIsPickingFolder] = useState(false);
  const { path, isLoadingPath } = useCollectionPath({
    collectionId: action?.collection_id ?? null,
    namespace: "data-actions",
  });
  const folderPath =
    path?.filter((collection) => !isRootCollection(collection)) ?? [];
  const actionId = action?.id;
  const isArchived = action?.archived ?? false;
  const canWrite = !isRemoteSyncReadOnly && action?.can_write !== false;
  const readOnly = !canWrite || isArchived;
  const tabs = useMemo(
    (): (T | "used-by")[] =>
      actionId === undefined ? [...pageTabs] : [...pageTabs, "used-by"],
    [actionId, pageTabs],
  );

  const leave = (url: string) => {
    isLeavingRef.current = true;
    navigate(url);
  };

  const isLocationAllowed = useCallback(
    (location?: Location) =>
      location === undefined ||
      isLeavingRef.current ||
      tabs.some(
        (other) =>
          getHttpActionPageTabUrl(actionId, other, newTemplateRef) ===
          location.pathname,
      ),
    [actionId, newTemplateRef, tabs],
  );

  const tab = getHttpActionPageTab(tabSegment, tabs);
  if (tab === undefined) {
    return (
      <Navigate
        to={getHttpActionPageTabUrl(actionId, "definition", newTemplateRef)}
        replace
      />
    );
  }

  const handleSaveError = (error: unknown) => {
    const saveErrors = getSaveErrors(error);
    onSaveRefused(values, saveErrors);
    sendErrorToast(
      Object.keys(saveErrors).length > 0
        ? t`The HTTP action wasn't saved. Fix what's marked and save again.`
        : t`Failed to save the HTTP action: ${getErrorMessage(error)}`,
    );
  };

  const handleCreate = async (collectionId: CollectionId | null) => {
    if (draft === undefined) {
      return;
    }
    try {
      const savedAction = await createHttpAction({
        name: values.name,
        collection_id: collectionId,
        ...draft,
      }).unwrap();
      sendSuccessToast(t`HTTP action created`);
      leave(getHttpActionPageTabUrl(savedAction.id, tab));
    } catch (error) {
      // the page marks what the server refused, which the dialog would cover
      setIsPickingFolder(false);
      handleSaveError(error);
    }
  };

  const handleUpdate = async () => {
    if (draft === undefined || action === undefined) {
      return;
    }
    try {
      const { type: _type, ...definition } = draft;
      const savedAction = await updateHttpAction({
        id: action.id,
        name: values.name,
        ...definition,
      }).unwrap();
      onSaved(values, savedAction);
      sendSuccessToast(t`HTTP action updated`);
    } catch (error) {
      handleSaveError(error);
    }
  };

  const handleSave = () => {
    if (action === undefined) {
      setIsPickingFolder(true);
    } else if (isTurningCacheOff && apps.length > 0) {
      setIsConfirmingCacheOff(true);
    } else {
      handleUpdate();
    }
  };

  const pillTabs = tabs.map(
    (other): PillTab => ({
      label: getHttpActionPageTabLabel(other),
      to: getHttpActionPageTabUrl(actionId, other, newTemplateRef),
      icon: hasHttpActionPageTabErrors(other, errors) ? "warning" : undefined,
      count:
        other === "used-by"
          ? { status: "loaded", value: apps.length }
          : undefined,
    }),
  );
  const archiveLabel = getHttpActionChangeLabel("archive");

  return (
    <>
      <PageContainer data-testid="http-action-page" gap="xl">
        <PaneHeader
          title={
            <Stack gap="xs">
              <PaneHeaderInput
                initialValue={values.name}
                placeholder={t`Name`}
                maxLength={HTTP_ACTION_NAME_MAX_LENGTH}
                // optional, so that clearing it doesn't put back a name the draft no longer has
                isOptional
                readOnly={readOnly}
                onChange={setName}
                onContentChange={setName}
              />
              <ErrorList messages={getErrorMessages(errors, "name")} />
            </Stack>
          }
          icon={HTTP_ACTION_ICON_NAMES[type]}
          menu={
            action !== undefined &&
            !readOnly && (
              <Menu position="bottom-start">
                <Menu.Target>
                  <MoreMenuButton aria-label={t`Action options`} />
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item
                    leftSection={<Icon name="move" />}
                    onClick={() => setIsMoving(true)}
                  >
                    {t`Move`}
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<Icon name={archiveLabel.icon} />}
                    onClick={() => setArchiveChange("archive")}
                  >
                    {archiveLabel.label}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )
          }
          tabs={<PillTabNavigation tabs={pillTabs} />}
          actions={
            !readOnly && (
              <PaneHeaderActions
                errorMessage={saveBlocker}
                isValid={saveBlocker === undefined}
                isDirty={isDirty || action === undefined}
                isSaving={isCreating || isUpdating}
                alwaysVisible={action === undefined}
                onSave={handleSave}
                onCancel={() =>
                  action === undefined
                    ? navigate(Urls.dataStudioActions())
                    : cancel()
                }
              />
            )
          }
          breadcrumbs={
            <DataStudioBreadcrumbs loading={isLoadingPath}>
              <Link to={Urls.dataStudioActions()}>{t`Data actions`}</Link>
              {folderPath.map((collection, index) => (
                <Link
                  key={collection.id}
                  to={Urls.dataStudioActions({
                    expandedIds: folderPath
                      .slice(0, index + 1)
                      .map(({ id }) => id),
                  })}
                >
                  {collection.name}
                </Link>
              ))}
              {action?.name ?? t`New HTTP action`}
            </DataStudioBreadcrumbs>
          }
          data-testid="http-action-header"
        />
        {isRemoteSyncReadOnly && <ManagedInGitBanner />}
        {isArchived && (
          <Alert
            variant="light"
            color="warning"
            icon={<Icon name="archive" />}
            title={t`This HTTP action is archived`}
            flex="none"
          >
            <Stack gap="sm">
              <Text>{t`Apps can't run it until it's restored.`}</Text>
              {canWrite && (
                <Group gap="sm">
                  <Button onClick={() => setArchiveChange("restore")}>
                    {getHttpActionChangeLabel("restore").label}
                  </Button>
                  <Button
                    color="negative"
                    onClick={() => setArchiveChange("delete")}
                  >
                    {getHttpActionChangeLabel("delete").label}
                  </Button>
                </Group>
              )}
            </Stack>
          </Alert>
        )}
        {banners}
        <HttpActionFormFields errors={errors} readOnly={readOnly}>
          {tab === "used-by" ? (
            <Box data-testid="http-action-used-by">
              <EntityList
                items={apps}
                title={t`Used by`}
                emptyState={{
                  icon: "app",
                  title: t`No data apps list this action`,
                  message: t`The data apps that list the action in their allowed actions can run it. Any app's dev preview can run it too, with an admin's API key.`,
                }}
                renderItem={(app) =>
                  action === undefined ? null : (
                    <HttpActionUsageItem
                      app={app}
                      actionEntityId={action.entity_id}
                    />
                  )
                }
              />
            </Box>
          ) : (
            children(tab)
          )}
        </HttpActionFormFields>
      </PageContainer>
      {action !== undefined && archiveChange !== undefined && (
        <HttpActionArchiveModal
          action={action}
          change={archiveChange}
          apps={apps}
          hasUnsavedChanges={isDirty}
          onSuccess={() =>
            match(archiveChange)
              .with("archive", () => leave(Urls.dataStudioActions()))
              .with("delete", () => leave(Urls.dataStudioArchivedActions()))
              .with("restore", () => undefined)
              .exhaustive()
          }
          onClose={() => setArchiveChange(undefined)}
        />
      )}
      {isConfirmingCacheOff && (
        <ChangeConfirmModal
          title={t`Turn off the cache?`}
          affected={{ label: t`These apps list the action:`, items: apps }}
          content={
            <Text c="text-secondary">
              {jt`Apps that read this action on render (${getCodeName("useActionQuery")}, ${getCodeName("useActionInfiniteQuery")}) will get ${getCodeName("not-cacheable")} errors until they switch to ${getCodeName("useAction")}.`}
            </Text>
          }
          message={t`To keep it nearly fresh, set 1 second instead.`}
          confirmButtonText={t`Turn off and save`}
          onConfirm={handleUpdate}
          onClose={() => setIsConfirmingCacheOff(false)}
        />
      )}
      {action === undefined && isPickingFolder && (
        <SaveHttpActionModal
          onSave={handleCreate}
          onClose={() => setIsPickingFolder(false)}
        />
      )}
      {action !== undefined && isMoving && (
        <MoveActionModal action={action} onClose={() => setIsMoving(false)} />
      )}
      <LeaveRouteConfirmModal
        isEnabled={isDirty}
        isLocationAllowed={isLocationAllowed}
      />
    </>
  );
}

// names in the SDK and its errors, which aren't translated
function getCodeName(name: string) {
  return <Code key={name}>{name}</Code>;
}
