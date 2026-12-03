import { redirect } from "next/navigation";

export default async function StartSite({ params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  redirect(`/start/${site}/install`);
}
