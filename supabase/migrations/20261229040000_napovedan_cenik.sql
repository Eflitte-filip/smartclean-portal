-- 94: stranka dobi drug cenik od izbranega dne (93), artikli starega cenika pa so doslej z izbire izginili takoj:
--     zadnjih dni decembra jih ni bilo več mogoče vpisati. Zdaj ostanejo do tega dne (articles.umik_od); list z
--     zgodnejšim datumom jih ponudi tudi pozneje.
--     Kopija cenika prevzame tudi ceno, ki začne veljati pozneje.
--     Preimenovan artikel obdrži težo in ceno tudi na starih listih, kjer postavka z njim ni bila povezana.
--     Enkratna vožnja, narejena s »Samo ta vožnja«, ve, kateri dan redne nadomešča (dostave_voznje.namesto).

alter table public.articles add column if not exists umik_od date;
comment on column public.articles.umik_od is 'Artikla od tega dne ni več v ceniku stranke; za liste s starejšim datumom ostane na izbiro.';
alter table public.dostave_voznje add column if not exists namesto date;
comment on column public.pricelist.updated_at is 'Kdaj je bila cena vpisana ali spremenjena (preimenovanje, potrditev in vrstni red dneva ne premaknejo).';
comment on column public.dostave_voznje.namesto is 'Enkratna vožnja nadomešča redno na ta dan: ob izbrisu ali premiku redna ta dan odpade.';

-- ── artikel (spet) v ceniku stranke: umik ne velja več ──
create or replace function app.artikel_vkljuci(p_org uuid, p_sifra bigint, p_red integer, p_cenik bigint[] default null::bigint[], out id uuid, out nov boolean)
returns record language plpgsql security definer set search_path to 'public', 'app' as $function$
declare a public.articles; ime text; v_teza numeric; v_viden boolean; prej_od text := coalesce(current_setting('app.cenik_od', true), '');
begin
  select btrim(p.naziv) into ime from public.pricelist p where p.sifra = p_sifra and p.deleted_at is null;
  if ime is null then raise exception 'Artikla % ni v ceniku.', p_sifra using errcode = 'P0002'; end if;
  select x.* into a from public.articles x where x.org_id = p_org and x.cena_sifra = p_sifra and x.aktiven limit 1 for update;
  if a.id is not null then
    if a.umik_od is not null or (p_red is not null and a.sort_order is distinct from p_red) then
      update public.articles x set sort_order = coalesce(p_red, x.sort_order), umik_od = null where x.id = a.id;
    end if;
    id := a.id; nov := false; return;
  end if;
  if p_red is null then
    select coalesce(max(x.sort_order), -1) + 1 into p_red from public.articles x where x.org_id = p_org and x.aktiven;
  end if;
  -- teža in vidnost istoimenskih, kadar ju izbrani zapis nima
  select max(x.teza), bool_or((x.aktiven and x.viden_app)
         or exists (select 1 from public.delivery_note_items i where i.article_id = x.id))
    into v_teza, v_viden
    from public.articles x where x.org_id = p_org and lower(btrim(x.name)) = lower(ime);
  if v_teza is null then
    select min(x.teza) into v_teza from public.articles x
     where x.aktiven and x.teza > 0 and lower(btrim(x.name)) = lower(ime) having count(distinct x.teza) = 1;
  end if;
  -- isti artikel stranke: upokojen, iz cenika, ki ga zapušča (umik_od), ali (ob menjavi cenika, p_cenik) še dejaven pod šifro, ki je nov cenik nima
  select x.* into a from public.articles x
   where x.org_id = p_org
     and (x.cena_sifra = p_sifra or lower(btrim(x.name)) = lower(ime))
     and (not x.aktiven or x.umik_od is not null or p_cenik is not null)
     and (p_cenik is null or x.cena_sifra is null or x.cena_sifra = p_sifra or x.cena_sifra <> all (p_cenik))
   order by (exists (select 1 from public.delivery_note_items i where i.article_id = x.id)
          or exists (select 1 from public.rfid_kosi k where k.article_id = x.id)) desc,
         x.aktiven desc, (x.cena_sifra is not distinct from p_sifra) desc, x.created_at desc, x.id
   limit 1 for update;
  if a.id is not null then
    -- brez izbranega dne: listi pred dnevom, ko stranka dobi nov cenik, obdržijo ceno starega
    if prej_od = '' and a.umik_od > date_trunc('month', now() at time zone 'Europe/Ljubljana')::date then perform set_config('app.cenik_od', a.umik_od::text, true); end if;
    update public.articles x set aktiven = true, umik_od = null, name = ime, cena_sifra = p_sifra, sort_order = p_red, teza = coalesce(x.teza, v_teza),
           viden_app = case when a.aktiven then x.viden_app
             else coalesce(v_viden, false) or exists (select 1 from public.delivery_note_items i where i.article_id = x.id) end
     where x.id = a.id;
    perform set_config('app.cenik_od', prej_od, true);
    id := a.id;
  else
    insert into public.articles (org_id, name, cena_sifra, sort_order, teza, viden_app)
      values (p_org, ime, p_sifra, p_red, v_teza, coalesce(v_viden, false)) returning articles.id into id;
  end if;
  nov := true;   -- te šifre stranka doslej ni imela
