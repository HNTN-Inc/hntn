import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, StatusDot } from "@hntn/sigmere-ui";
import { formatCustomerId, googleAdsEnv } from "@hntn/sigmere/google-ads";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { supabaseServer } from "@hntn/core/supabase/server";
import { siteDetail } from "@/lib/site-detail";
import { adsFor, listPickableAccounts, type AdsConfig } from "@/lib/loop/google";
import { Locked, PageTitle } from "@/components/report";
import { AccountPicker, AdsButtons, BookingClicksToggle, CopyAddress, Ga4Buttons, Ga4EventPicker, Ga4PropertyPicker, GhlButtons, GhlForm, InboxButton, MetaAccountPicker, MetaButtons, OwnerCountToggle, OwnerEmailToggle } from "./client";
import { GA4_AUTO_EVENTS, ga4Env, suggestBookingEvents } from "@hntn/sigmere/ga4";
import { ga4For, type Ga4Config } from "@/lib/loop/ga4";
import { INBOX_DOMAIN, inboxAddress } from "@/lib/accuracy/inbox";
import { META_ACCOUNT_STATUS, metaEnv, type MetaAccount } from "@hntn/sigmere/meta-ads";
import { metaClient, type MetaConfig } from "@/lib/loop/meta";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connections" };

const when = (iso: string | null, tz: string) => (iso ? new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz }) : "never");

