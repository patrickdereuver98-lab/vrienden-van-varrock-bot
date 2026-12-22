import type { Metadata } from "next";

import { Onderwerpen } from "@/components/Onderwerpen";
import { ActieFormulier } from "@/components/ActieFormulier";
import { DiscordKiezer, type DiscordOptie } from "@/components/DiscordKiezer";
import { Kaart, PaginaKop, Tabel } from "@/components/ui";
import { VernieuwLijsten } from "@/components/VernieuwLijsten";
import { slaLadderOp } from "@/lib/acties";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { INSTELLING_TABS } from "@/lib/domein/instelling-tabs";
import { ladderVeld } from "@/lib/domein/ranks";

export const metadata: Metadata = { title: "Rank-ladder" };

export default async function RankLadderPagina() {
  await vereisBeheerder();
  const [tiers, rollen] = await Promise.all([data.rankTiers(), data.serverRollen()]);
  const rolOpties: DiscordOptie[] = rollen.map((r) => ({ id: r.id, naam: r.naam }));
  return (
    <>
      <PaginaKop titel="Instellingen" />
      <Onderwerpen items={INSTELLING_TABS} actief="ranks" basis="/instellingen">
      <Kaart
        titel="Wie krijgt welke rank?"
        uitleg="De rank in Wise Old Man is leidend; de bot neemt die over. Op diensttijd meldt hij alleen rank-ups voor automatische ranks, nooit voor eind- of speciale ranks. De Discord-rol krijgt een lid bij een automatische rank-up.">
        <ActieFormulier actie={slaLadderOp} balk>
          <Tabel koppen={["Rank", "Soort", "Dagen in clan nodig", "Discord-rol"]}>
            {tiers.map((t) => (
              <tr key={t.name}>
                <td className="font-medium text-tekst">{t.name}</td>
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
        </ActieFormulier>
        <div className="mt-5 border-t border-paneel-rand pt-4"><VernieuwLijsten gevuld={rollen.length > 0} /></div>
      </Kaart>
      </Onderwerpen>
    </>
  );
}
