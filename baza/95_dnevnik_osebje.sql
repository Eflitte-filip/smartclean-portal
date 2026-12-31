-- 95: dnevnik sprememb sprejme zapise vsega osebja. Pravilo je bilo vezano na sme_app(), ta pa zahteva tudi vklopljeno stikalo
--     »Spletna aplikacija« (spremni listi na tablici): komur je izklopljeno, njegovo delo v portalu v dnevnik ni prišlo.

drop policy if exists audit_ins on public.audit_log;
create policy audit_ins on public.audit_log for insert to authenticated
  with check ((select app.is_staff()) or (select public.sme_app()));
