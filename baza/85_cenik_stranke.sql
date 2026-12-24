-- ════════════════════════════════════════════════════════════════════════
--  85_cenik_stranke.sql — cenik stranke v enem zapisu (24. 12. 2026)
--
--  Menjava cenika, nov ali obnovljen artikel in vrstni red so bili doslej
--  niz deset ali več zahtevkov iz brskalnika: ob prekinitvi je stranka ostala
--  s pol cenika, nov artikel pa brez teže, ki jo je prejšnji že imel.
--    stranka_cenik      – stranka dobi natanko te artikle v tem vrstnem redu
--    artikel_strankam   – artikel dobijo naštete stranke
--    cenik_vrstni_red   – vrstni red cenika velja tudi pri strankah
--  Upokojen artikel (84) se ob vrnitvi v cenik znova uporabi, zato listi in
--  čipi ostanejo povezani.
--
--  Varno za ponoven zagon.
-- ════════════════════════════════════════════════════════════════════════

-- En artikel eni stranki: dejaven ostane, upokojen se vrne, sicer nastane nov. Teža in vidnost v aplikaciji
-- se preneseta z istoimenskega artikla te stranke. Vrne id in ali je artikel pri stranki nov.
create or replace function app.artikel_vkljuci(p_org uuid, p_sifra bigint, p_red integer, out id uuid, out nov boolean)
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
declare a public.articles; ime text; v_teza numeric; v_viden boolean;
begin
  select btrim(p.naziv) into ime from public.pricelist p where p.sifra = p_sifra and p.deleted_at is null;
  if ime is null then raise exception 'Artikla % ni v ceniku.', p_sifra using errcode = 'P0002'; end if;
  select x.* into a from public.articles x where x.org_id = p_org and x.cena_sifra = p_sifra
   order by x.aktiven desc, x.created_at desc limit 1 for update;
  if a.id is not null and a.aktiven then
    if p_red is not null and a.sort_order is distinct from p_red then
      update public.articles x set sort_order = p_red where x.id = a.id;
    end if;
    id := a.id; nov := false; return;
  end if;
  if p_red is null then
    select coalesce(max(x.sort_order), -1) + 1 into p_red from public.articles x where x.org_id = p_org and x.aktiven;
  end if;
  -- istoimenski artikel te stranke (lahko pod drugo šifro ali že upokojen)
  select max(x.teza), bool_or((x.aktiven and x.viden_app)
         or exists (select 1 from public.delivery_note_items i where i.article_id = x.id))
    into v_teza, v_viden
    from public.articles x where x.org_id = p_org and lower(btrim(x.name)) = lower(ime);
  if a.id is not null then
    update public.articles x set aktiven = true, name = ime, sort_order = p_red, teza = coalesce(x.teza, v_teza),
           viden_app = coalesce(v_viden, false) or exists (select 1 from public.delivery_note_items i where i.article_id = x.id)
     where x.id = a.id;
    id := a.id;
  else
    insert into public.articles (org_id, name, cena_sifra, sort_order, teza, viden_app)
      values (p_org, ime, p_sifra, p_red, v_teza, coalesce(v_viden, false)) returning articles.id into id;
  end if;
  nov := true;
end $$;
revoke all on function app.artikel_vkljuci(uuid, bigint, integer) from public, anon, authenticated;

create or replace function public.stranka_cenik(p_org uuid, p_sifre bigint[], p_izprazni boolean default false)
returns json
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
declare i integer; n boolean; dodanih integer := 0; odstranjenih integer;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  if not exists (select 1 from public.orgs where id = p_org) then raise exception 'Stranke ni.' using errcode = 'P0002'; end if;
  if coalesce(cardinality(p_sifre), 0) = 0 and not coalesce(p_izprazni, false) then
    raise exception 'Cenik še nima artiklov.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('stranka_cenik:' || p_org::text));
  for i in 1 .. coalesce(cardinality(p_sifre), 0) loop
    select v.nov into n from app.artikel_vkljuci(p_org, p_sifre[i], i - 1) v;
    if n then dodanih := dodanih + 1; end if;
  end loop;
  select count(*) into odstranjenih from public.articles
   where org_id = p_org and aktiven and (cena_sifra is null or cena_sifra <> all (coalesce(p_sifre, '{}')));
  -- kar je na listih ali čipih, prožilec upokoji (84), ostalo izbriše
  delete from public.articles
   where org_id = p_org and aktiven and (cena_sifra is null or cena_sifra <> all (coalesce(p_sifre, '{}')));
  return json_build_object('dodanih', dodanih, 'odstranjenih', odstranjenih);
end $$;

create or replace function public.artikel_strankam(p_sifra bigint, p_orgs uuid[])
returns table(org_id uuid, id uuid, nov boolean)
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
#variable_conflict use_column
declare o uuid;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  foreach o in array coalesce(p_orgs, '{}') loop
    return query select o, v.id, v.nov from app.artikel_vkljuci(o, p_sifra, null) v;
  end loop;
end $$;

create or replace function public.cenik_vrstni_red(p_sifre bigint[])
returns void
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  update public.pricelist p set sort_order = t.red - 1
    from unnest(p_sifre) with ordinality t(sifra, red)
   where p.sifra = t.sifra and p.sort_order is distinct from t.red - 1;
  update public.articles a set sort_order = t.red - 1
    from unnest(p_sifre) with ordinality t(sifra, red)
   where a.cena_sifra = t.sifra and a.aktiven and a.sort_order is distinct from t.red - 1;
end $$;

revoke all on function public.stranka_cenik(uuid, bigint[], boolean) from public, anon;
revoke all on function public.artikel_strankam(bigint, uuid[]) from public, anon;
revoke all on function public.cenik_vrstni_red(bigint[]) from public, anon;
grant execute on function public.stranka_cenik(uuid, bigint[], boolean) to authenticated;
grant execute on function public.artikel_strankam(bigint, uuid[]) to authenticated;
grant execute on function public.cenik_vrstni_red(bigint[]) to authenticated;
