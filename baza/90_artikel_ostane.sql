-- ════════════════════════════════════════════════════════════════════════
--  90_artikel_ostane.sql — artikel stranke ob menjavi cenika ostane isti (28. 12. 2026)
--
--  Ko je stranka dobila drug cenik, je istoimenski artikel dobil NOV zapis, stari
--  pa se je upokojil. Povezovalo ju je le še ime, zato popravek teže ni prišel do
--  starih listov, preimenovanje je starejše kose pustilo pri stari ceni, čipi so
--  ostali na upokojenem artiklu, »oprano« pa se je začelo znova pri 0.
--  Zdaj isti zapis dobi le novo šifro: listi, čipi, teža in vidnost ostanejo.
--    artikel_vkljuci       – najprej poišče istoimenski artikel stranke
--    art_teza_recompute, posodobi_ime_artikla, stranka_kosi, rfid_potrdi
--                          – upoštevajo tudi upokojenega istoimenskega
--    cenik_izbrisi/obnovi  – cenik v košu si zapomni šifre in vrne natanko prejšnje stanje
--    ure_shrani            – ponovljen zapis po izgubljenem odgovoru ne podvoji izmene
--    profiles              – prijavljeni računov ne vpisujejo in ne brišejo (to dela le strežnik)
--
--  Varno za vnovičen zagon.
-- ════════════════════════════════════════════════════════════════════════

drop function if exists app.artikel_vkljuci(uuid, bigint, integer);
create or replace function app.artikel_vkljuci(p_org uuid, p_sifra bigint, p_red integer, p_cenik bigint[] default null, out id uuid, out nov boolean)
 returns record
 language plpgsql
 security definer
 set search_path to 'public', 'app'
as $function$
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
revoke all on function app.artikel_vkljuci(uuid, bigint, integer, bigint[]) from public, anon, authenticated;

