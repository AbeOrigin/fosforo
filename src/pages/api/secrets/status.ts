import type { APIRoute } from "astro";
import { ID_RE, error, json, rpc } from "../../../lib/api";

// Siempre en el servidor: sin esto, Astro la prerenderiza y el request llega sin body ni headers.
export const prerender = false;

const GONE = () => error(410, "gone", "El secreto no existe, venció o ya se leyó.");

// POST /api/secrets/status { id } → 200 { reads_left, expires_at } | 410 (§4.2, §7).
// El ID va en el body, nunca en la URL (D1).
export const POST: APIRoute = async ({ request }) => {
  let id: unknown;
  try {
    ({ id } = await request.json());
  } catch {
    return error(400, "bad_request", "El body tiene que ser JSON con { id }.");
  }
  if (typeof id !== "string") return error(400, "bad_request", "Falta id.");
  // Un ID mal formado no puede existir: 410 sin tocar la base, igual que uno inexistente.
  if (!ID_RE.test(id)) return GONE();

  let res: Response;
  try {
    res = await rpc("secret_status", { p_id: id });
  } catch {
    return error(503, "unavailable", "El backend no responde.");
  }
  if (res.status === 410) return GONE();
  if (!res.ok) return error(503, "unavailable", "El backend no responde.");

  const [row] = (await res.json()) as { reads_left: number; expires_at: string }[];
  if (!row) return GONE();
  return json(200, row);
};
