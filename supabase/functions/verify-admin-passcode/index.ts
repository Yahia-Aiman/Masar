// Masar Phase 0 — Optional Legacy scrypt Admin Passcode Verifier (Supabase Edge Function Scaffold)
//
// Status:
// - Live Masar Mobile / Web authentication uses Supabase Google OAuth + Postgres RLS
//   (`public.is_super_admin()` / `public.has_batch_admin_scope()`). No `scrypt` runs in the browser
//   and no `password_hash` is stored in Supabase client-readable tables.
// - Legacy `scrypt` (N=16384, r=8, p=1, dklen=32) currently runs ONLY in the local desktop Python
//   server (`app/catalog_engine.py`, `app/masar_server.py` on 127.0.0.1).
// - Deploy this Edge Function ONLY if a future remote admin flow requires verifying a legacy
//   `scrypt$<salt_hex>$<hash_hex>` passcode server-side. Configure `MASAR_ADMIN_SCRYPT_HASH`
//   and `MASAR_ADMIN_USERNAME` as Supabase Edge Function Secrets (NEVER in client code).

import { scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT_RE = /^scrypt\$([0-9a-fA-F]{16,64})\$([0-9a-fA-F]{64})$/;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 };
const DUMMY_HASH =
  "scrypt$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000";

function safeEqualText(a: string, b: string): boolean {
  const ab = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

function verifyScrypt(passcode: string, storedHash: string): boolean {
  const match = SCRYPT_RE.exec((storedHash || "").trim());
  if (!match) return false;
  const [, saltHex, expectedHex] = match;
  const derived = scryptSync(passcode, saltHex, 32, SCRYPT_PARAMS);
  const expected = Buffer.from(expectedHex, "hex");
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
  }

  let body: { username?: string; passcode?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const submittedUser = String(body.username || "").trim().toLowerCase();
  const submittedPass = String(body.passcode || "");
  if (!submittedPass || submittedPass.length < 4) {
    return Response.json({ ok: false, error: "Invalid credentials" }, { status: 401 });
  }

  const expectedUser = (Deno.env.get("MASAR_ADMIN_USERNAME") || "").trim().toLowerCase();
  const storedHash = (Deno.env.get("MASAR_ADMIN_SCRYPT_HASH") || "").trim();

  // Constant-time checks + dummy scrypt execution when username/hash is absent
  const userOk = expectedUser ? safeEqualText(submittedUser, expectedUser) : true;
  const targetHash = userOk && storedHash ? storedHash : DUMMY_HASH;
  const passOk = verifyScrypt(submittedPass, targetHash);

  if (!storedHash || !userOk || !passOk) {
    return Response.json({ ok: false, error: "Invalid credentials" }, { status: 401 });
  }

  // Never return storedHash, salt, or secrets to the client
  return Response.json({ ok: true, verified: true });
});