end $function$;

-- ── stranka dobi natanko te artikle; od dne p_od (null = od začetka tega meseca) ──
create or replace function public.stranka_cenik(p_org uuid, p_sifre bigint[], p_izprazni boolean default false, p_od date default null)
returns json language plpgsql security definer set search_path to 'public', 'app' as $function$
declare i integer; n boolean; dodanih integer := 0; odstranjenih integer; danes date := (now() at time zone 'Europe/Ljubljana')::date;
        od date := coalesce(p_od, date_trunc('month', danes)::date);
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  if not exists (select 1 from public.orgs where id = p_org) then raise exception 'Stranke ni.' using errcode = 'P0002'; end if;
  if coalesce(cardinality(p_sifre), 0) = 0 and not coalesce(p_izprazni, false) then
    raise exception 'Cenik še nima artiklov.' using errcode = '22023';
  end if;
  if p_od is not null and (p_od < date '2020-01-01' or p_od > danes + 730) then raise exception 'Neveljaven datum.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('stranka_cenik:' || p_org::text));
  perform set_config('app.cenik_od', coalesce(p_od::text, ''), true);
  for i in 1 .. coalesce(cardinality(p_sifre), 0) loop
    select v.nov into n from app.artikel_vkljuci(p_org, p_sifre[i], i - 1, p_sifre) v;
    if n then dodanih := dodanih + 1; end if;
  end loop;
  select count(*) into odstranjenih from public.articles
   where org_id = p_org and aktiven and umik_od is null and (cena_sifra is null or cena_sifra <> all (coalesce(p_sifre, '{}')));
  -- česar nov cenik nima, je na izbiro le še za liste pred tem dnem; ko cenik velja, zapusti tudi tablico in C72.
  -- Klic brez dne (»Uskladi artikle«) menjave, ki šele pride, ne prehiti.
  update public.articles set umik_od = least(umik_od, od), aktiven = od > danes, viden_app = viden_app and od > danes
   where org_id = p_org and aktiven and (cena_sifra is null or cena_sifra <> all (coalesce(p_sifre, '{}')))
     and (p_od is not null or umik_od is null or coalesce(cardinality(p_sifre), 0) = 0);
  perform set_config('app.cenik_od', '', true);
  return json_build_object('dodanih', dodanih, 'odstranjenih', odstranjenih);
end $function$;
revoke all on function public.stranka_cenik(uuid, bigint[], boolean, date) from public, anon;
grant execute on function public.stranka_cenik(uuid, bigint[], boolean, date) to authenticated;

-- Ko dan pride, artikli starega cenika zapustijo tudi tablico in C72 (pokliče portal ob prvem branju cenika tisti dan).
create or replace function public.cenik_umakni() returns integer
language plpgsql security definer set search_path to 'public', 'app' as $function$
declare n integer;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  update public.articles set aktiven = false, viden_app = false
   where aktiven and umik_od <= (now() at time zone 'Europe/Ljubljana')::date;
  get diagnostics n = row_count;
  return n;
