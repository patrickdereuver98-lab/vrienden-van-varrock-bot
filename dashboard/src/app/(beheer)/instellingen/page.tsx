import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DiscordKiezer, type DiscordOptie } from "@/components/DiscordKiezer";
import { Keuzelijst } from "@/components/Keuzelijst";
import { VernieuwLijsten } from "@/components/VernieuwLijsten";
import { GetalRij, Groep, Onderwerpen, Rij } from "@/components/Onderwerpen";
import { Kaart, kiesTab, PaginaKop, Schakelaar } from "@/components/ui";
import { slaInstellingenOp, slaServerOp } from "@/lib/acties";
import { slaStoringDmOp } from "@/lib/acties-leden";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import { INSTELLING_TABS } from "@/lib/domein/instelling-tabs";
import * as data from "@/lib/data";
import { BOT, EVENT_GETALLEN, FEATURES, FEATURES_EVENTS, FEATURES_LEDEN, KANALEN, LANDING, TIJDEN } from "@/lib/domein/instellingen";
import { uitnodigingsLink } from "@/lib/domein/uitnodiging";

export const metadata: Metadata = { title: "Instellingen" };

/** Oude links naar tabbladen die verhuisd zijn. */
const VERHUISD: Record<string, string> = { ai: "/ai", ranks: "/rank-ladder", teksten: "/teksten" };

