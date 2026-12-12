// officina-lock: password personale OCR/Avanzamento di Schedaofficina.
// La password la imposta una sola volta Graziano dal programma (mai in chat);
// nel database resta solo l'hash PBKDF2 in private.app_secrets, mai il valore.
// Gli altri utenti vedono solo lo sblocco e non possono crearla/cambiarla.
import postgres from "https://deno.land/x/postgresjs@v3.4.5/mod.js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

const enc = new TextEncoder();
function b64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}
function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function derive(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 120000;
  const hash = await derive(password, salt, iterations);
  return `pbkdf2$${iterations}$${b64(salt)}$${b64(hash)}`;
}

async function verifyPassword(password: string, stored: string) {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = parseInt(parts[1], 10);
  const expected = unb64(parts[3]);
  const actual = await derive(password, unb64(parts[2]), iterations);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Metodo non valido" }, 405);

  const auth = req.headers.get("Authorization") || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: auth, apikey: anonKey },
  });
  if (!userRes.ok) return json({ error: "Sessione non valida" }, 401);
  const user = await userRes.json();
  if (!user?.id) return json({ error: "Sessione non valida" }, 401);

  let body: { action?: string; password?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "Richiesta non valida" }, 400);
  }
  const action = body.action || "status";

  const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1 });
  try {
    const rows = await sql`
      select secret_key, secret_hash from private.app_secrets
      where secret_key in ('ocr_avanzamento_password', 'ocr_avanzamento_owner')`;
    const map = new Map(rows.map((r) => [r.secret_key, r.secret_hash]));
    const stored = map.get("ocr_avanzamento_password");

    if (action === "status") {
      return json({ configured: Boolean(stored) });
    }

    if (action === "setup") {
      if (stored) return json({ error: "Password già impostata" }, 409);
      const password = String(body.password || "");
      if (password.length < 4) {
        return json({ error: "Password troppo corta" }, 400);
      }
      const hash = await hashPassword(password);
      const inserted = await sql`
        insert into private.app_secrets (secret_key, secret_hash)
        values ('ocr_avanzamento_password', ${hash})
        on conflict (secret_key) do nothing
        returning secret_key`;
      if (!inserted.length) {
        return json({ error: "Password già impostata" }, 409);
      }
      await sql`
        insert into private.app_secrets (secret_key, secret_hash)
        values ('ocr_avanzamento_owner', ${user.id})
        on conflict (secret_key) do nothing`;
      return json({ configured: true, unlocked: true });
    }

    if (action === "unlock") {
      if (!stored) return json({ configured: false }, 409);
      const ok = await verifyPassword(String(body.password || ""), stored);
      if (!ok) {
        await new Promise((r) => setTimeout(r, 800));
        return json({ error: "Password errata" }, 401);
      }
      return json({ configured: true, unlocked: true });
    }

    return json({ error: "Azione non valida" }, 400);
  } catch (e) {
    return json({ error: "Errore interno" }, 500);
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
});
