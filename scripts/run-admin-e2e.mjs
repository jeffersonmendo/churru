// Own the complete test environment. Never point browser fixtures at a developer app/DB.
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const root = fileURLToPath(new URL("../", import.meta.url));
const suite = process.argv[2] ?? "admin";
if (
  ![
    "admin",
    "service",
    "realtime",
    "tracking",
    "pricing",
    "guided",
    "cards",
  ].includes(suite)
)
  throw new Error("Unknown isolated browser test suite.");
const projectId = `churru-e2e-${randomBytes(6).toString("hex")}`;
await mkdir(join(root, ".e2e"), { recursive: true });
const workdir = await mkdtemp(join(root, ".e2e", "run-"));
const appDir = join(workdir, "app");
const supabaseDir = join(workdir, "supabase");
let app;
let test;
let setup;
let stopping = false;
const allocatedPorts = new Set();

async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  if (allocatedPorts.has(port)) return freePort();
  allocatedPorts.add(port);
  return port;
}
async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 10000);
  await exited;
  clearTimeout(timer);
}
async function cleanup() {
  if (stopping) return;
  stopping = true;
  await stopChild(test);
  await stopChild(app);
  await stopChild(setup);
  // The random project ID is ours; --all is deliberately NEVER used.
  const stopped = spawnSync(
    "supabase",
    ["stop", "--project-id", projectId, "--no-backup"],
    { stdio: "inherit" },
  );
  if (stopped.status !== 0) {
    console.error(
      `Test cleanup failed. Run: supabase stop --project-id ${projectId} --no-backup`,
    );
    process.exitCode = 1;
  } else {
    await rm(workdir, { recursive: true, force: true });
  }
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    await cleanup();
    process.exit(signal === "SIGINT" ? 130 : 143);
  });
}
async function command(binary, args, options = {}) {
  setup = spawn(binary, args, { stdio: "inherit", ...options });
  const [code, signal] = await once(setup, "exit");
  if (code !== 0) throw new Error(`${binary} failed (${signal ?? code})`);
}

