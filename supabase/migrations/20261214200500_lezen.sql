set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- MANET: leesfuncties voor de schermen. Allemaal security invoker: de row level security bepaalt wat iemand ziet.
-- Geen voorbeeldgegevens: een lege database geeft lege lijsten.

-- Profiel aanmaken bij de eerste keer inloggen in MANET (naam en taal vult de gebruiker zelf in).
-- Geen trigger op auth.users: die accounts deelt MANET met Vorth, en een fout in MANET mag het inloggen bij Vorth nooit raken.
create or replace function zorg_voor_profiel() returns void
language sql security definer set search_path = manet, pg_temp as $$
  insert into profiel (gebruiker_id, weergavenaam)
  select u.id, coalesce(nullif(split_part(u.email, '@', 1), ''), 'Nieuwe gebruiker') from auth.users u where u.id = auth.uid()
  on conflict do nothing;
$$;

-- Wie ben ik, bij welke organisaties, met welke rol en welke rechten. Platformrechten staan apart.
create or replace function mijn_context() returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select jsonb_build_object(
    'gebruiker_id', auth.uid(),
    'profiel', (select to_jsonb(p) from profiel p where p.gebruiker_id = auth.uid()),
    'platformbeheerder', is_platformbeheerder(),
    'lidmaatschappen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'organisatie_id', o.id, 'organisatie', o.naam, 'soort', o.soort, 'testmodus', o.testmodus,
        'rol_code', r.code, 'rol', r.naam, 'groep', r.groep,
        'rechten', (select jsonb_object_agg(rr.recht, rr.niveau) from rol_recht rr where rr.rol_code = r.code))
        order by o.naam, r.volgorde)
      from lidmaatschap l join organisatie o on o.id = l.organisatie_id join rol r on r.code = l.rol_code
      where l.gebruiker_id = auth.uid() and l.status = 'actief'), '[]'::jsonb),
    'magazijnen', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'code', m.code, 'naam', m.naam, 'uitvoerder_id', m.uitvoerder_id,
                                          'testmodus', m.testmodus, 'controle_na_picken', m.controle_na_picken,
                                          'heeft_plattegrond', exists (select 1 from zone z where z.magazijn_id = m.id)) order by m.naam)
      from magazijn m), '[]'::jsonb));
$$;

