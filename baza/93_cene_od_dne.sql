-- 93: cena velja od izbranega dne. Doslej je Fakture računala po današnji ceni, zato je januarska
--     sprememba cene ali cenika stranke spremenila tudi že obračunane mesece.
--     Zdajšnja cena ostane v pricelist.cena1, zdajšnji cenik v articles.cena_sifra; tu so prejšnji:
--     vrstica velja za liste z datumom PRED velja_do.

create table if not exists public.cene_prej (
  sifra integer not null references public.pricelist(sifra) on update cascade on delete cascade,
  velja_do date not null,
  cena1 numeric not null,
  zapisal uuid default auth.uid(),
  zapisano timestamptz not null default now(),
  primary key (sifra, velja_do)
);
create table if not exists public.articles_prej (
  article_id uuid not null references public.articles(id) on delete cascade,
  velja_do date not null,
  cena_sifra integer not null,
  zapisal uuid default auth.uid(),
  zapisano timestamptz not null default now(),
  primary key (article_id, velja_do)
);
alter table public.cene_prej enable row level security;
alter table public.articles_prej enable row level security;
revoke all on public.cene_prej, public.articles_prej from anon, authenticated;
grant select on public.cene_prej, public.articles_prej to authenticated;
-- bere jih, kdor bere cenik (pricelist): sicer bi za stare liste videl današnjo ceno
drop policy if exists cene_prej_sel on public.cene_prej;
create policy cene_prej_sel on public.cene_prej for select to authenticated using ((select app.is_staff()) or (select public.sme_app()));
drop policy if exists articles_prej_sel on public.articles_prej;
create policy articles_prej_sel on public.articles_prej for select to authenticated using ((select app.is_staff()) or (select public.sme_app()));

-- Nova cena artikla od dne p_od (null = za vse liste). Vrne prejšnje cene artikla.
create or replace function public.cena_spremeni(p_sifra integer, p_cena numeric, p_od date default null)
returns json language plpgsql security definer set search_path to 'public', 'app' as $function$
declare c public.pricelist; osnova numeric; prej numeric; zadnja public.cene_prej; danes date := (now() at time zone 'Europe/Ljubljana')::date;
begin
  if not app.is_staff() then raise exception 'Za to ni dovoljenja.' using errcode = '42501'; end if;
  if p_cena is null or p_cena < 0 or p_cena > 100000 then raise exception 'Neveljavna cena.' using errcode = '22023'; end if;
  if p_od is not null and (p_od < date '2020-01-01' or p_od > danes + 730) then raise exception 'Neveljaven datum.' using errcode = '22023'; end if;
  select * into c from public.pricelist where sifra = p_sifra and deleted_at is null for update;
  if c.sifra is null then raise exception 'Artikla ni več v ceniku.' using errcode = 'P0002'; end if;
  if p_od is null then
    delete from public.cene_prej where sifra = p_sifra;
  else
    osnova := coalesce(c.cena1, 0);
    select * into zadnja from public.cene_prej where sifra = p_sifra order by velja_do desc limit 1;
    -- zdajšnja cena še ne velja ali se ji le premika datum: šteje, kot da je ne bi bilo
    if zadnja.sifra is not null and (zadnja.velja_do > danes or p_cena = osnova) then
      osnova := zadnja.cena1;
      delete from public.cene_prej where sifra = p_sifra and velja_do = zadnja.velja_do;
    end if;
    select z.cena1 into prej from public.cene_prej z where z.sifra = p_sifra and z.velja_do >= p_od order by z.velja_do limit 1;
    prej := coalesce(prej, osnova);
    delete from public.cene_prej where sifra = p_sifra and velja_do >= p_od;
    if prej <> p_cena then insert into public.cene_prej (sifra, velja_do, cena1) values (p_sifra, p_od, prej); end if;
  end if;
  update public.pricelist set cena1 = p_cena, cena_potrjena = case when p_cena = coalesce(c.cena1, 0) then cena_potrjena else false end, updated_at = now() where sifra = p_sifra;
  return (select json_build_object('cena1', x.cena1, 'cena_potrjena', x.cena_potrjena,
      'prej', coalesce((select json_agg(json_build_object('sifra', z.sifra, 'velja_do', z.velja_do, 'cena1', z.cena1) order by z.velja_do) from public.cene_prej z where z.sifra = p_sifra), '[]'::json))
    from public.pricelist x where x.sifra = p_sifra);
end $function$;
revoke all on function public.cena_spremeni(integer, numeric, date) from public, anon;
grant execute on function public.cena_spremeni(integer, numeric, date) to authenticated;

-- Stranka dobi drug cenik od dne app.cenik_od (nastavi ga stranka_cenik, sicer od začetka tega meseca): artikel z istim
-- imenom prevzame novo šifro, starejši listi pa se obračunajo po prejšnji.
create or replace function app.articles_sifra_prej() returns trigger
language plpgsql security definer set search_path to 'public', 'app' as $function$
declare danes date := (now() at time zone 'Europe/Ljubljana')::date; v_od date := coalesce(nullif(current_setting('app.cenik_od', true), '')::date, date_trunc('month', danes)::date); osnova integer := old.cena_sifra; prej integer; zadnja public.articles_prej;
begin
  if old.cena_sifra is null or new.cena_sifra is null then return null; end if;
  select * into zadnja from public.articles_prej where article_id = new.id order by velja_do desc limit 1;
  if zadnja.article_id is not null and zadnja.velja_do > danes then
    osnova := zadnja.cena_sifra;
    delete from public.articles_prej where article_id = new.id and velja_do = zadnja.velja_do;
  end if;
  select z.cena_sifra into prej from public.articles_prej z where z.article_id = new.id and z.velja_do >= v_od order by z.velja_do limit 1;
  prej := coalesce(prej, osnova);
  delete from public.articles_prej where article_id = new.id and velja_do >= v_od;
  if prej <> new.cena_sifra then insert into public.articles_prej (article_id, velja_do, cena_sifra) values (new.id, v_od, prej); end if;
  return null;
end $function$;
revoke all on function app.articles_sifra_prej() from public, anon, authenticated;
drop trigger if exists trg_articles_sifra_prej on public.articles;
create trigger trg_articles_sifra_prej after update of cena_sifra on public.articles
  for each row when (old.cena_sifra is distinct from new.cena_sifra) execute function app.articles_sifra_prej();

drop function if exists public.stranka_cenik(uuid, bigint[], boolean);
create or replace function public.stranka_cenik(p_org uuid, p_sifre bigint[], p_izprazni boolean default false, p_od date default null)
returns json language plpgsql security definer set search_path to 'public', 'app' as $function$
declare i integer; n boolean; dodanih integer := 0; odstranjenih integer; danes date := (now() at time zone 'Europe/Ljubljana')::date;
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
   where org_id = p_org and aktiven and (cena_sifra is null or cena_sifra <> all (coalesce(p_sifre, '{}')));
  -- kar je na listih ali čipih, prožilec upokoji (84), ostalo izbriše
  delete from public.articles
   where org_id = p_org and aktiven and (cena_sifra is null or cena_sifra <> all (coalesce(p_sifre, '{}')));
  perform set_config('app.cenik_od', '', true);
  return json_build_object('dodanih', dodanih, 'odstranjenih', odstranjenih);
end $function$;
revoke all on function public.stranka_cenik(uuid, bigint[], boolean, date) from public, anon;
grant execute on function public.stranka_cenik(uuid, bigint[], boolean, date) to authenticated;
