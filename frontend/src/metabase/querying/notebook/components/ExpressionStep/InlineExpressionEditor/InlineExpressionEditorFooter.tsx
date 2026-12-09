import { forwardRef } from "react";
import { t } from "ttag";

import { Button, Flex } from "metabase/ui";

import { LayoutFooter } from "../../../../components/expressions/Layout";
import { NameInput } from "../../../../components/expressions/NameInput";

type InlineExpressionEditorFooterProps = {
  name: string;
  isReady: boolean;
  onNameChange: (name: string) => void;
  onCancel: () => void;
  onRun: () => void;
  onDone: () => void;
};

export const InlineExpressionEditorFooter = forwardRef<
  HTMLDivElement,
  InlineExpressionEditorFooterProps
>(function InlineExpressionEditorFooter(
  { name, isReady, onNameChange, onCancel, onRun, onDone },
  ref,
) {
  const isNamed = name.trim().length > 0;

  return (
    <LayoutFooter>
      <Flex ref={ref} gap="xxs" align="center" justify="end" p="0" pr="sm">
        <NameInput
          value={name}
          onChange={onNameChange}
          onSubmit={onDone}
          expressionMode="expression"
        />
        <Flex py="sm" pr="sm" gap="sm">
          <Button variant="subtle" color="neutral" onClick={onCancel}>
            {t`Cancel`}
          </Button>
          <Button variant="default" disabled={!isReady} onClick={onRun}>
            {t`Run`}
          </Button>
          <Button
            variant="filled"
            disabled={!isReady || !isNamed}
            onClick={onDone}
          >
            {t`Done`}
          </Button>
        </Flex>
      </Flex>
    </LayoutFooter>
  );
});
