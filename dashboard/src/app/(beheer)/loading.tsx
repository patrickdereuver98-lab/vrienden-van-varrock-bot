import { PaginaKop } from "@/components/ui";

/** Skelet terwijl een pagina laadt: de kop staat er al, zodat de indeling niet verspringt. */
export default function Laden() {
  return (
    <>
      <PaginaKop titel="Laden…" />
      <div aria-busy="true" aria-live="polite" className="animate-pulse motion-reduce:animate-none">
        <span className="sr-only">Pagina laden…</span>
        <div aria-hidden className="mb-3 h-6 w-40 rounded-md bg-paneel-rand" />
        <div aria-hidden className="grid gap-7 lg:grid-cols-3">
          <div className="h-72 rounded-2xl bg-paneel shadow-vlak lg:col-span-2" />
          <div className="h-72 rounded-2xl bg-paneel shadow-vlak" />
        </div>
      </div>
    </>
  );
}
