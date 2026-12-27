/** De cookie tussen start en callback. `__Host-`: alleen over HTTPS en alleen voor precies dit domein. */
export const POGING_COOKIE = "__Host-vvv_leden_login";
export const POGING_OPTIES = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };
