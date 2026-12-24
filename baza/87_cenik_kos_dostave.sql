-- 87 · Cenik in dostave (5.20)
--
-- Cenik v košu je en zapis: spomni se imena, artiklov in strank ter se vrne v enem koraku. Doslej so se iz koša
--   vračali posamezni artikli, ime cenika in povezave s strankami pa so bili izgubljeni.
-- posodobi_ime_artikla spremeni ime tudi v ceniku (prej ločen zahtevek: ob prekinitvi sta se imeni razšli).
-- Šifra artikla je med veljavnimi enolična (dva sočasna vnosa sta lahko dobila isto).
-- Enkratna vožnja ima na svoj dan prednost pred redno: njena ura in opomba veljata v koledarju in pri vozniku.
-- Vožnje gredo v živi kanal: dodana ali spremenjena vožnja se pokaže tudi v drugih odprtih portalih.

-- ── 1. Cenik v košu ─────────────────────────────────────────────────────
alter table public.article_groups
  add column if not exists deleted_at timestamptz,
  add column if not exists clani jsonb;
comment on column public.article_groups.clani is 'Artikli strank ob izbrisu cenika: [{id, v}], v = viden v aplikaciji';

create or replace function public.cenik_izbrisi(p_predpona text)
returns json
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
declare
  pre text := upper(btrim(coalesce(p_predpona, '')));
  cas timestamptz := clock_timestamp();
  sifre bigint[]; cl jsonb;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('cenik:' || pre));
  select coalesce(array_agg(p.sifra), '{}') into sifre from public.pricelist p
   where p.deleted_at is null and upper(left(btrim(p.koda), 2)) = pre;
  if cardinality(sifre) = 0 and not exists (select 1 from public.article_groups g where g.prefix = pre and g.deleted_at is null) then
    raise exception 'Cenik je medtem izbrisan.' using errcode = 'P0002';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'v', a.viden_app)), '[]') into cl
    from public.articles a where a.aktiven and a.cena_sifra = any (sifre);
  update public.articles a set aktiven = false, viden_app = false where a.aktiven and a.cena_sifra = any (sifre);
  update public.pricelist p set deleted_at = cas where p.sifra = any (sifre);
  insert into public.article_groups (prefix, deleted_at, clani, updated_at) values (pre, cas, cl, cas)
    on conflict (prefix) do update set deleted_at = cas, clani = excluded.clani, updated_at = cas;
  return json_build_object('artiklov', cardinality(sifre));
end $$;

create or replace function public.cenik_obnovi(p_predpona text)
returns json
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
declare
  pre text := upper(btrim(coalesce(p_predpona, '')));
  g public.article_groups; n integer; s integer;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('cenik:' || pre));
  select * into g from public.article_groups x where x.prefix = pre for update;
  if g.deleted_at is null then raise exception 'Cenika ni več v košu.' using errcode = 'P0002'; end if;
  update public.pricelist p set deleted_at = null, updated_at = now()
   where p.deleted_at = g.deleted_at and upper(left(btrim(p.koda), 2)) = pre;
  get diagnostics n = row_count;
  -- stranke, ki medtem niso dobile drugega cenika, dobijo svoje artikle nazaj
  with k as (
    select (e ->> 'id')::uuid as id, coalesce((e ->> 'v')::boolean, false) as v from jsonb_array_elements(coalesce(g.clani, '[]')) e
  ), u as (
    update public.articles a set aktiven = true, viden_app = k.v from k
     where a.id = k.id and not a.aktiven
       and exists (select 1 from public.pricelist p where p.sifra = a.cena_sifra and p.deleted_at is null)
       and not exists (select 1 from public.articles x where x.org_id = a.org_id and x.aktiven and x.cena_sifra is not null)
    returning a.org_id
  )
  select count(distinct u.org_id) into s from u;
  update public.article_groups x set deleted_at = null, clani = null, updated_at = now() where x.prefix = pre;
  return json_build_object('artiklov', n, 'strank', s);
end $$;

revoke all on function public.cenik_izbrisi(text) from public, anon;
revoke all on function public.cenik_obnovi(text) from public, anon;
grant execute on function public.cenik_izbrisi(text) to authenticated;
grant execute on function public.cenik_obnovi(text) to authenticated;

-- ── 2. Šifra artikla ────────────────────────────────────────────────────
create unique index if not exists pricelist_koda_veljavna on public.pricelist (upper(btrim(koda)))
  where deleted_at is null and koda is not null;

