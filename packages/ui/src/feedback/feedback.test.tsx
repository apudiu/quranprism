import { createSignal, flush } from "solid-js";
import { expect, it, vi } from "vitest";

import { Button } from "../foundation/Button";
import { show, until } from "../testing/render";
import {
  Banner,
  EmptyState,
  ErrorState,
  NoAccess,
  Note,
  NotReady,
  SkeletonLines,
  StatusMark,
  type BannerMessage,
  type StepStatus,
} from "./index";

it("a skeleton is silent, but for the words that come when it takes long", () => {
  const { root } = show(() => <SkeletonLines count={3} />);
  expect(root.querySelectorAll("[aria-hidden=true]")).toHaveLength(3);
  expect(root.textContent).toBe("This is taking longer than usual.");
  expect(root.querySelector("p")!.className).toContain("animate-late");
});

it("an error says why, and lets the person try again", async () => {
  const retry = vi.fn();
  const [stale, setStale] = createSignal(false);
  const { $ } = show(
    () => (
      <ErrorState error="gone" codes={{ gone: "It is gone." }} onRetry={retry} stale={stale()} />
    ),
    { errorText: (error, codes) => codes?.[String(error)] ?? "?" },
  );
  expect($("[role=alert]").textContent).toBe("We could not load this.It is gone.Try again");
  $("button").click();
  expect(retry).toHaveBeenCalledOnce();
  setStale(true);
  await until(() => expect($("[role=alert]").textContent).toContain("Could not refresh."));
});

it("does not offer to try again what cannot help", () => {
  const { root } = show(() => <ErrorState error="403" onRetry={() => undefined} />, {
    canRetry: () => false,
  });
  expect(root.querySelector("button")).toBeNull();
});

it("an empty place has one sentence and the first action", () => {
  const { root } = show(() => (
    <>
      <EmptyState text="Nobody is here yet." action={<Button>Add reciter</Button>} />
      <NoAccess text="You don't have access to this page." />
    </>
  ));
  expect(root.querySelectorAll("button")).toHaveLength(1);
  expect(root.textContent).toContain("Nobody is here yet.");
});

it("says by itself what changes while the page is open", () => {
  const { root } = show(() => (
    <>
      <NotReady text="The recording is being worked on." />
      <Banner messages={[{ tone: "info", text: "The catalog is read-only." }]} />
    </>
  ));
  expect([...root.querySelectorAll("[role=status]")].map((s) => s.textContent)).toEqual([
    "The recording is being worked on.",
    "The catalog is read-only.",
  ]);
});

it.each([
  ["info", "border-line"],
  ["success", "border-brand"],
  ["attn", "border-attn"],
  ["danger", "bg-danger-soft"],
] as const)("a note that is %s has its look and an icon", (tone, look) => {
  const { root } = show(() => (
    <Note tone={tone} role="status" class="mt-4">
      Some Surahs have no reciter.
    </Note>
  ));
  const note = root.querySelector("[role=status]")!;
  expect(note.className).toContain(look);
  expect(note.className).toContain("mt-4");
  expect(note.querySelectorAll("svg")).toHaveLength(1);
  expect(note.textContent).toBe("Some Surahs have no reciter.");
});

it("of several banners only the most urgent is shown, with what to do about it", async () => {
  const [messages, setMessages] = createSignal<BannerMessage[]>([
    { tone: "info", text: "The catalog is read-only." },
    { tone: "danger", text: "The upload was interrupted.", action: () => <Button>Go on</Button> },
    { tone: "attn", text: "Away tonight at 11 pm." },
  ]);
  const { $ } = show(() => <Banner messages={messages()} />);
  expect($("[role=status]").textContent).toBe("The upload was interrupted.Go on");
  setMessages((all) => all.filter((m) => m.tone !== "danger"));
  await until(() => expect($("[role=status]").textContent).toBe("Away tonight at 11 pm."));
  // The place stays, so that a screen reader hears the next one.
  setMessages([]);
  await until(() => expect($("[role=status]").textContent).toBe(""));
});

it("a note without a tone is its text, and gets its look when it has one", () => {
  const [tone, setTone] = createSignal<"attn">();
  const { root } = show(() => <Note tone={tone()}>Closed.</Note>);
  expect(root.querySelector("svg")).toBeNull();
  setTone("attn");
  flush();
  expect(root.querySelectorAll("svg")).toHaveLength(1);
  expect(root.querySelector(".border-attn")?.textContent).toBe("Closed.");
});

it("a mark shows how far a step is, and says it", async () => {
  const [status, setStatus] = createSignal<StepStatus>("pending");
  const [progress, setProgress] = createSignal<number>();
  const { $, root } = show(() => (
    <StatusMark status={status()} progress={progress()} label="Rows checked" said={status()} />
  ));
  const ring = (): string | null => $("circle:nth-child(2)").getAttribute("stroke-dasharray");
  expect(root.textContent).toBe("Rows checkedpending");
  setStatus("running");
  await until(() => expect($("svg").hasAttribute("data-turns")).toBe(true));
  // What is known fills the ring, and never more than all of it.
  setProgress(1.4);
  await until(() => expect(ring()).toBe("1 0"));
  expect($("svg").hasAttribute("data-turns")).toBe(false);
  setProgress(0.25);
  await until(() => expect(ring()).toBe("0.25 0.75"));
  setStatus("done");
  await until(() => expect(ring()).toBe("1 0"));
  expect(root.textContent).toBe("Rows checkeddone");
});
