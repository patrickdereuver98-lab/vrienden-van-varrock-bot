import { describe, expect, it } from "vitest";

import { isOpenbaar } from "./openbaar";

describe("isOpenbaar", () => {
  it("laat privacybeleid en voorwaarden zonder inlog door", () => {
    expect(isOpenbaar("/privacy")).toBe(true);
    expect(isOpenbaar("/voorwaarden")).toBe(true);
  });

  it("laat inloggen en de auth-callback door", () => {
    expect(isOpenbaar("/login")).toBe(true);
    expect(isOpenbaar("/auth/callback")).toBe(true);
  });

  it("laat de openbare gegevens voor de website door, andere api-paden niet", () => {
    expect(isOpenbaar("/api/openbaar/clan")).toBe(true);
    expect(isOpenbaar("/api/leden")).toBe(false);
  });

  it("houdt beheerpagina's achter de inlog", () => {
    expect(isOpenbaar("/")).toBe(false);
    expect(isOpenbaar("/leden")).toBe(false);
    expect(isOpenbaar("/instellingen")).toBe(false);
    expect(isOpenbaar("/login-nep")).toBe(false);
    expect(isOpenbaar("/aanmelden")).toBe(false);
  });
});
