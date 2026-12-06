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
 ('10000000-0000-0000-0000-000000000002','drinks','Bebidas',2),
 ('10000000-0000-0000-0000-000000000003','sauces','Salsas',3),
 ('10000000-0000-0000-0000-000000000004','packaging','Empaques',4)
 on conflict(id) do nothing;
insert into churru_private.products(id,category_id,sku,name,sale_price_cents,sort_order) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','CH-CHEESE','Churro de queso',500,1),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','CH-HAM-CHEESE','Churro de jamón con queso',500,2),
 ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','CH-GUAVA-CHEESE','Churro de bocadillo con queso',500,3),
 ('20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000002','DR-COKE','Coca-Cola',500,4),
 ('20000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000002','DR-SPRITE','Sprite',500,5),
 ('20000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000002','DR-FANTA','Fanta naranja',500,6),
 ('20000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000002','DR-MALTIN','Maltín Polar',800,7),
 ('20000000-0000-0000-0000-000000000008','10000000-0000-0000-0000-000000000004','PK-THERMAL','Bolsa térmica',0,8),
 ('20000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000004','PK-KRAFT','Bolsa kraft',0,9),
 ('20000000-0000-0000-0000-000000000010','10000000-0000-0000-0000-000000000004','PK-CUP','Vaso para salsa',0,10),
 ('20000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000004','PK-NAPKIN','Servilleta',0,11),
 ('20000000-0000-0000-0000-000000000012','10000000-0000-0000-0000-000000000004','PK-LABEL','Etiqueta',0,12)
 on conflict(id) do nothing;
insert into churru_private.stock(product_id) select id from churru_private.products on conflict do nothing;
insert into churru_private.combos(id,slug,name,description,active)
 values('30000000-0000-0000-0000-000000000001','churru-combo','Combo Churru','Dos churros, dos salsas y una bebida.',false) on conflict(id) do nothing;
insert into churru_private.combo_groups(id,combo_id,name,quantity,allow_repeats,sort_order) values
 ('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Churros',2,true,1),
 ('40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001','Bebida',1,true,2),
 ('40000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000001','Salsas',2,true,3)
 on conflict(id) do nothing;
insert into churru_private.combo_options(group_id,product_id)
 select '40000000-0000-0000-0000-000000000001',id from churru_private.products where sku like 'CH-%' on conflict do nothing;
insert into churru_private.combo_options(group_id,product_id)
 select '40000000-0000-0000-0000-000000000002',id from churru_private.products where sku like 'DR-%' on conflict do nothing;
-- Sauce options and actual packaging quantities must be configured before activation.

end $fixture$;
