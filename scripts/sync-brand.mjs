// Copies the brand kit's logo/icons/social files into an app's public/brand folder.
// Usage (from an app dir): node ../../scripts/sync-brand.mjs
import { cpSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const kit = resolve(root, "packages/sigmere-brand");
const out = resolve(process.cwd(), "public/brand");
mkdirSync(out, { recursive: true });
for (const dir of ["logo", "icons", "social"]) cpSync(resolve(kit, dir), resolve(out, dir), { recursive: true });
