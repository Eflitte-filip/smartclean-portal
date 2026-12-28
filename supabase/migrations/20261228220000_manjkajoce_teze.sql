-- ════════════════════════════════════════════════════════════════════════
--  91_manjkajoce_teze.sql — kosi brez teže na enem mestu (28. 12. 2026)
--
--  Artikel pri stranki nima teže → njegovi kosi štejejo 0 kg, zato so teža,
--  teža na uro in €/kg v Statistiki napačni. Doslej je bilo treba težo vpisati
--  pri vsaki stranki posebej.
--    teze_manjkajo(od, do) – artikli brez teže (po imenu): koliko kosov v obdobju, pri
--                            koliko strankah, vsi istoimenski artikli in teža drugje
--    teze_vpisi(teze)      – vpiše teže več artiklom hkrati; razveljavitev jih
--                            pobriše le tam, kjer se medtem niso spremenile
--
--  Varno za vnovičen zagon.
-- ════════════════════════════════════════════════════════════════════════
create or replace function public.teze_manjkajo(p_od date, p_do date)
 returns table(ime text, kosov bigint, strank integer, artikli uuid[], najmanj numeric, najvec numeric)
 language sql
 stable security definer
 set search_path to 'public', 'app'
as $function$
  with kosi as (   -- postavke, ki štejejo 0 kg (isto pravilo kot dn_weight)
    select n.org_id, lower(btrim(coalesce(a.name, i.article_name))) as k, sum(i.pieces)::bigint as kosov
      from public.delivery_notes n
      join public.delivery_note_items i on i.note_id = n.id
      left join public.articles a on a.id = i.article_id
     where n.deleted_at is null and n.doc_date between p_od and p_do and i.pieces > 0 and a.teza is null
       and (i.article_id is not null or not exists (select 1 from public.articles b
             where b.org_id = n.org_id and b.teza is not null and lower(b.name) = lower(i.article_name)))
       and (select app.is_staff())
     group by 1, 2
  ), prazni as (   -- vsi istoimenski artikli brez teže, tudi pri strankah, ki jih še niso oprale
    select lower(btrim(r.name)) as k, array_agg(r.id order by r.id) as artikli, array_agg(distinct r.org_id) as orgs,
           mode() within group (order by btrim(r.name)) as ime
      from public.articles r where r.teza is null group by 1
  ), drugje as (
    select lower(btrim(a.name)) as k, min(a.teza) as najmanj, max(a.teza) as najvec
      from public.articles a where a.aktiven and a.teza > 0 group by 1
  )
  select p.ime, sum(z.kosov)::bigint, count(*)::int, p.artikli, d.najmanj, d.najvec
    from kosi z
    join prazni p on p.k = z.k and z.org_id = any (p.orgs)
    left join drugje d on d.k = z.k
   group by p.ime, p.artikli, d.najmanj, d.najvec
   order by 2 desc, 1;
$function$;

create or replace function public.teze_vpisi(p_teze jsonb, p_razveljavi boolean default false)
 returns integer
 language plpgsql
 set search_path to 'public', 'app'
as $function$
declare n integer;
begin
  update public.articles a set teza = case when p_razveljavi then null else v.teza end
    from (select distinct on (id) id, teza from (
            select (x->>'teza')::numeric as teza, jsonb_array_elements_text(x->'artikli')::uuid as id
              from jsonb_array_elements(coalesce(p_teze, '[]'::jsonb)) x) y where teza > 0) v
   where a.id = v.id and (case when p_razveljavi then a.teza = v.teza else a.teza is null end);
  get diagnostics n = row_count;
  return n;
end $function$;

revoke all on function public.teze_manjkajo(date, date) from public, anon;
revoke all on function public.teze_vpisi(jsonb, boolean) from public, anon;
grant execute on function public.teze_manjkajo(date, date) to authenticated;
grant execute on function public.teze_vpisi(jsonb, boolean) to authenticated;

-- nov artikel stranke prevzame težo, ki jo ima pri vseh drugih strankah enako
create or replace function app.artikel_vkljuci(p_org uuid, p_sifra bigint, p_red integer, p_cenik bigint[] DEFAULT NULL::bigint[], OUT id uuid, OUT nov boolean)
 RETURNS record
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare a public.articles; ime text; v_teza numeric; v_viden boolean;
begin
  select btrim(p.naziv) into ime from public.pricelist p where p.sifra = p_sifra and p.deleted_at is null;
  if ime is null then raise exception 'Artikla % ni v ceniku.', p_sifra using errcode = 'P0002'; end if;
  select x.* into a from public.articles x where x.org_id = p_org and x.cena_sifra = p_sifra and x.aktiven limit 1 for update;
  if a.id is not null then
    if p_red is not null and a.sort_order is distinct from p_red then
      update public.articles x set sort_order = p_red where x.id = a.id;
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
  -- isti artikel stranke: upokojen ali (ob menjavi cenika, p_cenik) še dejaven pod šifro, ki je nov cenik nima
  select x.* into a from public.articles x
   where x.org_id = p_org
     and (x.cena_sifra = p_sifra or lower(btrim(x.name)) = lower(ime))
     and (not x.aktiven or p_cenik is not null)
     and (p_cenik is null or x.cena_sifra is null or x.cena_sifra = p_sifra or x.cena_sifra <> all (p_cenik))
   order by (exists (select 1 from public.delivery_note_items i where i.article_id = x.id)
          or exists (select 1 from public.rfid_kosi k where k.article_id = x.id)) desc,
         x.aktiven desc, (x.cena_sifra is not distinct from p_sifra) desc, x.created_at desc, x.id
   limit 1 for update;
  if a.id is not null then
    update public.articles x set aktiven = true, name = ime, cena_sifra = p_sifra, sort_order = p_red, teza = coalesce(x.teza, v_teza),
           viden_app = case when a.aktiven then x.viden_app
             else coalesce(v_viden, false) or exists (select 1 from public.delivery_note_items i where i.article_id = x.id) end
     where x.id = a.id;
    id := a.id;
  else
    insert into public.articles (org_id, name, cena_sifra, sort_order, teza, viden_app)
      values (p_org, ime, p_sifra, p_red, v_teza, coalesce(v_viden, false)) returning articles.id into id;
  end if;
  nov := true;   -- te šifre stranka doslej ni imela
end $function$;

-- dostava, potrjena brez signala, obdrži svoj čas, tudi če telefon dobi povezavo šele čez več dni
create or replace function public.dostava_potrdi(p_dan date, p_org uuid, p_opravljeno boolean, p_opomba text DEFAULT NULL::text, p_cas timestamp with time zone DEFAULT NULL::timestamp with time zone)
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
  cas := case when p_cas is not null and p_cas between now() - interval '15 days' and now() + interval '5 minutes' then least(p_cas, now()) else now() end;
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
            org_ime || ' · ' || to_char(p_dan, 'FMDD. FMMM. YYYY') || ' · voznik' || coalesce(' · ' || nullif(left(trim(p_opomba), 200), ''), ''), ime);
  exception when others then null;
  end;
  return json_build_object('org', p_org, 'opravljeno_at', z.opravljeno_at, 'opravil', z.opravil, 'opomba', z.opomba);
end $function$;
