import type { APIRoute } from "astro";
import { error, json, rpc } from "../../../lib/api";

// Siempre en el servidor: sin esto, Astro la prerenderiza y el request llega sin body ni headers.
export const prerender = false;

// POST /api/secrets { ciphertext, iv, reads, ttl } → 201 { id } (§7).
// Modo anónimo sin PoW ni rate limit todavía (Fases 3 y 5). Topes de la §4.1.
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_CT = Math.ceil(((16384 + 16) * 4) / 3) + 4; // 16 KB de texto + tag de GCM, en base64
const TTLS = new Set([600, 3600, 86400]);

export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return error(400, "bad_request", "El body tiene que ser JSON.");
  }
  const { ciphertext, iv, reads, ttl } = body;
  if (typeof ciphertext !== "string" || !B64.test(ciphertext) || ciphertext.length > MAX_CT)
    return error(422, "invalid_ciphertext", "ciphertext tiene que ser base64 de hasta 16 KB.");
  if (typeof iv !== "string" || !B64.test(iv) || iv.length !== 16)
    return error(422, "invalid_iv", "iv tiene que ser base64 de 12 bytes.");
  if (!Number.isInteger(reads) || (reads as number) < 1 || (reads as number) > 5)
    return error(422, "invalid_reads", "reads va de 1 a 5.");
  if (!TTLS.has(ttl as number))
    return error(422, "invalid_ttl", "ttl tiene que ser 600, 3600 u 86400 segundos.");

  let res: Response;
  try {
    res = await rpc("create_secret", { p_ciphertext: ciphertext, p_iv: iv, p_reads: reads, p_ttl_seconds: ttl });
  } catch {
    return error(503, "unavailable", "El backend no responde.");
  }
  if (!res.ok) return error(503, "unavailable", "El backend no responde.");
  return json(201, { id: await res.json() });
};