-- ── 3. Preimenovanje artikla ────────────────────────────────────────────
create or replace function public.posodobi_ime_artikla(p_sifra bigint, p_ime text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  prej text := coalesce(current_setting('app.potrjen_dovoli', true), '');
begin
  if not app.is_staff() then
    raise exception 'Za to ni dovoljenja.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_ime), '') = '' then
    raise exception 'Vpiši naziv.' using errcode = '22023';
  end if;

  update public.pricelist set naziv = btrim(p_ime), updated_at = now()
   where sifra = p_sifra and naziv is distinct from btrim(p_ime);

  -- ime pri strankah
  update public.articles set name = btrim(p_ime)
   where cena_sifra = p_sifra and name is distinct from btrim(p_ime);

  -- ime na listih zadnjih treh mesecev, tudi potrjenih: sicer bi imel račun za isti artikel dve vrstici
  perform set_config('app.potrjen_dovoli', '1', true);
  update public.delivery_note_items di
     set article_name = btrim(p_ime)
    from public.articles a, public.delivery_notes dn
   where di.article_id = a.id
     and a.cena_sifra = p_sifra
     and dn.id = di.note_id
     and dn.doc_date >= (current_date - interval '3 months')
     and di.article_name is distinct from btrim(p_ime);
  perform set_config('app.potrjen_dovoli', prej, true);
end $$;
revoke all on function public.posodobi_ime_artikla(bigint, text) from public, anon;
grant execute on function public.posodobi_ime_artikla(bigint, text) to authenticated;

-- ── 4. Vožnje v živem kanalu ────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'dostave_voznje') then
    alter publication supabase_realtime add table public.dostave_voznje;
  end if;
end $$;

-- ── 5. Enkratna vožnja pred redno ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.dostava_dan(p_dan date)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare r json; ime text;
begin
  if not app.sme_dostava() then raise exception 'Ta račun nima dostopa do dostav.' using errcode = '42501'; end if;
  if p_dan is null then raise exception 'Ni dneva.' using errcode = '22023'; end if;
  select coalesce(nullif(trim(p.full_name), ''), p.email) into ime from public.profiles p where p.id = auth.uid();
  with v as (
    select distinct on (v.org_id) v.org_id, v.id as voznja_id, v.ura, v.opomba
    from public.dostave_voznje v
    where v.deleted_at is null and app.dostava_na_dan(v.zacetek, v.konec, v.ponavljanje, v.dnevi, p_dan)
    order by v.org_id, (v.ponavljanje <> 'ne'), v.ura nulls last, v.created_at
  ), z as (
    select d.* from public.dostave d where d.datum = p_dan and d.deleted_at is null
  ), s as (
    select coalesce(v.org_id, z.org_id) as org_id, v.voznja_id, v.ura, v.opomba as opomba_voznje,
           z.opravljeno_at, z.opravil, z.opomba
    from v full join z on z.org_id = v.org_id
    where (v.org_id is not null and not coalesce(z.izpuscena, false))
       or (v.org_id is null and z.opravljeno_at is not null and not z.izpuscena)
  )
  select coalesce(json_agg(json_build_object(
      'org', o.id, 'ime', o.name, 'naslov', o.address,
      'lat', case when o.geo_naslov is not distinct from o.address then o.lat end,
      'lon', case when o.geo_naslov is not distinct from o.address then o.lon end,
      'rocno', o.geo_rocno and o.geo_naslov is not distinct from o.address,
      'ura', left(s.ura::text, 5), 'voznja', s.voznja_id, 'opomba_voznje', s.opomba_voznje,
      'opravljeno_at', s.opravljeno_at, 'opravil', s.opravil, 'opomba', s.opomba,
      'listi', (select coalesce(json_agg(json_build_object('st', n.number, 'kosov', n.total_pieces) order by n.number), '[]'::json)
                from public.delivery_notes n where n.org_id = o.id and n.doc_date = p_dan and n.deleted_at is null)
    ) order by s.ura nulls last, o.name), '[]'::json) into r
  from s join public.orgs o on o.id = s.org_id
  where o.deleted_at is null;
  return json_build_object('dan', p_dan, 'ime', ime, 'postaje', r);
end $function$;

CREATE OR REPLACE FUNCTION public.dostava_potrdi(p_dan date, p_org uuid, p_opravljeno boolean, p_opomba text DEFAULT NULL::text, p_cas timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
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
    order by (v.ponavljanje <> 'ne'), v.ura nulls last, v.created_at limit 1;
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
end $function$;
