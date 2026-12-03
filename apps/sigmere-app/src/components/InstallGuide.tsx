"use client";
import { useState } from "react";

const GUIDES: { key: string; label: string; steps: string[] }[] = [
  { key: "WordPress", label: "WordPress", steps: ["Install the free “WPCode” (Insert Headers and Footers) plugin.", "Code Snippets → Header & Footer → paste the line into Header.", "Save. It’s on every page."] },
  { key: "Wix", label: "Wix", steps: ["Settings → Advanced → Custom code → Add custom code.", "Paste the line, name it “Sigmere”, choose All pages and Head.", "Apply, then Publish your site."] },
  { key: "Squarespace", label: "Squarespace", steps: ["Settings → Advanced → Code injection.", "Paste the line into Header.", "Save."] },
  { key: "Shopify", label: "Shopify", steps: ["Online Store → Themes → ⋯ → Edit code.", "Open layout/theme.liquid and paste the line just before </head>.", "Save."] },
  { key: "GoHighLevel", label: "GoHighLevel", steps: ["Sites → your funnel or website → Settings.", "Tracking code → Header code: paste the line.", "Save, and repeat for each funnel."] },
  { key: "GTM", label: "Google Tag Manager", steps: ["Tags → New → Custom HTML. Paste the line.", "Trigger: All Pages (Initialization – All Pages is best).", "Save, then Submit → Publish."] },
  { key: "Other", label: "Other / developer", steps: ["Paste the line inside <head> on every page, once.", "It loads in the background and never slows the page.", "Your site’s consent tool is respected automatically."] },
];

export function InstallGuide({ snippet, domain, platform }: { snippet: string; domain: string; platform?: string | null }) {
  const initial = GUIDES.find((g) => g.key === platform)?.key ?? "WordPress";
  const [tab, setTab] = useState(initial);
  const [copied, setCopied] = useState(false);
  const guide = GUIDES.find((g) => g.key === tab)!;
  const mail = `mailto:?subject=${encodeURIComponent(`Please add this line to ${domain}`)}&body=${encodeURIComponent(
    `Hi,\n\nCould you add this one line inside <head> on every page of ${domain}? It loads in the background (async) and respects the site's cookie consent.\n\n${snippet}\n\nGoogle Tag Manager works too: Custom HTML tag, trigger All Pages.\n\nThanks!`,
  )}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-stretch gap-2">
        <code className="min-w-0 flex-1 break-all rounded-control border border-sg-line bg-sg-line-soft px-3 py-2 font-mono text-sm">{snippet}</code>
        <button
          type="button"
          className="min-h-11 rounded-button border border-sg-ink bg-sg-surface px-4 text-sm font-medium text-sg-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-sg-signal"
          onClick={() =>
            navigator.clipboard.writeText(snippet).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            })
          }
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      <div>
        <div role="tablist" aria-label="Where your site is built" className="flex flex-wrap gap-1">
          {GUIDES.map((g) => (
            <button
              key={g.key}
              role="tab"
              type="button"
              aria-selected={tab === g.key}
              onClick={() => setTab(g.key)}
              className={`min-h-11 rounded-control px-3 text-sm ${tab === g.key ? "bg-sg-signal-tint font-semibold text-sg-signal-deep" : "text-sg-ink-2 hover:bg-sg-line-soft"}`}
            >
              {g.label}
              {g.key === platform && <span className="ml-1 text-xs font-normal text-sg-muted">(your site)</span>}
            </button>
          ))}
        </div>
        <ol role="tabpanel" className="mt-3 list-decimal space-y-1 pl-5 text-sg-ink-2">
          {guide.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </div>

      <p className="text-sm text-sg-ink-2">
        Someone else looks after your site? <a className="text-sg-signal-deep underline underline-offset-4" href={mail}>Email this to my developer</a>
      </p>
    </div>
  );
}
