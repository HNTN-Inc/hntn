import type { Metadata } from "next";
import { Logo } from "@hntn/sigmere-ui";

const APP = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.sigmere.com";

export const metadata: Metadata = {
  title: { absolute: "Sigmere · Connect the dots from first click to customer" },
  description: "Sigmere's Journey Map joins your ads, website, phone taps, forms, bookings and CRM. See where every customer started, every step they took, where others gave up, and what actually worked.",
};

/* Example data only, shown with an "Example data" label wherever it appears. */
const H2 = "font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] sm:text-[40px]";
const CARD = "rounded-card border border-sg-line bg-sg-surface";
const WRAP = "mx-auto w-full max-w-[1200px] px-4 sm:px-8";

function Example() {
  return <span className="rounded-full bg-sg-leak-tint px-[9px] py-[3px] text-xs font-semibold text-sg-leak-text">Example data</span>;
}

const HERO_ROWS = [
  { title: "Phone call · Visitor #4821", pill: "Booked $340", path: "Google Ads “emergency plumber” → Services page → tapped Call" },
  { title: "Online booking · Visitor #2290", pill: "Clicked to book", path: "Instagram ad → left · 3 days later Google search → Book online" },
  { title: "Quote form · Emma R.", pill: "Paid $1,200", path: "Google Maps → Reviews page → left · 2 days later Google search → sent the form" },
];
const TOOLS = ["Google Ads", "Google Analytics", "HighLevel", "Jane", "WordPress", "Wix", "Squarespace", "Shopify sites"];
const TOOLS_SOON = ["Meta", "WooCommerce orders", "Shopify orders", "Calendly"];
const PATH = [
  { dot: "#5B2391", when: "Mon 7:42 pm · Started here", body: <><b>Instagram ad</b> → homepage → left after 40 s</> },
  { dot: "#7FC8B4", when: "Wed 12:10 pm", body: <><b>Google search</b> (your name) → Pricing → started the form, quit at “Phone”</> },
  { dot: "#3FA58A", when: "Thu 9:05 am", body: <><b>Google Ads</b> “physio near me” → Book online → <b>booked</b></> },
  { dot: "#0B6B58", when: "Next Tue · Closed here", body: <><b>Showed up and paid $120</b> (marked in one tap)</> },
];
const FUNNEL = [
  { label: "Landed from ads", n: "1,000", w: "100%", c: "#0B6B58" },
  { label: "Viewed a service", n: "540", w: "54%", c: "#3FA58A" },
  { label: "Viewed pricing", n: "260", w: "26%", c: "#7FC8B4" },
  { label: "Started booking", n: "120", w: "12%", c: "#C9E4DC" },
  { label: "Finished", n: "41", w: "4.1%", c: "#084C3F" },
];
const WHO = [
  { h: "Service businesses", p: "Calls, quote forms and booked jobs. Which ads and areas bring work, and which only bring tire-kickers.", m: "Cost per booked job · calls counted · postal-area map" },
  { h: "Clinics", p: "Bookings from Jane and similar tools, counted through Google Analytics and credited to the ad or search that brought them. Plus every visitor who clicked to book.", m: "Cost per booking · booking clicks vs. bookings" },
  { h: "Online stores", p: "Coming soon: orders from Shopify or WooCommerce, with the full path behind each one and the repeat buyers each channel brings.", m: "Real return on ad spend · abandoned checkouts · repeat buyers" },
];
const COMPARE: [string, string, string][] = [
  ["Visits, pages and devices", "✓ Very detailed", "✓ The essentials"],
  ["Who each customer was, and where they came from", "✗ Personal info isn't allowed", "✓ Every lead, booking and order"],
  ["One person's full path across visits", "~ Group reports only", "✓ Per customer, first click to paid"],
  ["Taps on your phone number", "~ With setup", "✓ Counted automatically"],
  ["Did they book or pay?", "✗ Stops at the website", "✓ From your CRM, or one tap in an email"],
  ["Spam and bot leads removed", "✗", "✓ Before anything is counted"],
  ["What Google Ads over-claims", "✗", "✓ Its number beside the real one"],
  ["Cost per customer, in dollars", "~ Needs custom setup", "✓ The headline number"],
  ["What to fix, with one click", "✗ Reports only", "✓ Fixes you approve, with undo"],
  ["Checks its own accuracy", "✗", "✓ Daily, against your real leads"],
  ["Setup", "Events, tags, often Tag Manager", "One tag, finds everything itself"],
  ["Price", "Free", "Free for one site"],
];
const FREE = [
  ["Journey Map", "Every call, form and booking, with the full path behind it: the ad, search or post that started it and every step after."],
  ["Where people leave", "The page, step or form field where journeys end, by source."],
  ["Spam blocker", "Form spam and bots never counted as leads."],
  ["Tracking check", "A score out of 100, every week. Broken and doubled pixels in plain words."],
  ["Website health", "Page errors, frustrated clicks, slow phone loads and forms people start but don't send."],
  ["Alerts", "When tracking stops or your leads suddenly drop, you see it first thing."],
];
const LEAKS = [
  ["9 postal areas with spend and no customers", "$487"],
  ["Booking abandoned at the insurance step", "~$1,240 est."],
  ["Searches that never became customers", "$212"],
  ["Forms abandoned on phones", "~$860 est."],
];
const AREAS: { code: string; v: string; cls: string }[] = [
  { code: "L6H", v: "7 customers", cls: "bg-sg-signal text-white" },
  { code: "L6J", v: "2", cls: "bg-[#7FC8B4] text-sg-ink" },
  { code: "L6M", v: "$0 back", cls: "border-2 border-sg-leak bg-sg-leak-tint text-sg-leak-text" },
  { code: "L5M", v: "4", cls: "bg-[#3FA58A] text-sg-ink" },
  { code: "L6K", v: "6", cls: "bg-sg-signal text-white" },
  { code: "L5L", v: "1", cls: "bg-[#C9E4DC] text-sg-ink" },
  { code: "L4Z", v: "$0 back", cls: "border-2 border-sg-leak bg-sg-leak-tint text-sg-leak-text" },
  { code: "L5B", v: "2", cls: "bg-[#7FC8B4] text-sg-ink" },
  { code: "L7L", v: "demand, no ads", cls: "border border-dashed border-sg-signal bg-sg-signal-tint text-sg-ink" },
];
const PRO: [string, boolean?][] = [
  ["Cost per customer by campaign and keyword"], ["Booked jobs sent back to Google Ads"], ["Postal-area map: cut, reduce or boost, applied with your OK"],
  ["Daily accuracy check against your real leads"], ["Changes that ask first, with undo"],
  ["Click fraud and bot clicks caught", true], ["Results back to Meta", true], ["Retargeting lists: “looked, didn't buy”", true],
];
const PLANS = [
  { id: "free", name: "Free", price: "$0", per: "1 site, forever", items: ["Journey Map for every customer", "Where people leave", "Spam blocker", "Tracking check, weekly", "Website health", "Alerts", "30 days of history"], cta: "Get Sigmere free", href: `${APP}/signup` },
  { id: "pro", name: "Pro", price: "Coming soon", per: "Priced per site. You see the price before you pay.", items: ["Everything in Free", "Cost per customer", "Leaks in dollars", "Postal-area map", "Results back to Google Ads", "Fixes you approve, with undo", "13 months of history"], cta: "Start free, upgrade later", href: `${APP}/signup?plan=pro`, featured: true },
  { id: "agencies", name: "Agency", price: "Coming soon", per: "Priced per client site. Ask us about early access.", items: ["Everything in Pro", "All clients in one login", "Your name, logo and tag domain", "Client links and reports", "Check prospects' sites", "API and webhooks"], cta: "Talk to us", href: "/contact?topic=agency" },
];

