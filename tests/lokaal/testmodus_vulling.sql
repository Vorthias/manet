-- ALLEEN VOOR LOKAAL TESTEN, in testmodus. Alle namen, artikelen en aantallen zijn fictief en gemarkeerd als test.
-- Zet de app in een werkdag-situatie zodat de schermen te controleren zijn: orders in uitvoering, een geblokkeerd dock, een uitzondering.
\set ON_ERROR_STOP 1
\pset tuples_only on
grant select on auth.users to shim;
create or replace function pg_temp.als(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, false) $$;

insert into auth.users (email) values ('eigenaar@test'), ('kantoor@test'), ('mm@test'), ('tl@test'), ('mw1@test'), ('mw2@test'), ('plan@test'), ('ch@test'), ('winkel@test');
insert into profiel (gebruiker_id, weergavenaam) select u.id, v.naam from (values ('eigenaar@test', 'Eigenaar (test)'), ('kantoor@test', 'Kantoor (test)'), ('mm@test', 'Magazijn Manager (test)'),
  ('tl@test', 'Teamleider (test)'), ('mw1@test', 'Medewerker 1 (test)'), ('mw2@test', 'Medewerker 2 (test)'), ('plan@test', 'Planner (test)'),
  ('ch@test', 'Chauffeur (test)'), ('winkel@test', 'Winkel (test)')) v(email, naam) join auth.users u on u.email = v.email;
select id as u_eig from auth.users where email = 'eigenaar@test' \gset
select id as u_kantoor from auth.users where email = 'kantoor@test' \gset
select id as u_mm from auth.users where email = 'mm@test' \gset
select id as u_tl from auth.users where email = 'tl@test' \gset
select id as u_mw1 from auth.users where email = 'mw1@test' \gset
select id as u_mw2 from auth.users where email = 'mw2@test' \gset
select id as u_plan from auth.users where email = 'plan@test' \gset
select id as u_ch from auth.users where email = 'ch@test' \gset
select id as u_winkel from auth.users where email = 'winkel@test' \gset
insert into platformbeheerder values (:'u_eig');

insert into organisatie (soort, naam, land, testmodus) values ('groothandel', 'Groothandel TEST', 'MA', true) returning id as gh \gset
insert into organisatie (soort, naam, land, testmodus) values ('vervoerder', 'Transport & Logistiek TEST', 'MA', true) returning id as tl \gset
insert into organisatie (soort, naam, land, testmodus) values ('winkel', 'Winkel TEST', 'MA', true) returning id as wk \gset
insert into vestiging (organisatie_id, naam, land, testmodus) values (:'tl', 'DC TEST', 'MA', true) returning id as ves \gset
insert into vestiging (organisatie_id, naam, land, adres, testmodus) values (:'wk', 'Winkel TEST', 'MA', 'Voorbeeldstraat 1, Testplaats (fictief adres)', true);
insert into magazijn (vestiging_id, uitvoerder_id, code, naam, testmodus) values (:'ves', :'tl', 'DC-TEST', 'Distributiecentrum TEST', true) returning id as mag \gset
insert into magazijn_klant values (:'mag', :'gh');
insert into lidmaatschap (gebruiker_id, organisatie_id, rol_code, status) values
  (:'u_eig', :'gh', 'gh_eigenaar', 'actief'), (:'u_kantoor', :'gh', 'kantoororderbeheerder', 'actief'),
  (:'u_mm', :'tl', 'magazijn_manager', 'actief'), (:'u_tl', :'tl', 'magazijn_teamleider', 'actief'),
  (:'u_mw1', :'tl', 'magazijn_medewerker', 'actief'), (:'u_mw2', :'tl', 'magazijn_medewerker', 'actief'),
  (:'u_plan', :'tl', 'planner_dispatcher', 'actief'), (:'u_ch', :'tl', 'chauffeur', 'actief'), (:'u_winkel', :'wk', 'winkelmanager', 'actief');

-- plattegrond en vakken (Magazijn Manager)
select pg_temp.als(:'u_mm');
\set plan `cat /tmp/manetrun/plattegrond.json`
select importeer_plattegrond(:'mag', :'plan'::jsonb);
select maak_vakken(:'mag', 'A-07', 6, 3, 2);
select maak_vakken(:'mag', 'A-08', 6, 3, 2);
select maak_vakken(:'mag', 'P-03', 8, 4, 2, 'pickvak');
select zet_locatiestatus(id, 'actief') from locatie where magazijn_id = :'mag' and (soort in ('palletvak', 'pickvak', 'dock', 'baan', 'werkplek', 'gang') or code like 'B-0%');
update zone set status = 'actief' where magazijn_id = :'mag';
select zet_locatiestatus((select id from locatie where code = 'DOCK-IN-4'), 'geblokkeerd', 'Deur defect, monteur gebeld (test)');

-- fictieve artikelen (Eigenaar)
select pg_temp.als(:'u_eig');
insert into product (eigenaar_id, sku, naam, merk, categorie, verpakking, status, testmodus) values
  (:'gh', 'TEST-001', 'Testartikel A (fictief)', 'Testmerk', 'Droog', '[{"naam": "doos", "aantal": 12}]', 'actief', true),
  (:'gh', 'TEST-002', 'Testartikel B (fictief)', 'Testmerk', 'Droog', '[{"naam": "doos", "aantal": 6}]', 'actief', true),
  (:'gh', 'TEST-003', 'Testartikel C (fictief)', 'Testmerk', 'Droog', '[]', 'actief', true);
