// Wat vraagt nu aandacht van staff? Puur rekenwerk, zodat het testbaar is en
// Overzicht en Verbindingen dezelfde lijst tonen.

export type Ernst = "fout" | "waarschuwing" | "info";
export type AandachtActie =
  | { soort: "taak"; taak: "wom_sync" | "rankcheck" | "test_bericht"; label: string }
  | { soort: "link"; href: string; label: string };
/** "taak" = werk voor staff (beoordelen, afvinken, uitkeren); "bot" = de bot of een instelling vraagt aandacht. */
export type AandachtGroep = "taak" | "bot";
export type Aandachtspunt = {
  id: string; ernst: Ernst; groep: AandachtGroep; titel: string; uitleg?: string; actie?: AandachtActie;
  /** Wheel of Pets-uitkering: de winnaar kan de prijs ook afstaan. */
  afstaan?: string;
};

export type EventZonderUitslag = { id: string; titel: string; type: string };
export type DropTeBeoordelen = { id: string; titel: string; aantal: number };
export type WielUitkering = { id: string; naam: string; pet: string; prijs: string };

export type AandachtInvoer = {
  botOnline: boolean;
  botOoitGezien: boolean;
  testmodus: boolean;
  testkanaal: boolean; // is er een #test-kanaal ingesteld?
  syncAchter: boolean;
  laatsteSyncMislukt: string | null; // foutmelding van de laatste sync-run, als die mislukte
  rankupsTeLaat: number;
  kanalenZonderId: string[];
  wachtendeAanvragen: number; // alleen voor admins > 0
  eventsZonderUitslag: EventZonderUitslag[]; // events die voorbij zijn maar nog geen uitslag hebben
  womSleutel: boolean | null;
  bingoTeBeoordelen?: number; // screenshots waar de AI over twijfelde
  bingoId?: string | null; // de bingo met die screenshots (als het er één is), voor een directe link
  dropTeBeoordelen?: DropTeBeoordelen[]; // drop-screenshots met 🔎, per event
  rankupsAfvinken?: number; // rank-ups in Discord die nog in-game gegeven moeten worden
  prijzenOpen?: number; // toegekende prijzen die nog niet zijn uitgekeerd
  teKoppelen?: number; // nieuwe leden zonder Discord-koppeling
  teHoog?: number; // leden met een rank waarvoor de dagen niet gehaald zijn
  clanpotTwijfel?: number; // screenshots uit #spaarpot die nog niet geteld zijn
  wielUitkeringen?: WielUitkering[]; // Wheel of Pets-winnaars die hun prijs nog niet hebben
  nietsGepland?: boolean; // er loopt niets en er begint de komende week niets
};

/** "WOM /groups/24359 niet bereikbaar na 4 pogingen" → "Wise Old Man was niet bereikbaar." */
export function leesbareFout(fout: string): string {
  if (/niet bereikbaar/i.test(fout)) return "Wise Old Man was niet bereikbaar. Probeer het straks opnieuw.";
  return fout.replace(/WOM \/[^ ]+ /, "Wise Old Man ");
}

const VOLGORDE: Record<Ernst, number> = { fout: 0, waarschuwing: 1, info: 2 };

