// Alle soorten events als één lijst: voor de Events-pagina en de agenda. Alleen op de server.

import * as data from "@/lib/data";
import { winnaarTekst } from "@/lib/domein/bingo";
import { doelVan, eenheid, liveStandUit, staffKiestWinnaar, statusNu } from "@/lib/domein/events";
import { uitslag } from "@/lib/domein/templates";
import { plusDagen, toonTijd, vandaagLokaal } from "@/lib/domein/tijd";

export type Regel = {
  sleutel: string; soort: string; titel: string; href: string; wanneer: string; stand?: string; zoek: string;
  groep: "wacht" | "loopt" | "klaar"; knop: string; primair?: boolean; van: string; tot: string; inAgenda: boolean;
  volgorde: number;
  /** Link die het nieuwe-eventformulier vult met dit event. */
  opnieuw?: string;
  /** Wat je vanuit de lijst met een lopend of gepland event kunt doen (zie RegelActie). */
  weg?: "annuleer" | "bingo-stop" | "bingo-verwijder" | "stem-verwijder";
};

export async function eventRegels() {
  const [events, inst, bingos, lopend, dropTwijfel, bingoTwijfel, winnaars, berichten, ingepland] = await Promise.all([
    data.events(100), data.instellingen(), data.bingos().catch(() => []), data.lopendeBingo().catch(() => null),
    data.dropTwijfelPerEvent(), data.bingoTwijfelPerBingo(),
    data.winnaars().catch(() => []), data.verzondenBerichten(100).catch(() => []),
    data.ingeplandeBerichten().catch(() => []),
  ]);
  const later = new Map(ingepland.map((i) => [i.bericht.id, i.vanaf]));
  const vandaag = vandaagLokaal();
  const dag = (iso: string) => vandaagLokaal(new Date(iso));
  const dropOpen = new Map(dropTwijfel.map((d) => [d.id, d.aantal]));
  const nakijkTekst = (n: number) => `${n} screenshot${n === 1 ? "" : "s"} na te kijken`;

  const regels: Regel[] = [];
  for (const e of events) {
    const status = statusNu(e);
    const weg = status === "geannuleerd";
    const open = dropOpen.get(e.id) ?? 0;
    const eerste = liveStandUit(e.live_stand)?.regels[0];
    const winnaar = winnaars.find((w) => w.event_id === e.id && w.positie === 1);
    const prijzenOpen = winnaars.filter((w) => w.event_id === e.id && w.prijs && !w.prijs_uitgekeerd).length;
    const klaar = status === "afgelopen" || weg;
    const winnaarNodig = klaar && !weg && staffKiestWinnaar(e) && !winnaars.some((w) => w.event_id === e.id);
    regels.push({
      sleutel: e.id, soort: e.type, titel: e.title, href: `/events/${e.id}`, zoek: `${e.title} ${e.metric} ${doelVan(e)}`,
      groep: open || winnaarNodig || (klaar && prijzenOpen) ? "wacht" : klaar ? "klaar" : "loopt",
      wanneer: status === "gepland" ? `start ${toonTijd(e.starts_at, "kort")}${e.herhaal ? ", elke week" : ""}`
        : klaar ? `${toonTijd(e.starts_at, "datum")} t/m ${toonTijd(e.ends_at, "datum")}` : `tot ${toonTijd(e.ends_at, "kort")}`,
      stand: open ? nakijkTekst(open)
        : weg ? "geannuleerd"
          : status === "annuleren" ? "wordt geannuleerd"
        : winnaarNodig ? "wie heeft er gewonnen?"
        : klaar ? prijzenOpen ? `${prijzenOpen} ${prijzenOpen === 1 ? "prijs" : "prijzen"} nog uitkeren`
          : winnaar ? `${winnaar.rsn} won` : undefined
          : status === "uitslag" ? "wacht op de uitslag"
            : status === "gepland" ? (e.announce_message_id ? "aangekondigd" : "nog niet aangekondigd")
              : eerste && e.type !== "DROP" ? `${eerste.rsn} eerste met ${eerste.gained.toLocaleString("nl-NL")} ${eenheid(e.type, e.metric)}` : "loopt",
      weg: status === "gepland" || status === "actief" ? "annuleer" : undefined,
      opnieuw: klaar && ["LOS", "BOTW", "SOTW"].includes(e.type) ? `/events/nieuw?van=${e.id}` : undefined,
      knop: open ? "Nakijken" : winnaarNodig ? "Winnaar invullen" : klaar && prijzenOpen ? "Uitkeren" : "Openen", van: dag(e.starts_at), tot: dag(e.ends_at), inAgenda: !weg && status !== "annuleren",
      volgorde: Date.parse(klaar ? e.ends_at : status === "gepland" ? e.starts_at : e.ends_at),
    });
  }
  for (const b of bingos) {
    const open = bingoTwijfel.get(b.id) ?? 0;
    const klaar = b.status === "afgelopen";
    const begin = b.gestart_op ?? b.start_op ?? b.created_at;
    const prijzenOpen = winnaars.filter((w) => w.event_id === `bingo:${b.id}` && w.prijs && !w.prijs_uitgekeerd).length;
    regels.push({
      sleutel: b.id, soort: "BINGO", titel: b.titel, href: `/bingo/${b.id}`, zoek: b.titel,
      groep: open || (klaar && prijzenOpen) ? "wacht" : klaar ? "klaar" : "loopt",
      wanneer: b.status === "concept" ? (b.start_op ? `start gepland ${toonTijd(b.start_op, "kort")}` : "nog niet gestart")
        : klaar ? `${toonTijd(begin, "datum")} t/m ${toonTijd(b.geeindigd_op ?? b.created_at, "datum")}`
          : b.eind_op ? `tot ${toonTijd(b.eind_op, "kort")}` : `sinds ${toonTijd(begin, "kort")}`,
      stand: open ? nakijkTekst(open)
        : klaar ? prijzenOpen ? `${prijzenOpen} ${prijzenOpen === 1 ? "prijs" : "prijzen"} nog uitkeren` : winnaarTekst(b.uitslag)
          : b.status === "concept" ? "in de opzet"
            : lopend?.id === b.id && lopend.koploper ? `${lopend.koploper} staat voor, ${lopend.vakjes} van ${lopend.totaal} vakjes` : "loopt",
      weg: b.status === "concept" ? "bingo-verwijder" : b.status === "actief" ? "bingo-stop" : undefined,
      knop: open ? "Nakijken" : klaar && prijzenOpen ? "Uitkeren" : b.status === "concept" ? "Verder opzetten" : "Openen",
      // Zonder einddatum loopt een bingo door tot iemand hem stopt.
      van: dag(begin), tot: klaar ? dag(b.geeindigd_op ?? b.created_at) : b.eind_op ? dag(b.eind_op) : b.status === "concept" ? dag(begin) : vandaag,
      inAgenda: b.status !== "concept" || !!b.start_op,
      volgorde: Date.parse(klaar ? b.geeindigd_op ?? b.created_at : begin),
    });
  }
  const stemGrens = plusDagen(vandaag, -14);
  for (const b of berichten) {
    if (!b.opties?.length) continue;
    const vanaf = later.get(b.id);
    const klaar = !vanaf && (!!b.uitslag_op || !!b.afgesloten_op || dag(b.created_at) < stemGrens);
    const u = uitslag(b);
    regels.push({
      sleutel: b.id, soort: "STEM", titel: b.titel, href: "/events/stemmen", zoek: b.titel,
      groep: klaar ? "klaar" : "loopt", wanneer: vanaf ? `gaat op ${toonTijd(vanaf, "kort")}` : `geplaatst ${toonTijd(b.created_at, "kort")}`,
      stand: vanaf ? "ingepland" : b.afgesloten_op && !b.uitslag_op ? "afgesloten" : !b.message_id ? "wacht op de bot" : u ? `${u.totaal} ${u.totaal === 1 ? "stem" : "stemmen"} geteld` : "nog niet geteld",
      weg: klaar ? undefined : "stem-verwijder",
      knop: "Openen", van: dag(b.created_at), tot: vanaf ? dag(vanaf) : klaar ? dag(b.uitslag_op ?? b.afgesloten_op ?? b.created_at) : vandaag, inAgenda: !klaar,
      volgorde: Date.parse(b.created_at),
    });
  }

  return { regels, inst, vandaag };
}
