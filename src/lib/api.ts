// Respuestas de la API: siempre JSON y `Cache-Control: no-store` (§7).

export function json(status: number, body: unknown): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export function error(status: number, code: string, message: string): Response {
  return json(status, { error: { code, message } });
}

// IDs de 128 bits en base64url sin relleno: 22 caracteres (§5, phase0-findings §0.4).
export const ID_RE = /^[A-Za-z0-9_-]{22}$/;

// Llama a una función SQL por la Data API con el rol anon.
// ponytail: fetch directo en vez del SDK; createClientFromEnv lee las mismas dos variables.
export async function rpc(fn: string, args: Record<string, unknown>): Promise<Response> {
  const url = process.env.AMPLIFY_BACKEND_URL;
  const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Faltan AMPLIFY_BACKEND_URL o AMPLIFY_BACKEND_PUBLISHABLE_KEY");
  return fetch(`${url}/rest/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: key, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
}
