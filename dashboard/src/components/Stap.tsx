/** Genummerde stap in "Nieuw event". */
export function Stap({ nummer, titel, children }: { nummer: number; titel: string; children: React.ReactNode }) {
  return (
    <section className="mt-7 first:mt-0">
      <h2 className="breed mb-3 flex items-center gap-3 text-lg">
        <span aria-hidden className="grid size-7 place-items-center rounded-full bg-tekst text-sm text-white">{nummer}</span>
        {titel}
      </h2>
      {children}
    </section>
  );
}
