import { MenuProvider } from "@/components/MenuContext";
import { Navigatie, UitlogKnop } from "@/components/Navigatie";
import { uitloggen } from "@/lib/acties-accounts";
import { huidigeToegang, vereisBeheerder } from "@/lib/auth";
import { menuTellers } from "@/lib/data";

export default async function BeheerLayout({ children }: { children: React.ReactNode }) {
  const naam = await vereisBeheerder();
  const toegang = await huidigeToegang();
  const admin = toegang.soort === "toegang" && toegang.rol === "admin";
  const eigenaar = toegang.soort === "toegang" && toegang.eigenaar;
  // Tellers in het menu: hetzelfde werk dat ook onder "Te doen" op het Overzicht staat.
  // Niet op wachten: de pagina staat er al, de bolletjes schuiven er zo in.
  const tellers = menuTellers(admin).catch(() => ({}));

  return (
    <MenuProvider admin={admin} eigenaar={eigenaar} tellers={tellers}>
    <div className="kader min-h-screen">
      <a href="#inhoud" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-goud focus:px-3 focus:py-2 focus:text-tekst">
        Naar de inhoud
      </a>
      <Navigatie eigenaar={eigenaar} naam={naam}
        rol={eigenaar ? "Eigenaar" : admin ? "Admin" : "Beheerder"}
        uitloggen={<form action={uitloggen}><UitlogKnop /></form>} />
      <main id="inhoud" className="pagina w-full pb-16">{children}</main>
    </div>
    </MenuProvider>
  );
}