export default async function InstellingenPagina({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await vereisBeheerder();
  const gevraagd = (await searchParams).tab;
  if (gevraagd && VERHUISD[gevraagd]) redirect(VERHUISD[gevraagd]);
  const tab = kiesTab(INSTELLING_TABS, gevraagd);
  const [inst, rollen, kanalen, status, toegang] = await Promise.all([
    data.instellingen(), data.serverRollen(), data.serverKanalen(), data.botStatus(), huidigeToegang(),
  ]);
  const admin = toegang.soort === "toegang" && toegang.rol === "admin";
  const eigenaar = toegang.soort === "toegang" && toegang.eigenaar;
  const s = (k: string) => (inst[k] == null ? "" : String(inst[k]));
  const verborgen = typeof inst.server_kanalen_verborgen === "number" ? inst.server_kanalen_verborgen : 0;
  const rolOpties: DiscordOptie[] = rollen.map((r) => ({ id: r.id, naam: r.naam }));
  const kanaalOpties: DiscordOptie[] = kanalen.map((k) => ({ id: k.id, naam: k.naam, groep: k.categorie || undefined }));
  const vernieuwLijsten = <VernieuwLijsten gevuld={!!(kanalen.length || rollen.length)} />;

  return (
    <>
      <PaginaKop titel="Instellingen" uitleg="Hoe de bot werkt in de server." />
      <Onderwerpen items={INSTELLING_TABS} actief={tab} basis="/instellingen">
        {tab === "algemeen" && (
          <ActieFormulier key={tab} actie={slaInstellingenOp} balk>
            <input type="hidden" name="onderdeel" value="algemeen" />
            <Groep titel="Testen">
              <div className="py-1">
                <Schakelaar naam="test_mode" label="Testmodus" aan={inst.test_mode !== false}
                  uitleg="Alles naar het testkanaal, geen DM's aan leden, geen rolwijzigingen." />
              </div>
            </Groep>
            <Groep titel="Naam en commando's">
              <Rij label="Bijnaam in de server" voor="bot_bijnaam" uitleg="Leeg = de gewone botnaam">
                <input id="bot_bijnaam" name="bot_bijnaam" maxLength={BOT.bijnaam_max} defaultValue={s("bot_bijnaam")}
                  aria-describedby="bot_bijnaam-uitleg" className="veld" />
              </Rij>
              <Rij label="Prefix voor commando's" voor="bot_prefix"
                uitleg={<>Bijvoorbeeld <code>{s("bot_prefix") || BOT.prefix_standaard}status</code>. Slash-commando&apos;s blijven werken.</>}>
                <input id="bot_prefix" name="bot_prefix" required maxLength={BOT.prefix_max} aria-describedby="bot_prefix-uitleg"
                  defaultValue={s("bot_prefix") || BOT.prefix_standaard} className="veld font-mono" />
              </Rij>
            </Groep>
            <Groep titel="Hoe vaak?">
              {TIJDEN.map((g) => <GetalRij key={g.sleutel} instelling={g} waarde={inst[g.sleutel]} />)}
            </Groep>
          </ActieFormulier>
        )}

        {tab === "kanalen" && (
          <>
            <div>
              {vernieuwLijsten}
              {!kanalen.length && (
                <p className="mt-2 text-hulp text-tekst-3">
                  Kanaal-ID kopiëren: zet in Discord de ontwikkelaarsmodus aan, klik met rechts op het kanaal en kies ‘ID kopiëren’.
                </p>
              )}
              {verborgen > 0 && (
                <p className="mt-2 text-sm text-let-op">
                  {verborgen} kanalen kan de bot niet zien, dus die staan niet in de lijst en daar kan hij ook niet posten.
                  Geef de rol van de bot in Discord het recht Kanalen bekijken op die kanalen en klik op Lijst vernieuwen.
                </p>
              )}
            </div>
            <ActieFormulier key={tab} actie={slaInstellingenOp} balk>
              <input type="hidden" name="onderdeel" value="kanalen" />
              <Groep titel="Waar plaatst de bot wat?">
                {Object.keys(KANALEN).map((k) => (
                  <Rij key={k} label={KANALEN[k]} voor={`channel_${k}`}>
                    <DiscordKiezer id={`channel_${k}`} naam={`channel_${k}`} soort="kanaal" waarde={s(`channel_${k}`)} opties={kanaalOpties} />
                  </Rij>
                ))}
              </Groep>
            </ActieFormulier>
          </>
        )}

        {tab === "events" && (
          <ActieFormulier key={tab} actie={slaInstellingenOp} balk>
            <input type="hidden" name="onderdeel" value="events" />
            <Groep titel="Aan of uit">
              {FEATURES_EVENTS.map((k) => (
                <div key={k} className="py-1"><Schakelaar naam={`feature_${k}`} label={FEATURES[k]} aan={inst[`feature_${k}`] !== false} /></div>
              ))}
            </Groep>
            <Groep titel="Bij elk event">
              {EVENT_GETALLEN.map((g) => <GetalRij key={g.sleutel} instelling={g} waarde={inst[g.sleutel]} />)}
            </Groep>
          </ActieFormulier>
        )}

        {tab === "leden" && (
          <ActieFormulier key={tab} actie={slaInstellingenOp} balk>
            <input type="hidden" name="onderdeel" value="leden" />
            <Groep titel="Wat krijgen leden vanzelf?" uitleg="De teksten zelf pas je aan bij Vaste teksten.">
              {FEATURES_LEDEN.map((k) => (
                <div key={k} className="py-1"><Schakelaar naam={`feature_${k}`} label={FEATURES[k]} aan={inst[`feature_${k}`] !== false} /></div>
              ))}
            </Groep>
            <Groep titel="Landingsbericht"
              uitleg="Regels accepteren, RSN invullen en een ticket aanmaken. Kies de rollen, bewaar, en typ daarna /landing in het kanaal waar het bericht moet komen.">
              {LANDING.map((l) => (
                <Rij key={l.sleutel} label={l.label} voor={l.sleutel} uitleg={l.uitleg}>
                  <DiscordKiezer id={l.sleutel} naam={l.sleutel} soort={l.soort} waarde={s(l.sleutel)}
                    opties={l.soort === "rol" ? rolOpties : kanaalOpties} />
                </Rij>
              ))}
            </Groep>
          </ActieFormulier>
        )}

        {tab === "server" && (
          <>
            <div>
              <div className="mb-3">{vernieuwLijsten}</div>
              <ActieFormulier key={tab} actie={slaInstellingenOp} balk>
                <input type="hidden" name="onderdeel" value="server" />
                <Groep titel="Staff">
                  <Rij label="Staff vanaf rol" voor="rol"
                    uitleg="Deze rol en hoger mag staff-commando's gebruiken en met ✅ of ❌ beslissen over een drop-screenshot. Wie de server of berichten mag beheren, telt altijd mee.">
                    <DiscordKiezer id="rol" naam="rol" soort="rol" opties={rolOpties}
                      waarde={typeof inst.event_staff_vanaf_rol === "string" ? inst.event_staff_vanaf_rol : ""}
                      leeg="Standaard: Captain en hoger" />
                  </Rij>
                </Groep>
              </ActieFormulier>
            </div>
            <ServerKaart status={status} admin={admin} />
            {eigenaar && <StoringDm leden={await data.leden()} gekozen={String(inst.storing_dm_discord_id ?? "")} />}
          </>
        )}
      </Onderwerpen>
    </>
  );
}

/** Storingen ook als DM; alleen de eigenaar stelt dit in. */
function StoringDm({ leden, gekozen }: { leden: Awaited<ReturnType<typeof data.leden>>; gekozen: string }) {
  const opties = leden.filter((l) => l.discord_id && l.status !== "verlaten")
    .sort((a, b) => (a.rsn ?? "").localeCompare(b.rsn ?? ""));
  return (
    <Kaart titel="Storingen als DM" uitleg="Een storingsmelding gaat naar #bot-logs. Kies je hier iemand, dan krijgt die ook een DM van de bot.">
      <ActieFormulier actie={slaStoringDmOp} className="flex flex-wrap items-end gap-3">
        <div className="min-w-60 flex-1">
          <label className="label" htmlFor="storing_dm">DM naar</label>
          <Keuzelijst id="storing_dm" name="storing_dm" defaultValue={gekozen} className="veld">
            <option value="">Niemand</option>
            {gekozen && !opties.some((l) => l.discord_id === gekozen) && <option value={gekozen}>Huidige keuze ({gekozen})</option>}
            {opties.map((l) => <option key={l.id} value={l.discord_id!}>{l.rsn}{l.discord_name ? ` (${l.discord_name})` : ""}</option>)}
          </Keuzelijst>
        </div>
        <Knop variant="secundair">Opslaan</Knop>
      </ActieFormulier>
    </Kaart>
  );
}

/** Kies in welke Discord-server de bot werkt. Alleen admins kunnen wisselen. */
function ServerKaart({ status, admin }: { status: data.BotStatus | null; admin: boolean }) {
  const servers = status?.servers ?? [];
  const link = uitnodigingsLink(status?.application_id);
  const toevoegen = link && (
    <a href={link} target="_blank" rel="noopener noreferrer" className="text-sm text-merk underline-offset-2 hover:underline">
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
            <Keuzelijst id="actieve_server" name="actieve_server" defaultValue={status?.guild_id ?? ""} className="veld">
              {!status?.guild_id && <option value="">Kies een server</option>}
              {servers.map((s) => <option key={s.id} value={s.id}>{s.naam}</option>)}
            </Keuzelijst>
          </div>
          <Knop bevestig={{
            vraag: "Bot naar deze server verplaatsen?",
            uitleg: "De bot werkt dan alleen nog in de gekozen server. Controleer daarna onder Kanalen of elk kanaal goed staat.",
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
