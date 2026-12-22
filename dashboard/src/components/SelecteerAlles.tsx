"use client";

/** Vinkt in één keer alle vakjes `naam` van hetzelfde formulier aan of uit (ook die erbuiten staan met form=…). */
export function SelecteerAlles({ naam }: { naam: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-tekst-2">
      <input type="checkbox" className="size-4 accent-schild" onChange={(e) => {
        const form = e.currentTarget.form;
        for (const el of Array.from(form?.elements ?? [])) {
          if (el instanceof HTMLInputElement && el.name === naam) el.checked = e.currentTarget.checked;
        }
      }} />
      Alles selecteren
    </label>
  );
}