export default function Home() {
  return (
    <div className="bg-sg-paper text-sg-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:rounded-button focus:bg-sg-surface focus:px-4 focus:py-2">Skip to content</a>

      {/* NAV */}
      <header className="border-b border-sg-line bg-sg-surface">
        <nav aria-label="Main" className={`${WRAP} flex flex-wrap items-center gap-x-6 gap-y-2 py-3.5`}>
          <a href="/" aria-label="Sigmere home" className="flex items-center"><Logo height={30} /></a>
          <div className="order-3 flex w-full flex-wrap gap-x-7 gap-y-1 text-[15px] font-medium md:order-none md:w-auto md:flex-1">
            {[["#journey", "Journey Map"], ["#compare", "vs Google Analytics"], ["#who", "Who it's for"], ["#pricing", "Pricing"], ["#agencies", "Agencies"]].map(([h, l]) => (
              <a key={h} href={h} className="inline-flex min-h-11 items-center text-sg-ink-2 no-underline hover:text-sg-signal-deep">{l}</a>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-3 md:ml-0">
            <a href={`${APP}/login`} className="inline-flex min-h-11 items-center px-2 text-[15px] font-medium text-sg-ink-2 no-underline hover:text-sg-signal-deep">Sign in</a>
            <a href="#start" className="inline-flex min-h-11 items-center rounded-button border border-sg-signal px-4 text-[15px] font-semibold text-sg-signal no-underline hover:text-sg-signal-deep">Get Sigmere free</a>
          </div>
        </nav>
      </header>

      <main id="main">
        {/* HERO */}
        <section id="top" className={`${WRAP} flex flex-wrap items-center gap-14 pb-[88px] pt-14 sm:pt-[72px]`}>
          <div className="flex min-w-0 flex-[1_1_480px] flex-col gap-[22px]">
            <span className="self-start rounded-full bg-sg-signal-tint px-3.5 py-1.5 text-sm font-semibold text-sg-signal-deep">Free Journey Map · one tag · about 2 minutes</span>
            <h1 className="m-0 font-display text-[40px] font-semibold leading-[1.04] tracking-[-0.02em] sm:text-[58px]">Connect the dots from first click to customer.</h1>
            <p className="m-0 max-w-[540px] text-[19px] text-sg-ink-2">Sigmere&apos;s Journey Map joins your ads, website, phone taps, forms, bookings and CRM. See where every customer started, every step they took, where others gave up, and what actually worked.</p>
            <form id="start" action={`${APP}/signup`} method="get" className="flex max-w-[560px] flex-col gap-2">
              <label htmlFor="site" className="text-sm font-semibold text-sg-ink-2">Your website</label>
              <div className="flex flex-wrap gap-2">
                <input id="site" name="site" type="text" inputMode="url" autoComplete="url" placeholder="yourbusiness.com"
                  className="h-[54px] min-w-0 flex-[1_1_260px] rounded-control border border-[#C9CFC9] bg-sg-surface px-4 text-[17px] text-sg-ink" />
                <button type="submit" className="h-[54px] cursor-pointer rounded-button border-0 bg-sg-signal px-[26px] text-[17px] font-semibold text-white hover:bg-sg-signal-deep">Get started free</button>
              </div>
              <p className="m-0 text-sm text-sg-muted">Free for one site. No card. Service businesses, clinics and online stores.</p>
            </form>
          </div>

          <div className={`${CARD} min-w-0 flex-[1_1_460px] overflow-hidden`}>
            <div className="flex flex-wrap items-center justify-between gap-2 bg-sg-ink px-[18px] py-3 text-sm text-white">
              <span className="flex items-center gap-2"><Logo variant="reverse" lockup="mark" height={18} />Journey Map · today</span>
              <Example />
            </div>
            <ul className="m-0 list-none px-[22px] py-1.5 text-sm">
              {HERO_ROWS.map((r) => (
                <li key={r.title} className="flex flex-col gap-1.5 border-b border-sg-line-soft py-3.5">
                  <div className="flex flex-wrap justify-between gap-2"><b className="text-[15px]">{r.title}</b><span className="rounded-full bg-sg-signal-tint px-2 py-0.5 font-semibold text-sg-signal-deep">{r.pill}</span></div>
                  <div className="text-sg-ink-2">{r.path}</div>
                </li>
              ))}
              <li className="flex flex-col gap-1.5 py-3.5">
                <div className="flex flex-wrap justify-between gap-2"><b className="text-[15px] text-sg-muted">Form · “SEO services cheap”</b><span className="rounded-full bg-sg-line-soft px-2 py-0.5 font-semibold text-sg-ink-2">Spam, not counted</span></div>
                <div className="text-sg-muted">Bot, filtered before it reached your inbox</div>
              </li>
            </ul>
            <div className="flex flex-wrap gap-2 border-t border-sg-line px-[22px] pb-5 pt-3.5 text-[13px]">
              <span className="rounded-full bg-sg-signal-tint px-2.5 py-1 font-semibold text-sg-signal-deep">Tracking 92/100 ✓</span>
              <span className="rounded-full bg-sg-leak-tint px-2.5 py-1 font-semibold text-sg-leak-text">Google claims 52 leads · real: 41</span>
            </div>
          </div>
        </section>

        {/* CONNECTS */}
        <section aria-label="Connections" className="border-y border-sg-line bg-sg-surface">
          <div className={`${WRAP} flex flex-wrap items-center justify-center gap-x-7 gap-y-3 py-7 font-semibold text-sg-ink-2`}>
            <span className="font-medium text-sg-muted">Works with:</span>
            {TOOLS.map((t) => <span key={t}>{t}</span>)}
            <span className="font-medium text-sg-muted">Coming soon: {TOOLS_SOON.join(", ")}</span>
          </div>
        </section>

        {/* JOURNEY */}
        <section id="journey" className={`${WRAP} flex flex-col gap-10 py-[72px] sm:py-24`}>
          <div className="flex max-w-[760px] flex-col gap-3">
            <h2 className={H2}>The Journey Map: every touch point, from first click to paid</h2>
            <p className="m-0 text-lg text-sg-ink-2">Most customers don&apos;t buy on the first visit. The Journey Map follows one person across ads, visits, calls and bookings. Tap any step to see the pages, the time, the exact spot they left, and what that leak costs you.</p>
          </div>
          <div className="flex flex-wrap gap-6">
            <div className={`${CARD} flex min-w-0 flex-[1_1_520px] flex-col gap-1 p-6`}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="m-0 font-sans text-lg font-semibold">One customer&apos;s path</h3><Example /></div>
              <ol className="m-0 flex list-none flex-col p-0">
                {PATH.map((s, i) => (
                  <li key={s.when} className="flex gap-4">
                    <div className="flex flex-col items-center" aria-hidden="true">
                      <span className="size-3.5 rounded-full" style={{ background: s.dot }} />
                      {i < PATH.length - 1 && <span className="w-0.5 flex-1 bg-sg-line" />}
                    </div>
                    <div className={i < PATH.length - 1 ? "pb-[18px]" : ""}>
                      <div className="text-[13px] text-sg-muted">{s.when}</div>
                      <div>{s.body}</div>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="mt-4 rounded-control bg-sg-paper px-3.5 py-3 text-sm text-sg-ink-2">Google Analytics would credit the last click only. Sigmere shows Instagram started it, the search kept it alive and the ad closed it.</div>
            </div>
            <div className={`${CARD} flex min-w-0 flex-[1_1_400px] flex-col gap-3.5 p-6`}>
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="m-0 font-sans text-lg font-semibold">Where people leave</h3><Example /></div>
              <div role="img" aria-label="Of 1,000 visitors from ads: 1,000 land, 540 view services, 260 view pricing, 120 start booking, 41 finish" className="flex flex-col gap-2.5 text-sm">
                {FUNNEL.map((f) => (
                  <div key={f.label}>
                    <div className="flex justify-between"><span>{f.label}</span><span className="font-mono font-medium">{f.n}</span></div>
                    <div className="h-2.5 min-w-1.5 rounded" style={{ width: f.w, background: f.c }} />
                  </div>
                ))}
              </div>
              <div className="flex items-start gap-2.5 rounded-control bg-sg-leak-tint px-3.5 py-3">
                <span aria-hidden="true" className="mt-1.5 size-2.5 flex-none rounded-full bg-sg-leak" />
                <span className="text-sm text-sg-leak-text"><b>Biggest drop:</b> 79 people started booking and quit on the insurance step.</span>
              </div>
            </div>
          </div>
        </section>

        {/* WHO */}
        <section id="who" className="border-y border-sg-line bg-sg-surface">
          <div className={`${WRAP} flex flex-col gap-9 py-[72px] sm:py-[88px]`}>
            <h2 className={H2}>Whatever “customer” means for you</h2>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-5">
              {WHO.map((w) => (
                <div key={w.h} className="flex flex-col gap-2.5 rounded-card border border-sg-line p-[26px]">
                  <h3 className="m-0 font-sans text-xl font-semibold">{w.h}</h3>
                  <p className="m-0 text-sg-ink-2">{w.p}</p>
                  <div className="text-sm text-sg-muted">{w.m}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* COMPARE */}
        <section id="compare" className={`${WRAP} flex flex-col gap-8 py-[72px] sm:py-24`}>
          <div className="flex max-w-[760px] flex-col gap-3">
            <h2 className={H2}>Google Analytics counts visitors. Sigmere counts customers.</h2>
            <p className="m-0 text-lg text-sg-ink-2">Keep Google Analytics if you like it. Sigmere can even send it cleaner data. Here&apos;s what each one does.</p>
          </div>
          <div className={`${CARD} overflow-x-auto`} tabIndex={0} role="region" aria-label="Google Analytics compared with Sigmere">
            <table className="w-full min-w-[640px] border-collapse text-[15px]">
              <thead>
                <tr className="bg-sg-paper text-left">
                  <th scope="col" className="px-5 py-3.5 font-semibold">What you want to know</th>
                  <th scope="col" className="w-[26%] px-5 py-3.5 font-semibold">Google Analytics</th>
                  <th scope="col" className="w-[26%] px-5 py-3.5 font-semibold text-sg-signal-deep">Sigmere</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE.map(([q, ga, sg]) => (
                  <tr key={q}>
                    <th scope="row" className="border-t border-sg-line-soft px-5 py-3.5 text-left font-normal">{q}</th>
                    <td className="border-t border-sg-line-soft px-5 py-3.5">{ga}</td>
                    <td className="border-t border-sg-line-soft px-5 py-3.5">{sg}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="m-0 text-[13px] text-sg-muted">✓ yes · ~ partly · ✗ no. Based on Google Analytics 4 standard features.</p>
        </section>

        {/* FREE */}
        <section id="features" className="border-y border-sg-line bg-sg-surface">
          <div className={`${WRAP} flex flex-col gap-9 py-[72px] sm:py-[88px]`}>
            <div className="flex max-w-[720px] flex-col gap-3">
              <span className="text-sm font-semibold text-sg-signal">Free, forever, for one site</span>
              <h2 className={H2}>Your free dashboard</h2>
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-5">
              {FREE.map(([h, p]) => (
                <div key={h} className="rounded-card border border-sg-line p-6">
                  <h3 className="mb-2 mt-0 font-sans text-lg font-semibold">{h}</h3>
                  <p className="m-0 text-sg-ink-2">{p}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* PRO */}
        <section id="pro" className="bg-sg-ink text-white">
          <div className={`${WRAP} flex flex-col gap-10 py-[72px] sm:py-24`}>
            <div className="flex max-w-[760px] flex-col gap-3">
              <span className="text-sm font-semibold text-[#3FBF9B]">Sigmere Pro</span>
              <h2 className={H2}>See where the money leaks, and where it should go</h2>
              <p className="m-0 text-lg text-[#C9D1CF]">Connect Google Ads and Meta in one click. Pro turns every journey into cost per customer, leaks in dollars and a map of what actually pays.</p>
            </div>
            <div className="flex flex-wrap gap-6">
              <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-3.5 rounded-card bg-sg-surface p-6 text-sg-ink">
                <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="m-0 font-sans text-lg font-semibold">Leaks in dollars</h3><Example /></div>
                {LEAKS.map(([l, v]) => (
                  <div key={l} className="flex justify-between gap-3 border-t border-sg-line-soft py-3"><span>{l}</span><span className="font-mono font-medium text-sg-leak-text">{v}</span></div>
                ))}
                <div className="text-[13px] text-sg-muted">Each leak comes with one fix: Preview → Approve → Undo.</div>
              </div>
              <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-3.5 rounded-card bg-sg-surface p-6 text-sg-ink">
                <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="m-0 font-sans text-lg font-semibold">Postal-area map</h3><Example /></div>
                <div role="img" aria-label="Example map of nine postal areas: some bring customers, two spend with no customers, one shows demand where you don't advertise" className="grid grid-cols-3 gap-1.5 text-center font-mono text-sm font-medium">
                  {AREAS.map((a) => <div key={a.code} className={`rounded-control py-4 ${a.cls}`}>{a.code}<br />{a.v}</div>)}
                </div>
                <div className="text-[13px] text-sg-muted">Green: customers. Amber outline: spend with no customers. Dashed: people looking where you don&apos;t advertise yet.</div>
              </div>
            </div>
            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-x-6 gap-y-3 p-0 text-base text-sg-signal-tint">
              {PRO.map(([p, soon]) => <li key={p}>{soon ? "·" : "✓"} {p}{soon && <span className="ml-2 rounded-full bg-sg-line-soft px-2 py-0.5 text-xs font-semibold text-sg-ink-2">Coming soon</span>}</li>)}
            </ul>
          </div>
        </section>

        {/* PRICING */}
        <section id="pricing" className={`${WRAP} flex flex-col gap-10 py-[72px] sm:py-24`}>
          <h2 className={`${H2} text-center`}>Start free. Upgrade when it pays.</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] items-stretch gap-5">
            {PLANS.map((p) => (
              <div key={p.id} id={p.id} className={`flex flex-col gap-4 rounded-card bg-sg-surface p-7 ${p.featured ? "border-2 border-sg-signal" : "border border-sg-line"}`}>
                <div>
                  <h3 className="m-0 font-sans text-lg font-semibold">{p.name}</h3>
                  <div className="font-display text-[44px] font-semibold">{p.price}</div>
                  <div className="text-sm text-sg-muted">{p.per}</div>
                </div>
                <ul className="m-0 flex flex-col gap-1.5 pl-5 text-sg-ink-2">{p.items.map((i) => <li key={i}>{i}</li>)}</ul>
                <a href={p.href} className="mt-auto inline-flex min-h-11 items-center justify-center rounded-button border border-sg-signal p-3 text-center font-semibold text-sg-signal no-underline hover:text-sg-signal-deep">{p.cta}</a>
              </div>
            ))}
          </div>
        </section>

        {/* ACCURACY */}
        <section aria-labelledby="trust-h" className="border-y border-sg-line bg-sg-surface">
          <div className={`${WRAP} flex flex-wrap items-center gap-x-14 gap-y-6 py-14`}>
            <h2 id="trust-h" className="m-0 flex-[1_1_340px] font-display text-[28px] font-semibold leading-[1.2] tracking-[-0.02em]">Numbers you can trust, checked every day</h2>
            <p className="m-0 flex-[1_1_480px] text-sg-ink-2">Sigmere compares its count with your real leads each day. Every number shows its source. When we can&apos;t know something, we show “—” instead of a guess.</p>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="bg-sg-signal text-white">
          <div className="mx-auto flex max-w-[760px] flex-col items-center gap-5 px-4 py-20 text-center sm:px-8">
            <h2 className="m-0 font-display text-[34px] font-semibold leading-[1.1] tracking-[-0.02em] sm:text-[44px]">Map your first customer journey</h2>
            <p className="m-0 text-lg text-sg-signal-tint">Free dashboard for one site. Set up in about 2 minutes.</p>
            <a href="#start" className="inline-flex min-h-11 items-center rounded-button bg-sg-surface px-7 py-4 text-[17px] font-semibold text-sg-signal-deep no-underline">Get Sigmere free</a>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="bg-sg-ink text-[#C9D1CF]">
        <div className={`${WRAP} flex flex-wrap items-center justify-between gap-6 py-10 text-sm`}>
          <div className="flex flex-wrap items-center gap-2.5">
            <Logo variant="reverse" height={26} />
            <span className="ml-2">From first click to customer.</span>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <a href="/privacy" className="inline-flex min-h-11 items-center text-[#C9D1CF] hover:text-white">Privacy</a>
            <a href="/terms" className="inline-flex min-h-11 items-center text-[#C9D1CF] hover:text-white">Terms</a>
            <a href="/contact" className="inline-flex min-h-11 items-center text-[#C9D1CF] hover:text-white">Contact</a>
            <a href={`${APP}/login`} className="inline-flex min-h-11 items-center text-[#C9D1CF] hover:text-white">Sign in</a>
            <span>© 2026 HNTN Inc. · by HNTN</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
