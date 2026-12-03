/**
 * The Sigmere tag. Served from tag.sigmere.com/s/{siteKey}.js with the key injected.
 * Rules: never break the host page (everything in try/catch), never read passwords/card/health
 * fields, no cookies or form values when consent is denied, small (< 12 KB gzipped).
 */
import { classifyField } from "../../../packages/sigmere/src/fields.ts";
import type { WireBatch, WireEvent } from "../../../packages/sigmere/src/wire.ts";

declare const __SG_KEY__: string;
declare const __SG_VERSION__: string;

type Consent = "g" | "d" | "u";
type Cmd = unknown[];
interface Win extends Window {
  sigmere?: Cmd[] | { push: (c: Cmd) => void; track?: unknown };
  dataLayer?: unknown[];
  OnetrustActiveGroups?: string;
  Cookiebot?: { consent?: { statistics?: boolean }; hasResponse?: boolean };
  __sgLoaded?: boolean;
}

(function () {
  const w = window as Win;
  const d = document;
  const safe =
    <A extends unknown[]>(fn: (...a: A) => void) =>
    (...a: A) => {
      try {
        fn(...a);
      } catch {
        /* never break the page */
      }
    };

  safe(() => {
    if (w.__sgLoaded) return;
    w.__sgLoaded = true;
    const KEY = __SG_KEY__;
    const script = d.currentScript as HTMLScriptElement | null;
    const BASE = script?.src ? new URL(script.src).origin : "https://tag.sigmere.com";
    const now = () => Date.now();
    const rnd = () => {
      const a = new Uint8Array(12);
      crypto.getRandomValues(a);
      return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);
    };
    const loadTs = now();
    const IDLE = 30 * 60_000;
    const CLICK_KEYS = ["gclid", "gbraid", "wbraid", "msclkid", "ttclid", "li_fat_id", "fbclid", "sg"];
    const ATTR_KEYS = [...CLICK_KEYS, "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id", "gad_source"];

    // ---------------- storage (only when consent isn't denied) ----------------
    const ls = {
      get: (k: string) => {
        try {
          return localStorage.getItem(k);
        } catch {
          return null;
        }
      },
      set: (k: string, v: string) => {
        try {
          localStorage.setItem(k, v);
        } catch {
          /* blocked */
        }
      },
    };
    const getCookie = (k: string) => {
      const m = d.cookie.match(new RegExp("(?:^|; )" + k + "=([^;]*)"));
      return m ? decodeURIComponent(m[1]!) : null;
    };
    const rootDomain = () => {
      // Shortest parent domain that accepts a cookie, so www + apex share the id.
      const parts = location.hostname.split(".");
      for (let i = parts.length - 2; i >= 0; i--) {
        const dom = parts.slice(i).join(".");
        d.cookie = `sg_t=1;domain=${dom};path=/;max-age=5;SameSite=Lax`;
        if (getCookie("sg_t")) {
          d.cookie = `sg_t=;domain=${dom};path=/;max-age=0`;
          return dom;
        }
      }
      return location.hostname;
    };
    let cookieDomain: string | null = null;
    const setCookie = (k: string, v: string, maxAge: number) => {
      cookieDomain = cookieDomain || rootDomain();
      d.cookie = `${k}=${encodeURIComponent(v)};domain=${cookieDomain};path=/;max-age=${maxAge};SameSite=Lax${location.protocol === "https:" ? ";Secure" : ""}`;
    };

    // ---------------- consent ----------------
    let cfg: { q?: 0 | 1; x?: string[] } = {};
    let cfgReady = false;
    let override: Consent | null = null;
    const qs = new URLSearchParams(location.search);
    const stored = ls.get("sg_consent");
    if (stored === "g" || stored === "d") override = stored;

    const consent = (): Consent => {
      if (override) return override;
      // Google Consent Mode (gtag('consent', 'default'|'update', {analytics_storage}))
      let gcm: Consent | null = null;
      for (const e of w.dataLayer || []) {
        const a = e as { 0?: unknown; 1?: unknown; 2?: { analytics_storage?: string } };
        if (a && a[0] === "consent" && a[2] && a[2].analytics_storage) gcm = a[2].analytics_storage === "granted" ? "g" : "d";
      }
      if (gcm) return gcm;
      if (typeof w.OnetrustActiveGroups === "string" && w.OnetrustActiveGroups.length > 1) return /,C0002,/.test(w.OnetrustActiveGroups) ? "g" : "d";
      if (w.Cookiebot && w.Cookiebot.hasResponse) return w.Cookiebot.consent && w.Cookiebot.consent.statistics ? "g" : "d";
      const cy = getCookie("cookieyes-consent");
      if (cy) return /analytics:yes/.test(cy) ? "g" : /analytics:no/.test(cy) ? "d" : "u";
      // Quebec (Law 25): opt-in. Until the visitor answers our banner, nothing is stored.
      if (cfg.q) return "d";
      return "u";
    };
    const canStore = () => consent() !== "d";

    // ---------------- identity ----------------
    const pageVid = rnd();
    const pageSid = rnd();
    let isNewSession = false;
    const ids = () => {
      if (!canStore()) return { v: pageVid, s: pageSid };
      // Cross-domain hand-off: ?_sg={visitor}.{session} from a decorated link on a sister domain.
      const [xv, xs] = (qs.get("_sg") || "").split(".");
      const okId = (x?: string) => !!x && /^[A-Za-z0-9_-]{8,64}$/.test(x);
      if (okId(xv) && okId(xs) && !getCookie("sg_sid")) {
        setCookie("sg_vid", xv!, 400 * 86400);
        setCookie("sg_sid", `${xs}.${now()}`, IDLE / 1000);
      }
      let v = getCookie("sg_vid") || ls.get("sg_vid");
      if (!v || !/^[A-Za-z0-9_-]{8,64}$/.test(v)) v = rnd();
      setCookie("sg_vid", v, 400 * 86400);
      ls.set("sg_vid", v);
      let s = getCookie("sg_sid");
      const [sid, last] = (s || "").split(".");
      if (!sid || !last || now() - Number(last) > IDLE) {
        s = rnd();
        isNewSession = true;
      } else s = sid;
      setCookie("sg_sid", `${s}.${now()}`, IDLE / 1000);
      return { v, s };
    };

    // Attribution captured on arrival (first page of a session, or any page carrying click ids/UTMs).
    const landingParams: Record<string, string> = {};
    ATTR_KEYS.forEach((k) => {
      const val = qs.get(k);
      if (val) landingParams[k] = val.slice(0, 200);
    });
    const hasAttr = Object.keys(landingParams).length > 0;
    let attrSent = false;
    const isTest = qs.get("sg_test") === "1" || (() => {
      try {
        return sessionStorage.getItem("sg_test") === "1";
      } catch {
        return false;
      }
    })();
    if (qs.get("sg_test") === "1") {
      try {
        sessionStorage.setItem("sg_test", "1");
      } catch {
        /* */
      }
    }
    const storeClickIds = () => {
      if (!hasAttr || !canStore()) return;
      const prev = JSON.parse(ls.get("sg_clk") || "{}") as Record<string, string>;
      CLICK_KEYS.forEach((k) => landingParams[k] && (prev[k] = landingParams[k]!));
      ls.set("sg_clk", JSON.stringify(prev));
    };

    // ---------------- queue + send ----------------
    let q: WireEvent[] = [];
    let timer: ReturnType<typeof setTimeout> | 0 = 0;
    const post = (body: string, retry: boolean) => {
      const url = BASE + "/c";
      try {
        if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: "text/plain" }))) return;
      } catch {
        /* fall through */
      }
      fetch(url, { method: "POST", body, keepalive: true, credentials: "omit", headers: { "Content-Type": "text/plain" } }).catch(() => {
        if (retry) setTimeout(() => post(body, false), 3000);
      });
    };
    const flush = () => {
      if (timer) clearTimeout(timer);
      timer = 0;
      if (!q.length) return;
      if (!cfgReady && now() - loadTs < 3000) {
        timer = setTimeout(flush, 500);
        return;
      }
      const { v, s } = ids();
      const c = consent();
      const batch: WireBatch = { k: KEY, v, s, c, e: q.splice(0, 50), tv: __SG_VERSION__, lt: loadTs };
      if (navigator.webdriver) batch.wd = 1;
      if (isNewSession) batch.n = 1;
      if (!attrSent && (isNewSession || hasAttr || !canStore())) {
        batch.a = { q: landingParams, r: d.referrer.slice(0, 1000) };
        attrSent = true;
        storeClickIds();
      }
      isNewSession = false;
      post(JSON.stringify(batch), true);
      if (q.length) flush();
    };
    const track = (t: string, p?: Record<string, unknown>, extra?: Partial<WireEvent>) => {
      const e: WireEvent = { t, ts: now(), u: location.href.slice(0, 2000), ...extra };
      if (p) e.p = p;
      if (isTest && (t === "form_submit" || t === "tel_tap" || t === "booking_confirm")) e.p = { ...e.p, test: 1 };
      q.push(e);
      if (q.length >= 20) flush();
      else if (!timer) timer = setTimeout(flush, 2000);
    };

    // ---------------- pageviews (incl. single-page apps) ----------------
    let lastUrl = "";
    let depths: number[] = [];
    let lastPageTs = now();
    const pageview = () => {
      const u = location.href.split("#")[0]!;
      if (u === lastUrl) return;
      const ref = lastUrl || d.referrer;
      lastUrl = u;
      depths = [];
      lastPageTs = now();
      track("pageview", { title: d.title.slice(0, 200) }, { r: ref.slice(0, 1000) });
    };
    pageview();
    for (const m of ["pushState", "replaceState"] as const) {
      const orig = history[m];
      history[m] = function (this: History, ...args: Parameters<History["pushState"]>) {
        const r = orig.apply(this, args);
        setTimeout(safe(pageview), 0);
        return r;
      } as History[typeof m];
    }
    addEventListener("popstate", safe(pageview));

    // ---------------- scroll depth ----------------
    addEventListener(
      "scroll",
      safe(() => {
        const h = d.documentElement.scrollHeight - innerHeight;
        if (h <= 0) return;
        const pct = ((scrollY || d.documentElement.scrollTop) / h) * 100;
        for (const m of [25, 50, 75, 90]) if (pct >= m && depths.indexOf(m) < 0) {
          depths.push(m);
          track("scroll", { d: m });
        }
      }),
      { passive: true },
    );

    // ---------------- clicks: calls, email, sms, whatsapp, booking, outbound, rage, dead ----------------
    const BOOKING = /calendly\.com|janeapp\.com|acuityscheduling\.com|squareup\.com\/appointments|square\.site|setmore\.com|vagaro\.com|mindbodyonline\.com|housecallpro\.com|getjobber\.com|clienthub\.getjobber|servicetitan\.com|booksy\.com|fresha\.com|cal\.com|zocdoc\.com|noterro\.com|clinicsense\.com|leadconnectorhq\.com\/widget\/booking|msgsndr\.com|book\.|\/book(ing)?\b/i;
    const sameSite = (h: string) => {
      const mine = location.hostname.replace(/^www\./, "");
      const x = h.replace(/^www\./, "");
      return x === mine || x.endsWith("." + mine) || mine.endsWith("." + x);
    };
    const crossDomain = (h: string) => (cfg.x || []).some((x) => h === x || h.endsWith("." + x));
    let clicks: { t: number; x: number; y: number }[] = [];
    d.addEventListener(
      "click",
      safe((ev: MouseEvent) => {
        const el = ev.target as Element | null;
        if (!el || !el.closest) return;
        // rage: 3+ clicks within 700 ms in a 30 px area
        const t = now();
        clicks = clicks.filter((c) => t - c.t < 700 && Math.abs(c.x - ev.clientX) < 30 && Math.abs(c.y - ev.clientY) < 30);
        clicks.push({ t, x: ev.clientX, y: ev.clientY });
        if (clicks.length === 3) track("rage_click", { s: sel(el) });

        const a = el.closest("a") as HTMLAnchorElement | null;
        const href = (a && a.getAttribute("href")) || "";
        if (a && href) {
          const low = href.toLowerCase();
          if (low.startsWith("tel:")) return track("tel_tap", { n: href.slice(4).replace(/[^\d+]/g, "").slice(-4), s: sel(a) });
          if (low.startsWith("mailto:")) return track("mailto_tap", { s: sel(a) });
          if (low.startsWith("sms:")) return track("sms_tap", { s: sel(a) });
          if (/wa\.me|whatsapp\.com|^whatsapp:/.test(low)) return track("whatsapp_tap", { s: sel(a) });
          let u: URL | null = null;
          try {
            u = new URL(a.href);
          } catch {
            u = null;
          }
          if (u && /^https?:$/.test(u.protocol)) {
            if (BOOKING.test(u.hostname + u.pathname) && !(sameSite(u.hostname) && !/\/book/.test(u.pathname))) return track("booking_click", { h: u.hostname, p: u.pathname.slice(0, 200) });
            if (!sameSite(u.hostname)) {
              if (crossDomain(u.hostname) && canStore()) {
                const { v, s } = ids();
                u.searchParams.set("_sg", `${v}.${s}`);
                a.href = u.toString();
              }
              return track("click_outbound", { h: u.hostname });
            }
          }
          return;
        }
        // dead click: looks clickable (pointer cursor) but nothing happens for 1 s
        if (el.closest("button,input,select,textarea,label,summary,[onclick],[role=button],[tabindex]")) return;
        if (getComputedStyle(el).cursor !== "pointer") return;
        let changed = false;
        const mo = new MutationObserver(() => (changed = true));
        mo.observe(d.body, { childList: true, subtree: true, attributes: true });
        const before = location.href;
        setTimeout(
          safe(() => {
            mo.disconnect();
            if (!changed && location.href === before) track("dead_click", { s: sel(el) });
          }),
          1000,
        );
      }),
      true,
    );
    function sel(el: Element): string {
      const id = el.id ? "#" + el.id : "";
      const cls = typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
      const txt = (el.textContent || "").trim().slice(0, 40);
      return (el.tagName.toLowerCase() + id + cls).slice(0, 120) + (txt ? ` "${txt}"` : "");
    }

    // ---------------- forms ----------------
    type FormState = { started: number; last?: string; submitted?: boolean };
    const forms = new WeakMap<HTMLFormElement, FormState>();
    const formsSeen: [HTMLFormElement, FormState][] = [];
    const fid = (f: HTMLFormElement) => (f.id || f.getAttribute("name") || (f.getAttribute("action") || "").split("?")[0] || "form").slice(0, 100);
    const labelOf = (el: HTMLInputElement) => {
      let s = [el.name, el.id, el.getAttribute("autocomplete"), el.getAttribute("placeholder"), el.getAttribute("aria-label")].join(" ");
      if (el.id) {
        const l = d.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (l) s += " " + l.textContent;
      }
      const wrap = el.closest("label");
      if (wrap) s += " " + wrap.textContent;
      return s.slice(0, 300);
    };
    const fieldName = (el: HTMLInputElement) => (el.name || el.id || el.type || "field").slice(0, 60);
    const isField = (el: EventTarget | null): el is HTMLInputElement => !!el && /^(INPUT|SELECT|TEXTAREA)$/.test((el as Element).tagName || "");
    d.addEventListener(
      "focusin",
      safe((ev: FocusEvent) => {
        const el = ev.target;
        if (!isField(el) || !el.form || el.name === "sg_hp") return;
        const f = el.form;
        if (!forms.has(f)) {
          const st: FormState = { started: now() };
          forms.set(f, st);
          formsSeen.push([f, st]);
          track("form_start", { f: fid(f) });
        }
      }),
      true,
    );
    d.addEventListener(
      "focusout",
      safe((ev: FocusEvent) => {
        const el = ev.target;
        if (!isField(el) || !el.form) return;
        const st = forms.get(el.form);
        if (st) st.last = fieldName(el);
      }),
      true,
    );
    d.addEventListener(
      "submit",
      safe((ev: SubmitEvent) => {
        const f = ev.target as HTMLFormElement;
        if (!f || f.tagName !== "FORM") return;
        const st = forms.get(f) || { started: now() };
        st.submitted = true;
        const fields: Record<string, string> = {};
        const fn: string[] = [];
        let hp: 0 | 1 = 0;
        for (const el of Array.from(f.elements) as HTMLInputElement[]) {
          if (!isField(el) || !el.name) continue;
          if (el.name === "sg_hp") {
            if (el.value) hp = 1;
            continue;
          }
          if (/^(sg_|_sg)/.test(el.name)) continue;
          fn.push(el.name.slice(0, 60));
          if (!canStore() || (el.type === "checkbox" || el.type === "radio") && !el.checked) continue;
          const k = classifyField(labelOf(el), el.type);
          if (k && el.value && !fields[k]) fields[k] = String(el.value).slice(0, 1000);
        }
        const p: Record<string, unknown> = { f: fid(f), fn: fn.slice(0, 30), hp, ms: now() - st.started };
        if (canStore()) p.fields = fields;
        track("form_submit", p);
        flush();
      }),
      true,
    );

    // Honeypot + hidden ids so the CRM gets the visitor and click ids with the lead (consent only).
    const decorateForms = () => {
      const clk = canStore() ? (JSON.parse(ls.get("sg_clk") || "{}") as Record<string, string>) : {};
      const { v, s } = canStore() ? ids() : { v: "", s: "" };
      d.querySelectorAll("form").forEach((f) => {
        if (f.getAttribute("role") === "search" || f.querySelector("input[type=password]")) return;
        const add = (name: string, value: string, hidden = true) => {
          if (!value && hidden) return;
          let i = f.querySelector(`input[name="${name}"]`) as HTMLInputElement | null;
          if (!i) {
            i = d.createElement("input");
            i.name = name;
            if (hidden) i.type = "hidden";
            else {
              i.type = "text";
              i.tabIndex = -1;
              i.autocomplete = "off";
              i.setAttribute("aria-hidden", "true");
              i.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px;opacity:0";
            }
            f.appendChild(i);
          }
          if (hidden) i.value = value;
        };
        add("sg_hp", "", false);
        if (!canStore()) return;
        add("sg_vid", v);
        add("sg_sid", s);
        for (const k of CLICK_KEYS) if (clk[k]) add(k, clk[k]!);
      });
    };

    // ---------------- errors ----------------
    let errs = 0;
    addEventListener(
      "error",
      safe((ev: ErrorEvent) => {
        if (!ev.message || errs++ >= 5) return;
        track("js_error", { m: ev.message.slice(0, 200), f: (ev.filename || "").slice(0, 200), l: ev.lineno || 0 });
      }),
    );

    // ---------------- web vitals (LCP, INP, CLS) ----------------
    const vit: { lcp?: number; cls: number; inp?: number } = { cls: 0 };
    const observe = (type: string, cb: (e: PerformanceEntry & Record<string, unknown>) => void, opts: Record<string, unknown> = {}) => {
      try {
        new PerformanceObserver((l) => l.getEntries().forEach((e) => cb(e as PerformanceEntry & Record<string, unknown>))).observe({ type, buffered: true, ...opts } as PerformanceObserverInit);
      } catch {
        /* unsupported */
      }
    };
    observe("largest-contentful-paint", (e) => (vit.lcp = Math.round(e.startTime)));
    observe("layout-shift", (e) => {
      if (!e.hadRecentInput) vit.cls += Number(e.value) || 0;
    });
    observe(
      "event",
      (e) => {
        if (e.interactionId) vit.inp = Math.max(vit.inp || 0, Math.round(e.duration));
      },
      { durationThreshold: 40 },
    );
    let vitalsSent = false;

    // ---------------- engaged time + heartbeat ----------------
    let engaged = 0;
    let lastActive = now();
    let lastTick = now();
    for (const t of ["mousemove", "keydown", "scroll", "touchstart", "click"]) addEventListener(t, () => (lastActive = now()), { passive: true, capture: true });
    setInterval(
      safe(() => {
        const t = now();
        if (d.visibilityState === "visible" && t - lastActive < 15_000) engaged += t - lastTick;
        lastTick = t;
      }),
      5000,
    );
    const heartbeat = () => {
      if (engaged < 1000) return;
      track("heartbeat", { eng: Math.round(engaged) });
      engaged = 0;
    };
    setInterval(safe(heartbeat), 5 * 60_000);

    // ---------------- leaving the page ----------------
    const leave = safe(() => {
      formsSeen.forEach(([f, st]) => {
        if (!st.submitted && st.last && !(st as { exitSent?: boolean }).exitSent) {
          (st as { exitSent?: boolean }).exitSent = true;
          track("form_field_exit", { f: fid(f), fl: st.last });
        }
      });
      if (!vitalsSent && (vit.lcp || vit.inp || vit.cls)) {
        vitalsSent = true;
        track("web_vital", { lcp: vit.lcp, inp: vit.inp, cls: Math.round(vit.cls * 1000) / 1000, ms: now() - lastPageTs });
      }
      heartbeat();
      flush();
    });
    addEventListener("pagehide", leave);
    d.addEventListener("visibilitychange", () => d.visibilityState === "hidden" && leave());

    // ---------------- Quebec banner (only when no consent tool answered) ----------------
    const banner = () => {
      if (override || consent() !== "d" || !cfg.q || d.getElementById("sg-consent")) return;
      const fr = /^fr/i.test(navigator.language);
      const b = d.createElement("div");
      b.id = "sg-consent";
      b.setAttribute("role", "dialog");
      b.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;max-width:520px;margin:0 auto;background:#fff;color:#111;border:1px solid #ddd;border-radius:10px;padding:14px 16px;font:14px/1.4 system-ui,sans-serif;box-shadow:0 4px 20px rgba(0,0,0,.12);display:flex;gap:10px;align-items:center;flex-wrap:wrap";
      const txt = d.createElement("span");
      txt.style.flex = "1 1 240px";
      txt.textContent = fr ? "Ce site utilise des témoins pour mesurer les visites. Acceptez-vous?" : "This site uses cookies to measure visits. Do you accept?";
      b.appendChild(txt);
      const btn = (label: string, val: Consent, primary: boolean) => {
        const x = d.createElement("button");
        x.type = "button";
        x.textContent = label;
        x.style.cssText = `padding:8px 14px;border-radius:8px;border:1px solid #111;cursor:pointer;font:inherit;${primary ? "background:#111;color:#fff" : "background:#fff;color:#111"}`;
        x.onclick = safe(() => {
          setConsent(val);
          b.remove();
        });
        b.appendChild(x);
      };
      btn(fr ? "Refuser" : "Decline", "d", false);
      btn(fr ? "Accepter" : "Accept", "g", true);
      d.body.appendChild(b);
    };
    const setConsent = (val: Consent) => {
      override = val;
      ls.set("sg_consent", val);
      if (val === "g") decorateForms();
    };

    // ---------------- public API: window.sigmere ----------------
    const run = safe((c: Cmd) => {
      const [name, a, b] = c as [string, unknown, unknown];
      if (name === "track" && typeof a === "string") track("custom", { n: a.slice(0, 100), ...(b && typeof b === "object" ? (b as object) : {}) });
      else if (name === "consent") setConsent(a === "granted" || a === "g" ? "g" : "d");
      else if (name === "booking") track("booking_confirm", b && typeof b === "object" ? (b as Record<string, unknown>) : undefined);
    });
    const pending = Array.isArray(w.sigmere) ? w.sigmere : [];
    w.sigmere = { push: run, track: (n: string, p?: object) => run(["track", n, p]) } as Win["sigmere"];
    pending.forEach(run);

    // ---------------- config (Quebec flag, cross-domains) ----------------
    const onReady = safe(() => {
      cfgReady = true;
      decorateForms();
      if (d.body) banner();
      else addEventListener("DOMContentLoaded", safe(banner));
    });
    fetch(`${BASE}/f/${KEY}.json`, { credentials: "omit" })
      .then((r) => (r.ok ? r.json() : {}))
      .then((j: typeof cfg) => {
        cfg = j || {};
      })
      .catch(() => {
        /* no config: defaults */
      })
      .finally(onReady);
    // Forms added later (popups, page builders)
    setTimeout(safe(decorateForms), 2500);
    // CMP updates
    for (const ev of ["OneTrustGroupsUpdated", "CookiebotOnAccept", "CookiebotOnDecline", "cookieyes_consent_update"]) addEventListener(ev, safe(decorateForms));
  })();
})();