end $function$;
revoke all on function public.cenik_umakni() from public, anon;
grant execute on function public.cenik_umakni() to authenticated;

-- ── kopija cenika: isti artikli, zdajšnje in prejšnje cene (tudi tista, ki začne veljati pozneje); cene čakajo na potrditev ──
create or replace function public.cenik_kopiraj(p_iz text, p_v text) returns integer
language plpgsql security definer set search_path to 'public', 'app' as $function$
declare iz text := upper(btrim(coalesce(p_iz, ''))); v text := upper(btrim(coalesce(p_v, ''))); zadnja integer; n integer;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  if v !~ '^[A-ZČŠŽ]{2}$' or v = iz then raise exception 'Neveljavna oznaka.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('cenik:' || v));
  if exists (select 1 from public.pricelist p where p.deleted_at is null and upper(left(btrim(p.koda), 2)) = v) then raise exception 'Oznaka % je zasedena.', v using errcode = '22023'; end if;
  select greatest(900000, coalesce(max(p.sifra), 0)) into zadnja from public.pricelist p;
  with vir as (
    select p.sifra, p.koda, p.naziv, p.em, p.cena1, p.sort_order, (zadnja + row_number() over (order by p.sort_order, p.sifra))::integer as nova
      from public.pricelist p where p.deleted_at is null and upper(left(btrim(p.koda), 2)) = iz
  ), c as (
    insert into public.pricelist (sifra, koda, naziv, em, cena1, cena2, org_id, sort_order, cena_potrjena)
    select vir.nova, v || substr(btrim(vir.koda), 3), vir.naziv, coalesce(vir.em, 'kos'), vir.cena1, vir.cena1, null, vir.sort_order, false from vir returning 1
  ), z as (
    insert into public.cene_prej (sifra, velja_do, cena1)
    select vir.nova, q.velja_do, q.cena1 from vir join public.cene_prej q on q.sifra = vir.sifra returning 1
  )
  select count(*) into n from c;
  return n;
end $function$;
revoke all on function public.cenik_kopiraj(text, text) from public, anon;
grant execute on function public.cenik_kopiraj(text, text) to authenticated;

-- ── cenik v koš in nazaj (87, 90): artikel, ki strankin cenik zapušča, ni njen drugi cenik ──
create or replace function public.cenik_izbrisi(p_predpona text) returns json
language plpgsql security definer set search_path to 'public', 'app' as $function$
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
  -- s = šifra, d = stranka ima poleg tega cenika še druge artikle (taka ga ob obnovi vedno dobi nazaj)
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'v', a.viden_app, 's', a.cena_sifra,
      'd', a.umik_od is not null or exists (select 1 from public.articles x where x.org_id = a.org_id and x.aktiven and x.umik_od is null and x.cena_sifra is not null and x.cena_sifra <> all (sifre)))), '[]') into cl
    from public.articles a where a.aktiven and a.cena_sifra = any (sifre);
  update public.articles a set aktiven = false, viden_app = false where a.aktiven and a.cena_sifra = any (sifre);
  update public.pricelist p set deleted_at = cas where p.sifra = any (sifre);
  insert into public.article_groups (prefix, deleted_at, clani, updated_at) values (pre, cas, cl, cas)
    on conflict (prefix) do update set deleted_at = cas, clani = excluded.clani, updated_at = cas;
  return json_build_object('artiklov', cardinality(sifre));
end $function$;

