-- Natisnjen spremni list (5.19): naslov naročnika tudi na listih s C72 (enak dokument kot v portalu in na tablici).
create or replace function public.rfid_tisk(p_notes uuid[])
 returns json
 language plpgsql
 stable security definer
 set search_path to 'public', 'app'
as $function$
begin
  if not app.sme_rfid() then raise exception 'Ta račun nima dostopa do čipov.' using errcode = '42501'; end if;
  return coalesce((select json_agg(x order by x.doc_year, x.doc_seq) from (
    select n.id, n.number, n.doc_year, n.doc_seq, n.doc_date, n.issued_name, n.transport, n.weight_kg, n.opomba_stranka,
      o.name as stranka, o.legal_name as podjetje, o.address as naslov,
      coalesce((select json_agg(json_build_object('naziv', i.article_name, 'kosov', i.pieces) order by i.sort_order, i.article_name)
        from public.delivery_note_items i where i.note_id = n.id), '[]'::json) as postavke
    from public.delivery_notes n join public.orgs o on o.id = n.org_id
    where n.id = any (coalesce(p_notes, '{}')) and n.source = 'rfid' and n.deleted_at is null
      and n.created_at > now() - interval '3 days'
  ) x), '[]'::json);
end $function$;
