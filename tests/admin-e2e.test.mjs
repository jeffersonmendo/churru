import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(
  new URL("../scripts/test-admin.mjs", import.meta.url),
);
function run(env) {
  const clean = { ...process.env };
  delete clean.CHURRU_E2E_PROJECT_ID;
  delete clean.CHURRU_E2E_WORKDIR;
  return spawnSync(process.execPath, [script], {
    env: { ...clean, ...env },
    encoding: "utf8",
    timeout: 10000,
  });
}
test("browser test refuses the default working environment before creating fixtures", () => {
  const result = run({});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Run npm run test:admin:e2e/);
});
test("browser test refuses a working project even if test environment variables are supplied", () => {
  const result = run({
    CHURRU_E2E_PROJECT_ID: "churru",
    CHURRU_E2E_WORKDIR: process.cwd(),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Run npm run test:admin:e2e/);
});
test("browser test verifies the actual project config, not just the environment label", () => {
  const workdir = mkdtempSync(join(tmpdir(), "churru-e2e-guard-"));
  try {
    mkdirSync(join(workdir, "supabase"));
    writeFileSync(
      join(workdir, "supabase/config.toml"),
      'project_id = "churru"\n',
    );
    const result = run({
      CHURRU_E2E_PROJECT_ID: "churru-e2e-123456abcdef",
      CHURRU_E2E_WORKDIR: workdir,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /does not match the isolated Supabase project/);
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
});