try {
  // Copy only application inputs, never .env files, build output, git or live DB state.
  await mkdir(appDir);
  for (const path of [
    "app",
    "components",
    "hooks",
    "lib",
    "bot",
    "i18n",
    "messages",
    "public",
    "proxy.ts",
    "instrumentation.ts",
    "tsconfig.json",
    "package.json",
    "package-lock.json",
  ]) {
    await cp(join(root, path), join(appDir, path), { recursive: true });
  }
  await symlink(
    join(root, "node_modules"),
    join(appDir, "node_modules"),
    "dir",
  );
  // The source config is shared, while .next, next-env.d.ts and TS config edits
  // belong to the disposable copy. The symlink target stays inside Turbopack's root.
  await writeFile(
    join(appDir, "next.config.ts"),
    `import config from "../../../next.config";
export default { ...config, turbopack: { ...config.turbopack, root: ${JSON.stringify(root)} } };
`,
  );
  await mkdir(supabaseDir);
  await cp(join(root, "supabase/migrations"), join(supabaseDir, "migrations"), {
    recursive: true,
  });
  await cp(join(root, "supabase/seed.sql"), join(supabaseDir, "seed.sql"));
  await cp(join(root, "supabase/tests"), join(supabaseDir, "tests"), {
    recursive: true,
  });
  const appPort = await freePort();
  // Next normalizes proxy rewrite URLs to localhost. Bind the same host so a
  // locale rewrite stays internal instead of re-entering proxy over HTTP.
  const origin = `http://localhost:${appPort}`;
  let config = await readFile(join(root, "supabase/config.toml"), "utf8");
  config = config.replace(/^project_id = .*$/m, `project_id = "${projectId}"`);
  // Allocate all configured ports, including URLs/redirects, away from working stacks.
  const ports = new Map();
  for (const match of config.matchAll(
    /^(?:port|shadow_port|smtp_port|pop3_port|inspector_port) = (\d+)/gm,
  )) {
    if (!ports.has(match[1])) ports.set(match[1], String(await freePort()));
  }
  config = config.replace(
    new RegExp(`\\b(${[...ports.keys()].join("|")})\\b`, "g"),
    (port) => ports.get(port),
  );
  config = config
    .replaceAll("http://127.0.0.1:3000", origin)
    .replaceAll("http://localhost:3000", origin);
  await writeFile(join(supabaseDir, "config.toml"), config);
  console.log(
    `Starting isolated browser test project ${projectId}. Your working stack is not used.`,
  );
  // CLI start prints local keys on stdout; keep those out of test logs.
  await command(
    "supabase",
    [
      "start",
      "--workdir",
      workdir,
      "--exclude",
      "studio,postgres-meta,imgproxy,edge-runtime,logflare,vector,supavisor",
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  // Tracking owns a bounded contract suite; other runners exercise all SQL tests.
  // Both paths use real migrations and rollback-only tests, never the working DB.
  const trackingTests = join(supabaseDir, "tracking-tests");
  if (suite === "tracking") {
    await mkdir(trackingTests);
    await cp(
      join(supabaseDir, "tests/012_customer_tracking.test.sql"),
      join(trackingTests, "012_customer_tracking.test.sql"),
    );
    await cp(
      join(supabaseDir, "tests/fixtures"),
      join(trackingTests, "fixtures"),
      { recursive: true },
    );
  }
  await command("supabase", [
    "test",
    "db",
    ...(suite === "tracking" ? [trackingTests] : []),
    "--workdir",
    workdir,
  ]);
  const state = JSON.parse(
    execFileSync(
      "supabase",
      ["status", "--workdir", workdir, "--output", "json"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ),
  );
  const env = {
    ...process.env,
    NEXT_PUBLIC_APP_URL: origin,
    NEXT_PUBLIC_SUPABASE_URL: state.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: state.ANON_KEY,
    CHURRU_E2E_WORKDIR: workdir,
    CHURRU_E2E_PROJECT_ID: projectId,
    ADMIN_TEST_URL: origin,
    WHATSAPP_NOTIFICATIONS_ENABLED: "false",
  };
  // Do not inherit privileged service credentials from a developer shell.
  delete env.SUPABASE_SECRET_KEY;
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  if (suite === "realtime") {
    await command(process.execPath, [join(root, "scripts/test-realtime.mjs")], {
      cwd: root,
      env,
    });
  } else {
    const next = resolve(root, "node_modules/next/dist/bin/next");
    // Exercise production navigation/cache semantics, not development/HMR invalidations.
    await command(process.execPath, [next, "build", appDir], {
      cwd: appDir,
      env,
    });
    app = spawn(
      process.execPath,
      [
        next,
        "start",
        appDir,
        "--hostname",
        "localhost",
        "--port",
        String(appPort),
      ],
      { cwd: appDir, env, stdio: "inherit" },
    );
    const deadline = Date.now() + 120000;
    while (true) {
      if (app.exitCode !== null || app.signalCode !== null)
        throw new Error("Isolated app exited before becoming ready");
      try {
        const response = await fetch(origin + "/login", {
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) break;
      } catch {
        /* Wait for the isolated app, never fall back to localhost:3000. */
      }
      if (Date.now() > deadline)
        throw new Error("Isolated app did not become ready in 120 seconds");
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    test = spawn(
      process.execPath,
      [
        join(
          root,
          suite === "cards"
            ? "scripts/test-order-cards.mjs"
            : suite === "guided"
              ? "scripts/test-guided-issues.mjs"
              : suite === "service"
                ? "scripts/test-service.mjs"
                : suite === "tracking"
                  ? "scripts/test-tracking.mjs"
                  : suite === "pricing"
                    ? "scripts/test-pricing.mjs"
                    : "scripts/test-admin.mjs",
        ),
      ],
      {
        cwd: root,
        env,
        stdio: "inherit",
      },
    );
    const [code] = await once(test, "exit");
    process.exitCode = code ?? 1;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await cleanup();
}
