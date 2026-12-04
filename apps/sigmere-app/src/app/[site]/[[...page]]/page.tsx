import { notFound, redirect } from "next/navigation";
import { Card } from "@hntn/sigmere-ui";
import { PLACEHOLDERS } from "@/lib/nav";

/** Pages that aren't built yet (Ask, Reports): honest about what's coming, no sample numbers. */
export default async function SitePage({ params }: { params: Promise<{ site: string; page?: string[] }> }) {
  const { site, page } = await params;
  if (!page || page.length === 0) redirect(`/${site}/overview`);
  const item = PLACEHOLDERS[page[0] ?? ""];
  if (!item || page.length > 1) notFound();
  return (
    <>
      <h1 className="font-display text-[40px] font-semibold leading-tight">{item.label}</h1>
      <Card className="mt-6 max-w-xl">
        <p className="font-medium">Not built yet</p>
        <p className="mt-1 text-sg-ink-2">This page arrives {item.when}. Until then it shows nothing rather than made-up numbers.</p>
      </Card>
    </>
  );
}
