import { redirect } from "next/navigation";
import { mySites } from "@/lib/sites";

export const dynamic = "force-dynamic";

export default async function Home() {
  const sites = await mySites();
  if (sites.length === 0) redirect("/start");
  const first = sites[0]!;
  // Finish setup first: tag, business read, connections.
  redirect(first.onboarded_at ? `/${first.id}/overview` : `/start/${first.id}/install`);
}
