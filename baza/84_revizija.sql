-- ════════════════════════════════════════════════════════════════════════
--  84_revizija.sql — popravki po neodvisni reviziji baze (24. 12. 2026)
--
--  1) Zaklep potrjenih listov (69) je ustavil tudi urejanje cenika: teža,
--     preimenovanje in izbris artikla, ki je na potrjenem listu, niso uspeli.
--     Teža in ime se zdaj posodobita, izbrisan artikel se na listih ohrani.
--  2) Izklopljen račun nima več dostopa do cen, goriva, stroškov in prijav.
--  3) Stranka: teža lista, avtor popravka in cele vrstice artiklov ne pridejo
--     več v njen brskalnik.
--  4) Interna opomba je ena (opomba_evidenca z avtorjem in časom); hkraten
--     popravek dveh oseb se ne prepiše več tiho.
--  5) Dostava: opomba brez odločitve ne prekliče potrditve.
--  6) Manjše: kosi brez listov v košu, koda na tablici, obnova gesla, nočni
--     opomnik, obvestila za vse, izbrisanega zaposlenega je mogoče obnoviti.
--  7) Hitrost: pravice se preverijo enkrat na poizvedbo, ne na vsako vrstico.
--
--  Varno za ponoven zagon.
-- ════════════════════════════════════════════════════════════════════════

-- ── 1. Cenik in potrjeni listi ──────────────────────────────────────────
-- Artikel, ki je na spremnem listu ali čipu, se ob izbrisu upokoji (aktiven = false): list obdrži
-- povezavo, težo in ceno. Zares se izbriše le artikel, ki ga še nihče ni uporabil.
create or replace function app.artikel_upokoji()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
begin
  if auth.uid() is null or pg_trigger_depth() > 1 then return OLD; end if;   -- SQL Editor, izbris stranke
  if exists (select 1 from public.delivery_note_items i where i.article_id = OLD.id)
     or exists (select 1 from public.rfid_kosi k where k.article_id = OLD.id) then
    update public.articles set aktiven = false, viden_app = false where id = OLD.id;
    return null;
  end if;
  return OLD;
end $$;
drop trigger if exists trg_artikel_upokoji on public.articles;
create trigger trg_artikel_upokoji
  before delete on public.articles
  for each row execute function app.artikel_upokoji();

-- pri stranki je lahko ob upokojenem artiklu iste šifre en dejaven
drop index if exists public.articles_org_cena_unikat;
create unique index articles_org_cena_unikat on public.articles (org_id, cena_sifra)
  where cena_sifra is not null and aktiven;

-- izbris, ki ga je zaklep ustavil na pol poti (cena je že izbrisana, artikel pri stranki je ostal)
update public.articles a set aktiven = false, viden_app = false
  from public.pricelist p
 where p.sifra = a.cena_sifra and p.deleted_at is not null and a.aktiven;

-- artikel, ki pride na spremni list, se pokaže v aplikaciji; upokojen ne
create or replace function public.razkrij_artikel_ob_uporabi()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_org uuid;
begin
  if NEW.article_id is not null then
    update public.articles set viden_app = true
     where id = NEW.article_id and viden_app = false and aktiven;
  elsif NEW.article_name is not null then
    select org_id into v_org from public.delivery_notes where id = NEW.note_id;
    update public.articles set viden_app = true
     where org_id = v_org and viden_app = false and aktiven
       and lower(btrim(name)) = lower(btrim(NEW.article_name));
  end if;
  return NEW;
end $$;

-- Teža lista se preračuna ob spremembi kosov ali artikla, ne ob preimenovanju.
create or replace function public.dn_recompute_from_items()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_note uuid;
begin
  if TG_OP = 'UPDATE' and NEW.note_id = OLD.note_id and NEW.pieces = OLD.pieces and NEW.article_id = OLD.article_id then
    return null;
  end if;
  v_note := coalesce(NEW.note_id, OLD.note_id);
  update public.delivery_notes set weight_kg = public.dn_weight(v_note) where id = v_note;
  return null;
end $$;

-- Dopolnjena ali popravljena teža artikla velja za vse njegove liste, tudi potrjene (tako je bilo pred
-- zaklepom; teža ni podlaga za račun). Vsebina in kosi potrjenega lista ostanejo zaklenjeni.
create or replace function public.art_teza_recompute()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  prej text := coalesce(current_setting('app.potrjen_dovoli', true), '');
begin
  if NEW.teza is not distinct from OLD.teza then return NEW; end if;
  perform set_config('app.potrjen_dovoli', '1', true);
  update public.delivery_notes dn
     set weight_kg = public.dn_weight(dn.id)
   where dn.id in (
     select i.note_id from public.delivery_note_items i
     join public.delivery_notes n on n.id = i.note_id
     where i.article_id = NEW.id
        or (i.article_id is null and n.org_id = NEW.org_id and lower(i.article_name) = lower(NEW.name)));
  perform set_config('app.potrjen_dovoli', prej, true);
  return NEW;
end $$;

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

-- dn_weight kličejo le prožilci (kot lastnik baze); prek API bi vrnila težo tujega lista
revoke all on function public.dn_weight(uuid) from public, anon, authenticated;

-- ── 2. Izklopljen račun ─────────────────────────────────────────────────
alter policy pricelist_staff_all on public.pricelist to authenticated
  using ((select app.is_staff())) with check ((select app.is_staff()));
alter policy dl_staff_select on public.device_logins to authenticated using ((select app.is_staff()));
alter policy dl_staff_insert on public.device_logins to authenticated with check ((select app.is_staff()));

create or replace function app.sme_gorivo()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select app.je_lastnik() or exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active and coalesce(p.super_admin, false));
$$;

-- Dostop do čipov in dostav je dodatek k vlogi »Zaposleni«; ob spremembi vloge ne ostane.
create or replace function app.sme_rfid()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'app'
as $$
  select app.je_lastnik() or exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active
      and (coalesce(p.is_staff, false) or coalesce(p.super_admin, false)
           or (coalesce(p.zaposleni, false) and coalesce(p.rfid_dostop, false))));
$$;
create or replace function app.sme_dostava()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'app'
as $$
  select app.je_lastnik() or exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active
      and (coalesce(p.is_staff, false) or coalesce(p.super_admin, false)
           or (coalesce(p.zaposleni, false) and coalesce(p.dostava_dostop, false))));
$$;

-- Kodo za tablico si vsak nastavi sam. Drugim: admin vsem razen adminom, osebje le zaposlenim.
create or replace function app.sme_kode(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'app'
as $$
  select auth.uid() is not null and (
    p_user = auth.uid()
    or app.je_lastnik()
    or exists (select 1 from public.profiles jaz, public.profiles t
                where jaz.id = auth.uid() and jaz.active and t.id = p_user
                  and not coalesce(t.super_admin, false)
                  and (coalesce(jaz.super_admin, false)
                       or (coalesce(jaz.is_staff, false) and not coalesce(t.is_staff, false))))
  )
$$;

-- ── 3. Stranka ──────────────────────────────────────────────────────────
create or replace view public.listi_stranke
with (security_barrier = true)
as
select d.id, d.org_id, d.location_id, d.number, d.doc_year, d.doc_seq, d.doc_date,
       d.total_pieces, null::numeric(10,2) as weight_kg, d.issued_name, d.transport, d.potrjeno,
       d.opomba_stranka, null::text as popravil, d.popravljeno_at, d.source, d.legacy_id, d.created_at
from public.delivery_notes d
where d.deleted_at is null
  and app.can_see(d.org_id, d.location_id);
revoke all on public.listi_stranke from public, anon, authenticated;
grant select on public.listi_stranke to authenticated;

create or replace view public.artikli_stranke
with (security_barrier = true)
as
select a.id, a.org_id, a.name, a.sort_order
from public.articles a
where a.aktiven and a.org_id in (select app.my_org_ids());
revoke all on public.artikli_stranke from public, anon, authenticated;
grant select on public.artikli_stranke to authenticated;
drop policy if exists member_read_own_articles on public.articles;

-- Obvestilo »za vse« dobijo sodelavci, ne stranke.
create or replace function app.je_sodelavec()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'app'
as $$
  select app.je_lastnik() or exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active
      and (coalesce(p.is_staff, false) or coalesce(p.super_admin, false) or coalesce(p.zaposleni, false)));
$$;
revoke all on function app.je_sodelavec() from public;
grant execute on function app.je_sodelavec() to authenticated;
alter policy obvestila_read on public.obvestila using (
  (select app.je_lastnik())
  or (aktivno and (prejemnik = (select auth.uid()) or (prejemnik is null and (select app.je_sodelavec()))))
);

-- ── 4. Spremni list: ena interna opomba, hkraten popravek ───────────────
-- opomba (zapisek) in opomba_evidenca sta bili dve polji za isto stvar
update public.delivery_notes
   set opomba_evidenca = case when coalesce(btrim(opomba_evidenca), '') = '' or btrim(opomba_evidenca) = btrim(opomba)
                              then btrim(opomba) else btrim(opomba_evidenca) || E'\n' || btrim(opomba) end,
       opomba = null
 where coalesce(btrim(opomba), '') <> '';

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

-- ── 6. Manjše ───────────────────────────────────────────────────────────
-- Kosi po artiklih: brez listov v košu, ena poizvedba namesto ene na artikel
create or replace function public.stranka_kosi(p_org uuid)
returns table(article_id uuid, kosov bigint)
language sql
stable
security definer
set search_path to 'public', 'app'
as $$
  with sme as (select app.is_staff() as ok),
  p as (
    select i.article_id as aid, lower(btrim(i.article_name)) as ime, sum(i.pieces)::bigint as kosov
    from public.delivery_notes n
    join public.delivery_note_items i on i.note_id = n.id
    where n.org_id = p_org and n.deleted_at is null and (select ok from sme)
    group by 1, 2
  )
  select a.id,
         (coalesce((select sum(p.kosov) from p where p.aid = a.id), 0)
        + coalesce((select sum(p.kosov) from p where p.aid is null and p.ime = lower(btrim(a.name))), 0))::bigint
  from public.articles a
  where a.org_id = p_org and (select ok from sme);
$$;

-- Nočni opomnik: vnaprej vpisan prihod ni odprta izmena
create or replace function public.odprte_izmene()
returns table(ime text, prihod timestamptz)
language sql
security definer
set search_path to 'public'
as $$
  select e.ime, le.ts as prihod
  from public.employees e
  join lateral (
    select ev.type, ev.ts from public.att_events ev
    where ev.employee_id = e.id and ev.ts <= now()
    order by ev.ts desc
    limit 1
  ) le on true
  where e.active and le.type = 'in'
  order by le.ts;
$$;

-- Izbrisan zaposleni gre z vsemi urami v koš, od koder ga je mogoče obnoviti (evidenca ur je trajna).
create table if not exists app.kos_zaposlenih (
  id uuid primary key,
  zaposleni jsonb not null,
  dogodki jsonb not null,
  izbrisan_at timestamptz not null default now(),
  izbrisal uuid
);
alter table app.kos_zaposlenih enable row level security;
revoke all on app.kos_zaposlenih from public, anon, authenticated;

create or replace function public.zaposleni_izbrisi(p_id uuid)
returns integer
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
declare z public.employees; d jsonb;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  select * into z from public.employees where id = p_id for update;
  if not found then raise exception 'Zaposlenega ni.' using errcode = 'P0002'; end if;
  select coalesce(jsonb_agg(to_jsonb(e) order by e.ts), '[]'::jsonb) into d from public.att_events e where e.employee_id = p_id;
  insert into app.kos_zaposlenih (id, zaposleni, dogodki, izbrisal) values (p_id, to_jsonb(z), d, auth.uid())
    on conflict (id) do update set zaposleni = excluded.zaposleni, dogodki = excluded.dogodki, izbrisan_at = now(), izbrisal = excluded.izbrisal;
  delete from public.employees where id = p_id;
  return jsonb_array_length(d);
end $$;

