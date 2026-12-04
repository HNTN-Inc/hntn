import { apiJson } from "@/lib/api/http";
import { EVENTS, SCOPES } from "@hntn/sigmere/integration";

export const dynamic = "force-dynamic";

/** Index: what's here. Full reference: docs/API.md. */
export function GET() {
  return apiJson({
    name: "Sigmere API",
    version: "v1",
    docs: "https://github.com/HNTN-Inc/hntn/blob/main/docs/API.md",
    auth: "Authorization: Bearer <API key or Connect token>",
    scopes: SCOPES,
    endpoints: [
      "GET /api/v1/workspaces",
      "GET /api/v1/sites",
      "GET /api/v1/sites/{site_id}",
      "GET /api/v1/sites/{site_id}/leads",
      "GET /api/v1/sites/{site_id}/sources",
      "GET /api/v1/sites/{site_id}/scorecard",
      "POST /api/v1/outcomes",
      "POST /api/v1/clients",
      "POST /api/v1/oauth/token",
      "POST /api/v1/oauth/revoke",
    ],
    webhook_events: EVENTS,
  });
}
