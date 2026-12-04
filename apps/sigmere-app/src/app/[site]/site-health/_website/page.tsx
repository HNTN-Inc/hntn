import { notFound } from "next/navigation";
import { Card } from "@hntn/sigmere-ui";
import { rangeLabel } from "@hntn/sigmere";
import { pageFilters } from "@/lib/filters";
import { siteDetail } from "@/lib/site-detail";
import { websiteReport } from "@/lib/report";
import { Empty, Locked, Table, Td } from "@/components/report";
import { PageTypes } from "./page-types";

export const dynamic = "force-dynamic";

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
const DEVICE: Record<string, string> = { phone: "Phones", tablet: "Tablets", desktop: "Computers", unknown: "Unknown" };

function Vital({ label, value, goal, fmt, note }: { label: string; value: number | null; goal: number; fmt: (v: number) => string; note: string }) {
  const bad = value != null && value > goal;
  return (
    <div className={`rounded-control p-3 ${bad ? "bg-sg-leak-tint" : ""}`}>
      <div className="text-sm text-sg-muted">{label}</div>
      <div className="font-display text-2xl font-semibold">{value == null ? "—" : fmt(value)}</div>
      <div className={`text-xs ${bad ? "text-sg-leak-text" : "text-sg-muted"}`}>{value == null ? note : `${bad ? "Slower than" : "Within"} the goal of ${fmt(goal)}`}</div>
    </div>
  );
}

export default async function WebsitePage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const { f, range, pf } = pageFilters(await searchParams);
  const w = await websiteReport(siteId, range, pf);
  const enough = w.speed.n >= 20;

  return (
    <>
      <p className="mb-4 text-sm text-sg-ink-2">{rangeLabel(f)} · what real visitors did on your site</p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Which pages turn visits into leads" source="Sigmere tag · by landing page">
          {w.pages.length ? (
            <Table head={["Landing page", "Visits", "Leads", "Rate"]} caption="Conversion by landing page">
              {w.pages.map((p) => (
                <tr key={p.path}><Td first className="max-w-[14rem] truncate">{p.path}</Td><Td>{p.visits}</Td><Td>{p.leads}</Td><Td>{pct(p.leads, p.visits)}</Td></tr>
              ))}
            </Table>
          ) : <Empty title="No visits in this period yet" />}
        </Card>
        <Card title="Phones vs computers" source="Sigmere tag">
          {w.devices.length ? (
            <Table head={["Device", "Visits", "Leads", "Rate"]} caption="Conversion by device">
              {w.devices.map((d) => (
                <tr key={d.device}><Td first>{DEVICE[d.device] ?? d.device}</Td><Td>{d.visits}</Td><Td>{d.leads}</Td><Td>{pct(d.leads, d.visits)}</Td></tr>
              ))}
            </Table>
          ) : <Empty title="No visits in this period yet" />}
        </Card>
      </div>

      <div id="forms" className="scroll-mt-4" />
      <Card title="Forms: started → sent" source="Sigmere tag" className="mt-4">
        {w.forms.length ? (
          <Table head={["Form", "Started", "Sent", "Finish rate", "Where people stop"]} caption="Form completion">
            {w.forms.map((f) => {
              const low = f.started >= 5 && f.sent / f.started < 0.5;
              return (
                <tr key={f.form ?? "form"}>
                  <Td first>{f.form ?? "Form"}</Td>
                  <Td>{f.started}</Td>
                  <Td>{f.sent}</Td>
                  <Td className={low ? "text-sg-leak-text" : ""}>{pct(f.sent, f.started)}</Td>
                  <Td first className="text-right">{f.drop_fields?.length ? f.drop_fields.map((d) => `${d.field ?? "?"} (${d.n})`).join(", ") : "—"}</Td>
                </tr>
              );
            })}
          </Table>
        ) : <p className="text-sm text-sg-ink-2">No forms started in this period.</p>}
        <p className="mt-3 text-xs text-sg-muted">“Where people stop” is the last field people left before giving up. A shorter form fix arrives with site fixes.</p>
      </Card>

      <div id="speed" className="scroll-mt-4" />
      <Card title="Speed on phones (real visitors)" source={`Sigmere tag · ${w.speed.n} measurements`} className="mt-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Vital label="Main content shows" value={enough ? w.speed.lcp_p75 : null} goal={2500} fmt={(v) => `${(v / 1000).toFixed(1)} s`} note="Needs about 20 phone visits" />
          <Vital label="Responds to a tap" value={enough ? w.speed.inp_p75 : null} goal={200} fmt={(v) => `${Math.round(v)} ms`} note="Needs about 20 phone visits" />
          <Vital label="Layout stays still" value={enough ? w.speed.cls_p75 : null} goal={0.1} fmt={(v) => v.toFixed(2)} note="Needs about 20 phone visits" />
        </div>
        <p className="mt-3 text-xs text-sg-muted">What most (75%) phone visitors experienced. Goals are Google’s “good” thresholds.</p>
      </Card>

      <div id="clicks" className="mt-4 grid scroll-mt-4 gap-4 lg:grid-cols-2">
        <Card title="Frustrated clicks" source="Sigmere tag">
          {w.clicks.length ? (
            <Table head={["Where", "Kind", "Times"]} caption="Rage and dead clicks">
              {w.clicks.map((c, i) => (
                <tr key={i}><Td first className="max-w-[16rem] truncate font-mono text-xs">{c.element ?? "?"}</Td><Td first className="text-right">{c.kind === "rage_click" ? "Clicked again and again" : "Clicked, nothing happened"}</Td><Td>{c.n}</Td></tr>
              ))}
            </Table>
          ) : <p className="text-sm text-sg-ink-2">No frustrated clicks in this period.</p>}
        </Card>
        <Card title="Page errors" source="Sigmere tag">
          {w.errors.length ? (
            <Table head={["Error", "Times", "Visits hit", "Page"]} caption="JavaScript errors">
              {w.errors.map((e, i) => (
                <tr key={i}><Td first className="max-w-[16rem] truncate font-mono text-xs">{e.message ?? "?"}</Td><Td>{e.n}</Td><Td>{e.sessions}</Td><Td first className="text-right">{e.example_path ?? "—"}</Td></tr>
              ))}
            </Table>
          ) : <p className="text-sm text-sg-ink-2">No page errors in this period.</p>}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Top exit pages" source="Sigmere tag">
          {w.exits.length ? (
            <Table head={["Last page seen", "Visits ended"]} caption="Exit pages">
              {w.exits.map((x) => <tr key={x.path ?? "?"}><Td first>{x.path ?? "—"}</Td><Td>{x.n}</Td></tr>)}
            </Table>
          ) : <p className="text-sm text-sg-ink-2">No visits in this period.</p>}
        </Card>
        <Locked title="Broken links" unlock="Found by the full browser check (phone + computer), which needs the headless checker service. The tracking check already reads your pages." />
      </div>

      <PageTypes siteId={siteId} />
    </>
  );
}
