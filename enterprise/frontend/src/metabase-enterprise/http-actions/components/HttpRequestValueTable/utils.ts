import { match } from "ts-pattern";
import { t } from "ttag";

import * as Urls from "metabase/urls";
import type {
  HttpRequestSecret,
  HttpRequestVariable,
} from "metabase-types/api";

export type HttpRequestValueKind = "secret" | "variable";

type HttpRequestValue = HttpRequestSecret | HttpRequestVariable;

export type StoredHttpRequestValue = Extract<HttpRequestValue, { id: number }>;

export type UnstoredHttpRequestValue = Exclude<
  HttpRequestValue,
  { id: number }
>;

/** A secret or a variable, which the backend lists stored, set or not, or by a name that no stored one has. */
export type HttpRequestValueRow<Stored> = {
  /** The name: a stored name never matches an unstored name exactly. */
  id: string;
  name: string;
  /** Undefined for a name that no stored value has. */
  stored: Stored | undefined;
  /** For an unstored name, a stored name that differs from it only in case. */
  caseClashName: string | undefined;
};

function isStored<Stored extends StoredHttpRequestValue>(
  item: Stored | UnstoredHttpRequestValue,
): item is Stored {
  return "id" in item;
}

/**
 * The rows of `items`, stored secrets or variables and the names that actions use and that no stored one has. Names
 * are unique ignoring case but matched exactly, so an unstored name can differ only in case from a stored one, which
 * then can't be created.
 */
export function getHttpRequestValueRows<Stored extends StoredHttpRequestValue>(
  items: (Stored | UnstoredHttpRequestValue)[],
): HttpRequestValueRow<Stored>[] {
  const stored = items.filter(isStored);
  return items.map((item) => ({
    id: item.name,
    name: item.name,
    stored: isStored(item) ? item : undefined,
    caseClashName: isStored(item)
      ? undefined
      : stored.find(
          (other) => other.name.toLowerCase() === item.name.toLowerCase(),
        )?.name,
  }));
}

/** The names of `items`, secrets or variables, that this instance has set; undefined while they load. */
export function getSetNames(
  items: readonly { name: string; set: boolean }[] | undefined,
): ReadonlySet<string> | undefined {
  return items === undefined
    ? undefined
    : new Set(items.filter((item) => item.set).map(({ name }) => name));
}

/** The pages of a kind of value: its list, a stored value's page, and the page that creates one, named or not. */
export function getHttpRequestValueUrls(kind: HttpRequestValueKind) {
  return match(kind)
    .with("secret", () => ({
      list: Urls.dataStudioHttpActionSecrets(),
      page: Urls.dataStudioHttpActionSecret,
      create: Urls.newDataStudioHttpActionSecret,
    }))
    .with("variable", () => ({
      list: Urls.dataStudioHttpActionVariables(),
      page: Urls.dataStudioHttpActionVariable,
      create: Urls.newDataStudioHttpActionVariable,
    }))
    .exhaustive();
}

/** What the pages of a kind of value say, its icon, and the list page's test id. */
export function getHttpRequestValueCopy(kind: HttpRequestValueKind) {
  return match(kind)
    .with("secret", () => ({
      testId: "http-action-secrets-page",
      icon: "lock" as const,
      pageTitle: t`Secrets`,
      newTitle: t`New secret`,
      emptyMessage: t`No secrets yet`,
      notFoundMessage: t`No secrets found`,
      createTitle: t`Create secret`,
      usage: t`Use it in a request as {{secrets.name}}.`,
      created: t`Secret created`,
      updated: t`Secret updated`,
      getCaseClashMessage: (usedName: string, storedName: string) =>
        t`A secret named ${storedName} is set, but names must match exactly, case included. Rename that secret to ${usedName}, or change the actions that use ${usedName} to use ${storedName}.`,
    }))
    .with("variable", () => ({
      testId: "http-action-variables-page",
      icon: "variable" as const,
      pageTitle: t`Variables`,
      newTitle: t`New variable`,
      emptyMessage: t`No variables yet`,
      notFoundMessage: t`No variables found`,
      createTitle: t`Create variable`,
      usage: t`Use it in a request as {{variables.name}}.`,
      created: t`Variable created`,
      updated: t`Variable updated`,
      getCaseClashMessage: (usedName: string, storedName: string) =>
        t`A variable named ${storedName} is set, but names must match exactly, case included. Rename that variable to ${usedName}, or change the actions that use ${usedName} to use ${storedName}.`,
    }))
    .exhaustive();
}