create or replace function public.zaposleni_kos()
returns table(id uuid, ime text, vpisov integer, izbrisan_at timestamptz)
language sql
stable
security definer
set search_path to 'public', 'app'
as $$
  select k.id, k.zaposleni ->> 'ime', jsonb_array_length(k.dogodki), k.izbrisan_at
  from app.kos_zaposlenih k
  where app.is_staff() and k.izbrisan_at > now() - interval '30 days'
  order by k.izbrisan_at desc
$$;

create or replace function public.zaposleni_obnovi(p_id uuid)
returns text
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
declare k app.kos_zaposlenih; z public.employees;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  select * into k from app.kos_zaposlenih where id = p_id for update;
  if not found then raise exception 'Zaposlenega ni.' using errcode = 'P0002'; end if;
  z := jsonb_populate_record(null::public.employees, k.zaposleni);
  -- kartica ali račun sta medtem morda že pri drugem
  if exists (select 1 from public.employees e where e.card_token = z.card_token) then z.card_token := null; end if;
  if z.profile_id is not null and (exists (select 1 from public.employees e where e.profile_id = z.profile_id)
     or not exists (select 1 from public.profiles p where p.id = z.profile_id)) then z.profile_id := null; end if;
  insert into public.employees (id, org_id, ime, profile_id, card_token, active, created_at)
    values (z.id, z.org_id, z.ime, z.profile_id, z.card_token, z.active, z.created_at);
  insert into public.att_events (id, org_id, employee_id, terminal_id, ts, type, source, nonce, created_at, potrjeno)
    select d.id, d.org_id, d.employee_id, d.terminal_id, d.ts, d.type, d.source, d.nonce, d.created_at, d.potrjeno
    from jsonb_populate_recordset(null::public.att_events, k.dogodki) d;
  delete from app.kos_zaposlenih where id = p_id;
  return z.ime;
end $$;
revoke all on function public.zaposleni_izbrisi(uuid) from public, anon;
revoke all on function public.zaposleni_kos() from public, anon;
revoke all on function public.zaposleni_obnovi(uuid) from public, anon;
grant execute on function public.zaposleni_izbrisi(uuid) to authenticated;
grant execute on function public.zaposleni_kos() to authenticated;
grant execute on function public.zaposleni_obnovi(uuid) to authenticated;

-- Manjkajoče številke: od leta 2027 se vsako leto začne z 1 (leto 2026 se je začelo sredi štetja)
create or replace function public.app_stevilke_pregled()
returns table(leto integer, stevilka integer, brez_lista boolean, oznacil text, oznaceno timestamptz, prej_datum date)
language sql
stable
security definer
set search_path to 'public', 'app'
as $$
  with meje as (
    select n.doc_year, case when n.doc_year >= 2027 then 1 else min(n.doc_seq) end as od, max(n.doc_seq) as dok
    from public.delivery_notes n
    where n.doc_seq is not null
      and n.doc_year >= extract(year from current_date)::integer - 1
    group by n.doc_year
  ), vse as (
    select m.doc_year, s::integer as doc_seq
    from meje m, generate_series(m.od, m.dok) s
  )
  select v.doc_year, v.doc_seq, b.doc_seq is not null, b.oznacil, b.ustvarjeno,
    (select p.doc_date from public.delivery_notes p
      where p.doc_year = v.doc_year and p.doc_seq < v.doc_seq and p.deleted_at is null
      order by p.doc_seq desc limit 1)
  from vse v
  left join public.stevilke_brez_lista b on b.doc_year = v.doc_year and b.doc_seq = v.doc_seq
  where app.is_staff()
    and not exists (select 1 from public.delivery_notes n where n.doc_year = v.doc_year and n.doc_seq = v.doc_seq)
    and not exists (select 1 from public.stevilke_rezervacije r where r.doc_year = v.doc_year and r.doc_seq = v.doc_seq and r.potece >= now())
  order by v.doc_year desc, v.doc_seq
  limit 1000;
$$;

-- Obnova gesla: napačni poskusi se štejejo le ob veljavni kodi, sicer bi lahko kdor koli zaklenil tuj naslov
create or replace function public.reg_poskus(p_email text, p_namen text, p_hash text)
returns json
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
declare
  e text := lower(btrim(coalesce(p_email, '')));
  k text := 'otp-napaka:' || coalesce(p_namen, '') || ':' || lower(btrim(coalesce(p_email, '')));
  z public.eposta_kode;
  napak int;