export default async function ConnectionsPage({ params, searchParams }: { params: Promise<{ site: string }>; searchParams: Promise<{ msg?: string; ga4?: string }> }) {
  const { site: siteId } = await params;
  const { msg, ga4: ga4Step } = await searchParams;
  const site = await siteDetail(siteId);
  if (!site) notFound();
  const db = await supabaseServer();
  const [{ data: canAdmin }, { data: conns }, { data: s }, { data: changes }] = await Promise.all([
    db.rpc("can_admin", { ws: site.workspace_id }),
    db.from("connections").select("id, provider, status, external_account_id, config, last_sync_at, last_error").eq("site_id", siteId),
    db.from("sites").select("outcome_emails, owner_counts_on, inbox_token, inbox_last_at, inbox_confirm, booking_clicks_as_leads").eq("id", siteId).single(),
    db.from("changes").select("id, summary, created_at, kind").eq("site_id", siteId).in("kind", ["connection", "google_ads_conversions", "google_ads_setting", "setting"]).order("created_at", { ascending: false }).limit(8),
  ]);
  const gads = conns?.find((c) => c.provider === "google_ads");
  const ghl = conns?.find((c) => c.provider === "ghl");
  const ga4 = conns?.find((c) => c.provider === "google_analytics");
  const g4 = (ga4?.config ?? {}) as Ga4Config;
  const ga4Ready = ga4Env().env;
  let ga4Props: { id: string; name: string; account: string }[] = [];
  let ga4Events: { name: string; count: number }[] = [];
  let ga4Err: string | null = null;
  const showEvents = !!ga4 && (ga4.status === "choose_event" || (ga4.status === "active" && ga4Step === "event"));
  if (canAdmin && ga4 && (ga4.status === "choose_account" || showEvents)) {
    try {
      const ga = await ga4For(supabaseAdmin(), ga4.id as string);
      if (ga4.status === "choose_account") ga4Props = await ga.listProperties();
      else ga4Events = (await ga.eventNames(g4.property_id!)).filter((e) => !GA4_AUTO_EVENTS.has(e.name));
    } catch (e) {
      ga4Err = (e as Error).message;
    }
  }
  const [{ data: ga4Rows }, { data: clickRows }] = ga4?.status === "active"
    ? await Promise.all([
        db.from("ga4_bookings_daily").select("bookings").eq("site_id", siteId).gte("day", new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)),
        db.rpc("booking_clicks_by_channel", { p_site: siteId, p_from: new Date(Date.now() - 30 * 86_400_000).toISOString(), p_to: new Date().toISOString() }),
      ])
    : [{ data: null }, { data: null }];
  const booked30 = (ga4Rows as { bookings: number }[] | null)?.reduce((a, r) => a + r.bookings, 0) ?? null;
  const clicks30 = (clickRows as { clicks: number }[] | null)?.reduce((a, r) => a + Number(r.clicks), 0) ?? null;
  const meta = conns?.find((c) => c.provider === "meta");
  const mc = (meta?.config ?? {}) as MetaConfig;
  const metaReady = metaEnv();
  let metaAccounts: MetaAccount[] = [];
  let metaErr: string | null = null;
  if (canAdmin && !meta && metaReady.env) {
    try { metaAccounts = await metaClient().listAccounts(); } catch (e) { metaErr = (e as Error).message; }
  }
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

        <Card title="Bookings (Jane and other booking tools)" source={ga4?.status === "active" ? `Google Analytics · event “${g4.booking_event}” · last sync ${when(ga4.last_sync_at as string | null, site.timezone)}` : undefined} className="lg:col-span-2">
          <p className="text-sm text-sg-ink-2">When your booking button sends people to another site (like Jane), Sigmere sees the click but not the finished booking. Two ways to count bookings:</p>

          <h3 className="mt-4 font-semibold">1. Confirmed bookings from Google Analytics</h3>
          <p className="mt-1 text-sm text-sg-ink-2">If your booking tool reports bookings to Google Analytics (Jane does: Settings → Integrations → Google Analytics), Sigmere reads the count each day, by where the visit came from. Read-only. Counts only, never who booked.</p>
          {!ga4 ? (
            ga4Ready ? (canAdmin && <a href={`/api/google-analytics/connect?site=${siteId}`} className="mt-3 inline-flex min-h-11 items-center rounded-button bg-sg-signal px-4 font-semibold text-white hover:bg-sg-signal-deep">Connect Google Analytics</a>)
              : <p className="mt-3 text-sm text-sg-leak-text">Not available yet: Sigmere is waiting for its Google sign-in keys.</p>
          ) : ga4.status === "choose_account" ? (
            <div className="mt-3">
              <p className="mb-2 text-sm text-sg-ink-2">Signed in. Which Analytics property is {site.domain}?</p>
              {ga4Err ? <p className="text-sm text-sg-danger">{ga4Err}</p> : ga4Props.length ? <Ga4PropertyPicker siteId={siteId} properties={ga4Props} /> : <p className="text-sm text-sg-ink-2">No Analytics properties found for this Google login.</p>}
              {canAdmin && <div className="mt-3"><Ga4Buttons siteId={siteId} canChange={false} /></div>}
            </div>
          ) : showEvents ? (
            <div className="mt-3">
              <p className="mb-2 text-sm text-sg-ink-2">Property <b>{g4.property_name || g4.property_id}</b>. Which event means a booking was <b>finished</b>? Pick the one your booking tool sends on its thank-you step, not a button click.</p>
              {ga4Err ? <p className="text-sm text-sg-danger">{ga4Err}</p> : <Ga4EventPicker siteId={siteId} events={ga4Events} suggested={suggestBookingEvents(ga4Events)} current={g4.booking_event} />}
              {canAdmin && <div className="mt-3"><Ga4Buttons siteId={siteId} canChange={false} /></div>}
            </div>
          ) : (
            <div className="mt-3">
              <div className="flex flex-wrap items-center gap-2">
                <StatusDot tone={ga4.last_error ? "bad" : "ok"} label={ga4.last_error ? "Problem" : "Connected"} />
                <span className="font-medium">{g4.property_name || g4.property_id}</span>
              </div>
              {ga4.last_error && <p className="mt-2 text-sm text-sg-danger">{ga4.last_error as string}</p>}
              <p className="mt-2 text-sm">Last 30 days: <b>{booked30 ?? "—"}</b> confirmed bookings{clicks30 != null && <> from <b>{clicks30}</b> booking clicks Sigmere saw</>}.</p>
              {booked30 === 0 && <p className="mt-1 text-sm text-sg-leak-text">No bookings counted yet. Check the booking tool is sending this event to Google Analytics.</p>}
              {canAdmin && <div className="mt-3"><Ga4Buttons siteId={siteId} canChange /></div>}
            </div>
          )}

          <h3 className="mt-5 font-semibold">2. Count booking clicks as leads</h3>
          <p className="mt-1 text-sm text-sg-ink-2">Each visitor who clicks through to your booking tool becomes a lead marked <i>not confirmed</i> (one per visitor per day), so you can see their journey and where they came from. Some won&apos;t finish booking. These are never sent to Google Ads and never used in accuracy checks.</p>
          <p className="mt-2 text-sm">Now: <b>{s?.booking_clicks_as_leads ? "on" : "off"}</b></p>
          {canAdmin && <div className="mt-2"><BookingClicksToggle siteId={siteId} on={!!s?.booking_clicks_as_leads} /></div>}
        </Card>

        <Card title="Meta (Facebook and Instagram ads)" source={meta ? `Last sync ${when(meta.last_sync_at as string | null, site.timezone)}` : undefined}>
          {meta ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <StatusDot tone={meta.last_error ? "bad" : "ok"} label={meta.last_error ? "Problem" : "Connected"} />
                <span className="font-medium">{mc.name}</span>
                <span className="font-mono text-xs text-sg-muted">{mc.ad_account_id}</span>
              </div>
              {meta.last_error && <p className="mt-2 text-sm text-sg-danger">{meta.last_error as string}</p>}
              <p className="mt-2 text-sm text-sg-ink-2">Sigmere reads spend, clicks and Meta&apos;s own lead count per campaign each day, so cost per lead and per booked job include Meta. Read-only: nothing in the ad account changes.</p>
              <p className="mt-1 text-xs text-sg-muted">Sending booked jobs back to Meta comes later and will ask you first, like Google.</p>
              {canAdmin && <div className="mt-3"><MetaButtons siteId={siteId} /></div>}
            </>
          ) : (
            <>
              <p className="text-sm text-sg-ink-2">Unlocks: Facebook and Instagram ad spend next to the leads and booked jobs they bring, per campaign. Read-only.</p>
              {!metaReady.env ? (
                <p className="mt-3 text-sm text-sg-leak-text">Not available yet: Sigmere is waiting for its Meta access ({metaReady.missing.join(", ")}).</p>
              ) : metaErr ? (
                <p className="mt-3 text-sm text-sg-danger">{metaErr}</p>
              ) : canAdmin ? (
                metaAccounts.length ? (
                  <div className="mt-3">
                    <p className="mb-2 text-sm text-sg-ink-2">Which Meta ad account runs ads for {site.domain}?</p>
                    <MetaAccountPicker siteId={siteId} accounts={metaAccounts.map((a) => ({ id: a.id, name: a.name, business: a.business, status: a.status == null ? null : META_ACCOUNT_STATUS[a.status] ?? `status ${a.status}` }))} />
                  </div>
                ) : <p className="mt-3 text-sm text-sg-ink-2">Sigmere's Meta access doesn't reach any ad account yet. Add the account to Sigmere's system user in Business Manager.</p>
              ) : null}
            </>
          )}
        </Card>

        <Locked title="Business Profile, Search Console, Clarity" unlock="Later phases." />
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
