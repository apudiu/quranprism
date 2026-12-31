import { createSignal, flush } from "solid-js";
import { expect, it, vi } from "vitest";

import { formatBytes } from "../../foundation";
import { Field, Form, type FormSave } from "../../form";
import { describedBy, show, until } from "../../testing/render";
import { FileInput, type FileInputProps } from "./index";

const idle: FormSave = { isPending: false, isBlocked: false, error: null };
const pdf = new File(["%PDF-1.7"], "letter.PDF", { type: "application/pdf" });

function form(more: Partial<FileInputProps> = {}) {
  const onSubmit = vi.fn<(fields: FormData) => boolean>(() => false);
  const shown = show(() => (
    <Form record={{ id: "1" }} save={idle} onSubmit={onSubmit}>
      <Field name="letter" label="Letter" required>
        {(c) => <FileInput {...c} accept=".pdf, image/*" maxBytes={1000} {...more} />}
      </Field>
    </Form>
  ));
  const input = shown.$<HTMLInputElement>("input[type=file]");
  return {
    ...shown,
    onSubmit,
    input,
    choose(file: File | undefined) {
      // jsdom has no way to choose one, and its list cannot be made.
      Object.defineProperty(input, "files", { value: file ? [file] : [], configurable: true });
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
      flush();
    },
    async send() {
      onSubmit.mockClear();
      shown.$<HTMLFormElement>("form").requestSubmit();
      await new Promise((done) => setTimeout(done, 20));
      return onSubmit.mock.calls.length;
    },
    says: () => describedBy(input).join(" "),
  };
}

it("shows the file by its name and size, and hands it over at once", () => {
  const onPick = vi.fn();
  const { choose, root, says } = form({ onPick });
  expect(root.textContent).toContain("Choose a file, or drop it here");
  choose(pdf);
  expect(root.textContent).toContain("letter.PDF");
  expect(says()).toContain("8 bytes");
  expect(onPick).toHaveBeenCalledWith(pdf);
});

it.each([
  ["of another kind", new File(["MZ"], "run.exe"), "Not this kind of file."],
  ["that is too large", new File(["x".repeat(1200)], "a.pdf"), "1.2 kB is more than 1 kB."],
  ["with nothing in it", new File([], "a.pdf"), "Nothing in it."],
])("tells of a file %s at once, and gives it to nobody", async (_, file, words) => {
  const onPick = vi.fn();
  const { choose, send, input, says } = form({ onPick });
  choose(file);
  expect(says()).toContain(words);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(onPick).toHaveBeenCalledWith(undefined);
  expect(await send()).toBe(0);
  // Once, and not by the field and by the part.
  expect(says().split(words)).toHaveLength(2);
});

it("takes a kind that is named by its type", () => {
  const { choose, input } = form();
  choose(new File(["x"], "scan", { type: "image/png" }));
  expect(input.getAttribute("aria-invalid")).not.toBe("true");
});

it("asks for one where it is required, only when the form is sent", async () => {
  const { send, says } = form();
  expect(says()).toBe("");
  expect(await send()).toBe(0);
  expect(says()).toContain("A file is needed.");
});

it("says what the server had against it, until another one is chosen", async () => {
  const [problem, setProblem] = createSignal<string>();
  const { choose, send, says } = form({
    // The input of jsdom does not know that it was given a file.
    required: false,
    get problem() {
      return problem();
    },
  });
  choose(pdf);
  setProblem("Broken.");
  flush();
  expect(says()).toContain("Broken.");
  expect(await send()).toBe(0);
  setProblem(undefined);
  flush();
  expect(await send()).toBe(1);
});

it("takes it away again, and keeps the focus in the field", () => {
  const onPick = vi.fn();
  const { choose, named, input, root } = form({ onPick });
  choose(pdf);
  Object.defineProperty(input, "files", { value: [], configurable: true });
  named("button", "Take the file away").click();
  flush();
  expect(onPick).toHaveBeenLastCalledWith(undefined);
  expect(root.textContent).toContain("Choose a file, or drop it here");
  expect(document.activeElement).toBe(input);
});

it("lets the form wait for what is still being uploaded", async () => {
  let done: (() => void) | undefined;
  const uploading = new Promise<void>((resolve) => (done = resolve));
  const { choose, send, onSubmit } = form({ required: false, onPick: () => uploading });
  choose(pdf);
  expect(await send()).toBe(0);
  done?.();
  await until(() => expect(onSubmit).toHaveBeenCalledTimes(1));
});

it("writes a size as a phone does", () => {
  expect(formatBytes(1, "en-GB")).toBe("1 byte");
  expect(formatBytes(20_000_000, "en-GB")).toBe("20 MB");
  expect(formatBytes(2_440_000, "en-GB")).toBe("2.4 MB");
  expect(formatBytes(999_960, "en-GB")).toBe("1 MB");
  expect(formatBytes(0, "en-GB")).toBe("0 bytes");
});
