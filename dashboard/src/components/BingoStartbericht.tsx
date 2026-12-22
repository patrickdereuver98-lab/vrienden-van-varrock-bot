"use client";

import { Schrijfveld } from "@/components/Schrijfveld";

export function BingoStartbericht({ titel, begin, einde, prijzen, serverEmojis }: {
  titel: string; begin: string; einde: string; prijzen: string; serverEmojis: string[];
}) {
  return (
    <Schrijfveld id="aankondiging" name="aankondiging" label="Jouw tekst" required rows={7} begin={begin} serverEmojis={serverEmojis}
      placeholder="Typ hier het startbericht, of laat Gemini een voorstel doen."
      vraag={() => ({
        soort_event: "Bingo", titel, einde, prijzen,
        feiten: ["De bingo begint nu. Spelers plaatsen een screenshot van hun drop in het inleverkanaal van hun team, of in #bingo."],
      })} />
  );
}
