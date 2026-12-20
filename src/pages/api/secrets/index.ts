import type { APIRoute } from "astro";
import { error, json, rpc } from "../../../lib/api";

// Always on the server: without this, Astro prerenders the route and the request arrives without body or headers.
export const prerender = false;

// POST /api/secrets { ciphertext, iv, reads, ttl } → 201 { id } (§7).
// Anonymous mode, no PoW or rate limit yet (phases 3 and 5). Limits from §4.1.
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_CT = Math.ceil(((16384 + 16) * 4) / 3) + 4; // 16 KB de texto + tag de GCM, en base64
const TTLS = new Set([600, 3600, 86400]);

export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return error(400, "bad_request", "The body must be JSON.");
  }
  const { ciphertext, iv, reads, ttl } = body;
  if (typeof ciphertext !== "string" || !B64.test(ciphertext) || ciphertext.length > MAX_CT)
    return error(422, "invalid_ciphertext", "ciphertext must be base64, up to 16 KB.");
  if (typeof iv !== "string" || !B64.test(iv) || iv.length !== 16)
    return error(422, "invalid_iv", "iv must be 12 bytes in base64.");
  if (!Number.isInteger(reads) || (reads as number) < 1 || (reads as number) > 5)
    return error(422, "invalid_reads", "reads must be between 1 and 5.");
  if (!TTLS.has(ttl as number))
    return error(422, "invalid_ttl", "ttl must be 600, 3600 or 86400 seconds.");

  let res: Response;
  try {
    res = await rpc("create_secret", { p_ciphertext: ciphertext, p_iv: iv, p_reads: reads, p_ttl_seconds: ttl });
  } catch {
    return error(503, "unavailable", "The backend is not responding.");
  }
  if (!res.ok) return error(503, "unavailable", "The backend is not responding.");
  return json(201, { id: await res.json() });
};
