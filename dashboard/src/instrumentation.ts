import type { Instrumentation } from "next";

// Serverfouten bij het laden van pagina's en in server actions komen in het logboek
// (niveau "fout", bron "dashboard"). Bij herhaling meldt de bot een storing in Discord.
export const onRequestError: Instrumentation.onRequestError = async (err, request) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { meldServerFout } = await import("@/lib/fout-melden");
  await meldServerFout(err, request.path);
};
