import { redirect } from "next/navigation";
import { mySites } from "@/lib/sites";

export const dynamic = "force-dynamic";

export default async function Home() {
  const sites = await mySites();
  if (sites.length === 0) redirect("/start");
  redirect(`/${sites[0]!.id}/overview`);
}
