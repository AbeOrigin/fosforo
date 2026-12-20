// Client-side encryption: AES-256-GCM with Web Crypto (spec §2).
// Fresh key and IV per secret. The key travels only in the URL fragment (base64url);
// the server receives ciphertext and IV in base64.

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
const toB64u = (b: Uint8Array) => toB64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s: string) => fromB64(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));

export interface Sealed { ciphertext: string; iv: string }

export async function encrypt(text: string): Promise<Sealed & { key: string }> {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text)));
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  return { ciphertext: toB64(ct), iv: toB64(iv), key: toB64u(raw) };
}

// Throws if the key does not match or the ciphertext was tampered with: GCM authenticates.
export async function decrypt({ ciphertext, iv }: Sealed, key: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", fromB64u(key), { name: "AES-GCM" }, false, ["decrypt"]);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, k, fromB64(ciphertext));
  return dec.decode(pt);
}

// Link: /s#<id>.<key>. Returns null if the fragment does not have both parts.
export function parseFragment(hash: string): { id: string; key: string } | null {
  const m = /^#?([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(hash);
  return m ? { id: m[1], key: m[2] } : null;
}
