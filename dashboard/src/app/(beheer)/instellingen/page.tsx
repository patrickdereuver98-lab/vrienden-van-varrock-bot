import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DiscordKiezer, type DiscordOptie } from "@/components/DiscordKiezer";
import { GetalVeld } from "@/components/GetalVeld";
import { Kaart, kiesTab, PaginaKop, Schakelaar, Tabbladen, Tabel, type Tab } from "@/components/ui";
import {
  slaBotIdentiteitOp, slaFunctiesOp, slaKanalenOp, slaLadderOp, slaServerOp, slaStaffRolOp, startOpdracht,
} from "@/lib/acties";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { ladderVeld } from "@/lib/domein/ranks";
import { BOT, FEATURES, FEATURES_ALGEMEEN, KANALEN } from "@/lib/domein/instellingen";
import { uitnodigingsLink } from "@/lib/domein/uitnodiging";

export const metadata: Metadata = { title: "Instellingen" };

const TABS: Tab[] = [
  { sleutel: "algemeen", label: "Algemeen" },
  { sleutel: "kanalen", label: "Kanalen en tijden" },
  { sleutel: "ranks", label: "Rank-ladder" },
];

/** Oude links naar tabbladen die verhuisd zijn. */
const VERHUISD: Record<string, string> = { events: "/events/instellingen", ai: "/ai" };

