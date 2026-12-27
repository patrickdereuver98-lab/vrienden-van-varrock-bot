import { describe, expect, it } from "vitest";

import { csp } from "./beveiliging";

describe("csp", () => {
  const regel = csp("abc", "https://x.supabase.co/");

  it("staat alleen scripts met de nonce toe en geen frames", () => {
    expect(regel).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic';");
    expect(regel).not.toContain("unsafe-eval");
    expect(regel).toContain("frame-ancestors 'none'");
  });

  it("laat plaatjes uit de eigen opslag toe", () => {
    expect(regel).toMatch(/img-src [^;]*https:\/\/x\.supabase\.co(;| )/);
  });
});
