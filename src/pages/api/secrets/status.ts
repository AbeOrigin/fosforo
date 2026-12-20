import type { APIRoute } from "astro";
import { ID_RE, error, json, rpc } from "../../../lib/api";

// Always on the server: without this, Astro prerenders the route and the request arrives without body or headers.
export const prerender = false;

const GONE = () => error(410, "gone", "The secret does not exist, has expired or was already read.");

// POST /api/secrets/status { id } → 200 { reads_left, expires_at } | 410 (§4.2, §7).
// The ID goes in the body, never in the URL (D1).
export const POST: APIRoute = async ({ request }) => {
  let id: unknown;
  try {
    ({ id } = await request.json());
  } catch {
    return error(400, "bad_request", "The body must be JSON with { id }.");
  }
  if (typeof id !== "string") return error(400, "bad_request", "Missing id.");
  // A malformed ID cannot exist: 410 without touching the database, same as a missing one.
  if (!ID_RE.test(id)) return GONE();

  let res: Response;
  try {
    res = await rpc("secret_status", { p_id: id });
  } catch {
    return error(503, "unavailable", "The backend is not responding.");
  }
  if (res.status === 410) return GONE();
  if (!res.ok) return error(503, "unavailable", "The backend is not responding.");

  const [row] = (await res.json()) as { reads_left: number; expires_at: string }[];
  if (!row) return GONE();
  return json(200, row);
};
