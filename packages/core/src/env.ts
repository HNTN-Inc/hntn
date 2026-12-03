/**
 * Env access with clear errors. Secrets are only read on the server.
 * If a required value is missing we throw with the variable NAME only (never a value).
 */
export class MissingEnvError extends Error {
  constructor(public readonly names: string[]) {
    super(`Missing environment variable(s): ${names.join(", ")}. Ask John for the value(s).`);
    this.name = "MissingEnvError";
  }
}

export function requireEnv<const K extends string>(...names: K[]): Record<K, string> {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) throw new MissingEnvError(missing);
  return Object.fromEntries(names.map((n) => [n, process.env[n] as string])) as Record<K, string>;
}

export function publicSupabaseEnv() {
  // NEXT_PUBLIC_* must be referenced literally so Next.js inlines them in the browser bundle.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const missing = [!url && "NEXT_PUBLIC_SUPABASE_URL", !anonKey && "NEXT_PUBLIC_SUPABASE_ANON_KEY"].filter(Boolean) as string[];
  if (missing.length) throw new MissingEnvError(missing);
  return { url: url as string, anonKey: anonKey as string };
}

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

/** Demo mode shows sample data labelled "Example". Never on in production unless explicitly set. */
export function isDemoMode(): boolean {
  return process.env.SIGMERE_DEMO_MODE === "1";
}
