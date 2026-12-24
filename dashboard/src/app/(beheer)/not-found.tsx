import { SnelLink } from "@/components/SnelLink";
import { PaginaKop } from "@/components/ui";

/** Verwijderd event, bingo of verkeerde link binnen het beheer: het menu blijft staan. */
export default function NietGevonden() {
  return (
    <>
      <PaginaKop titel="Niet gevonden" />
      <div className="mx-auto max-w-lg rounded-2xl bg-paneel p-6 shadow-vlak">
        <p className="text-tekst">Deze pagina bestaat niet (meer).</p>
        <SnelLink href="/" className="knop-primair mt-4">Naar Overzicht</SnelLink>
      </div>
    </>
  );
}
