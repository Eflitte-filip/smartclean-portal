// ═══════════════════════════════════════════════════════════════════════════
// Edge Function: punch  — registracija prihoda/odhoda s kartico
// ═══════════════════════════════════════════════════════════════════════════
// Terminal (Raspberry Pi + čitalec ACR1252U) pošlje POST:
//   { terminal_id, card_token, nonce, hmac, ts? }
//
//   terminal_id = SLUG terminala (npr. "pralnica-vhod")
//   card_token  = skrivnost, prebrana s kartice (NE UID!)
//   nonce       = naključen niz, unikaten na vsak tap
//   hmac        = lowercase hex HMAC-SHA256
//
//   message = terminal_id + "." + card_token + "." + nonce [+ "." + ts]
//   hmac    = HMAC_SHA256(key = att_terminals.secret, message)
//
// Funkcija:
//   1) poišče terminal po slugu, vzame secret,
//   2) preveri HMAC (ob neujemanju → { ok:false, error:"bad_hmac" }),
//   3) idempotenca: (terminal_id, nonce) že obstaja → { ok:false, error:"duplicate" },
//   4) poišče zaposlenega po employees.card_token → sicer { ok:false, error:"unknown_card" },
//   5) določi type (in/out) iz zadnjega dogodka zaposlenega
//      (odhod le v istem dnevu do 16 h ali naslednji dan do 12 h po prihodu; sicer nov prihod);
//      zapoznel žig, za katerega so bile ure medtem vpisane ročno, se ne zapiše → { ok:false, error:"rocno" },
//   6) zapiše att_events s STREŽNIŠKIM časom (ts = now()),
//   7) vse prek service_role (obide RLS).
//
// Uspeh: { ok:true, type:"in", employee_name:"Filip", ts:"2026-08-14T13:10:35Z" }
//
// POMEMBNO ob objavi: objavi z IZKLOPLJENIM "Verify JWT"
// (avtentikacija je prek HMAC, ne prek uporabniškega žetona).
// ═══════════════════════════════════════════════════════════════════════════

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// CORS — dovolimo apikey in x-client-info (sicer supabase-js ne pošlje zahteve)
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

