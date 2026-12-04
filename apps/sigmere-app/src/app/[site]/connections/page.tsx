import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, StatusDot } from "@hntn/sigmere-ui";
import { formatCustomerId, googleAdsEnv } from "@hntn/sigmere/google-ads";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";
import { adsFor, listPickableAccounts, type AdsConfig } from "@/lib/loop/google";
import { Locked, PageTitle } from "@/components/report";
import { AccountPicker, AdsButtons, CopyAddress, GhlButtons, GhlForm, InboxButton, OwnerCountToggle, OwnerEmailToggle } from "./client";
import { INBOX_DOMAIN, inboxAddress } from "@/lib/accuracy/inbox";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connections" };

const when = (iso: string | null, tz: string) => (iso ? new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz }) : "never");

export default async function ConnectionsPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { site: siteId } = await params;
  const { msg } = await searchParams;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const db = await supabaseServer();
  const [{ data: canAdmin }, { data: conns }, { data: s }, { data: changes }] = await Promise.all([
    db.rpc("can_admin", { ws: site.workspace_id }),
    db.from("connections").select("id, provider, status, external_account_id, config, last_sync_at, last_error").eq("site_id", siteId),
    db.from("sites").select("outcome_emails, owner_counts_on, inbox_token, inbox_last_at, inbox_confirm").eq("id", siteId).single(),
    db.from("changes").select("id, summary, created_at, kind").eq("site_id", siteId).in("kind", ["connection", "google_ads_conversions", "google_ads_setting"]).order("created_at", { ascending: false }).limit(8),
  ]);
  const gads = conns?.find((c) => c.provider === "google_ads");
  const ghl = conns?.find((c) => c.provider === "ghl");
  const cfg = (gads?.config ?? {}) as AdsConfig;
  const env = googleAdsEnv();

  let accounts: { id: string; name: string; via: string | null }[] = [];
  let pickErr: string | null = null;
  if (canAdmin && gads?.status === "choose_account") {
    try {
      const { ads } = await adsFor(supabaseAdmin(), gads.id as string);
      accounts = await listPickableAccounts(ads);
    } catch (e) {
      pickErr = (e as Error).message;
    }
  }

  return (
    <>
      <PageTitle title="Connections" sub="Each connection adds money and outcomes. Nothing in your ad accounts changes without your OK, and every change is logged." />
      {msg && <p role="alert" className="mb-4 rounded-control bg-sg-leak-tint px-3 py-2 text-sm text-sg-leak-text">{msg}</p>}
      {!canAdmin && <p className="mb-4 text-sm text-sg-ink-2">Only the workspace owner or an admin can change connections.</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Google Ads" source={gads?.status === "active" ? `Last sync ${when(gads.last_sync_at as string | null, site.timezone)}` : undefined}>
          {!gads ? (
            <>
              <p className="text-sm text-sg-ink-2">Unlocks: real cost per lead and per booked job, keywords and search terms, spend by area, and sending booked jobs back so Google finds more people like them.</p>
              <p className="mt-2 text-xs text-sg-muted">Signing in gives Sigmere read access. Creating conversion actions or changing settings each asks you first.</p>
              {env.env ? (
                canAdmin && <a href={`/api/google-ads/connect?site=${siteId}`} className="mt-3 inline-flex min-h-11 items-center rounded-button bg-sg-signal px-4 font-semibold text-white hover:bg-sg-signal-deep">Connect Google Ads</a>
              ) : (
                <p className="mt-3 text-sm text-sg-leak-text">Not available yet: Sigmere is waiting for its Google Ads API keys ({env.missing.join(", ")}).</p>
              )}
            </>
          ) : gads.status === "choose_account" ? (
            <>
              <p className="mb-2 text-sm text-sg-ink-2">Signed in. Which account runs ads for {site.domain}?</p>
              {pickErr ? <p className="text-sm text-sg-danger">{pickErr}</p> : accounts.length ? <AccountPicker siteId={siteId} accounts={accounts} /> : <p className="text-sm text-sg-ink-2">No ad accounts found for this Google login.</p>}
              {canAdmin && <div className="mt-3"><AdsButtons siteId={siteId} uploads={false} autoTagging={undefined} hasAccount={false} /></div>}
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <StatusDot tone={gads.last_error ? "bad" : "ok"} label={gads.last_error ? "Problem" : "Connected"} />
                <span className="font-medium">{cfg.name}</span>
                <span className="font-mono text-xs text-sg-muted">{cfg.customer_id ? formatCustomerId(cfg.customer_id) : ""}</span>
              </div>
              {gads.last_error && <p className="mt-2 text-sm text-sg-danger">{gads.last_error as string}</p>}
              <ul className="mt-3 flex flex-col gap-1 text-sm">
                <li>Results back to Google: <b>{cfg.uploads_enabled ? "on" : "off, waiting for your OK"}</b></li>
                <li>Auto-tagging (a click id on every ad click): <b>{cfg.auto_tagging ? "on" : "off"}</b>{cfg.auto_tagging === false && <span className="text-sg-leak-text"> · without it, ad clicks can only be matched by email/phone</span>}</li>
              </ul>
              {!cfg.uploads_enabled && (
                <p className="mt-3 text-sm text-sg-ink-2">
                  Approving creates three conversion actions in this account (<i>Sigmere · Lead</i>, <i>Sigmere · Booked</i> as the main goal, <i>Sigmere · Won</i> with value) and sends each stage within the hour.
                  Test leads, spam and duplicates are never sent; spam found later is taken back. Estimated values are only sent if you approved estimates.
                </p>
              )}
              {canAdmin && <div className="mt-3"><AdsButtons siteId={siteId} uploads={!!cfg.uploads_enabled} autoTagging={cfg.auto_tagging} hasAccount /></div>}
            </>
          )}
        </Card>

        <Card title="GoHighLevel (CRM)" source={ghl ? `Last sync ${when(ghl.last_sync_at as string | null, site.timezone)}` : undefined}>
          {ghl ? (
            <>
              <StatusDot tone={ghl.last_error ? "bad" : "ok"} label={ghl.last_error ? "Problem" : `Connected${(ghl.config as { location_name?: string })?.location_name ? ` · ${(ghl.config as { location_name?: string }).location_name}` : ""}`} />
              {ghl.last_error && <p className="mt-2 text-sm text-sg-danger">{ghl.last_error as string}</p>}
              <p className="mt-2 text-sm text-sg-ink-2">Opportunities marked won (with their amount), lost, or moved to a booked stage update the matching lead. Matched by the Sigmere visitor id (sg_vid) on the form, then email/phone.</p>
              <p className="mt-2 text-sm text-sg-ink-2">New contacts from your website (forms, bookings, chat) are also the main check that Sigmere counts every lead. Only a fingerprint (hash) of each contact is kept.</p>
              {canAdmin && <div className="mt-3"><GhlButtons siteId={siteId} /></div>}
            </>
          ) : (
            <>
              <p className="mb-3 text-sm text-sg-ink-2">Unlocks: which leads booked, showed and paid, so “Won $” is real instead of an estimate. Sigmere only reads; it never messages your leads.</p>
              {canAdmin && <GhlForm siteId={siteId} />}
            </>
          )}
        </Card>

        <Card title="No CRM? One-tap questions by email">
          <p className="text-sm text-sg-ink-2">A day after each lead, you get one short email: “Did Sarah (Google, Tue) book? 1 Booked · 2 Won ($) · 3 Not a fit”. Asked again at 3 and 14 days, then marked unknown, never guessed. Skipped when a CRM is connected.</p>
          <p className="mt-2 text-sm">Now: <b>{s?.outcome_emails ? "on" : "off"}</b></p>
          {!process.env.RESEND_API_KEY && <p className="mt-1 text-xs text-sg-leak-text">Email sending isn't set up on Sigmere yet (RESEND_API_KEY).</p>}
          {canAdmin && <div className="mt-2"><OwnerEmailToggle siteId={siteId} on={!!s?.outcome_emails} ready={!!process.env.RESEND_API_KEY} /></div>}
        </Card>

        <Card title="Lead inbox (checks every lead is counted)" source={s?.inbox_last_at ? `Last email ${when(s.inbox_last_at as string, site.timezone)}` : undefined}>
          <p className="text-sm text-sg-ink-2">Add this address to your website form&apos;s notification emails (as an extra recipient or BCC), or forward them with an email rule. Sigmere compares each one with the leads it counted. Only a fingerprint (hash) of the email and phone is kept; the email itself isn&apos;t stored, and nobody replies to it.</p>
          {s?.inbox_token && inboxAddress(s.inbox_token as string) ? (
            <div className="mt-3"><CopyAddress address={inboxAddress(s.inbox_token as string)!} /></div>
          ) : !INBOX_DOMAIN ? (
            <p className="mt-3 text-sm text-sg-leak-text">Not switched on in Sigmere yet (SIGMERE_INBOX_DOMAIN and the inbound email webhook).</p>
          ) : (
            canAdmin && <div className="mt-3"><InboxButton siteId={siteId} /></div>
          )}
          {(s?.inbox_confirm as { code?: string | null; link?: string | null } | null)?.code || (s?.inbox_confirm as { link?: string | null } | null)?.link ? (
            <p className="mt-3 rounded-control bg-sg-leak-tint px-3 py-2 text-sm text-sg-leak-text">
              Your email provider sent a forwarding check.{" "}
              {(s!.inbox_confirm as { code?: string | null }).code && <>Code: <b className="font-mono">{(s!.inbox_confirm as { code: string }).code}</b>. </>}
              {(s!.inbox_confirm as { link?: string | null }).link && <a className="underline" href={(s!.inbox_confirm as { link: string }).link} rel="noreferrer noopener" target="_blank">Confirm forwarding</a>}
            </p>
          ) : null}
        </Card>

        <Card title="Weekly lead count (no CRM)">
          <p className="text-sm text-sg-ink-2">Each Monday, one short email: “Sigmere counted 6 website leads last week. Right?” One tap to say yes, or type your number. Used only to check Sigmere&apos;s count. Skipped when a CRM is connected.</p>
          <p className="mt-2 text-sm">Now: <b>{s?.owner_counts_on ? "on" : "off"}</b></p>
          {canAdmin && <div className="mt-2"><OwnerCountToggle siteId={siteId} on={!!s?.owner_counts_on} ready={!!process.env.RESEND_API_KEY} /></div>}
        </Card>

        <Locked title="Meta, Business Profile, Search Console, Clarity" unlock="Later phases. Meta results-back uses the same rules as Google." />
      </div>
      <Card title="Change log" source="Every connection and ad-account change, newest first" className="mt-4">
        {changes?.length ? (
          <ul className="flex flex-col divide-y divide-sg-line-soft text-sm">
            {changes.map((c) => <li key={c.id as string} className="flex gap-3 py-2"><span className="w-28 shrink-0 text-sg-muted">{when(c.created_at as string, site.timezone)}</span><span>{c.summary as string}</span></li>)}
          </ul>
        ) : <p className="text-sm text-sg-ink-2">Nothing changed yet.</p>}
      </Card>
      <p className="mt-4 text-xs text-sg-muted">Is it working? <Link className="underline" href={`/${siteId}/site-health?tab=tracking`}>Tracking → Results back to Google</Link> shows the match rate and anything Google rejected.</p>
    </>
  );
}
