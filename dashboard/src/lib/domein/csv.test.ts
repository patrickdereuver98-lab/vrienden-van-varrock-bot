import { expect, it } from "vitest";

import { csvCel, maakCsv } from "./csv";

it("maakt formules onschadelijk en citeert scheidingstekens", () => {
  expect(csvCel("=SOM(A1)")).toBe("'=SOM(A1)");
  expect(csvCel("@naam")).toBe("'@naam");
  expect(csvCel('a;"b"')).toBe('"a;""b"""');
  expect(csvCel(null)).toBe("");
  expect(maakCsv(["a", "b"], [["x", 1]])).toBe("\uFEFFa;b\r\nx;1\r\n");
});
