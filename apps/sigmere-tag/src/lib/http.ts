/** CORS for any origin: the tag runs on customer sites. Validation of site_key + origin happens per request (Phase 1). */
export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};
export const SITE_KEY = /^[a-f0-9]{32}$/;
export const options = () => new Response(null, { status: 204, headers: CORS });
