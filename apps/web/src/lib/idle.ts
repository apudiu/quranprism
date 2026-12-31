/** Once the page is there and has nothing better to do. Gives what takes it back. */
export function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run, { timeout: 3000 });
    return () => cancelIdleCallback(id);
  }
  // Safari.
  const id = setTimeout(run, 200);
  return () => clearTimeout(id);
}