create or replace function public.cenik_obnovi(p_predpona text) returns json
language plpgsql security definer set search_path to 'public', 'app' as $function$
declare
  pre text := upper(btrim(coalesce(p_predpona, '')));
  g public.article_groups; n integer; s integer;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('cenik:' || pre));
  select * into g from public.article_groups x where x.prefix = pre for update;
  if g.deleted_at is null then raise exception 'Cenika ni več v košu.' using errcode = 'P0002'; end if;
  update public.pricelist p set deleted_at = null
   where p.deleted_at = g.deleted_at and upper(left(btrim(p.koda), 2)) = pre;
  get diagnostics n = row_count;
  -- stranke, ki medtem niso dobile drugega cenika, dobijo svoje artikle nazaj
  with k as (
    select (e ->> 'id')::uuid as id, coalesce((e ->> 'v')::boolean, false) as v, (e ->> 's')::bigint as s, coalesce((e ->> 'd')::boolean, false) as d
      from jsonb_array_elements(coalesce(g.clani, '[]')) e
  ), u as (
    update public.articles a set aktiven = true, viden_app = k.v, cena_sifra = p.sifra, name = btrim(p.naziv) from k, public.pricelist p
     where a.id = k.id and not a.aktiven
       and p.sifra = coalesce(k.s, a.cena_sifra) and p.deleted_at is null and upper(left(btrim(p.koda), 2)) = pre
       and (a.umik_od is null or a.umik_od > (now() at time zone 'Europe/Ljubljana')::date)
       and not exists (select 1 from public.articles x where x.org_id = a.org_id and x.aktiven and x.cena_sifra = p.sifra)
       and (k.d or not exists (select 1 from public.articles x where x.org_id = a.org_id and x.aktiven and x.umik_od is null and x.cena_sifra is not null))
    returning a.org_id
  )
  select count(distinct u.org_id) into s from u;
  update public.article_groups x set deleted_at = null, clani = null, updated_at = now() where x.prefix = pre;
  return json_build_object('artiklov', n, 'strank', s);
end $function$;

-- ── preimenovanje artikla (90): postavka brez povezave se najde le po imenu, zato se pred spremembo imena poveže ──
create or replace function public.posodobi_ime_artikla(p_sifra bigint, p_ime text) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  prej text := coalesce(current_setting('app.potrjen_dovoli', true), '');
  v_art uuid[];
begin
  if not app.is_staff() then
    raise exception 'Za to ni dovoljenja.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_ime), '') = '' then
    raise exception 'Vpiši naziv.' using errcode = '22023';
  end if;

  update public.pricelist set naziv = btrim(p_ime)
   where sifra = p_sifra and naziv is distinct from btrim(p_ime);

  -- artikli strank s to šifro in njihovi upokojeni istoimenski (listi izpred menjave cenika)
  select coalesce(array_agg(x.id), '{}') into v_art from public.articles x
   where x.cena_sifra = p_sifra
      or (not x.aktiven and exists (select 1 from public.articles a where a.org_id = x.org_id and a.aktiven
            and a.cena_sifra = p_sifra and lower(btrim(a.name)) = lower(btrim(x.name))));

  perform set_config('app.potrjen_dovoli', '1', true);
  -- star zapis brez povezave: po novem imenu ga ne bi več našli ne teža ne cena (artikel je na listu le enkrat)
  with p as (
    select distinct on (dn.id, lower(btrim(di.article_name))) di.id, a.id as art
      from public.delivery_note_items di
      join public.delivery_notes dn on dn.id = di.note_id
      join public.articles a on a.org_id = dn.org_id and a.id = any (v_art) and lower(btrim(a.name)) = lower(btrim(di.article_name))
     where di.article_id is null
       and not exists (select 1 from public.delivery_note_items v where v.note_id = di.note_id and v.article_id = a.id)
     order by dn.id, lower(btrim(di.article_name)), a.aktiven desc, a.id, di.id)
  update public.delivery_note_items di set article_id = p.art from p where di.id = p.id;

  -- ime na listih zadnjih treh mesecev, tudi potrjenih: sicer bi imel račun za isti artikel dve vrstici
  update public.delivery_note_items di
     set article_name = btrim(p_ime)
    from public.delivery_notes dn
   where di.article_id = any (v_art)
     and dn.id = di.note_id
     and dn.doc_date >= (current_date - interval '3 months')
     and di.article_name is distinct from btrim(p_ime);
  perform set_config('app.potrjen_dovoli', prej, true);

  update public.articles set name = btrim(p_ime)
   where id = any (v_art) and name is distinct from btrim(p_ime);
end $function$;
revoke all on function public.posodobi_ime_artikla(bigint, text) from public, anon;
grant execute on function public.posodobi_ime_artikla(bigint, text) to authenticated;