// HMAC-SHA256 → lowercase hex
async function hmacHex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Časovno konstantna primerjava (prepreči timing napade)
function enakaVarno(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  // predlet (preflight)
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  // service_role odjemalec (obide RLS)
  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  // 0) preberi vhod
  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "bad_json" }, 400);
  }
  const terminal_id = String(body?.terminal_id || "");
  const card_token = String(body?.card_token || "");
  const nonce = String(body?.nonce || "");
  const hmac = String(body?.hmac || "").toLowerCase();
  // ts je NEOBVEZEN: pošlje ga terminal za žig, posnet brez povezave.
  // Ker je del podpisa, ga brez skrivnosti terminala ni mogoče ponarediti.
  const ts = body?.ts ? String(body.ts) : "";
  if (!terminal_id || !card_token || !nonce || !hmac) {
    return json({ ok: false, error: "missing_fields" }, 400);
  }

  // Čas mora biti razumen: ne v prihodnosti (5 min tolerance za razliko ur) in
  // ne starejši od 14 dni — tudi pravi terminal ne sme pisati zgodovine.
  let tsIso = "";
  if (ts) {
    const t0 = Date.parse(ts);
    if (!Number.isFinite(t0)) return json({ ok: false, error: "bad_ts" }, 400);
    const zdaj = Date.now();
    if (t0 > zdaj + 5 * 60 * 1000) return json({ ok: false, error: "bad_ts" }, 400);
    if (t0 < zdaj - 14 * 24 * 3600 * 1000) return json({ ok: false, error: "stale_ts" }, 200);
    tsIso = new Date(t0).toISOString();
  }

  // 1) najdi terminal PO SLUGU + vzemi secret
  const t = await sb
    .from("att_terminals")
    .select("id, org_id, secret, active")
    .eq("slug", terminal_id)
    .maybeSingle();
  if (t.error) return json({ ok: false, error: "db_error" }, 500);
  if (!t.data || !t.data.active) return json({ ok: false, error: "unknown_terminal" }, 200);

  // 2) preveri HMAC:  message = terminal_id + "." + card_token + "." + nonce
  // Če je ts prisoten, je DEL sporočila — sicer bi ga bilo mogoče podtakniti.
  const sporocilo = ts
    ? `${terminal_id}.${card_token}.${nonce}.${ts}`
    : `${terminal_id}.${card_token}.${nonce}`;
  const pricakovan = await hmacHex(t.data.secret, sporocilo);
  if (!enakaVarno(pricakovan, hmac)) return json({ ok: false, error: "bad_hmac" }, 200);

  // 3) idempotenca — isti (terminal_id, nonce) že obstaja?
  const obstoj = await sb
    .from("att_events")
    .select("id")
    .eq("terminal_id", t.data.id)
    .eq("nonce", nonce)
    .maybeSingle();
  if (obstoj.error) return json({ ok: false, error: "db_error" }, 500);
  if (obstoj.data) return json({ ok: false, error: "duplicate" }, 200);

  // 4) najdi zaposlenega po card_token (mora biti v istem org-u kot terminal)
  const emp = await sb
    .from("employees")
    .select("id, org_id, ime, active")
    .eq("card_token", card_token)
    .maybeSingle();
  if (emp.error) return json({ ok: false, error: "db_error" }, 500);
  const kdaj = (leto?: "numeric") => {
    const d = new Date(tsIso), lj = { timeZone: "Europe/Ljubljana" } as const;
    return d.toLocaleDateString("sl-SI", { ...lj, day: "numeric", month: "numeric", year: leto }) + " ob " +
      d.toLocaleTimeString("sl-SI", { ...lj, hour: "2-digit", minute: "2-digit" });
  };
  // Žig, ki je čakal brez povezave in ga zdaj ni komu pripisati, ne sme tiho izginiti: skrbniki dobijo obvestilo v portalu
  const zavrni = async (ime: string | null) => {
    if (tsIso) try {
      const { data: komu } = await sb.from("profiles").select("id").eq("super_admin", true).eq("active", true);
      const sporocilo = (ime ? ime + " (neaktiven)" : "Kartica ni vpisana") + " · " + kdaj();
      if (komu?.length) await sb.from("obvestila").insert(komu.map((p: { id: string }) => ({ naslov: "Kartica zavrnjena", sporocilo, prejemnik: p.id, tip: "toast" })));
    } catch (e) { console.error("obvestilo", e); }
    return json({ ok: false, error: "unknown_card" }, 200);
  };
  if (!emp.data || emp.data.org_id !== t.data.org_id) return await zavrni(null);

  const COOLDOWN_SEK = 60;   // najmanjši razmik med žigoma iste kartice

  // 5) določi type (in/out) iz zadnjega dogodka zaposlenega
  const zadnji = await sb
    .from("att_events")
    .select("id, type, ts, source, created_at, nonce")
    .eq("employee_id", emp.data.id)
    .lte("ts", tsIso || new Date().toISOString())
    .order("ts", { ascending: false })
    .order("type", { ascending: true })   // odhod in prihod ob istem času (ročno vpisani izmeni 6–14 in 14–22): velja prihod
    .limit(1)
    .maybeSingle();
  if (zadnji.error) return json({ ok: false, error: "db_error" }, 500);   // brez zadnjega vpisa bi odhod postal prihod; žig ostane v vrsti

  // Odhod je le, če zadnji prihod še velja za isto izmeno: isti dan do 16 h, čez polnoč do 12 h. Sicer je nov prihod:
  // kdor zjutraj ali zvečer pozabi prisloniti, bi imel sicer od tega dne naprej zamenjane prihode in odhode.
  // Isto pravilo ima portal (izmenaMogoca).
  const casTapa = tsIso ? new Date(tsIso).getTime() : Date.now();
  const danLj = (t: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Ljubljana" }).format(t);
  const prihod = zadnji.data?.type === "in" ? new Date(zadnji.data.ts).getTime() : null;
  const naDelu = prihod !== null &&
    casTapa - prihod <= (danLj(prihod) === danLj(casTapa) ? 16 : 12) * 3600 * 1000;
  const type = naDelu ? "out" : "in";

  // Terminal je bil brez povezave, medtem pa je nekdo ure vpisal ročno. Žig do ene ure stran od takega vpisa je isti prihod
  // ali odhod in velja ročni vpis: sicer bi 6:03 zaključil izmeno, vpisano od 6:00, in osem ur bi postalo tri minute.
  // En vpis nadomesti en žig (v nonce si zapomni njegov nonce in čas): drugi žig v isti uri je nov dogodek, razen če je tik
  // ob vpisu ali le dvojni prislon.
  // Žig pred vpisom velja za istega, če bi dal enako vrsto (dva prihoda ali odhoda zapored).
  if (tsIso) {
    const ura = 3600 * 1000, tik = 10 * 60 * 1000;
    const potem = await sb
      .from("att_events")
      .select("id, type, ts, source, created_at, nonce")
      .eq("employee_id", emp.data.id)
      .gt("ts", tsIso)
      .lte("ts", new Date(casTapa + ura).toISOString())
      .order("ts", { ascending: true })
      .order("type", { ascending: false })   // odhod in prihod ob istem času: najprej odhod
      .limit(1)
      .maybeSingle();
    if (potem.error) return json({ ok: false, error: "db_error" }, 500);
    type Vpis = { id: string; type: string; ts: string; source: string; created_at: string; nonce: string | null };
    const stran = (v: Vpis) => Math.abs(Date.parse(v.ts) - casTapa);
    const rocni = (v: Vpis | null) => !!v && v.source === "manual" && Date.parse(v.created_at) > casTapa && stran(v) <= ura;
    const pred = zadnji.data as Vpis | null, za = potem.data as Vpis | null, isti: Vpis[] = [];
    const njegov = (v: Vpis) => (v.nonce || "").split(" ")[0] === nonce;
    const dvojni = (v: Vpis) => Math.abs(casTapa - Date.parse((v.nonce || "").split(" ")[1])) < COOLDOWN_SEK * 1000;
    if (pred && rocni(pred) && (stran(pred) < tik || !pred.nonce || njegov(pred) || dvojni(pred))) isti.push(pred);
    if (za && rocni(za) && (stran(za) < tik || za.type === type)) isti.push(za);
    isti.sort((a, b) => stran(a) - stran(b));
    const vpis = isti[0];
    if (vpis) {
      const ponovljen = njegov(vpis);   // ta žig je že v dnevniku, izgubil se je le odgovor
      // odhod precej pred vpisanim je lahko tudi krajši izhod: vpisani še čaka na svoj žig
      if (!vpis.nonce && (vpis === pred || stran(vpis) < tik || vpis.type === "in")) {
        const { error } = await sb.from("att_events").update({ nonce: nonce + " " + tsIso }).eq("id", vpis.id);
        if (error) return json({ ok: false, error: "db_error" }, 500);   // žig ostane v vrsti
      }
      if (!ponovljen) {
        const { error } = await sb.from("audit_log").insert({ kdo_ime: "Terminal", razdelek: "Prisotnost", akcija: "Žig ni upoštevan", opis: emp.data.ime + " · " + kdaj("numeric") + " · ure so vpisane ročno" });
        if (error) console.error("dnevnik", error);
      }
      return json({ ok: false, error: "rocno" }, 200);
    }
  }

  // izklopljena oseba sme le še zaključiti začeto izmeno (tudi z žigom, ki je čakal brez povezave)
  if (!emp.data.active && !naDelu) return await zavrni(emp.data.ime);

  // 5a) varovalka: če je ista oseba tapnila pred manj kot 60 s, NE beleži
  //     (prepreči nehoteno prihod+odhod ob dvojnem prislonu iste kartice)
  if (zadnji.data && zadnji.data.ts) {
    const razmik = (casTapa - new Date(zadnji.data.ts).getTime()) / 1000;
    if (razmik < COOLDOWN_SEK) {
      return json({
        ok: false,
        error: "too_soon",
        employee_name: emp.data.ime,
        last_type: zadnji.data.type,
      }, 200);
    }
  }

  // 6) zapiši dogodek s STREŽNIŠKIM časom (ts privzeto now())
  const ins = await sb
    .from("att_events")
    .insert({
      org_id: t.data.org_id,
      employee_id: emp.data.id,
      terminal_id: t.data.id,
      type,
      source: "terminal",
      nonce,
      ...(tsIso ? { ts: tsIso } : {}),
    })
    .select("id, type, ts")
    .single();

  // dvojni tap v isti trenutek (unikatni indeks) → obravnavaj kot ponovitev
  if (ins.error) {
    if (String(ins.error.code) === "23505") return json({ ok: false, error: "duplicate" }, 200);
    return json({ ok: false, error: "insert_failed" }, 500);
  }

  return json({
    ok: true,
    type: ins.data.type,
    employee_name: emp.data.ime,
    ts: ins.data.ts,
  });
});
