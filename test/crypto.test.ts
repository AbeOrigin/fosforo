import { test } from "node:test";
import assert from "node:assert/strict";
import { decrypt, encrypt, parseFragment } from "../src/lib/crypto.ts";

test("ida y vuelta, con acentos y emoji", async () => {
  const text = "DB_PASSWORD=Ol0-l1Ix#29 · ñandú ¿sí? 🔥";
  const s = await encrypt(text);
  assert.equal(await decrypt(s, s.key), text);
});

test("IV y clave distintos en cada llamada", async () => {
  const a = await encrypt("x");
  const b = await encrypt("x");
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.key, b.key);
  assert.notEqual(a.ciphertext, b.ciphertext);
});

test("un ciphertext alterado falla", async () => {
  const s = await encrypt("hola");
  const bytes = Uint8Array.from(atob(s.ciphertext), (c) => c.charCodeAt(0));
  bytes[0] ^= 1;
  const tampered = btoa(String.fromCharCode(...bytes));
  await assert.rejects(decrypt({ ciphertext: tampered, iv: s.iv }, s.key));
});

test("otra clave falla", async () => {
  const a = await encrypt("hola");
  const b = await encrypt("hola");
  await assert.rejects(decrypt(a, b.key));
});

test("la clave mide 43 caracteres base64url y entra en el fragmento", async () => {
  const s = await encrypt("x");
  assert.match(s.key, /^[A-Za-z0-9_-]{43}$/);
  const id = "AAAAAAAAAAAAAAAAAAAAAA";
  assert.deepEqual(parseFragment(`#${id}.${s.key}`), { id, key: s.key });
  assert.equal(parseFragment(`#${id}`), null);
  assert.equal(parseFragment(""), null);
});