insert into product_barcode (product_id, eigenaar_id, barcode, soort) select id, :'gh', b, 'ean13' from product, (values ('TEST-001', '2000000000015'), ('TEST-002', '2000000000022'), ('TEST-003', '2000000000039')) v(s, b) where sku = v.s;
insert into product_barcode (product_id, eigenaar_id, barcode, soort, inhoud_aantal) select id, :'gh', '12000000000012', 'gtin14', 12 from product where sku = 'TEST-001';

-- ontvangen en wegzetten (Magazijn Manager, testmodus)
select pg_temp.als(:'u_mm');
select boek_mutatie(jsonb_build_object('idempotentie_sleutel', 'v-' || p.sku || '-in', 'magazijn_id', :'mag', 'product_id', p.id, 'eigenaar_id', :'gh',
         'naar_locatie_id', (select id from locatie where code = 'WACHT-IN-1'), 'aantal', v.n, 'soort', 'ontvangst')),
       boek_mutatie(jsonb_build_object('idempotentie_sleutel', 'v-' || p.sku || '-weg', 'magazijn_id', :'mag', 'product_id', p.id, 'eigenaar_id', :'gh',
         'van_locatie_id', (select id from locatie where code = 'WACHT-IN-1'), 'naar_locatie_id', (select id from locatie where code = v.loc), 'aantal', v.n, 'soort', 'wegzetten'))
from product p join (values ('TEST-001', 120, 'A-07-01-1-1'), ('TEST-002', 60, 'A-07-03-2-1'), ('TEST-003', 200, 'P-03-02-1-1')) v(sku, n, loc) on v.sku = p.sku;
select meld_uitzondering(jsonb_build_object('magazijn_id', :'mag', 'soort', 'schade', 'locatie_id', (select id from locatie where code = 'A-08-02-1-1'), 'toelichting', 'Staander beschadigd (test)'));
select zet_locatiestatus((select id from locatie where code = 'A-08-02-1-1'), 'geblokkeerd', 'Staander beschadigd (test)');

-- twee winkelbestellingen; kantoor controleert en geeft vrij
select pg_temp.als(:'u_winkel');
select plaats_order(jsonb_build_object('bron', 'winkel', 'verkoper_id', :'gh', 'koper_id', :'wk', 'idempotentie_sleutel', 'demo-1', 'testmodus', true, 'leverdatum', current_date + 1,
  'regels', jsonb_build_array(jsonb_build_object('product_id', (select id from product where sku = 'TEST-001'), 'aantal', 24), jsonb_build_object('product_id', (select id from product where sku = 'TEST-002'), 'aantal', 6)))) as o1 \gset
select plaats_order(jsonb_build_object('bron', 'winkel', 'verkoper_id', :'gh', 'koper_id', :'wk', 'idempotentie_sleutel', 'demo-2', 'testmodus', true, 'leverdatum', current_date + 1, 'leverafspraak', 'Achteringang gebruiken (voorbeeld)',
  'regels', jsonb_build_array(jsonb_build_object('product_id', (select id from product where sku = 'TEST-003'), 'aantal', 20)))) as o2 \gset
select plaats_order(jsonb_build_object('bron', 'winkel', 'verkoper_id', :'gh', 'koper_id', :'wk', 'idempotentie_sleutel', 'demo-3', 'testmodus', true, 'leverdatum', current_date + 2,
  'regels', jsonb_build_array(jsonb_build_object('product_id', (select id from product where sku = 'TEST-002'), 'aantal', 12)))) as o3 \gset
select pg_temp.als(:'u_kantoor');
select controleer_order(:'o1', :'mag'), controleer_order(:'o2', :'mag');
select geef_order_vrij(:'o1'), geef_order_vrij(:'o2');

-- teamleider wijst order 2 toe aan medewerker 1
select pg_temp.als(:'u_tl');
select wijs_taak_toe((select id from magazijntaak where verkooporder_id = :'o2' and soort = 'picken'), :'u_mw1');

-- planner plant een leverancier op een dock
select pg_temp.als(:'u_plan');
select plan_dock((select id from locatie where code = 'DOCK-IN-2'), now() + interval '1 hour', now() + interval '2 hours', null, 'Levering leverancier (test)');

-- scanner uit de pool van Transport & Logistiek voor medewerker 1
reset role;
insert into scannerpool (organisatie_id, vestiging_id, afdeling, naam) values (:'tl', :'ves', 'Magazijn DC', 'Transport & Logistiek · DC TEST') returning id as pool \gset
insert into scanner (pool_id, serienummer, testmodus) values (:'pool', 'TEST-SN-0001', true) returning id as sc \gset
select pg_temp.als(:'u_mm');
select wijs_scanner_toe(:'sc', :'u_mw1', 'Dagdienst (test)');
select 'vulling klaar: ' || (select count(*) from locatie where magazijn_id = :'mag') || ' locaties, ' || (select count(*) from magazijntaak) || ' taken';