-- Alles wat de plattegrond tekent: zones, gangen, docks, banen, yard, werkplekken, met status en tellingen.
-- Vakken (palletvak, pickvak) worden per gang opgeteld; de lijst per vak staat in locatie_detail.
create or replace function plattegrond_data(p_magazijn uuid) returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  with loc as (select l.id, l.zone_id, l.code, l.soort, l.gang, l.status, l.blokkade_reden, l.x, l.y, l.w, l.h
                 from locatie l where l.magazijn_id = p_magazijn),
       gangen as (select id, zone_id, gang from loc where soort = 'gang'),
       -- elk vak telt mee bij zijn gang; andere plekken bij zichzelf
       plek as (select l.id, l.zone_id, coalesce(g.id, l.id) as pid, l.soort, l.status
                  from loc l left join gangen g on l.soort in ('palletvak', 'pickvak') and g.zone_id = l.zone_id and g.gang = l.gang),
       vr as (select p.pid, sum(v.aantal) as aantal, sum(v.gereserveerd) as gereserveerd
                from voorraad v join plek p on p.id = v.locatie_id where v.magazijn_id = p_magazijn group by p.pid),
       tr as (select x.lid, x.taak_id from (
                select r.van_locatie_id as lid, r.taak_id from taakregel r join magazijntaak t on t.id = r.taak_id
                 where t.magazijn_id = p_magazijn and t.status not in ('voltooid', 'verzonden')
                union all
                select r.naar_locatie_id, r.taak_id from taakregel r join magazijntaak t on t.id = r.taak_id
                 where t.magazijn_id = p_magazijn and t.status not in ('voltooid', 'verzonden')) x where x.lid is not null),
       tk as (select p.pid, count(distinct tr.taak_id) as n from tr join plek p on p.id = tr.lid group by p.pid),
       tz as (select p.zone_id, count(distinct tr.taak_id) as n from tr join plek p on p.id = tr.lid group by p.zone_id),
       uz as (select p.pid, p.zone_id, count(*) as n from uitzondering u join plek p on p.id = u.locatie_id
               where u.magazijn_id = p_magazijn and u.status <> 'opgelost' group by p.pid, p.zone_id),
       vk as (select pid, count(*) as n, count(*) filter (where status = 'geblokkeerd') as gb from plek where pid <> id group by pid),
       ds as (select * from dock_status where magazijn_id = p_magazijn)
  select jsonb_build_object(
    'magazijn', (select jsonb_build_object('id', m.id, 'code', m.code, 'naam', m.naam, 'bron', m.plattegrond_bron, 'testmodus', m.testmodus)
                   from magazijn m where m.id = p_magazijn),
    'zones', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'code', z.code, 'naam', z.naam, 'groep', z.groep,
                        'x', z.x, 'y', z.y, 'w', z.w, 'h', z.h, 'status', z.status, 'temperatuur', z.temperatuur,
                        'open_taken', coalesce((select n from tz where tz.zone_id = z.id), 0),
                        'open_uitzonderingen', coalesce((select sum(n) from uz where uz.zone_id = z.id), 0)) order by z.code)
                       from zone z where z.magazijn_id = p_magazijn), '[]'::jsonb),
    'locaties', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'code', l.code, 'soort', l.soort, 'status', l.status,
                        'blokkade_reden', l.blokkade_reden, 'x', l.x, 'y', l.y, 'w', l.w, 'h', l.h,
                        'zone', (select z.code from zone z where z.id = l.zone_id),
                        'voorraad', coalesce(vr.aantal, 0), 'gereserveerd', coalesce(vr.gereserveerd, 0),
                        'open_taken', coalesce(tk.n, 0), 'open_uitzonderingen', coalesce((select sum(n) from uz where uz.pid = l.id), 0),
                        'vakken', coalesce(vk.n, 0), 'vakken_geblokkeerd', coalesce(vk.gb, 0),
                        'dock', (select jsonb_build_object('richting', d.richting, 'status', d.status,
                                   'volgende_van', lower(d.volgende_afspraak), 'volgende_tot', upper(d.volgende_afspraak)) from ds d where d.locatie_id = l.id))
                        order by l.code)
                       from loc l left join vr on vr.pid = l.id left join tk on tk.pid = l.id left join vk on vk.pid = l.id
                       where l.soort not in ('palletvak', 'pickvak')), '[]'::jsonb));
$$;

