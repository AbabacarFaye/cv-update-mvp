import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import postgres from "postgres";

// Only local Supabase and synthetic accounts. Never loads deployment secrets.
const require = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
);
const { createClient } = require("@supabase/supabase-js");
const { createServerClient } = require("@supabase/ssr");
const status = spawnSync(
  "node_modules/.bin/supabase",
  ["status", "-o", "json"],
  {
    encoding: "utf8",
  },
);
assert.equal(status.status, 0, "Supabase local doit être démarré.");
const config = JSON.parse(status.stdout);
assert.equal(config.API_URL, "http://127.0.0.1:54321");
assert.equal(
  config.DB_URL,
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
);
const admin = createClient(config.API_URL, config.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const db = postgres(config.DB_URL, {
  max: 4,
  connect_timeout: 5,
  onnotice: () => {},
});
const accounts = [];
let child;
let relay;
let fault = null;
let passed = 0;
const pass = (label) => console.log(`OK ${++passed}: ${label}`);
const user = (owner, run) =>
  db.begin(async (tx) => {
    await tx`set local role authenticated`;
    await tx`select set_config('request.jwt.claim.sub',${owner},true)`;
    return run(tx);
  });
const read = (owner) =>
  user(
    owner,
    async (tx) =>
      (await tx`select public.read_workspace_profile() as value`)[0].value,
  );
const write = (owner, locale) =>
  user(
    owner,
    async (tx) =>
      (await tx`select public.set_workspace_locale(${locale}) as value`)[0]
        .value,
  );
async function device(account, expired = false) {
  const jar = new Map();
  const client = createServerClient(config.API_URL, config.ANON_KEY, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (values) =>
        values.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email: account.email,
    password: account.password,
  });
  assert.ok(!error, "Connexion synthétique locale impossible.");
  if (expired) {
    const name = [...jar.keys()][0].replace(/\.\d+$/, "");
    const session = {
      ...data.session,
      expires_at: 1,
      refresh_token: randomUUID(),
    };
    jar.clear();
    jar.set(
      name,
      `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
    );
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}
try {
  for (let i = 0; i < 3; i++) {
    const email = `workspace-${randomUUID()}@example.invalid`;
    const password = randomUUID();
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    assert.ok(
      !error && data.user,
      "Création du compte synthétique impossible.",
    );
    accounts.push({ id: data.user.id, email, password });
  }
  const [a, b, missing] = accounts;
  await db`insert into public.profiles(user_id) values(${a.id}),(${b.id})`;
  assert.deepEqual(await read(a.id), { status: "active", locale: "fr" });
  assert.deepEqual(await write(a.id, "en"), { status: "active", locale: "en" });
  assert.deepEqual(await read(b.id), { status: "active", locale: "fr" });
  const [before] =
    await db`select updated_at from public.profiles where user_id=${a.id}`;
  await write(a.id, "en");
  const [after] =
    await db`select updated_at from public.profiles where user_id=${a.id}`;
  assert.equal(after.updated_at.getTime(), before.updated_at.getTime());
  pass(
    "langue initiale, écriture, isolement et écriture identique sans modification (AC-1, AC-2, AC-5)",
  );

  for (const locale of ["es", "", null]) {
    await assert.rejects(write(a.id, locale), /invalid_locale/);
    assert.equal((await read(a.id)).locale, "en");
  }
  await assert.rejects(
    db.begin(async (tx) => {
      await tx`set local role anon`;
      await tx`select public.set_workspace_locale('fr')`;
    }),
    /permission denied/,
  );
  await assert.rejects(
    user("", (tx) => tx`select public.read_workspace_profile()`),
    /authentication_required/,
  );
  pass("langues invalides et appels anonymes refusés (AC-5)");

  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await read(missing.id), { status: "missing" });
    assert.deepEqual(await write(missing.id, "en"), { status: "missing" });
  }
  assert.equal(
    (await db`select 1 from public.profiles where user_id=${missing.id}`)
      .length,
    0,
  );
  assert.equal(
    (
      await db`select 1 from public.wallets where user_id in (${a.id},${b.id},${missing.id})`
    ).length,
    0,
  );
  pass(
    "lecture et reprise sans création de profil, de portefeuille ou de crédit (AC-4)",
  );

  const server = createServer();
  await new Promise((resolve, reject) =>
    server.listen(0, "127.0.0.1", resolve).once("error", reject),
  );
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  relay = createHttpServer(async (request, response) => {
    try {
      const path = request.url;
      const auth = path.startsWith("/auth/v1/");
      const rpc = path.startsWith("/rest/v1/rpc/");
      if (fault === "invalidSession" && auth) {
        response.writeHead(400, {
          "content-type": "application/json",
          "x-supabase-api-version": "2024-01-01",
        });
        response.end(
          '{"code":"refresh_token_not_found","message":"local_validation_expired_session"}',
        );
        return;
      }
      if (
        (fault === "auth" && auth) ||
        (fault === "read" && path.endsWith("/read_workspace_profile"))
      ) {
        response.writeHead(503, { "content-type": "application/json" });
        response.end('{"message":"local_validation_outage"}');
        return;
      }
      if (fault === "slow" && rpc) await delay(2000);
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const upstream = await fetch(`${config.API_URL}${path}`, {
        method: request.method,
        headers: {
          apikey: request.headers.apikey,
          authorization: request.headers.authorization,
          "content-type": "application/json",
        },
        ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
      });
      if (fault === "writeResponse" && path.endsWith("/set_workspace_locale")) {
        // The database committed, but the Web server receives no confirmation.
        await upstream.arrayBuffer();
        response.writeHead(503, { "content-type": "application/json" });
        response.end('{"message":"local_validation_response_lost"}');
        return;
      }
      response.writeHead(upstream.status, {
        "content-type":
          upstream.headers.get("content-type") ?? "application/json",
        ...(upstream.headers.has("x-supabase-api-version")
          ? {
              "x-supabase-api-version": upstream.headers.get(
                "x-supabase-api-version",
              ),
            }
          : {}),
      });
      response.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      response.writeHead(502);
      response.end();
    }
  });
  await new Promise((resolve) => relay.listen(0, "127.0.0.1", resolve));
  const supabaseOrigin = `http://127.0.0.1:${relay.address().port}`;
  child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      cwd: new URL("../apps/web/", import.meta.url),
      stdio: "ignore",
      env: {
        ...process.env,
        APP_ENV: "local",
        APP_ORIGIN: origin,
        FOUNDATION_DEMO_ENABLED: "true",
        SUPABASE_URL: supabaseOrigin,
        SUPABASE_PUBLISHABLE_KEY: config.ANON_KEY,
        R2_ENDPOINT: "https://example.r2.cloudflarestorage.com",
        R2_BUCKET: "example",
        R2_ACCESS_KEY_ID: "example",
        R2_SECRET_ACCESS_KEY: "example",
      },
    },
  );
  for (let i = 0; i < 60; i++) {
    assert.equal(child.exitCode, null, "Le serveur s’est arrêté.");
    try {
      if ((await fetch(`${origin}/api/health/live`)).ok) break;
    } catch {
      /* Startup only. */
    }
    await delay(100);
  }
  const html = async (cookie = "") => {
    const response = await fetch(`${origin}/espace`, { headers: { cookie } });
    assert.match(response.headers.get("cache-control"), /private.*no-store/);
    return response.text();
  };
  const a1 = await device(a),
    a2 = await device(a),
    b1 = await device(b);
  assert.match(await html(), /Connexion requise.*Sign in required/);
  assert.match(await html(a1), /<html lang="en">/);
  assert.match(await html(a1), /<title>My workspace \| CV à jour<\/title>/);
  assert.match(await html(b1), /<html lang="fr">/);
  assert.match(await html(b1), /Bienvenue dans votre espace CV à jour/);
  assert.match(
    await html(await device(missing)),
    /Votre espace n’est pas encore prêt/,
  );
  pass(
    "rendus HTTP français, anglais, anonyme et sans profil, sans cache partagé (AC-1, AC-4, AC-7)",
  );

  const manifest = JSON.parse(
    readFileSync(
      new URL(
        "../apps/web/.next/server/server-reference-manifest.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const actionId = (name) => {
    const entry = Object.entries(manifest.node).find(
      ([, value]) => value.exportedName === name,
    );
    assert.ok(entry, `Action ${name} absente du build.`);
    return entry[0];
  };
  const action = async (cookie, name, args) => {
    const response = await fetch(`${origin}/espace`, {
      method: "POST",
      headers: {
        cookie,
        origin,
        "next-action": actionId(name),
        "content-type": "text/plain;charset=UTF-8",
      },
      body: JSON.stringify(args),
    });
    assert.equal(response.status, 200);
    return response.text();
  };
  assert.match(await action(a1, "changeLocale", ["fr"]), /"locale":"fr"/);
  assert.match(await html(a2), /<html lang="fr">/);
  assert.match(await action(a2, "changeLocale", ["en"]), /"locale":"en"/);
  // Ignore a successful response, then retry the first device’s requested choice.
  await action(a1, "changeLocale", ["fr"]);
  assert.match(await html(a2), /<html lang="fr">/);
  await action(a2, "changeLocale", ["en"]);
  await action(a1, "changeLocale", ["fr"]);
  assert.equal((await read(a.id)).locale, "fr");
  assert.equal((await read(b.id)).locale, "fr");
  assert.match(
    await action(a1, "changeLocale", ["es"]),
    /"status":"temporary"/,
  );
  assert.equal((await read(a.id)).locale, "fr");
  pass(
    "actions réelles, deux appareils, réponse ignorée et dernière écriture confirmée (AC-2, AC-3, AC-5)",
  );

  for (const state of ["suspended", "deleting"]) {
    await db`update public.profiles set state=${state} where user_id=${a.id}`;
    assert.match(
      await action(a1, "changeLocale", ["en"]),
      /"status":"unavailable"/,
    );
    assert.match(await html(a1), /Espace indisponible/);
    assert.equal(
      (await db`select locale from public.profiles where user_id=${a.id}`)[0]
        .locale,
      "fr",
    );
  }
  await db`delete from public.profiles where user_id=${a.id}`;
  assert.match(await action(a1, "changeLocale", ["en"]), /"status":"missing"/);
  assert.match(await action(a1, "retryWorkspace", []), /"status":"missing"/);
  await db`insert into public.profiles(user_id,locale) values(${a.id},'en')`;
  assert.match(await action(a1, "retryWorkspace", []), /"locale":"en"/);
  assert.match(await action("", "changeLocale", ["en"]), /"status":"signIn"/);
  const expired = await device(a, true);
  assert.match(await html(expired), /Connexion requise/);
  assert.match(
    await action(expired, "changeLocale", ["fr"]),
    /"status":"signIn"/,
  );
  assert.equal((await read(a.id)).locale, "en");
  pass(
    "profil retiré ou inactif entre affichage et clic, reprise de lecture et session absente (AC-3, AC-4, AC-5)",
  );

  for (const failure of ["auth", "read"]) {
    fault = failure;
    assert.match(await html(a1), /Accès temporairement indisponible/);
    fault = null;
    assert.match(await action(a1, "retryWorkspace", []), /"locale":"en"/);
  }
  fault = "writeResponse";
  assert.match(
    await action(a1, "changeLocale", ["fr"]),
    /"status":"temporary"/,
  );
  assert.equal((await read(a.id)).locale, "fr");
  fault = null;
  assert.match(await html(a2), /<html lang="fr">/);
  await action(a2, "changeLocale", ["en"]);
  await action(a1, "changeLocale", ["fr"]);
  assert.equal((await read(a.id)).locale, "fr");
  pass(
    "pannes Auth et lecture avec reprise, écriture validée sans confirmation puis reprise (AC-2, AC-3, AC-4)",
  );

  fault = "invalidSession";
  assert.match(await html(a1), /Connexion requise/);
  assert.match(await action(a1, "changeLocale", ["en"]), /"status":"signIn"/);
  assert.equal((await read(a.id)).locale, "fr");
  fault = null;
  pass(
    "session invalidée confirmée par Auth, sans changement de langue (AC-4, AC-5)",
  );

  if (process.argv.includes("--check-loading")) {
    fault = "slow";
    const streaming = await fetch(`${origin}/espace`, {
      headers: {
        cookie: a1,
        "user-agent": "Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36",
      },
    });
    const reader = streaming.body.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    assert.ok(
      first.includes("Chargement") &&
        first.includes("Loading") &&
        first.includes('role="status"'),
      "AC-6 : le chargement bilingue n’est pas transmis avant la lecture du profil.",
    );
    while (!(await reader.read()).done) {
      /* Drain the final render. */
    }
    fault = null;
    pass(
      "chargement bilingue transmis avant la lecture du profil (AC-4, AC-6)",
    );
  } else {
    console.log(
      "AC-6 reste ouvert : --check-loading reproduit le chargement initial absent. Les contrôles au navigateur restent à réaliser.",
    );
  }
} finally {
  child?.kill("SIGTERM");
  relay?.closeAllConnections();
  if (relay) await new Promise((resolve) => relay.close(resolve));
  try {
    for (const account of accounts) {
      await db`delete from public.profiles where user_id=${account.id}`;
      const { error } = await admin.auth.admin.deleteUser(account.id);
      assert.ok(!error, "Nettoyage du compte synthétique impossible.");
    }
  } finally {
    await db.end();
  }
}
console.log(`${passed} groupes de validation de l’espace réussis.`);
