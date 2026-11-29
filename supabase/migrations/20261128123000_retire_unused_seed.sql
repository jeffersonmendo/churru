-- Retire only the original, untouched, unused sample records.
-- Never cascade: FK references or operator edits preserve a record and its stock.
do $$ declare candidate record; begin
  begin
    if exists(select 1 from churru_private.combos c
      where c.id='30000000-0000-0000-0000-000000000001' and c.slug='churru-combo'
      and c.name='Churru Combo' and c.description='Two churros, two sauces and one drink.'
      and c.base_price_cents=1500 and not c.active and c.archived_at is null
      and not exists(select 1 from churru_private.audit_log a where a.entity_id=c.id::text)) then
      delete from churru_private.combo_options where group_id in
        (select id from churru_private.combo_groups where combo_id='30000000-0000-0000-0000-000000000001');
      delete from churru_private.combo_groups where combo_id='30000000-0000-0000-0000-000000000001';
      delete from churru_private.combo_consumables where combo_id='30000000-0000-0000-0000-000000000001';
      delete from churru_private.combos where id='30000000-0000-0000-0000-000000000001';
    end if;
  exception when foreign_key_violation then null;
  end;
  for candidate in select r.id from (values
    ('20000000-0000-0000-0000-000000000001'::uuid,'10000000-0000-0000-0000-000000000001'::uuid,'CH-CHEESE','Cheese churro',0,1),
    ('20000000-0000-0000-0000-000000000002'::uuid,'10000000-0000-0000-0000-000000000001'::uuid,'CH-HAM-CHEESE','Ham and cheese churro',0,2),
    ('20000000-0000-0000-0000-000000000003'::uuid,'10000000-0000-0000-0000-000000000001'::uuid,'CH-GUAVA-CHEESE','Guava and cheese churro',0,3),
    ('20000000-0000-0000-0000-000000000004'::uuid,'10000000-0000-0000-0000-000000000002'::uuid,'DR-COKE','Coca-Cola',0,4),
    ('20000000-0000-0000-0000-000000000005'::uuid,'10000000-0000-0000-0000-000000000002'::uuid,'DR-SPRITE','Sprite',0,5),
    ('20000000-0000-0000-0000-000000000006'::uuid,'10000000-0000-0000-0000-000000000002'::uuid,'DR-FANTA','Fanta Orange',0,6),
    ('20000000-0000-0000-0000-000000000007'::uuid,'10000000-0000-0000-0000-000000000002'::uuid,'DR-MALTIN','Maltín Polar',300,7),
    ('20000000-0000-0000-0000-000000000008'::uuid,'10000000-0000-0000-0000-000000000004'::uuid,'PK-THERMAL','Thermal bag',0,8),
    ('20000000-0000-0000-0000-000000000009'::uuid,'10000000-0000-0000-0000-000000000004'::uuid,'PK-KRAFT','Kraft bag',0,9),
    ('20000000-0000-0000-0000-000000000010'::uuid,'10000000-0000-0000-0000-000000000004'::uuid,'PK-CUP','Sauce container',0,10),
    ('20000000-0000-0000-0000-000000000011'::uuid,'10000000-0000-0000-0000-000000000004'::uuid,'PK-NAPKIN','Napkin',0,11),
    ('20000000-0000-0000-0000-000000000012'::uuid,'10000000-0000-0000-0000-000000000004'::uuid,'PK-LABEL','Label',0,12)
  ) as original(id,category_id,sku,name,supplement,sort_order)
    join churru_private.products r on r.id=original.id and r.category_id=original.category_id
      and r.sku=original.sku and r.name=original.name and r.supplement_cents=original.supplement
      and r.sort_order=original.sort_order and r.unit_cost_cents=0 and r.description=''
      and r.image_url is null and r.ingredients='{}' and r.allergens='{}'
      and r.active and r.track_inventory and r.archived_at is null
    where not exists(select 1 from churru_private.audit_log a where a.entity_id=r.id::text)
      and not exists(select 1 from churru_private.stock s where s.product_id=r.id
        and (s.on_hand<>0 or s.reserved<>0 or s.committed<>0))
  loop
    begin
      delete from churru_private.stock where product_id=candidate.id;
      delete from churru_private.products where id=candidate.id;
    exception when foreign_key_violation then null;
    end;
  end loop;
  delete from churru_private.categories c using (values
    ('10000000-0000-0000-0000-000000000001'::uuid,'churros','Churros',1),
    ('10000000-0000-0000-0000-000000000002'::uuid,'drinks','Drinks',2),
    ('10000000-0000-0000-0000-000000000003'::uuid,'sauces','Sauces',3),
    ('10000000-0000-0000-0000-000000000004'::uuid,'packaging','Packaging',4)
  ) as original(id,slug,name,sort_order)
  where c.id=original.id and c.slug=original.slug and c.name=original.name and c.sort_order=original.sort_order
    and not exists(select 1 from churru_private.products p where p.category_id=c.id)
    and not exists(select 1 from churru_private.audit_log a where a.entity_id=c.id::text);
end $$;
