/** Gouden bolletje met het aantal open dingen; niets bij nul. */
export function Teller({ aantal, klein = false }: { aantal: number; klein?: boolean }) {
  if (!aantal) return null;
  return (
    <span className={`rounded-full bg-goud text-center font-bold text-tekst ${klein ? "min-w-4 px-1 text-[0.6875rem] leading-4" : "min-w-[1.125rem] px-1.5 text-xs leading-[1.125rem]"}`}>
      {aantal > 99 ? "99+" : aantal}<span className="sr-only"> open</span>
    </span>
  );
}