export default async function InstellingenPagina({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await vereisBeheerder();
  const gevraagd = (await searchParams).tab;
  if (gevraagd && VERHUISD[gevraagd]) redirect(VERHUISD[gevraagd]);
  const tab = kiesTab(TABS, gevraagd);
  const [inst, tiers, rollen, kanalen, status, toegang] = await Promise.all([
    data.instellingen(), data.rankTiers(), data.serverRollen(), data.serverKanalen(), data.botStatus(), huidigeToegang(),
  ]);
  const admin = toegang.soort === "toegang" && toegang.rol === "admin";
  const s = (k: string) => (inst[k] == null ? "" : String(inst[k]));
  const verborgen = typeof inst.server_kanalen_verborgen === "number" ? inst.server_kanalen_verborgen : 0;
  const rolOpties: DiscordOptie[] = rollen.map((r) => ({ id: r.id, naam: r.naam }));
  const kanaalOpties: DiscordOptie[] = kanalen.map((k) => ({ id: k.id, naam: k.naam, groep: k.categorie || undefined }));
  const vernieuwLijsten = (
    <ActieFormulier actie={startOpdracht} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="soort" value="server_lijsten" />
      <Knop variant="secundair" klein>Lijst vernieuwen</Knop>
      <span className="text-hulp text-tekst-3">
        {kanalen.length || rollen.length
          ? "Nieuw kanaal of nieuwe rol? De bot haalt de lijst elke 6 uur op, of nu met deze knop."
          : "De bot heeft de kanalen en rollen nog niet opgehaald. Klik op Lijst vernieuwen; tot die tijd vul je een ID in."}
      </span>
    </ActieFormulier>
  );

  return (
    <>
      <PaginaKop titel="Instellingen" uitleg="Hoe de bot werkt in de server. Eventinstellingen staan bij Events. Wijzigingen gelden direct." />
      <Tabbladen tabs={TABS} actief={tab} basis="/instellingen" label="Onderdelen van de instellingen" />

      {tab === "algemeen" && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Kaart titel="Functies" uitleg="Zet onderdelen van de bot aan of uit. Events en bingo zet je aan of uit bij Events > Instellingen.">
            <ActieFormulier actie={slaFunctiesOp} bewaak>
              <input type="hidden" name="functie" value="test_mode" />
              {FEATURES_ALGEMEEN.map((k) => <input key={k} type="hidden" name="functie" value={k} />)}
              <div className="divide-y divide-paneel-rand/60">
                <Schakelaar naam="test_mode" label="Testmodus" aan={inst.test_mode !== false}
                  uitleg="Alles naar het testkanaal, geen DM's aan nieuwe leden, geen rolwijzigingen." />
                {FEATURES_ALGEMEEN.map((k) => (
                  <Schakelaar key={k} naam={`feature_${k}`} label={FEATURES[k]} aan={inst[`feature_${k}`] !== false} />
                ))}
              </div>
              <div className="mt-4"><Knop>Functies opslaan</Knop></div>
            </ActieFormulier>
          </Kaart>

          <ServerKaart status={status} admin={admin} />

          <Kaart titel="Naam en prefix" uitleg="Hoe de bot heet in de server en waar commando's mee beginnen.">
            <ActieFormulier actie={slaBotIdentiteitOp} className="space-y-4" bewaak>
              <div>
                <label className="label" htmlFor="bot_bijnaam">Bijnaam in de server</label>
                <input id="bot_bijnaam" name="bot_bijnaam" maxLength={BOT.bijnaam_max} defaultValue={s("bot_bijnaam")}
                  placeholder="Leeg = gewone botnaam" className="veld" />
              </div>
              <div>
                <label className="label" htmlFor="bot_prefix">Prefix voor commando&apos;s</label>
                <input id="bot_prefix" name="bot_prefix" required maxLength={BOT.prefix_max} aria-describedby="prefix-uitleg"
                  defaultValue={s("bot_prefix") || BOT.prefix_standaard} className="veld max-w-24 font-mono" />
                <p id="prefix-uitleg" className="mt-1 text-hulp text-tekst-3">
                  Bijvoorbeeld <code>{s("bot_prefix") || BOT.prefix_standaard}status</code>. Slash-commando&apos;s blijven ook werken.
                </p>
              </div>
              <Knop>Naam en prefix opslaan</Knop>
            </ActieFormulier>
          </Kaart>

          <Kaart titel="Staff-rol"
            uitleg="Wie deze rol of een hogere heeft, telt als staff: staff-commando's in Discord gebruiken en met ✅ of ❌ beslissen over een drop-screenshot. Bij 🔎 tagt de bot deze rol. Wie de server of berichten mag beheren, telt altijd mee.">
            <ActieFormulier actie={slaStaffRolOp} className="flex flex-wrap items-end gap-3">
              <div className="min-w-60 flex-1">
                <label className="label" htmlFor="staff-rol">Staff vanaf rol</label>
                <DiscordKiezer id="staff-rol" naam="rol" soort="rol" opties={rolOpties}
                  waarde={typeof inst.event_staff_vanaf_rol === "string" ? inst.event_staff_vanaf_rol : ""}
                  leeg="Standaard: Captain en hoger" />
              </div>
              <Knop>Opslaan</Knop>
            </ActieFormulier>
            <div className="mt-4">{vernieuwLijsten}</div>
          </Kaart>
        </div>
      )}

      {tab === "kanalen" && (
        <Kaart titel="Kanalen en tijden"
          uitleg={kanalen.length
            ? "Kies per onderdeel het kanaal waar de bot post."
            : "Kanaal-ID kopiëren: zet in Discord de ontwikkelaarsmodus aan, klik met rechts op het kanaal en kies ‘ID kopiëren’."}>
          <div className="mb-5">{vernieuwLijsten}</div>
          {verborgen > 0 && (
            <p className="mb-5 text-sm text-let-op">
              {verborgen} kanalen kan de bot niet zien, dus die staan niet in de lijst en daar kan hij ook niet posten.
              Geef de rol van de bot in Discord het recht Kanalen bekijken op die kanalen (of hun categorie) en klik daarna op Lijst vernieuwen.
            </p>
          )}
          <ActieFormulier actie={slaKanalenOp} bewaak>
            <h3 className="mb-3 text-sm font-semibold text-white">Kanalen</h3>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Object.entries(KANALEN).map(([k, label]) => (
                <div key={k}>
                  <label className="label" htmlFor={`channel_${k}`}>{label}</label>
                  <DiscordKiezer id={`channel_${k}`} naam={`channel_${k}`} soort="kanaal" waarde={s(`channel_${k}`)}
                    opties={kanaalOpties} />
                </div>
              ))}
            </div>
            <h3 className="mb-3 mt-8 text-sm font-semibold text-white">Tijden en ritme</h3>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <GetalVeld naam="reminder_minutes" label="Herinnering vóór start/einde (min)" waarde={inst.reminder_minutes} min={5} max={1440} />
              <GetalVeld naam="sync_interval_minutes" label="WOM-sync elke … minuten" waarde={inst.sync_interval_minutes} min={15} max={1440} />
              <GetalVeld naam="rank_check_interval_minutes" label="Rank-check elke … minuten" waarde={inst.rank_check_interval_minutes} min={30} max={10080} />
              <GetalVeld naam="wom_group_id" label="Wise Old Man groep-ID" waarde={inst.wom_group_id} min={1} max={10_000_000} />
            </div>
            <div className="mt-6"><Knop>Kanalen en tijden opslaan</Knop></div>
          </ActieFormulier>
        </Kaart>
      )}

      {tab === "ranks" && (
        <Kaart titel="Rank-ladder"
          uitleg="Automatische ranks gaan op diensttijd. Eind- en speciale ranks past de bot nooit aan. De Discord-rol krijgt een lid bij een automatische rank-up.">
          <ActieFormulier actie={slaLadderOp} bewaak>
            <Tabel koppen={["Rank", "Soort", "Dagen in clan nodig", "Discord-rol"]}>
              {tiers.map((t) => (
                <tr key={t.name}>
                  <td className="font-medium text-white">{t.name}</td>
                  <td className="text-tekst-2">{t.is_endpoint ? "eind/speciaal" : t.is_auto ? "automatisch" : "speciaal"}</td>
                  <td>
                    {t.is_auto ? (
                      <input name={ladderVeld.dagen(t.name)} type="number" min={0} max={10000} defaultValue={t.min_days ?? 0}
                        className="veld w-28" aria-label={`Dagen in clan voor ${t.name}`} />
                    ) : <span className="text-tekst-3">n.v.t.</span>}
                  </td>
                  <td>
                    <DiscordKiezer id={`rol-${t.name.replace(/\W+/g, "-")}`} naam={ladderVeld.rol(t.name)} soort="rol" waarde={t.discord_role_id}
                      opties={rolOpties} leeg="Geen rol" className="veld w-48 sm:w-56" ariaLabel={`Discord-rol voor ${t.name}`} />
                  </td>
                </tr>
              ))}
            </Tabel>
            <div className="mt-5"><Knop>Ladder opslaan</Knop></div>
          </ActieFormulier>
          <div className="mt-5 border-t border-paneel-rand pt-4">{vernieuwLijsten}</div>
        </Kaart>
      )}

    </>
  );
}