create or replace function public.stranka_cenik(p_org uuid, p_sifre bigint[], p_izprazni boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare i integer; n boolean; dodanih integer := 0; odstranjenih integer;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  if not exists (select 1 from public.orgs where id = p_org) then raise exception 'Stranke ni.' using errcode = 'P0002'; end if;
  if coalesce(cardinality(p_sifre), 0) = 0 and not coalesce(p_izprazni, false) then
    raise exception 'Cenik še nima artiklov.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('stranka_cenik:' || p_org::text));
  for i in 1 .. coalesce(cardinality(p_sifre), 0) loop
    select v.nov into n from app.artikel_vkljuci(p_org, p_sifre[i], i - 1, p_sifre) v;
    if n then dodanih := dodanih + 1; end if;
  end loop;
  select count(*) into odstranjenih from public.articles
   where org_id = p_org and aktiven and (cena_sifra is null or cena_sifra <> all (coalesce(p_sifre, '{}')));
  -- kar je na listih ali čipih, prožilec upokoji (84), ostalo izbriše
  delete from public.articles
   where org_id = p_org and aktiven and (cena_sifra is null or cena_sifra <> all (coalesce(p_sifre, '{}')));
  return json_build_object('dodanih', dodanih, 'odstranjenih', odstranjenih);
end $function$;

create or replace function public.art_teza_recompute()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  -- upokojen istoimenski artikel iste stranke ima isto težo (njegove liste popravi njegov prožilec)
  if NEW.aktiven then
    update public.articles r set teza = NEW.teza
     where r.org_id = NEW.org_id and r.id <> NEW.id and not r.aktiven
       and lower(btrim(r.name)) = lower(btrim(NEW.name)) and r.teza is distinct from NEW.teza;
  end if;
  return NEW;
end $function$;

create or replace function public.posodobi_ime_artikla(p_sifra bigint, p_ime text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  update public.pricelist set naziv = btrim(p_ime), updated_at = now()
   where sifra = p_sifra and naziv is distinct from btrim(p_ime);

  -- artikli strank s to šifro in njihovi upokojeni istoimenski (listi izpred menjave cenika)
  select coalesce(array_agg(x.id), '{}') into v_art from public.articles x
   where x.cena_sifra = p_sifra
      or (not x.aktiven and exists (select 1 from public.articles a where a.org_id = x.org_id and a.aktiven
            and a.cena_sifra = p_sifra and lower(btrim(a.name)) = lower(btrim(x.name))));

  -- ime na listih zadnjih treh mesecev, tudi potrjenih: sicer bi imel račun za isti artikel dve vrstici
  perform set_config('app.potrjen_dovoli', '1', true);
  update public.delivery_note_items di
     set article_name = btrim(p_ime)
    from public.articles a, public.delivery_notes dn
   where a.id = any (v_art)
     and dn.id = di.note_id
     and (di.article_id = a.id or (di.article_id is null and dn.org_id = a.org_id and lower(btrim(di.article_name)) = lower(btrim(a.name))))
     and dn.doc_date >= (current_date - interval '3 months')
     and di.article_name is distinct from btrim(p_ime);
  perform set_config('app.potrjen_dovoli', prej, true);

  -- ime pri strankah (po listih: star zapis brez povezave se najde po dosedanjem imenu)
  update public.articles set name = btrim(p_ime)
   where id = any (v_art) and name is distinct from btrim(p_ime);
end $function$;

create or replace function public.stranka_kosi(p_org uuid)
 RETURNS TABLE(article_id uuid, kosov bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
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
        + coalesce((select sum(p.kosov) from p where p.aid is null and p.ime = lower(btrim(a.name))), 0)
        + case when a.aktiven then coalesce((select sum(p.kosov) from p join public.articles r on r.id = p.aid
            where not r.aktiven and lower(btrim(r.name)) = lower(btrim(a.name))), 0) else 0 end)::bigint
  from public.articles a
  where a.org_id = p_org and (select ok from sme);
$function$;

create or replace function public.rfid_potrdi(p_tip text, p_epcs text[], p_kljuc uuid, p_izdal text DEFAULT NULL::text, p_preveri boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare
  vsi text[]; dvoumni text[]; g record; s uuid; v_note uuid; v_seq int; v_leto int; v_danes date; i int;
  listi jsonb := '[]'; znanih int := 0; v_izdal text; v_ze jsonb; v_prstni text;
begin
  if not app.sme_rfid() then raise exception 'Ta račun nima dostopa do čipov.' using errcode = '42501'; end if;
  if p_tip not in ('prevzem', 'oddaja') then raise exception 'Neveljavna vrsta skeniranja.' using errcode = '22023'; end if;
  if p_kljuc is null then raise exception 'Manjka ključ potrditve.' using errcode = '22023'; end if;
  vsi := app.rfid_epci(p_epcs);
  v_prstni := md5(p_tip || ':' || array_to_string(array(select x from unnest(vsi) x order by x), ','));
  -- ponovljena potrditev (dvojni klik, ponovitev po izpadu omrežja): vrni že narejeno, nič dvakrat
  perform pg_advisory_xact_lock(hashtext('sc_rfid_potrdi'), hashtext(p_kljuc::text));
  if exists (select 1 from public.rfid_seje where kljuc = p_kljuc) then
    if exists (select 1 from public.rfid_seje where kljuc = p_kljuc and prstni is not null and prstni <> v_prstni) then
      raise exception 'kljuc_porabljen' using errcode = 'P0001', hint = 'Ključ potrditve je že porabljen za drugo skeniranje.';
    end if;
    return (select json_build_object('ponovljeno', true, 'kosov', coalesce(sum(cardinality(x.kosi)), 0), 'neznanih', 0, 'dvoumni', '{}'::text[],
      'listi', coalesce(jsonb_agg(jsonb_build_object('org', x.org_id, 'note', x.note_id, 'stevilka', d.number, 'kosov', cardinality(x.kosi)) order by o.name), '[]'))
      from public.rfid_seje x join public.orgs o on o.id = x.org_id left join public.delivery_notes d on d.id = x.note_id where x.kljuc = p_kljuc);
  end if;
  perform pg_advisory_xact_lock(hashtext('sc_rfid'));   -- skupaj z označevanjem in stanjem (vrstni red: ključ → sc_rfid → leto)
  -- izdal: ime prijavljenega iz profila (odjemalec ga ne more podtakniti), sicer poslano ime
  select nullif(btrim(coalesce(full_name, '')), '') into v_izdal from public.profiles where id = auth.uid();
  v_izdal := coalesce(v_izdal, nullif(btrim(coalesce(p_izdal, '')), ''));
  v_danes := (now() at time zone 'Europe/Ljubljana')::date;
  v_leto := extract(year from v_danes)::int;
  if p_tip = 'oddaja' then perform pg_advisory_xact_lock(hashtext('sc_stevilke_listov'), v_leto); end if;   -- isto zaklepanje kot rezervacija številk (70)

  -- pri več (živih) strankah: šele po zaklepu, da vmesno označevanje ne pobegne
  select coalesce(array_agg(epc), '{}') into dvoumni from (
    select k.epc from public.rfid_kosi k join public.orgs o on o.id = k.org_id and o.deleted_at is null and coalesce(o.active, true)
    where k.epc = any (vsi) and k.stanje <> 'odpisan' group by k.epc having count(distinct k.org_id) > 1) x;

  -- že oddano (po zaklepu: druga naprava, ki je potrdila prej, je že vidna)
  if p_tip = 'oddaja' and coalesce(p_preveri, false) then
    with kandidati as (
      select k.id, k.org_id, k.epc from public.rfid_kosi k
      where k.epc = any (vsi) and not (k.epc = any (dvoumni)) and k.stanje <> 'odpisan'),
    zadnja as (   -- zadnja veljavna seja kosa v 12 urah: prevzem ali oddaja z neizbrisanim listom
      select distinct on (c.id) c.id kos_id, c.org_id, c.epc, s2.tip, s2.note_id, d.number, s2.created_at
      from kandidati c
      join public.rfid_seje s2 on s2.kosi @> array[c.id] and s2.org_id = c.org_id and s2.tip in ('prevzem', 'oddaja')
        and s2.created_at > now() - interval '12 hours'
      left join public.delivery_notes d on d.id = s2.note_id
      where s2.tip = 'prevzem' or (d.id is not null and d.deleted_at is null)
      order by c.id, s2.created_at desc),
    ze as (
      select z.org_id, array_agg(distinct z.epc) epcs, count(*)::int n, max(z.created_at) cas,
        jsonb_agg(distinct jsonb_build_object('note', z.note_id, 'stevilka', z.number)) ze_listi
      from zadnja z where z.tip = 'oddaja'
      group by z.org_id)
    select coalesce(jsonb_agg(jsonb_build_object('org', z.org_id, 'ime', o.name, 'kosov', z.n, 'epc', to_jsonb(z.epcs), 'cas', z.cas, 'listi', z.ze_listi) order by o.name), '[]')
      into v_ze from ze z join public.orgs o on o.id = z.org_id and o.deleted_at is null and coalesce(o.active, true);
    if jsonb_array_length(v_ze) > 0 then
      return json_build_object('ze_oddano', v_ze, 'listi', '[]'::jsonb, 'kosov', 0, 'dvoumni', dvoumni, 'neznanih', 0);
    end if;
  end if;

  -- čip brez artikla ali z upokojenim artiklom: dejaven artikel stranke z istim imenom, a le, če je tak en sam
  with kandidati as (
    select k.id kos, (array_agg(a.id))[1] art, (array_agg(a.name))[1] ime
    from public.rfid_kosi k left join public.articles r on r.id = k.article_id
    join public.articles a on a.org_id = k.org_id and a.aktiven and lower(btrim(a.name)) = lower(btrim(coalesce(r.name, k.naziv)))
    where k.epc = any (vsi) and (r.id is null or not r.aktiven) and k.stanje <> 'odpisan'
    group by k.id having count(*) = 1),
  pov as (update public.rfid_kosi k set article_id = c.art, naziv = c.ime from kandidati c where k.id = c.kos returning k.id, c.ime)
  insert into public.rfid_dogodki (kos_id, tip, opis) select id, 'oznacen', 'artikel znova povezan: ' || ime from pov;

  for g in
    select k.org_id, array_agg(k.id) ids, array_agg(k.id) filter (where k.stanje = 'izgubljen') najdeni
    from public.rfid_kosi k join public.orgs o on o.id = k.org_id and o.deleted_at is null and coalesce(o.active, true)
    where k.epc = any (vsi) and not (k.epc = any (dvoumni)) and k.stanje <> 'odpisan'
    group by k.org_id, o.name order by o.name
  loop
    v_note := null; v_seq := null;
    if p_tip = 'oddaja' then
      v_seq := greatest(
        coalesce((select max(doc_seq) from public.delivery_notes where doc_year = v_leto and deleted_at is null), 0),
        coalesce((select max(doc_seq) from public.stevilke_rezervacije where doc_year = v_leto and potece >= now()), 0)) + 1;
      <<stevilka>>
      for i in 1..20 loop
        while exists (select 1 from public.delivery_notes where doc_year = v_leto and doc_seq = v_seq and deleted_at is null)
           or exists (select 1 from public.stevilke_rezervacije where doc_year = v_leto and doc_seq = v_seq and potece >= now()) loop
          v_seq := v_seq + 1;
        end loop;
        begin
          insert into public.delivery_notes (org_id, doc_year, doc_seq, doc_date, issued_by, issued_name, transport, source, legacy_id)
            values (g.org_id, v_leto, v_seq, v_danes, auth.uid(), v_izdal, 'redni', 'rfid', 'rfid-' || p_kljuc || '-' || g.org_id)
            returning id into v_note;
          exit stevilka;
        exception when unique_violation then
          if i = 20 then raise; end if;
          v_seq := v_seq + 1;   -- številko je vmes zasedel list iz portala (vnos brez zaklepa številk)
        end;
      end loop;
      insert into public.delivery_note_items (note_id, article_id, article_name, pieces, sort_order)
        select v_note, x.article_id, x.ime, x.n, (row_number() over (order by x.red, x.ime) - 1)::int
        from (select k.article_id, coalesce(a.name, k.naziv) ime, count(*)::int n, min(coalesce(a.sort_order, 2147483647)) red
              from public.rfid_kosi k left join public.articles a on a.id = k.article_id
              where k.id = any (g.ids) group by k.article_id, coalesce(a.name, k.naziv)) x;
    end if;
    insert into public.rfid_seje (org_id, tip, note_id, kosi, kljuc, prstni, prej)
      values (g.org_id, p_tip, v_note, g.ids, p_kljuc, v_prstni,
        (select jsonb_agg(jsonb_build_object('id', id, 'pranj', pranj, 'tip', zadnji_tip, 'cas', zadnjic, 'stanje', stanje)) from public.rfid_kosi where id = any (g.ids)))
      returning id into s;
    update public.rfid_kosi set
      pranj = pranj + case when p_tip = 'oddaja' and (zadnji_tip is distinct from 'oddaja' or zadnjic < now() - interval '12 hours') then 1 else 0 end,
      zadnji_tip = p_tip, zadnjic = now(),
      stanje = case when stanje = 'izgubljen' then 'aktiven' else stanje end   -- izgubljen kos se je našel
    where id = any (g.ids);
    if g.najdeni is not null then
      insert into public.rfid_dogodki (kos_id, seja_id, tip, opis) select x, s, 'stanje', 'izgubljen → aktiven (najden)' from unnest(g.najdeni) x;
    end if;
    znanih := znanih + cardinality(g.ids);
    listi := listi || jsonb_build_object('org', g.org_id, 'note', v_note, 'stevilka', case when v_seq is not null then v_seq || '/' || v_leto end, 'kosov', cardinality(g.ids));
  end loop;
  return json_build_object('listi', listi, 'kosov', znanih, 'dvoumni', dvoumni,
    'neznanih', cardinality(vsi) - znanih - cardinality(dvoumni));
end $function$;

create or replace function public.cenik_izbrisi(p_predpona text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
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
      'd', exists (select 1 from public.articles x where x.org_id = a.org_id and x.aktiven and x.cena_sifra is not null and x.cena_sifra <> all (sifre)))), '[]') into cl
    from public.articles a where a.aktiven and a.cena_sifra = any (sifre);
  update public.articles a set aktiven = false, viden_app = false where a.aktiven and a.cena_sifra = any (sifre);
  update public.pricelist p set deleted_at = cas where p.sifra = any (sifre);
  insert into public.article_groups (prefix, deleted_at, clani, updated_at) values (pre, cas, cl, cas)
    on conflict (prefix) do update set deleted_at = cas, clani = excluded.clani, updated_at = cas;
  return json_build_object('artiklov', cardinality(sifre));
end $function$;

create or replace function public.cenik_obnovi(p_predpona text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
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
    select (e ->> 'id')::uuid as id, coalesce((e ->> 'v')::boolean, false) as v, (e ->> 's')::bigint as s, coalesce((e ->> 'd')::boolean, false) as d
      from jsonb_array_elements(coalesce(g.clani, '[]')) e
  ), u as (
    update public.articles a set aktiven = true, viden_app = k.v, cena_sifra = p.sifra, name = btrim(p.naziv) from k, public.pricelist p
     where a.id = k.id and not a.aktiven
       and p.sifra = coalesce(k.s, a.cena_sifra) and p.deleted_at is null and upper(left(btrim(p.koda), 2)) = pre
       and not exists (select 1 from public.articles x where x.org_id = a.org_id and x.aktiven and x.cena_sifra = p.sifra)
       and (k.d or not exists (select 1 from public.articles x where x.org_id = a.org_id and x.aktiven and x.cena_sifra is not null))
    returning a.org_id
  )
  select count(distinct u.org_id) into s from u;
  update public.article_groups x set deleted_at = null, clani = null, updated_at = now() where x.prefix = pre;
  return json_build_object('artiklov', n, 'strank', s);
end $function$;

create or replace function public.ure_shrani(p_brisi uuid[] DEFAULT '{}'::uuid[], p_popravi jsonb DEFAULT '[]'::jsonb, p_vstavi jsonb DEFAULT '[]'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
      from jsonb_to_recordset(p_vstavi) as x(id uuid, org_id uuid, employee_id uuid, terminal_id uuid, ts timestamptz, type text, source text, potrjeno boolean)
    on conflict (id) do update set ts = excluded.ts, type = excluded.type
      where att_events.employee_id = excluded.employee_id;   -- isti vnos še enkrat (izgubljen odgovor)
  end if;
end $function$;

-- Račune dodaja in briše strežnik (registracija, uporabniki); prijavljeni so lahko prek API-ja profil izbrisali in
-- ga vpisali znova z drugimi pravicami, mimo pravila, da pravice admina spreminja le lastnik.
revoke insert, delete on public.profiles from authenticated;
