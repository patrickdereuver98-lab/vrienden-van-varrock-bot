import { redirect } from "next/navigation";

/** Bingo is een eventsoort: de lijst staat bij Events, aanmaken bij Nieuw event. */
export default function BingoPagina() {
  redirect("/events?soort=BINGO&alles=1");
}
