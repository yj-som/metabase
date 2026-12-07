import type { ComponentType, ReactNode } from "react";

import { PluginPlaceholder } from "metabase/plugins/components/PluginPlaceholder";
import type { DataApp, WritebackActionId } from "metabase-types/api";

import { definePluginSlot } from "../slot";

export type DataAppsPlugin = {
  isEnabled: boolean;
  getRoutes: (IsAdmin: ComponentType) => ReactNode | null;
  getDataStudioRoutes: (IsAdmin: ComponentType) => ReactNode | null;
  /** The Data actions routes of HTTP actions that aren't an action's own page: its tabs and new HTTP actions. */
  getDataActionRoutes: (IsAdmin: ComponentType) => ReactNode | null;
  /** The page of a saved HTTP action, at its Data actions URL. */
  HttpActionPage: ComponentType<{
    actionId: WritebackActionId;
    tab: string | undefined;
  }> | null;
  EmbedDataAppPicker: ComponentType<{
    value: string | null;
    onChange: (path: string) => void;
  }>;
  MainNavbarSection: ComponentType<{
    dataApps: DataApp[];
    onItemSelect: () => void;
  }>;
  /**
   * The data apps the user can read. `data` is undefined until the list loads, and always without the data apps
   * feature. With `skip`, or without the feature, it sends no request.
   */
  useDataApps: (options: { skip: boolean }) => {
    data?: DataApp[];
    isLoading: boolean;
    error?: unknown;
  };
};

const getDefaultPluginDataApps = (): DataAppsPlugin => ({
  isEnabled: false,
  getRoutes: () => null,
  getDataStudioRoutes: () => null,
  getDataActionRoutes: () => null,
  HttpActionPage: null,
  MainNavbarSection: PluginPlaceholder,
  EmbedDataAppPicker: PluginPlaceholder,
  useDataApps: () => ({ data: undefined, isLoading: false }),
});

export const PLUGIN_DATA_APPS: DataAppsPlugin = definePluginSlot(
  getDefaultPluginDataApps,
);