begin
  perform pg_advisory_xact_lock(hashtext(k));   -- vzporedni poskusi za isti naslov si sledijo
  select count(*) into napak from public.omejitve where kljuc = k and cas > now() - interval '24 hours';
  if napak >= 10 then return json_build_object('napaka', 'zaklenjeno'); end if;
  select * into z from public.eposta_kode where email = e and namen = p_namen order by ustvarjeno desc limit 1 for update;
  if z.id is null then return json_build_object('napaka', 'ni'); end if;
  if z.velja_do < now() then return json_build_object('napaka', 'poteklo'); end if;
  if z.poskusi >= 5 then return json_build_object('napaka', 'poskusi'); end if;
  if z.koda_hash is distinct from p_hash then
    update public.eposta_kode set poskusi = poskusi + 1 where id = z.id;
    insert into public.omejitve (kljuc) values (k);
    if napak + 1 >= 10 then return json_build_object('napaka', 'zaklenjeno'); end if;
    if z.poskusi + 1 >= 5 then return json_build_object('napaka', 'poskusi'); end if;
    return json_build_object('napaka', 'koda');
  end if;
  return json_build_object('ok', true, 'id', z.id, 'ime', z.ime, 'povabilo_id', z.povabilo_id);
end $$;

-- ── 7. Hitrost: pogoj, ki ni odvisen od vrstice, se izračuna enkrat ─────
alter policy staff_all_notes  on public.delivery_notes using ((select app.is_staff())) with check ((select app.is_staff()));
alter policy app_sel          on public.delivery_notes using ((select public.sme_app()));
alter policy app_upd          on public.delivery_notes using ((select public.sme_app())) with check ((select public.sme_app()));
alter policy device_read_notes on public.delivery_notes
  using ((select app.is_device()) and source = 'tablet'::app.note_source);
alter policy device_update_notes on public.delivery_notes
  using ((select app.is_device()) and source = 'tablet'::app.note_source)
  with check ((select app.is_device()) and source = 'tablet'::app.note_source);

alter policy staff_all_items on public.delivery_note_items using ((select app.is_staff())) with check ((select app.is_staff()));
alter policy app_sel         on public.delivery_note_items using ((select public.sme_app()));
alter policy app_del         on public.delivery_note_items using ((select public.sme_app()));
alter policy app_upd         on public.delivery_note_items using ((select public.sme_app())) with check ((select public.sme_app()));
alter policy device_read_items on public.delivery_note_items
  using ((select app.is_device()) and exists (select 1 from public.delivery_notes d
          where d.id = delivery_note_items.note_id and d.source = 'tablet'::app.note_source));
alter policy device_delete_items on public.delivery_note_items
  using ((select app.is_device()) and exists (select 1 from public.delivery_notes d
          where d.id = delivery_note_items.note_id and d.source = 'tablet'::app.note_source));

alter policy staff_all_articles   on public.articles using ((select app.is_staff())) with check ((select app.is_staff()));
alter policy app_sel              on public.articles using ((select public.sme_app()));
alter policy device_read_articles on public.articles using ((select app.is_device()));

alter policy staff_all_orgs   on public.orgs using ((select app.is_staff())) with check ((select app.is_staff()));
alter policy app_sel          on public.orgs using ((select public.sme_app()));
alter policy device_read_orgs on public.orgs using ((select app.is_device()));

alter policy app_sel on public.pricelist using ((select public.sme_app()));

alter policy staff_all_att_events on public.att_events using ((select app.is_staff())) with check ((select app.is_staff()));
alter policy staff_all_employees  on public.employees  using ((select app.is_staff())) with check ((select app.is_staff()));

alter policy staff_all_profiles on public.profiles using ((select app.is_staff())) with check ((select app.is_staff()));
alter policy app_self           on public.profiles using (id = (select auth.uid()));
alter policy read_own_profile   on public.profiles using (id = (select auth.uid()));

alter policy staff_read_audit on public.audit_log using ((select app.is_staff()));
