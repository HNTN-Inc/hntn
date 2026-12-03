import { createServerClient, type CookieOptions } from "@supabase/ssr";

type CookieToSet = { name: string; value: string; options: CookieOptions };
import { cookies } from "next/headers";
import { publicSupabaseEnv } from "../env";

/** Server Components / Route Handlers / Server Actions. Runs as the signed-in user, so RLS applies. */
export async function supabaseServer() {
  const { url, anonKey } = publicSupabaseEnv();
  const store = await cookies();
  return createServerClient(url, anonKey, {
    db: { schema: "sigmere" },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list: CookieToSet[]) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called from a Server Component: middleware refreshes the session instead.
        }
      },
    },
  });
}
