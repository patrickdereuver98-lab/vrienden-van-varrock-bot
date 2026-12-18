/** Skelet terwijl een pagina laadt: kop, tabbladen en een paar kaarten, zodat de indeling niet verspringt. */
export default function Laden() {
  return (
    <div aria-busy="true" aria-live="polite" className="animate-pulse motion-reduce:animate-none">
      <span className="sr-only">Pagina laden…</span>
      <div aria-hidden className="mb-6 space-y-2">
        <div className="h-7 w-48 rounded-md bg-paneel-hoog" />
        <div className="h-4 w-80 max-w-full rounded-md bg-paneel-hoog/70" />
      </div>
      <div aria-hidden className="mb-6 h-10 border-b border-paneel-rand" />
      <div aria-hidden className="grid gap-6 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-56 rounded-xl border border-paneel-rand bg-paneel" />
        ))}
      </div>
    </div>
  );
}
