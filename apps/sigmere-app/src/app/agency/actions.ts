"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { supabaseServer } from "@hntn/core/supabase/server";
import { normaliseWhiteLabel } from "@hntn/sigmere/integration";
import { normaliseDomain } from "@/lib/domain";

export type Result = { ok: boolean; message: string; href?: string } | null;

/** All of these run as the signed-in user: the database functions check who may do what. */
const why = (m: string) => (/not allowed|not an agency admin|only the business owner/.test(m) ? "You don't have the rights for that." : /no owner of its own/.test(m) ? "This client has no owner of its own yet. Invite one first, so the data isn't left with nobody." : "Something went wrong. Try again.");

export async function createAgency(_: Result, form: FormData): Promise<Result> {
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, message: "Add the agency's name." };
  const db = await supabaseServer();
  const { data, error } = await db.rpc("create_workspace", { p_name: name, p_kind: "agency" });
  if (error || !data) return { ok: false, message: why(error?.message ?? "") };
  redirect(`/agency/${data}`);
}

export async function addClient(agency: string, _: Result, form: FormData): Promise<Result> {
  const name = String(form.get("name") ?? "").trim();
  const domain = normaliseDomain(String(form.get("website") ?? ""));
  if (!name) return { ok: false, message: "Add the client's business name." };
  if (!domain) return { ok: false, message: "That doesn't look like a website address. Try something like clinic.ca" };
  const db = await supabaseServer();
  const { data, error } = await db.rpc("create_client", { p_agency: agency, p_name: name, p_domain: domain });
  if (error || !data) return { ok: false, message: why(error?.message ?? "") };
  revalidatePath(`/agency/${agency}`);
  return { ok: true, message: `Added ${domain}. Next: install its tag.`, href: `/start/${data}/install` };
}

export async function attachWorkspace(agency: string, _: Result, form: FormData): Promise<Result> {
  const ws = String(form.get("workspace") ?? "");
  const db = await supabaseServer();
  const { error } = await db.rpc("attach_to_agency", { p_ws: ws, p_agency: agency });
  if (error) return { ok: false, message: why(error.message) };
  revalidatePath(`/agency/${agency}`);
  return { ok: true, message: "Added to this agency. You keep ownership; the agency's team can now see and work on it." };
}

export async function letGo(agency: string, ws: string): Promise<Result> {
  const db = await supabaseServer();
  const { error } = await db.rpc("detach_from_agency", { p_ws: ws });
  if (error) return { ok: false, message: why(error.message) };
  revalidatePath(`/agency/${agency}`);
  return { ok: true, message: "Removed from the agency. Its own owner keeps everything." };
}

export async function saveWhiteLabel(agency: string, _: Result, form: FormData): Promise<Result> {
  const r = normaliseWhiteLabel({
    enabled: form.get("enabled") === "on",
    name: form.get("name"),
    product_names: { tag: form.get("tag"), ai: form.get("ai"), app: form.get("app") },
    logo_url: form.get("logo_url"),
    colors: { accent: form.get("accent") },
    tag_domain: form.get("tag_domain"),
  });
  if (!r.ok) return { ok: false, message: r.error };
  const db = await supabaseServer();
  const { error } = await db.rpc("set_white_label", { p_agency: agency, p_config: r.value });
  if (error) return { ok: false, message: why(error.message) };
  revalidatePath(`/agency/${agency}`, "layout");
  return { ok: true, message: r.value.enabled ? "Saved. Your clients now see your names and logo." : "Saved. White-label is off, so everyone still sees Sigmere." };
}
