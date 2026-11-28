#!/usr/bin/env python3
"""Exercise real parallel PostgreSQL transactions in a disposable local database.

Uses only the Python standard library and the existing local Supabase container.
Never connects to a remote service; never resets the developer's database.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import subprocess
import uuid

ROOT = Path(__file__).resolve().parents[1]
CONTAINER = "supabase_db_churru"
DATABASE = "churru_concurrency_" + uuid.uuid4().hex[:12]


def sql(statement, database=DATABASE, check=True):
    result = subprocess.run(
        ["docker", "exec", "-i", CONTAINER, "psql", "-X", "-U", "postgres", "-d", database,
         "-v", "ON_ERROR_STOP=1", "-Atq"],
        input=statement, text=True, capture_output=True, timeout=90,
    )
    if check and result.returncode:
        raise RuntimeError(result.stderr)
    return result


ITEMS = json.dumps([{
    "combo_id": "30000000-0000-0000-0000-000000000001", "quantity": 1,
    "selections": [
        {"group_id": "40000000-0000-0000-0000-000000000001", "product_id": "20000000-0000-0000-0000-000000000001", "quantity": 2},
        {"group_id": "40000000-0000-0000-0000-000000000002", "product_id": "20000000-0000-0000-0000-000000000004", "quantity": 1},
        {"group_id": "40000000-0000-0000-0000-000000000003", "product_id": "20000000-0000-0000-0000-000000000099", "quantity": 2},
    ],
}])


def checkout(key, phone, token):
    # The winner keeps its locks for a moment to force a genuinely overlapping
    # request, rather than relying on scheduler luck for the race.
    return sql(f"""
      begin;
      set local role service_role;
      set local request.jwt.claims = '{{"role":"service_role"}}';
      select api.bot_create_order('{key}','{phone}','{ITEMS}'::jsonb,
        api.quote_cart('{ITEMS}'::jsonb)->>'fingerprint','cash','{token}');
      select pg_sleep(0.4);
      commit;
    """, check=False)


def stock_snapshot():
    return json.loads(sql("""select jsonb_build_object('orders',(select count(*) from churru_private.orders),
      'churros',(select jsonb_build_object('on_hand',on_hand,'reserved',reserved,'available',available)
        from churru_private.stock where product_id='20000000-0000-0000-0000-000000000001'),
      'movements',(select count(*) from churru_private.inventory_movements where kind='reserve'));""").stdout)


def run():
    created = False
    try:
        sql(f'create database "{DATABASE}" template template0;', "postgres")
        created = True
        sql("create schema auth; create table auth.users(id uuid primary key); create schema extensions;")
        for migration in sorted((ROOT / "supabase/migrations").glob("*.sql")):
            # pg_cron runs only in its configured database (postgres), where the
            # normal migration suite tests it. This database tests row locks.
            if migration.name.endswith("_scheduler.sql"):
                continue
            sql(migration.read_text())
        sql((ROOT / "supabase/seed.sql").read_text())
        sql("""
          update churru_private.business_settings set launch_ready=true,tax_rate_bps=0,operating_mode='open',max_wait_minutes=480;
          insert into churru_private.business_hours(weekday,opens_at,closes_at) select d,'00:00','23:59:59.999999' from generate_series(0,6) d;
          update churru_private.combos set active=true;
          update churru_private.payment_methods set enabled=true where code='cash';
          insert into churru_private.products(id,category_id,sku,name) values
            ('20000000-0000-0000-0000-000000000099','10000000-0000-0000-0000-000000000003','TEST-SAUCE','Test sauce');
          insert into churru_private.combo_options(group_id,product_id) values
            ('40000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000099');
          insert into churru_private.stock(product_id,on_hand) values('20000000-0000-0000-0000-000000000099',2);
          update churru_private.stock set on_hand=2 where product_id='20000000-0000-0000-0000-000000000001';
          update churru_private.stock set on_hand=1 where product_id='20000000-0000-0000-0000-000000000004';
          set role service_role;
          set request.jwt.claims = '{"role":"service_role"}';
          select api.bot_receive_message('race-message-001','+15550000001',now());
          select api.bot_receive_message('race-message-002','+15550000002',now());
        """)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda args: checkout(*args), [
                ("last-unit-race-001", "+15550000001", "a" * 43),
                ("last-unit-race-002", "+15550000002", "b" * 43),
            ]))
        assert sum(r.returncode == 0 for r in results) == 1, [r.stderr for r in results]
        assert any("Insufficient inventory" in r.stderr for r in results), [r.stderr for r in results]
        snapshot = stock_snapshot()
        assert snapshot == {"orders": 1, "churros": {"on_hand": 2, "reserved": 2, "available": 0}, "movements": 3}, snapshot
        print("PASS: two customers racing for the last combo produce one order and one complete reservation")
        # This cleanup affects only this script's disposable database.
        sql("""truncate churru_private.orders cascade;
          update churru_private.stock set reserved=0,committed=0;
        """)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: checkout("same-key-race-001", "+15550000001", "c" * 43), range(2)))
        assert all(r.returncode == 0 for r in results), [r.stderr for r in results]
        payloads = [json.loads(next(line for line in r.stdout.splitlines() if line.startswith("{"))) for r in results]
        assert payloads[0] == payloads[1], payloads
        assert stock_snapshot()["orders"] == 1, stock_snapshot()
        assert stock_snapshot()["movements"] == 3, stock_snapshot()
        print("PASS: concurrent retries with one idempotency key return one order without double reservation")
    finally:
        if created:
            sql(f'drop database "{DATABASE}" with (force);', "postgres")
            print("Disposable concurrency database removed")


if __name__ == "__main__":
    run()
