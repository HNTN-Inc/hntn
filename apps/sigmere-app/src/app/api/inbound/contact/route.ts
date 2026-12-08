import { NextResponse, type NextRequest } from "next/server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { sendEmail } from "@/lib/loop/asks";

export const dynamic = "force-dynamic";

const SITE = process.env.SIGMERE_WEB_URL || "https://sigmere.com";
const TOPICS = new Set(["general", "agency", "support", "privacy"]);
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Allowed: sigmere.com and its Vercel previews. */
function fromSigmere(req: NextRequest) {
  const o = req.headers.get("origin") ?? req.headers.get("referer") ?? "";
  try {
    const h = new URL(o).hostname;
    return h === "sigmere.com" || h.endsWith(".sigmere.com") || (h.endsWith(".vercel.app") && h.startsWith("sigmere-web")) || h === "localhost";
  } catch {
    return false;
  }
}

/**
 * The sigmere.com contact form posts here (a plain HTML form, no scripts). Saved, then emailed to
 * SIGMERE_CONTACT_TO when it's set. Bots: a hidden field and a minimum fill time; quiet success either way.
 */
export async function POST(req: NextRequest) {
  const back = (q: string) => NextResponse.redirect(`${SITE}/contact?${q}`, 303);
  if (!fromSigmere(req)) return back("error=1");
  const f = await req.formData().catch(() => null);
  if (!f) return back("error=1");
  const v = (k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);
  const name = v("name", 120), email = v("email", 200), company = v("company", 200), message = v("message", 4000);
  const topic = TOPICS.has(v("topic", 20)) ? v("topic", 20) : "general";
  const started = Number(v("t", 20));
  if (v("website", 200) || !Number.isFinite(started) || Date.now() - started < 3000) return back("sent=1"); // bot: pretend it worked
  if (!name || !EMAIL.test(email) || !message) return back(`error=missing&topic=${topic}`);

  const admin = supabaseAdmin();
  const { count } = await admin.from("contact_messages").select("id", { count: "exact", head: true }).eq("email", email).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
  if ((count ?? 0) >= 3) return back("sent=1");
  const { data: row, error } = await admin.from("contact_messages").insert({ name, email, company: company || null, topic, message }).select("id").single();
  if (error || !row) return back(`error=1&topic=${topic}`);

  const to = process.env.SIGMERE_CONTACT_TO;
  if (to && process.env.RESEND_API_KEY) {
    try {
      await sendEmail(to, {
        subject: `Sigmere contact (${topic}): ${name}`,
        text: `${name} <${email}>${company ? ` · ${company}` : ""}\nTopic: ${topic}\n\n${message}`,
        html: `<p><b>${esc(name)}</b> &lt;${esc(email)}&gt;${company ? ` · ${esc(company)}` : ""}<br>Topic: ${esc(topic)}</p><p style="white-space:pre-wrap">${esc(message)}</p>`,
      });
      await admin.from("contact_messages").update({ emailed: true }).eq("id", row.id);
    } catch (e) {
      console.error("contact email", (e as Error).message);
    }
  }
  return back("sent=1");
}
