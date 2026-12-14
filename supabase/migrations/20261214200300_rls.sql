set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- MANET: organisatiescheiding met row level security.
-- Lezen gaat via policies; schrijven van voorraad, orderstatus, taken, scanners en printen gaat alleen via de functies.

do $$ declare t text; begin
  foreach t in array array['organisatie', 'vestiging', 'platformbeheerder', 'profiel', 'rol', 'rol_recht', 'lidmaatschap', 'magazijn', 'magazijn_klant',
    'zone', 'locatie', 'dock', 'leverancier', 'product', 'product_barcode', 'product_foto', 'inkoopprijs', 'verkoopprijs', 'verkooporder',
    'verkooporder_regel', 'inkooporder', 'inkooporder_regel', 'magazijntaak', 'taakregel', 'uitzondering', 'voorraad', 'voorraadmutatie',
    'zending', 'colli', 'rit', 'transportopdracht', 'dock_afspraak', 'document', 'scannerpool', 'scanner', 'scannertoewijzing',
    'scannerpool_overdracht', 'scan', 'werkplek', 'printer', 'labelsjabloon', 'printopdracht', 'logboek'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- platform
create policy organisatie_lezen on organisatie for select to authenticated using (
  is_platformbeheerder() or lid_van(id)
  or exists (select 1 from verkooporder o where (o.verkoper_id = organisatie.id and lid_van(o.koper_id)) or (o.koper_id = organisatie.id and lid_van(o.verkoper_id)))
  or exists (select 1 from magazijn m join magazijn_klant k on k.magazijn_id = m.id
             where (m.uitvoerder_id = organisatie.id and lid_van(k.organisatie_id)) or (k.organisatie_id = organisatie.id and lid_van(m.uitvoerder_id))));
create policy organisatie_beheren on organisatie for all to authenticated using (is_platformbeheerder()) with check (is_platformbeheerder());

create policy vestiging_lezen on vestiging for select to authenticated using (is_platformbeheerder() or lid_van(organisatie_id));
create policy vestiging_beheren on vestiging for all to authenticated using (is_platformbeheerder()) with check (is_platformbeheerder());

create policy platformbeheerder_lezen on platformbeheerder for select to authenticated using (gebruiker_id = auth.uid() or is_platformbeheerder());

create policy profiel_lezen on profiel for select to authenticated using (
  gebruiker_id = auth.uid() or is_platformbeheerder()
  or exists (select 1 from lidmaatschap a join lidmaatschap b on a.organisatie_id = b.organisatie_id
             where a.gebruiker_id = auth.uid() and a.status = 'actief' and b.gebruiker_id = profiel.gebruiker_id));
create policy profiel_eigen on profiel for update to authenticated using (gebruiker_id = auth.uid()) with check (gebruiker_id = auth.uid());

create policy rol_lezen on rol for select to authenticated using (true);
create policy rol_beheren on rol for all to authenticated using (is_platformbeheerder()) with check (is_platformbeheerder());
create policy rol_recht_lezen on rol_recht for select to authenticated using (true);
create policy rol_recht_beheren on rol_recht for all to authenticated using (is_platformbeheerder()) with check (is_platformbeheerder());

-- Accounts en rollen: alleen de platformbeheerder activeert. Een organisatie mag alleen een aanvraag indienen.
create policy lidmaatschap_lezen on lidmaatschap for select to authenticated using (gebruiker_id = auth.uid() or is_platformbeheerder() or lid_van(organisatie_id));
create policy lidmaatschap_aanvragen on lidmaatschap for insert to authenticated with check (
  is_platformbeheerder() or (status = 'aangevraagd' and heeft_recht(organisatie_id, 'medewerkers', 'wijzigen') and aangevraagd_door = auth.uid()));
create policy lidmaatschap_beheren on lidmaatschap for update to authenticated using (is_platformbeheerder()) with check (is_platformbeheerder());

-- ---------------------------------------------------------------- magazijn en plattegrond
create policy magazijn_lezen on magazijn for select to authenticated using (magazijn_zichtbaar(id) or is_platformbeheerder());
create policy magazijn_beheren on magazijn for all to authenticated using (is_platformbeheerder()) with check (is_platformbeheerder());
create policy magazijn_klant_lezen on magazijn_klant for select to authenticated using (magazijn_zichtbaar(magazijn_id) or is_platformbeheerder());
create policy magazijn_klant_beheren on magazijn_klant for all to authenticated using (is_platformbeheerder()) with check (is_platformbeheerder());

create policy zone_lezen on zone for select to authenticated using (mijn_niveau(magazijn_org(magazijn_id), 'plattegrond') >= 1);
create policy zone_beheren on zone for update to authenticated
  using (heeft_recht(magazijn_org(magazijn_id), 'magazijn_inrichting', 'wijzigen')) with check (heeft_recht(magazijn_org(magazijn_id), 'magazijn_inrichting', 'wijzigen'));
create policy locatie_lezen on locatie for select to authenticated using (
  mijn_niveau(magazijn_org(magazijn_id), 'plattegrond') >= 1
  or exists (select 1 from magazijn_klant k where k.magazijn_id = locatie.magazijn_id and heeft_recht(k.organisatie_id, 'plattegrond', 'bekijken')));
create policy dock_lezen on dock for select to authenticated using (exists (select 1 from locatie l where l.id = dock.locatie_id));

-- ---------------------------------------------------------------- producten en leveranciers
create or replace function product_zichtbaar(p_eigenaar uuid) returns boolean
language sql stable security definer set search_path = manet, pg_temp as $$
  select heeft_recht(p_eigenaar, 'assortiment', 'bekijken')
      or exists (select 1 from magazijn m join magazijn_klant k on k.magazijn_id = m.id where k.organisatie_id = p_eigenaar and lid_van(m.uitvoerder_id))
      or exists (select 1 from verkooporder o where o.verkoper_id = p_eigenaar and lid_van(o.koper_id));
$$;
create policy leverancier_lezen on leverancier for select to authenticated using (heeft_recht(eigenaar_id, 'assortiment', 'bekijken'));
create policy leverancier_schrijven on leverancier for insert to authenticated with check (heeft_recht(eigenaar_id, 'assortiment', 'wijzigen'));
create policy leverancier_wijzigen on leverancier for update to authenticated using (heeft_recht(eigenaar_id, 'assortiment', 'wijzigen')) with check (heeft_recht(eigenaar_id, 'assortiment', 'wijzigen'));

create policy product_lezen on product for select to authenticated using (product_zichtbaar(eigenaar_id));
create policy product_schrijven on product for insert to authenticated with check (heeft_recht(eigenaar_id, 'assortiment', 'wijzigen'));
create policy product_wijzigen on product for update to authenticated using (heeft_recht(eigenaar_id, 'assortiment', 'wijzigen')) with check (heeft_recht(eigenaar_id, 'assortiment', 'wijzigen'));
create policy barcode_lezen on product_barcode for select to authenticated using (product_zichtbaar(eigenaar_id));
create policy barcode_beheren on product_barcode for all to authenticated using (heeft_recht(eigenaar_id, 'assortiment', 'wijzigen')) with check (heeft_recht(eigenaar_id, 'assortiment', 'wijzigen'));
create policy foto_lezen on product_foto for select to authenticated using (exists (select 1 from product p where p.id = product_foto.product_id));
create policy foto_beheren on product_foto for all to authenticated
  using (exists (select 1 from product p where p.id = product_foto.product_id and heeft_recht(p.eigenaar_id, 'assortiment', 'wijzigen')))
  with check (exists (select 1 from product p where p.id = product_foto.product_id and heeft_recht(p.eigenaar_id, 'assortiment', 'wijzigen')));

-- inkoop- en verkoopprijs strikt gescheiden
create policy inkoopprijs_lezen on inkoopprijs for select to authenticated
  using (exists (select 1 from product p where p.id = inkoopprijs.product_id and heeft_recht(p.eigenaar_id, 'inkoopprijs', 'bekijken')));
create policy inkoopprijs_beheren on inkoopprijs for all to authenticated
  using (exists (select 1 from product p where p.id = inkoopprijs.product_id and heeft_recht(p.eigenaar_id, 'inkoopprijs', 'wijzigen')))
  with check (exists (select 1 from product p where p.id = inkoopprijs.product_id and heeft_recht(p.eigenaar_id, 'inkoopprijs', 'wijzigen')));
create policy verkoopprijs_lezen on verkoopprijs for select to authenticated
  using (exists (select 1 from product p where p.id = verkoopprijs.product_id and heeft_recht(p.eigenaar_id, 'verkoopprijs', 'bekijken')));
create policy verkoopprijs_beheren on verkoopprijs for all to authenticated
  using (exists (select 1 from product p where p.id = verkoopprijs.product_id and heeft_recht(p.eigenaar_id, 'verkoopprijs', 'wijzigen')))
  with check (exists (select 1 from product p where p.id = verkoopprijs.product_id and heeft_recht(p.eigenaar_id, 'verkoopprijs', 'wijzigen')));

-- ---------------------------------------------------------------- orders
create policy verkooporder_lezen on verkooporder for select to authenticated using (
  heeft_recht(verkoper_id, 'verkooporders', 'bekijken') or heeft_recht(koper_id, 'verkooporders', 'bekijken')
  or (magazijn_id is not null and mijn_niveau(magazijn_org(magazijn_id), 'magazijntaken') >= 1)
  or (magazijn_id is not null and mijn_niveau(magazijn_org(magazijn_id), 'transport') >= 2));
create policy verkooporder_regel_lezen on verkooporder_regel for select to authenticated using (exists (select 1 from verkooporder o where o.id = verkooporder_regel.order_id));
create policy inkooporder_lezen on inkooporder for select to authenticated using (
  heeft_recht(koper_id, 'inkooporders', 'bekijken') or (magazijn_id is not null and mijn_niveau(magazijn_org(magazijn_id), 'magazijntaken') >= 1));
create policy inkooporder_schrijven on inkooporder for insert to authenticated with check (heeft_recht(koper_id, 'inkooporders', 'wijzigen'));
create policy inkooporder_wijzigen on inkooporder for update to authenticated using (heeft_recht(koper_id, 'inkooporders', 'wijzigen')) with check (heeft_recht(koper_id, 'inkooporders', 'wijzigen'));
create policy inkooporder_regel_lezen on inkooporder_regel for select to authenticated using (exists (select 1 from inkooporder o where o.id = inkooporder_regel.order_id));
create policy inkooporder_regel_beheren on inkooporder_regel for all to authenticated
  using (exists (select 1 from inkooporder o where o.id = inkooporder_regel.order_id and heeft_recht(o.koper_id, 'inkooporders', 'wijzigen') and o.status = 'concept'))
  with check (exists (select 1 from inkooporder o where o.id = inkooporder_regel.order_id and heeft_recht(o.koper_id, 'inkooporders', 'wijzigen') and o.status = 'concept'));

-- ---------------------------------------------------------------- taken, uitzonderingen en voorraad
-- Een medewerker met "alleen eigen taken" ziet alleen taken die aan hem of haar zijn toegewezen.
create policy taak_lezen on magazijntaak for select to authenticated using (
  mijn_niveau(magazijn_org(magazijn_id), 'magazijntaken') >= 2 or toegewezen_aan = auth.uid()
  or (verkooporder_id is not null and exists (select 1 from verkooporder o where o.id = magazijntaak.verkooporder_id and heeft_recht(o.verkoper_id, 'verkooporders', 'bekijken'))));
create policy taakregel_lezen on taakregel for select to authenticated using (exists (select 1 from magazijntaak t where t.id = taakregel.taak_id));

create policy uitzondering_lezen on uitzondering for select to authenticated using (
  mijn_niveau(magazijn_org(magazijn_id), 'uitzonderingen') >= 2 or gemeld_door = auth.uid()
  or exists (select 1 from magazijntaak t where t.id = uitzondering.taak_id and t.toegewezen_aan = auth.uid()));

create policy voorraad_lezen on voorraad for select to authenticated using (
  mijn_niveau(magazijn_org(magazijn_id), 'voorraad') >= 2 or heeft_recht(eigenaar_id, 'voorraad', 'bekijken')
  or exists (select 1 from taakregel tr join magazijntaak t on t.id = tr.taak_id
             where t.toegewezen_aan = auth.uid() and t.status not in ('voltooid', 'verzonden') and voorraad.locatie_id in (tr.van_locatie_id, tr.naar_locatie_id)));
create policy mutatie_lezen on voorraadmutatie for select to authenticated using (
  mijn_niveau(magazijn_org(magazijn_id), 'voorraad') >= 2 or heeft_recht(eigenaar_id, 'voorraad', 'bekijken') or gebruiker_id = auth.uid());

-- ---------------------------------------------------------------- zendingen en transport
create or replace function zending_zichtbaar(p_zending uuid) returns boolean
language sql stable security definer set search_path = manet, pg_temp as $$
  select exists (select 1 from zending z join verkooporder o on o.id = z.verkooporder_id where z.id = p_zending and (
           heeft_recht(o.verkoper_id, 'verkooporders', 'bekijken') or heeft_recht(o.koper_id, 'verkooporders', 'bekijken')
           or (o.magazijn_id is not null and (mijn_niveau(magazijn_org(o.magazijn_id), 'transport') >= 2 or mijn_niveau(magazijn_org(o.magazijn_id), 'magazijntaken') >= 1))))
      or exists (select 1 from transportopdracht t where t.zending_id = p_zending and t.status <> 'geannuleerd' and (
           heeft_recht(t.uitvoerder_id, 'transport', 'bekijken')
           or exists (select 1 from rit r where r.id = t.rit_id and r.chauffeur_id = auth.uid())));
$$;
create policy zending_lezen on zending for select to authenticated using (zending_zichtbaar(id));
create policy colli_lezen on colli for select to authenticated using (zending_zichtbaar(zending_id));
create policy transportopdracht_lezen on transportopdracht for select to authenticated using (
  heeft_recht(opdrachtgever_id, 'transport', 'bekijken') or heeft_recht(uitvoerder_id, 'transport', 'bekijken')
  or exists (select 1 from rit r where r.id = transportopdracht.rit_id and r.chauffeur_id = auth.uid())
  or exists (select 1 from zending z join verkooporder o on o.id = z.verkooporder_id where z.id = transportopdracht.zending_id and o.magazijn_id is not null
             and mijn_niveau(magazijn_org(o.magazijn_id), 'docks_planning') >= 2));
-- een chauffeur ziet alleen eigen ritten; een externe vervoerder alleen eigen ritten en opdrachten
create policy rit_lezen on rit for select to authenticated using (chauffeur_id = auth.uid() or heeft_recht(uitvoerder_id, 'ritten', 'bekijken'));
create policy rit_beheren on rit for all to authenticated using (heeft_recht(uitvoerder_id, 'ritten', 'wijzigen')) with check (heeft_recht(uitvoerder_id, 'ritten', 'wijzigen'));
create policy dock_afspraak_lezen on dock_afspraak for select to authenticated using (
  exists (select 1 from locatie l where l.id = dock_afspraak.dock_id and mijn_niveau(magazijn_org(l.magazijn_id), 'plattegrond') >= 1));
create policy dock_afspraak_wijzigen on dock_afspraak for update to authenticated
  using (exists (select 1 from locatie l where l.id = dock_afspraak.dock_id and heeft_recht(magazijn_org(l.magazijn_id), 'docks_planning', 'wijzigen')))
  with check (exists (select 1 from locatie l where l.id = dock_afspraak.dock_id and heeft_recht(magazijn_org(l.magazijn_id), 'docks_planning', 'wijzigen')));
create policy document_lezen on document for select to authenticated using (
  (zending_id is not null and zending_zichtbaar(zending_id))
  or (verkooporder_id is not null and exists (select 1 from verkooporder o where o.id = document.verkooporder_id)));
create policy document_pod on document for insert to authenticated with check (
  aangemaakt_door = auth.uid() and soort in ('pod', 'cmr') and zending_id is not null and zending_zichtbaar(zending_id));

-- ---------------------------------------------------------------- scanners en printers
create policy pool_lezen on scannerpool for select to authenticated using (lid_van(organisatie_id) or is_platformbeheerder());
create policy pool_beheren on scannerpool for all to authenticated using (heeft_recht(organisatie_id, 'scanners', 'wijzigen')) with check (heeft_recht(organisatie_id, 'scanners', 'wijzigen'));
create policy scanner_lezen on scanner for select to authenticated using (
  exists (select 1 from scannerpool p where p.id = scanner.pool_id and (mijn_niveau(p.organisatie_id, 'scanners') >= 1 or is_platformbeheerder())));
create policy scanner_beheren on scanner for insert to authenticated with check (
  exists (select 1 from scannerpool p where p.id = scanner.pool_id and heeft_recht(p.organisatie_id, 'scanners', 'wijzigen')));
create policy scanner_wijzigen on scanner for update to authenticated
  using (exists (select 1 from scannerpool p where p.id = scanner.pool_id and heeft_recht(p.organisatie_id, 'scanners', 'wijzigen')))
  with check (exists (select 1 from scannerpool p where p.id = scanner.pool_id and heeft_recht(p.organisatie_id, 'scanners', 'wijzigen')));
create policy toewijzing_lezen on scannertoewijzing for select to authenticated using (
  gebruiker_id = auth.uid() or exists (select 1 from scanner s join scannerpool p on p.id = s.pool_id where s.id = scannertoewijzing.scanner_id and heeft_recht(p.organisatie_id, 'scanners', 'bekijken')));
create policy overdracht_lezen on scannerpool_overdracht for select to authenticated using (
  is_platformbeheerder() or exists (select 1 from scannerpool p where p.id in (scannerpool_overdracht.van_pool_id, scannerpool_overdracht.naar_pool_id) and heeft_recht(p.organisatie_id, 'scanners', 'bekijken')));
create policy scan_lezen on scan for select to authenticated using (gebruiker_id = auth.uid() or heeft_recht(organisatie_id, 'scanners', 'bekijken'));

create policy werkplek_lezen on werkplek for select to authenticated using (mijn_niveau(magazijn_org(magazijn_id), 'plattegrond') >= 1);
create policy printer_lezen on printer for select to authenticated using (exists (select 1 from werkplek w where w.id = printer.werkplek_id));
create policy printer_beheren on printer for all to authenticated
  using (exists (select 1 from werkplek w where w.id = printer.werkplek_id and heeft_recht(magazijn_org(w.magazijn_id), 'printers', 'wijzigen')))
  with check (exists (select 1 from werkplek w where w.id = printer.werkplek_id and heeft_recht(magazijn_org(w.magazijn_id), 'printers', 'wijzigen')));
create policy sjabloon_lezen on labelsjabloon for select to authenticated using (organisatie_id is null or lid_van(organisatie_id));
create policy sjabloon_beheren on labelsjabloon for all to authenticated using (is_platformbeheerder()) with check (is_platformbeheerder());
create policy printopdracht_lezen on printopdracht for select to authenticated using (
  aangemaakt_door = auth.uid() or exists (select 1 from printer p join werkplek w on w.id = p.werkplek_id where p.id = printopdracht.printer_id
                                          and heeft_recht(magazijn_org(w.magazijn_id), 'printers', 'bekijken')));

-- ---------------------------------------------------------------- logboek: lezen per organisatie, nooit wijzigen
create policy logboek_lezen on logboek for select to authenticated using (
  (organisatie_id is not null and heeft_recht(organisatie_id, 'logboek', 'bekijken')) or (organisatie_id is null and is_platformbeheerder()));

-- rechten op functies: alleen ingelogde gebruikers
revoke all on all functions in schema manet from public, anon;
grant execute on all functions in schema manet to authenticated;
grant select on all tables in schema manet to authenticated;
grant insert, update on leverancier, product, product_barcode, product_foto, inkoopprijs, verkoopprijs, inkooporder, inkooporder_regel,
  lidmaatschap, profiel, zone, rit, dock_afspraak, document, scannerpool, scanner, printer, organisatie, vestiging, magazijn, magazijn_klant,
  rol, rol_recht, labelsjabloon to authenticated;
grant delete on product_barcode, product_foto, inkooporder_regel to authenticated;

reset search_path;
