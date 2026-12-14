set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- MANET: schermen voor planner en chauffeur, en opslag voor POD-bestanden en productfoto's.
-- Geen GPS-, telematica-, tracking- of vervoerderskoppeling: die zijn nog niet geconfigureerd.

-- Werkvoorraad voor de planner: zendingen die klaarstaan zonder transport, de eigen vervoerders en hun chauffeurs.
-- security definer, zodat de planner de naam en het afleveradres van de ontvanger ziet. Alleen voor zendingen
-- die de planner al mag zien en waarvoor de planner transport mag plannen.
create or replace function transport_werk() returns jsonb
language sql stable security definer set search_path = manet, pg_temp as $$
  select jsonb_build_object(
    'klaar', coalesce((select jsonb_agg(jsonb_build_object('zending_id', z.id, 'order', o.nummer, 'ontvanger', k.naam,
                  'adres', (select v.adres from vestiging v where v.organisatie_id = o.koper_id and v.adres is not null order by v.naam limit 1),
                  'buffer', (select l.code from locatie l where l.id = z.buffer_locatie_id), 'leverdatum', o.leverdatum)
                  order by o.leverdatum nulls last, o.nummer)
        from zending z join verkooporder o on o.id = z.verkooporder_id join organisatie k on k.id = o.koper_id
       where z.status = 'klaar' and zending_zichtbaar(z.id)
         and (heeft_recht(o.verkoper_id, 'transport', 'wijzigen') or (o.magazijn_id is not null and heeft_recht(magazijn_org(o.magazijn_id), 'transport', 'wijzigen')))
         and not exists (select 1 from transportopdracht t where t.zending_id = z.id and t.status <> 'geannuleerd')), '[]'::jsonb),
    'vervoerders', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'naam', g.naam, 'ritten_plannen', heeft_recht(g.id, 'ritten', 'wijzigen'),
                  'chauffeurs', case when heeft_recht(g.id, 'ritten', 'wijzigen') then coalesce((
                      select jsonb_agg(jsonb_build_object('id', l.gebruiker_id, 'naam', p.weergavenaam) order by p.weergavenaam)
                        from lidmaatschap l join profiel p on p.gebruiker_id = l.gebruiker_id
                       where l.organisatie_id = g.id and l.rol_code = 'chauffeur' and l.status = 'actief'), '[]'::jsonb) else '[]'::jsonb end)
                  order by g.naam)
        from organisatie g where g.soort = 'vervoerder' and g.status = 'actief' and lid_van(g.id) and heeft_recht(g.id, 'transport', 'bekijken')), '[]'::jsonb));
$$;

-- Wat een chauffeur ziet: alleen de eigen ritten, met per opdracht de ontvanger, het adres, de afspraken en of er al een POD is.
-- Geen prijzen, geen orderregels en geen voorraad.
create or replace function mijn_ritten() returns jsonb
language sql stable security definer set search_path = manet, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'datum', r.datum, 'status', r.status, 'voertuig', r.voertuig,
           'vervoerder', (select g.naam from organisatie g where g.id = r.uitvoerder_id),
           'opdrachten', coalesce((
              select jsonb_agg(jsonb_build_object('id', t.id, 'status', t.status, 'order', o.nummer, 'ontvanger', k.naam,
                       'adres', (select v.adres from vestiging v where v.organisatie_id = o.koper_id and v.adres is not null order by v.naam limit 1),
                       'instructies', o.leverafspraak, 'leverdatum', o.leverdatum, 'zendingstatus', z.status,
                       'dock', (select l.code from locatie l where l.id = t.dock_id),
                       'colli', (select count(*) from colli c where c.zending_id = z.id),
                       'pod', exists (select 1 from document d where d.transportopdracht_id = t.id and d.soort = 'pod')) order by o.nummer)
                from transportopdracht t join zending z on z.id = t.zending_id join verkooporder o on o.id = z.verkooporder_id
                join organisatie k on k.id = o.koper_id
               where t.rit_id = r.id and t.status <> 'geannuleerd'), '[]'::jsonb)) order by r.datum, r.id), '[]'::jsonb)
    from rit r
   where r.chauffeur_id = auth.uid() and (r.status in ('gepland', 'onderweg') or r.datum >= current_date - 7);
$$;

revoke all on function transport_werk(), mijn_ritten() from public, anon;
grant execute on function transport_werk(), mijn_ritten() to authenticated;
revoke all on function plan_rit(uuid, date, uuid, text), koppel_rit(uuid, uuid), start_rit(uuid), registreer_pod(jsonb) from public, anon;
grant execute on function plan_rit(uuid, date, uuid, text), koppel_rit(uuid, uuid), start_rit(uuid), registreer_pod(jsonb) to authenticated;

-- Opslag (Supabase Storage). Alleen als het schema storage bestaat, dus niet in een kale Postgres-test.
-- NOG NIET GETEST tegen een echt Supabase-project.
--   manet-pod:          <transportopdracht_id>/<bestand>   uploaden: chauffeur van de rit of wie ritten mag wijzigen
--   manet-productfoto:  <organisatie_id>/<product_id>/<bestand>   uploaden: wie het assortiment mag wijzigen
do $$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    raise notice 'Schema storage ontbreekt: opslag voor POD en productfoto''s overgeslagen (lokale test)';
    return;
  end if;
  insert into storage.buckets (id, name, public) values ('manet-pod', 'manet-pod', false), ('manet-productfoto', 'manet-productfoto', false) on conflict (id) do nothing;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'manet_pod_uploaden') then
    execute $p$create policy manet_pod_uploaden on storage.objects for insert to authenticated with check (
      bucket_id = 'manet-pod' and exists (select 1 from manet.transportopdracht t left join manet.rit r on r.id = t.rit_id
                                     where t.id::text = (storage.foldername(name))[1]
                                       and (r.chauffeur_id = auth.uid() or manet.heeft_recht(t.uitvoerder_id, 'ritten', 'wijzigen'))))$p$;
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'manet_pod_lezen') then
    -- wie het POD-document mag zien (row level security op document), mag ook het bestand openen
    execute $p$create policy manet_pod_lezen on storage.objects for select to authenticated using (
      bucket_id = 'manet-pod' and (exists (select 1 from manet.document d where d.pad = name)
                             or exists (select 1 from manet.transportopdracht t where t.id::text = (storage.foldername(name))[1])))$p$;
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'manet_productfoto_uploaden') then
    execute $p$create policy manet_productfoto_uploaden on storage.objects for insert to authenticated with check (
      bucket_id = 'manet-productfoto' and exists (select 1 from manet.organisatie g where g.id::text = (storage.foldername(name))[1]
                                             and manet.heeft_recht(g.id, 'assortiment', 'wijzigen')))$p$;
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'manet_productfoto_lezen') then
    execute $p$create policy manet_productfoto_lezen on storage.objects for select to authenticated using (
      bucket_id = 'manet-productfoto' and exists (select 1 from manet.product_foto f where f.pad = name))$p$;
  end if;
end $$;

reset search_path;
