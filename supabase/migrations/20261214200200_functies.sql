set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- MANET functies: plattegrond inlezen, locaties maken, voorraad boeken, orderstroom, taken, zendingen, docks, scanners, printers.
-- Alle functies controleren zelf de rechten (security definer) en schrijven via de logboek-triggers.

-- ============================================================ hulp
create or replace function eis(voorwaarde boolean, melding text) returns void language plpgsql as $$
begin
  if not coalesce(voorwaarde, false) then raise exception '%', melding using errcode = '42501'; end if;
end $$;

-- ============================================================ plattegrond
-- Leest plattegrond.json (uit PlattegrondDC) in. Alles komt binnen als concept; niets wordt bedacht.
create or replace function importeer_plattegrond(p_magazijn uuid, p_plan jsonb) returns jsonb
language plpgsql security definer set search_path = manet, pg_temp as $$
declare jz jsonb; jg jsonb; jd jsonb; jb jsonb; jy jsonb; jw jsonb; v_zone uuid; v_loc uuid; n int := 0;
begin
  perform eis(heeft_recht(magazijn_org(p_magazijn), 'magazijn_inrichting', 'wijzigen') or is_platformbeheerder(), 'Geen recht om de plattegrond in te lezen');
  update magazijn set plattegrond_bron = p_plan ->> 'bron' where id = p_magazijn;
  for jz in select * from jsonb_array_elements(p_plan -> 'zones') loop
    insert into zone (magazijn_id, code, naam, groep, x, y, w, h, temperatuur)
    values (p_magazijn, jz ->> 'code', jz ->> 'naam', jz ->> 'groep', (jz ->> 'x')::numeric, (jz ->> 'y')::numeric, (jz ->> 'w')::numeric, (jz ->> 'h')::numeric, nullif(jz ->> 'temperatuur', ''))
    on conflict (magazijn_id, code) do nothing;
  end loop;
  for jg in select * from jsonb_array_elements(p_plan -> 'gangen') loop
    select id into v_zone from zone where magazijn_id = p_magazijn and code = jg ->> 'zone';
    insert into locatie (magazijn_id, zone_id, code, soort, gang, x, y, w, h)
    values (p_magazijn, v_zone, jg ->> 'code', 'gang', jg ->> 'nr', (jg ->> 'x')::numeric - 0.5, (jg ->> 'y0')::numeric, 1, (jg ->> 'y1')::numeric - (jg ->> 'y0')::numeric)
    on conflict (magazijn_id, code) do nothing;
    n := n + 1;
  end loop;
  for jd in select * from jsonb_array_elements(p_plan -> 'docks') loop
    continue when jd ->> 'code' is null;  -- gelijkvloerse deur: code nog te bevestigen
    insert into locatie (magazijn_id, code, soort, x, y, w, h)
    values (p_magazijn, jd ->> 'code', 'dock', (jd ->> 'x')::numeric, (jd ->> 'y')::numeric, (jd ->> 'w')::numeric, (jd ->> 'h')::numeric)
    on conflict (magazijn_id, code) do nothing returning id into v_loc;
    if v_loc is not null then insert into dock (locatie_id, richting) values (v_loc, jd ->> 'richting'); end if;
    v_loc := null;
  end loop;
  for jb in select * from jsonb_array_elements(p_plan -> 'banen') loop
    select id into v_zone from zone where magazijn_id = p_magazijn and code = jb ->> 'zone';
    insert into locatie (magazijn_id, zone_id, code, soort, x, y, w, h)
    values (p_magazijn, v_zone, jb ->> 'code', 'baan', (jb ->> 'x')::numeric, (jb ->> 'y')::numeric, (jb ->> 'w')::numeric, (jb ->> 'h')::numeric)
    on conflict (magazijn_id, code) do nothing;
  end loop;
  for jb in select * from jsonb_array_elements(p_plan -> 'bulkvakken') loop
    select id into v_zone from zone where magazijn_id = p_magazijn and code = 'B';
    insert into locatie (magazijn_id, zone_id, code, soort, x, y, w, h)
    values (p_magazijn, v_zone, jb ->> 'code', 'bulkvak', (jb ->> 'x')::numeric, (jb ->> 'y')::numeric, (jb ->> 'w')::numeric, (jb ->> 'h')::numeric)
    on conflict (magazijn_id, code) do nothing;
  end loop;
  for jy in select * from jsonb_array_elements(coalesce(p_plan -> 'yard', '[]'::jsonb) || coalesce(p_plan -> 'poorten', '[]'::jsonb)) loop
    insert into locatie (magazijn_id, code, soort, x, y, w, h)
    values (p_magazijn, jy ->> 'code', case when jy ->> 'code' like 'POORT%' then 'poort' else 'yard' end,
            (jy ->> 'x')::numeric, (jy ->> 'y')::numeric, (jy ->> 'w')::numeric, (jy ->> 'h')::numeric)
    on conflict (magazijn_id, code) do nothing;
  end loop;
  for jw in select * from jsonb_array_elements(p_plan -> 'werkplekken') loop
    select id into v_zone from zone where magazijn_id = p_magazijn and code = jw ->> 'zone';
    insert into locatie (magazijn_id, zone_id, code, soort, x, y, w, h)
    values (p_magazijn, v_zone, jw ->> 'code', 'werkplek', (jw ->> 'x')::numeric - 1, (jw ->> 'y')::numeric - 1, 2, 2)
    on conflict (magazijn_id, code) do nothing returning id into v_loc;
    insert into werkplek (magazijn_id, locatie_id, code, naam)
    values (p_magazijn, coalesce(v_loc, (select id from locatie where magazijn_id = p_magazijn and code = jw ->> 'code')), jw ->> 'code', jw ->> 'naam')
    on conflict (magazijn_id, code) do nothing;
    v_loc := null;
  end loop;
  -- voorstel: gepickte goederen gaan naar de inpakwerkplek van de plattegrond; de Magazijn Manager kan dit wijzigen
  update magazijn set inpak_locatie_id = coalesce(inpak_locatie_id, (select id from locatie where magazijn_id = p_magazijn and code = 'WP-INPAK'))
   where id = p_magazijn;
  return jsonb_build_object('zones', (select count(*) from zone where magazijn_id = p_magazijn),
                            'locaties', (select count(*) from locatie where magazijn_id = p_magazijn),
                            'docks', (select count(*) from dock d join locatie l on l.id = d.locatie_id where l.magazijn_id = p_magazijn));
