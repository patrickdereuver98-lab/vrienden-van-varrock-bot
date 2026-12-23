// CSV voor Excel in het Nederlands: puntkomma's, en een BOM zodat tekens kloppen.

/** Cel veilig maken: aanhalingstekens verdubbelen, en niets dat Excel als formule uitvoert. */
export function csvCel(waarde: string | number | null | undefined): string {
  let t = waarde == null ? "" : String(waarde);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function maakCsv(koppen: string[], rijen: (string | number | null | undefined)[][]): string {
  return "\uFEFF" + [koppen, ...rijen].map((r) => r.map(csvCel).join(";")).join("\r\n") + "\r\n";
}
