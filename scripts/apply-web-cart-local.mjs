// Apply only this additive migration to the existing local instance; never reset it.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const migration = readFileSync(new URL("../supabase/migrations/20261210100000_web_cart_handoff.sql",import.meta.url),"utf8");
const run = (sql) => execFileSync("docker",["exec","-i","supabase_db_churru","psql","-X","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-Atq"],{input:sql,encoding:"utf8"});
if(run("select exists(select 1 from supabase_migrations.schema_migrations where version='20261210100000');").trim() === "t") {
  console.log("Web cart migration is already applied locally.");
} else {
  const escaped = migration.replace(/'/g,"''");
  run(`begin; ${migration}\ninsert into supabase_migrations.schema_migrations(version,name,statements) values('20261210100000','web_cart_handoff',array['${escaped}']); notify pgrst,'reload schema'; commit;`);
  console.log("Applied web cart migration locally. No stock, business settings or existing orders were changed.");
}
