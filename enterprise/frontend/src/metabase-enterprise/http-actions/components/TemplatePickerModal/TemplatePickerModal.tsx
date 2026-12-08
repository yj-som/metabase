import { useMemo, useState } from "react";
import { t } from "ttag";

import { LoadingAndErrorWrapper } from "metabase/common/components/LoadingAndErrorWrapper";
import {
  Button,
  Group,
  Icon,
  Modal,
  NavLink,
  ScrollArea,
  Stack,
  Tabs,
} from "metabase/ui";
import { useListActionProvidersQuery } from "metabase-enterprise/api";
import type {
  ActionProvider,
  ActionProviderTemplate,
  HttpActionDefinition,
} from "metabase-types/api";

import { getProviderIconName, getTemplateRef } from "../../utils";
import { HttpRequestView } from "../HttpRequestEditor";
import { TemplateCard } from "../TemplateActionDefinition";

const CONTENT_HEIGHT = "24rem";

type TemplatePickerModalProps = {
  /** Called with the picked template's reference, `provider/template`. */
  onSelect: (templateRef: string) => void;
  onClose: () => void;
};

type ProviderTemplate = {
  provider: ActionProvider;
  template: ActionProviderTemplate;
};

/**
 * The built-in templates, by provider, to start a new HTTP action from. A template opens its request first, so the
 * admin sees what it calls before picking it.
 */
export function TemplatePickerModal({
  onSelect,
  onClose,
}: TemplatePickerModalProps) {
  const {
    data: providers = [],
    isLoading,
    error,
  } = useListActionProvidersQuery();
  const [providerId, setProviderId] = useState<string | null>(null);
  const [previewed, setPreviewed] = useState<ProviderTemplate>();

  return (
    <Modal
      title={t`New HTTP action from a template`}
      size="xl"
      opened
      onClose={onClose}
    >
      {isLoading || error !== undefined ? (
        <LoadingAndErrorWrapper loading={isLoading} error={error} />
      ) : previewed !== undefined ? (
        <TemplatePreview
          {...previewed}
          onBack={() => setPreviewed(undefined)}
          onSelect={() =>
            onSelect(
              getTemplateRef(previewed.provider.id, previewed.template.id),
            )
          }
        />
      ) : (
        <Tabs
          value={providerId ?? providers[0]?.id ?? null}
          onChange={setProviderId}
          orientation="vertical"
          h={CONTENT_HEIGHT}
          mt="sm"
        >
          <Tabs.List w="12rem" flex="none">
            {providers.map((provider) => (
              <Tabs.Tab
                key={provider.id}
                value={provider.id}
                leftSection={<Icon name={getProviderIconName(provider)} />}
              >
                {provider.name}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          {providers.map((provider) => (
            <Tabs.Panel key={provider.id} value={provider.id} pl="lg">
              <ScrollArea h="100%">
                <Stack gap="xs">
                  {provider.templates.map((template) => (
                    <NavLink
                      key={template.id}
                      component="button"
                      label={template.name}
                      description={template.description}
                      rightSection={<Icon name="chevronright" />}
                      onClick={() => setPreviewed({ provider, template })}
                    />
                  ))}
                </Stack>
              </ScrollArea>
            </Tabs.Panel>
          ))}
        </Tabs>
      )}
    </Modal>
  );
}

type TemplatePreviewProps = ProviderTemplate & {
  onBack: () => void;
  onSelect: () => void;
};

function TemplatePreview({
  provider,
  template,
  onBack,
  onSelect,
}: TemplatePreviewProps) {
  const definition = useMemo(() => getTemplateDefinition(template), [template]);
  const variableDefaults = useMemo(
    () => getVariableDefaults(provider),
    [provider],
  );

  return (
    <Stack gap="lg" mt="sm">
      <ScrollArea h={CONTENT_HEIGHT}>
        <Stack gap="2.5rem">
          <TemplateCard provider={provider} template={template} />
          <HttpRequestView
            definition={definition}
            variableDefaults={variableDefaults}
          />
        </Stack>
      </ScrollArea>
      <Group justify="flex-end" gap="md">
        <Button onClick={onBack}>{t`Back`}</Button>
        <Button variant="filled" onClick={onSelect}>
          {t`Use this template`}
        </Button>
      </Group>
    </Stack>
  );
}

function getTemplateDefinition({
  request,
  timeout_ms,
  sign_identity,
}: ActionProviderTemplate): HttpActionDefinition {
  return { request: { ...request, timeout_ms, sign_identity } };
}

function getVariableDefaults({
  variables = [],
}: ActionProvider): Record<string, string> {
  // a template names each variable by its slot, until an action binds the slot to another
  return Object.fromEntries(
    variables.flatMap(({ slot, default: value }): [string, string][] =>
      value === undefined ? [] : [[slot, value]],
    ),
  );
}
