import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { PerKeer } from "@/components/PerKeer";
import { SnelLink } from "@/components/SnelLink";
import { Badge, Kaart } from "@/components/ui";
import { bevestigKoppelingen, koppelZelf, verwijderVooraf, wijsSuggestieAf } from "@/lib/acties-koppelen";
import type { Lid } from "@/lib/data";
import { discordLabel, type DiscordLid, type KoppelRij, type KoppelVooraf } from "@/lib/domein/koppelen";
import { toonTijd } from "@/lib/domein/tijd";

const DISCORD_LIJST = "discord-lijst";
const RSN_LIJST = "rsn-lijst";

/** Iedereen in Discord zonder RSN. Eén keer op de pagina; alle zoekvelden gebruiken dezelfde lijst. */
export function DiscordLijst({ vrij }: { vrij: DiscordLid[] }) {
  return <datalist id={DISCORD_LIJST}>{vrij.map((d) => <option key={d.discord_id} value={discordLabel(d)} />)}</datalist>;
}

/** Zoekveld om dit lid zelf aan iemand in Discord te koppelen. */
export function KoppelVeld({ rsn }: { rsn: string }) {
  return (
    <ActieFormulier actie={koppelZelf} className="w-full max-w-md">
      <input type="hidden" name="rsn" value={rsn} />
      <div className="flex items-center gap-2">
        <input name="discord" list={DISCORD_LIJST} required autoComplete="off" placeholder="Zoek in Discord"
          aria-label={`Discord-naam van ${rsn}`} className="veld min-w-0 flex-1" />
        <Knop variant="secundair">Koppelen</Knop>
      </div>
    </ActieFormulier>
  );
}

const datum = (iso: string | null) => (iso ? toonTijd(iso.length === 10 ? `${iso}T12:00:00Z` : iso, "datum") : "onbekend");

function Rij({ rij: { lid, suggesties }, kaartHref }: { rij: KoppelRij<Lid>; kaartHref: (id: string) => string }) {
  const rsn = lid.rsn!;
  return (
    <li className="grid gap-3 py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-6">
      <div>
        <SnelLink href={kaartHref(lid.id)} scroll={false} className="font-semibold text-merk hover:underline">{rsn}</SnelLink>
        <p className="text-hulp text-tekst-3">In de clan: {datum(lid.joined_clan_at)}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        {suggesties.map(({ discord: d, reden, sterk }) => (
          <div key={d.discord_id} className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-56">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="break-all font-medium text-tekst">{discordLabel(d)}</span>
                {sterk && <Badge soort="goed">sterke match</Badge>}
              </p>
              <p className="text-hulp text-tekst-3">{reden}. In Discord: {datum(d.server_sinds)}</p>
            </div>
            <div className="flex gap-2">
              <ActieFormulier actie={bevestigKoppelingen}>
                <input type="hidden" name="paar" value={`${lid.id}:${d.discord_id}`} />
                <Knop variant="secundair" klein>Koppelen</Knop>
              </ActieFormulier>
              <ActieFormulier actie={wijsSuggestieAf}>
                <input type="hidden" name="paar" value={`${lid.id}:${d.discord_id}`} />
                <input type="hidden" name="rsn" value={rsn} />
                <Knop variant="ghost" klein>Klopt niet</Knop>
              </ActieFormulier>
            </div>
          </div>
        ))}
        {suggesties.length ? (
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm text-tekst-2 sm:min-h-0">Iemand anders kiezen</summary>
            <div className="mt-2"><KoppelVeld rsn={rsn} /></div>
          </details>
        ) : <KoppelVeld rsn={rsn} />}
      </div>
    </li>
  );
}

function Lijst({ rijen, kaartHref }: { rijen: KoppelRij<Lid>[]; kaartHref: (id: string) => string }) {
  return <PerKeer per={10} className="divide-y divide-paneel-rand" rijen={rijen.map((r) => <Rij key={r.lid.id} rij={r} kaartHref={kaartHref} />)} />;
}

