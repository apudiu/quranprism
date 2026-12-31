import { expect, it } from "vitest";

import { policy } from "./vite.ts";

const html =
  '<head><script>show()</script><script type="module" src="/assets/a.js"></script></head>';
const rules = (elsewhere: (string | undefined)[] = []): Record<string, string> =>
  Object.fromEntries(
    policy(html, elsewhere)
      .split("; ")
      .map((rule) => [rule.split(" ")[0]!, rule.split(" ").slice(1).join(" ")]),
  );

it("lets the script inside the page run, and no other that somebody put into it", () => {
  // The sum of "show()".
  const sum = new Bun.CryptoHasher("sha256").update("show()").digest("base64");
  expect(rules()["script-src"]).toBe(`'self' 'sha256-${sum}'`);
  expect(policy(html, [])).not.toContain("unsafe");
});

it("lets the page talk to its own address and to that of the API", () => {
  expect(rules([undefined, ""])["connect-src"]).toBe("'self'");
  expect(rules(["https://api.example/v1"])["connect-src"]).toBe("'self' https://api.example");
});

it("lets nobody show the page in a frame", () => {
  expect(rules()["frame-ancestors"]).toBe("'none'");
});
