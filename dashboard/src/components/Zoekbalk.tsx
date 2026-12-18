import Link from "next/link";

/**
 * Eén zoekveld met filters (`sleutel:waarde`). Werkt zonder JavaScript: het formulier zet `?q=` in de URL.
 * De voorbeelden zijn klikbaar en voegen hun filter toe aan wat er al staat.
 */
export function Zoekbalk({ pad, q, placeholder, voorbeelden, extra = {} }: {
  pad: string;
  q: string;
  placeholder: string;
  voorbeelden: { filter: string; uitleg: string }[];
  extra?: Record<string, string>;
}) {
  const metFilter = (filter: string) => {
    const nieuw = q.includes(filter) ? q : `${q} ${filter}`.trim();
    return `${pad}?${new URLSearchParams({ ...extra, q: nieuw })}`;
  };
  return (
    <div className="mb-4">
      <form action={pad} className="flex gap-2">
        {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input name="q" type="search" defaultValue={q} placeholder={placeholder} aria-label="Zoeken"
          className="veld min-w-0 flex-1 sm:max-w-md" autoComplete="off" />
        <button className="shrink-0 rounded-md border border-paneel-rand px-4 py-2 text-sm hover:border-goud">Zoeken</button>
        {q && (
          <Link href={`${pad}?${new URLSearchParams(extra)}`}
            className="shrink-0 self-center text-sm text-slate-400 hover:text-white">Wissen</Link>
        )}
      </form>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
        <span>Filters:</span>
        {voorbeelden.map((v) => (
          <Link key={v.filter} href={metFilter(v.filter)} title={v.uitleg}
            className="rounded-full border border-paneel-rand px-2 py-0.5 font-mono text-slate-300 hover:border-goud hover:text-white">
            {v.filter}
          </Link>
        ))}
      </div>
    </div>
  );
}
