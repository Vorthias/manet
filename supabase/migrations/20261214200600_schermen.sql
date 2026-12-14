set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- MANET: lees- en schrijffuncties voor kantoor, planning, assortiment en accountbeheer.
-- Security invoker waar het kan, zodat de row level security blijft gelden.

-- Medewerkers die taken mogen uitvoeren in dit magazijn (voor de teamleider bij het toewijzen).
create or replace function uitvoerders(p_magazijn uuid) returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('gebruiker_id', l.gebruiker_id, 'naam', coalesce(p.weergavenaam, 'Onbekend'), 'rol', r.naam,
           'open_taken', (select count(*) from magazijntaak t where t.toegewezen_aan = l.gebruiker_id and t.status in ('toegewezen', 'in_uitvoering')))
           order by p.weergavenaam), '[]'::jsonb)
  from lidmaatschap l join rol r on r.code = l.rol_code left join profiel p on p.gebruiker_id = l.gebruiker_id
  where l.status = 'actief' and l.organisatie_id = (select uitvoerder_id from magazijn where id = p_magazijn)
    and exists (select 1 from rol_recht rr where rr.rol_code = l.rol_code and rr.recht = 'taak_uitvoeren' and rr.niveau <> 'geen');
$$;

-- Orders met hun status in alle stappen (zelfde bron als order_volgen).
create or replace function orders_overzicht() returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(v) || jsonb_build_object(
           'verkoper', (select o.naam from organisatie o where o.id = v.verkoper_id),
           'koper', (select o.naam from organisatie o where o.id = v.koper_id),
           'regels', (select count(*) from verkooporder_regel r where r.order_id = v.order_id))
         order by v.leverdatum nulls last, v.nummer), '[]'::jsonb)
  from order_volgen v;
$$;

-- Open uitzonderingen in een magazijn.
create or replace function uitzonderingen(p_magazijn uuid) returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'soort', u.soort, 'status', u.status, 'toelichting', u.toelichting, 'gemeld_op', u.gemeld_op,
           'locatie', (select l.code from locatie l where l.id = u.locatie_id), 'locatie_id', u.locatie_id,
           'taak', (select t.nummer from magazijntaak t where t.id = u.taak_id),
           'door', (select p.weergavenaam from profiel p where p.gebruiker_id = u.gemeld_door)) order by u.gemeld_op desc), '[]'::jsonb)
  from uitzondering u where u.magazijn_id = p_magazijn and u.status <> 'opgelost';
$$;

-- Transport: opdrachten, ritten en docks die de gebruiker mag zien.
create or replace function transport_overzicht() returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select jsonb_build_object(
    'opdrachten', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'status', t.status, 'modaliteit', t.modaliteit,
                    'zending_id', t.zending_id, 'order', (select o.nummer from zending z join verkooporder o on o.id = z.verkooporder_id where z.id = t.zending_id),
                    'zendingstatus', (select z.status from zending z where z.id = t.zending_id),
                    'uitvoerder', (select o.naam from organisatie o where o.id = t.uitvoerder_id), 'uitvoerder_id', t.uitvoerder_id,
                    'dock', (select l.code from locatie l where l.id = t.dock_id), 'rit_id', t.rit_id,
                    'ritdatum', (select r.datum from rit r where r.id = t.rit_id)) order by t.aangemaakt_op desc)
                   from transportopdracht t where t.status <> 'geannuleerd'), '[]'::jsonb),
    'ritten', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'datum', r.datum, 'status', r.status, 'voertuig', r.voertuig, 'uitvoerder_id', r.uitvoerder_id,
                    'chauffeur', (select p.weergavenaam from profiel p where p.gebruiker_id = r.chauffeur_id),
                    'opdrachten', (select count(*) from transportopdracht t where t.rit_id = r.id)) order by r.datum desc)
                   from rit r), '[]'::jsonb));
$$;

-- Assortiment van een eigenaar: producten met barcodes. Prijzen alleen als de rol ze mag zien (row level security).
create or replace function producten(p_eigenaar uuid) returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'sku', p.sku, 'naam', p.naam, 'merk', p.merk, 'categorie', p.categorie,
           'eenheid', p.eenheid, 'verpakking', p.verpakking, 'status', p.status, 'testmodus', p.testmodus,
           'barcodes', coalesce((select jsonb_agg(jsonb_build_object('barcode', b.barcode, 'soort', b.soort, 'inhoud', b.inhoud_aantal)) from product_barcode b where b.product_id = p.id), '[]'::jsonb),
           'inkoopprijs', (select jsonb_build_object('centen', i.prijs_centen, 'valuta', i.valuta) from inkoopprijs i where i.product_id = p.id order by i.geldig_van desc nulls last limit 1),
           'verkoopprijs', (select jsonb_build_object('centen', v.prijs_centen, 'valuta', v.valuta) from verkoopprijs v where v.product_id = p.id order by v.geldig_van desc nulls last limit 1),
           'fotos', (select count(*) from product_foto f where f.product_id = p.id)) order by p.naam), '[]'::jsonb)
  from product p where p.eigenaar_id = p_eigenaar;
$$;

create or replace function leveranciers(p_eigenaar uuid) returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'naam', l.naam, 'land', l.land, 'contactpersoon', l.contactpersoon,
           'email', l.email, 'telefoon', l.telefoon, 'status', l.status, 'testmodus', l.testmodus) order by l.naam), '[]'::jsonb)
  from leverancier l where l.eigenaar_id = p_eigenaar;
$$;