end $$;

-- Maakt vakken in een gang volgens zone-gang-stelling-schap-vak. Aantallen komen van de stellingleverancier; vakken starten als concept.
create or replace function maak_vakken(p_magazijn uuid, p_gang text, p_stellingen int, p_schappen int, p_vakken int, p_soort text default 'palletvak') returns int
language plpgsql security definer set search_path = manet, pg_temp as $$
declare g locatie; s int; sc int; v int; n int := 0; zcode text; bay numeric;
begin
  perform eis(heeft_recht(magazijn_org(p_magazijn), 'magazijn_inrichting', 'wijzigen'), 'Geen recht om locaties te beheren');
  perform eis(p_stellingen between 1 and 99 and p_schappen between 1 and 9 and p_vakken between 1 and 9, 'Ongeldige aantallen');
  select * into g from locatie where magazijn_id = p_magazijn and code = p_gang and soort = 'gang';
  perform eis(g.id is not null, 'Gang bestaat niet op de plattegrond');
  select code into zcode from zone where id = g.zone_id;
  bay := g.h / p_stellingen;
  for s in 1 .. p_stellingen loop
    for sc in 1 .. p_schappen loop
      for v in 1 .. p_vakken loop
        insert into locatie (magazijn_id, zone_id, code, soort, gang, stelling, schap, vak, x, y, w, h)
        values (p_magazijn, g.zone_id, format('%s-%s-%s-%s-%s', zcode, g.gang, lpad(s::text, 2, '0'), sc, v), p_soort, g.gang,
                lpad(s::text, 2, '0'), sc::text, v::text, g.x, g.y + (s - 1) * bay, g.w, bay)
        on conflict (magazijn_id, code) do nothing;
        if found then n := n + 1; end if;
      end loop;
    end loop;
  end loop;
  return n;
end $$;

-- Blokkeren of vrijgeven van een locatie of dock, altijd met reden
create or replace function zet_locatiestatus(p_locatie uuid, p_status text, p_reden text default null) returns void
language plpgsql security definer set search_path = manet, pg_temp as $$
declare m uuid;
begin
  select magazijn_id into m from locatie where id = p_locatie;
  perform eis(heeft_recht(magazijn_org(m), 'magazijn_inrichting', 'wijzigen'), 'Geen recht om locaties te beheren');
  perform eis(p_status <> 'geblokkeerd' or length(coalesce(trim(p_reden), '')) > 2, 'Geef een reden voor de blokkade');
  update locatie set status = p_status, blokkade_reden = case when p_status = 'geblokkeerd' then p_reden end where id = p_locatie;
  update dock set geblokkeerd = (p_status = 'geblokkeerd'), blokkade_reden = case when p_status = 'geblokkeerd' then p_reden end where locatie_id = p_locatie;
end $$;

-- ============================================================ voorraad boeken (de enige weg om voorraad te veranderen)
create or replace function boek_mutatie(p jsonb) returns jsonb
language plpgsql security definer set search_path = manet, pg_temp as $$
declare
  m magazijn; v_id bigint; bestaand bigint; org uuid; taak magazijntaak; v_soort text := p ->> 'soort';
  aant numeric := (p ->> 'aantal')::numeric; van uuid := nullif(p ->> 'van_locatie_id', '')::uuid; naar uuid := nullif(p ->> 'naar_locatie_id', '')::uuid;
  prod product; v_partij text := coalesce(p ->> 'partij', ''); eig uuid := (p ->> 'eigenaar_id')::uuid; rest numeric;
