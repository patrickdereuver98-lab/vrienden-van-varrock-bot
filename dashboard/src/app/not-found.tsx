import Link from "next/link";

/** Onbekend adres buiten het beheer. */
export default function NietGevonden() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="breed text-2xl text-tekst">Niet gevonden</h1>
      <p className="text-tekst-2">Deze pagina bestaat niet (meer).</p>
      <Link href="/" className="knop-primair">Naar de startpagina</Link>
    </main>
  );
}
