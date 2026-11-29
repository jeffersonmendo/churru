-- Test-only catalog replacement, never production data. The entire block is atomic.
-- SQL suites roll it back; concurrency tests use a disposable database.
-- No CASCADE: any historical references reject the fixture and roll back all changes.
do $fixture$ begin
delete from churru_private.combo_options;
delete from churru_private.combo_groups;
delete from churru_private.combo_consumables;
delete from churru_private.combos;
delete from churru_private.stock;
delete from churru_private.products;
delete from churru_private.categories;
-- Deterministic test-only identities. Never run this fixture on production.
-- Development/catalog defaults only. No invented sauce flavors, costs, tax rate,
-- business location, hours, stock, bank account or administrator credentials.
insert into churru_private.categories(id,slug,name,sort_order) values
 ('10000000-0000-0000-0000-000000000001','churros','Churros',1),
 ('10000000-0000-0000-0000-000000000002','drinks','Drinks',2),
 ('10000000-0000-0000-0000-000000000003','sauces','Sauces',3),
 ('10000000-0000-0000-0000-000000000004','packaging','Packaging',4)
 on conflict(id) do nothing;
insert into churru_private.products(id,category_id,sku,name,supplement_cents,sort_order) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','CH-CHEESE','Cheese churro',0,1),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','CH-HAM-CHEESE','Ham and cheese churro',0,2),
 ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','CH-GUAVA-CHEESE','Guava and cheese churro',0,3),
 ('20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000002','DR-COKE','Coca-Cola',0,4),
 ('20000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000002','DR-SPRITE','Sprite',0,5),
 ('20000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000002','DR-FANTA','Fanta Orange',0,6),
 ('20000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000002','DR-MALTIN','Maltín Polar',300,7),
 ('20000000-0000-0000-0000-000000000008','10000000-0000-0000-0000-000000000004','PK-THERMAL','Thermal bag',0,8),
 ('20000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000004','PK-KRAFT','Kraft bag',0,9),
 ('20000000-0000-0000-0000-000000000010','10000000-0000-0000-0000-000000000004','PK-CUP','Sauce container',0,10),
 ('20000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000004','PK-NAPKIN','Napkin',0,11),
 ('20000000-0000-0000-0000-000000000012','10000000-0000-0000-0000-000000000004','PK-LABEL','Label',0,12)
 on conflict(id) do nothing;
insert into churru_private.stock(product_id) select id from churru_private.products on conflict do nothing;
insert into churru_private.combos(id,slug,name,description,base_price_cents,active)
 values('30000000-0000-0000-0000-000000000001','churru-combo','Churru Combo','Two churros, two sauces and one drink.',1500,false) on conflict(id) do nothing;
insert into churru_private.combo_groups(id,combo_id,name,quantity,allow_repeats,sort_order) values
 ('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Churros',2,true,1),
 ('40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001','Drink',1,true,2),
 ('40000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000001','Sauces',2,true,3)
 on conflict(id) do nothing;
insert into churru_private.combo_options(group_id,product_id)
 select '40000000-0000-0000-0000-000000000001',id from churru_private.products where sku like 'CH-%' on conflict do nothing;
insert into churru_private.combo_options(group_id,product_id)
 select '40000000-0000-0000-0000-000000000002',id from churru_private.products where sku like 'DR-%' on conflict do nothing;
-- Sauce options and actual packaging quantities must be configured before activation.

end $fixture$;