-- Wat er op een plek staat en gebeurt: vakken, voorraad, reserveringen, open taken, uitzonderingen, dockafspraken.
create or replace function locatie_detail(p_locatie uuid) returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  with l as (select * from locatie where id = p_locatie),
       plekken as (select x.id from locatie x, l where x.id = l.id
                   union select x.id from locatie x, l where l.soort = 'gang' and x.magazijn_id = l.magazijn_id and x.zone_id = l.zone_id
                                                      and x.gang = l.gang and x.soort in ('palletvak', 'pickvak'))
  select jsonb_build_object(
    'locatie', (select jsonb_build_object('id', l.id, 'code', l.code, 'soort', l.soort, 'status', l.status, 'blokkade_reden', l.blokkade_reden,
                                          'magazijn_id', l.magazijn_id, 'zone', (select z.code || ' · ' || z.naam from zone z where z.id = l.zone_id)) from l),
    'vakken', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'status', o.status, 'voorraad', o.voorraad,
                          'gereserveerd', o.gereserveerd, 'open_taken', o.open_taken) order by o.code)
                        from locatie_overzicht o where o.id in (select id from plekken) and o.id <> p_locatie), '[]'::jsonb),
    'voorraad', coalesce((select jsonb_agg(jsonb_build_object('locatie', lc.code, 'sku', p.sku, 'product', p.naam,
                          'eigenaar', (select org.naam from organisatie org where org.id = v.eigenaar_id),
                          'partij', nullif(v.partij, ''), 'tht', v.tht, 'aantal', v.aantal, 'gereserveerd', v.gereserveerd) order by lc.code, p.sku)
                        from voorraad v join locatie lc on lc.id = v.locatie_id left join product p on p.id = v.product_id
                        where v.locatie_id in (select id from plekken) and v.aantal > 0), '[]'::jsonb),
    'taken', coalesce((select jsonb_agg(distinct jsonb_build_object('id', t.id, 'nummer', t.nummer, 'soort', t.soort, 'status', t.status,
                          'prioriteit', t.prioriteit, 'toegewezen', (select pf.weergavenaam from profiel pf where pf.gebruiker_id = t.toegewezen_aan),
                          'order', (select o.nummer from verkooporder o where o.id = t.verkooporder_id)))
                       from magazijntaak t join taakregel tr on tr.taak_id = t.id
                       where (tr.van_locatie_id in (select id from plekken) or tr.naar_locatie_id in (select id from plekken))
                         and t.status not in ('voltooid', 'verzonden')), '[]'::jsonb),
    'uitzonderingen', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'soort', u.soort, 'status', u.status, 'toelichting', u.toelichting,
                          'gemeld_op', u.gemeld_op) order by u.gemeld_op desc)
                        from uitzondering u where u.locatie_id in (select id from plekken) and u.status <> 'opgelost'), '[]'::jsonb),
    'dock', (select jsonb_build_object('status', d.status, 'richting', d.richting, 'blokkade_reden', d.blokkade_reden,
               'afspraken', coalesce((select jsonb_agg(jsonb_build_object('van', lower(a.periode), 'tot', upper(a.periode), 'status', a.status,
                                        'omschrijving', a.omschrijving) order by lower(a.periode))
                                      from dock_afspraak a where a.dock_id = d.locatie_id and upper(a.periode) > now() - interval '12 hours'), '[]'::jsonb))
             from dock_status d where d.locatie_id = p_locatie),
    'mutaties', coalesce((select jsonb_agg(x order by x ->> 'tijd' desc) from (
                          select jsonb_build_object('tijd', m.tijdstip, 'soort', m.soort, 'aantal', m.aantal, 'reden', m.reden,
                                   'sku', (select p.sku from product p where p.id = m.product_id),
                                   'door', (select pf.weergavenaam from profiel pf where pf.gebruiker_id = m.gebruiker_id)) as x
                          from voorraadmutatie m where m.van_locatie_id in (select id from plekken) or m.naar_locatie_id in (select id from plekken)
                          order by m.tijdstip desc limit 10) q), '[]'::jsonb));
$$;

-- Takenlijst voor dashboards: wat de gebruiker mag zien (medewerkers alleen eigen taken, via row level security).
create or replace function takenlijst(p_magazijn uuid) returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'nummer', t.nummer, 'soort', t.soort, 'status', t.status, 'prioriteit', t.prioriteit, 'deadline', t.deadline,
      'toegewezen_aan', t.toegewezen_aan, 'toegewezen', (select pf.weergavenaam from profiel pf where pf.gebruiker_id = t.toegewezen_aan),
      'order', (select o.nummer from verkooporder o where o.id = t.verkooporder_id),
      'regels', (select count(*) from taakregel tr where tr.taak_id = t.id),
      'regels_klaar', (select count(*) from taakregel tr where tr.taak_id = t.id and tr.gedaan >= tr.verwacht),
      'locaties', (select jsonb_agg(distinct lc.code) from taakregel tr join locatie lc on lc.id in (tr.van_locatie_id, tr.naar_locatie_id) where tr.taak_id = t.id),
      -- plekken op de plattegrond in looprichting: een vak wordt zijn gang, eerst van-plekken dan naar-plekken
      'locatie_ids', (select jsonb_agg(b.pid order by b.volg, b.code) from (
                        select distinct on (a.pid) a.pid, a.volg, a.code from (
                          select coalesce(case when lc.soort in ('palletvak', 'pickvak') then
                                   (select g.id from locatie g where g.magazijn_id = lc.magazijn_id and g.zone_id = lc.zone_id and g.gang = lc.gang and g.soort = 'gang') end, lc.id) as pid,
                                 case when lc.id = tr.van_locatie_id then 0 else 1 end as volg, lc.code
                            from taakregel tr join locatie lc on lc.id in (tr.van_locatie_id, tr.naar_locatie_id) where tr.taak_id = t.id) a
                        order by a.pid, a.volg, a.code) b))
      order by case t.status when 'geblokkeerd' then 0 when 'controle_nodig' then 1 when 'in_uitvoering' then 2 when 'toegewezen' then 3 else 4 end,
               t.prioriteit, t.nummer), '[]'::jsonb)
  from magazijntaak t
  where t.magazijn_id = p_magazijn and t.status not in ('voltooid', 'verzonden');
