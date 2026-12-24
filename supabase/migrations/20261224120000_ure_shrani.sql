-- 86 · Vnos ur v enem koraku, popravek izbrisanega lista, opombe pri prekrivanju (5.20)
--
-- ure_shrani: ves dan zaposlenega (izbrisani, popravljeni in novi dogodki) v ENI transakciji. Prej je bil vsak
--   dogodek svoj zahtevek: ob izpadu povezave je lahko ostal prihod brez odhoda. Če se je kateri od dogodkov medtem
--   spremenil ali ga ni več, se ne shrani nič (hint 'spremenjen').
-- app_shrani_list: popravek lista, ki je medtem v košu, vrne hint 'izbrisan'.
-- delivery_note_conflicts: opombi s tablice (null = v aplikaciji nista bili spremenjeni).

create or replace function public.ure_shrani(p_brisi uuid[] default '{}', p_popravi jsonb default '[]', p_vstavi jsonb default '[]')
returns void
language plpgsql
set search_path to 'public'
as $$
declare n int;
begin
  if coalesce(cardinality(p_brisi), 0) > 0 then
    delete from public.att_events where id = any(p_brisi);
    get diagnostics n = row_count;
    if n <> cardinality(p_brisi) then raise exception 'Ure so se medtem spremenile.' using errcode = 'P0001', hint = 'spremenjen'; end if;
  end if;
  if jsonb_array_length(coalesce(p_popravi, '[]')) > 0 then
    update public.att_events e set ts = x.ts
      from jsonb_to_recordset(p_popravi) as x(id uuid, ts timestamptz, prej timestamptz)
      where e.id = x.id and (x.prej is null or e.ts = x.prej);
    get diagnostics n = row_count;
    if n <> jsonb_array_length(p_popravi) then raise exception 'Ure so se medtem spremenile.' using errcode = 'P0001', hint = 'spremenjen'; end if;
  end if;
  if jsonb_array_length(coalesce(p_vstavi, '[]')) > 0 then
    insert into public.att_events (id, org_id, employee_id, terminal_id, ts, type, source, potrjeno)
    select coalesce(x.id, gen_random_uuid()), x.org_id, x.employee_id, x.terminal_id, x.ts, x.type, coalesce(x.source, 'manual'), coalesce(x.potrjeno, false)
      from jsonb_to_recordset(p_vstavi) as x(id uuid, org_id uuid, employee_id uuid, terminal_id uuid, ts timestamptz, type text, source text, potrjeno boolean);
  end if;
end $$;
revoke all on function public.ure_shrani(uuid[], jsonb, jsonb) from public, anon;
grant execute on function public.ure_shrani(uuid[], jsonb, jsonb) to authenticated;

create or replace function public.app_shrani_list(
  p_id uuid, p_list jsonb, p_postavke jsonb, p_tudi_potrjen boolean default false)
returns uuid
language plpgsql
set search_path to 'public'
as $$
declare
  v_id uuid := p_id;
  s public.delivery_notes;
  r public.delivery_notes;
  v_interna text;
begin
  p_list := coalesce(p_list, '{}'::jsonb);
  r := jsonb_populate_record(null::public.delivery_notes, p_list);
  v_interna := nullif(btrim(coalesce(r.opomba_evidenca, '')), '');

  if coalesce(p_tudi_potrjen, false) then
    if not (app.is_staff() or app.je_lastnik() or exists (
              select 1 from public.profiles p where p.id = auth.uid() and p.active and p.super_admin)) then
      raise exception 'Potrjen spremni list lahko popravi le osebje.' using errcode = '42501';
    end if;
    perform set_config('app.potrjen_dovoli', '1', true);
  end if;

  if v_id is null and coalesce(r.legacy_id, '') <> '' then
    select id into v_id from public.delivery_notes where legacy_id = r.legacy_id;
  end if;

  if v_id is null then
    insert into public.delivery_notes (
      org_id, doc_year, doc_seq, doc_date, issued_name, weight_kg, transport, source,
      legacy_id, popravil, popravljeno_at, popravki, opomba_stranka, opomba_evidenca, opomba_avtor, opomba_at)
    values (
      r.org_id, r.doc_year, r.doc_seq, r.doc_date, r.issued_name, r.weight_kg,
      coalesce(r.transport, 'redni'), coalesce(r.source, 'portal'),
      r.legacy_id, r.popravil, r.popravljeno_at, r.popravki, r.opomba_stranka,
      v_interna, case when v_interna is not null then r.issued_name end, case when v_interna is not null then now() end)
    returning id into v_id;
  else
    select * into s from public.delivery_notes where id = v_id for update;
    if not found then
      raise exception 'spremnega lista % ni', v_id using errcode = 'P0002';
    end if;
    if s.potrjeno and not coalesce(p_tudi_potrjen, false) then
      raise exception 'spremni list je potrjen' using errcode = 'P0001', hint = 'potrjen';
    end if;
    -- list je medtem v košu: popravek bi se shranil, a ga ne bi videl nihče (starejša aplikacija _osnova ne pošlje)
    if p_list ? '_osnova' and s.deleted_at is not null then
      raise exception 'Spremni list je medtem izbrisan.' using errcode = 'P0001', hint = 'izbrisan';
    end if;
    -- _osnova: popravek, iz katerega je odjemalec začel urejati (null = še ni bil popravljen)
    if p_list ? '_osnova' and (p_list->>'_osnova')::timestamptz is distinct from s.popravljeno_at then
      raise exception 'Spremni list je medtem popravil nekdo drug.' using errcode = 'P0001', hint = 'spremenjen';
    end if;
    -- interna opomba: null ne pomeni izbrisa (starejša aplikacija ga pošlje, ko opombe iz portala ne pozna); '' jo izbriše
    if not (p_list ? 'opomba_evidenca') or p_list->>'opomba_evidenca' is null then v_interna := s.opomba_evidenca; end if;
    update public.delivery_notes d set
      org_id          = case when p_list ? 'org_id'          then r.org_id          else d.org_id end,
      doc_year        = case when p_list ? 'doc_year'        then r.doc_year        else d.doc_year end,
      doc_seq         = case when p_list ? 'doc_seq'         then r.doc_seq         else d.doc_seq end,
      doc_date        = case when p_list ? 'doc_date'        then r.doc_date        else d.doc_date end,
      issued_name     = case when p_list ? 'issued_name'     then r.issued_name     else d.issued_name end,
      weight_kg       = case when p_list ? 'weight_kg'       then r.weight_kg       else d.weight_kg end,
      transport       = case when p_list ? 'transport'       then coalesce(r.transport, 'redni') else d.transport end,
      legacy_id       = case when p_list ? 'legacy_id'       then r.legacy_id       else d.legacy_id end,
      popravil        = case when p_list ? 'popravil'        then r.popravil        else d.popravil end,
      popravljeno_at  = case when p_list ? 'popravljeno_at'  then r.popravljeno_at  else d.popravljeno_at end,
      popravki        = case when p_list ? 'popravki'        then r.popravki        else d.popravki end,
      opomba_stranka  = case when p_list ? 'opomba_stranka'  then r.opomba_stranka  else d.opomba_stranka end,
      opomba_evidenca = v_interna,
      opomba_avtor    = case when v_interna is null then null
                             when v_interna is distinct from s.opomba_evidenca then coalesce(r.popravil, r.issued_name, s.issued_name)
                             else d.opomba_avtor end,
      opomba_at       = case when v_interna is null then null
                             when v_interna is distinct from s.opomba_evidenca then now()
                             else d.opomba_at end
    where d.id = v_id;
  end if;

  perform public.app_zamenjaj_postavke(v_id, p_postavke);
  return v_id;
