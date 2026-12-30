---
name: kobalte-2-pitfalls
description: What Kobalte 2.2 gets wrong or leaves out under our rules, and where packages/ui works around it
metadata:
  type: project
---

Only `packages/ui` imports it. After an update, take the workarounds out one at a time; `overlay.test.tsx` and `inputs.test.tsx` cover them.

**Overlays** (`src/overlay/live/`)
- `Drawer` ignores `onOpenAutoFocus`, `onCloseAutoFocus` and `onInteractOutside`. Our `Sheet` is a `Dialog` that slides in.
- A modal menu hides the page from screen readers but leaves its links in the Tab order. Ours has `modal={false}` and moves the focus itself.
- Tabs mark Escape as used, so a dialog would not close from a focused tab.
- A closing box waits for every animation inside it, up to 10 s, and locks the page so long. `kit.css` holds them still.
- Its popups have no place yet when their content settles: focus with `preventScroll`, or the page jumps to the top.
- Triggers open on `pointerdown` and know only their own `disabled`, not that of a `<fieldset>` around them.
- Escape is counted with the keys still held: a test that sends `keydown` without `keyup` never closes the dialog.

**Choosing** (`src/form/pick/live/`)
- The Combobox writes its own text back into the field at Escape, Tab, a press outside, and when the array in `value` is a new one with the same choices. `SearchBox.tsx` decides alone what stands there.
- A reset of the form makes it choose nothing and take the focus.
- `onChange` has only the choices that are among the `options` shown now. While somebody searches, the others have to be added again.
- Its own list draws every row anew with each letter. Ours is `virtualized`.

**Dates.** Its Calendar takes the start of the week from the language and "today" from the device. Ours is in `src/form/inputs/`.

**A `ref` arrow needs a block body** (`{ box = el; }`), or TypeScript infers the wrong element.

Related: [[solid-2-pitfalls]], [[two-copies-of-solid]]