export function aandachtspunten(i: AandachtInvoer): Aandachtspunt[] {
  const p: Omit<Aandachtspunt, "groep">[] = [];
  const taken = new Set<string>();
  const taak = (punt: Omit<Aandachtspunt, "groep">) => { taken.add(punt.id); p.push(punt); };
  if (!i.botOnline) {
    p.push({
      id: "bot", ernst: "fout",
      titel: i.botOoitGezien ? "De bot is offline" : "De bot is nog nooit online geweest",
      uitleg: "Zonder bot gebeurt er niets: geen syncs, felicitaties of events. Kijk in Railway of hij draait.",
    });
  }
  if (i.testmodus && !i.testkanaal) {
    p.push({
      id: "testkanaal", ernst: "fout", titel: "Testmodus staat aan, maar er is geen testkanaal",
      uitleg: "In testmodus gaat alles naar #test. Zonder dat kanaal post de bot nergens. "
        + "Stel het in, of typ in Discord /config kanaal.",
      actie: { soort: "link", href: "/instellingen?tab=kanalen", label: "Kanaal instellen" },
    });
  }
  if (i.wachtendeAanvragen > 0) {
    taak({
      id: "aanvragen", ernst: "waarschuwing",
      titel: `${i.wachtendeAanvragen} ${i.wachtendeAanvragen === 1 ? "aanvraag wacht" : "aanvragen wachten"} op goedkeuring`,
      actie: { soort: "link", href: "/gebruikers", label: "Beoordelen" },
    });
  }
  if (i.bingoTeBeoordelen) {
    taak({
      id: "bingo", ernst: "waarschuwing",
      titel: `${i.bingoTeBeoordelen} bingo-screenshot${i.bingoTeBeoordelen === 1 ? " wacht" : "s wachten"} op nakijken`,
      uitleg: "De AI twijfelde; kies het juiste vakje of keur af.",
      actie: { soort: "link", href: i.bingoId ? `/nakijken?van=${i.bingoId}` : "/nakijken", label: "Nakijken" },
    });
  }
  for (const d of i.dropTeBeoordelen ?? []) {
    if (!d.aantal) continue;
    taak({
      id: `drop-${d.id}`, ernst: "waarschuwing",
      titel: `${d.aantal} drop-screenshot${d.aantal === 1 ? " wacht" : "s wachten"} op nakijken`,
      uitleg: `${d.titel}: de bot twijfelde (🔎). Keur goed met de juiste items of keur af.`,
      actie: { soort: "link", href: `/nakijken?van=${d.id}`, label: "Nakijken" },
    });
  }
  if (i.rankupsAfvinken) {
    taak({
      id: "afvinken", ernst: "waarschuwing",
      titel: `${i.rankupsAfvinken} rank-up${i.rankupsAfvinken === 1 ? " wacht" : "s wachten"} op afvinken`,
      uitleg: "Geef de rank in-game en vink hem daarna af.",
      actie: { soort: "link", href: "/rankups", label: "Afvinken" },
    });
  }
  if (i.teKoppelen) {
    taak({
      id: "koppelen", ernst: "info",
      titel: `${i.teKoppelen} ${i.teKoppelen === 1 ? "nieuw lid" : "nieuwe leden"} nog koppelen aan Discord`,
      actie: { soort: "link", href: "/leden?tab=koppelen", label: "Koppelen" },
    });
  }
  if (i.prijzenOpen) {
    taak({
      id: "prijzen", ernst: "info",
      titel: `${i.prijzenOpen} ${i.prijzenOpen === 1 ? "prijs moet" : "prijzen moeten"} nog uitgekeerd worden`,
      actie: { soort: "link", href: "/winnaars?tab=prijzen", label: "Uitkeren" },
    });
  }
  if (i.clanpotTwijfel) {
    taak({
      id: "clanpot", ernst: "info",
      titel: `${i.clanpotTwijfel} ${i.clanpotTwijfel === 1 ? "donatie" : "donaties"} voor de clanpot nakijken`,
      actie: { soort: "link", href: "/events/clanpot", label: "Nakijken" },
    });
  }
  for (const w of i.wielUitkeringen ?? []) {
    taak({
      id: `wiel-${w.id}`, ernst: "info",
      titel: `Uitkering: ${w.naam}, ${w.prijs}`,
      uitleg: `Wheel of Pets-winnaar (${w.pet})`,
      actie: { soort: "link", href: "/events/wiel", label: "Uitkeren" },
      afstaan: w.id,
    });
  }
  if (i.nietsGepland) {
    taak({
      id: "niets-gepland", ernst: "info", titel: "De komende 7 dagen staat er geen event",
      actie: { soort: "link", href: "/events/nieuw", label: "Event plannen" },
    });
  }
  if (i.laatsteSyncMislukt) {
    const limiet = /429|limiet/i.test(i.laatsteSyncMislukt);
    p.push({
      id: "sync-fout", ernst: "waarschuwing",
      titel: limiet ? "Wise Old Man weigert tijdelijk (te veel verzoeken)" : "De laatste WOM-sync is mislukt",
      uitleg: limiet
        ? (i.womSleutel ? "De bot wacht even en probeert het daarna zelf opnieuw."
          : "De bot probeert het zelf opnieuw. Een WOM API-sleutel in Railway voorkomt dit.")
        : leesbareFout(i.laatsteSyncMislukt),
      actie: limiet ? undefined : { soort: "taak", taak: "wom_sync", label: "Opnieuw proberen" },
    });
  } else if (i.syncAchter) {
    p.push({
      id: "sync", ernst: "waarschuwing", titel: "De WOM-sync loopt achter op schema",
      actie: { soort: "taak", taak: "wom_sync", label: "Nu syncen" },
    });
  }
  if (i.rankupsTeLaat > 0) {
    const wie = `${i.rankupsTeLaat} ${i.rankupsTeLaat === 1 ? "lid heeft" : "leden hebben"} genoeg dagen voor een hogere rank`;
    // In testmodus verandert een rank-check niets; een knop die de taak nooit afrondt hoort niet bij "te doen".
    if (i.testmodus) {
      p.push({
        id: "rankups", ernst: "info", titel: wie,
        uitleg: "Testmodus staat aan: de bot meldt ze alleen en de ranks blijven staan.",
        actie: { soort: "link", href: "/rankups?weergave=komend", label: "Bekijken" },
      });
    } else {
      taak({
        id: "rankups", ernst: "waarschuwing", titel: wie,
        uitleg: "De bot doet dit vanzelf om de paar uur. Met een rank-check gebeurt het nu.",
        actie: { soort: "taak", taak: "rankcheck", label: "Rank-check starten" },
      });
    }
  }
  if (i.teHoog) {
    taak({
      id: "tehoog", ernst: "info", titel: `${i.teHoog} ${i.teHoog === 1 ? "nieuwe rank is" : "nieuwe ranks zijn"} te hoog`,
      uitleg: "Te weinig dagen voor de rank. Verlaag in-game of zet de rank vast.",
      actie: { soort: "link", href: "/rankups?weergave=te-hoog", label: "Bekijken" },
    });
  }
  for (const e of i.eventsZonderUitslag) {
    const drop = e.type === "DROP";
    p.push({
      id: `uitslag-${e.id}`, ernst: "info", titel: `“${e.titel}” is voorbij, de uitslag volgt nog`,
      uitleg: drop
        ? "De bot post de uitslag zodra alle screenshots zijn nagekeken."
        : "De bot post de uitslag zodra Wise Old Man de stand geeft.",
      actie: { soort: "link", href: `/events/${e.id}`, label: "Bekijken" },
    });
  }
  if (i.kanalenZonderId.length) {
    p.push({
      id: "kanalen", ernst: "info",
      titel: `Nog geen kanaal voor ${i.kanalenZonderId.map((k) => `#${k}`).join(", ")}`,
      uitleg: "Zonder kanaal kan de bot die meldingen niet plaatsen.",
      // Alleen #events of #bingo nog leeg: die kies je bij Events.
      actie: { soort: "link", label: "Instellen",
        href: i.kanalenZonderId.every((k) => k === "events" || k === "bingo") ? "/instellingen?tab=kanalen" : "/instellingen?tab=kanalen" },
    });
  }
  if (i.testmodus) {
    p.push({
      id: "test", ernst: "info", titel: "Testmodus staat aan",
      uitleg: "Meldingen gaan naar het testkanaal, nieuwe leden krijgen geen DM en rollen blijven ongewijzigd.",
      actie: { soort: "link", href: "/instellingen", label: "Instellingen" },
    });
  }
  return p
    .map((punt) => ({ ...punt, groep: (taken.has(punt.id) ? "taak" : "bot") as AandachtGroep }))
    .sort((a, b) => VOLGORDE[a.ernst] - VOLGORDE[b.ernst]);
}
