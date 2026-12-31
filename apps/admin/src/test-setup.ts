import { vi } from "vitest";

/**
 * What waits for a dialog or a menu waits for its script too, which loads when it
 * is opened first. A second is not enough for that on a busy machine.
 */
const { waitFor } = vi;
vi.waitFor = (callback, options = 5_000) => waitFor(callback, options);
