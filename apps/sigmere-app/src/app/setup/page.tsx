import { Logo } from "@hntn/sigmere-ui";

export const dynamic = "force-dynamic";

const REQUIRED = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"];

/** Shown when the app is deployed without its Supabase settings. Names only, never values. */
export default function Setup() {
  const missing = REQUIRED.filter((n) => !process.env[n]);
  return (
    <main className="mx-auto max-w-lg p-8">
      <Logo />
      <h1 className="mt-8 text-2xl font-semibold">Sigmere isn’t connected to its database yet</h1>
      {missing.length ? (
        <>
          <p className="mt-2 text-sg-ink-2">These settings are missing on this deployment:</p>
          <ul className="mt-3 list-disc pl-6 font-mono text-sm">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </>
      ) : (
        <p className="mt-2 text-sg-ink-2">All settings are present. Reload to continue.</p>
      )}
    </main>
  );
}
