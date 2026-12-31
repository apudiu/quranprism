// What opens over the page.
import { createTranslator } from "@qp/ui";
import { Field, Form, FormActions, SubmitButton, TextArea, newRecord } from "@qp/ui/form";
import { ReasonDialog } from "@qp/ui/form/inputs";
import { Button, Section } from "@qp/ui/foundation";
import { Download, Trash2 } from "@qp/ui/icons";
import { Confirm, Dialog, Menu, Popover, Sheet, Tabs, Tooltip, showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { createSignal } from "solid-js";

import { demoPart } from "~/lib/paths";

import { Sample, idle, wait } from "./Sample";
import { words } from "./words.en";

const w = createTranslator(words);
const NOTE = newRecord("note");
const RECORDING = { id: "al-kahf" };

type Popup = "dialog" | "sheet" | "typed" | "delete" | "reason" | "popover" | "tabs";

export function Popups(): JSX.Element {
  const [open, setOpen] = createSignal<Popup | null>(null);
  const [tab, setTab] = createSignal("audio");
  const [isDeleting, setDeleting] = createSignal(false);
  let anchor: HTMLButtonElement | undefined;
  const state = (popup: Popup) => ({
    get open() {
      return open() === popup;
    },
    onOpenChange: (is: boolean) => setOpen(is ? popup : null),
  });
  const opens = (popup: Popup) => () => void setOpen(popup);
  const remove = async (): Promise<boolean> => {
    setDeleting(true);
    await wait(1000);
    setDeleting(false);
    showToast(w("deleted"));
    return true;
  };

  return (
    <Section title={w("popups")}>
      <div class="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3">
        <Sample of="dialog">
          <Button onClick={opens("dialog")}>{w("openDialog")}</Button>
        </Sample>
        <Sample of="dialogTabs">
          <Button onClick={opens("tabs")}>{w("openTabs")}</Button>
        </Sample>
        <Sample of="sheet">
          <Button onClick={opens("sheet")}>{w("openSheet")}</Button>
        </Sample>
        <Sample of="confirmTyped">
          <Button onClick={opens("typed")}>{w("openTyped")}</Button>
        </Sample>
        <Sample of="confirmDanger">
          <Button onClick={opens("delete")}>{w("remove")}</Button>
        </Sample>
        <Sample of="reason">
          <Button onClick={opens("reason")}>{w("openReason")}</Button>
        </Sample>
        <Sample of="menu">
          <Menu
            label={w("actions")}
            items={[
              { label: w("edit"), onSelect: opens("dialog") },
              { label: w("history"), href: `${demoPart("opens")}?history` },
              { label: w("download"), icon: Download, disabled: true },
              { label: w("remove"), icon: Trash2, danger: true, onSelect: opens("delete") },
            ]}
          />
        </Sample>
        <Sample of="popover">
          <Button
            ref={anchor}
            aria-haspopup="dialog"
            aria-expanded={open() === "popover" ? "true" : "false"}
            onClick={() => setOpen((o) => (o === "popover" ? null : "popover"))}
          >
            {w("openPopover")}
          </Button>
        </Sample>
        <Sample of="tooltip">
          <Tooltip text={w("tooltip")}>
            {(trigger) => (
              <button {...trigger} class="touch-target text-small underline decoration-dotted">
                {w("what")}
              </button>
            )}
          </Tooltip>
        </Sample>
      </div>
      <Sample of="details" class="mt-6">
        <details>
          <summary>{w("what")}</summary>
          <p class="pt-2">{w("tooltip")}</p>
        </details>
      </Sample>

      <Dialog {...state("dialog")} title={w("openDialog")} description={w("dialogText")}>
        <Form
          record={NOTE}
          save={idle}
          onSubmit={() => {
            setOpen(null);
            showToast(w("saved"));
            return true;
          }}
          class="flex flex-col gap-4"
        >
          <Field name="note" label={w("note")} required>
            {(control) => <TextArea {...control} />}
          </Field>
          <FormActions>
            <Button onClick={() => setOpen(null)}>{w("cancel")}</Button>
            <SubmitButton>{w("openDialog")}</SubmitButton>
          </FormActions>
        </Form>
      </Dialog>
      <Dialog
        {...state("tabs")}
        title={w("openTabs")}
        footer={<Button onClick={() => setOpen(null)}>{w("close")}</Button>}
      >
        <Tabs
          label={w("openTabs")}
          value={tab()}
          onChange={setTab}
          items={[
            { id: "audio", label: w("audio"), content: () => w("audioText") },
            { id: "rules", label: w("rules"), content: () => w("rulesText") },
          ]}
        />
      </Dialog>
      <Sheet {...state("sheet")} title={w("openSheet")} description={w("sheetText")}>
        <p>{w("sheetBody")}</p>
      </Sheet>
      <Confirm
        {...state("typed")}
        title={w("typedTitle")}
        text={w("typedText")}
        action={w("openTyped")}
        typed={w("yusuf")}
        danger
        onConfirm={() => showToast(w("withdrawn"))}
      />
      <Confirm
        {...state("delete")}
        title={w("deleteTitle")}
        text={w("deleteText")}
        action={w("remove")}
        danger
        save={{ isPending: isDeleting(), isBlocked: false }}
        onConfirm={remove}
      />
      <ReasonDialog
        {...state("reason")}
        record={RECORDING}
        title={w("reasonTitle")}
        text={w("reasonText")}
        action={w("openReason")}
        danger
        save={idle}
        onReason={() => {
          showToast(w("refused"));
          return true;
        }}
      />
      <Popover {...state("popover")} label={w("openPopover")} anchor={() => anchor}>
        <p class="w-64">{w("popoverText")}</p>
      </Popover>
    </Section>
  );
}
