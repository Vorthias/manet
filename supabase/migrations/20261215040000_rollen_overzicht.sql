set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- Rollen en rechten bekijken in het Portaal IT-eigenaar (15-12-2026), zoals in de schermvoorbeelden (scherm Rollen en rechten).
-- Alleen lezen en alleen voor de platformbeheerder. Rechten aanpassen kan (nog) niet vanuit de app.

create or replace function rollen_overzicht() returns jsonb
language plpgsql stable security definer set search_path = manet, pg_temp as $$
begin
  perform eis(is_platformbeheerder(), 'Alleen de platformbeheerder');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'code', r.code, 'naam', r.naam, 'groep', r.groep, 'omschrijving', r.omschrijving, 'soorten', r.organisatie_soorten,
      'rechten', coalesce((select jsonb_object_agg(rr.recht, rr.niveau) from rol_recht rr where rr.rol_code = r.code), '{}'::jsonb))
      order by r.volgorde) from rol r), '[]'::jsonb);
end $$;

revoke all on function rollen_overzicht() from public, anon;
grant execute on function rollen_overzicht() to authenticated;

reset search_path;
