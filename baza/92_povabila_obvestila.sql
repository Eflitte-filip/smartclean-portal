-- 92: povabilo zaposlenemu ga poveže z evidenco ur, poteklo povabilo se da podaljšati (ista povezava spet velja),
--     obvestilo gre lahko vsem strankam. Vse je dodano: portal 5.22 deluje naprej.

-- ── povabila ─────────────────────────────────────────────────────────────
alter table public.povabila add column if not exists zaposleni_id uuid references public.employees(id) on delete set null;

drop function if exists public.povabilo_ustvari(text, uuid, boolean, text);
create or replace function public.povabilo_ustvari(p_vloga text, p_org uuid default null, p_rfid boolean default false, p_opomba text default null, p_zaposleni uuid default null)
returns json language plpgsql security definer set search_path to 'public', 'app' as $function$
declare v public.povabila; poskus int := 0; v_ime text;
begin
  if not app.sme_vabiti() then raise exception 'Za povabila nimate pravic.' using errcode = '42501'; end if;
  if p_vloga is null or p_vloga not in ('admin', 'osebje', 'zaposleni', 'stranka') then raise exception 'Neznana vloga.' using errcode = 'P0001'; end if;
  if p_vloga = 'admin' and not app.je_lastnik() then raise exception 'Povabilo za admina lahko ustvari le lastnik.' using errcode = '42501'; end if;
  if p_vloga = 'stranka' and (p_org is null or not exists (select 1 from public.orgs o where o.id = p_org and o.deleted_at is null)) then
    raise exception 'Izberite stranko.' using errcode = 'P0001';
  end if;
  if p_zaposleni is not null then
    if p_vloga = 'stranka' then raise exception 'Stranka ni v evidenci ur.' using errcode = 'P0001'; end if;
    select btrim(e.ime) into v_ime from public.employees e where e.id = p_zaposleni and e.profile_id is null;
    if v_ime is null then raise exception 'Ta zaposleni že ima račun.' using errcode = 'P0001'; end if;
  end if;
  loop
    poskus := poskus + 1;
    begin
      insert into public.povabila (koda, vloga, org_id, rfid_dostop, opomba, ustvaril, zaposleni_id)
      values (app.povabilo_koda(), p_vloga, case when p_vloga = 'stranka' then p_org end,
              coalesce(p_rfid, false) and p_vloga <> 'stranka', coalesce(nullif(left(btrim(coalesce(p_opomba, '')), 80), ''), left(v_ime, 80)), auth.uid(), p_zaposleni)
      returning * into v;
      exit;
    exception when unique_violation then
      if poskus >= 5 then raise; end if;
    end;
  end loop;
  return json_build_object('id', v.id, 'koda', v.koda, 'velja_do', v.velja_do, 'opomba', v.opomba);
end $function$;
revoke all on function public.povabilo_ustvari(text, uuid, boolean, text, uuid) from public, anon;
grant execute on function public.povabilo_ustvari(text, uuid, boolean, text, uuid) to authenticated;

create or replace function public.povabilo_podaljsaj(p_id uuid)
returns timestamptz language plpgsql security definer set search_path to 'public', 'app' as $function$
declare v timestamptz;
begin
  if not app.sme_vabiti() then raise exception 'Za povabila nimate pravic.' using errcode = '42501'; end if;
  update public.povabila set velja_do = now() + interval '7 days'
   where id = p_id and porabljeno is null and preklicano is null and (vloga <> 'admin' or app.je_lastnik())
  returning velja_do into v;
  if v is null then raise exception 'Povabilo ni več aktivno.' using errcode = 'P0002'; end if;
  return v;
end $function$;
revoke all on function public.povabilo_podaljsaj(uuid) from public, anon;
grant execute on function public.povabilo_podaljsaj(uuid) to authenticated;

create or replace function public.reg_dokoncaj(p_povabilo uuid, p_user uuid, p_ime text)
returns json language plpgsql security definer set search_path to 'public', 'app' as $function$
declare v public.povabila; c public.profiles; lastnik boolean;
begin
  select * into v from public.povabila where id = p_povabilo for update;
  if v.id is not null and v.porabil = p_user then   -- isti račun že dokončan (ponovitev, dvojni klik)
    return json_build_object('ok', true, 'vloga', v.vloga, 'org', v.org_id, 'ustvaril', v.ustvaril, 'ze', true);
  end if;
  if v.id is null or v.porabljeno is not null or v.preklicano is not null or v.velja_do <= now() then
    return json_build_object('napaka', 'neveljavno');
  end if;
  select * into c from public.profiles where id = v.ustvaril;
  lastnik := lower(coalesce(c.email, '')) = 'filip@eflitte.si';
  if not (lastnik or (coalesce(c.active, false) and coalesce(c.super_admin, false) and v.vloga <> 'admin')) then
    return json_build_object('napaka', 'ustvarjalec');
  end if;
  if v.vloga = 'stranka' and not exists (select 1 from public.orgs o where o.id = v.org_id and o.deleted_at is null) then
    return json_build_object('napaka', 'stranka');
  end if;
  update public.povabila set porabljeno = now(), porabil = p_user where id = v.id;
  update public.profiles set full_name = coalesce(nullif(btrim(coalesce(p_ime, '')), ''), full_name),
    is_staff = v.vloga in ('osebje', 'admin'), super_admin = v.vloga = 'admin', zaposleni = v.vloga = 'zaposleni',
    rfid_dostop = v.rfid_dostop, active = true
   where id = p_user;
  if not found then raise exception 'Profil novega računa ne obstaja.' using errcode = 'P0001'; end if;
  if v.vloga = 'stranka' then
    insert into public.memberships (user_id, org_id, role) values (p_user, v.org_id, 'owner');
  elsif v.zaposleni_id is not null then   -- svoje ure vidi od prve prijave; če ga je medtem povezal kdo drug, ostane, kot je
    update public.employees set profile_id = p_user where id = v.zaposleni_id and profile_id is null;
  end if;
  return json_build_object('ok', true, 'vloga', v.vloga, 'org', v.org_id, 'ustvaril', v.ustvaril);
end $function$;
revoke all on function public.reg_dokoncaj(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reg_dokoncaj(uuid, uuid, text) to service_role;

-- ── obvestila: vsem sodelavcem (kot doslej) ali vsem strankam ─────────────
alter table public.obvestila add column if not exists komu text not null default 'sodelavci';
alter table public.obvestila drop constraint if exists obvestila_komu_check;
alter table public.obvestila add constraint obvestila_komu_check check (komu in ('sodelavci', 'stranke'));

create or replace function app.je_stranka() returns boolean
language sql stable security definer set search_path to 'public', 'app' as $function$
  select not app.je_sodelavec() and exists (select 1 from app.my_org_ids())
$function$;
revoke all on function app.je_stranka() from public, anon;
grant execute on function app.je_stranka() to authenticated;

drop policy if exists obvestila_read on public.obvestila;
create policy obvestila_read on public.obvestila for select to authenticated using (
  (select app.je_lastnik())
  or (aktivno and (
    prejemnik = (select auth.uid())
    or (prejemnik is null and komu = 'sodelavci' and (select app.je_sodelavec()))
    or (prejemnik is null and komu = 'stranke' and (select app.je_stranka())))));