-- Product opslaan met barcodes en prijzen in een keer. Inkoop- en verkoopprijs blijven aparte regels.
-- De controles (GTIN-controlecijfer, rechten per prijs) doen de tabellen en de row level security.
create or replace function bewaar_product(p jsonb) returns uuid
language plpgsql security invoker set search_path = manet, pg_temp as $$
declare v uuid; b jsonb;
begin
  perform eis(length(coalesce(trim(p ->> 'sku'), '')) > 0 and length(coalesce(trim(p ->> 'naam'), '')) > 0, 'SKU en naam zijn verplicht');
  insert into product (eigenaar_id, sku, naam, omschrijving, merk, categorie, eenheid, verpakking, temperatuur, standaard_locatie_id, status, testmodus)
  values ((p ->> 'eigenaar_id')::uuid, trim(p ->> 'sku'), trim(p ->> 'naam'), nullif(p ->> 'omschrijving', ''), nullif(p ->> 'merk', ''),
          nullif(p ->> 'categorie', ''), coalesce(nullif(p ->> 'eenheid', ''), 'stuk'), coalesce(p -> 'verpakking', '[]'::jsonb), nullif(p ->> 'temperatuur', ''),
          nullif(p ->> 'standaard_locatie_id', '')::uuid, coalesce(nullif(p ->> 'status', ''), 'concept'), coalesce((p ->> 'testmodus')::boolean, false))
  returning id into v;
  for b in select * from jsonb_array_elements(coalesce(p -> 'barcodes', '[]'::jsonb)) loop
    insert into product_barcode (product_id, eigenaar_id, barcode, soort, inhoud_aantal)
    values (v, (p ->> 'eigenaar_id')::uuid, trim(b ->> 'barcode'), b ->> 'soort', coalesce(nullif(b ->> 'inhoud', '')::numeric, 1));
  end loop;
  if nullif(p ->> 'inkoopprijs_centen', '') is not null then
    insert into inkoopprijs (product_id, leverancier_id, prijs_centen, valuta)
    values (v, nullif(p ->> 'leverancier_id', '')::uuid, (p ->> 'inkoopprijs_centen')::bigint, coalesce(p ->> 'inkoop_valuta', 'MAD'));
  end if;
  if nullif(p ->> 'verkoopprijs_centen', '') is not null then
    insert into verkoopprijs (product_id, prijs_centen, valuta) values (v, (p ->> 'verkoopprijs_centen')::bigint, coalesce(p ->> 'verkoop_valuta', 'MAD'));
  end if;
  return v;
end $$;

create or replace function bewaar_leverancier(p jsonb) returns uuid
language plpgsql security invoker set search_path = manet, pg_temp as $$
declare v uuid;
begin
  perform eis(length(coalesce(trim(p ->> 'naam'), '')) > 0, 'Naam is verplicht');
  insert into leverancier (eigenaar_id, naam, land, contactpersoon, email, telefoon, status, testmodus)
  values ((p ->> 'eigenaar_id')::uuid, trim(p ->> 'naam'), nullif(p ->> 'land', ''), nullif(p ->> 'contactpersoon', ''), nullif(p ->> 'email', ''),
          nullif(p ->> 'telefoon', ''), 'actief', coalesce((p ->> 'testmodus')::boolean, false))
  returning id into v;
  return v;
end $$;

-- Accountaanvragen voor de platformbeheerder.
create or replace function aanvragen() returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'naam', (select p.weergavenaam from profiel p where p.gebruiker_id = l.gebruiker_id),
           'organisatie', o.naam, 'soort', o.soort, 'rol', r.naam, 'status', l.status, 'aangemaakt_op', l.aangemaakt_op,
           'aangevraagd_door', (select p.weergavenaam from profiel p where p.gebruiker_id = l.aangevraagd_door)) order by l.aangemaakt_op), '[]'::jsonb)
  from lidmaatschap l join organisatie o on o.id = l.organisatie_id join rol r on r.code = l.rol_code
  where l.status = 'aangevraagd' and is_platformbeheerder();
$$;

create or replace function keur_lidmaatschap(p_id uuid, p_actie text) returns void
language plpgsql security invoker set search_path = manet, pg_temp as $$
declare n int;
begin
  perform eis(p_actie in ('goedkeuren', 'afwijzen'), 'Onbekende actie');
  update lidmaatschap set status = case p_actie when 'goedkeuren' then 'actief' else 'beeindigd' end,
         goedgekeurd_door = auth.uid(), goedgekeurd_op = now()
   where id = p_id and status = 'aangevraagd';
  get diagnostics n = row_count;
  perform eis(n = 1, 'Alleen de platformbeheerder keurt accounts goed');
end $$;

-- De scanner die nu aan mij is toegewezen (een scanner hoort bij een persoon tegelijk).
create or replace function mijn_scanner() returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select (select jsonb_build_object('id', s.id, 'serienummer', s.serienummer, 'model', s.model, 'verbinding', s.verbinding,
                 'pool', p.naam, 'afdeling', p.afdeling, 'organisatie_id', p.organisatie_id, 'sinds', lower(t.periode))
          from scannertoewijzing t join scanner s on s.id = t.scanner_id join scannerpool p on p.id = s.pool_id
          where t.gebruiker_id = auth.uid() and upper_inf(t.periode) limit 1);
$$;
revoke all on function mijn_scanner() from public, anon;
grant execute on function mijn_scanner() to authenticated;

revoke all on function uitvoerders(uuid), orders_overzicht(), uitzonderingen(uuid), transport_overzicht(), producten(uuid), leveranciers(uuid),
  bewaar_product(jsonb), bewaar_leverancier(jsonb), aanvragen(), keur_lidmaatschap(uuid, text) from public, anon;
grant execute on function uitvoerders(uuid), orders_overzicht(), uitzonderingen(uuid), transport_overzicht(), producten(uuid), leveranciers(uuid),
  bewaar_product(jsonb), bewaar_leverancier(jsonb), aanvragen(), keur_lidmaatschap(uuid, text) to authenticated;

reset search_path;