/** Kies in welke Discord-server de bot werkt. Alleen admins kunnen wisselen. */
function ServerKaart({ status, admin }: { status: data.BotStatus | null; admin: boolean }) {
  const servers = status?.servers ?? [];
  const link = uitnodigingsLink(status?.application_id);
  const toevoegen = link && (
    <a href={link} target="_blank" rel="noopener noreferrer" className="text-sm text-goud-licht underline-offset-2 hover:underline">
      Bot aan een andere server toevoegen
    </a>
  );
  return (
    <Kaart titel="Discord-server"
      uitleg="In welke server de bot werkt: daar post hij, en daar komen de kanalen en rollen in de lijsten vandaan. Na een wissel kies je de kanalen opnieuw.">
      {servers.length && admin ? (
        <ActieFormulier actie={slaServerOp} className="flex flex-wrap items-end gap-3">
          <div className="min-w-60 flex-1">
            <label className="label" htmlFor="actieve_server">Server</label>
            <select id="actieve_server" name="actieve_server" defaultValue={status?.guild_id ?? ""} className="veld">
              {!status?.guild_id && <option value="">Kies een server</option>}
              {servers.map((s) => <option key={s.id} value={s.id}>{s.naam}</option>)}
            </select>
          </div>
          <Knop bevestig={{
            vraag: "Bot naar deze server verplaatsen?",
            uitleg: "De bot werkt dan alleen nog in de gekozen server. Controleer daarna onder Kanalen en tijden of elk kanaal goed staat.",
            ja: "Server wisselen",
          }}>Opslaan</Knop>
        </ActieFormulier>
      ) : (
        <p className="text-sm text-tekst-2">
          {status?.guild_naam ? <>De bot werkt in <span className="text-tekst">{status.guild_naam}</span>.</> : "Nog niet bekend in welke server de bot werkt."}
          {servers.length > 0 && !admin && " Alleen een admin kan dit wijzigen."}
        </p>
      )}
      {admin && toevoegen && <div className="mt-4">{toevoegen}</div>}
    </Kaart>
  );
}