end;
$$;

-- ── 5. Dostava ──────────────────────────────────────────────────────────
-- p_opravljeno null = brez odločitve (le opomba): potrditev pisarne ali drugega voznika ostane
create or replace function public.dostava_potrdi(
  p_dan date, p_org uuid, p_opravljeno boolean, p_opomba text default null, p_cas timestamptz default null)
returns json
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
declare z public.dostave; vid uuid; ime text; danes date := (now() at time zone 'Europe/Ljubljana')::date; cas timestamptz; org_ime text;
begin
  if not app.sme_dostava() then raise exception 'Ta račun nima dostopa do dostav.' using errcode = '42501'; end if;
  if p_dan is null or p_org is null then raise exception 'Manjka dan ali stranka.' using errcode = '22023'; end if;
  if p_dan > danes then raise exception 'Dostave za prihodnji dan ni mogoče potrditi.' using errcode = '22023'; end if;
  if p_dan < danes - 14 then raise exception 'Ta dan je predaleč nazaj.' using errcode = '22023'; end if;
  select name into org_ime from public.orgs where id = p_org and deleted_at is null;
  if org_ime is null then raise exception 'Stranke ni.' using errcode = 'P0002'; end if;
  select v.id into vid from public.dostave_voznje v
    where v.deleted_at is null and v.org_id = p_org and app.dostava_na_dan(v.zacetek, v.konec, v.ponavljanje, v.dnevi, p_dan)
    order by v.ura nulls last, v.created_at limit 1;
  select * into z from public.dostave d where d.datum = p_dan and d.org_id = p_org and d.deleted_at is null for update;
  if vid is null and z.id is null then raise exception 'Te stranke ta dan ni na poti.' using errcode = 'P0002'; end if;
  if z.id is not null and z.izpuscena then raise exception 'Ta dan je dostava k tej stranki izpuščena.' using errcode = '22023'; end if;
  select coalesce(nullif(trim(p.full_name), ''), p.email) into ime from public.profiles p where p.id = auth.uid();
  ime := coalesce(ime, auth.jwt() ->> 'email');
  cas := case when p_cas is not null and p_cas between now() - interval '2 days' and now() + interval '5 minutes' then least(p_cas, now()) else now() end;
  if z.id is null then
    insert into public.dostave (datum, org_id, voznja_id, opravljeno_at, opravil, opomba)
    values (p_dan, p_org, vid, case when p_opravljeno then cas end, case when p_opravljeno then ime end, nullif(left(trim(coalesce(p_opomba, '')), 500), ''))
    returning * into z;
  else
    update public.dostave set
      opravljeno_at = case when p_opravljeno is null then z.opravljeno_at when p_opravljeno then coalesce(z.opravljeno_at, cas) end,
      opravil = case when p_opravljeno is null then z.opravil when p_opravljeno then coalesce(z.opravil, ime) end,
      opomba = case when p_opomba is null then z.opomba else nullif(left(trim(p_opomba), 500), '') end,
      voznja_id = coalesce(z.voznja_id, vid)
    where id = z.id returning * into z;
  end if;
  begin
    insert into public.audit_log (razdelek, akcija, opis, kdo_ime)
    values ('Dostave', case when p_opravljeno is null then 'Opomba' when p_opravljeno then 'Opravljeno' else 'Ni opravljeno' end,
            org_ime || ' · ' || to_char(p_dan, 'DD. MM. YYYY') || ' · voznik', ime);
  exception when others then null;
  end;
  return json_build_object('org', p_org, 'opravljeno_at', z.opravljeno_at, 'opravil', z.opravil, 'opomba', z.opomba);
end $$;

alter table public.delivery_note_conflicts add column if not exists opomba_stranka text;
alter table public.delivery_note_conflicts add column if not exists opomba_evidenca text;