/** Tabblad Koppelen: suggesties bevestigen, zelf koppelen, of een RSN vast invullen. */
export function Koppelen({ rijen, vrij, vooraf, discord, kaartHref }: {
  rijen: KoppelRij<Lid>[]; vrij: DiscordLid[]; vooraf: KoppelVooraf[];
  /** Iedereen in Discord; leeg = de bot heeft de lijst nog niet doorgegeven, null = database nog niet bijgewerkt. */
  discord: DiscordLid[] | null; kaartHref: (id: string) => string;
}) {
  if (!discord?.length) {
    return (
      <Kaart titel="Koppelen">
        <p className="text-sm text-tekst-2">{discord
          ? "De bot heeft de ledenlijst van Discord nog niet doorgegeven. Dat gebeurt elke 5 minuten."
          : "Koppelen met suggesties kan zodra de database is bijgewerkt."}</p>
      </Kaart>
    );
  }
  const met = rijen.filter((r) => r.suggesties.length);
  const zonder = rijen.filter((r) => !r.suggesties.length);
  const sterk = met.filter((r) => r.suggesties[0].sterk);
  const perId = new Map(discord.map((d) => [d.discord_id, d]));
  return (
    <div className="flex flex-col gap-6">
      <DiscordLijst vrij={vrij} />
      <datalist id={RSN_LIJST}>{rijen.map((r) => <option key={r.lid.id} value={r.lid.rsn!} />)}</datalist>

      <Kaart titel={`Suggesties (${met.length})`}
        uitleg="De bot vergelijkt de namen, en de dag waarop iemand in de clan en in Discord kwam. Hij koppelt pas als jij dat zegt.">
        {sterk.length > 1 && (
          <ActieFormulier actie={bevestigKoppelingen} className="mb-2">
            {sterk.map((r) => <input key={r.lid.id} type="hidden" name="paar" value={`${r.lid.id}:${r.suggesties[0].discord.discord_id}`} />)}
            <Knop bevestig={{
              vraag: `${sterk.length} leden koppelen?`,
              uitleg: "Alle leden met een sterke match. Klopt er een niet, dan kun je die op de ledenkaart weer ontkoppelen.",
              ja: `${sterk.length} koppelen`, nee: "Eerst nakijken",
            }} variant="primair">{sterk.length} sterke matches koppelen</Knop>
          </ActieFormulier>
        )}
        {met.length ? <Lijst rijen={met} kaartHref={kaartHref} />
          : <p className="text-sm text-tekst-2">Geen suggesties. Koppel hieronder zelf.</p>}
      </Kaart>

      <Kaart titel="Zelf koppelen"
        uitleg="Kies een RSN uit de lijst of typ er zelf een. Zit die nog niet in de clan, dan koppelt de bot vanzelf zodra dat wel zo is.">
        <ActieFormulier actie={koppelZelf} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="zelf-discord">Discord</label>
            <input id="zelf-discord" name="discord" list={DISCORD_LIJST} required autoComplete="off" placeholder="Zoek op naam" className="veld" />
          </div>
          <div>
            <label className="label" htmlFor="zelf-rsn">RSN</label>
            <input id="zelf-rsn" name="rsn" list={RSN_LIJST} required maxLength={12} autoComplete="off" placeholder="Kies of typ" className="veld" />
          </div>
          <Knop variant="secundair">Koppelen</Knop>
        </ActieFormulier>
        {vooraf.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-2 text-sm font-semibold">Wacht tot de RSN in de clan komt</h3>
            <ul className="divide-y divide-paneel-rand text-sm">
              {vooraf.map((v) => {
                const d = perId.get(v.discord_id);
                return (
                  <li key={v.discord_id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span><strong>{v.rsn}</strong> voor {d ? discordLabel(d) : "iemand die niet meer in Discord zit"}</span>
                    <ActieFormulier actie={verwijderVooraf}>
                      <input type="hidden" name="discord_id" value={v.discord_id} />
                      <Knop variant="ghost" klein>Weghalen</Knop>
                    </ActieFormulier>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Kaart>

      {zonder.length > 0 && (
        <Kaart titel={`Zonder suggestie (${zonder.length})`} uitleg="Nieuwste eerst. Niet iedereen in de clan zit ook in Discord, dus dit hoeft niet leeg.">
          <details open={!met.length}>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm text-merk sm:min-h-0">Lijst tonen</summary>
            <Lijst rijen={zonder} kaartHref={kaartHref} />
          </details>
        </Kaart>
      )}
    </div>
  );
}
