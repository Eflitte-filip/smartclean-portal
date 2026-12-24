-- Zaposleni vidi svoje ure (portal 5.19): vloga »zaposleni« v portalu odpre Domov in Prisotnost s svojimi urami,
-- a sta bili tabeli employees in att_events berljivi le osebju, zato je bil pregled prazen.
-- Dodano je samo branje: svoj zapis zaposlenega in svoji dogodki. Vpis, popravki in potrjevanje ostanejo osebju.
create or replace function app.moji_zaposleni_ids()
 returns setof uuid
 language sql
 stable security definer
 set search_path to 'public', 'app'
as $function$
  select e.id
    from employees e
    join profiles p on p.id = e.profile_id and p.active
   where e.profile_id = auth.uid()
$function$;

revoke all on function app.moji_zaposleni_ids() from public, anon;
grant execute on function app.moji_zaposleni_ids() to authenticated;

drop policy if exists zaposleni_svoj_zapis on public.employees;
create policy zaposleni_svoj_zapis on public.employees
  for select to authenticated
  using (id in (select app.moji_zaposleni_ids()));

drop policy if exists zaposleni_svoji_dogodki on public.att_events;
create policy zaposleni_svoji_dogodki on public.att_events
  for select to authenticated
  using (employee_id in (select app.moji_zaposleni_ids()));
