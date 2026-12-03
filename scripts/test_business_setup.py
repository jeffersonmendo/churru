#!/usr/bin/env python3
"""Test production bootstrap/history and shared RPC rules in disposable local DBs.

No business records are written to the working database. Supabase CLI applies the
actual migration files and records their history; pg_cron/Storage/Realtime policies are covered by the
full-stack suite instead of faking those managed services in this domain-only DB.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlparse, urlunparse
import json
import re
import shutil
import subprocess
import uuid

ROOT = Path(__file__).resolve().parents[1]
CONTAINER = "supabase_db_churru"
DATABASE = "churru_setup_" + uuid.uuid4().hex[:12]
OWNER = "a0000000-0000-0000-0000-000000000001"
OUTSIDER = "a0000000-0000-0000-0000-000000000002"
INITIAL = ROOT / "supabase/migrations/20261128130000_initialize_business.sql"
VERSION = INITIAL.name.split("_")[0]
CORE_VERSION = "20261128125000"
HOURS = ROOT / "supabase/migrations/20261128160000_initialize_business_hours.sql"
SPANISH_MESSAGES = ROOT / "supabase/migrations/20261129182000_spanish_message_defaults.sql"
ORIGINAL_MESSAGES = {
    item["event"]: item["body"]
    for item in json.loads(re.search(r"\$json\$(.*?)\$json\$", INITIAL.read_text(), re.S)[1])["messages"]
}
EXPECTED_HOURS = [
    {"weekday": day, "opens_at": start, "closes_at": end}
    for day in [0, 1, 3, 4, 5, 6]
    for start, end in [("07:00:00", "10:00:00"), ("15:00:00", "18:00:00")]
]


def sql(statement, database=DATABASE, check=True):
    result = subprocess.run(
        ["docker", "exec", "-i", CONTAINER, "psql", "-X", "-U", "postgres", "-d", database,
         "-v", "ON_ERROR_STOP=1", "-Atq"],
        input=statement, text=True, capture_output=True, timeout=90,
    )
    if check and result.returncode:
        raise RuntimeError(result.stderr)
    return result


def snapshot():
    return json.loads(sql("""select jsonb_build_object(
      'business',(select to_jsonb(s) from churru_private.business_settings s),
      'hours',(select coalesce(jsonb_agg(to_jsonb(h) order by weekday,opens_at),'[]') from churru_private.business_hours h),
      'exceptions',(select coalesce(jsonb_agg(to_jsonb(e) order by local_date),'[]') from churru_private.schedule_exceptions e),
      'payments',(select jsonb_agg(to_jsonb(p) order by code) from churru_private.payment_methods p),
      'products',(select coalesce(jsonb_agg(to_jsonb(p) order by sku),'[]') from churru_private.products p),
      'combos',(select coalesce(jsonb_agg(to_jsonb(c) order by slug),'[]') from churru_private.combos c),
      'stock',(select coalesce(jsonb_agg(to_jsonb(s) order by product_id),'[]') from churru_private.stock s),
      'audits',(select count(*) from churru_private.audit_log),
      'commands',(select count(*) from churru_private.commands),
      'movements',(select count(*) from churru_private.inventory_movements),
      'templates',(select jsonb_agg(to_jsonb(t) order by event_type) from churru_private.message_templates t));""").stdout)


def expect_failure(statement, message):
    before = snapshot()
    result = sql(statement, check=False)
    assert result.returncode and message in result.stderr, result.stderr
    assert snapshot() == before, "A rejected command leaked partial writes"


def staff_rpc(statement):
    return f"""begin; set local role authenticated;
      set local request.jwt.claims='{{"role":"authenticated","sub":"{OWNER}"}}';
      {statement} commit;"""


def provision_test_owner():
    sql(f"""insert into auth.users(id) values ('{OWNER}'),('{OUTSIDER}');
      insert into churru_private.admin_members(user_id,role) values ('{OWNER}','owner');""")


def run():
    state = json.loads(subprocess.run(
        ["supabase", "status", "--output", "json"], check=True, text=True, capture_output=True,
    ).stdout)
    parsed = urlparse(state["DB_URL"])
    assert parsed.hostname in ("localhost", "127.0.0.1", "::1"), "Refusing a non-local database"
    database_url = urlunparse(parsed._replace(path="/" + DATABASE))
    created = False
    with TemporaryDirectory(prefix="churru-setup-") as directory:
        workdir = Path(directory)
        migration_dir = workdir / "supabase/migrations"
        migration_dir.mkdir(parents=True)
        (workdir / "supabase/config.toml").write_text('project_id = "churru-setup-test"\n[db]\nmajor_version = 17\n')

        def migrate():
            result = subprocess.run(
                ["supabase", "migration", "up", "--workdir", directory, "--db-url", database_url],
                text=True, capture_output=True, timeout=120,
            )
            if result.returncode:
                raise RuntimeError(result.stderr.replace(database_url, "[LOCAL_TEST_DATABASE]"))

        def initialize(through=None):
            sql(f'create database "{DATABASE}" template template0;', "postgres")
            sql("create schema auth; create table auth.users(id uuid primary key); create schema extensions;")
            for file in migration_dir.glob("*.sql"):
                file.unlink()
            for migration in sorted((ROOT / "supabase/migrations").glob("*.sql")):
                if migration.name.endswith(("_scheduler.sql", "_product_images.sql", "_brand_images.sql", "_staff_realtime.sql")):
                    continue
                if through is None or migration.name.split("_")[0] <= through:
                    shutil.copy(migration, migration_dir / migration.name)
            migrate()

        def drop():
            sql(f'drop database if exists "{DATABASE}" with (force);', "postgres")

        try:
            created = True
            initialize()
            initial = snapshot()
            assert len(initial["products"]) == 14 and len(initial["combos"]) == 1, initial
            assert initial["business"]["operating_mode"] == "closed" and initial["business"]["launch_ready"] is False
            assert initial["business"]["timezone"] == "America/Los_Angeles"
            assert [{key: h[key] for key in ("weekday", "opens_at", "closes_at")} for h in initial["hours"]] == EXPECTED_HOURS
            menu = json.loads(sql("begin; set local role anon; select api.get_menu(); commit;").stdout)
            assert menu["hours"] == initial["hours"] and menu["business"]["status"] == "closed"
            assert all(not p["active"] for p in initial["products"])
            assert all(s["on_hand"] == s["reserved"] == s["committed"] == 0 for s in initial["stock"])
            assert initial["movements"] == initial["commands"] == 0
            assert len(initial["templates"]) == 18 and all(t["enabled"] for t in initial["templates"])
            assert all("{order_number}" in t["body"] and "{tracking_url}" in t["body"] for t in initial["templates"])
            for template in initial["templates"]:
                original = ORIGINAL_MESSAGES[template["event_type"]]
                assert template["body"] != original
                assert sorted(re.findall(r"\{[^{}]+\}", template["body"])) == sorted(re.findall(r"\{[^{}]+\}", original))
            spanish_templates = {t["event_type"]: t["body"] for t in initial["templates"]}
            assert spanish_templates["received"] == "Recibimos tu pedido {order_number}. Total: {total}. Sigue su estado aquí: {tracking_url}"
            assert "No vuelvas a transferir" in spanish_templates["payment_declared"]
            assert "cancelar no significa que ya se haya enviado un reembolso" in spanish_templates["cancelled"]
            assert initial["business"]["public_content"]["headline"]
            assert "50%" in initial["business"]["public_content"]["cancellation_policy"]
            assert sql("select (select count(*) from auth.users)+(select count(*) from churru_private.admin_members);").stdout.strip() == "0"
            assert sql(f"select count(*) from supabase_migrations.schema_migrations where version='{VERSION}';").stdout.strip() == "1"
            assert sql("select count(*) from churru_private.audit_log where actor_id is not null or actor_role<>'migration';").stdout.strip() == "0"
            # Seed is a no-op, including when explicitly executed after migration.
            sql((ROOT / "supabase/seed.sql").read_text())
            assert snapshot() == initial
            print("PASS: initial_migration_populates_real_catalog_before_auth_without_stock_or_fake_admin")
            print("PASS: initial_transactional_messages_are_spanish_with_original_placeholders_and_payment_safety")

            for role in ["anon", "authenticated", "service_role"]:
                for call in ["api.admin_get_configuration()", "churru_private.configure_business('{}')", "churru_private.save_product(null,'{}')"]:
                    expect_failure(f"begin; set local role {role}; select {call}; commit;", "permission")
            provision_test_owner()
            expect_failure(f"""begin; set local role authenticated;
              set local request.jwt.claims='{{"role":"authenticated","sub":"{OUTSIDER}"}}';
              select api.admin_configure_business('stranger-settings','{{"name":"Wrong"}}'); commit;""", "Staff permission required")
            print("PASS: private_domain_commands_and_admin_rpcs_remain_inaccessible_to_unauthorized_callers")

            config = json.loads(sql(staff_rpc("select api.admin_get_configuration();")).stdout)
            assert sorted(config["hours"], key=lambda h: (h["weekday"], h["opens_at"])) == initial["hours"]
            catalog = {p["sku"]: p for p in config["products"]}
            combo = config["combos"][0]
            assert config["business"]["tax_rate_bps"] == 2000 and config["business"]["tax_inclusive"] is True
            assert {p["code"] for p in config["payment_methods"] if p["enabled"]} == {"cash", "zelle"}
            zelle = next(p for p in config["payment_methods"] if p["code"] == "zelle")
            assert zelle["recipient"] == "Jefferson Lopez" and zelle["identifier"] == "+14157145953"
            assert config["business"]["pickup_instructions"] == "836 King Dr, Daly City, CA 94015."
            assert {sku for sku in catalog if sku.startswith("SA-")} == {"SA-GUASACACA", "SA-ROSADA", "SA-CORN"}
            assert {sku: catalog[sku]["unit_cost_cents"] for sku in catalog if sku.startswith("PK-")} == {
                "PK-THERMAL": 11, "PK-KRAFT": 22, "PK-CUP": 4, "PK-NAPKIN": 2,
            }
            by_id = {p["id"]: p["sku"] for p in config["products"]}
            assert {by_id[c["product_id"]]: c["quantity"] for c in combo["consumables"]} == {
                "PK-THERMAL": 1, "PK-KRAFT": 1, "PK-CUP": 2,
            }
            assert [g["quantity"] for g in sorted(combo["groups"], key=lambda g: g["sort_order"])] == [2, 1, 2]
            print("PASS: confirmed_catalog_payments_address_and_packaging_consumption_are_initialized")

            expect_failure(staff_rpc("select api.admin_configure_business('invalid-settings','{\"unknown\":1}');"), "Unknown configuration field")
            expect_failure(staff_rpc("select api.admin_configure_payment('invalid-payment','zelle',true,null,null,'');"), "violates check constraint")
            expect_failure(staff_rpc("select api.admin_save_product('invalid-product',null,'{\"bad_field\":1}');"), "Unknown product field")
            expect_failure(staff_rpc(f"select api.admin_adjust_inventory('invalid-stock','{catalog['CH-CHEESE']['id']}',-1,'restock');"), "Invalid inventory adjustment")
            expect_failure(staff_rpc("select api.admin_save_combo('invalid-combo',null,'{}','[]');"), "Invalid combo configuration")
            assert "require_staff" in sql("select pg_get_functiondef('api.admin_save_product(text,uuid,jsonb)'::regprocedure);").stdout
            request = "select api.admin_save_category('same-ui-category',null,'ui-category','UI category');"
            first_result = sql(staff_rpc(request)).stdout.strip()
            before_retry = snapshot()
            assert sql(staff_rpc(request)).stdout.strip() == first_result
            assert snapshot() == before_retry
            expect_failure(staff_rpc(request.replace("'UI category'", "'Changed category'")), "Idempotency key reused with different request")
            print("PASS: ui_rpc_wrappers_retain_authorization_validation_idempotency_and_atomic_failures")

            for sku, product in catalog.items():
                sql(staff_rpc(f"select api.admin_save_product('activate-{sku}','{product['id']}', '{{\"active\":true}}');"))
            sql(staff_rpc(f"""select api.admin_save_combo('activate-combo','{combo['id']}',
              '{{"active":true}}','{json.dumps(combo['groups'])}','{json.dumps(combo['consumables'])}');"""))
            groups = {g["name"]: g for g in combo["groups"]}
            for drink, total, tax in [("DR-COKE", 1500, 250), ("DR-MALTIN", 1800, 300)]:
                items = [{"combo_id": combo["id"], "quantity": 1, "selections": [
                    {"group_id": groups["Churros"]["id"], "product_id": catalog["CH-CHEESE"]["id"], "quantity": 2},
                    {"group_id": groups["Drink"]["id"], "product_id": catalog[drink]["id"], "quantity": 1},
                    {"group_id": groups["Sauces"]["id"], "product_id": catalog["SA-GUASACACA"]["id"], "quantity": 2},
                ]}]
                quote = json.loads(sql(f"begin; set local role anon; select api.quote_cart('{json.dumps(items)}'); commit;").stdout)
                assert quote["total_cents"] == total and quote["tax_cents"] == tax, quote
                assert quote["subtotal_cents"] + quote["tax_cents"] == total
            print("PASS: actual_public_quote_rpc_keeps_15_and_18_dollar_final_totals_with_tax_included")

            cheese = catalog["CH-CHEESE"]["id"]
            sql(staff_rpc(f"""select api.admin_adjust_inventory('first-stock','{cheese}',20,'restock');
              select api.admin_adjust_inventory('first-stock','{cheese}',20,'restock');
              select api.admin_adjust_inventory('later-waste','{cheese}',-3,'waste');
              select api.admin_save_product('later-product','{cheese}','{{"name":"Later owner product","unit_cost_cents":125}}');
              select api.admin_configure_business('later-settings','{{"name":"Later owner business"}}');"""))
            edited = snapshot()
            assert next(s for s in edited["stock"] if s["product_id"] == cheese)["on_hand"] == 17
            (migration_dir / "20991231235959_upgrade_probe.sql").write_text("select 1;\n")
            migrate()
            migrate()
            assert snapshot() == edited
            assert sql("select count(*) from supabase_migrations.schema_migrations where version='20991231235959';").stdout.strip() == "1"
            sql(staff_rpc("select api.admin_set_message_template('owner-template-edit','ready','Owner message {order_number} {tracking_url}');"))
            edited = snapshot()
            # Even manual re-execution cannot overwrite operator data or restock.
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(sql, [INITIAL.read_text(), INITIAL.read_text()]))
            assert snapshot() == edited
            print("PASS: later_migrations_and_repeated_upgrades_do_not_reinitialize_or_overwrite_business_data")

            drop()
            initialize(through=CORE_VERSION)
            empty = snapshot()
            # Exercise the shipped bootstrap with one invalid operator input: the
            # business mutation and its audit happen first, yet must both roll back.
            source = INITIAL.read_text()
            invalid = source.replace('"identifier": "+14157145953"', '"identifier": null')
            assert invalid != source
            expect_failure(invalid, "violates check constraint")
            assert snapshot() == empty
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(sql, [source, source]))
            assert len(snapshot()["products"]) == 14
            assert sql("select count(*) from churru_private.audit_log where operation='initialize_business';").stdout.strip() == "1"
            shutil.copy(INITIAL, migration_dir / INITIAL.name)
            migrate()
            assert sql(f"select count(*) from supabase_migrations.schema_migrations where version='{VERSION}';").stdout.strip() == "1"
            print("PASS: failed_bootstrap_rolls_back_and_concurrent_first_runs_create_only_one_catalog")

            drop()
            initialize(through=CORE_VERSION)
            provision_test_owner()
            sql(staff_rpc("select api.admin_save_category('existing-category',null,'owner-category','Owner category');"))
            existing = snapshot()
            shutil.copy(INITIAL, migration_dir / INITIAL.name)
            migrate()
            assert snapshot() == existing
            assert sql("select count(*) from churru_private.categories where slug='owner-category';").stdout.strip() == "1"
            print("PASS: upgrading_an_existing_operator_configured_database_preserves_it_instead_of_loading_defaults")

            drop()
            initialize(through="20261128150000")
            before_hours = snapshot()
            assert before_hours["hours"] == []
            hours_source = HOURS.read_text()
            invalid_hours = hours_source.replace("time '18:00'", "time '14:00'")
            assert invalid_hours != hours_source
            expect_failure(invalid_hours, "violates check constraint")
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(sql, [hours_source, hours_source]))
            after_hours = snapshot()
            assert [{key: h[key] for key in ("weekday", "opens_at", "closes_at")} for h in after_hours["hours"]] == EXPECTED_HOURS
            assert after_hours["audits"] == before_hours["audits"] + 1
            assert {k: v for k, v in after_hours.items() if k not in ("hours", "audits")} == {
                k: v for k, v in before_hours.items() if k not in ("hours", "audits")
            }
            shutil.copy(HOURS, migration_dir / HOURS.name)
            migrate()
            migrate()
            assert snapshot() == after_hours
            assert sql("select count(*) from supabase_migrations.schema_migrations where version='20261128160000';").stdout.strip() == "1"
            provision_test_owner()
            sql(staff_rpc("select api.admin_set_hours('clear-published-hours','[]','[]');"))
            cleared = snapshot()
            sql(hours_source)
            assert snapshot() == cleared and cleared["hours"] == []
            print("PASS: confirmed_hours_backfill_is_atomic_concurrent_replay_safe_and_does_not_reopen_or_restock")

            for operator_setup in [
                staff_rpc("""select api.admin_set_hours('custom-hours',
                  '[{"weekday":2,"opens_at":"09:00","closes_at":"12:00"}]','[]');"""),
                staff_rpc("select api.admin_set_hours('intentionally-empty-hours','[]','[]');"),
                "insert into churru_private.business_hours(weekday,opens_at,closes_at) values(2,'09:00','12:00');",
                "insert into churru_private.schedule_exceptions(local_date,closed,reason) values('2026-12-25',true,'Holiday');",
            ]:
                drop()
                initialize(through="20261128150000")
                provision_test_owner()
                sql(operator_setup)
                operator_schedule = snapshot()
                shutil.copy(HOURS, migration_dir / HOURS.name)
                migrate()
                assert snapshot() == operator_schedule
            print("PASS: hours_upgrade_preserves_custom_weekdays_intentional_empty_schedule_and_date_exceptions")

            drop()
            initialize(through="20261129181000")
            provision_test_owner()
            sql(staff_rpc("select api.admin_set_message_template('custom-ready','ready','Custom pickup message {order_number} {tracking_url}');"))
            sql("update churru_private.message_templates set enabled=false where event_type='received'; delete from churru_private.message_templates where event_type='packing';")
            before_spanish = snapshot()
            source = SPANISH_MESSAGES.read_text()
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(sql, [source, source]))
            after_spanish = snapshot()
            assert {k: v for k, v in after_spanish.items() if k not in ("templates", "audits")} == {
                k: v for k, v in before_spanish.items() if k not in ("templates", "audits")
            }
            before_by_event = {t["event_type"]: t for t in before_spanish["templates"]}
            after_by_event = {t["event_type"]: t for t in after_spanish["templates"]}
            assert "packing" not in after_by_event
            assert after_by_event["ready"] == before_by_event["ready"]
            assert after_spanish["audits"] == before_spanish["audits"] + 16
            for event, template in after_by_event.items():
                if event != "ready":
                    assert template["body"] == spanish_templates[event]
                    assert template["enabled"] == before_by_event[event]["enabled"]
            assert after_by_event["received"]["enabled"] is False
            sql(source)
            shutil.copy(SPANISH_MESSAGES, migration_dir / SPANISH_MESSAGES.name)
            migrate()
            migrate()
            assert snapshot() == after_spanish
            print("PASS: spanish_defaults_upgrade_is_concurrent_replay_safe_and_preserves_custom_disabled_and_deleted_templates")
        finally:
            if created:
                drop()


if __name__ == "__main__":
    run()
