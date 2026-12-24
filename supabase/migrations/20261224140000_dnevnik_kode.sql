-- 88 · Dnevnik samo za lastnika, zaklep kod po napravi, zapiski iz stare različice (5.20)
--
-- audit_log: zaslon Dnevnik ima le lastnik, bral pa ga je lahko vsak račun osebja (v opisih so zneski stroškov in
--   goriva). Ostane pravilo audit_read; vpisovanje (audit_ins) se ne spremeni.
-- reg_poskus: 10 napačnih kod v 24 h zaklene le napravo, ki jih vpisuje (naslov + IP); za naslov skupaj velja meja 30.
--   Prej je lahko kdor koli za en dan onemogočil obnovo gesla poljubnemu naslovu.
-- opomba → opomba_evidenca: portal 5.19 je do objave 5.20 še pisal v staro polje (glej 84).

drop policy if exists audit_sel on public.audit_log;
drop policy if exists staff_read_audit on public.audit_log;

drop function if exists public.reg_poskus(text, text, text);
create or replace function public.reg_poskus(p_email text, p_namen text, p_hash text, p_ip text default '')
returns json
language plpgsql
security definer
set search_path to 'public', 'app'
as $$
declare
  e text := lower(btrim(coalesce(p_email, '')));
  k text := 'otp-napaka:' || coalesce(p_namen, '') || ':' || lower(btrim(coalesce(p_email, '')));
  ki text := k || ':' || coalesce(p_ip, '');
  z public.eposta_kode;
  napak int;
  napak_ip int;
begin
  perform pg_advisory_xact_lock(hashtext(k));   -- vzporedni poskusi za isti naslov si sledijo
  select count(*) filter (where kljuc = k), count(*) filter (where kljuc = ki) into napak, napak_ip
    from public.omejitve where kljuc in (k, ki) and cas > now() - interval '24 hours';
  if napak >= 30 or napak_ip >= 10 then return json_build_object('napaka', 'zaklenjeno'); end if;
  select * into z from public.eposta_kode where email = e and namen = p_namen order by ustvarjeno desc limit 1 for update;
  if z.id is null then return json_build_object('napaka', 'ni'); end if;
  if z.velja_do < now() then return json_build_object('napaka', 'poteklo'); end if;
  if z.poskusi >= 5 then return json_build_object('napaka', 'poskusi'); end if;
  if z.koda_hash is distinct from p_hash then
    update public.eposta_kode set poskusi = poskusi + 1 where id = z.id;
    insert into public.omejitve (kljuc) values (k), (ki);
    if napak + 1 >= 30 or napak_ip + 1 >= 10 then return json_build_object('napaka', 'zaklenjeno'); end if;
    if z.poskusi + 1 >= 5 then return json_build_object('napaka', 'poskusi'); end if;
    return json_build_object('napaka', 'koda');
  end if;
  return json_build_object('ok', true, 'id', z.id, 'ime', z.ime, 'povabilo_id', z.povabilo_id);
end $$;
revoke all on function public.reg_poskus(text, text, text, text) from public, anon, authenticated;
grant execute on function public.reg_poskus(text, text, text, text) to service_role;

update public.delivery_notes
   set opomba_evidenca = case when coalesce(btrim(opomba_evidenca), '') = '' or btrim(opomba_evidenca) = btrim(opomba)
                              then btrim(opomba) else btrim(opomba_evidenca) || E'\n' || btrim(opomba) end,
       opomba = null
 where coalesce(btrim(opomba), '') <> '';
