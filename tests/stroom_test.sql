-- Ketentest MANET (testmodus, fictieve gegevens): plattegrond, ontvangst, order, taken, zending, dock, scanners, rechten.
-- Uitvoeren op een lege database met alle migraties. Elke regel "FOUT" is een mislukte controle.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned

create or replace function public.t_fout(q text) returns text language plpgsql as $$
begin execute q; return 'FOUT: geen fout bij ' || left(q, 80);
exception when others then return 'OK fout: ' || sqlerrm; end $$;
grant execute on function public.t_fout(text) to authenticated;
create or replace function public.t_als(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', u::text, false); $$;
grant execute on function public.t_als(uuid) to authenticated;

-- gebruikers (testmodus)
insert into auth.users (email) values ('eigenaar@test'), ('kantoor@test'), ('mm@test'), ('tl@test'), ('mw1@test'), ('mw2@test'), ('winkel@test'), ('planner@test');
select id as u_eig from auth.users where email = 'eigenaar@test' \gset
select id as u_kantoor from auth.users where email = 'kantoor@test' \gset
select id as u_mm from auth.users where email = 'mm@test' \gset
select id as u_tl from auth.users where email = 'tl@test' \gset
select id as u_mw1 from auth.users where email = 'mw1@test' \gset
select id as u_mw2 from auth.users where email = 'mw2@test' \gset
select id as u_winkel from auth.users where email = 'winkel@test' \gset
select id as u_plan from auth.users where email = 'planner@test' \gset
insert into platformbeheerder values (:'u_eig');

insert into organisatie (soort, naam, land, testmodus) values ('groothandel', 'Groothandel TEST', 'MA', true) returning id as gh \gset
insert into organisatie (soort, naam, land, testmodus) values ('vervoerder', 'Transport & Logistiek TEST', 'MA', true) returning id as tl \gset
insert into organisatie (soort, naam, land, testmodus) values ('winkel', 'Winkel TEST', 'MA', true) returning id as wk \gset
insert into vestiging (organisatie_id, naam, land, testmodus) values (:'tl', 'DC TEST', 'MA', true) returning id as ves \gset
insert into magazijn (vestiging_id, uitvoerder_id, code, naam, testmodus) values (:'ves', :'tl', 'DC-TEST', 'DC TEST', true) returning id as mag \gset
insert into magazijn_klant values (:'mag', :'gh');
insert into lidmaatschap (gebruiker_id, organisatie_id, rol_code, status) values
  (:'u_eig', :'gh', 'gh_eigenaar', 'actief'), (:'u_kantoor', :'gh', 'kantoororderbeheerder', 'actief'),
  (:'u_mm', :'tl', 'magazijn_manager', 'actief'), (:'u_tl', :'tl', 'magazijn_teamleider', 'actief'),
  (:'u_mw1', :'tl', 'magazijn_medewerker', 'actief'), (:'u_mw2', :'tl', 'magazijn_medewerker', 'actief'),
  (:'u_winkel', :'wk', 'winkelmanager', 'actief'), (:'u_plan', :'tl', 'planner_dispatcher', 'actief');

set role authenticated;

-- 1. plattegrond inlezen door de Magazijn Manager
select t_als(:'u_mm');
\set plan `cat data/plattegrond.json`
select 'plattegrond ' || importeer_plattegrond(:'mag', :'plan'::jsonb)::text;
select case when (select count(*) from locatie where soort = 'dock') = 18 then 'OK 18 docks' else 'FOUT docks' end;
select case when (select count(*) from locatie where soort = 'gang' and code like 'A-%') = 16 then 'OK 16 gangen in A' else 'FOUT gangen' end;
select 'vakken ' || maak_vakken(:'mag', 'A-07', 2, 2, 1);
select case when exists (select 1 from locatie where code = 'A-07-02-2-1') then 'OK locatiecode A-07-02-2-1' else 'FOUT locatiecode' end;
select zet_locatiestatus(id, 'actief') from locatie where code in ('A-07-01-1-1', 'A-07-01-2-1', 'WACHT-IN-1', 'WP-INPAK', 'WACHT-UIT-3', 'DOCK-UIT-3');
select t_fout(format('select zet_locatiestatus(%L, %L)', (select id from locatie where code = 'DOCK-IN-4'), 'geblokkeerd'));
select zet_locatiestatus((select id from locatie where code = 'DOCK-IN-4'), 'geblokkeerd', 'Deur defect (test)');

-- 2. product invoeren door de eigenaar van de groothandel
select t_als(:'u_eig');
insert into product (eigenaar_id, sku, naam, status, testmodus) values (:'gh', 'TEST-001', 'Testartikel (fictief)', 'actief', true) returning id as prod \gset
insert into product_barcode (product_id, eigenaar_id, barcode, soort) values (:'prod', :'gh', '2000000000015', 'ean13');
select t_fout(format('insert into product_barcode (product_id, eigenaar_id, barcode, soort) values (%L, %L, %L, %L)', :'prod', :'gh', '2000000000016', 'ean13'));
insert into inkoopprijs (product_id, prijs_centen, valuta) values (:'prod', 1000, 'MAD');
insert into verkoopprijs (product_id, prijs_centen, valuta) values (:'prod', 1500, 'MAD');

-- 3. ontvangen en wegzetten door de manager; dezelfde sleutel twee keer = een boeking
select t_als(:'u_mm');
select id as loc_in from locatie where code = 'WACHT-IN-1' \gset
select id as loc_a from locatie where code = 'A-07-01-1-1' \gset
select boek_mutatie(jsonb_build_object('idempotentie_sleutel', 'ont-1', 'magazijn_id', :'mag', 'product_id', :'prod', 'eigenaar_id', :'gh',
  'naar_locatie_id', :'loc_in', 'aantal', 50, 'soort', 'ontvangst'))::text;
select 'herhaal ' || boek_mutatie(jsonb_build_object('idempotentie_sleutel', 'ont-1', 'magazijn_id', :'mag', 'product_id', :'prod', 'eigenaar_id', :'gh',
  'naar_locatie_id', :'loc_in', 'aantal', 50, 'soort', 'ontvangst'))::text;
select case when (select aantal from voorraad where locatie_id = :'loc_in') = 50 then 'OK geen dubbele voorraad' else 'FOUT dubbele voorraad' end;
select boek_mutatie(jsonb_build_object('idempotentie_sleutel', 'weg-1', 'magazijn_id', :'mag', 'product_id', :'prod', 'eigenaar_id', :'gh',
  'van_locatie_id', :'loc_in', 'naar_locatie_id', :'loc_a', 'aantal', 50, 'soort', 'wegzetten'))::text;
select t_fout(format('select boek_mutatie(%L::jsonb)', jsonb_build_object('idempotentie_sleutel', 'cor-1', 'magazijn_id', :'mag', 'product_id', :'prod',
  'eigenaar_id', :'gh', 'naar_locatie_id', :'loc_a', 'aantal', 1, 'soort', 'correctie_plus')));
select t_fout(format('select boek_mutatie(%L::jsonb)', jsonb_build_object('idempotentie_sleutel', 'weg-2', 'magazijn_id', :'mag', 'product_id', :'prod',
  'eigenaar_id', :'gh', 'van_locatie_id', :'loc_a', 'naar_locatie_id', (select id from locatie where code = 'DOCK-IN-4'), 'aantal', 1, 'soort', 'verplaatsen')));

-- 4. winkel bestelt twee keer met dezelfde sleutel = een order
select t_als(:'u_winkel');
select plaats_order(jsonb_build_object('bron', 'winkel', 'verkoper_id', :'gh', 'koper_id', :'wk', 'idempotentie_sleutel', 'wb-1', 'testmodus', true,
  'regels', jsonb_build_array(jsonb_build_object('product_id', :'prod', 'aantal', 12)))) as ord \gset
select case when plaats_order(jsonb_build_object('bron', 'winkel', 'verkoper_id', :'gh', 'koper_id', :'wk', 'idempotentie_sleutel', 'wb-1',
  'regels', jsonb_build_array(jsonb_build_object('product_id', :'prod', 'aantal', 12)))) = :'ord' then 'OK geen dubbele order' else 'FOUT dubbele order' end;
select case when (select count(*) from inkoopprijs) = 0 then 'OK winkel ziet geen inkoopprijs' else 'FOUT winkel ziet inkoopprijs' end;

-- 5. kantoor controleert en geeft vrij
select t_als(:'u_kantoor');
select controleer_order(:'ord', :'mag');
select geef_order_vrij(:'ord') as pick \gset
select case when geef_order_vrij(:'ord') = :'pick' then 'OK geen dubbele picktaak' else 'FOUT dubbele picktaak' end;
select case when (select inkoopprijs.prijs_centen from inkoopprijs limit 1) is null then 'OK kantoor ziet geen inkoopprijs' else 'FOUT kantoor ziet inkoopprijs' end;

-- 6. teamleider verdeelt, medewerkers zien alleen eigen taken
select t_als(:'u_tl');
select wijs_taak_toe(:'pick', :'u_mw1');
select t_als(:'u_mw2');
select case when (select count(*) from magazijntaak) = 0 then 'OK mw2 ziet geen taken van mw1' else 'FOUT mw2 ziet andermans taak' end;
select t_fout(format('select start_taak(%L)', :'pick'));
select t_als(:'u_mw1');
select case when (select count(*) from magazijntaak) = 1 then 'OK mw1 ziet eigen taak' else 'FOUT mw1 taken' end;
select case when (select count(*) from inkoopprijs) = 0 then 'OK medewerker ziet geen prijzen' else 'FOUT medewerker ziet prijzen' end;
select start_taak(:'pick');
select id as regel from taakregel where taak_id = :'pick' \gset
select boek_mutatie(jsonb_build_object('idempotentie_sleutel', 'pick-1', 'magazijn_id', :'mag', 'product_id', :'prod', 'eigenaar_id', :'gh',
  'van_locatie_id', :'loc_a', 'naar_locatie_id', (select id from locatie where code = 'WP-INPAK'), 'aantal', 12, 'soort', 'pick',
  'taak_id', :'pick', 'taakregel_id', :'regel', 'verkooporder_id', :'ord'))::text;
select 'pick klaar ' || rond_taak_af(:'pick')::text;

-- 7. controleren en inpakken (teamleider wijst toe en voert uit)
select t_als(:'u_tl');
select id as ctrl from magazijntaak where verkooporder_id = :'ord' and soort = 'controleren' \gset
select wijs_taak_toe(:'ctrl', :'u_mw1');
select t_als(:'u_mw1');
select start_taak(:'ctrl');
select case when (select count(*) from taakregel where taak_id = :'ctrl') = 1 and (select verwacht from taakregel where taak_id = :'ctrl') = 12
  then 'OK controletaak heeft regel: 12 te tellen' else 'FOUT regels controletaak' end;
select bevestig_telling(jsonb_build_object('idempotentie_sleutel', 'tel-1', 'taakregel_id', (select id from taakregel where taak_id = :'ctrl'), 'aantal', 12))::text;
select 'telling herhaald ' || bevestig_telling(jsonb_build_object('idempotentie_sleutel', 'tel-1', 'taakregel_id', (select id from taakregel where taak_id = :'ctrl'), 'aantal', 12))::text;
select case when (select gedaan from taakregel where taak_id = :'ctrl') = 12 then 'OK telling niet dubbel' else 'FOUT telling dubbel' end;
select 'controle klaar ' || rond_taak_af(:'ctrl')::text;
select t_als(:'u_tl');
select id as inpak from magazijntaak where verkooporder_id = :'ord' and soort = 'inpakken' \gset
select wijs_taak_toe(:'inpak', :'u_mw1');
select t_als(:'u_mw1');
select start_taak(:'inpak');
select case when (select van_locatie_id from taakregel where taak_id = :'inpak') = (select id from locatie where code = 'WP-INPAK') then 'OK inpaktaak begint op WP-INPAK' else 'FOUT regels inpaktaak' end;
select id as buf from locatie where code = 'WACHT-UIT-3' \gset
select boek_mutatie(jsonb_build_object('idempotentie_sleutel', 'inpak-1', 'magazijn_id', :'mag', 'product_id', :'prod', 'eigenaar_id', :'gh',
  'van_locatie_id', (select id from locatie where code = 'WP-INPAK'), 'naar_locatie_id', :'buf', 'aantal', 12, 'soort', 'verplaatsen', 'taak_id', :'inpak'))::text;
select rond_taak_af(:'inpak') ->> 'zending' as zend \gset
select case when :'zend' <> '' then 'OK zending aangemaakt' else 'FOUT geen zending' end;

-- 8. planner maakt transport en plant een dock; overlap wordt geweigerd
select t_als(:'u_plan');
select maak_transportopdracht(:'zend', :'tl') as opd \gset
select case when maak_transportopdracht(:'zend', :'tl') = :'opd' then 'OK geen dubbele transportopdracht' else 'FOUT dubbele transportopdracht' end;
select id as dock3 from locatie where code = 'DOCK-UIT-3' \gset
select plan_dock(:'dock3', now() + interval '1 hour', now() + interval '2 hours', :'opd', 'Test');
select t_fout(format('select plan_dock(%L, %L::timestamptz, %L::timestamptz)', :'dock3', now() + interval '90 minutes', now() + interval '3 hours'));
select t_fout(format('select plan_dock(%L, %L::timestamptz, %L::timestamptz)', (select id from locatie where code = 'DOCK-IN-4'), now(), now() + interval '1 hour'));
select 'dockstatus ' || string_agg(code || '=' || status, ', ' order by code) from dock_status where code in ('DOCK-UIT-3', 'DOCK-IN-4', 'DOCK-IN-1');

-- 8b. laden: zonder transport en zonder scan geen verzending; daarna order verzonden
select t_als(:'u_tl');
select case when (select buffer_locatie_id from zending where id = :'zend') = :'buf' then 'OK verzendbuffer WACHT-UIT-3 vastgelegd' else 'FOUT buffer' end;
select id as verz from magazijntaak where verkooporder_id = :'ord' and soort = 'verzenden' \gset
select case when (select van_locatie_id from taakregel where taak_id = :'verz') = :'buf' then 'OK laadtaak begint op de verzendbuffer' else 'FOUT regels laadtaak' end;
select wijs_taak_toe(:'verz', :'u_mw2');
select t_als(:'u_mw2');
select start_taak(:'verz');
select t_fout(format('select rond_taak_af(%L)', :'verz'));
select boek_mutatie(jsonb_build_object('idempotentie_sleutel', 'laad-1', 'magazijn_id', :'mag', 'product_id', :'prod', 'eigenaar_id', :'gh',
  'van_locatie_id', :'buf', 'naar_locatie_id', :'dock3', 'aantal', 12, 'soort', 'verzending', 'taak_id', :'verz'))::text;
select 'laden klaar ' || rond_taak_af(:'verz')::text;
select t_fout(format('select rond_taak_af(%L)', :'verz'));
select t_als(:'u_mm');
select case when (select coalesce(sum(aantal), 0) from voorraad where product_id = :'prod') = 38 then 'OK voorraad 50 - 12 = 38' else 'FOUT voorraad na verzending' end;
select case when (select status from verkooporder where id = :'ord') = 'verzonden' then 'OK order verzonden' else 'FOUT orderstatus na laden' end;

-- 8c. rit, vertrek en aflevering met POD; chauffeur en externe vervoerder zien alleen het eigen werk
reset role;
insert into auth.users (email) values ('chauffeur@test'), ('chauffeur2@test'), ('extern@test');
select id as u_ch from auth.users where email = 'chauffeur@test' \gset
select id as u_ch2 from auth.users where email = 'chauffeur2@test' \gset
select id as u_ext from auth.users where email = 'extern@test' \gset
insert into organisatie (soort, naam, land, testmodus) values ('vervoerder', 'Externe vervoerder TEST', 'MA', true) returning id as ext \gset
insert into lidmaatschap (gebruiker_id, organisatie_id, rol_code, status) values
  (:'u_ch', :'tl', 'chauffeur', 'actief'), (:'u_ch2', :'tl', 'chauffeur', 'actief'), (:'u_ext', :'ext', 'planner_dispatcher', 'actief');
set role authenticated;
select t_als(:'u_plan');
select t_fout(format('select plan_rit(%L, current_date, %L)', :'tl', :'u_mw1'));
select plan_rit(:'tl', current_date, :'u_ch', 'Bus 1 (test)') as rit \gset
select koppel_rit(:'opd', :'rit');
select t_als(:'u_ext');
select t_fout(format('select plan_rit(%L, current_date)', :'tl'));
select case when (select count(*) from transportopdracht) = 0 and (select count(*) from rit) = 0 and (select count(*) from zending) = 0
  then 'OK externe vervoerder ziet geen opdrachten van een ander' else 'FOUT externe vervoerder ziet andermans werk' end;
select t_als(:'u_ch2');
select case when (select count(*) from rit) = 0 and (select count(*) from transportopdracht) = 0 then 'OK andere chauffeur ziet deze rit niet' else 'FOUT chauffeur2 ziet rit' end;
select t_fout(format('select start_rit(%L)', :'rit'));
select t_als(:'u_ch');
select case when (select count(*) from rit) = 1 and (select count(*) from transportopdracht) = 1 and (select count(*) from zending) = 1
  then 'OK chauffeur ziet eigen rit, opdracht en zending' else 'FOUT chauffeur zicht' end;
select case when (select count(*) from verkooporder_regel) = 0 and (select count(*) from verkoopprijs) = 0 and (select count(*) from voorraad) = 0
  then 'OK chauffeur ziet geen prijzen, orderregels of voorraad' else 'FOUT chauffeur ziet te veel' end;
select t_fout(format('select registreer_pod(%L::jsonb)', jsonb_build_object('transportopdracht_id', :'opd', 'pad', 'test/pod-1.jpg')));
select 'vertrek ' || start_rit(:'rit');
select t_fout(format('select registreer_pod(%L::jsonb)', jsonb_build_object('transportopdracht_id', :'opd')));
select 'pod ' || registreer_pod(jsonb_build_object('transportopdracht_id', :'opd', 'pad', 'test/pod-1.jpg'))::text;
select 'pod herhaald ' || registreer_pod(jsonb_build_object('transportopdracht_id', :'opd', 'pad', 'test/pod-1.jpg'))::text;
select t_als(:'u_winkel');
select 'winkel volgt ' || nummer || ': ' || orderstatus || ', zending ' || coalesce(zendingstatus, '-') || ', pod ' || pod_aanwezig from order_volgen;
select case when (select orderstatus from order_volgen where order_id = :'ord') = 'geleverd' and (select pod_aanwezig from order_volgen where order_id = :'ord')
  then 'OK winkel ziet geleverd met POD' else 'FOUT winkel ziet status niet' end;
select t_als(:'u_kantoor');
select case when (select orderstatus from order_volgen where order_id = :'ord') = 'geleverd' then 'OK kantoor ziet geleverd' else 'FOUT kantoor' end;
reset role;
select case when (select count(*) from document where soort = 'pod') = 1 then 'OK een POD-document' else 'FOUT dubbele POD' end;
set role authenticated;

-- 9. scanners: een toewijzing tegelijk, overdracht sluit de oude af
reset role;
insert into scannerpool (organisatie_id, vestiging_id, afdeling, naam) values (:'tl', :'ves', 'Magazijn DC', 'Transport & Logistiek · Distributiecentrum') returning id as pool \gset
insert into scanner (pool_id, serienummer, testmodus) values (:'pool', 'TEST-SN-1', true) returning id as sc \gset
set role authenticated;
select t_als(:'u_mm');
select wijs_scanner_toe(:'sc', :'u_mw1');
select wijs_scanner_toe(:'sc', :'u_mw2', null, 'Wissel van dienst (test)');
select case when (select count(*) from scannertoewijzing where scanner_id = :'sc') = 2 and (select count(*) from scannertoewijzing where scanner_id = :'sc' and upper_inf(periode)) = 1
  then 'OK een open toewijzing' else 'FOUT toewijzingen' end;
select t_fout(format('select wijs_scanner_toe(%L, %L)', :'sc', :'u_winkel'));
select t_als(:'u_mw1');
select 'scan ' || registreer_scan(jsonb_build_object('scan_id', 'S-1', 'organisatie_id', :'tl', 'barcode', '0000123', 'scanner_id', :'sc'))::text;
select 'scan herhaald ' || registreer_scan(jsonb_build_object('scan_id', 'S-1', 'organisatie_id', :'tl', 'barcode', '0000123', 'scanner_id', :'sc'))::text;
select case when (select barcode from scan where scan_id = 'S-1') = '0000123' then 'OK voorloopnullen bewaard' else 'FOUT voorloopnullen' end;

-- 9b. printen: blijft in de wachtrij tot de printkoppeling het bevestigt; geen eigen ZPL
select t_als(:'u_mm');
select t_fout(format('insert into labelsjabloon (soort, naam, zpl, actief) values (%L, %L, %L, true)', 'locatie', 'Eigen', '^XA^FDtest^FS^XZ'));
select t_als(:'u_eig');
insert into labelsjabloon (soort, naam, actief) values ('locatie', 'Locatielabel (test, maat nog te bevestigen)', true) returning id as sj \gset
reset role;
insert into printer (werkplek_id) values ((select id from werkplek where code = 'WP-INPAK')) returning id as prt \gset
set role authenticated;
select t_als(:'u_mm');
select vraag_print(jsonb_build_object('idempotentie_sleutel', 'pr-1', 'printer_id', :'prt', 'sjabloon_id', :'sj', 'bron_soort', 'locatie', 'bron_id', :'buf')) as pr1 \gset
select case when vraag_print(jsonb_build_object('idempotentie_sleutel', 'pr-1', 'printer_id', :'prt', 'sjabloon_id', :'sj', 'bron_soort', 'locatie', 'bron_id', :'buf')) = :'pr1'
  then 'OK geen dubbele printopdracht' else 'FOUT dubbele printopdracht' end;
select case when (select status from printopdracht where id = :'pr1') = 'wachtrij' then 'OK status wachtrij, niet geprint' else 'FOUT printstatus' end;
select t_fout(format('update printopdracht set status = %L, bevestigd_op = now() where id = %L', 'bevestigd', :'pr1'));
select case when (select status from printer where id = :'prt') = 'nog_niet_verbonden' then 'OK printer nog niet verbonden' else 'FOUT printerstatus' end;

-- 10. testmodus en echte gegevens mengen niet
reset role;
insert into product (eigenaar_id, sku, naam, status, testmodus) values (:'gh', 'ECHT-001', 'Echt artikel', 'actief', false) returning id as echt \gset
set role authenticated;
select t_als(:'u_mm');
select t_fout(format('select boek_mutatie(%L::jsonb)', jsonb_build_object('idempotentie_sleutel', 'mix-1', 'magazijn_id', :'mag', 'product_id', :'echt',
  'eigenaar_id', :'gh', 'naar_locatie_id', :'loc_in', 'aantal', 1, 'soort', 'ontvangst')));

-- 11. alleen de platformbeheerder activeert accounts
select t_als(:'u_eig');
select case when (select count(*) from logboek where organisatie_id = :'gh') > 0 then 'OK logboek groothandel' else 'FOUT logboek' end;
reset role;
insert into auth.users (email) values ('nieuw@test') returning id as u_nieuw \gset
set role authenticated;
select t_als(:'u_mm');
select t_fout(format('insert into lidmaatschap (gebruiker_id, organisatie_id, rol_code, status) values (%L, %L, %L, %L)', :'u_nieuw', :'tl', 'magazijn_medewerker', 'actief'));
select t_fout(format('insert into lidmaatschap (gebruiker_id, organisatie_id, rol_code, status) values (%L, %L, %L, %L)', :'u_nieuw', :'tl', 'magazijn_medewerker', 'aangevraagd'));
select t_als(:'u_eig');
insert into lidmaatschap (gebruiker_id, organisatie_id, rol_code, status) values (:'u_nieuw', :'tl', 'magazijn_medewerker', 'aangevraagd');
select t_als(:'u_mm');
update lidmaatschap set status = 'actief' where gebruiker_id = :'u_nieuw';
update lidmaatschap set rol_code = 'magazijn_manager' where gebruiker_id = :'u_mw1';
select case when (select status from lidmaatschap where gebruiker_id = :'u_nieuw') = 'aangevraagd' then 'OK manager kan account niet activeren' else 'FOUT manager activeerde account' end;
select case when (select rol_code from lidmaatschap where gebruiker_id = :'u_mw1') = 'magazijn_medewerker' then 'OK manager kan rol niet wijzigen' else 'FOUT manager wijzigde rol' end;
select t_als(:'u_eig');
update lidmaatschap set status = 'actief' where gebruiker_id = :'u_nieuw';
select case when (select status from lidmaatschap where gebruiker_id = :'u_nieuw') = 'actief' then 'OK platformbeheerder activeert account' else 'FOUT platformbeheerder kan niet activeren' end;
select t_als(:'u_winkel');
select case when (select count(*) from lidmaatschap where organisatie_id = :'tl') = 0 then 'OK winkel ziet geen medewerkers van het DC' else 'FOUT winkel ziet DC-medewerkers' end;
select case when (select count(*) from voorraad) = 0 then 'OK winkel ziet geen DC-voorraad' else 'FOUT winkel ziet DC-voorraad' end;
-- 12. leesfuncties voor de schermen
select t_als(:'u_mm');
select case when jsonb_array_length(plattegrond_data(:'mag') -> 'zones') = 17 then 'OK plattegrond: 17 zones' else 'FOUT zones' end;
select case when (select count(*) from jsonb_array_elements(plattegrond_data(:'mag') -> 'locaties') e where e ->> 'soort' = 'dock') = 18 then 'OK plattegrond: 18 docks' else 'FOUT docks in plattegrond' end;
select case when (select e -> 'dock' ->> 'status' from jsonb_array_elements(plattegrond_data(:'mag') -> 'locaties') e where e ->> 'code' = 'DOCK-IN-4') = 'geblokkeerd'
  then 'OK DOCK-IN-4 geblokkeerd op de plattegrond' else 'FOUT dockstatus op plattegrond' end;
select case when (select (e ->> 'voorraad')::numeric from jsonb_array_elements(plattegrond_data(:'mag') -> 'locaties') e where e ->> 'code' = 'A-07') = 38
  then 'OK gang A-07 toont voorraad 38' else 'FOUT voorraad per gang: ' || coalesce((select e ->> 'voorraad' from jsonb_array_elements(plattegrond_data(:'mag') -> 'locaties') e where e ->> 'code' = 'A-07'), 'leeg') end;
select case when jsonb_array_length(locatie_detail((select id from locatie where code = 'A-07')) -> 'vakken') = 4 then 'OK detail A-07: 4 vakken' else 'FOUT vakken in detail' end;
select case when jsonb_array_length(zoek_code(:'mag', '2000000000015') -> 'producten') = 1 and zoek_code(:'mag', 'a-07-01-1-1') -> 'locatie' ->> 'code' = 'A-07-01-1-1'
  then 'OK scan vindt product en locatie' else 'FOUT zoek_code' end;
select case when (mijn_context() -> 'lidmaatschappen' -> 0 ->> 'rol_code') = 'magazijn_manager' and not (mijn_context() ->> 'platformbeheerder')::boolean
  then 'OK context manager' else 'FOUT context' end;
select t_als(:'u_eig');
select case when (mijn_context() ->> 'platformbeheerder')::boolean and (mijn_context() -> 'lidmaatschappen' -> 0 ->> 'rol_code') = 'gh_eigenaar'
  then 'OK eigenaar: platformrechten en groothandelsrol apart zichtbaar' else 'FOUT context eigenaar' end;
select t_als(:'u_winkel');
select case when jsonb_array_length(plattegrond_data(:'mag') -> 'zones') = 0 and jsonb_array_length(takenlijst(:'mag')) = 0
  then 'OK winkel ziet geen plattegrond of taken van het DC' else 'FOUT winkel ziet DC' end;
select t_als(:'u_mw1');
select case when jsonb_array_length(takenlijst(:'mag')) = 0 and mijn_taak() is null then 'OK mw1 heeft geen open taak meer' else 'FOUT takenlijst mw1' end;

-- 13. inrichten door de platformbeheerder: organisatie, magazijn, account met rol. Niemand anders.
select t_als(:'u_mm');
select t_fout($q$select maak_organisatie('{"soort":"winkel","naam":"Winkel X (test)","land":"MA"}')$q$);
select t_fout(format('select koppel_account(%L)', jsonb_build_object('email', 'mw2@test', 'organisatie_id', :'tl', 'rol_code', 'magazijn_manager')));
select t_als(:'u_eig');
select maak_organisatie('{"soort":"winkel","naam":"Winkel X (test)","land":"MA"}') as wx \gset
select case when maak_organisatie('{"soort":"winkel","naam":"winkel x (test)","land":"MA"}') = :'wx' then 'OK geen dubbele organisatie' else 'FOUT dubbele organisatie' end;
select t_fout(format('select koppel_account(%L)', jsonb_build_object('email', 'mw2@test', 'organisatie_id', :'wx', 'rol_code', 'magazijn_manager')));
select t_fout(format('select koppel_account(%L)', jsonb_build_object('email', 'bestaat-niet@test', 'organisatie_id', :'wx', 'rol_code', 'winkelmanager')));
select koppel_account(jsonb_build_object('email', 'mw2@test', 'organisatie_id', :'wx', 'rol_code', 'winkelmanager')) as lm \gset
select case when koppel_account(jsonb_build_object('email', 'mw2@test', 'organisatie_id', :'wx', 'rol_code', 'winkelmanager')) = :'lm' then 'OK account gekoppeld, niet dubbel' else 'FOUT dubbel lidmaatschap' end;
select maak_magazijn(jsonb_build_object('uitvoerder_id', :'tl', 'code', 'DC-TWEE', 'naam', 'Tweede magazijn (test)', 'klanten', jsonb_build_array(:'gh'))) as mag2 \gset
select case when maak_magazijn(jsonb_build_object('uitvoerder_id', :'tl', 'code', 'DC-TWEE', 'naam', 'Tweede magazijn (test)')) = :'mag2'
  and (select count(*) from magazijn_klant where magazijn_id = :'mag2') = 1 then 'OK magazijn aangemaakt, niet dubbel' else 'FOUT magazijn' end;
select case when jsonb_array_length(beheer_overzicht() -> 'magazijnen') = 2 then 'OK beheeroverzicht' else 'FOUT beheeroverzicht' end;
select blokkeer_lidmaatschap(:'lm');
select t_als(:'u_mw2');
select case when not lid_van(:'wx') then 'OK geblokkeerde rol werkt niet meer' else 'FOUT blokkeren' end;
select t_fout('select beheer_overzicht()');

reset role;
select 'mutaties ' || count(*) from voorraadmutatie;
select 'orderstatus ' || status from verkooporder;
select 'taken ' || string_agg(soort || ':' || status, ', ' order by nummer) from magazijntaak;
