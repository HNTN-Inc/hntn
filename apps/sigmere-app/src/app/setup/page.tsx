import { Logo } from "@hntn/sigmere-ui";

export const dynamic = "force-dynamic";

const REQUIRED = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"];
/** Optional integrations: shown as set / not set so setup can be checked without reading any value. */
const OPTIONAL = [
  "GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_LOGIN_CUSTOMER_ID", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET",
  "RESEND_API_KEY", "SIGMERE_EMAIL_FROM", "SIGMERE_INBOX_DOMAIN", "RESEND_WEBHOOK_SECRET", "GOOGLE_PLACES_API_KEY", "ANTHROPIC_API_KEY",
];

/** Shown when the app is deployed without its Supabase settings. Names only, never values. */
export default function Setup() {
  const missing = REQUIRED.filter((n) => !process.env[n]);
  return (
    <main className="mx-auto max-w-lg p-8">
      <Logo />
      <h1 className="mt-8 text-2xl font-semibold">{missing.length ? "Sigmere isn’t connected to its database yet" : "Setup status"}</h1>
      {missing.length ? (
        <>
          <p className="mt-2 text-sg-ink-2">These settings are missing on this deployment:</p>
          <ul className="mt-3 list-disc pl-6 font-mono text-sm">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </>
      ) : (
        <p className="mt-2 text-sg-ink-2">The database settings are all present.</p>
      )}
      <h2 className="mt-8 font-semibold">Integrations</h2>
      <ul className="mt-2 font-mono text-sm">
        {OPTIONAL.map((n) => <li key={n}>{process.env[n] ? "✓ set" : "· not set"} {n}</li>)}
      </ul>
    </main>
  );
}