begin
  select * into m from magazijn where id = (p ->> 'magazijn_id')::uuid;
  perform eis(m.id is not null, 'Onbekend magazijn');
  org := m.uitvoerder_id;
  -- dezelfde sleutel nog een keer (netwerk viel weg): niets opnieuw boeken
  select id into bestaand from voorraadmutatie where idempotentie_sleutel = p ->> 'idempotentie_sleutel';
  if bestaand is not null then return jsonb_build_object('id', bestaand, 'dubbel', true); end if;
  select * into prod from product where id = (p ->> 'product_id')::uuid;
  perform eis(prod.id is not null and prod.testmodus = m.testmodus, 'Testmodus en echte gegevens mogen niet mengen');
  perform eis(exists (select 1 from magazijn_klant k where k.magazijn_id = m.id and k.organisatie_id = eig) or eig = org, 'Eigenaar heeft geen voorraad in dit magazijn');
  if v_soort in ('correctie_plus', 'correctie_min') then
    perform eis(heeft_recht(org, 'voorraadcorrectie', 'wijzigen'), 'Geen recht om voorraad te corrigeren');
    perform eis(length(coalesce(trim(p ->> 'reden'), '')) > 2, 'Een correctie heeft een reden nodig');
  else
    perform eis(mijn_niveau(org, 'taak_uitvoeren') >= 1, 'Geen recht om magazijntaken uit te voeren');
    if p ? 'taak_id' then
      select * into taak from magazijntaak where id = (p ->> 'taak_id')::uuid;
      perform eis(taak.id is not null and taak.magazijn_id = m.id, 'Taak hoort niet bij dit magazijn');
      perform eis(mijn_niveau(org, 'taak_uitvoeren') >= 3 or taak.toegewezen_aan = auth.uid(), 'Deze taak is niet aan jou toegewezen');
      perform eis(taak.status in ('toegewezen', 'in_uitvoering', 'controle_nodig'), 'Taak is niet actief');
    else
      perform eis(mijn_niveau(org, 'taak_uitvoeren') >= 3, 'Kies eerst een taak: een scan zonder taak boekt geen voorraad');
    end if;
  end if;
  perform eis(van is null or exists (select 1 from locatie where id = van and magazijn_id = m.id), 'Van-locatie hoort niet bij dit magazijn');
  perform eis(naar is null or exists (select 1 from locatie where id = naar and magazijn_id = m.id and (locatie.status = 'actief' or locatie.soort = 'quarantaine')),
              'Naar-locatie bestaat niet, is nog concept of is geblokkeerd');
  insert into voorraadmutatie (idempotentie_sleutel, magazijn_id, product_id, eigenaar_id, partij, tht, van_locatie_id, naar_locatie_id, aantal, soort, reden,
                               taak_id, verkooporder_id, inkooporder_id, gebruiker_id, apparaat_id, testmodus)
  values (p ->> 'idempotentie_sleutel', m.id, prod.id, eig, v_partij, nullif(p ->> 'tht', '')::date, van, naar, aant, v_soort, p ->> 'reden',
          nullif(p ->> 'taak_id', '')::uuid, nullif(p ->> 'verkooporder_id', '')::uuid, nullif(p ->> 'inkooporder_id', '')::uuid, auth.uid(),
          nullif(p ->> 'apparaat_id', '')::uuid, m.testmodus)
  on conflict (idempotentie_sleutel) do nothing
  returning id into v_id;
  if v_id is null then
    select id into bestaand from voorraadmutatie where idempotentie_sleutel = p ->> 'idempotentie_sleutel';
    return jsonb_build_object('id', bestaand, 'dubbel', true);
  end if;
  if van is not null then
    update voorraad set aantal = aantal - aant,
           gereserveerd = case when v_soort = 'pick' and (p ? 'verkooporder_id') then greatest(gereserveerd - aant, 0) else gereserveerd end
     where locatie_id = van and product_id = prod.id and eigenaar_id = eig and voorraad.partij = v_partij
     returning aantal into rest;
    perform eis(rest is not null, 'Geen voorraad op de van-locatie');
    perform eis(rest >= 0, 'Te weinig voorraad op de van-locatie');
  end if;
  if naar is not null and v_soort <> 'verzending' then
    insert into voorraad (magazijn_id, locatie_id, product_id, eigenaar_id, partij, tht, aantal, testmodus)
    values (m.id, naar, prod.id, eig, v_partij, nullif(p ->> 'tht', '')::date, aant, m.testmodus)
    on conflict (locatie_id, product_id, eigenaar_id, partij) do update set aantal = voorraad.aantal + excluded.aantal;
  end if;
  if p ? 'taak_id' and p ? 'taakregel_id' then
    update taakregel set gedaan = gedaan + aant where id = (p ->> 'taakregel_id')::uuid and taak_id = (p ->> 'taak_id')::uuid;
  end if;
  return jsonb_build_object('id', v_id, 'dubbel', false);
end $$;

