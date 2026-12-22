import { redirect } from "next/navigation";

/** Verhuisd naar Bot > Instellingen; oude links blijven werken. */
export default async function EventInstellingen({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  redirect(`/instellingen?tab=${(await searchParams).tab === "kanalen" ? "kanalen" : "events"}`);
}