$$;

-- Voor de scanner (MC2200): mijn actieve taak met regels in looprichting.
create or replace function mijn_taak() returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select (select jsonb_build_object('id', t.id, 'nummer', t.nummer, 'soort', t.soort, 'status', t.status, 'magazijn_id', t.magazijn_id,
            'testmodus', t.testmodus, 'zending_id', t.zending_id, 'verkooporder_id', t.verkooporder_id,
            'organisatie_id', (select m.uitvoerder_id from magazijn m where m.id = t.magazijn_id),
            -- sleutels van boekingen die de server al heeft: zo telt de scanner niets dubbel tijdens het verversen
            'sleutels', coalesce((select jsonb_agg(v.idempotentie_sleutel) from voorraadmutatie v where v.taak_id = t.id), '[]'::jsonb)
                        || coalesce((select jsonb_agg(c.idempotentie_sleutel) from taakregel_telling c join taakregel r on r.id = c.taakregel_id where r.taak_id = t.id), '[]'::jsonb),
            'order', (select o.nummer from verkooporder o where o.id = t.verkooporder_id),
            'regels', coalesce((select jsonb_agg(jsonb_build_object('id', tr.id, 'product_id', tr.product_id,
                         'sku', p.sku, 'product', p.naam, 'eigenaar_id', p.eigenaar_id,
                         'barcodes', (select jsonb_agg(b.barcode) from product_barcode b where b.product_id = p.id),
                         'van', vl.code, 'van_id', vl.id, 'naar', nl.code, 'naar_id', nl.id, 'verwacht', tr.verwacht, 'gedaan', tr.gedaan)
                         order by vl.code nulls last, nl.code)
                       from taakregel tr left join product p on p.id = tr.product_id
                       left join locatie vl on vl.id = tr.van_locatie_id left join locatie nl on nl.id = tr.naar_locatie_id
                       where tr.taak_id = t.id), '[]'::jsonb))
          from magazijntaak t
          where t.toegewezen_aan = auth.uid() and t.status in ('toegewezen', 'in_uitvoering', 'controle_nodig')
          order by case t.status when 'in_uitvoering' then 0 else 1 end, t.prioriteit, t.nummer limit 1);
$$;

-- Een gescande locatiecode of barcode opzoeken in het magazijn (alleen lezen; boeken gaat via boek_mutatie).
create or replace function zoek_code(p_magazijn uuid, p_code text) returns jsonb
language sql stable security invoker set search_path = manet, pg_temp as $$
  select jsonb_build_object(
    'locatie', (select jsonb_build_object('id', l.id, 'code', l.code, 'soort', l.soort, 'status', l.status)
                  from locatie l where l.magazijn_id = p_magazijn and upper(l.code) = upper(trim(p_code))),
    'producten', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'sku', p.sku, 'naam', p.naam, 'eigenaar_id', p.eigenaar_id))
                  from product p where p.id in (select b.product_id from product_barcode b where b.barcode = trim(p_code))
                     or upper(p.sku) = upper(trim(p_code))), '[]'::jsonb));
$$;

revoke all on function mijn_context(), plattegrond_data(uuid), locatie_detail(uuid), takenlijst(uuid), mijn_taak(), zoek_code(uuid, text) from public, anon;
grant execute on function mijn_context(), plattegrond_data(uuid), locatie_detail(uuid), takenlijst(uuid), mijn_taak(), zoek_code(uuid, text) to authenticated;
revoke all on function zorg_voor_profiel() from public, anon;
grant execute on function zorg_voor_profiel() to authenticated;

reset search_path;
