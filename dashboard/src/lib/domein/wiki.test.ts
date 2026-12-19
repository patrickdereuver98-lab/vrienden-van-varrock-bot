import { describe, expect, it } from "vitest";

import { parseVakjes } from "./bingo";
import {
  bestandVoor, icoonUrl, isUniek, kans, leesDrops, leesMapping, rangschik, tegelRegels, voegTegelsToe, wikiPagina,
  zoekPatroon,
} from "./wiki";

describe("iconen en pagina's", () => {
  it("volgt de wiki-conventie voor bestandsnamen en links", () => {
    expect(bestandVoor("  twisted   bow ")).toBe("Twisted bow.png");
    expect(icoonUrl("Ahrim's hood.png")).toBe("https://oldschool.runescape.wiki/images/Ahrim's_hood.png");
    expect(icoonUrl(null)).toBeNull();
  });
  it("zet WOM-bosses en weergavenamen om naar de wikipagina", () => {
    expect(wikiPagina("kreearra")).toBe("Kree'arra");
    expect(wikiPagina("zulrah")).toBe("Zulrah");
    expect(wikiPagina("tombs_of_amascut_expert")).toBe("Tombs of Amascut");
    expect(wikiPagina("Chambers of Xeric (CM)")).toBe("Chambers of Xeric/Challenge Mode");
    expect(wikiPagina("Vorkath")).toBe("Vorkath");
  });
});

describe("leesMapping", () => {
  it("houdt bruikbare items over, zonder dubbele en zonder tegeltekens", () => {
    const items = leesMapping([
      { id: 4151, name: "Abyssal whip", icon: "Abyssal whip.png", members: true },
      { id: 1, name: "Abyssal whip", icon: "x.png" },
      { id: 5698, name: "Dragon dagger(p++)", icon: "Dragon dagger(p++).png" },
      { id: 2, name: "Zenyte shard" },
      { name: 3 },
    ]);
    expect(items.map((i) => i.naam)).toEqual(["Abyssal whip", "Zenyte shard"]);
    expect(items[0]).toMatchObject({ item_id: 4151, icoon: "Abyssal whip.png", members: true, bron: "ge" });
    expect(items[1].icoon).toBe("Zenyte shard.png");
    expect(leesMapping({ fout: true })).toEqual([]);
  });
});

describe("kans en uniques", () => {
  it("leest breuken, komma's en woorden", () => {
    expect(kans("1/1,024")).toBeCloseTo(1 / 1024);
    expect(kans("2/128")).toBeCloseTo(1 / 64);
    expect(kans("~1/5,000")).toBeCloseTo(1 / 5000);
    expect(kans("Always")).toBe(1);
    expect(kans("Very rare")).toBeCloseTo(1 / 512);
    expect(kans("Varies")).toBeNull();
  });
  it("noemt zeldzame drops en pets unique", () => {
    expect(isUniek("Tanzanite fang", 1 / 1024)).toBe(true);
    expect(isUniek("Zul-andra teleport", 1 / 16)).toBe(false);
    expect(isUniek("Pet snakeling", 1 / 4000)).toBe(true);
    expect(isUniek("Mysterie", null, "Very rare")).toBe(true);
  });
});

describe("leesDrops", () => {
  const wikitext = `
==Drops==
{{DropsTableHead}}
{{DropsLine|name=Tanzanite fang|quantity=1|rarity=1/1,024|raritynotes=<ref>{{Citation|x=1}}</ref>}}
{{DropsLine|name=Magic fang|quantity=1|rarity=1/1,024}}
{{DropsLine|name=Zulrah's scales|quantity=100–299|rarity=1/8}}
{{DropsLine|name=Zulrah's scales|quantity=500|rarity=1/128}}
{{DropsLine | name = Pet snakeling | quantity = 1 | rarity = 1/4,000 }}
{{DropsLine|name=Nothing|rarity=1/2}}
{{DropsLine|name=Dragon dagger(p++)|rarity=1/1,000}}
{{DropsTableBottom}}`;
  it("haalt de drops op, uniques eerst en zonder dubbele", () => {
    const drops = leesDrops(wikitext);
    expect(drops.map((d) => d.naam)).toEqual(["Pet snakeling", "Magic fang", "Tanzanite fang", "Zulrah's scales"]);
    expect(drops.find((d) => d.naam === "Zulrah's scales")).toMatchObject({ zeldzaamheid: "1/8", uniek: false });
    expect(drops[2].zeldzaamheid).toBe("1/1,024");
  });
  it("geeft niets bij een pagina zonder droptabel", () => {
    expect(leesDrops("Geen drops hier {{Infobox Monster|name=Iets}}")).toEqual([]);
  });
});

describe("zoeken", () => {
  it("rangschikt exact en begint-met eerst", () => {
    const items = ["Dragon bones", "Superior dragon bones", "Bones", "Big bones"].map((naam) => ({ naam }));
    expect(rangschik(items, "bones").map((i) => i.naam)).toEqual(["Bones", "Big bones", "Dragon bones", "Superior dragon bones"]);
    expect(rangschik(items, "drag").map((i) => i.naam)[0]).toBe("Dragon bones");
  });
  it("maakt een veilig zoekpatroon", () => {
    expect(zoekPatroon("a")).toBeNull();
    expect(zoekPatroon(" tanz fang ")).toBe("%tanz%fang%");
    expect(zoekPatroon("100%_(x)")).toBe("%100%x%");
  });
});

describe("tegels toevoegen", () => {
  it("maakt losse tegels, een-van en allemaal", () => {
    expect(tegelRegels(["Tanzanite fang", "Magic fang"], "los")).toEqual(["Tanzanite fang", "Magic fang"]);
    expect(tegelRegels(["Tanzanite fang", "Magic fang"], "een", 1, "Zulrah: unique")).toEqual(["Zulrah unique: Tanzanite fang / Magic fang"]);
    expect(tegelRegels(["Bandos chestplate", "Bandos tassets"], "alle", 2)).toEqual(["2x Bandos chestplate + Bandos tassets"]);
    expect(tegelRegels(["Dragon dagger(p++)"], "los")).toEqual([]);
  });
  it("zet tegels op de eerste vrije nummers en de uitkomst blijft leesbaar", () => {
    const uit = voegTegelsToe("# kaart\n1. Twisted bow\n3. Elder maul", ["Tanzanite fang / Magic fang", "3x Black mask"], 2);
    expect(uit.plekken).toEqual([2, 4]);
    expect(uit.over).toEqual([]);
    expect(uit.tekst).toBe("# kaart\n1. Twisted bow\n2. Tanzanite fang / Magic fang\n3. Elder maul\n4. 3x Black mask");
    expect(parseVakjes(uit.tekst, 2).fout).toBeUndefined();
  });
  it("vult een lege kaart en meldt wat niet past", () => {
    const uit = voegTegelsToe("", ["a", "b", "c", "d", "e"], 2);
    expect(uit.plekken).toEqual([1, 2, 3, 4]);
    expect(uit.over).toEqual(["e"]);
  });
  it("laat tekst zonder nummers zonder nummers", () => {
    const uit = voegTegelsToe("Twisted bow\nElder maul", ["Zenyte shard"], 2);
    expect(uit.tekst).toBe("Twisted bow\nElder maul\nZenyte shard");
    expect(uit.plekken).toEqual([3]);
  });
});