-- ============================================================ orderstroom
create or replace function plaats_order(p jsonb) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare v_id uuid; r jsonb; bron text := p ->> 'bron'; verkoper uuid := (p ->> 'verkoper_id')::uuid; koper uuid := (p ->> 'koper_id')::uuid;
begin
  select id into v_id from verkooporder where idempotentie_sleutel = p ->> 'idempotentie_sleutel';
  if v_id is not null then return v_id; end if;  -- zelfde bestelling opnieuw verstuurd
  perform eis((bron = 'winkel' and heeft_recht(koper, 'verkooporders', 'wijzigen')) or (bron = 'kantoor' and heeft_recht(verkoper, 'verkooporders', 'wijzigen')),
              'Geen recht om deze order te plaatsen');
  insert into verkooporder (nummer, verkoper_id, koper_id, bron, leverdatum, leverafspraak, idempotentie_sleutel, testmodus)
  values (coalesce(p ->> 'nummer', 'WB-' || to_char(now(), 'YYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
          verkoper, koper, bron, nullif(p ->> 'leverdatum', '')::date, p ->> 'leverafspraak', p ->> 'idempotentie_sleutel',
          coalesce((p ->> 'testmodus')::boolean, false))
  returning id into v_id;
  for r in select * from jsonb_array_elements(p -> 'regels') loop
    perform eis(exists (select 1 from product where id = (r ->> 'product_id')::uuid and eigenaar_id = verkoper and status = 'actief'), 'Product is niet actief bij deze groothandel');
    insert into verkooporder_regel (order_id, product_id, aantal) values (v_id, (r ->> 'product_id')::uuid, (r ->> 'aantal')::numeric);
  end loop;
  return v_id;
end $$;

create or replace function controleer_order(p_order uuid, p_magazijn uuid) returns void
language plpgsql security definer set search_path = manet, pg_temp as $$
declare o verkooporder;
begin
  select * into o from verkooporder where id = p_order for update;
  perform eis(heeft_recht(o.verkoper_id, 'order_vrijgeven', 'wijzigen'), 'Geen recht om orders te controleren');
  perform eis(o.status = 'ingediend', 'Order is al gecontroleerd of verder');
  perform eis(exists (select 1 from magazijn_klant where magazijn_id = p_magazijn and organisatie_id = o.verkoper_id), 'Magazijn hoort niet bij deze groothandel');
  update verkooporder set status = 'gecontroleerd', magazijn_id = p_magazijn where id = p_order;
end $$;

-- Vrijgeven: maakt een picktaak uit de bestaande order en reserveert voorraad (oudste houdbaarheid eerst).
create or replace function geef_order_vrij(p_order uuid) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare o verkooporder; t uuid; r verkooporder_regel; v record; nodig numeric; neem numeric;
begin
  select * into o from verkooporder where id = p_order for update;
  perform eis(heeft_recht(o.verkoper_id, 'order_vrijgeven', 'wijzigen'), 'Geen recht om orders vrij te geven');
  if o.status = 'vrijgegeven' then
    return (select id from magazijntaak where verkooporder_id = p_order and soort = 'picken');
  end if;
  perform eis(o.status = 'gecontroleerd' and o.magazijn_id is not null, 'Controleer de order eerst en kies een magazijn');
  insert into magazijntaak (magazijn_id, soort, status, verkooporder_id, prioriteit, deadline, testmodus)
  values (o.magazijn_id, 'picken', 'wacht_op_toewijzing', o.id, o.prioriteit, o.leverdatum, o.testmodus)
  on conflict (verkooporder_id, soort) where verkooporder_id is not null do nothing
  returning id into t;
  if t is null then return (select id from magazijntaak where verkooporder_id = p_order and soort = 'picken'); end if;
  for r in select * from verkooporder_regel where order_id = o.id loop
    nodig := r.aantal - r.gereserveerd;
    for v in select vr.* from voorraad vr join locatie l on l.id = vr.locatie_id
             where vr.magazijn_id = o.magazijn_id and vr.product_id = r.product_id and vr.eigenaar_id = o.verkoper_id
               and l.soort in ('pickvak', 'palletvak', 'bulkvak') and l.status = 'actief' and vr.aantal - vr.gereserveerd > 0
             order by vr.tht nulls last, l.code for update of vr loop
      exit when nodig <= 0;
      neem := least(nodig, v.aantal - v.gereserveerd);
      update voorraad set gereserveerd = gereserveerd + neem where locatie_id = v.locatie_id and product_id = v.product_id and eigenaar_id = v.eigenaar_id and partij = v.partij;
      insert into taakregel (taak_id, orderregel_id, product_id, van_locatie_id, naar_locatie_id, verwacht)
      values (t, r.id, r.product_id, v.locatie_id, (select inpak_locatie_id from magazijn where id = o.magazijn_id), neem);
      update verkooporder_regel set gereserveerd = gereserveerd + neem where id = r.id;
      nodig := nodig - neem;
    end loop;
    if nodig > 0 then
      insert into taakregel (taak_id, orderregel_id, product_id, verwacht) values (t, r.id, r.product_id, nodig);
      insert into uitzondering (magazijn_id, soort, taak_id, product_id, aantal, toelichting)
      values (o.magazijn_id, 'tekort', t, r.product_id, nodig, 'Niet genoeg vrije voorraad bij vrijgeven');
    end if;
  end loop;
  update verkooporder set status = 'vrijgegeven' where id = o.id;
  return t;
end $$;

-- Taak toewijzen aan een medewerker van de organisatie die het magazijn uitvoert
create or replace function wijs_taak_toe(p_taak uuid, p_gebruiker uuid) returns void
language plpgsql security definer set search_path = manet, pg_temp as $$
declare t magazijntaak; org uuid;
begin
  select * into t from magazijntaak where id = p_taak for update;
  org := magazijn_org(t.magazijn_id);
  perform eis(heeft_recht(org, 'magazijntaken', 'wijzigen'), 'Alleen een manager of teamleider verdeelt taken');
  perform eis(exists (select 1 from lidmaatschap l join rol_recht rr on rr.rol_code = l.rol_code and rr.recht = 'taak_uitvoeren' and rr.niveau <> 'geen'
                      where l.gebruiker_id = p_gebruiker and l.organisatie_id = org and l.status = 'actief'), 'Deze persoon voert geen magazijntaken uit');
  perform eis(t.status in ('vrijgegeven', 'wacht_op_toewijzing', 'toegewezen', 'geblokkeerd'), 'Taak kan niet meer worden toegewezen');
  update magazijntaak set toegewezen_aan = p_gebruiker, status = 'toegewezen', gewijzigd_op = now() where id = p_taak;
end $$;

create or replace function start_taak(p_taak uuid) returns void
language plpgsql security definer set search_path = manet, pg_temp as $$
declare t magazijntaak;
begin
  select * into t from magazijntaak where id = p_taak for update;
  perform eis(t.toegewezen_aan = auth.uid() or heeft_recht(magazijn_org(t.magazijn_id), 'magazijntaken', 'wijzigen'), 'Deze taak is niet aan jou toegewezen');
  perform eis(t.status in ('toegewezen', 'in_uitvoering'), 'Taak kan niet starten');
  update magazijntaak set status = 'in_uitvoering', gewijzigd_op = now() where id = p_taak;
end $$;

-- Afronden: maakt de volgende stap aan vanuit dezelfde order (picken, controleren, inpakken, verzenden).
create or replace function rond_taak_af(p_taak uuid) returns jsonb
language plpgsql security definer set search_path = manet, pg_temp as $$
declare t magazijntaak; m magazijn; volgende text; nieuw uuid; z uuid; open_regels int;
begin
  select * into t from magazijntaak where id = p_taak for update;
  select * into m from magazijn where id = t.magazijn_id;
  perform eis(t.toegewezen_aan = auth.uid() or heeft_recht(m.uitvoerder_id, 'magazijntaken', 'wijzigen'), 'Deze taak is niet aan jou toegewezen');
  perform eis(t.status = 'in_uitvoering', 'Start de taak eerst');
  select count(*) into open_regels from taakregel where taak_id = t.id and gedaan < verwacht;
  if t.soort in ('picken', 'controleren', 'ontvangen', 'wegzetten') and open_regels > 0 then
    update magazijntaak set status = 'controle_nodig', gewijzigd_op = now() where id = t.id;
    insert into uitzondering (magazijn_id, soort, taak_id, toelichting) values (t.magazijn_id, 'tekort', t.id, open_regels || ' regel(s) niet volledig');
    return jsonb_build_object('status', 'controle_nodig');
  end if;
  if t.soort = 'verzenden' then
    -- laden aan het dock: pas klaar als de colli echt van de buffer zijn gescand en er transport is gepland
    perform eis(exists (select 1 from voorraadmutatie where taak_id = t.id and soort = 'verzending'), 'Scan eerst de colli bij het laden');
    perform eis(exists (select 1 from transportopdracht where zending_id = t.zending_id and status in ('gepland', 'toegewezen')), 'Er is nog geen transport gepland voor deze zending');
    update magazijntaak set status = 'verzonden', gewijzigd_op = now() where id = t.id;
    update zending set status = 'geladen' where id = t.zending_id and status in ('in_voorbereiding', 'klaar');
    update verkooporder set status = 'verzonden' where id = t.verkooporder_id and status = 'klaar_voor_verzending';
    return jsonb_build_object('status', 'verzonden', 'zending', t.zending_id);
  end if;
  update magazijntaak set status = 'voltooid', gewijzigd_op = now() where id = t.id;
  if t.verkooporder_id is not null then
    volgende := case t.soort when 'picken' then case when m.controle_na_picken then 'controleren' else 'inpakken' end
                             when 'controleren' then 'inpakken' when 'inpakken' then 'verzenden' end;
    if t.soort = 'picken' then
      update verkooporder set status = 'in_uitvoering' where id = t.verkooporder_id and status = 'vrijgegeven';
      update verkooporder_regel r set gepickt = (select coalesce(sum(gedaan), 0) from taakregel tr where tr.orderregel_id = r.id and tr.taak_id = t.id) where r.order_id = t.verkooporder_id;
    end if;
    if t.soort = 'inpakken' then
      insert into zending (verkooporder_id, volgnummer, testmodus) values (t.verkooporder_id, 1, t.testmodus)
      on conflict (verkooporder_id, volgnummer) do nothing;
      select id into z from zending where verkooporder_id = t.verkooporder_id and volgnummer = 1;
      -- de verzendbuffer is de plek waar de ingepakte colli in deze taak naartoe zijn gescand
      update zending set status = 'klaar',
             buffer_locatie_id = coalesce((select naar_locatie_id from voorraadmutatie where taak_id = t.id and naar_locatie_id is not null order by id desc limit 1), buffer_locatie_id)
       where id = z;
      update verkooporder set status = 'klaar_voor_verzending' where id = t.verkooporder_id;
    end if;
    if volgende is not null then
      insert into magazijntaak (magazijn_id, soort, status, verkooporder_id, zending_id, prioriteit, deadline, testmodus)
      values (t.magazijn_id, volgende, 'wacht_op_toewijzing', t.verkooporder_id, z, t.prioriteit, t.deadline, t.testmodus)
      on conflict (verkooporder_id, soort) where verkooporder_id is not null do nothing
      returning id into nieuw;
      if nieuw is not null then
        -- regels van de volgende stap: wat er in de laatste boekende stap van deze order is neergezet, per artikel en plek
        insert into taakregel (taak_id, orderregel_id, product_id, van_locatie_id, verwacht)
        select nieuw, null, vm.product_id, vm.naar_locatie_id, sum(vm.aantal)
          from voorraadmutatie vm
         where vm.taak_id = (select x.id from magazijntaak x where x.verkooporder_id = t.verkooporder_id
                              and exists (select 1 from voorraadmutatie y where y.taak_id = x.id) order by x.nummer desc limit 1)
         group by vm.product_id, vm.naar_locatie_id;
      end if;
    end if;
  end if;
  return jsonb_build_object('status', 'voltooid', 'volgende_taak', nieuw, 'zending', z);
end $$;

-- ============================================================ uitzonderingen
create or replace function meld_uitzondering(p jsonb) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare v uuid; m uuid := (p ->> 'magazijn_id')::uuid;
begin
  perform eis(mijn_niveau(magazijn_org(m), 'uitzonderingen') >= 1, 'Geen recht om uitzonderingen te melden');
  insert into uitzondering (magazijn_id, soort, taak_id, locatie_id, product_id, barcode, aantal, toelichting)
  values (m, p ->> 'soort', nullif(p ->> 'taak_id', '')::uuid, nullif(p ->> 'locatie_id', '')::uuid, nullif(p ->> 'product_id', '')::uuid,
          p ->> 'barcode', nullif(p ->> 'aantal', '')::numeric, p ->> 'toelichting')
  returning id into v;
  return v;
end $$;

create or replace function los_uitzondering_op(p_id uuid, p_oplossing text) returns void
language plpgsql security definer set search_path = manet, pg_temp as $$
declare u uitzondering;
begin
  select * into u from uitzondering where id = p_id for update;
  perform eis(heeft_recht(magazijn_org(u.magazijn_id), 'uitzonderingen', 'wijzigen'), 'Alleen een teamleider of manager handelt uitzonderingen af');
  perform eis(length(coalesce(trim(p_oplossing), '')) > 2, 'Beschrijf de oplossing');
  update uitzondering set status = 'opgelost', opgelost_door = auth.uid(), oplossing = p_oplossing where id = p_id;
end $$;

-- ============================================================ docks en transport
create or replace view dock_status with (security_invoker = true) as
select d.locatie_id, l.magazijn_id, l.code, d.richting,
  case when d.geblokkeerd then 'geblokkeerd'
       when exists (select 1 from dock_afspraak a where a.dock_id = d.locatie_id and a.status = 'in_gebruik') then 'in_gebruik'
       when exists (select 1 from dock_afspraak a where a.dock_id = d.locatie_id and a.status = 'gepland' and upper(a.periode) > now()) then 'gepland'
       else 'vrij' end as status,
  d.blokkade_reden,
  (select a.periode from dock_afspraak a where a.dock_id = d.locatie_id and a.status in ('gepland', 'in_gebruik') and upper(a.periode) > now() order by lower(a.periode) limit 1) as volgende_afspraak
from dock d join locatie l on l.id = d.locatie_id;

create or replace function plan_dock(p_dock uuid, p_van timestamptz, p_tot timestamptz, p_opdracht uuid default null, p_omschrijving text default null) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare v uuid; m uuid;
begin
  select magazijn_id into m from locatie where id = p_dock;
  perform eis(heeft_recht(magazijn_org(m), 'docks_planning', 'wijzigen'), 'Geen recht om docks te plannen');
  perform eis(not (select geblokkeerd from dock where locatie_id = p_dock), 'Dock is geblokkeerd');
  insert into dock_afspraak (dock_id, periode, transportopdracht_id, omschrijving) values (p_dock, tstzrange(p_van, p_tot), p_opdracht, p_omschrijving)
  returning id into v;  -- overlap geeft een fout: een dock is nooit dubbel gepland
  if p_opdracht is not null then update transportopdracht set dock_id = p_dock, status = 'gepland' where id = p_opdracht and status = 'concept'; end if;
  return v;
end $$;

create or replace function maak_transportopdracht(p_zending uuid, p_uitvoerder uuid, p_modaliteit text default 'weg') returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare v uuid; z zending; o verkooporder;
begin
  select * into z from zending where id = p_zending;
  select * into o from verkooporder where id = z.verkooporder_id;
  perform eis(heeft_recht(magazijn_org(o.magazijn_id), 'transport', 'wijzigen') or heeft_recht(o.verkoper_id, 'transport', 'wijzigen'), 'Geen recht om transport te plannen');
  select id into v from transportopdracht where zending_id = p_zending and status <> 'geannuleerd';
  if v is not null then return v; end if;  -- nooit een tweede opdracht voor dezelfde zending
  insert into transportopdracht (zending_id, opdrachtgever_id, uitvoerder_id, modaliteit) values (p_zending, o.verkoper_id, p_uitvoerder, p_modaliteit)
  returning id into v;
  return v;
end $$;

-- ============================================================ scanners
create or replace function wijs_scanner_toe(p_scanner uuid, p_gebruiker uuid, p_dienst text default null, p_reden text default null) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare s scanner; org uuid; v uuid;
begin
  select sc.* into s from scanner sc where sc.id = p_scanner for update;
  select organisatie_id into org from scannerpool where id = s.pool_id;
  perform eis(heeft_recht(org, 'scanners', 'wijzigen'), 'Alleen de Magazijn Manager wijst scanners toe');
  perform eis(s.status not in ('buiten_gebruik', 'vermist'), 'Scanner is buiten gebruik of vermist');
  perform eis(p_gebruiker is null or lid_van_als(p_gebruiker, org), 'Deze persoon hoort niet bij de organisatie van de pool');
  update scannertoewijzing set periode = tstzrange(lower(periode), now()), afgesloten_door = auth.uid()
   where scanner_id = p_scanner and upper_inf(periode);
  insert into scannertoewijzing (scanner_id, gebruiker_id, dienst, reden) values (p_scanner, p_gebruiker, p_dienst, p_reden) returning id into v;
  update scanner set status = 'toegewezen' where id = p_scanner;
  return v;
end $$;

create or replace function lid_van_als(p_gebruiker uuid, org uuid) returns boolean
language sql stable security definer set search_path = manet, pg_temp as $$
  select exists (select 1 from lidmaatschap where gebruiker_id = p_gebruiker and organisatie_id = org and status = 'actief');
$$;

create or replace function geef_scanner_vrij(p_scanner uuid, p_reden text) returns void
language plpgsql security definer set search_path = manet, pg_temp as $$
declare org uuid; s scanner;
begin
  select * into s from scanner where id = p_scanner for update;
  select organisatie_id into org from scannerpool where id = s.pool_id;
  perform eis(heeft_recht(org, 'scanners', 'wijzigen') or exists (select 1 from scannertoewijzing where scanner_id = p_scanner and upper_inf(periode) and gebruiker_id = auth.uid()),
              'Geen recht om deze scanner vrij te geven');
  perform eis(not exists (select 1 from magazijntaak t where t.toegewezen_aan = (select gebruiker_id from scannertoewijzing where scanner_id = p_scanner and upper_inf(periode))
                          and t.status = 'in_uitvoering'), 'Sluit eerst de lopende taak af');
  update scannertoewijzing set periode = tstzrange(lower(periode), now()), afgesloten_door = auth.uid(), reden = coalesce(reden || '; ', '') || p_reden
   where scanner_id = p_scanner and upper_inf(periode);
  update scanner set status = 'beschikbaar' where id = p_scanner and status in ('toegewezen', 'in_gebruik');
end $$;

-- Overdracht naar een andere pool: aanvragen, ontvanger accepteert, platformbeheerder keurt goed bij een andere organisatie.
create or replace function vraag_pooloverdracht(p_scanner uuid, p_naar_pool uuid, p_reden text) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare s scanner; org uuid; v uuid;
begin
  select * into s from scanner where id = p_scanner;
  select organisatie_id into org from scannerpool where id = s.pool_id;
  perform eis(heeft_recht(org, 'scanners', 'wijzigen'), 'Alleen de Magazijn Manager vraagt een overdracht aan');
  perform eis(not exists (select 1 from scannertoewijzing where scanner_id = p_scanner and upper_inf(periode)), 'Geef de scanner eerst vrij');
  perform eis(length(coalesce(trim(p_reden), '')) > 2, 'Geef een reden');
  insert into scannerpool_overdracht (scanner_id, van_pool_id, naar_pool_id, reden) values (p_scanner, s.pool_id, p_naar_pool, p_reden) returning id into v;
  return v;
end $$;

create or replace function verwerk_pooloverdracht(p_id uuid, p_actie text) returns void
language plpgsql security definer set search_path = manet, pg_temp as $$
declare o scannerpool_overdracht; van_org uuid; naar_org uuid;
begin
  select * into o from scannerpool_overdracht where id = p_id for update;
  select organisatie_id into van_org from scannerpool where id = o.van_pool_id;
  select organisatie_id into naar_org from scannerpool where id = o.naar_pool_id;
  if p_actie = 'accepteren' then
    perform eis(heeft_recht(naar_org, 'scanners', 'wijzigen') and o.status = 'aangevraagd', 'Alleen de ontvangende pool accepteert');
    update scannerpool_overdracht set status = 'geaccepteerd', geaccepteerd_door = auth.uid() where id = p_id;
    if van_org = naar_org then
      update scanner set pool_id = o.naar_pool_id, status = 'beschikbaar' where id = o.scanner_id;
      update scannerpool_overdracht set status = 'goedgekeurd' where id = p_id;
    end if;
  elsif p_actie = 'goedkeuren' then
    perform eis(is_platformbeheerder() and o.status = 'geaccepteerd', 'Alleen de platformbeheerder keurt een overdracht tussen organisaties goed');
    update scanner set pool_id = o.naar_pool_id, status = 'beschikbaar' where id = o.scanner_id;
    update scannerpool_overdracht set status = 'goedgekeurd', goedgekeurd_door = auth.uid() where id = p_id;
  elsif p_actie = 'afwijzen' then
    perform eis(heeft_recht(naar_org, 'scanners', 'wijzigen') or is_platformbeheerder(), 'Geen recht');
    update scannerpool_overdracht set status = 'afgewezen' where id = p_id;
  else
    raise exception 'Onbekende actie';
  end if;
end $$;

-- Scan vastleggen: dezelfde scan_id telt een keer (technische herhaling); een nieuwe scan van hetzelfde artikel telt wel.
create or replace function registreer_scan(p jsonb) returns jsonb
language plpgsql security definer set search_path = manet, pg_temp as $$
declare v bigint; org uuid := (p ->> 'organisatie_id')::uuid;
begin
  perform eis(lid_van(org), 'Je hoort niet bij deze organisatie');
  insert into scan (scan_id, scanner_id, gebruiker_id, organisatie_id, afdeling, taak_id, barcode, symbologie, ontleed, resultaat, testmodus)
  values (p ->> 'scan_id', nullif(p ->> 'scanner_id', '')::uuid, auth.uid(), org, p ->> 'afdeling', nullif(p ->> 'taak_id', '')::uuid,
          p ->> 'barcode', p ->> 'symbologie', p -> 'ontleed', p ->> 'resultaat', coalesce((p ->> 'testmodus')::boolean, false))
  on conflict (scan_id) do nothing returning id into v;
  return jsonb_build_object('id', v, 'dubbel', v is null);
end $$;

-- ============================================================ printen
create or replace function vraag_print(p jsonb) returns uuid
language plpgsql security definer set search_path = manet, pg_temp as $$
declare v uuid; pr printer; m uuid;
begin
  select id into v from printopdracht where idempotentie_sleutel = p ->> 'idempotentie_sleutel';
  if v is not null then return v; end if;
  select * into pr from printer where id = (p ->> 'printer_id')::uuid;
  select magazijn_id into m from werkplek where id = pr.werkplek_id;
  perform eis(mijn_niveau(magazijn_org(m), 'printers') >= 1, 'Geen recht om te printen');
  perform eis(exists (select 1 from labelsjabloon where id = (p ->> 'sjabloon_id')::uuid and actief), 'Sjabloon is niet actief');
  insert into printopdracht (idempotentie_sleutel, printer_id, sjabloon_id, bron_soort, bron_id, aantal)
  values (p ->> 'idempotentie_sleutel', pr.id, (p ->> 'sjabloon_id')::uuid, p ->> 'bron_soort', (p ->> 'bron_id')::uuid, coalesce((p ->> 'aantal')::int, 1))
  returning id into v;
  return v;  -- status blijft "wachtrij" tot de printkoppeling zelf "verzonden" of "bevestigd" meldt
end $$;

-- ============================================================ overzicht per locatie voor de plattegrond
create or replace view locatie_overzicht with (security_invoker = true) as
select l.id, l.magazijn_id, l.zone_id, l.code, l.soort, l.status, l.blokkade_reden, l.x, l.y, l.w, l.h,
  coalesce((select sum(v.aantal) from voorraad v where v.locatie_id = l.id), 0) as voorraad,
  coalesce((select sum(v.gereserveerd) from voorraad v where v.locatie_id = l.id), 0) as gereserveerd,
  (select count(distinct tr.taak_id) from taakregel tr join magazijntaak t on t.id = tr.taak_id
    where (tr.van_locatie_id = l.id or tr.naar_locatie_id = l.id) and t.status not in ('voltooid', 'verzonden')) as open_taken,
  (select count(*) from uitzondering u where u.locatie_id = l.id and u.status <> 'opgelost') as open_uitzonderingen
from locatie l;

reset search_path;
