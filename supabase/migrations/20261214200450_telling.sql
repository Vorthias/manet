set search_path = manet, extensions;   -- alles hieronder komt in schema manet
-- MANET: tellen zonder voorraadboeking (controle na picken). Elke telling heeft een vaste sleutel, zodat opnieuw versturen niet dubbel telt.
create table taakregel_telling (
  id bigint generated always as identity primary key,
  idempotentie_sleutel text not null unique,
  taakregel_id uuid not null references taakregel on delete cascade,
  aantal numeric(14, 3) not null check (aantal > 0),
  gebruiker_id uuid not null references auth.users default auth.uid(),
  apparaat_id uuid references scanner,
  tijdstip timestamptz not null default now()
);
alter table taakregel_telling enable row level security;
create policy telling_lezen on taakregel_telling for select to authenticated using (
  gebruiker_id = auth.uid() or exists (select 1 from taakregel r join magazijntaak t on t.id = r.taak_id
                                       where r.id = taakregel_telling.taakregel_id and mijn_niveau(magazijn_org(t.magazijn_id), 'magazijntaken') >= 2));
grant select on taakregel_telling to authenticated;
create trigger log_taakregel_telling after insert or update or delete on taakregel_telling for each row execute function log_wijziging();

create or replace function bevestig_telling(p jsonb) returns jsonb
language plpgsql security definer set search_path = manet, pg_temp as $$
declare r taakregel; t magazijntaak; v bigint;
begin
  select * into r from taakregel where id = (p ->> 'taakregel_id')::uuid;
  select * into t from magazijntaak where id = r.taak_id;
  perform eis(t.id is not null, 'Onbekende taakregel');
  perform eis(t.toegewezen_aan = auth.uid() or heeft_recht(magazijn_org(t.magazijn_id), 'magazijntaken', 'wijzigen'), 'Deze taak is niet aan jou toegewezen');
  perform eis(t.status in ('in_uitvoering', 'controle_nodig'), 'Taak is niet actief');
  insert into taakregel_telling (idempotentie_sleutel, taakregel_id, aantal, apparaat_id)
  values (p ->> 'idempotentie_sleutel', r.id, (p ->> 'aantal')::numeric, nullif(p ->> 'apparaat_id', '')::uuid)
  on conflict (idempotentie_sleutel) do nothing returning id into v;
  if v is null then return jsonb_build_object('dubbel', true); end if;
  update taakregel set gedaan = gedaan + (p ->> 'aantal')::numeric where id = r.id;
  return jsonb_build_object('id', v, 'dubbel', false);
end $$;
revoke all on function bevestig_telling(jsonb) from public, anon;
grant execute on function bevestig_telling(jsonb) to authenticated;

reset search_path;
