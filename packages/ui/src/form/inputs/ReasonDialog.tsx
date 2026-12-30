import type { JSX } from "@solidjs/web";
import { Show, createEffect, createMemo, untrack } from "solid-js";

import {
  Field,
  Form,
  FormActions,
  SubmitButton,
  TextArea,
  type FormCodes,
  type FormRecord,
  type FormSave,
} from "../../form";
import { isSending, keyOf } from "../../form/base/context";
import { Button } from "../../foundation/Button";
import { Dialog } from "../../overlay/Dialog";
import { useText } from "../../provider";
import { useInputs } from "./settings";

/**
 * Asks why, before something that needs a written reason. The field is called "reason".
 *
 * The box closes when onReason answers true, as mutate() does. Without that it
 * stays as it was typed, with the API's answer. When the record changes while it is
 * open it says so, and the next press sends nothing.
 */
export function ReasonDialog<R extends FormRecord>(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What is decided about, as it was loaded. */
  record: R | undefined;
  /** Names the thing: "Refuse the recording of Al-Kahf?" */
  title: string;
  /** What happens then. */
  text?: string;
  /** The verb of the button that led here: "Refuse". */
  action: string;
  danger?: boolean;
  /** Instead of "Reason". */
  label?: string;
  hint?: string;
  /** The result of useApiMutation. */
  save: FormSave;
  codes?: FormCodes;
  onReason: (reason: string, record: R) => boolean | Promise<boolean>;
}): JSX.Element {
  const ui = useText();
  const inputs = useInputs();
  const reasonOf = (fields: FormData): string => String(fields.get("reason") ?? "").trim();
  /** What it was opened for, also when a page without useRow has lost it. */
  const about = createMemo<string | undefined>((last) =>
    props.open ? (keyOf(props.record) ?? last) : undefined,
  );
  createEffect(about, (id) =>
    // oxlint-disable-next-line solid/reactivity -- asks reads the record when it needs it
    id === undefined ? undefined : untrack(() => props.save.asks?.(() => props.record)),
  );
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        // What runs cannot be called back, and its answer has to be seen.
        if (!isSending(props.save)) props.onOpenChange(open);
      }}
      title={props.title}
      description={props.text}
      staysWhileSaving
    >
      <Form
        record={props.record}
        save={props.save}
        codes={props.codes}
        check={(fields) => ({ reason: reasonOf(fields) ? undefined : ui.required })}
        // oxlint-disable-next-line solid/reactivity -- runs for a press, and reads nothing after the wait
        onSubmit={async (fields, record) => {
          const isDone = (await untrack(() => props.onReason(reasonOf(fields), record))) === true;
          if (isDone) props.onOpenChange(false);
          return isDone;
        }}
        class="grid gap-4"
      >
        <Field name="reason" label={props.label ?? inputs.text.reason} hint={props.hint} required>
          {(control) => <TextArea {...control} />}
        </Field>
        <Show when={about() !== undefined && props.record === undefined}>
          <p role="alert" class="text-small font-medium text-danger">
            {ui.gone}
          </p>
        </Show>
        <FormActions>
          <Button disabled={isSending(props.save)} onClick={() => props.onOpenChange(false)}>
            {ui.cancel}
          </Button>
          <SubmitButton variant={props.danger ? "danger" : "primary"}>{props.action}</SubmitButton>
        </FormActions>
      </Form>
    </Dialog>
  );
}
