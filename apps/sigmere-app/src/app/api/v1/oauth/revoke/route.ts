import { apiError, apiJson, handler } from "@/lib/api/http";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { bearerToken, hashToken } from "@hntn/sigmere/integration";

export const dynamic = "force-dynamic";

/** A key or Connect token revokes itself (e.g. when the agency removes the client on its side). */
export const POST = handler("/api/v1/oauth/revoke", async (req: Request) => {
  const token = bearerToken(req.headers.get("authorization"));
  if (!token) return apiError(401, "unauthorized", "Send the token to revoke as the bearer.");
  const { data } = await supabaseAdmin().from("api_tokens").update({ revoked_at: new Date().toISOString() })
    .eq("token_sha256", await hashToken(token)).is("revoked_at", null).select("id");
  return apiJson({ revoked: (data ?? []).length > 0 });
});
