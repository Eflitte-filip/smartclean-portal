(function(){
"use strict";
/* ══════════════════════════════════════════════════════════════════════
   SmartClean — spremni listi (tablica + splet), ena koda za obe različici.
   Različico vstavi zgradi.py; kar je odvisno od naprave (tiskanje, PDF v
   Datoteke, izklop), se ugotovi med tekom (Capacitor na tablici).

   Podatki ostanejo v istih ključih kot v prejšnjih različicah (pralnica:*),
   zato posodobitev ne izgubi ničesar.
   ══════════════════════════════════════════════════════════════════════ */
var VARIANTA = "{{VARIANTA}}", APP_VERZIJA = "{{VERZIJA}}";
var DOK_BIZ = ["BSMART d.o.o.", "Škalska cesta 6, 3210 Slovenske Konjice", "+386 41 209 676", "+386 68 693 988", "blanka.kovacic1@gmail.com"];
var PRIVZETI_PORTAL = "https://anrhtgbckxrccnafcmsz.supabase.co";
var PRIVZETI_KLJUC = "sb_publishable_LYMbUOYW2IFz4NxgvjXLOg_PJ2-qpS4";   // javni ključ (RLS varuje podatke)

function $(id){ return document.getElementById(id); }
/* Klic na strežnik z omejenim časom. Na WiFi tiskalnika brez interneta zahteva lahko visi
   minute — aplikacija bi obstala; po izteku velja kot »ni povezave«. */
function fetchT(url, opt, ms){
  opt = opt || {};
  var ac = (typeof AbortController !== "undefined") ? new AbortController() : null, t = null;
  if(ac){ opt.signal = ac.signal; t = setTimeout(function(){ try{ ac.abort(); }catch(e){} }, ms || 20000); }
  return fetch(url, opt).then(function(r){ clearTimeout(t); return r; }, function(e){ clearTimeout(t); throw e; });
}
function zRokom(obljuba, ms){ return Promise.race([obljuba, new Promise(function(_, ne){ setTimeout(function(){ ne(new Error("ni povezave")); }, ms); })]); }

/* ══════════ SHRAMBA ══════════
   Tablica: Capacitor Filesystem (Documents — ostane tudi ob ponovni namestitvi).
   Splet: localStorage. */
var STORE_KEY = "pralnica:entries", CLIENTS_KEY = "pralnica:clients_v3", SETTINGS_KEY = "pralnica:settings",
    PROFILES_KEY = "pralnica:profiles", PORTAL_AUTH_KEY = "pralnica:portal_auth";
var LS = (function(){ try{ var k = "__t"; localStorage.setItem(k, "1"); localStorage.removeItem(k); return true; }catch(e){ return false; } })();
var shrambaZaklenjena = false;   // tablica brez dovoljenja za datoteke → NE pišemo (ne prepišemo starih podatkov s praznimi)

function jeNativno(){ try{ return !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()); }catch(e){ return false; } }
function capFS(){
  try{ if(jeNativno() && Capacitor.Plugins && Capacitor.Plugins.Filesystem) return Capacitor.Plugins.Filesystem; }catch(e){}
  return null;
}
function fileFor(key){ return key.replace(/[^a-z0-9]+/gi, "_") + ".json"; }
/* Prijavni žetoni in PIN-i (profili, seja) so v ZASEBNI mapi aplikacije (DATA), ne v javni mapi
   Documents, kjer jih je lahko prebrala vsaka aplikacija ali računalnik prek kabla. Spremni listi
   ostanejo v Documents (preživijo ponovno namestitev). */
function dirFor(key){ return (key === PROFILES_KEY || key === PORTAL_AUTH_KEY) ? "DATA" : "DOCUMENTS"; }
function dbRead(key){
  var FS = capFS();
  if(FS){
    var dir = dirFor(key);
    if(dir === "DATA"){
      /* selitev: prvič preberi še iz Documents, zapiši v zasebno mapo in javno kopijo izbriši */
      return FS.readFile({ path: fileFor(key), directory: "DATA", encoding: "utf8" })
        .then(function(r){ return r && r.data != null ? r.data : null; })
        .catch(function(){
          return FS.readFile({ path: fileFor(key), directory: "DOCUMENTS", encoding: "utf8" }).then(function(r){
            var v = r && r.data != null ? r.data : null;
            if(v == null) return null;
            return FS.writeFile({ path: fileFor(key), directory: "DATA", encoding: "utf8", data: v, recursive: true })
              .then(function(){ return FS.deleteFile({ path: fileFor(key), directory: "DOCUMENTS" }).catch(function(){}); })
              .catch(function(){}).then(function(){ return v; });
          }).catch(function(){ return null; });
        });
    }
    return FS.readFile({ path: fileFor(key), directory: "DOCUMENTS", encoding: "utf8" })
      .then(function(r){ return r && r.data != null ? r.data : null; })
      .catch(function(e){
        /* »datoteke ni« je običajno (prvi zagon); »ni dovoljenja« pa pomeni, da podatki SO, a jih ne vidimo */
        if(/EACCES|denied|permission/i.test(String((e && e.message) || e || ""))) shrambaZaklenjena = true;
        return null;
      });
  }
  if(LS){ try{ return Promise.resolve(localStorage.getItem(key)); }catch(e){} }
  return Promise.resolve(null);
}
/* Najprej celotna vsebina v začasno datoteko, nato zamenjava (rename): aplikacija, zaprta med pisanjem, ne pusti
   okrnjene datoteke. Če že za začasno ni prostora, stara datoteka ostane cela (prej: pisanje čeznjo jo je izpraznilo). */
function varnoZapisi(FS, pot, dir, val){
  var tmp = pot + ".tmp", pospravi = function(){ return FS.deleteFile({ path: tmp, directory: dir }).catch(function(){}); };
  return FS.writeFile({ path: tmp, directory: dir, encoding: "utf8", data: val, recursive: true }).then(function(){
    return FS.rename({ from: tmp, to: pot, directory: dir, toDirectory: dir }).then(function(){ return true; }, function(){
      /* zamenjava ni uspela: naravnost; začasna datoteka ostane, dokler prava ni zapisana */
      return FS.writeFile({ path: pot, directory: dir, encoding: "utf8", data: val, recursive: true })
        .then(function(){ return pospravi().then(function(){ return true; }); }, function(){ return false; });
    });
  }, function(){ return pospravi().then(function(){ return false; }); });
}
function dbWrite(key, val){
  if(shrambaZaklenjena) return Promise.resolve(false);
  var FS = capFS();
  if(FS){
    return varnoZapisi(FS, fileFor(key), dirFor(key), val);
  }
  if(LS){ try{ localStorage.setItem(key, val); return Promise.resolve(true); }catch(e){} }
  return Promise.resolve(false);
}
var _obnovljenoIzKopije = "";
async function dbJson(key, privzeto){
  var okvara = false;
  try{ var v = await dbRead(key); if(v) return JSON.parse(v); if(v === "") okvara = true; }catch(e){ okvara = true; }   // prazna datoteka = prekinjeno pisanje
  var FS = capFS(); if(!FS) return privzeto;
  var dir = dirFor(key);
  /* 1) začasna datoteka (pisanje se je prekinilo tik pred zamenjavo) */
  try{ var t = await FS.readFile({ path: fileFor(key) + ".tmp", directory: dir, encoding: "utf8" }); if(t && t.data){ var o = JSON.parse(t.data); _obnovljenoIzKopije = "zadnjega zapisa"; return o; } }catch(e){}
  if(!okvara) return privzeto;   /* datoteke ni (prvi zagon) — običajno */
  /* 2) okvarjena datoteka: shrani jo za ročno obnovo, spremne liste vzemi iz najnovejše dnevne kopije */
  try{ await FS.rename({ from: fileFor(key), to: fileFor(key) + ".okvara-" + Date.now(), directory: dir, toDirectory: dir }); }catch(e){}
  if(key === STORE_KEY){
    try{
      var r = await FS.readdir({ path: "backup", directory: "DOCUMENTS" });
      var imena = ((r && r.files) || []).map(function(f){ return typeof f === "string" ? f : (f && f.name) || ""; })
        .filter(function(n){ return /^spremni_listi_dan_\d{4}-\d{2}-\d{2}\.json$/.test(n); }).sort().reverse();
      for(var i = 0; i < imena.length; i++){
        try{ var b = await FS.readFile({ path: "backup/" + imena[i], directory: "DOCUMENTS", encoding: "utf8" }); var arr = JSON.parse(b.data); if(Array.isArray(arr)){ _obnovljenoIzKopije = "varnostne kopije " + fmtDateHuman(imena[i].slice(18, 28)); return arr; } }catch(e){}
      }
    }catch(e){}
  }
  return privzeto;
}

/* Dnevna varnostna kopija (ena datoteka na dan, zadnjih 30 dni). Prej je nastala nova
   kopija CELEGA arhiva ob vsakem shranjenem listu — tisoče datotek na leto. */
var _varnostnaDan = "";
async function writeBackup(){
  var FS = capFS(); if(!FS || shrambaZaklenjena) return;
  var dan = todayISO();
  try{ if(!await varnoZapisi(FS, "backup/spremni_listi_dan_" + dan + ".json", "DOCUMENTS", JSON.stringify(entries))) return; }catch(e){ return; }
  if(_varnostnaDan === dan) return; _varnostnaDan = dan;
  try{
    var meja = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    var r = await FS.readdir({ path: "backup", directory: "DOCUMENTS" });
    var imena = ((r && r.files) || []).map(function(f){ return typeof f === "string" ? f : (f && f.name) || ""; });
    for(var i = 0; i < imena.length; i++){
      var m = /^spremni_listi_dan_(\d{4}-\d{2}-\d{2})\.json$/.exec(imena[i]);   // samo lastne dnevne kopije
      if(m && m[1] < meja){ try{ await FS.deleteFile({ path: "backup/" + imena[i], directory: "DOCUMENTS" }); }catch(e){} }
    }
  }catch(e){}
}

/* ══════════ STANJE ══════════ */
/* splet: dva zavihka (ali zavihek + aplikacija na začetnem zaslonu) — vsak je pisal svoj seznam
   in brisal liste drugega. Ob spremembi v drugem zavihku ta prebere svežega. */
window.addEventListener("storage", function(ev){
  if(ev.key !== STORE_KEY || !SPLET) return;
  loadEntries().then(function(){ if(session){ try{ renderList(); renderSummary(); risiSyncGumb(); }catch(e){} } });
});
var CLIENTS = [], entries = [], settings = {}, savedProfs = [], session = null;
var selectedId = null, draftQty = {}, draftPrevoz = "redni", editingId = null, showHidden = false;
var draftOpombaStranka = "", draftOpombaEvidenca = "";
var draftDodatni = [];   // artikli vnosa, ki jih stranka v portalu nima več (upokojen, izbrisan ali samo z imenom)
var searchMode = "", searchQuery = "", searchDate = "", searchClientId = "", clientPickerMode = "entry";
var previewId = null, reviewEntryId = null, kpArt = null, kpBuf = "", kpMode = "entry";
var pdfPermOK = false, askedPerm = false;

async function loadEntries(){
  _obnovljenoIzKopije = "";
  entries = await dbJson(STORE_KEY, []); if(!Array.isArray(entries)) entries = [];
  if(_obnovljenoIzKopije){
    var vir = _obnovljenoIzKopije; settings.polni = 0;   // kopija je lahko starejša: naslednji prenos je cel
    setTimeout(function(){ try{ toast("Podatki na napravi so bili poškodovani. Spremni listi so obnovljeni iz " + vir + "."); }catch(_){} }, 1500);
    saveEntries();   /* obnovljeno takoj zapiši kot veljavno datoteko */
  }
}
/* Zapisi si sledijo; shranitve, ki čakajo na tekočega, opravi en sam (hkratna zapisa bi si delila začasno datoteko). */
var _shrambaOpozorilo = 0, _pisanje = Promise.resolve(), _cakaZapis = null;
function saveEntries(){
  if(!_cakaZapis) _pisanje = _cakaZapis = _pisanje.then(function(){ _cakaZapis = null; return zapisiListe(); });
  return _cakaZapis;
}
async function zapisiListe(){
  var ok = false; try{ ok = await dbWrite(STORE_KEY, JSON.stringify(entries)); }catch(e){}
  /* prej tiho: list, shranjen brez povezave, je ostal le v pomnilniku in se ob zaprtju izgubil */
  if(!ok && !shrambaZaklenjena && Date.now() - _shrambaOpozorilo > 120000){
    _shrambaOpozorilo = Date.now();
    try{ toast("Na napravi ni več prostora. Spremni list ne bo na varnem, dokler se ne prenese v portal."); }catch(_){}
  }
  return ok;
}
async function loadClients(){ CLIENTS = await dbJson(CLIENTS_KEY, []); if(!Array.isArray(CLIENTS)) CLIENTS = []; }
async function saveClients(){ try{ await dbWrite(CLIENTS_KEY, JSON.stringify(CLIENTS)); }catch(e){} }
async function loadSettings(){
  settings = await dbJson(SETTINGS_KEY, {}); if(!settings || typeof settings !== "object") settings = {};
  if(!settings.theme) settings.theme = "dark";
  if(!settings.portalUrl) settings.portalUrl = PRIVZETI_PORTAL;
  if(!settings.portalKey) settings.portalKey = PRIVZETI_KLJUC;
}
/* Ura naprave: z napačnim datumom bi list dobil napačen dan in leto (in s tem številko). S povezavo zato šteje
   čas strežnika (glava Date), brez nje pa list ne more nastati pred zadnjim stikom s strežnikom. */
var uraOdmik = null, _uraShranjena = 0;
function zdaj(){ return new Date(Date.now() - (Math.abs(uraOdmik || 0) > 120000 ? uraOdmik : 0)); }
function uraIzOdgovora(r){
  try{
    var s = Date.parse(r.headers.get("date") || ""); if(isNaN(s)) return;
    uraOdmik = Date.now() - s; settings.ura = s;
    if(Math.abs(s - _uraShranjena) > 60000){ _uraShranjena = s; saveSettings(); }
  }catch(e){}
}
function uraNapacna(){ return uraOdmik == null && Date.now() < (settings.ura || 0) - 600000; }
async function saveSettings(){ await dbWrite(SETTINGS_KEY, JSON.stringify(settings)); }
async function loadProfs(){
  savedProfs = await dbJson(PROFILES_KEY, []); if(!Array.isArray(savedProfs)) savedProfs = [];
  /* starejše različice so kodo hranile kot besedilo — zgosti jo na mestu (67_app_pini.sql), besedilo izbriši */
  var spremenjeno = false;
  for(var i = 0; i < savedProfs.length; i++){
    var p = savedProfs[i];
    if(p && p.pin){ try{ if(!p.pinHash) p.pinHash = await pinZgosti(String(p.pin)); delete p.pin; spremenjeno = true; }catch(e){} }
  }
  if(spremenjeno) await saveProfs();
}
async function saveProfs(){ try{ await dbWrite(PROFILES_KEY, JSON.stringify(savedProfs)); }catch(e){} }

/* ══════════ POMOŽNE ══════════ */
function todayISO(){ return isoDan(zdaj()); }
function isoDan(d){ return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function fmtDateHuman(iso){ if(!iso) return "—"; var p = String(iso).slice(0, 10).split("-"); return Number(p[2]) + ". " + Number(p[1]) + ". " + p[0]; }
function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function stevilo(n){ return Number(n || 0).toLocaleString("sl-SI"); }
function tezaFmt(kg){   // enako kot v portalu: max 2 decimalki, vejica, nad 1000 kg v tonah
  kg = Math.round((Number(kg) || 0) * 100) / 100;
  var v, u; if(kg >= 1000){ v = kg / 1000; u = "t"; }else{ v = kg; u = "kg"; }
  return v.toFixed(2).replace(/0+$/, "").replace(/\.$/, "").replace(".", ",") + "\u00a0" + u;
}
function sklon(n, e1, e2, e34, e5){ var m = Math.abs(n) % 100; return m === 1 ? e1 : m === 2 ? e2 : (m === 3 || m === 4) ? e34 : e5; }
function normaliziraj(s){ return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function clientById(id){ return CLIENTS.find(function(c){ return c.id === id; }); }
/* artikli izbrane stranke + tisti iz vnosa, ki jih stranka nima več */
function artikliVnosa(c){
  return !draftDodatni.length ? c.artikli : c.artikli.concat(draftDodatni.filter(function(d){ return !c.artikli.some(function(a){ return a.id === d.id || (d.uuid && a.uuid === d.uuid); }); }));
}
function artById(id){ var c = clientById(selectedId); return c ? artikliVnosa(c).find(function(a){ return a.id === id; }) : null; }
/* nov seznam iz portala: artikel, za katerega so kosi že vpisani, ne sme tiho izginiti z lista */
function ohraniVpisane(c, novi){
  if(!c || c.id !== selectedId) return;
  c.artikli.forEach(function(a){
    if((draftQty[a.id] || 0) > 0 && !novi.some(function(n){ return n.id === a.id; }) && !draftDodatni.some(function(d){ return d.id === a.id; })) draftDodatni.push(a);
  });
}
function entryById(id){ return entries.find(function(x){ return x.id === id; }); }
/* stranka lista: po uuid v portalu (zanesljivo), sicer po id-ju v aplikaciji */
function strankaLista(e){ return (e.orgUuid ? CLIENTS.find(function(c){ return c.orgUuid === e.orgUuid; }) : null) || clientById(e.strankaId) || null; }
function strankeUrejene(){ return CLIENTS.slice().sort(function(a, b){ return String(a.naziv || "").localeCompare(String(b.naziv || ""), "sl"); }); }
function stKljuc(e){ var p = String(e.stevilka || "").split("/"); return (parseInt(p[1], 10) || 0) * 100000 + (parseInt(p[0], 10) || 0); }
/* Naslednja številka: največja letošnja (lokalni + iz portala prenesen arhiv) + 1. */
function nextNumber(){
  var y = zdaj().getFullYear(), max = 0;
  entries.forEach(function(e){ var p = String(e.stevilka || "").split("/"); if(p[1] == String(y)){ var s = parseInt(p[0], 10); if(!isNaN(s) && s > max) max = s; } });
  return (max + 1) + "/" + y;
}
function jeZaklenjen(e){ return !!(e && (e.potrjeno || e.zaklenjen)); }
function sKosi(n){ return stevilo(n) + " " + sklon(n, "kos", "kosa", "kosi", "kosov"); }
function sListi(n){ return stevilo(n) + " " + sklon(n, "spremni list", "spremna lista", "spremni listi", "spremnih listov"); }
/* en stavek brez pike, dva s piko (kot v portalu) */
function brezPike(t){ t = String(t == null ? "" : t); return /[^.]\.$/.test(t) && !/[.!?]\s+[A-ZČŠŽ]/.test(t) ? t.slice(0, -1) : t; }
/* napaka za človeka: naša sporočila gredo skozi, tehnična (angleška) ne */
function napakaBesedilo(e){
  var m = String((e && e.message) || e || "").trim();
  if((e && e.name === "TypeError") || jeOmrezna(m)) return "Ni povezave";
  if(/seja je potekla|ni prijavljena|jwt/i.test(m)) return "Prijava v portal je potekla";
  if(/^[A-ZČŠŽ][^{}_]{3,158}$/.test(m) && !/\b(the|not|could|cannot|invalid|permission|policy|violates|relation|column|function|constraint)\b/i.test(m)) return brezPike(m);
  if(e && e.code === "42501") return "Račun nima dovoljenja";
  return "Prenos ni uspel";
}

/* ══════════ OBVESTILO + OKNA ══════════ */
function toast(msg, akcija){
  var t = $("toast"); msg = brezPike(msg); t.textContent = msg; t.classList.toggle("z-akcijo", !!akcija);
  if(akcija){
    var b = document.createElement("button"); b.type = "button"; b.className = "sc-toast-akc"; b.textContent = akcija.besedilo;
    b.onclick = function(){ t.classList.remove("show"); clearInterval(t._l); try{ akcija.ob(); }catch(e){} };
    t.appendChild(b);
  }
  t.classList.add("show"); clearTimeout(t._h); clearInterval(t._l); toastLega(); t._l = setInterval(toastLega, 250);
  t._h = setTimeout(function(){ t.classList.remove("show"); clearInterval(t._l); }, akcija ? 7000 : Math.max(2600, Math.min(7000, 1400 + msg.length * 55)));   // daljše besedilo ostane dlje
}
/* obvestilo ne sme ležati na gumbih odprtega okna: dvigne se nadnje (nad majhno okno pri dnu v celoti) */
function toastLega(){
  var t = $("toast"), o = _okna[odprtaOkna[odprtaOkna.length - 1]], star = t.style.bottom, nov = "";
  if(o && o.morf) return;
  t.style.bottom = "";
  var akc = o && !o.zapiram && o.panel.querySelector(".okno-akc:not([hidden]),.kp-akc");
  if(akc){
    var r = akc.getBoundingClientRect(), vrh = o.panel.getBoundingClientRect().top, dno = window.innerHeight - parseFloat(getComputedStyle(t).bottom);
    if(r.top < dno && r.bottom > dno - t.offsetHeight) nov = Math.round(window.innerHeight - (vrh > t.offsetHeight + 80 ? vrh : r.top) + 10) + "px";
  }
  t.style.bottom = nov || "";
}

var odprtaOkna = [], obZaprtju = {}, _okna = {};
/* ── OKNO: ista animacija kot v portalu (oknoOdpri v portal.js) ──
   Raste OKNO SAMO (z vsebino in senco), a le s transform: okno se razteguje, vsebina pa z
   nasprotnim raztegom ostane v pravi velikosti (24 izračunanih ključev z isto krivuljo).
   Kopija elementa, ki je okno odprl (»duh«), je prvi okvir odpiranja in zadnji zapiranja —
   element se poveča v okno in skrči nazaj. Samo transform + opacity. */
function oknoMirno(){ try{ return matchMedia("(prefers-reduced-motion: reduce)").matches; }catch(e){ return false; } }
function oknoKrivulja(x1, y1, x2, y2){
  function b(t, a1, a2){ var u = 1 - t; return 3 * u * u * t * a1 + 3 * u * t * t * a2 + t * t * t; }
  return function(x){
    if(x <= 0) return 0; if(x >= 1) return 1;
    var lo = 0, hi = 1, t = x;
    for(var i = 0; i < 28; i++){ var bx = b(t, x1, x2); if(Math.abs(bx - x) < 1e-5) break; if(bx < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return b(t, y1, y2);
  };
}
var OKNO_ODPRI = oknoKrivulja(.22, .61, .36, 1), OKNO_ZAPRI = oknoKrivulja(.4, 0, .2, 1);
function oknoKljuci(o, krivulja, zapri){
  var c = o.kartica.getBoundingClientRect(), p = o.panel.getBoundingClientRect();
  var sx0 = Math.max(0.02, c.width / p.width), sy0 = Math.max(0.02, c.height / p.height);
  var dx = c.left - p.left, dy = c.top - p.top, N = 24, okno = [], notr = [];
  for(var i = 0; i <= N; i++){
    var t = i / N, e = krivulja(t);
    var f = zapri ? e : 1 - e;   // delež »kartice«: 1 = element, 0 = okno
    var sx = 1 + (sx0 - 1) * f, sy = 1 + (sy0 - 1) * f;
    okno.push({ offset: t, transform: "translate(" + (dx * f) + "px," + (dy * f) + "px) scale(" + sx + "," + sy + ")" });
    /* nasprotni razteg omejen na 2× (kot v portalu): takrat je vsebina še prosojna */
    notr.push({ offset: t, transform: "scale(" + (1 / Math.max(sx, 0.5)) + "," + (1 / Math.max(sy, 0.5)) + ")" });
  }
  return { okno: okno, notr: notr };
}
function oknoDuh(o){
  var k = o.kartica, r = k.getBoundingClientRect(), star = k.parentElement;
  var ovoj = document.createElement("div");
  ovoj.className = (star ? [].filter.call(star.classList, function(c){ return c !== "open" && c !== "hidden"; }).join(" ") + " " : "") + "okno-duh";
  ovoj.style.left = r.left + "px"; ovoj.style.top = r.top + "px"; ovoj.style.width = r.width + "px"; ovoj.style.height = r.height + "px";
  ovoj.setAttribute("aria-hidden", "true");
  var cs = getComputedStyle(k), kop = k.cloneNode(true);
  kop.classList.remove("okno-vir");
  ["id", "style", "tabindex"].forEach(function(a){ kop.removeAttribute(a); });
  kop.querySelectorAll("[id],[style]").forEach(function(el){ el.removeAttribute("id"); el.removeAttribute("style"); });
  kop.style.backgroundColor = cs.backgroundColor; kop.style.backgroundImage = cs.backgroundImage;
  kop.style.borderColor = cs.borderTopColor + " " + cs.borderRightColor + " " + cs.borderBottomColor + " " + cs.borderLeftColor;
  kop.style.boxShadow = cs.boxShadow; kop.style.color = cs.color; kop.style.transition = "none";
  ovoj.appendChild(kop);
  o.back.appendChild(ovoj);
  return ovoj;
}
/* izvor po ponovnem izrisu (npr. vrstica artikla ali gumb »Zaključi«) je lahko nov element */
function najdiIzvor(el){
  if(!el) return function(){ return null; };
  if(el.id){ var id = el.id; return function(){ return $(id); }; }
  var atr = ["data-art", "data-view", "data-edit", "data-del", "data-renum", "data-c", "data-em", "data-pozabi"].find(function(a){ return el.hasAttribute(a); });
  if(atr){ var v = el.getAttribute(atr); return function(){ try{ return document.querySelector("[" + atr + '="' + CSS.escape(v) + '"]'); }catch(e){ return null; } }; }
  return function(){ return el.isConnected ? el : null; };
}
function jeViden(k){
  if(!k || !k.isConnected) return false;
  var r = k.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
}
function oknoZaklep(){
  if(document.documentElement.classList.contains("okno-zaklep")) return;
  var drsnik = window.innerWidth - document.documentElement.clientWidth;
  document.documentElement.classList.add("okno-zaklep");
  if(drsnik > 0) document.documentElement.style.paddingRight = drsnik + "px";
}
function oknoOdklep(){
  if(Object.keys(_okna).length) return;
  document.documentElement.classList.remove("okno-zaklep"); document.documentElement.style.paddingRight = "";
}
/* Pospravi okno — a le, če je to še TRENUTNO okno s tem id-jem. Hitro zapri → odpri
   (npr. menjava strank) je prej pustil zamujen »konec« starega zapiranja, ki je ugasnil
   pravkar odprto okno: ostalo je prazno ali se ni več odprlo. */
function oknoPospravi(o){
  if(o.mrtev) return;
  o.mrtev = true;
  if(_okna[o.id] !== o) return;
  if(o.panel.getAnimations){ o.panel.getAnimations().forEach(function(a){ a.cancel(); }); o.notr.getAnimations().forEach(function(a){ a.cancel(); }); }
  o.back.querySelectorAll(".okno-duh").forEach(function(d){ d.remove(); });
  o.back.classList.remove("odprto", "show");
  [o.kartica, o.cilj].forEach(function(k){ if(k) k.classList.remove("okno-vir"); });
  delete _okna[o.id];
  oknoOdklep();
}
function odpriOkno(id, izvor){
  var back = $(id); if(!back) return;
  var star = _okna[id];
  if(star && !star.zapiram) return;
  if(star) oknoPospravi(star);
  var panel = back.querySelector(".okno"), notr = panel.querySelector(".okno-notr");
  var o = _okna[id] = { id: id, back: back, panel: panel, notr: notr, najdi: najdiIzvor(izvor), kartica: jeViden(izvor) ? izvor : null };
  odprtaOkna = odprtaOkna.filter(function(x){ return x !== id; }); odprtaOkna.push(id); vnosDnoKmalu();
  zgodOdpri();
  oknoZaklep();
  back.classList.add("odprto");
  void back.offsetWidth; back.classList.add("show");   // zatemnitev začne takoj
  if(oknoMirno() || !panel.animate || !panel.getAnimations) return;   /* Chrome < 84 (stara tablica): brez animacije, okno deluje */
  if(!o.kartica){   // brez izvora: pojavi se kot potrditveno okno portala
    panel.animate([{ opacity: 0, transform: "translateY(10px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "ease" });
    return;
  }
  o.morf = true;
  var kl = oknoKljuci(o, OKNO_ODPRI, false);
  var duh = oknoDuh(o);
  o.kartica.classList.add("okno-vir");   // element se spremeni v okno: njegovo mesto se izprazni takoj
  panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 90, easing: "linear" });
  duh.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, delay: 60, easing: "ease", fill: "forwards" });
  notr.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 190, delay: 110, easing: "ease", fill: "backwards" });
  notr.animate(kl.notr, { duration: 380, easing: "linear" });
  var konecRasti = function(){ if(!o.morf) return; o.morf = false; duh.remove(); };
  panel.animate(kl.okno, { duration: 380, easing: "linear" }).finished.then(konecRasti, konecRasti);
  setTimeout(konecRasti, 800);   // varovalo, če se animacija ne konča (zaslon v ozadju)
}
function zapriOkno(id){
  var o = _okna[id]; if(!o || o.zapiram) return;
  if(id === "oknoPregled" && _shranjujem) return;   // list se ravno shranjuje
  o.zapiram = true;
  odprtaOkna = odprtaOkna.filter(function(x){ return x !== id; }); vnosDnoKmalu();
  zgodZapri();
  var f = obZaprtju[id]; if(f){ try{ f(); }catch(e){} }
  var konec = function(){ oknoPospravi(o); };
  o.back.classList.remove("show");
  if(oknoMirno() || !o.panel.animate || !o.panel.getAnimations){ konec(); return; }
  setTimeout(konec, 800);
  var k = o.najdi && o.najdi();
  if(k && k.isConnected && !jeViden(k)){ try{ k.scrollIntoView({ block: "center" }); }catch(e){} }
  if(o.panel.getAnimations){ o.panel.getAnimations().forEach(function(a){ a.cancel(); }); o.notr.getAnimations().forEach(function(a){ a.cancel(); }); }
  if(!jeViden(k)){   // izvora ni več → okno samo izgine
    o.panel.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(8px) scale(.98)" }], { duration: 200, easing: "ease", fill: "forwards" }).finished.then(konec, konec);
    return;
  }
  if(o.kartica && o.kartica !== k) o.kartica.classList.remove("okno-vir");
  o.kartica = k; o.cilj = k;
  k.classList.add("okno-vir");   // med krčenjem je mesto še prazno; element se vrne, ko je okno spet on
  var kl = oknoKljuci(o, OKNO_ZAPRI, true);
  var duh = oknoDuh(o);
  o.notr.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: "ease", fill: "forwards" });
  o.notr.animate(kl.notr, { duration: 320, easing: "linear", fill: "forwards" });
  duh.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 150, easing: "ease", fill: "both" });
  o.panel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, delay: 230, easing: "linear", fill: "forwards" });
  o.panel.animate(kl.okno, { duration: 320, easing: "linear", fill: "forwards" }).finished.then(konec, konec);
}
function zapriVsaOkna(){ odprtaOkna.slice().forEach(function(id){ if(id === "oknoPotrdi") zapriPotrdi(); else zapriOkno(id); }); }
/* ── splet: sistemski »nazaj« (Android) in poteg nazaj (iPhone, Safari) ZAPRETA odprto okno ──
   Prej je »nazaj« med vnosom kosov zapustil aplikacijo (nazaj v portal ali zaprl aplikacijo).
   Vsako odprto okno doda vnos v zgodovino brskalnika; »nazaj« ga porabi in zapre zgornje okno.
   Okno, zaprto z gumbom, svoj vnos odstrani (history.back), ta »popstate« pa se prezre. */
var _zgod = 0, _zgodPrezri = 0, _zgodIzNazaj = false;
try{ history.scrollRestoration = "manual"; }catch(e){}   // sicer brskalnik po zaprtju okna vrne star pomik strani
function zgodOdpri(){ if(!SPLET) return; try{ history.pushState({ scOkno: true }, ""); _zgod++; }catch(e){} }
function zgodZapri(){
  if(!SPLET || _zgodIzNazaj || _zgod <= 0) return;
  _zgod--; _zgodPrezri++;
  try{ history.back(); }catch(e){ _zgodPrezri--; }
}
window.addEventListener("popstate", function(){
  if(_zgodPrezri > 0){ _zgodPrezri--; return; }
  if(_zgod > 0) _zgod--;
  var top = odprtaOkna[odprtaOkna.length - 1]; if(!top) return;
  _zgodIzNazaj = true;
  try{ if(top === "oknoPotrdi") ptNe(); else zapriOkno(top); }finally{ _zgodIzNazaj = false; }
  if(_okna[top] && !_okna[top].zapiram) zgodOdpri();   // okno se ni smelo zapreti: vrni porabljeni vnos zgodovine
});
/* priprava: ločena plast zatemnitve in ovoj vsebine (nasprotni razteg) v vsakem oknu */
document.querySelectorAll(".okno-back").forEach(function(back){
  var zat = document.createElement("div"); zat.className = "okno-zatemni"; back.insertBefore(zat, back.firstChild);
  var panel = back.querySelector(".okno"), notr = document.createElement("div"); notr.className = "okno-notr";
  while(panel.firstChild) notr.appendChild(panel.firstChild);
  panel.appendChild(notr);
  /* med zapiranjem okno ne sprejema klikov (npr. drugi dotik na ploščico stranke, ki že izginja) */
  back.addEventListener("click", function(ev){ var o = _okna[back.id]; if(!o || o.zapiram){ ev.stopPropagation(); ev.preventDefault(); } }, true);
  back.addEventListener("mousedown", function(e){ back._zunaj = e.target === back; });
  back.addEventListener("touchstart", function(e){ back._zunaj = e.target === back; }, { passive: true });
  back.addEventListener("click", function(ev){ if(ev.target === back && back._zunaj !== false) zapriOkno(back.id); back._zunaj = false; });
  back.querySelectorAll("[data-zapri]").forEach(function(b){ b.addEventListener("click", function(){ zapriOkno(back.id); }); });
});

/* Dvojni dotik: drugi na istem mestu (v 400 ms) ne velja, če je tam medtem druga plast, ker se je okno odprlo ali zaprlo. */
(function(){
  var PLAST = ".okno-back,.sc-modal-back,.pin", zavrnjen = false, zadnji = null;
  function zapira(b){ return !!b && b.matches(".okno-back.odprto:not(.show),.sc-modal-back.vidno:not(.show)"); }   // počasna naprava okno zapira dlje kot 400 ms
  function straza(e){
    if(!e.isTrusted || !e.detail) return;   // tipkovnica in skripte
    var p = e.target && e.target.closest ? e.target.closest(PLAST) : null, zdaj = performance.now(), cas = e.timeStamp > zdaj - 5000 && e.timeStamp <= zdaj ? e.timeStamp : zdaj;   // čas dotika, ne obdelave
    var stevilka = !!p && !!e.target.closest("#kpGrid,.pin-pad");   // prva številka je lahko prav tam, kjer je bil artikel: namenski dotik pride pozneje kot dvojni
    var prej = !!zadnji && zadnji.p !== p && (stevilka ? cas - zadnji.t < 230 : cas - zadnji.t < 400 || zapira(zadnji.p)) && Math.abs(e.clientX - zadnji.x) < 24 && Math.abs(e.clientY - zadnji.y) < 24;
    if(e.type === "mousedown") zavrnjen = prej; else { prej = prej || zavrnjen; zavrnjen = false; if(!prej) zadnji = { p: p, t: cas, x: e.clientX, y: e.clientY }; }
    if(prej){ e.preventDefault(); e.stopPropagation(); }
  }
  document.addEventListener("mousedown", straza, true); document.addEventListener("click", straza, true);
})();

/* ── potrditev: kot potrdiModal v portalu ── */
var _ptDa = null, _ptNe = null, _ptFokus = null;
function askConfirm(naslov, sporocilo, gumbDa, onYes, nevarno, gumbNe, izvor, onNe){
  $("ptT").textContent = naslov; $("ptSp").textContent = brezPike(sporocilo || "");
  $("ptDa").textContent = gumbDa || "Potrdi"; $("ptNe").textContent = gumbNe || "Prekliči";
  $("ptDa").className = "sc-modal-btn " + (nevarno ? "danger" : "primary");
  _ptDa = onYes; _ptNe = onNe || null; _ptFokus = document.activeElement;
  var bilo = odprtaOkna.indexOf("oknoPotrdi") >= 0;
  odprtaOkna = odprtaOkna.filter(function(x){ return x !== "oknoPotrdi"; }); odprtaOkna.push("oknoPotrdi");
  if(!bilo){ zgodOdpri(); oknoZaklep(); }
  var back = $("oknoPotrdi"); clearTimeout(_ptSkrij); back.classList.add("vidno"); void back.offsetWidth; back.classList.add("show");
  /* pri brisanju/zavrženju je privzet »Prekliči« (Enter na tipkovnici ne izbriše po nesreči) */
  /* na dotik dobi fokus okno, ne gumb: Safari okoli gumba izriše debel obroč */
  try{ var pf = $(nevarno ? "ptNe" : "ptDa"); if(!matchMedia("(hover:hover)").matches){ pf = back.querySelector(".sc-modal"); pf.tabIndex = -1; } pf.focus({ preventScroll: true }); }catch(e){}
}
var _ptSkrij = null;
function zapriPotrdi(){
  var back = $("oknoPotrdi"); back.classList.remove("show");
  if(odprtaOkna.indexOf("oknoPotrdi") >= 0){ zgodZapri(); setTimeout(oknoOdklep, 0); }
  clearTimeout(_ptSkrij); _ptSkrij = setTimeout(function(){ if(!back.classList.contains("show")) back.classList.remove("vidno"); }, 200);
  odprtaOkna = odprtaOkna.filter(function(x){ return x !== "oknoPotrdi"; });
  try{ if(_ptFokus && _ptFokus.isConnected) _ptFokus.focus({ preventScroll: true }); }catch(e){}
}
function ptNe(){ var f = _ptNe; _ptDa = _ptNe = null; zapriPotrdi(); if(f) f(); }
$("ptDa").onclick = function(e){ e.stopPropagation(); var f = _ptDa; _ptDa = _ptNe = null; zapriPotrdi(); if(f) f(); };
$("ptNe").onclick = function(e){ e.stopPropagation(); ptNe(); };
$("oknoPotrdi").addEventListener("click", function(e){ if(e.target === this) ptNe(); });

/* ══════════ TEMA ══════════ */
function autoDark(){ var h = new Date().getHours(); return !(h >= 7 && h < 19); }
/* Preklop teme kot v portalu (uporabiTemo): View Transitions naredi GPU-pretapljanje (0,34 s),
   ostali CSS prehodi so med tem izklopljeni (sc-notrans); brez podpore je preklop hipen. */
function applyTheme(animiraj){
  var pref = settings.theme || "dark";
  var dark = pref === "auto" ? autoDark() : (pref !== "light");
  var eff = dark ? "dark" : "light", de = document.documentElement;
  if(animiraj && de.getAttribute("data-theme") && de.getAttribute("data-theme") !== eff){
    /* iPhone/iPad (Safari in začetni zaslon): v enem koraku za vse hkrati (kot portal, uporabiTemo) —
       View Transition pusti pasova Safarija v stari barvi, barvni prehod pa zamakne pisavo za ozadjem */
    var ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if(de.classList.contains("sc-sam") || ios){
      var m0 = document.querySelector('meta[name="theme-color"]'); if(m0) m0.setAttribute("content", dark ? "#0a0a0a" : "#ffffff");
      de.classList.add("sc-notrans"); de.setAttribute("data-theme", eff); void de.offsetWidth;
      try{ var y = window.scrollY, gor = y > 0 ? -1 : 1; window.scrollTo(0, y + gor); requestAnimationFrame(function(){ window.scrollTo(0, y); }); }catch(e){}   // pasova Safarija na novo vzorčita barvo
      requestAnimationFrame(function(){ requestAnimationFrame(function(){ de.classList.remove("sc-notrans"); }); });
    }else if(document.startViewTransition && !oknoMirno()){
      de.classList.add("sc-notrans");
      try{
        var vt = document.startViewTransition(function(){ de.setAttribute("data-theme", eff); });
        vt.finished.then(function(){ de.classList.remove("sc-notrans"); }, function(){ de.classList.remove("sc-notrans"); });
      }catch(e){ de.setAttribute("data-theme", eff); de.classList.remove("sc-notrans"); }
    }else{
      de.classList.add("sc-notrans"); de.setAttribute("data-theme", eff); void de.offsetWidth;
      requestAnimationFrame(function(){ requestAnimationFrame(function(){ de.classList.remove("sc-notrans"); }); });
    }
  }else de.setAttribute("data-theme", eff);
  var m = document.querySelector('meta[name="theme-color"]'); if(m) m.setAttribute("content", dark ? "#0a0a0a" : "#ffffff");
  try{ localStorage.setItem("pralnica:tema", pref); }catch(e){}   // za izris pred nalaganjem (zagonski zaslon)
}
async function toggleTheme(){ settings.theme = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"; applyTheme(true); await saveSettings(); }
document.querySelectorAll("[data-tema]").forEach(function(b){ b.onclick = toggleTheme; });

/* ══════════ VNOS SPREMNEGA LISTA ══════════ */
function draftLines(){ var c = clientById(selectedId); if(!c) return [];
  return artikliVnosa(c).filter(function(a){ return (draftQty[a.id] || 0) > 0; }).map(function(a){ return { id: a.id, uuid: a.uuid || null, naziv: a.naziv, kosov: draftQty[a.id] }; }); }
function draftPieces(){ return draftLines().reduce(function(s, l){ return s + l.kosov; }, 0); }
/* samodejna teža: Σ(teža na kos × kosov); teža je na artiklu stranke (portal) */
function draftKgAuto(){ var c = clientById(selectedId); if(!c) return { kg: 0, ima: false };
  var kg = 0, ima = false;
  artikliVnosa(c).forEach(function(a){ var q = draftQty[a.id] || 0; if(q > 0 && a.teza != null && !isNaN(a.teza)){ kg += a.teza * q; ima = true; } });
  return { kg: Math.round(kg * 1000) / 1000, ima: ima }; }
function tezaVnosa(){ var k = draftKgAuto(); return k.ima ? k.kg : ""; }   // brez znane teže list nima teže (ne »0 kg«)
function draftStOpomb(){ return ((draftOpombaStranka || "").trim() ? 1 : 0) + ((draftOpombaEvidenca || "").trim() ? 1 : 0); }
/* osnutek že nosi id prihodnjega lista: če se aplikacija zapre tik po shranjevanju (izbris osnutka se še ni zapisal), se ne vrne */
var draftId = "";
function noviId(){ return Date.now() + "-" + Math.random().toString(36).slice(2, 7); }
function praznOsnutek(){ draftId = ""; selectedId = null; draftQty = {}; draftPrevoz = "redni"; draftOpombaStranka = ""; draftOpombaEvidenca = ""; showHidden = false; editingId = null; draftDodatni = []; }
/* vnos novega lista: posnetek za »Razveljavi« in za čas, ko vmes popravljaš drug list */
function posnetekVnosa(){ if(!draftId) draftId = noviId(); return { i: draftId, c: selectedId, q: Object.assign({}, draftQty), p: draftPrevoz, os: draftOpombaStranka, oe: draftOpombaEvidenca, d: draftDodatni.slice() }; }
function vrniVnos(o){
  if(!o || !clientById(o.c) || (o.i && entryById(o.i))) return false;
  praznOsnutek();
  draftId = o.i || ""; selectedId = o.c; draftQty = Object.assign({}, o.q); draftPrevoz = o.p === "izredni" ? "izredni" : "redni";
  draftOpombaStranka = o.os || ""; draftOpombaEvidenca = o.oe || ""; draftDodatni = (o.d || []).slice();
  return true;
}
var odlozenVnos = null;
function konecUrejanja(){ praznOsnutek(); var o = odlozenVnos; odlozenVnos = null; vrniVnos(o); }
/* ── neshranjen spremni list ostane na napravi ──
   Zaprt zavihek, »nazaj« brez odprtega okna, izklop tablice ali iOS, ki aplikacijo v ozadju ugasne,
   je prej izbrisal vse vpisane kose. Osnutek NOVEGA lista se shrani ob vsaki spremembi (za vsakega
   uporabnika posebej) in se ob naslednjem vstopu obnovi — največ 14 dni star (prej 3: vnos s četrtka pred prazniki je do ponedeljka izginil). */
var OSNUTEK_KEY = "pralnica:osnutek:", OSNUTEK_MS = 14 * 864e5;
function osnutekKljuc(){ return OSNUTEK_KEY + (aktivniEmail || "").toLowerCase(); }
function popravekKljuc(){ return OSNUTEK_KEY + "popravek:" + (aktivniEmail || "").toLowerCase(); }
function shraniOsnutek(){
  if(!session || !aktivniEmail || !LS) return;
  try{
    if(!urSpremenjen()) localStorage.removeItem(popravekKljuc());
    else localStorage.setItem(popravekKljuc(), JSON.stringify({ email: aktivniEmail, id: editingId, odtis: _urOdtis, osn: (entryById(editingId) || {}).popravljeno_at || null, v: posnetekVnosa(), t: Date.now() }));
    if(editingId){ if(odlozenVnos) localStorage.setItem(osnutekKljuc(), JSON.stringify(Object.assign({}, odlozenVnos, { t: Date.now() }))); return; }   // nedokončan nov list počaka tudi, če se aplikacija med popravljanjem zapre
    if(!selectedId){ localStorage.removeItem(osnutekKljuc()); return; }
    localStorage.setItem(osnutekKljuc(), JSON.stringify(Object.assign(posnetekVnosa(), { t: Date.now() })));
  }catch(e){}
}
function preberiOsnutek(){
  if(!aktivniEmail || !LS) return null;
  try{ var o = JSON.parse(localStorage.getItem(osnutekKljuc()) || "null"); return (o && o.c && Date.now() - (o.t || 0) < OSNUTEK_MS) ? o : null; }catch(e){ return null; }
}
/* popravek, prekinjen z zaprtjem aplikacije; če je bil list medtem spremenjen, ne velja več */
function preberiPopravek(){
  if(!aktivniEmail || !LS) return null;
  try{
    var o = JSON.parse(localStorage.getItem(popravekKljuc()) || "null"), e = o && entryById(o.id);
    return e && Date.now() - (o.t || 0) < OSNUTEK_MS && istiCas(e.popravljeno_at, o.osn) ? o : null;
  }catch(e){ return null; }
}
function uporabiOsnutek(o){
  var dan = isoDan(new Date(o.t || Date.now()));   // iz katerega dne je; list bo imel današnji datum
  if(!vrniVnos(o)) return;
  osveziVse();
  if(draftPieces() > 0 || draftStOpomb()) toast(dan === todayISO() ? "Nedokončan spremni list je obnovljen" : "Nedokončan spremni list od " + fmtDateHuman(dan) + " je obnovljen");
}

var IKO_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M17 7 7 17M7 7l10 10"/></svg>';
var IKO_BRISI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5.5h10.5a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H9L3 12z"/><path d="m11.5 9.5 5 5M16.5 9.5l-5 5"/></svg>';
function naVrh(){ $("vnosTelo").scrollTop = $("vnStranke").scrollTop = 0; try{ window.scrollTo(0, 0); }catch(_){} }
function vnosNaslov(){
  var c = clientById(selectedId), e = editingId ? entryById(editingId) : null, b = $("strankaBtn");
  $("vnosNaslov").hidden = !!c; $("izbira").hidden = !!c; $("vnosTelo").hidden = !c; $("pocistiBtn").hidden = !c;
  $("vnosSt").hidden = !c; $("vnosSt").textContent = e ? "Urejanje " + e.stevilka : "Nov spremni list " + nextNumber();
  b.hidden = !c; $("strankaIme").textContent = c ? c.naziv : "";
}
function renderEntry(){
  var body = $("vnosTelo"), c = clientById(selectedId);
  if(!c){ body.innerHTML = ""; risiIzbiro(); return; }
  /* privzeto samo artikli, ki jih stranka ima (viden_app) ali so že vpisani; če ni označen noben, vsi */
  function jeVid(a){ return a.vid !== false || (draftQty[a.id] || 0) > 0; }
  var vsi = artikliVnosa(c), vidni = vsi.filter(jeVid), skriti = vsi.filter(function(a){ return !jeVid(a); });
  if(!vidni.length){ vidni = skriti; skriti = []; }
  function vrsta(a){ var k = draftQty[a.id] || 0;
    return '<button type="button" class="art' + (k > 0 ? ' polno' : '') + '" data-art="' + esc(a.id) + '"><span class="an">' + esc(a.naziv) + '</span><span class="kos" data-kos="' + esc(a.id) + '">' + stevilo(k) + '</span></button>'; }
  body.innerHTML = !vsi.length ? '<p class="prazno">Stranka nima artiklov</p>' :
    '<div class="artikli">' + vidni.map(vrsta).join("") + (showHidden && skriti.length ? '<p class="skup">Ostali artikli</p>' + skriti.map(vrsta).join("") : '') + '</div>' +
    (skriti.length ? '<button type="button" class="pill-btn ostali" id="drugiBtn">' + (showHidden ? "Skrij ostale artikle" : "Ostali artikli (" + skriti.length + ")") + '</button>' : '');
  body.querySelectorAll("[data-art]").forEach(function(b){ b.onclick = function(){ openKeypad(b.getAttribute("data-art"), b); }; });
  var d = $("drugiBtn"); if(d) d.onclick = function(){ showHidden = !showHidden; renderEntry(); };
}
function updatePill(id){
  var k = draftQty[id] || 0;
  var pill = document.querySelector('[data-kos="' + CSS.escape(id) + '"]'); if(pill) pill.textContent = stevilo(k);
  var row = document.querySelector('[data-art="' + CSS.escape(id) + '"]'); if(row) row.classList.toggle("polno", k > 0);
}
function skupajHtml(kosov, kg){ return '<b>' + sKosi(kosov) + '</b>' + (kg === "" || kg == null ? "" : " · " + tezaFmt(kg)); }
function opombeHtml(s, i){
  s = (s || "").trim(); i = (i || "").trim();
  return (s ? '<span class="op-v"><i>Opomba:</i> ' + esc(s) + '</span>' : "") + (i ? '<span class="op-v"><i>Interna opomba:</i> ' + esc(i) + '</span>' : "");
}
function vrsticeHtml(post){ return post.map(function(l){ return '<li><span>' + esc(l.naziv) + '</span><b>' + stevilo(l.kosov) + '</b></li>'; }).join(""); }
function renderSummary(){
  var el = $("povzetek"), ima = !!clientById(selectedId);
  el.hidden = !ima;
  if(!ima){ el.innerHTML = ""; vnosDno(); shraniOsnutek(); return; }
  var lines = draftLines(), skupaj = skupajHtml(draftPieces(), tezaVnosa()), op = opombeHtml(draftOpombaStranka, draftOpombaEvidenca), glavni = editingId ? "Shrani" : "Zaključi";
  function pv(v, ime){ var on = (draftPrevoz === "izredni") === (v === "izredni"); return '<button type="button" class="seg-b' + (on ? " on" : "") + '" data-pv="' + v + '" aria-pressed="' + on + '">' + ime + '</button>'; }
  var star = el.querySelector(".pv-list"), pomik = star ? star.scrollTop : 0;
  el.innerHTML =
    (lines.length ? '<ul class="pv-list vrstice">' + vrsticeHtml(lines) + '</ul>' : '') +
    '<div class="pv-moz"><div class="seg" id="prevozSeg">' + pv("redni", "Redni prevoz") + pv("izredni", "Izredni prevoz") + '</div>' +
      '<button type="button" class="' + (op ? "pv-op" : "pill-btn") + '" id="opombeBtn">' + (op || "Dodaj opombo") + '</button></div>' +
    '<div class="pv-dno"><p class="pv-sk">' + skupaj + '</p><button type="button" class="btn vel" id="zakljuciBtn"' + (lines.length ? "" : " disabled") + '>' + glavni + '</button></div>';
  var nov = el.querySelector(".pv-list"); if(nov) nov.scrollTop = pomik;
  $("prevozSeg").querySelectorAll(".seg-b").forEach(function(b){ b.onclick = function(){ draftPrevoz = b.getAttribute("data-pv"); renderSummary(); }; });
  $("opombeBtn").onclick = function(){ openNote(this); };
  $("zakljuciBtn").onclick = function(){ if(editingId) saveEdit(); else openReview(this); };
  $("vdKos").innerHTML = skupaj; $("vdBtn").textContent = glavni;
  vnosDno(); shraniOsnutek();
}
/* spodnja vrstica (telefon): vidna le, ko pravi gumb v povzetku ni ves na zaslonu in je kaj vpisanega */
function vnosDno(){
  var dno = $("vnosDno"), b = $("zakljuciBtn"), vidna = false;
  if(b && !b.disabled && !$("app").hidden && !odprtaOkna.length && !document.documentElement.classList.contains("sirok")){
    var r = b.getBoundingClientRect(); vidna = r.bottom > window.innerHeight || r.top < 0;
  }
  if(dno.hidden === vidna) dno.hidden = !vidna;
  document.body.classList.toggle("z-dnom", vidna);
}
var _vdRaf = 0;
function vnosDnoKmalu(){ if(_vdRaf) return; _vdRaf = requestAnimationFrame(function(){ _vdRaf = 0; vnosDno(); }); }
window.addEventListener("scroll", vnosDnoKmalu, { passive: true });
window.addEventListener("resize", function(){ window.scSirina(); vnosDnoKmalu(); });
document.addEventListener("focusout", function(){ setTimeout(function(){ window.scSirina(); vnosDnoKmalu(); }, 350); });
$("vdBtn").onclick = function(){ var b = $("zakljuciBtn"); if(b && !b.disabled) b.click(); };
/* stolpca na tablici: črta pod glavo, ko je vsebina pomaknjena */
document.querySelectorAll(".drsi").forEach(function(el){ el.addEventListener("scroll", function(){ el.classList.toggle("pomik", el.scrollTop > 2); }, { passive: true }); });
function osveziVnos(){ vnosNaslov(); renderEntry(); renderSummary(); if(_okna.oknoStranke && !_okna.oknoStranke.zapiram) fillClientGrid(); }
function osveziVse(){ osveziVnos(); renderList(); }

/* izbira stranke: brez iskanja najprej zadnje (iz zadnjih listov), nato vse po abecedi */
function strankePloscice(iskano, izbran, zNedavnimi){
  var q = normaliziraj(iskano).trim(), nedavne = [];
  var seznam = strankeUrejene().filter(function(c){ return !q || normaliziraj(c.naziv).indexOf(q) >= 0 || normaliziraj(c.podjetje).indexOf(q) >= 0; });
  if(!seznam.length) return '<p class="prazno">' + (CLIENTS.length ? "Ni zadetkov" : usklajenoKaj("k") || usklNapaka.k ? "Ni strank" : "Nalagam stranke …") + '</p>';
  function pl(c){ return '<button type="button" class="st-tile' + (this || "") + (c.id === izbran ? " sel" : "") + '" data-c="' + esc(c.id) + '">' + esc(c.naziv) + '</button>'; }
  if(zNedavnimi && !q && seznam.length > 8){
    entries.slice().sort(function(a, b){ return String(b.ustvarjeno || b.datum || "").localeCompare(String(a.ustvarjeno || a.datum || "")); })
      .some(function(e){ var c = strankaLista(e); if(c && nedavne.indexOf(c) < 0) nedavne.push(c); return nedavne.length >= 6; });
  }
  return nedavne.length ? '<p class="skup">Nedavno</p>' + nedavne.map(pl, "").join("") + '<p class="skup vse">Vse stranke</p>' + seznam.map(pl, " vse").join("") : seznam.map(pl, "").join("");
}
function naPloscice(el){ el.querySelectorAll("[data-c]").forEach(function(b){ b.onclick = function(){ pickClient(b.getAttribute("data-c")); }; }); }
function risiIzbiro(){ var el = $("vnStranke"); el.innerHTML = strankePloscice($("vnIsci").value, null, true); naPloscice(el); }
function fillClientGrid(){
  var isci = clientPickerMode === "search", el = $("stGrid");
  el.innerHTML = strankePloscice($("stIsci").value, isci ? searchClientId : selectedId, !isci); naPloscice(el);
}
function openClientPicker(mode, izvor){
  clientPickerMode = mode || "entry";
  $("stT").textContent = clientPickerMode === "search" ? "Spremni listi stranke" : "Izberi stranko";
  $("stIsci").value = ""; fillClientGrid();
  odpriOkno("oknoStranke", izvor); $("stGrid").parentElement.scrollTop = 0;
  if(window.matchMedia && matchMedia("(pointer:fine)").matches) setTimeout(function(){ $("stIsci").focus(); }, 60);
}
$("stIsci").oninput = fillClientGrid;
$("vnIsci").oninput = risiIzbiro;
[$("stIsci"), $("vnIsci")].forEach(function(p){ p.addEventListener("keydown", function(e){
  if(e.key !== "Enter") return;
  e.preventDefault(); this.blur();
  var z = (this.id === "stIsci" ? $("stGrid") : $("vnStranke")).querySelectorAll("[data-c]"); if(this.value.trim() && z.length === 1) z[0].click();   // en sam zadetek: Enter ga izbere
}); });
$("acctEmail").addEventListener("keydown", function(e){ if(e.key === "Enter" && !$("acctPass").value){ e.preventDefault(); $("acctPass").focus(); } });
/* vpisani kosi gredo k istoimenskim artiklom nove stranke; vrne tiste, ki jih ta nima (obdrzi: ostanejo na listu z imenom) */
function prenesiKose(star, nova, obdrzi){
  var brez = [], q = {}, dod = [], kl = function(a){ return normaliziraj(a.naziv).replace(/\s+/g, " ").trim(); };
  artikliVnosa(star).forEach(function(a, i){
    var k = draftQty[a.id] || 0; if(!(k > 0)) return;
    var b = nova.artikli.find(function(x){ return x.naziv === a.naziv; }) || nova.artikli.find(function(x){ return kl(x) === kl(a); });
    if(!b){ brez.push(a.naziv + " (" + stevilo(k) + ")"); if(!obdrzi) return; b = { id: "zs" + i, uuid: null, naziv: a.naziv, teza: null, vid: true }; dod.push(b); }
    q[b.id] = (q[b.id] || 0) + k;
  });
  selectedId = nova.id; draftQty = q; draftDodatni = dod; showHidden = false;
  return brez;
}
function poPrenosu(nova, brez){ osveziVse(); naVrh(); if(brez.length) toast(nova.naziv + " nima: " + brez.join(", ")); }
function pickClient(id){
  if(clientPickerMode === "search" && _okna.oknoStranke){ zapriOkno("oknoStranke"); clientPickerMode = "entry"; searchMode = "client"; searchClientId = id; risiIskanje(); renderList(); return; }
  if(selectedId !== id){
    var star = clientById(selectedId), nova = clientById(id);
    if(editingId && star && nova){
      $("vnIsci").value = ""; poPrenosu(nova, prenesiKose(star, nova, true)); zapriOkno("oknoStranke");
      if(portalAuth) osveziStrankinArtikle(id);
      return;
    }
    var kosov = draftPieces(), prej = star && (kosov > 0 || draftStOpomb()) ? posnetekVnosa() : null, gre = 0;
    if(prej && nova && kosov){ prenesiKose(star, nova); gre = draftPieces(); }   // koliko kosov ima artikel tudi pri novi stranki
    praznOsnutek(); selectedId = id;
    if(prej){
      var izbrisan = function(){ toast("Vnos za " + star.naziv + " je izbrisan", { besedilo: "Razveljavi", ob: function(){ if(!editingId && vrniVnos(prej)) osveziVnos(); } }); };
      if(!gre) izbrisan();
      else askConfirm("Prenesi vpisane kose?", star.naziv + " → " + nova.naziv + " · " + (gre === kosov ? sKosi(kosov) : stevilo(gre) + " od " + sKosi(kosov)), "Prenesi", function(){
        if(editingId || selectedId !== id || !vrniVnos(prej)) return;
        poPrenosu(nova, prenesiKose(star, nova));
      }, false, "Ne", null, izbrisan);
    }
  }
  $("vnIsci").value = ""; osveziVnos(); naVrh();
  zapriOkno("oknoStranke");
  if(portalAuth) osveziStrankinArtikle(id);   // artikli TE stranke naravnost iz portala
}

/* številčnica: vnos kosov in iskanje po številki */
function tipkeHtml(k){
  return k.map(function(x){
    return x === "back" ? '<button type="button" class="tipka" data-k="back" aria-label="Briši">' + IKO_BRISI + '</button>'
      : x === "C" ? '<button type="button" class="tipka c" data-k="C" aria-label="Izprazni">C</button>'
      : x === "" ? '<span></span>' : '<button type="button" class="tipka" data-k="' + x + '">' + x + '</button>';
  }).join("");
}
function buildKeypad(){
  $("kpGrid").innerHTML = tipkeHtml(["1","2","3","4","5","6","7","8","9","C","0","back"]);
  $("kpGrid").querySelectorAll("[data-k]").forEach(function(b){ b.onclick = function(){ kpPress(b.getAttribute("data-k")); }; });
}
$("kpEnter").onclick = function(){ kpPress("enter"); };
$("kpNaprej").onclick = function(){ kpPress("next"); };
var kpSpremenjeno = false;   // pritisnjena katerakoli tipka (tudi »C«) → Potrdi zapiše, kar je na zaslonu
function kpArtikel(id){
  kpArt = id; kpBuf = ""; kpSpremenjeno = false;
  var a = artById(id); $("kpT").textContent = a ? a.naziv : "";
  kpRenderDisp();
}
function openKeypad(artId, izvor){ kpMode = "entry"; kpArtikel(artId); odpriOkno("oknoKp", izvor); }
/* »Naprej«: naslednji artikel v istem vrstnem redu kot na zaslonu (brez zapiranja številčnice) */
function kpNaslednji(){
  var v = Array.prototype.map.call(document.querySelectorAll("#vnosTelo [data-art]"), function(b){ return b.getAttribute("data-art"); });
  var i = v.indexOf(kpArt); return (i >= 0 && i < v.length - 1) ? v[i + 1] : null;
}
function openSearchKeypad(izvor){
  kpMode = "search"; kpBuf = ""; $("kpT").textContent = "Številka spremnega lista";
  kpRenderDisp(); odpriOkno("oknoKp", izvor);
}
obZaprtju.oknoKp = function(){ kpArt = null; kpBuf = ""; kpMode = "entry"; };
function kpRenderDisp(){
  var d = $("kpDisp"), p = $("kpEnter"), n = $("kpNaprej");
  if(kpMode === "search"){
    var st = kpBuf ? iskani("id", kpBuf).length : 0;
    d.textContent = kpBuf || "0"; d.classList.toggle("prazen", !kpBuf);
    n.hidden = true; p.className = "btn"; p.disabled = !st;
    p.textContent = st ? "Pokaži " + stevilo(st) + " " + sklon(st, "list", "lista", "liste", "listov") : kpBuf ? "Ni zadetkov" : "Pokaži";
    return;
  }
  var v = kpSpremenjeno ? (parseInt(kpBuf, 10) || 0) : (draftQty[kpArt] || 0), ima = !!kpNaslednji();
  d.innerHTML = stevilo(v) + "<span>" + sklon(v, "kos", "kosa", "kosi", "kosov") + "</span>"; d.classList.toggle("prazen", !kpSpremenjeno || kpBuf === "");
  n.hidden = !ima; p.className = ima ? "btn ghost" : "btn"; p.disabled = false; p.textContent = "Potrdi";
}
function kpZapisi(){ if(kpArt && kpSpremenjeno){ draftQty[kpArt] = parseInt(kpBuf, 10) || 0; updatePill(kpArt); renderSummary(); } }
function kpPress(k){
  if(kpMode === "search" && (k === "enter" || k === "next")){
    if($("kpEnter").disabled) return;
    searchMode = "id"; searchQuery = kpBuf; risiIskanje(); renderList(); zapriOkno("oknoKp"); return;
  }
  if(k === "next"){
    var nx = kpNaslednji(); kpZapisi();
    if(!nx){ zapriOkno("oknoKp"); return; }
    kpArtikel(nx);
    var g = $("oknoKp").querySelector(".okno-notr"); g.classList.remove("kp-nov"); void g.offsetWidth; g.classList.add("kp-nov");
    try{ var row = document.querySelector('#vnosTelo [data-art="' + CSS.escape(nx) + '"]'); if(row) row.scrollIntoView({ block: "nearest" }); }catch(_){}
    return;
  }
  if(k === "enter"){ kpZapisi(); zapriOkno("oknoKp"); return; }
  if(k === "C") kpBuf = "";
  else if(k === "back") kpBuf = (kpMode === "entry" && !kpSpremenjeno ? String(draftQty[kpArt] || "") : kpBuf).slice(0, -1);
  else{ if(kpBuf === "0") kpBuf = ""; if(kpBuf.length < (kpMode === "search" ? 6 : 4)) kpBuf += k; }
  kpSpremenjeno = true;
  kpRenderDisp();
}
document.addEventListener("keydown", function(ev){
  var top = odprtaOkna[odprtaOkna.length - 1];
  if(ev.key === "Escape"){ if($("pinOkno")){ $("pinPreklic").click(); return; } if(top && top !== "oknoPotrdi") zapriOkno(top); else if(top) $("ptNe").click(); return; }
  if(top !== "oknoKp") return;
  if(/^[0-9]$/.test(ev.key)){ kpPress(ev.key); ev.preventDefault(); }
  else if(ev.key === "Backspace"){ kpPress("back"); ev.preventDefault(); }
  else if(ev.key === "Enter"){ if(ev.target && ev.target.closest && ev.target.closest(".kp-akc,.okno-x")) return; kpPress(kpMode === "entry" && kpNaslednji() ? "next" : "enter"); ev.preventDefault(); }
});

/* opombe */
function openNote(izvor){
  $("opStranka").value = draftOpombaStranka || ""; $("opEvidenca").value = draftOpombaEvidenca || "";
  odpriOkno("oknoOpombe", izvor);
}
/* vpisano ostane pri vnosu tudi po × (v povzetku je takoj vidno) */
obZaprtju.oknoOpombe = function(){
  draftOpombaStranka = ($("opStranka").value || "").trim(); draftOpombaEvidenca = ($("opEvidenca").value || "").trim();
  if(document.activeElement && document.activeElement.blur) document.activeElement.blur();
  renderSummary();
};
$("opShrani").onclick = function(){ zapriOkno("oknoOpombe"); };

/* pregled → shrani → natisni */
function novZapis(c, lines, st){
  return { id: draftId || noviId(),
    stevilka: st, datum: todayISO(), ustvarjeno: zdaj().toISOString(),
    strankaId: c.id, orgUuid: c.orgUuid || null, strankaNaziv: c.naziv, strankaPodjetje: c.podjetje, strankaNaslov: c.naslov, strankaDavcna: c.davcna,
    izdal: (session ? session.user : ""), postavke: lines, skupajKosov: lines.reduce(function(a, l){ return a + l.kosov; }, 0),
    kg: tezaVnosa(), prevoz: draftPrevoz, opombaStranka: draftOpombaStranka || "", opombaEvidenca: draftOpombaEvidenca || "",
    saved: true, syncedAt: null, syncNapaka: null, poslan: false };
}
function pregledHtml(e, shranjen){   // shranjen: številka je že v naslovu okna
  var op = opombeHtml(e.opombaStranka, e.opombaEvidenca);
  return '<p class="rv-stranka">' + esc(e.strankaNaziv) + '</p><p class="rv-st">' + (shranjen ? "" : esc(e.stevilka) + " · ") + fmtDateHuman(e.datum) + ' · ' + (e.prevoz === "izredni" ? "Izredni prevoz" : "Redni prevoz") + '</p>' +
    '<ul class="vrstice rv-list">' + vrsticeHtml(e.postavke) + '</ul><p class="pv-sk rv-tot">' + skupajHtml(e.skupajKosov, e.kg) + '</p>' + (op ? '<div class="rv-op">' + op + '</div>' : '');
}
function openReview(izvor){
  var c = clientById(selectedId), lines = draftLines(); if(!c || !lines.length) return;
  $("rvTelo").innerHTML = pregledHtml(novZapis(c, lines, nextNumber())); $("rvTelo").scrollTop = 0;
  $("rvT").textContent = "Pregled spremnega lista";
  $("rvPotrdiAkc").hidden = false; $("rvTiskAkc").hidden = true;
  odpriOkno("oknoPregled", izvor); _rvOd = Date.now();
}
var _rvOd = 0;
function rvPrehitro(){ return Date.now() - _rvOd < 450; }
obZaprtju.oknoPregled = function(){ reviewEntryId = null; };
var _shranjujem = false;
function pregledZaposlen(da){
  _shranjujem = da;
  ["rvUredi", "rvZavrzi", "rvPotrdi"].forEach(function(id){ $(id).disabled = da; });
  $("rvPotrdi").textContent = da ? "Shranjujem …" : "Ustvari spremni list";
}
async function confirmReview(){
  if(_shranjujem || rvPrehitro()) return;
  var c = clientById(selectedId), lines = draftLines(); if(!c || !lines.length) return;
  pregledZaposlen(true);
  try{
    /* s povezavo številko REZERVIRA baza (70_rezervacija_stevilk.sql): do prenosa lista je ne dobi nihče drug
       (portal, druga naprava); »najmanj« = naslednja, ki jo pozna naprava (njeni še neposlani listi).
       Največ 2,5 s — brez odgovora velja številka naprave. */
    var st = nextNumber();
    if(portalAuth && navigator.onLine !== false){
      try{
        var del = st.split("/"), izP = await zRokom(api("rpc/app_rezerviraj_stevilko", { method: "POST", body: { p_leto: +del[1], p_najmanj: +del[0] } }), 2500);
        if(typeof izP === "number" && izP >= +del[0]) st = izP + "/" + del[1];
      }catch(_){}
    }
    if(st.split("/")[1] !== todayISO().slice(0, 4)) st = nextNumber();   // medtem je nastopilo novo leto (ali je strežnik popravil uro)
    if(uraNapacna()){ toast("Datum na napravi ni pravi: " + fmtDateHuman(todayISO()) + ". Nastavi uro in poskusi znova."); return; }
    var ent = novZapis(c, lines, st);
    entries.push(ent); reviewEntryId = ent.id;
    await saveEntries(); writeBackup();
    /* artikel, ki je bil skrit, a je zdaj na listu, postane viden (enako naredi baza ob prenosu) */
    var razkril = false;
    lines.forEach(function(l){ var a = c.artikli.find(function(x){ return x.id === l.id; }); if(a && a.vid === false){ a.vid = true; razkril = true; } });
    if(razkril) saveClients();
    praznOsnutek(); osveziVse(); naVrh();
    $("rvT").textContent = "Spremni list " + ent.stevilka + " je shranjen"; $("rvTelo").innerHTML = pregledHtml(ent, true);
    $("rvPotrdiAkc").hidden = true; $("rvTiskAkc").hidden = false; $("rvEna").checked = false; _rvOd = Date.now();
    savePdfs(ent);
    pripraviPdf(ent);   /* iPhone (začetni zaslon): PDF za meni Deli, preden tapneš »Natisni« */
    syncPush();
  }finally{ pregledZaposlen(false); }
}
$("rvPotrdi").onclick = confirmReview;
$("rvUredi").onclick = function(){ zapriOkno("oknoPregled"); };
$("rvZavrzi").onclick = function(){ if(rvPrehitro()) return; zavrziVnos(); zapriOkno("oknoPregled"); };
/* zavržen vnos se vrne z »Razveljavi« (kot izbris v portalu), zato brez vprašanja */
function zavrziVnos(){
  var prej = posnetekVnosa(), kosov = draftPieces();
  praznOsnutek(); osveziVnos(); naVrh();
  if(kosov > 0 || prej.os || prej.oe) toast("Vnos je izbrisan", { besedilo: "Razveljavi", ob: function(){ if(!editingId && vrniVnos(prej)) osveziVnos(); } });
}
$("rvPreskoci").onclick = function(){ if(!rvPrehitro()) zapriOkno("oknoPregled"); };
/* tisk po shranjevanju: isti izbor kopij kot v predogledu in v portalu (»Natisni samo en izvod«) */
$("rvTisk").onclick = function(){ if(rvPrehitro()) return; var e = entryById(reviewEntryId); var ena = $("rvEna").checked; zapriOkno("oknoPregled"); if(e) printLists([e], ena); };

/* urejanje */
function startEdit(id){
  var e = entryById(id); if(!e || cakaPostavke(e)) return;
  if(jeZaklenjen(e)){ toast("Spremni list " + e.stevilka + " je potrjen. Spremeniš ga lahko samo v portalu."); return; }
  var c = strankaLista(e); if(!c){ toast("Te stranke v portalu ni več. Spremni list uredi v portalu."); return; }
  if(editingId === id) return;
  if(editingId) cancelEdit();   // spremembe prejšnjega ponudi »Razveljavi«
  odloziVnos(); praznOsnutek();
  editingId = id; selectedId = c.id;
  draftPrevoz = e.prevoz === "izredni" ? "izredni" : "redni";
  draftOpombaStranka = e.opombaStranka || ""; draftOpombaEvidenca = e.opombaEvidenca || "";
  (e.postavke || []).forEach(function(p, i){
    if(!p) return;
    var art = (p.uuid && c.artikli.find(function(a){ return a.uuid === p.uuid; })) || (p.id && c.artikli.find(function(a){ return a.id === p.id; })) || c.artikli.find(function(a){ return a.naziv === p.naziv; });
    /* artikla stranka nima več: postavka ostane na listu, kot je (prej se tak list tu ni dal urediti) */
    if(!art){ art = { id: "lp" + i, uuid: p.uuid || null, naziv: p.naziv, teza: (p.uuid && c.upok && c.upok[p.uuid]) || null, vid: true }; draftDodatni.push(art); }
    draftQty[art.id] = (draftQty[art.id] || 0) + (Number(p.kosov) || 0);
  });
  _urOdtis = urOdtis(); osveziVse(); naVrh();
}
/* napol vpisan nov list počaka in se po urejanju vrne */
function odloziVnos(){ if(!editingId && selectedId && (draftPieces() > 0 || draftStOpomb())) odlozenVnos = posnetekVnosa(); }
var _urOdtis = "";
function urOdtis(){ return JSON.stringify([selectedId, draftLines().map(function(l){ return [l.naziv, l.kosov]; }), draftPrevoz, draftOpombaStranka || "", draftOpombaEvidenca || ""]); }
function urSpremenjen(){ return !!editingId && urOdtis() !== _urOdtis; }
/* list je v portalu nov ali popravljen, postavke pa se še niso prenesle: brez njih ga ne kažemo, tiskamo in urejamo */
function cakaPostavke(e){
  if(!e.osveziIzPortala) return false;
  toast("Spremni list " + e.stevilka + " se še prenaša iz portala"); potegniIzPortala();
  return true;
}
function cancelEdit(){
  var id = editingId, odtis = _urOdtis, prej = urSpremenjen() ? posnetekVnosa() : null;
  konecUrejanja(); osveziVse(); naVrh();
  if(prej) toast("Spremembe niso shranjene", { besedilo: "Razveljavi", ob: function(){ vrniPopravek(id, odtis, prej); } });
}
function vrniPopravek(id, odtis, prej){
  var e = entryById(id); if(!e || jeZaklenjen(e) || editingId) return false;
  odloziVnos(); if(!vrniVnos(prej)) return false;
  editingId = id; _urOdtis = odtis; osveziVse(); return true;
}
/* prijava poteče med popravljanjem lista: popravek počaka in se po prijavi iste osebe nadaljuje */
var prekinjenUr = null;
function odloziPopravek(){ if(urSpremenjen()) prekinjenUr = { email: aktivniEmail, id: editingId, odtis: _urOdtis, v: posnetekVnosa() }; }
function nadaljujPopravek(osn, o){
  prekinjenUr = null;
  if(!o || o.email !== aktivniEmail || !vrniPopravek(o.id, o.odtis, o.v)) return false;
  odlozenVnos = osn || null;   // nedokončan nov list počaka do konca urejanja
  shraniOsnutek();
  return true;
}
function opisiSpremembe(stare, nova, sKg, nKg, sPre, nPre){
  var mapS = {}, mapN = {}, imena = {};
  (stare || []).forEach(function(p){ mapS[p.naziv] = (mapS[p.naziv] || 0) + (p.kosov || 0); imena[p.naziv] = 1; });
  (nova || []).forEach(function(p){ mapN[p.naziv] = (mapN[p.naziv] || 0) + (p.kosov || 0); imena[p.naziv] = 1; });
  var deli = [];
  Object.keys(imena).forEach(function(nm){ var a = mapS[nm] || 0, b = mapN[nm] || 0;
    if(a !== b){ if(a === 0) deli.push("+" + nm + " " + b); else if(b === 0) deli.push("−" + nm + " (" + a + ")"); else deli.push(nm + " " + a + "→" + b); } });
  if(Number(sKg || 0) !== Number(nKg || 0)) deli.push("teža " + tezaFmt(sKg || 0) + "→" + tezaFmt(nKg || 0));
  if((sPre || "redni") !== (nPre || "redni")) deli.push("prevoz " + (sPre === "izredni" ? "izredni" : "redni") + "→" + (nPre === "izredni" ? "izredni" : "redni"));
  return deli.length ? deli.join(", ") : "brez vsebinskih sprememb";
}
var _urejamShranjujem = false;
async function saveEdit(){
  if(_urejamShranjujem) return;   // dvojni tap (tablica: zapis datoteke je počasen)
  var e = entryById(editingId); if(!e) return;
  var potrjen = jeZaklenjen(e);   // potrjen med urejanjem: popravek gre v portal kot druga različica (posljiEnega)
  var lines = draftLines(); if(!lines.length) return;
  if(!urSpremenjen()){ konecUrejanja(); osveziVse(); return; }
  var novaKg = tezaVnosa(), kdo = (session ? session.user : "") || "osebje", cas = zdaj().toISOString();
  var opis = opisiSpremembe(e.postavke, lines, e.kg, novaKg, e.prevoz, draftPrevoz);
  var c = clientById(selectedId), staraSt = strankaLista(e);
  if(c && staraSt && c !== staraSt){
    opis = e.strankaNaziv + "→" + c.naziv + (opis === "brez vsebinskih sprememb" ? "" : ", " + opis);
    e.strankaId = c.id; e.orgUuid = c.orgUuid || null; e.strankaNaziv = c.naziv; e.strankaPodjetje = c.podjetje; e.strankaNaslov = c.naslov; e.strankaDavcna = c.davcna;
  }
  /* opomba gre v portal le, če je bila spremenjena tu (sicer bi prepisala novejšo iz portala) */
  e.osSpr = !!e.osSpr || (e.opombaStranka || "") !== (draftOpombaStranka || "");
  e.oeSpr = !!e.oeSpr || (e.opombaEvidenca || "") !== (draftOpombaEvidenca || "");
  if((e.opombaStranka || "") !== (draftOpombaStranka || "") || (e.opombaEvidenca || "") !== (draftOpombaEvidenca || "")) opis += " · opomba posodobljena";
  e.popravil = kdo; e.popravljeno_at = cas;
  e.popravki = (e.popravki ? e.popravki + "\n" : "") + fmtDateHuman(todayISO()) + " · " + kdo + ": " + opis;
  e.postavke = lines; e.skupajKosov = lines.reduce(function(a, l){ return a + l.kosov; }, 0);
  e.kg = novaKg; e.prevoz = draftPrevoz; e.opombaStranka = draftOpombaStranka; e.opombaEvidenca = draftOpombaEvidenca;
  e.syncedAt = null; e.syncNapaka = null;
  e.rev = (e.rev || 0) + 1;   // pošiljanje, ki je že teklo, tega lista ne označi kot poslanega (glej syncPush)
  _urejamShranjujem = true;
  try{ await saveEntries(); writeBackup(); }finally{ _urejamShranjujem = false; }
  if(e.saved) savePdfs(e);
  var st = e.stevilka;
  konecUrejanja(); osveziVse(); naVrh();
  toast("Spremni list " + st + (potrjen ? " je medtem potrjen. Popravek bo počakal v portalu." : " je shranjen"));
  syncPush();
}
$("pocistiBtn").onclick = function(){ if(editingId) cancelEdit(); else zavrziVnos(); };
$("strankaBtn").onclick = $("izberiBtn").onclick = function(){ openClientPicker("entry", this); };

/* brisanje: samo lokalni osnutki, ki še niso v portalu (portal je vir resnice) */
function vPortalu(e){ return !!(e.syncedAt || e.prenesenIzPortala || e.potrjeno || e.portalId); }
function delEntry(id, izvor){
  var e = entryById(id); if(!e || vPortalu(e)) return;
  askConfirm("Izbriši spremni list?", "Spremni list " + e.stevilka + " (" + e.strankaNaziv + ") še ni v portalu.", "Izbriši", async function(){
    /* odgovor na pošiljanje se je lahko izgubil: list je morda že v portalu in bi se od tam vrnil */
    if(syncTecev) await _vrsta;
    if(vPortalu(e)){ toast("Spremni list je že v portalu. Izbriši ga tam."); return; }
    if(e.poslan || (e.poslan === undefined && e.syncNapaka && !e.stevilkaZasedena)){   // false: pisanje v portal se še ni začelo; zapisi starejših različic oznake nimajo
      var v = null;
      try{ v = await zRokom(api("delivery_notes?legacy_id=eq." + encodeURIComponent(e.id) + "&select=id&limit=1"), 5000); }catch(_){}
      if(!v){ toast("Brez povezave ni mogoče preveriti, ali je spremni list že v portalu"); return; }
      if(v.length){ e.portalId = v[0].id; await saveEntries(); syncPush(); toast("Spremni list je že v portalu. Izbriši ga tam."); return; }
    }
    zapriOkno("oknoPredogled");
    await deleteSyncPdf(e);
    var mesto = entries.indexOf(e);
    entries = entries.filter(function(x){ return x.id !== id; });
    if(id === editingId) konecUrejanja();
    await saveEntries(); osveziVse(); risiSyncGumb();
    toast("Spremni list " + e.stevilka + " je izbrisan", { besedilo: "Razveljavi", ob: async function(){
      if(entries.some(function(x){ return x.id === e.id || x.stevilka === e.stevilka; })) return;
      entries.splice(mesto < 0 ? entries.length : mesto, 0, e); e.pdfSaved = false;
      await saveEntries(); osveziVse(); risiSyncGumb(); savePdfs(e); syncPush();
    } });
  }, true, "Prekliči", izvor);
}
/* številka je v portalu zasedena z drugim listom → predlagaj prosto (portal + naprava) */
async function novaStevilka(id, izvor){
  var e = entryById(id); if(!e) return;
  var leto = String(e.stevilka).split("/")[1] || String(new Date().getFullYear());
  var izPortala = 0;
  var maxLok = 0; entries.forEach(function(x){ var p = String(x.stevilka || "").split("/"); if(p[1] === leto){ var s = parseInt(p[0], 10); if(!isNaN(s) && s > maxLok) maxLok = s; } });
  try{ var r = await api("rpc/app_rezerviraj_stevilko", { method: "POST", body: { p_leto: parseInt(leto, 10), p_najmanj: maxLok + 1 } }); if(typeof r === "number") izPortala = r; }catch(_){}
  var nova = Math.max(izPortala, maxLok + 1) + "/" + leto;
  askConfirm("Nova številka " + nova + "?", "Številka " + e.stevilka + " je v portalu že zasedena. Če je list že natisnjen, ga natisni znova.", "Spremeni", async function(){
    await renameEntryNumber(id, nova);
    e.stevilkaZasedena = false; e.syncNapaka = null; await saveEntries(); renderList();
    if(previewId === id && _okna.oknoPredogled && !_okna.oknoPredogled.zapiram) openSheet(id);
    syncPush();
  }, false, "Prekliči", izvor);
}
async function renameEntryNumber(id, nn){
  var e = entryById(id); if(!e || nn === e.stevilka) return;
  if(entries.some(function(x){ return x.id !== id && x.stevilka === nn; })){ toast("Številka " + nn + " je že zasedena"); return; }
  var P = pdfPlugin(); if(P && e.pdfSaved){ try{ await P.deleteFile({ relPath: SINHRO + pdfName(e) }); }catch(err){} }
  e.stevilka = nn; e.pdfSaved = false;
  await saveEntries();
  if(e.saved) await savePdfs(e);
  toast("Spremni list ima zdaj številko " + nn);
}

/* ══════════ SEZNAM IN ISKANJE ══════════ */
var DNEVI = ["Nedelja", "Ponedeljek", "Torek", "Sreda", "Četrtek", "Petek", "Sobota"],
    MESECI = ["januar", "februar", "marec", "april", "maj", "junij", "julij", "avgust", "september", "oktober", "november", "december"];
function danNaslov(iso){   // kot v portalu: »Danes, 24. december«, »Včeraj, …«, »Torek, …« (leto le, če ni letošnje)
  var d = new Date(String(iso || "").slice(0, 10) + "T12:00:00"), z = zdaj(); if(isNaN(d)) return "Brez datuma"; z.setHours(12, 0, 0, 0);
  var r = Math.round((z - d) / 864e5);
  return (r === 0 ? "Danes" : r === 1 ? "Včeraj" : DNEVI[d.getDay()]) + ", " + d.getDate() + ". " + MESECI[d.getMonth()] + (d.getFullYear() !== z.getFullYear() ? " " + d.getFullYear() : "");
}
function iskani(nacin, v){
  if(nacin === "date") return entries.filter(function(e){ return e.datum === v; });
  if(nacin === "client"){ var c = clientById(v); return entries.filter(function(e){ return e.strankaId === v || !!(c && c.orgUuid && e.orgUuid === c.orgUuid); }); }
  /* samo po zaporedni številki (pred »/«) — sicer bi se 1452 ujel s 1145/2026 */
  var q = String(v).replace(/[^0-9]/g, "");
  return entries.filter(function(e){ return q && String(e.stevilka || "").split("/")[0].replace(/[^0-9]/g, "").indexOf(q) >= 0; });
}
/* skupine: brez iskanja najprej listi, ki čakajo na prenos, nato po dnevih zadnjih 40; pri iskanju po dnevih do 200 zadetkov */
function skupineListov(){
  var isce = !!searchMode, sk = [], zadnja = null, st = searchMode === "id" ? searchQuery.replace(/^0+/, "") : "";
  function tocen(e){ return st && String(e.stevilka || "").split("/")[0] === st ? 1 : 0; }
  var vsi = (isce ? iskani(searchMode, searchMode === "id" ? searchQuery : searchMode === "date" ? searchDate : searchClientId) : entries.slice())
    .sort(function(a, b){ return tocen(b) - tocen(a) || String(b.datum || "").localeCompare(String(a.datum || "")) || stKljuc(b) - stKljuc(a); });
  var cakajo = isce ? [] : vsi.filter(function(e){ return !e.syncedAt; });
  if(cakajo.length) sk.push({ ime: "Čaka na prenos", listi: cakajo, caka: true });
  (isce ? vsi.slice(0, 200) : vsi.filter(function(e){ return e.syncedAt; }).slice(0, Math.max(0, 40 - cakajo.length))).forEach(function(e){
    if(!zadnja || zadnja.dan !== e.datum) sk.push(zadnja = { dan: e.datum, ime: danNaslov(e.datum), listi: [] });
    zadnja.listi.push(e);
  });
  return sk;
}
function vrstaLista(e, caka){
  var v = [esc(e.stevilka)];
  if(caka && e.datum !== todayISO()) v.push(fmtDateHuman(e.datum));
  if(!e.syncedAt){
    if(!caka) v.push('<span class="t-warn">Čaka na prenos</span>');
    if(e.stevilkaZasedena) v.push('<span class="t-bad">Številka je že zasedena</span>');
    else if(e.syncNapaka && e.syncNapaka !== "Ni povezave") v.push('<span class="t-bad">' + esc(e.syncNapaka) + '</span>');
  }
  if(e.vSporu) v.push('<span class="t-bad">Dve različici, reši v portalu</span>');
  if(jeZaklenjen(e)) v.push('<span class="t-ok">Potrjen</span>');
  return '<li><button type="button" class="list' + (e.id === editingId ? " ureja" : "") + '" data-view="' + esc(e.id) + '"><span class="l-ime">' + esc(e.strankaNaziv) + '</span>' +
    '<span class="l-kos">' + sKosi(e.skupajKosov) + '</span><span class="chev" aria-hidden="true">›</span><span class="l-sub">' + v.join(" · ") + '</span></button></li>';
}
var _risanDan = "";
/* tablica teče čez noč: »Danes« in naslednja številka morata zjutraj veljati za nov dan */
function novDan(){ if(session && _risanDan && _risanDan !== todayISO()){ vnosNaslov(); renderList(); } }
function renderList(){
  var el = $("seznam"), sk = skupineListov(); _risanDan = todayISO();
  el.innerHTML = sk.length
    ? sk.map(function(g){ return '<h3 class="skup">' + esc(g.ime) + '</h3><ul class="listi">' + g.listi.map(function(e){ return vrstaLista(e, g.caka); }).join("") + '</ul>'; }).join("")
    : '<p class="prazno">' + (searchMode ? "Ni zadetkov" : usklajenoKaj("p") || usklNapaka.p ? "Ni spremnih listov" : "Nalagam spremne liste …") + '</p>';
  el.querySelectorAll("[data-view]").forEach(function(b){ b.onclick = function(){ openSheet(b.getAttribute("data-view"), b); }; });
  risiNogo(); osveziPredogled();
}
function risiNogo(){
  $("noga").innerHTML = "Različica " + APP_VERZIJA + (novaRazlicica ? ' · <button type="button" class="link-btn" id="novaRazl">Nova različica ' + esc(novaRazlicica) + '</button>' : "");
  if(novaRazlicica) $("novaRazl").onclick = function(){ window.open("https://portal.smartclean.si/tablica/Pralnica-sync.apk?v=" + encodeURIComponent(novaRazlicica), "_system"); };
}
/* gumbi za iskanje: aktiven pokaže vrednost in ×, dotik ga počisti */
function risiIskanje(){
  function g(id, on, v, ime){ var b = $(id); b.classList.toggle("on", on); b.innerHTML = on ? "<span>" + esc(v) + "</span>" + IKO_X : ime; if(on) b.setAttribute("aria-label", ime + " " + v + ", počisti"); else b.removeAttribute("aria-label"); }
  var c = searchMode === "client" ? clientById(searchClientId) : null;
  g("isciSt", searchMode === "id", searchQuery, "Številka");
  g("isciDat", searchMode === "date", searchMode === "date" ? fmtDateHuman(searchDate) : "", "Datum");
  g("isciStr", searchMode === "client", c ? c.naziv : "", "Stranka");
  $("isciDatum").hidden = searchMode === "date";   // med iskanjem je na vrsti gumb (počisti)
}
function clearSearch(){ searchMode = ""; searchQuery = ""; searchDate = ""; searchClientId = ""; try{ $("isciDatum").value = ""; }catch(e){} risiIskanje(); renderList(); $("listiOvoj").scrollTop = 0; }
$("isciSt").onclick = function(){ if(searchMode === "id") clearSearch(); else openSearchKeypad(this); };
$("isciStr").onclick = function(){ if(searchMode === "client") clearSearch(); else openClientPicker("search", this); };
$("isciDat").onclick = function(){ if(searchMode === "date") clearSearch(); };
$("isciDatum").onclick = function(){ try{ if(this.showPicker) this.showPicker(); }catch(_){} };
$("isciDatum").onchange = function(){ if(this.value){ searchMode = "date"; searchDate = this.value; searchQuery = ""; risiIskanje(); renderList(); $("listiOvoj").scrollTop = 0; } };

/* ══════════ DOKUMENT (enak kot v portalu) ══════════
   Natisnjen / shranjen spremni list je oblikovno enak tistemu iz portala:
   logotip (Playfair) enkrat na vrhu, Archivo, ista razporeditev. Pisave so
   vgrajene, zato dokument deluje tudi brez povezave (tablica na WiFi tiskalnika). */
var DOK_CSS = "@page{size:A4;margin:0}" +
  "*{box-sizing:border-box}html{background:#e9edeb}" +
  "body{margin:0;background:#e9edeb;color:#0a0a0a;font-family:'Archivo',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
  ".a4{position:relative;padding:12mm 12mm 14mm;color:#0a0a0a;background:#fff;min-height:297mm;break-after:page}" +
  ".a4:last-child{break-after:auto}.a4+.a4{margin-top:14px}" +
  "@media print{html,body{background:#fff}.a4{width:210mm;min-height:0}.a4+.a4{margin-top:0}}" +   // Safari brez širine stran poveča
  ".sc-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:18px;padding-bottom:14px;border-bottom:1.5px solid #0a0a0a}" +
  ".sc-wm{font-family:'Playfair Display',serif;font-weight:700;letter-spacing:-.03em;line-height:.9;font-size:32px;color:#0d1f17;white-space:nowrap}" +
  ".sc-wm span{color:#1a6644}" +
  ".sc-biz{font-size:9px;line-height:1.6;text-align:right;color:#666;white-space:nowrap;font-weight:500}" +
  ".sc-box{border:1px solid #dcdcdc;border-radius:9px;padding:10px 14px;margin-bottom:10px}" +
  ".sc-num{font-size:13px;font-weight:700;display:flex;justify-content:space-between;align-items:baseline;gap:12px}" +
  ".sc-num b{font-variant-numeric:tabular-nums;letter-spacing:.01em}" +
  ".sc-client{display:flex;justify-content:space-between;gap:14px}.sc-client .cl{min-width:0;font-size:11px;line-height:14px;color:#666}" +
  ".sc-client .sc-oz,.sc-sign{font-size:10px;line-height:12px;color:#666}" +
  ".sc-client .cname{margin-top:3px;font-size:13px;line-height:16px;font-weight:700;color:#0a0a0a}" +
  ".sc-client .sc-addr{margin-top:3px}.sc-client .sc-dates{margin-top:8px}" +
  ".sc-sign{flex:0 0 72mm;min-height:19mm;border-left:1px solid #dcdcdc;padding-left:14px}" +
  "table.sc-table{width:100%;border-collapse:collapse;font-size:12px;margin-top:18px}" +
  "table.sc-table th{color:#0a0a0a;font-weight:700;font-size:11px;line-height:12px;padding:0 8px 7px;text-align:right;border-bottom:1.5px solid #0a0a0a}" +
  "table.sc-table th.l{text-align:left}" +
  "table.sc-table td{border-bottom:1px solid #ececec;padding:5px 8px;height:15px;font-variant-numeric:tabular-nums}" +
  "table.sc-table td.an{color:#0a0a0a;font-weight:600;text-align:left}" +
  "table.sc-table td.qty{text-align:right;font-weight:700;white-space:nowrap;color:#0a0a0a}" +
  "table.sc-table tr.sk td,table.sc-table tr.sk2 td{border-bottom:none;font-weight:700}table.sc-table tr.sk td{border-top:2px solid #0a0a0a;padding-top:8px}table.sc-table tr.sk2 td{padding-top:2px}" +
  ".sc-nad{margin-bottom:10px;font-size:11px;line-height:1.2;font-weight:600;color:#666}.sc-nad+table.sc-table{margin-top:0}" +
  ".sc-note{margin-top:10px;padding:8px 12px;border:1px solid #ddd;border-radius:8px;font-size:12px;white-space:pre-wrap}";
function dokGlavaHtml(){ return '<div class="sc-head"><div class="sc-wm">Smart<span>Clean</span></div><div class="sc-biz">' + DOK_BIZ.map(esc).join("<br>") + '</div></div>'; }
function dokHtml(naslov, telesa){
  /* swap (ne block): tablica natisne/shrani ob »onPageFinished« — če bi pisava zamujala,
     bi bil z »block« tekst neviden; tako je v najslabšem primeru v nadomestni pisavi. */
  var pisave = (($("pisave") || {}).textContent || "").replace(/font-display:block/g, "font-display:swap");
  return '<!DOCTYPE html><html lang="sl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + esc(naslov) + '</title><style>' + pisave + DOK_CSS + '</style></head><body>' +
    telesa.map(function(t){ return '<div class="a4">' + dokGlavaHtml() + t + '</div>'; }).join("") + '</body></html>';
}
function vsotaKosov(post){ return (post || []).reduce(function(v, p){ return v + (Number(p.kosov) || 0); }, 0); }
function listTelo(e){
  var naziv = e.strankaPodjetje || e.strankaNaziv || "—";
  var nazivSek = (e.strankaPodjetje && e.strankaNaziv && e.strankaNaziv !== e.strankaPodjetje) ? e.strankaNaziv : "";
  var post = e.postavke || [];
  var vr = post.map(function(p){ return '<tr><td class="an">' + esc(p.naziv) + '</td><td class="qty">' + stevilo(p.kosov) + '</td></tr>'; }), rows = "";
  var izdal = e.izdal ? " &nbsp;·&nbsp; Izdal: " + esc(e.izdal) : "";
  var prevoz = " &nbsp;·&nbsp; " + (e.prevoz === "izredni" ? "Izredni prevoz" : "Redni prevoz");
  var imaKg = e.kg !== "" && e.kg != null && Number(e.kg) > 0;
  if(post.length) rows += '<tr class="sk"><td class="an">Skupaj</td><td class="qty">' + stevilo(vsotaKosov(post)) + '</td></tr>';
  if(imaKg) rows += '<tr class="' + (post.length ? "sk2" : "sk") + '"><td class="an">Teža perila</td><td class="qty">' + tezaFmt(e.kg) + '</td></tr>';
  var opomba = e.opombaStranka ? '<div class="sc-note"><b>Opomba:</b> ' + esc(e.opombaStranka) + '</div>' : "";   // interna opomba se NE tiska
  var glavaT = '<table class="sc-table"><thead><tr><th class="l">Naziv artikla</th><th>Kosov</th></tr></thead><tbody>', prej = "";
  /* Kar ne gre na A4, se nadaljuje na naslednjem listu, z oznako in glavo tabele; zadnji dve vrstici ostaneta pri vsoti (kot v portalu).
     Višine v px: vrstica 25, vsoti 49, pod glavo tabele je na prvi strani 710, na nadaljevanju 980. */
  var dno = 49 + (opomba ? 28 + 14 * String(e.opombaStranka).split("\n").reduce(function(n, v){ return n + Math.max(1, Math.ceil(v.length / 95)); }, 0) : 0), prostor = 710;
  while(vr.length > 2 && vr.length * 25 + dno > prostor){
    prej += glavaT + vr.splice(0, Math.min(Math.floor(prostor / 25), vr.length - 2)).join("") + '</tbody></table></div><div class="a4"><div class="sc-nad">Spremni list ' + esc(e.stevilka) + ' — nadaljevanje</div>';
    prostor = 980;
  }
  rows = (post.length ? vr.join("") : '<tr><td class="an" colspan="2" style="color:#888">Ni postavk</td></tr>') + rows;
  return '<div class="sc-box sc-num"><span>Št. spremnega lista: <b>' + esc(e.stevilka) + '</b></span></div>' +
    '<div class="sc-box sc-client"><div class="cl"><div class="sc-oz">Naročnik storitve</div><div class="cname">' + esc(naziv) + '</div>' +
    [nazivSek, e.strankaNaslov].filter(Boolean).map(function(v){ return '<div class="sc-addr">' + esc(v) + '</div>'; }).join("") +
    '<div class="sc-dates">Oddaja: ' + fmtDateHuman(e.datum) + izdal + prevoz + '</div></div><div class="sc-sign">Podpis</div></div>' +
    prej + glavaT + rows + '</tbody></table>' + opomba;
}
function dokZaListe(arr, izvodov){
  var t = []; arr.forEach(function(e){ for(var i = 0; i < izvodov; i++) t.push(listTelo(e)); });
  return dokHtml(arr.length === 1 ? "Spremni list " + arr[0].stevilka : "Spremni listi", t);
}

/* predogled = točno dokument, ki se natisne (iframe) */
function openSheet(id, izvor){
  var e = entryById(id); if(!e || cakaPostavke(e)) return;
  previewId = id; if(!_okna.oknoPredogled) $("pdEna").checked = false;
  $("pdT").textContent = "Spremni list " + e.stevilka; pdGumbi(e); _pdKljuc = pdfKljuc(e, 1);
  var okvir = $("pdOkvir");
  okvir.innerHTML = "";
  var ifr = document.createElement("iframe");
  ifr.setAttribute("title", "Predogled spremnega lista"); ifr.setAttribute("tabindex", "-1");
  ifr.style.width = "794px"; ifr.style.height = "1123px";
  okvir.appendChild(ifr);
  /* povečava: dotik predogleda ali gumb z lupo — list v dvojni velikosti (največ naravni), premik s prstom */
  var pokrov = document.createElement("div"); pokrov.className = "pred-pokrov"; okvir.appendChild(pokrov);
  _pdZoom = false; $("pdZoom").classList.remove("on"); okvir.classList.remove("povecano"); okvir.scrollTop = 0; okvir.scrollLeft = 0;
  function prilagodi(){
    var w = okvir.clientWidth || 360, s = Math.min(1, w / 794), smisel = s < .8;
    $("pdZoom").hidden = !smisel; pokrov.hidden = !smisel; if(!smisel && _pdZoom){ pdPovecaj(false); return; }
    if(_pdZoom) s = Math.min(1, Math.max(s * 2, s));
    var h = 1123; try{ h = Math.max(1123, ifr.contentDocument.documentElement.scrollHeight); }catch(_){}
    ifr.style.height = h + "px"; ifr.style.transform = "scale(" + s + ")";
    pokrov.style.width = Math.ceil(794 * s) + "px"; pokrov.style.height = Math.ceil(h * s) + "px";
    var telo = okvir.parentElement, odmik = parseFloat(getComputedStyle(telo).paddingTop) * 2;
    okvir.style.height = (_pdZoom ? Math.min(Math.ceil(h * s), Math.max(240, telo.clientHeight - odmik)) : Math.ceil(h * s)) + "px";
  }
  pokrov.onclick = function(){ pdPovecaj(!_pdZoom); };
  ifr.onload = function(){ prilagodi(); try{ ifr.contentDocument.fonts.ready.then(prilagodi); }catch(_){} };
  ifr.srcdoc = dokZaListe([e], 1);
  pripraviPdf(e);
  odpriOkno("oknoPredogled", izvor);
  requestAnimationFrame(prilagodi);
  _pdPrilagodi = prilagodi;
}
function pdGumbi(e){
  $("pdIzbrisi").hidden = vPortalu(e); $("pdUredi").hidden = jeZaklenjen(e); $("pdNova").hidden = !e.stevilkaZasedena || !!e.syncedAt;
}
/* list se je medtem spremenil (portal, druga naprava): odprti predogled kaže isto, kar se natisne */
function osveziPredogled(){
  var o = _okna.oknoPredogled, e = entryById(previewId); if(!o || o.zapiram) return;
  if(!e){ zapriOkno("oknoPredogled"); return; }
  pdGumbi(e); if(!e.osveziIzPortala && pdfKljuc(e, 1) !== _pdKljuc) openSheet(previewId);
}
var _pdPrilagodi = null, _pdZoom = false, _pdKljuc = "";
function pdPovecaj(da){
  var okvir = $("pdOkvir"); if(!okvir.firstChild || !_pdPrilagodi) return;
  var rx = okvir.scrollLeft / Math.max(1, okvir.scrollWidth), ry = okvir.scrollTop / Math.max(1, okvir.scrollHeight);
  _pdZoom = !!da; okvir.classList.toggle("povecano", _pdZoom); $("pdZoom").classList.toggle("on", _pdZoom);
  $("pdZoom").setAttribute("aria-label", _pdZoom ? "Pomanjšaj predogled" : "Povečaj predogled");
  _pdPrilagodi();
  if(_pdZoom){ okvir.scrollLeft = rx * okvir.scrollWidth; okvir.scrollTop = ry * okvir.scrollHeight; } else { okvir.scrollTop = 0; okvir.scrollLeft = 0; }
}
$("pdZoom").onclick = function(){ pdPovecaj(!_pdZoom); };
window.addEventListener("resize", function(){ if(_pdPrilagodi && _okna.oknoPredogled && $("pdOkvir").firstChild) _pdPrilagodi(); });   // obračanje telefona
obZaprtju.oknoPredogled = function(){ _pdPrilagodi = null; setTimeout(function(){ if(!_okna.oknoPredogled) $("pdOkvir").innerHTML = ""; }, 900); };
$("pdTisk").onclick = function(){ var e = entryById(previewId); if(e && !cakaPostavke(e)) printLists([e], $("pdEna").checked); };
$("pdUredi").onclick = function(){ var id = previewId; zapriOkno("oknoPredogled"); startEdit(id); };
$("pdIzbrisi").onclick = function(){ delEntry(previewId); };
$("pdNova").onclick = function(){ novaStevilka(previewId); };

/* iPhone / iPad, aplikacija na začetnem zaslonu: iOS tam window.print() prezre (preverjeno v
   simulatorju iOS 27 — ni dialoga, tudi takoj ob dotiku). Natisne se prek menija Deli: pravi PDF
   (ista koda kot portal: ../pdfgen.js + ../spremni-pdf.js) → navigator.share → »Natisni«.
   PDF se pripravi vnaprej (shranjen list, predogled), ker iOS meni Deli odpre le neposredno ob dotiku. */
function jeIosSam(){
  var ua = navigator.userAgent || "";
  var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var sam = navigator.standalone === true || !!(window.matchMedia && matchMedia("(display-mode: standalone)").matches);
  return ios && sam && VARIANTA === "splet" && !!navigator.share;
}
function naloziSkript(pot){
  return new Promise(function(res, rej){ var sc = document.createElement("script"); sc.src = pot; sc.onload = res; sc.onerror = function(){ rej(new Error(pot + " se ni naložil")); }; document.head.appendChild(sc); });
}
var _pdfMod = null;
function naloziPdf(){
  if(window.PDFDoc && window.SpremniPdf) return Promise.resolve();
  if(!_pdfMod){
    _pdfMod = (window.PDFDoc ? Promise.resolve() : naloziSkript("../pdfgen.js"))
      .then(function(){ return window.SpremniPdf ? null : naloziSkript("../spremni-pdf.js"); })
      .then(function(){ if(!window.PDFDoc || !window.SpremniPdf) throw new Error("PDF modula nista na voljo"); window.SpremniPdf.BIZ = DOK_BIZ; });
    _pdfMod.catch(function(){ _pdfMod = null; });
  }
  return _pdfMod;
}
function pdfPodatki(e){
  return {
    stevilka: e.stevilka,
    naziv: e.strankaPodjetje || e.strankaNaziv || "—",
    nazivSek: (e.strankaPodjetje && e.strankaNaziv && e.strankaNaziv !== e.strankaPodjetje) ? e.strankaNaziv : "",
    oddaja: "Oddaja: " + fmtDateHuman(e.datum) + (e.izdal ? "  ·  Izdal: " + e.izdal : "") + "  ·  " + (e.prevoz === "izredni" ? "Izredni prevoz" : "Redni prevoz"),
    postavke: (e.postavke || []).map(function(p){ return { naziv: p.naziv, kosov: stevilo(p.kosov) }; }),
    naslov: e.strankaNaslov || "",
    skupaj: (e.postavke || []).length ? stevilo(vsotaKosov(e.postavke)) : "",
    kg: (e.kg !== "" && e.kg != null && Number(e.kg) > 0) ? tezaFmt(e.kg) : "",
    opomba: e.opombaStranka || "",   /* interna opomba se NE tiska */
  };
}
/* PDF enega lista v 1 ali 2 izvodih (vsak izvod svoja stran), kot natisne tablica */
var _pdfListi = {};
/* ključ = vsebina dokumenta (številka, stranka, postavke …) + izvodi — po »Nova št.« ali popravku nov PDF */
function pdfKljuc(e, izv){ return izv + "|" + JSON.stringify(pdfPodatki(e)); }
function pripraviPdf(e){
  if(!e || !jeIosSam() || pdfPlugin()) return;
  [1, 2].forEach(function(izv){
    var k = pdfKljuc(e, izv);
    if(_pdfListi[k] && !_pdfListi[k].err) return;   /* neuspela izdelava se ob naslednjem dotiku ponovi */
    var c = _pdfListi[k] = { file: null, err: null };
    naloziPdf().then(function(){
      var doc = new PDFDoc();
      for(var i = 0; i < izv; i++){ doc.addPage(); window.SpremniPdf.stran(doc, pdfPodatki(e)); }
      c.file = new File([doc.build()], "spremni_list_" + pdfName(e).replace(/\.pdf$/, "") + (izv > 1 ? "_2x" : "") + ".pdf", { type: "application/pdf" });
    }).catch(function(er){ c.err = er; });
  });
}
function deliPdfList(e, izv){
  var c = _pdfListi[pdfKljuc(e, izv)];
  if(!c){ pripraviPdf(e); toast("PDF se pripravlja. Tapni še enkrat."); return; }
  if(!c.file){
    if(c.err) pripraviPdf(e);
    toast("PDF se pripravlja. Tapni še enkrat."); return;
  }
  if(navigator.canShare && !navigator.canShare({ files: [c.file] })){ toast("Tiskanje na tej napravi ni mogoče"); return; }
  navigator.share({ files: [c.file], title: "Spremni list " + e.stevilka }).catch(function(er){ if(er && er.name !== "AbortError") toast("Tiskanje ni uspelo"); });
}
/* iPhone na začetnem zaslonu: moduli za PDF vnaprej (v ozadju) */
if(jeIosSam()){
  setTimeout(function(){ naloziPdf().catch(function(){}); }, 2500);
}
function pdfPlugin(){ try{ if(window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.PralnicaPrint) return Capacitor.Plugins.PralnicaPrint; }catch(e){} return null; }
function printLists(arr, enIzvod){
  if(!arr || !arr.length) return;
  var html = dokZaListe(arr, enIzvod ? 1 : 2);
  var P = pdfPlugin();
  if(P){
    if(tiskDvojno(html)) return;
    P.print({ html: html, jobName: "Spremni list " + arr[0].stevilka }).catch(function(){ _tiskamDo = 0; toast("Tiskanje ni uspelo."); }); return;
  }
  if(jeIosSam() && arr.length === 1){ deliPdfList(arr[0], enIzvod ? 1 : 2); return; }
  if(jeMobilna()){ natisniVGlavnem(html); return; }
  natisniPrekIframe(html);
}
/* Telefon / tablica v brskalniku: iz iframe-a natisne prav le računalnik — Safari na iPhonu
   in Chrome na Androidu natisneta aplikacijo za njim ali prazno stran. Zato gre dokument v
   skrito plast glavnega okna (shadow DOM, slog aplikacije nanj ne vpliva) in natisne se
   glavno okno; pri tisku je vidna samo plast (app.css → html.sc-tisk-on). Plast ostane do
   naslednjega tiska (največ 10 min): Android lahko predogled tiska izriše še enkrat. */
function jeMobilna(){
  var ua = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);   /* iPad se predstavi kot Mac */
}
var _tiskPlast = null, _tiskUra = null;
function tiskPlastOdstrani(){
  document.documentElement.classList.remove("sc-tisk-on");
  if(_tiskPlast){ [_tiskPlast.host, _tiskPlast.slog].forEach(function(n){ if(n && n.parentNode) n.parentNode.removeChild(n); }); }
  _tiskPlast = null; if(_tiskUra){ clearTimeout(_tiskUra); _tiskUra = null; }
}
var _tiskamDo = 0, _tiskamKaj = "";
/* dvojni dotik na »Natisni« istega lista ne pošlje dvakrat; drug list (ali drugo število izvodov) gre takoj */
function tiskDvojno(kaj){ if(kaj === _tiskamKaj && Date.now() < _tiskamDo) return true; _tiskamKaj = kaj; _tiskamDo = Date.now() + 3500; return false; }
function natisniVGlavnem(doc){
  if(tiskDvojno(doc)) return;
  tiskPlastOdstrani();
  try{
    var d = new DOMParser().parseFromString(doc, "text/html");
    var css = Array.prototype.map.call(d.querySelectorAll("style"), function(s){ return s.textContent; }).join("\n");
    var glob = [];
    /* @font-face in @page v shadow DOM ne delujeta → v glavni dokument */
    css = css.replace(/@font-face\s*\{[^}]*\}/g, function(m){ glob.push(m); return ""; })
      .replace(/@page\s*\{[^}]*\}/g, function(m){ glob.push(m); return ""; })
      .replace(/(^|[\s,{}>+~(])(html|body)(?=[\s,{.:#\[>+~)])/g, "$1.dok-$2");
    var slog = document.createElement("style"); slog.id = "sc-tisk-slog"; slog.textContent = glob.join("\n");
    document.head.appendChild(slog);
    var host = document.createElement("div"); host.id = "sc-tisk"; host.setAttribute("aria-hidden", "true");
    host.attachShadow({ mode: "open" }).innerHTML = "<style>:host{all:initial;display:block}" + css + "</style><div class=\"dok-html\"><div class=\"dok-body\">" + d.body.innerHTML + "</div></div>";
    document.body.appendChild(host);
    document.documentElement.classList.add("sc-tisk-on");
    _tiskPlast = { host: host, slog: slog };
    _tiskUra = setTimeout(tiskPlastOdstrani, 600000);
    /* po tisku plast ostane še minuto (Android lahko predogled izriše znova), ne 10 min */
    window.addEventListener("afterprint", function po(){ window.removeEventListener("afterprint", po); if(_tiskUra){ clearTimeout(_tiskUra); _tiskUra = setTimeout(tiskPlastOdstrani, 60000); } });
  }catch(e){ tiskPlastOdstrani(); natisniPrekIframe(doc); return; }
  /* pisave (logotip) naložene pred tiskom — nikoli nadomestna pisava */
  var f = document.fonts, t = "SmartClean AaČčŠšŽž0123", pis = Promise.resolve();
  try{ if(f && f.load) pis = Promise.all([f.load("400 12px Archivo", t), f.load("700 12px Archivo", t), f.load("700 32px \"Playfair Display\"", t)]); }catch(_){}
  var tiskaj = function(){ try{ window.print(); }catch(e){ toast("Tiskanje ni uspelo."); } };
  Promise.race([pis, new Promise(function(r){ setTimeout(r, 3000); })]).then(tiskaj, tiskaj);
}
/* Brskalnik: natisni čist dokument prek skritega iframe-a (na iOS je »visibility« trik tiskal prazno). */
function natisniPrekIframe(doc){
  var old = $("printFrame"); if(old && old.parentNode) old.parentNode.removeChild(old);
  var ifr = document.createElement("iframe");
  ifr.id = "printFrame"; ifr.setAttribute("aria-hidden", "true");
  ifr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(ifr);
  var klican = false;   // natisni samo enkrat
  function natisni(){
    if(klican) return; klican = true;
    var w = ifr.contentWindow;
    var pisave = Promise.resolve();
    try{ pisave = w.document.fonts.ready; }catch(_){}
    Promise.race([pisave, new Promise(function(r){ setTimeout(r, 1500); })]).then(function(){
      try{ w.focus(); w.print(); }catch(e){ try{ window.print(); }catch(_){} }
      setTimeout(function(){ if(ifr.parentNode) ifr.parentNode.removeChild(ifr); }, 60000);
    });
  }
  ifr.onload = natisni;
  ifr.srcdoc = doc;
  setTimeout(natisni, 2500);
}

/* PDF v Datoteke (samo tablica): Documents/Pralnica/Arhiv (vsaka shranitev) in Sinhro (zadnja različica) */
var ARHIV = "Documents/Pralnica/Arhiv/", SINHRO = "Documents/Pralnica/Sinhro/";
function pdfName(e){ return String(e.stevilka).replace(/[\/\\:]+/g, "-") + ".pdf"; }
async function ensurePdfPerm(){ var P = pdfPlugin(); if(!P) return false;
  try{ var r = await P.checkPermission(); pdfPermOK = !!(r && r.granted); }catch(e){ pdfPermOK = false; } return pdfPermOK; }
async function savePdfs(e){
  var P = pdfPlugin(); if(!P) return;
  if(!pdfPermOK){ await ensurePdfPerm(); if(!pdfPermOK) return; }
  var html = dokZaListe([e], 1), ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  try{ await P.savePdf({ html: html, relPath: ARHIV + pdfName(e).replace(/\.pdf$/, "") + " (" + ts + ").pdf" }); }catch(err){}
  try{ await P.savePdf({ html: html, relPath: SINHRO + pdfName(e) }); e.pdfSaved = true; await saveEntries(); }catch(err){}
}
async function deleteSyncPdf(e){ var P = pdfPlugin(); if(!P || !e.pdfSaved) return; try{ await P.deleteFile({ relPath: SINHRO + pdfName(e) }); }catch(err){} }

/* ══════════ PRIJAVA ══════════
   Splet (portal.smartclean.si/mobile): ISTA prijava kot portal — ista seja v brskalniku
   (supabase-js, isti ključ kot portal). Kdor je prijavljen v portal, je prijavljen tudi
   tukaj; prijava tukaj prijavi tudi portal. Brez profilov, kode in samodejne odjave.
   Tablica: naprava ostane prijavljena z zadnjim uporabnikom, tudi po ponovnem zagonu.
   Geslo samo prvič na tej tablici; koda (PIN, nastavi se v portalu) le ob menjavi
   uporabnika (»Zamenjaj«). Prej je aplikacija po 15 minutah mirovanja sama odjavila —
   zato je enkrat zahtevala kodo, drugič geslo.
   Dostop imajo računi, ki jih baza spusti do spremnih listov (osebje, super admin,
   lastnik) in naprave. */
var SPLET = !jeNativno();
var aktivniEmail = "";
var SPLET_PROFIL_KEY = "pralnica:splet_profil";
var NI_DOSTOPA = "Ta račun nima dostopa do spremnih listov";
function pokaziPrijavo(){
  $("app").hidden = true; $("prijava").hidden = false;
  if($("toast").classList.contains("z-akcijo")) $("toast").classList.remove("show");   /* »Razveljavi« velja le za vnos osebe, ki je bila prijavljena */
}
function manjGibanja(){ return oknoMirno(); }
/* svila na naslovnici: ista koda kot v portalu (vstavi zgradi.py iz portal.js) */
/*{{SVILA}}*/

/* ── splet: seja portala ── */
var sbAvt = null;
function avtKlient(){
  if(!sbAvt){ try{ if(window.supabase && window.supabase.createClient) sbAvt = window.supabase.createClient(settings.portalUrl, settings.portalKey); }catch(e){ sbAvt = null; } }
  return sbAvt;
}
function izSeje(s){ return s ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: (s.expires_at ? s.expires_at * 1000 : Date.now() + 3600000) - 60000 } : null; }
/* shranjena seja portala (za vstop brez omrežja) */
function shranjenaSeja(){
  try{ var ref = new URL(settings.portalUrl).hostname.split(".")[0]; var v = JSON.parse(localStorage.getItem("sb-" + ref + "-auth-token") || "null"); return v && v.user ? v : null; }catch(e){ return null; }
}
function jeOmrezna(err){ var m = String((err && (err.message || err.name)) || err || ""); return /fetch|network|retryable|ni povezave|load failed/i.test(m); }
async function spletnaSeja(sila){
  var c = avtKlient(); if(!c) throw new Error("ni povezave");
  var r;
  try{ r = await zRokom(sila ? c.auth.refreshSession() : c.auth.getSession(), 20000); }catch(e){ throw new Error("ni povezave"); }
  var s = r && r.data && r.data.session;
  /* po neuspeli osvežitvi žetona knjižnica približno minuto trdi, da seje ni — a jo še hrani: to je izpad povezave, ne odjava */
  if(!s && ((r && r.error && jeOmrezna(r.error)) || shranjenaSeja())) throw new Error("ni povezave");
  return s || null;
}
var _prijavaNazaj = null;   // »Nazaj« s ponovne prijave (prijavaZnova)
function prikaziSpletnoPrijavo(msg, email){
  _prijavaNazaj = null;
  if(session) odloziPopravek();
  session = null; zapriVsaOkna(); pokaziPrijavo();
  $("profili").hidden = true; $("prijavaObr").hidden = false; $("acctBack").hidden = true;
  acctNapaka(msg); $("acctPass").value = "";
  if(email) $("acctEmail").value = email;
}
/* vstop lahko sprožita zagon in obrazec hkrati: velja le zadnji (počasnejši starejši
   ga ne sme povoziti, npr. z »Ni povezave« čez že prijavljeno sejo) */
var _spletVstopGen = 0;
async function spletVstop(){
  var gen = ++_spletVstopGen, star = function(){ return gen !== _spletVstopGen; };
  var pp = await dbJson(SPLET_PROFIL_KEY, null);
  try{
    var prof;
    try{ prof = await portalProfil(); }
    catch(e1){
      /* zavrnjen (potekel) žeton: enkrat osveži sejo in poskusi znova — šele nato odjava */
      if(!(e1 && e1.neveljavna)) throw e1;
      var s2 = null;
      try{ s2 = await spletnaSeja(true); }catch(_){ throw new Error("ni povezave"); }
      if(!s2) throw e1;
      if(star()) return;
      portalAuth = izSeje(s2);
      prof = await portalProfil();
    }
    if(star()) return;
    if(!prof.dostop){ prikaziSpletnoPrijavo(NI_DOSTOPA, prof.email); return; }
    pp = { uid: prof.id, email: prof.email, name: prof.full_name || prof.email, dostop: true };
    await dbWrite(SPLET_PROFIL_KEY, JSON.stringify(pp));
  }catch(e){
    if(star()) return;
    /* brez omrežja: vstop z zadnjimi znanimi podatki istega računa, sinhronizacija dohiti */
    var ss = shranjenaSeja();
    if(jeOmrezna(e) && pp && pp.dostop && ss && ss.user.id === pp.uid){}
    else if(jeOmrezna(e)){ prikaziSpletnoPrijavo("Ni povezave z internetom"); return; }
    else {
      /* seje strežnik ne pozna več (potekla/preklicana) → pozabi jo, sicer bi obstala tudi v portalu */
      try{ await zRokom(avtKlient().auth.signOut({ scope: "local" }), 5000); }catch(_){}
      prikaziSpletnoPrijavo("Prijava je potekla ali je bila preklicana"); return;
    }
  }
  if(star()) return;
  aktivniEmail = pp.email;
  doLogin({ name: pp.name });
  try{ zaziviRealtime(); }catch(e){}
  polnaSinh();
}
/* različica, ki teče (app.html jo primerja z objavljeno), in varen trenutek za osvežitev */
window.__scVerzija = APP_VERZIJA;
window.__scVarno = function(){
  var a = document.activeElement;
  if(a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) return false;
  if(odprtaOkna.length || $("pinOkno")) return false;
  if(session && (editingId || Object.keys(draftQty).some(function(k){ return draftQty[k] > 0; }))) return false;
  return true;
};
async function spletZacni(){
  $("zamenjajBtn").textContent = "Portal"; $("zamenjajBtn").setAttribute("aria-label", "Nazaj v portal");
  /* stari profili spletne aplikacije (z lastnimi žetoni) niso več potrebni — ne hrani jih */
  try{ localStorage.removeItem(PROFILES_KEY); localStorage.removeItem(PORTAL_AUTH_KEY); }catch(e){}
  savedProfs = [];
  var c = avtKlient();
  if(!c){ prikaziSpletnoPrijavo("Povezava s portalom ni na voljo"); return; }
  c.auth.onAuthStateChange(function(ev, s){
    if(ev === "SIGNED_OUT"){
      portalAuth = null; try{ risiSyncGumb(); }catch(e){}
      if(session) setTimeout(function(){ prikaziSpletnoPrijavo("Odjavljeni ste iz portala"); }, 0);
      return;
    }
    if(s && s.access_token){ portalAuth = izSeje(s); try{ realtimeAuth(); }catch(e){} }
  });
  var s = null;
  try{ s = await spletnaSeja(false); }
  catch(e){ var ss = shranjenaSeja(); if(ss) s = ss; }   // brez omrežja: shranjena seja portala
  if(!s){ prikaziSpletnoPrijavo(""); return; }
  portalAuth = izSeje(s);
  await spletVstop();
}

/* ── tablica: profili na napravi ── */
function showAccountLogin(msg, email){
  if(SPLET){ prikaziSpletnoPrijavo(msg, email); return; }
  _prijavaNazaj = null; session = null; zapriVsaOkna(); pokaziPrijavo();
  $("profili").hidden = true; $("prijavaObr").hidden = false;
  acctNapaka(msg); $("acctPass").value = "";
  if(email){ $("acctEmail").value = email; setTimeout(function(){ if(!$("prijavaObr").hidden) $("acctPass").focus(); }, 60); }
  $("acctBack").hidden = !savedProfs.length;
}
function zacetnice(ime){
  var d = String(ime || "").trim().split(/\s+/).filter(Boolean);
  return ((d[0] || "?").charAt(0) + (d.length > 1 ? d[d.length - 1].charAt(0) : "")).toUpperCase();
}
function avatarHtml(p){
  if(p && p.avatar && /^https:\/\//.test(p.avatar)) return '<span class="pp-av" style="background-image:url(\'' + encodeURI(p.avatar).replace(/'/g, "%27") + '\')"></span>';
  return '<span class="pp-av av-ini" aria-hidden="true">' + esc(zacetnice(p && (p.name || p.email))) + '</span>';
}
/* vzorec naslovnice po osebi (kot naslovnica() v portalu) */
function zgoscek(s){ var h = 2166136261; s = String(s || ""); for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function vzorec(seme){
  var h = zgoscek(seme), h2 = zgoscek(h + ":" + seme);
  return "--p1:" + (6 + h % 52) + "% " + (4 + (h >>> 7) % 46) + "%;--p2:" + (44 + (h >>> 13) % 52) + "% " + (50 + (h >>> 19) % 48) + "%" +
    ";--r1:" + (48 + h2 % 40) + "% " + (62 + (h2 >>> 6) % 50) + "%;--r2:" + (56 + (h2 >>> 12) % 44) + "% " + (70 + (h2 >>> 18) % 40) + "%";
}
function prikaziProfile(msg){
  if(SPLET){ prikaziSpletnoPrijavo(msg || ""); return; }
  if(!savedProfs.length){ showAccountLogin(msg || ""); return; }
  session = null; zapriVsaOkna(); pokaziPrijavo();
  $("prijavaObr").hidden = true; $("profili").hidden = false;
  $("ppMsg").textContent = msg || "";
  var urejeni = savedProfs.slice().sort(function(a, b){ return String(a.name || a.email).localeCompare(String(b.name || b.email), "sl"); });
  $("ppGrid").innerHTML = urejeni.map(function(p){
    return '<div class="pp-tile-wrap"><button type="button" class="pp-tile" style="' + vzorec(p.uid || p.email) + '" data-em="' + esc(p.email) + '">' + avatarHtml(p) + '<span class="pp-nm">' + esc(p.name || p.email) + '</span></button>' +
      '<button type="button" class="pp-tile-x" data-pozabi="' + esc(p.email) + '" aria-label="Odstrani profil">' + IKO_X + '</button></div>';
  }).join("") + '<div class="pp-tile-wrap"><button type="button" class="pp-tile" style="' + vzorec("drug-uporabnik") + '" id="ppDodaj"><span class="pp-av pp-plus"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span><span class="pp-nm">Drug uporabnik</span></button></div>';
  $("ppGrid").querySelectorAll("[data-em]").forEach(function(b){ b.onclick = function(){ izberiProfil(b.getAttribute("data-em"), b); }; });
  $("ppGrid").querySelectorAll("[data-pozabi]").forEach(function(b){ b.onclick = function(ev){ ev.stopPropagation(); pozabiProfil(b.getAttribute("data-pozabi"), b); }; });
  $("ppDodaj").onclick = function(){ showAccountLogin(""); setTimeout(function(){ $("acctEmail").focus(); }, 50); };
}
function pozabiProfil(em, izvor){
  var p = savedProfs.find(function(x){ return x.email === em; }); if(!p) return;
  askConfirm("Odstrani profil?", p.name || p.email, "Odstrani", async function(){
    savedProfs = savedProfs.filter(function(x){ return x.email !== em; }); await saveProfs(); prikaziProfile();
  }, true, "Prekliči", izvor);
}
/* Po vsaki osvežitvi žetona ga zapiši tudi v profil — sicer bi profil hranil že porabljen
   žeton in bi ga Supabase ob naslednjem vstopu zavrnil (prijava z geslom znova). */
async function posodobiProfilZeton(){
  if(SPLET || !portalAuth || !portalAuth.refresh_token) return;
  var em = portalAuth.email || aktivniEmail, p = savedProfs.find(function(x){ return x.email === em; });
  if(p && p.refresh_token !== portalAuth.refresh_token){ p.refresh_token = portalAuth.refresh_token; await saveProfs(); }
}
async function portalProfil(){
  var ur, kdo = portalAuth.email;
  try{ ur = await fetchT(settings.portalUrl + "/auth/v1/user", { headers: { apikey: settings.portalKey, Authorization: "Bearer " + portalAuth.access_token } }, 12000); }
  catch(e){ throw new Error("ni povezave"); }
  var u = await zRokom(ur.json(), 12000).catch(function(){ return {}; });
  if(!ur.ok){
    /* le 401/403 pomeni neveljavno sejo; 5xx/429 je prehodna napaka (prej: odjava iz aplikacije IN portala) */
    var neveljavna = ur.status === 401 || ur.status === 403;
    var er = new Error(neveljavna ? "seja ni veljavna" : "ni povezave"); er.neveljavna = neveljavna; throw er;
  }
  var out = { id: u.id, email: u.email || "", full_name: "", avatar_url: "", pinHash: "", dostop: false };
  try{
    var rows = await api("profiles?select=full_name,avatar_url,is_staff,super_admin,is_device,web_dostop,active&id=eq." + u.id);
    var r = Array.isArray(rows) ? rows[0] : null;
    if(r){
      out.full_name = r.full_name || ""; out.avatar_url = r.avatar_url || "";
      out.dostop = r.active !== false && r.web_dostop !== false && !!(r.is_staff || r.super_admin || r.is_device);
    }
    /* koda je zgoščena in jo bere le njen lastnik (67_app_pini.sql) */
    var pk = await api("app_pini?select=hash&user_id=eq." + u.id);
    out.pinHash = (Array.isArray(pk) && pk[0] && pk[0].hash) ? String(pk[0].hash) : "";
  }catch(e){
    /* napaka strežnika ni »ni dostopa« (prej je osebje ob motnji videlo »račun nima dostopa«,
       tablica pa si je to zapomnila in uporabnika odjavila) */
    if(/ni povezave/i.test((e && e.message) || "") || (e && e.status && (e.status >= 500 || e.status === 429))) throw new Error("ni povezave");
  }
  if(!portalAuth || portalAuth.email !== kdo) throw new Error("ni povezave");   // medtem je prijavljen nekdo drug: podatki niso njegovi
  return out;
}
/* napaka ob prijavi: vrstica pod poljema (prostor je zanjo pripravljen), polje z napako rdeče – enako kot v portalu */
function acctNapaka(t, polje){
  ["acctEmail", "acctPass"].forEach(function(i){ $(i).classList.toggle("polje-napaka", !!t && i === polje); });
  $("acctErr").textContent = t || ""; if(t && polje) $(polje).focus();
}
async function acctSubmit(){
  var em = ($("acctEmail").value || "").trim(), pw = $("acctPass").value || "", btn = $("acctBtn");
  if(!em || !pw){ acctNapaka(em ? "Vpišite geslo" : "Vpišite e-naslov", em ? "acctPass" : "acctEmail"); return; }
  btn.disabled = true; btn.textContent = "Prijavljam …"; acctNapaka("");
  try{
    if(SPLET){
      var c = avtKlient(); if(!c) throw new Error("ni povezave");
      var r = await zRokom(c.auth.signInWithPassword({ email: em, password: pw }), 25000);
      if(r.error) throw new Error(r.error.message || "prijava ni uspela");
      portalAuth = izSeje(r.data.session);
      $("acctPass").value = "";
      await spletVstop();
      return;
    }
    aktivniEmail = "";
    await portalLogin(em, pw);
    var prof = await portalProfil();
    if(!prof.dostop){ portalAuth = null; await savePortalAuth(); acctNapaka(NI_DOSTOPA); return; }
    var email = prof.email || em;
    if(portalAuth.email !== email){ portalAuth.email = email; await savePortalAuth(); }   // vpisan je bil lahko z drugimi črkami
    savedProfs = savedProfs.filter(function(p){ return p.email !== email; });
    var np = { email: email, name: prof.full_name || email, uid: prof.id || null, refresh_token: portalAuth.refresh_token, avatar: prof.avatar_url || "", pinHash: prof.pinHash || "", dostop: true };
    savedProfs.push(np); await saveProfs();
    $("acctPass").value = "";
    vstopi(np);   // pravkar se je prijavil z geslom → brez kode
  }catch(e){
    var m = (e && e.message) || "";
    if(/invalid login|invalid_grant|credentials/i.test(m)) acctNapaka("E-naslov in geslo se ne ujemata", "acctPass");
    else acctNapaka(jeOmrezna(m) ? "Ni povezave z internetom" : /rate|too many/i.test(m) ? "Preveč poskusov zapored. Poskusite čez nekaj minut." : /confirm/i.test(m) ? "Ta račun še ni potrjen. Javite se administratorju." : "Prijava ni uspela. Poskusite znova.");
  }finally{ btn.disabled = false; btn.textContent = "Prijavi se"; }
}
$("acctForm").addEventListener("submit", function(e){ e.preventDefault(); acctSubmit(); });
$("acctBack").onclick = function(){ var f = _prijavaNazaj; _prijavaNazaj = null; if(f) f(); else prikaziProfile(); };

var CAKAJ_PORTAL = 3000;   // slaba povezava: največ toliko, nato naprej z zadnjimi znanimi podatki
function pocakaj(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
/* prijava osebe v portal → "ok", "brez" (ni povezave), "geslo" (seja ne velja več) ali "dostop" (račun nima dostopa) */
async function prijaviProfil(p){
  try{
    aktivniEmail = p.email;
    if(_osvezujem && _osvezujem.email === p.email) try{ await _osvezujem.obljuba; }catch(_){}   // isti žeton se ne sme porabiti dvakrat
    if(aktivniEmail !== p.email) return "brez";
    portalAuth = { refresh_token: zetonProfila(p), access_token: null, expires_at: 0, email: p.email };
    await portalRefresh();
    var prof = await portalProfil();
    p.name = prof.full_name || p.name; p.avatar = prof.avatar_url || ""; p.pinHash = prof.pinHash || ""; delete p.pin; p.dostop = prof.dostop; p.uid = prof.id || p.uid;
    await saveProfs();
    return prof.dostop ? "ok" : "dostop";
  }catch(e){
    return /ni povezave/i.test((e && e.message) || "") && p.refresh_token ? "brez" : "geslo";
  }
}
/* oseba že dela z zadnjimi znanimi podatki; ko se portal odzove, se naprava uskladi */
function dokoncajPrijavo(p, prijava){
  return prijava.then(async function(s){
    if(aktivniEmail !== p.email || !session) return;
    if(s === "dostop"){ portalAuth = null; await savePortalAuth(); prikaziProfile(NI_DOSTOPA); return; }
    session.user = p.name || p.email; $("tbIme").textContent = session.user;
    if(s === "ok"){ try{ zaziviRealtime(); }catch(e){} polnaSinh(); }
    else if(portalAuth) zabeleziUskl("p", s === "brez" ? "Ni povezave" : "Prijava v portal je potekla");
    else risiSyncGumb();
  });
}
async function izberiProfil(em, tile){
  var p = savedProfs.find(function(x){ return x.email === em; }); if(!p) return false;
  $("ppMsg").textContent = "";
  if(p.pinNapake >= PIN_DO_GESLA){ showAccountLogin("Preveč napačnih poskusov. Vpišite geslo.", p.email); return false; }
  var stanje = "", prijava = prijaviProfil(p).then(function(s){ return stanje = s; });
  function naprej(){
    if(aktivniEmail !== p.email || session) return;
    if(stanje === "geslo"){ showAccountLogin("Prijava je potekla. Vpišite geslo.", p.email); return; }
    if(p.dostop === false){ portalAuth = null; savePortalAuth(); prikaziProfile(NI_DOSTOPA); return; }
    vstopi(p, true); dokoncajPrijavo(p, prijava);
  }
  if(p.pinHash){ zahtevajPin(p, naprej, prijava); return true; }   // koda takoj, prijava medtem teče
  var nm = tile && tile.querySelector(".pp-nm"); if(nm) nm.textContent = "Prijavljam …";
  $("ppGrid").style.pointerEvents = "none";
  await Promise.race([prijava, pocakaj(CAKAJ_PORTAL)]);
  $("ppGrid").style.pointerEvents = ""; if(nm && nm.isConnected) nm.textContent = p.name || p.email;
  if(aktivniEmail !== p.email || session) return false;
  if(p.pinHash) zahtevajPin(p, naprej, prijava); else naprej();
  return true;
}
function vstopi(p, brezSinh){
  aktivniEmail = p.email;
  if(settings.zadnjiProfil !== p.email){ settings.zadnjiProfil = p.email; saveSettings(); }
  doLogin({ name: p.name || p.email });
  if(brezSinh) return;
  try{ zaziviRealtime(); }catch(e){}
  polnaSinh();
}
/* Zagon tablice: zadnji uporabnik vstopi TAKOJ (z zadnjimi znanimi podatki), prijava se
   preveri v ozadju. Prej je zagon čakal na strežnik — na WiFi tiskalnika brez interneta
   je zaslon ostal prazen. */
function vstopiZadnjega(p){
  if(p.dostop === false) return false;
  var prijava = prijaviProfil(p);
  vstopi(p, true); dokoncajPrijavo(p, prijava);
  return true;
}
/* PIN (nastavi se v portalu, Uporabniki) — samo ob menjavi uporabnika na tablici.
   Koda je zgoščena (PBKDF2-HMAC-SHA256, 67_app_pini.sql) in se preveri na napravi, tudi brez povezave.
   Napačne kode: po 5 zaporednih čakanje 30 s (vsakič dvakrat dlje, največ 15 min), po 10 je treba vpisati geslo. */
var PIN_DO_ZAKLEPA = 5, PIN_DO_GESLA = 10;
function b64Bajti(s){ var b = atob(s), a = new Uint8Array(b.length); for(var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
function bajtiB64(buf){ var a = new Uint8Array(buf), s = ""; for(var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
async function pbkdf2(pin, sol, it){
  var k = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(pin)), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sol, iterations: it }, k, 256);
}
async function pinZgosti(pin){
  var sol = crypto.getRandomValues(new Uint8Array(16)), it = 100000;
  return "pbkdf2$sha256$" + it + "$" + bajtiB64(sol) + "$" + bajtiB64(await pbkdf2(pin, sol, it));
}
async function pinPravilen(p, pin){
  var d = String(p.pinHash || "").split("$");
  if(d.length !== 5 || d[0] !== "pbkdf2" || d[1] !== "sha256") return false;
  var izr = bajtiB64(await pbkdf2(pin, b64Bajti(d[3]), parseInt(d[2], 10)));
  var r = izr.length ^ d[4].length; for(var i = 0; i < izr.length && i < d[4].length; i++) r |= izr.charCodeAt(i) ^ d[4].charCodeAt(i);
  return r === 0;
}
function zahtevajPin(p, onOk, prijava){
  var star = $("pinOkno"); if(star) star.remove();
  var buf = "", preverjam = false, ura = null;
  var el = document.createElement("div"); el.className = "pin"; el.id = "pinOkno";
  el.innerHTML = '<div class="pin-in">' + avatarHtml(p) + '<div class="pin-ime">' + esc(p.name || p.email) + '</div>' +
    '<div class="pin-dots">' + [0, 1, 2, 3].map(function(){ return '<span class="pin-dot"></span>'; }).join("") + '</div>' +
    '<div class="pin-pad">' + tipkeHtml(["1","2","3","4","5","6","7","8","9","","0","back"]) + '</div>' +
    '<div class="pin-err" id="pinErr"></div><button type="button" class="link-btn" id="pinPreklic">Prekliči</button></div>';
  document.body.appendChild(el);
  function upd(){ el.querySelectorAll(".pin-dot").forEach(function(d, i){ d.classList.toggle("on", i < buf.length); }); }
  function zaklenjenDo(){ return Number(p.pinZaklep) || 0; }
  function prikaziZaklep(){
    clearInterval(ura);
    var tipkovnica = el.querySelector(".pin-pad");
    function tik(){
      var ost = Math.ceil((zaklenjenDo() - Date.now()) / 1000);
      if(ost <= 0){ clearInterval(ura); ura = null; tipkovnica.classList.remove("zaklenjeno"); $("pinErr").textContent = ""; return; }
      tipkovnica.classList.add("zaklenjeno");
      $("pinErr").textContent = "Poskusite znova čez " + (ost >= 60 ? Math.ceil(ost / 60) + " min" : ost + " s");
    }
    tik(); ura = setInterval(tik, 1000);
  }
  function konec(){ clearInterval(ura); document.removeEventListener("keydown", tipke); el.remove(); }
  async function preveri(){
    preverjam = true;
    if(prijava){   // koda, ki je bila medtem spremenjena v portalu; na slabi povezavi velja zadnja znana
      var caka = setTimeout(function(){ if(el.isConnected) $("pinErr").textContent = "Preverjam …"; }, 400);
      await Promise.race([prijava, pocakaj(CAKAJ_PORTAL)]);
      clearTimeout(caka); if(!el.isConnected) return; $("pinErr").textContent = "";
    }
    var ok = false; try{ ok = await pinPravilen(p, buf); }catch(e){}
    preverjam = false; if(!el.isConnected) return;   // medtem preklicano
    if(ok){ p.pinNapake = 0; p.pinZaklep = 0; saveProfs(); konec(); onOk(); return; }
    p.pinNapake = (Number(p.pinNapake) || 0) + 1; buf = ""; upd();
    el.classList.remove("tresi"); void el.offsetWidth; el.classList.add("tresi");
    if(p.pinNapake >= PIN_DO_GESLA){
      await saveProfs(); konec();
      showAccountLogin("Preveč napačnih poskusov. Vpišite geslo.", p.email);
      return;
    }
    if(p.pinNapake >= PIN_DO_ZAKLEPA){
      p.pinZaklep = Date.now() + Math.min(15 * 60, 30 * Math.pow(2, p.pinNapake - PIN_DO_ZAKLEPA)) * 1000;
      await saveProfs(); prikaziZaklep(); return;
    }
    await saveProfs();
    $("pinErr").textContent = "Napačen PIN";
  }
  function tipka(k){
    if(preverjam || zaklenjenDo() > Date.now()) return;
    if(k === "back") buf = buf.slice(0, -1);
    else if(buf.length < 4){ buf += k; $("pinErr").textContent = ""; }
    upd();
    if(buf.length === 4){ preverjam = true; setTimeout(preveri, 120); }   // naslednji dotik med preverjanjem ne šteje
  }
  function tipke(ev){ if(/^[0-9]$/.test(ev.key)) tipka(ev.key); else if(ev.key === "Backspace") tipka("back"); }
  document.addEventListener("keydown", tipke);
  el.querySelectorAll("[data-k]").forEach(function(b){ b.onclick = function(){ tipka(b.getAttribute("data-k")); }; });
  $("pinPreklic").onclick = function(){ konec(); prikaziProfile(); };
  if(zaklenjenDo() > Date.now()) prikaziZaklep();
  /* seja je potekla, račun nima dostopa ali kode v portalu ni več: ni kaj vpisovati */
  if(prijava) prijava.then(function(s){ if(el.isConnected && (s === "geslo" || s === "dostop" || !p.pinHash)){ konec(); onOk(); } });
}
function doLogin(u){
  session = { user: u.name, start: new Date().toISOString() };
  $("prijava").hidden = true; $("app").hidden = false;
  $("tbIme").textContent = u.name || "";
  odlozenVnos = null;   // vnos prejšnje osebe
  var osn = preberiOsnutek(), pop = prekinjenUr || preberiPopravek();   // pred praznOsnutek (ta bi ju z osveziVse izbrisal)
  praznOsnutek(); searchMode = ""; searchQuery = ""; searchDate = ""; searchClientId = "";
  risiIskanje(); osveziVse(); risiSyncGumb();
  var izZaprte = pop && pop !== prekinjenUr;
  if(nadaljujPopravek(osn, pop)){ if(izZaprte) toast("Nedokončan popravek je obnovljen"); }
  else if(osn) uporabiOsnutek(osn);
  if(pdfPlugin() && !pdfPermOK && !askedPerm){
    askedPerm = true;
    askConfirm("Dovoljenje za datoteke", "Za samodejno shranjevanje spremnih listov kot PDF v mapo Dokumenti omogoči »Dostop do vseh datotek«.", "Odpri nastavitve",
      function(){ try{ pdfPlugin().requestPermission(); }catch(e){} }, false, "Pozneje");
  }
}
/* »Zamenjaj« (tablica): izbira drugega uporabnika; ob naslednjem zagonu se odpre izbira */
function odidi(){
  if(!urSpremenjen()){ if(SPLET) location.href = "../"; else logout(); return; }
  askConfirm("Zavrzi spremembe?", "Spremni list " + entryById(editingId).stevilka, "Zavrzi", function(){ konecUrejanja(); shraniOsnutek(); odidi(); }, true, "Nazaj");
}
function logout(){ zapriVsaOkna(); session = null; if(settings.zadnjiProfil){ settings.zadnjiProfil = ""; saveSettings(); } prikaziProfile(); }
$("zamenjajBtn").onclick = odidi;
$("izklopBtn").onclick = function(){ var n = entries.filter(function(e){ return !e.syncedAt; }).length; askConfirm("Izklopi aplikacijo?", n ? sListi(n) + " se " + sklon(n, "prenese", "preneseta", "prenesejo", "prenese") + " v portal ob naslednjem zagonu" : "", "Izklopi", function(){
  try{ Capacitor.Plugins.App.exitApp(); }catch(e){}
}, false, "Prekliči", this); };

/* razkrij geslo (očesce, kot v portalu) */
var _OKO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
var _OKO_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 10 8 10 8a13.2 13.2 0 0 1-1.67 2.68"/><path d="M6.1 6.1A13.3 13.3 0 0 0 2 12s3 8 10 8a9.3 9.3 0 0 0 5.9-2.1"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><path d="m3 3 18 18"/></svg>';
document.querySelectorAll('input[type="password"]').forEach(function(inp){
  var wrap = document.createElement("span"); wrap.className = "pw-wrap";
  inp.parentNode.insertBefore(wrap, inp); wrap.appendChild(inp);
  var b = document.createElement("button"); b.type = "button"; b.className = "pw-eye"; b.tabIndex = -1; b.setAttribute("aria-label", "Pokaži geslo"); b.innerHTML = _OKO;
  wrap.appendChild(b);
  b.onclick = function(e){ e.preventDefault(); var pokazi = inp.type === "password"; inp.type = pokazi ? "text" : "password"; b.innerHTML = pokazi ? _OKO_OFF : _OKO; b.setAttribute("aria-label", pokazi ? "Skrij geslo" : "Pokaži geslo"); };
});

/* ══════════ SINHRONIZACIJA S PORTALOM ══════════
   Načelo: shrani najprej lokalno, pošlji, ko je omrežje. Tablica je na WiFi
   tiskalnika pogosto brez interneta, zato pošiljanje nikoli ne zadržuje
   shranjevanja ali tiskanja. Vsak zapis nosi svoj id (legacy_id v bazi):
   ponovno pošiljanje posodobi, ne podvoji. */
var portalAuth = null, syncTecev = false, syncZadnje = "";
function portalNastavljen(){ return !!(settings.portalUrl && settings.portalKey); }
/* Žeton za osvežitev se ob vsaki uporabi zamenja. Najprej se zapiše v PORTAL_AUTH (z
   e-pošto), šele nato v profil — če se aplikacija zapre vmes, ima profil že porabljen
   žeton. Zato ob vstopu velja novejši iz PORTAL_AUTH, če pripada istemu računu. */
var _zadnjaSeja = null;
async function loadPortalAuth(){ if(SPLET) return; portalAuth = await dbJson(PORTAL_AUTH_KEY, null); _zadnjaSeja = portalAuth; }
async function savePortalAuth(){ if(SPLET) return; _zadnjaSeja = portalAuth; try{ await dbWrite(PORTAL_AUTH_KEY, JSON.stringify(portalAuth || null)); }catch(e){} }
function zetonProfila(p){ return (_zadnjaSeja && _zadnjaSeja.email && _zadnjaSeja.email === p.email && _zadnjaSeja.refresh_token) || p.refresh_token; }

async function portalLogin(email, geslo){
  var r;
  try{
    r = await fetchT(settings.portalUrl + "/auth/v1/token?grant_type=password", {
      method: "POST", headers: { apikey: settings.portalKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, password: geslo }) }, 12000);
  }catch(e){ throw new Error("ni povezave"); }
  var j = await r.json().catch(function(){ return {}; });
  if(!r.ok) throw new Error(j.error_description || j.msg || j.message || ("prijava ni uspela (" + r.status + ")"));
  portalAuth = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + ((j.expires_in || 3600) * 1000) - 60000, email: email };
  await savePortalAuth();
  return true;
}
/* ena osvežitev žetona naenkrat — vzporedni klici so na tablici porabili isti (enkratni) žeton.
   Osvežitev pripada seji, ki jo je začela: po menjavi osebe nova oseba začne svojo. */
var _osvezujem = null;
function portalRefresh(){
  var za = portalAuth;
  if(_osvezujem && (SPLET || _osvezujem.za === za)) return _osvezujem.obljuba;
  var o = _osvezujem = { za: za, email: za && za.email }, pocisti = function(){ if(_osvezujem === o) _osvezujem = null; };
  o.obljuba = portalRefreshEnkrat(za);
  o.obljuba.then(pocisti, pocisti);
  return o.obljuba;
}
async function portalRefreshEnkrat(za){
  if(SPLET){
    /* splet: sejo osvežuje supabase-js (ista kot v portalu, z zaklepom med zavihki) */
    var s = await spletnaSeja(false);
    if(s && portalAuth && s.access_token === portalAuth.access_token) s = await spletnaSeja(true);   // isti (zavrnjen) žeton → prisilno osveži
    if(!s){ portalAuth = null; try{ risiSyncGumb(); }catch(_){} throw new Error("seja je potekla, prijavi se znova"); }
    portalAuth = izSeje(s);
    try{ realtimeAuth(); }catch(e){}
    return true;
  }
  if(!za || !za.refresh_token) throw new Error("naprava ni prijavljena");
  var r, lastnik = za.email || aktivniEmail || null, profil = savedProfs.find(function(x){ return x.email === lastnik; });
  try{
    r = await fetchT(settings.portalUrl + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST", headers: { apikey: settings.portalKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: za.refresh_token }) }, 25000);   // dlje: prekinjena osvežitev bi lahko porabila žeton
  }catch(netErr){ throw new Error("ni povezave"); }   // brez omrežja žetona NE brišemo
  var j = await zRokom(r.json(), 12000).catch(function(){ return {}; });
  if(!r.ok){
    /* odjava SAMO ob resnično neveljavnem žetonu (400/401), ne ob prehodnih napakah */
    var telo = ((j.error || "") + " " + (j.error_description || "") + " " + (j.msg || "") + " " + (j.message || "") + " " + (j.code || "")).toLowerCase();
    var resnicno = (r.status === 400 || r.status === 401) && /invalid|grant|refresh|expired|revoked|not\s*found|jwt|already used/.test(telo);
    if(resnicno && portalAuth === za){ portalAuth = null; await savePortalAuth(); try{ risiSyncGumb(); }catch(_){} throw new Error("seja je potekla, prijavi se znova"); }
    throw new Error("ni povezave");
  }
  if(!j.access_token || !j.refresh_token) throw new Error("ni povezave");   // odgovor se je prekinil
  var nova = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + ((j.expires_in || 3600) * 1000) - 60000, email: lastnik };
  if(portalAuth !== za){
    /* tablico je medtem prevzela druga oseba: novi žeton ostane lastniku, njene seje ne zamenja */
    if(_zadnjaSeja && _zadnjaSeja.refresh_token === za.refresh_token){ _zadnjaSeja = nova; try{ await dbWrite(PORTAL_AUTH_KEY, JSON.stringify(nova)); }catch(e){} }
    if(profil && savedProfs.indexOf(profil) >= 0){ profil.refresh_token = nova.refresh_token; await saveProfs(); }
    throw new Error("ni povezave");
  }
  portalAuth = nova;
  await savePortalAuth();
  await posodobiProfilZeton();
  try{ realtimeAuth(); }catch(e){}
  return true;
}
/* Klic na bazo. Ob poteku žetona enkrat osveži in poskusi znova. */
async function api(pot, opt, drugic){
  if(!portalAuth) throw new Error("naprava ni prijavljena");
  if((!portalAuth.access_token || (portalAuth.expires_at && Date.now() > portalAuth.expires_at)) && !drugic){ await portalRefresh(); if(!portalAuth) throw new Error("naprava ni prijavljena"); }
  opt = opt || {};
  var h = { apikey: settings.portalKey, Authorization: "Bearer " + portalAuth.access_token, "Content-Type": "application/json" };
  if(opt.prefer) h.Prefer = opt.prefer;
  var r;
  try{ r = await fetchT(settings.portalUrl + "/rest/v1/" + pot, { method: opt.method || "GET", headers: h, body: opt.body ? JSON.stringify(opt.body) : undefined }); }
  catch(e){ throw new Error("ni povezave"); }
  uraIzOdgovora(r);
  if(r.status === 401 && !drugic){ await portalRefresh(); return api(pot, opt, true); }
  var t = await zRokom(r.text(), 25000), j = null;   // fetchT ustavi štoparico ob glavi; telo ima svojo mejo
  try{ j = t ? JSON.parse(t) : null; }catch(_){ j = null; }
  if(!r.ok){ var e = new Error((j && (j.message || j.hint)) || ("napaka " + r.status)); e.status = r.status; e.code = j && j.code; e.hint = j && j.hint; throw e; }
  return j;
}
/* vse vrstice po straneh (privzeta meja Supabase je 1000) */
async function apiVse(potBase, korak){
  korak = korak || 1000;
  var vse = [], off = 0;
  while(true){
    var page = await api(potBase + (potBase.indexOf("?") >= 0 ? "&" : "?") + "limit=" + korak + "&offset=" + off);
    if(!Array.isArray(page) || !page.length) break;
    vse = vse.concat(page);
    if(page.length < korak) break;
    off += korak; if(off > 100000) break;
  }
  return vse;
}

/* ── živa sinhronizacija (realtime) ── */
var sbc = null, rtChan = null, _rtTimer = null, rtZivo = false;
function realtimeKlient(){
  if(sbc) return sbc;
  if(SPLET){ sbc = avtKlient(); return sbc; }   // splet: en sam odjemalec (seja portala)
  try{ if(window.supabase && window.supabase.createClient) sbc = window.supabase.createClient(settings.portalUrl, settings.portalKey, { auth: { persistSession: false, autoRefreshToken: false } }); }catch(e){ sbc = null; }
  return sbc;
}
function realtimeAuth(){ var c = realtimeKlient(); if(!c || !portalAuth || !portalAuth.access_token) return; try{ c.realtime.setAuth(portalAuth.access_token); }catch(e){} }
function zaziviRealtime(){
  var c = realtimeKlient(); if(!c || !portalAuth) return;
  realtimeAuth();
  if(rtChan){ try{ c.removeChannel(rtChan); }catch(e){} rtChan = null; }
  rtZivo = false;
  var tudiStranke = false;
  var poteg = function(d){
    if(d && (d.table === "orgs" || d.table === "articles")) tudiStranke = true;
    if(d && d.table === "delivery_notes" && d.new && d.new.doc_date && d.new.doc_date < oknoOd()){ settings.polni = 0; _starejsi++; }   // spremenjen je starejši list
    clearTimeout(_rtTimer); _rtTimer = setTimeout(function(){ if(tudiStranke){ tudiStranke = false; osveziIzPortala(); } else potegniIzPortala(); }, 700);
  };
  rtChan = c.channel("pralnica-sync");
  ["orgs", "articles", "delivery_notes", "delivery_note_items"].forEach(function(tbl){
    try{ rtChan.on("postgres_changes", { event: "*", schema: "public", table: tbl }, poteg); }catch(e){}
  });
  try{ rtChan.subscribe(function(stanje){ rtZivo = stanje === "SUBSCRIBED"; }); }catch(e){}
}

/* časa iz baze (»…123+00:00«) in naprave (»…123Z«) se primerjata po vrednosti, ne kot niza */
function istiCas(a, b){ if(!a || !b) return !a && !b; var x = Date.parse(a), y = Date.parse(b); return isNaN(x) || isNaN(y) ? a === b : x === y; }
/* dnevnik urejanj: vrstice iz portala ostanejo, nove s te naprave se dopišejo */
function zdruziPopravke(portal, moji){
  var v = function(t){ return String(t || "").split("\n").filter(Boolean); }, p = v(portal);
  return p.concat(v(moji).filter(function(x){ return p.indexOf(x) < 0; })).join("\n") || null;
}
/* ── pošiljanje enega spremnega lista ──
   Vrne "poteg", kadar velja različica iz portala in jo je treba prenesti nazaj. */
async function posljiEnega(e, drugic){
  var rev = e.rev || 0;
  /* 1. stranka — naprava je ne ustvarja, mora biti v portalu */
  var orgUuid = e.orgUuid || ((strankaLista(e) || {}).orgUuid) || null, org = [];
  if(orgUuid) org = await api("orgs?id=eq." + orgUuid + "&deleted_at=is.null&select=id&limit=1");
  if(!org.length) org = await api("orgs?legacy_id=eq." + encodeURIComponent(e.strankaId) + "&deleted_at=is.null&select=id&limit=1");
  if(!org.length && e.strankaNaziv && !orgUuid){   // stranka v košu NE gre k drugi z istim imenom
    var poImenuOrg = await api("orgs?name=eq." + encodeURIComponent(e.strankaNaziv) + "&deleted_at=is.null&select=id&limit=2");
    if(poImenuOrg.length === 1) org = poImenuOrg;
  }
  if(!org.length) throw new Error("Stranke " + (e.strankaNaziv || "") + " v portalu ni");
  var orgId = org[0].id;
  /* 2. artikli — če katerega ni, gre postavka brez povezave, z imenom */
  var arts = await api("articles?org_id=eq." + orgId + "&select=id,name,legacy_id&order=aktiven");   // upokojeni prvi: pri enakem imenu obvelja veljavni
  var poLegacy = {}, poImenu = {}, poId = {};
  arts.forEach(function(a){ poId[a.id] = true; if(a.legacy_id) poLegacy[a.legacy_id] = a.id; poImenu[(a.name || "").trim().toLowerCase()] = a.id; });
  /* 3. spremni list */
  var del = String(e.stevilka).split("/"), seq = parseInt(del[0], 10), leto = parseInt(del[1], 10) || new Date(e.datum).getFullYear();
  if(!seq) throw new Error("Številke " + e.stevilka + " ni mogoče razbrati");
  var vrstica = { org_id: orgId, doc_year: leto, doc_seq: seq, doc_date: e.datum, issued_name: e.izdal || null,
    weight_kg: (e.kg === "" || e.kg == null) ? null : Number(e.kg), transport: (e.prevoz === "izredni" ? "izredni" : "redni"),
    source: "tablet", legacy_id: e.id, popravil: e.popravil || null, popravljeno_at: e.popravljeno_at || null };
  var baza = e.portalPopravljenoAt || null, moj = vrstica.popravljeno_at, portalP = null, noteId = null;
  var popravljenTu = !!moj && !istiCas(moj, baza);   // sicer list čaka le zato, ker se je izgubil odgovor na prvo pošiljanje
  /* popravek iz starejše različice oznak še nima, o opombi pove le dnevnik */
  var spr = function(o){ return o === undefined ? /opomba posodobljena/.test(e.popravki || "") : o; };
  var vzemiIzPortala = function(){ e.osveziIzPortala = true; return "poteg"; };
  /* popravljen tu in tam: ničesar ne povozi, obe različici čakata v portalu */
  var shraniSpor = async function(vPortalu){
    var log = zdruziPopravke(vPortalu.popravki, e.popravki), ze = await api("delivery_note_conflicts?note_id=eq." + noteId + "&select=id,popravki");
    if(!ze.some(function(k){ return k.popravki === log; })) await api("delivery_note_conflicts", { method: "POST", body: {
      note_id: noteId, legacy_id: e.id, org_id: orgId, org_name: e.strankaNaziv || null,
      doc_year: leto, doc_seq: seq, doc_date: e.datum, number: e.stevilka,
      weight_kg: vrstica.weight_kg, transport: vrstica.transport,
      issued_name: e.izdal || null, popravil: e.popravil || null, popravki: log,
      opomba_stranka: spr(e.osSpr) ? (e.opombaStranka || "") : null, opomba_evidenca: spr(e.oeSpr) ? (e.opombaEvidenca || "") : null,   // null = tu ni bila spremenjena
      postavke: (e.postavke || []).filter(function(p){ return p && p.naziv; }).map(function(p){ return { naziv: String(p.naziv), kosov: Number(p.kosov) || 0 }; }),
      base_popravljeno_at: baza, portal_popravljeno_at: vPortalu.popravljeno_at || null } });
    e.vSporu = true;
  };
  /* potrjenega lista aplikacija NIKOLI ne spreminja: popravek s te naprave počaka kot druga različica */
  var zavrniPotrjen = async function(){
    if(popravljenTu && noteId && !istiCas(obst[0].popravljeno_at, moj)) await shraniSpor(obst[0]);   // isti čas: popravek je že v portalu, izgubil se je le odgovor
    e.potrjeno = e.zaklenjen = true; return vzemiIzPortala();
  };
  /* izbrisan v portalu: naslednji prenos ga odstrani tudi tu */
  var zavrniIzbrisan = function(){ if(popravljenTu) _zavrnjeniIzbrisani.push(e.stevilka); return vzemiIzPortala(); };

  var POLJA = "&select=id,potrjeno,popravljeno_at,popravki,deleted_at&limit=1";
  var obst = e.portalId ? await api("delivery_notes?id=eq." + e.portalId + POLJA) : [];
  if(!obst.length) obst = await api("delivery_notes?legacy_id=eq." + encodeURIComponent(e.id) + POLJA);
  if(!obst.length){
    if(e.portalId) return zavrniIzbrisan();
    /* ista številka je DRUG list (portal ali druga naprava): nikoli ga ne prepiši; koš številk ne zaseda (61_stevilke_kos.sql) */
    var zas = await api("delivery_notes?doc_year=eq." + leto + "&doc_seq=eq." + seq + "&deleted_at=is.null&select=id&limit=1");
    if(zas.length){ var zn = new Error("Številka " + e.stevilka + " je v portalu že zasedena"); zn.stevilkaZasedena = true; throw zn; }
  }else{
    noteId = obst[0].id; e.portalId = noteId;
    if(obst[0].deleted_at) return zavrniIzbrisan();
    if(obst[0].potrjeno === true) return zavrniPotrjen();
    portalP = obst[0].popravljeno_at || null;
    /* v portalu je novejši popravek, kot ga pozna naprava (in ni njen lastni, na katerega se je izgubil odgovor) */
    if(portalP && !istiCas(portalP, baza) && !istiCas(portalP, moj) && !istiCas(portalP, e.poskusAt)){
      if(popravljenTu) await shraniSpor(obst[0]);
      return vzemiIzPortala();
    }
  }
  /* 4. postavke (enaki artikli združeni) */
  var post = (e.postavke || []).filter(function(p){ return p && p.naziv; }).map(function(p){
    var ime = String(p.naziv).trim();
    return { article_id: (p.uuid && poId[p.uuid] ? p.uuid : null) || (p.id && poLegacy[p.id]) || poImenu[ime.toLowerCase()] || null, article_name: ime, pieces: Number(p.kosov) || 0 };
  });
  var videni = {}, zdruzene = [];
  post.forEach(function(r){ var k = r.article_id ? ("a" + r.article_id) : ("n" + String(r.article_name || "").toLowerCase());
    if(videni[k]) videni[k].pieces += (r.pieces || 0); else { videni[k] = r; zdruzene.push(r); } });
  /* 5. list, dnevnik urejanj, opombi in postavke v ENI transakciji (65_shrani_list.sql):
     ob izpadu povezave list nikoli ne ostane v portalu brez postavk; isti list iz
     dveh zavihkov ali po izgubljenem odgovoru se posodobi, ne podvoji */
  var lst = Object.assign({}, vrstica);
  if(noteId){ delete lst.source; lst._osnova = portalP; }   // izvor lista (portal/tablica) ostane, kot je
  var dnevnik = zdruziPopravke(obst.length ? obst[0].popravki : "", e.popravki); if(dnevnik) lst.popravki = dnevnik;
  if(!noteId || spr(e.osSpr)) lst.opomba_stranka = e.opombaStranka || null;
  if(!noteId || spr(e.oeSpr)) lst.opomba_evidenca = e.opombaEvidenca || "";   // "" jo izbriše
  /* zapomni si PRED pošiljanjem: če se odgovor izgubi (ali se aplikacija zapre), je to v portalu naš popravek in ne tuj */
  e.poslan = true; e.poskusAt = moj; await saveEntries();
  try{ noteId = await api("rpc/app_shrani_list", { method: "POST", body: { p_id: noteId, p_list: lst, p_postavke: zdruzene } }); }
  catch(err){
    if(err && (err.hint === "spremenjen" || err.hint === "potrjen") && !drugic) return posljiEnega(e, true);   // pravkar ga je popravil ali potrdil nekdo drug
    if(err && err.hint === "potrjen") return zavrniPotrjen();
    if(err && err.hint === "izbrisan") return zavrniIzbrisan();
    throw err;
  }
  e.portalId = noteId; e.portalPopravljenoAt = moj; e.kosovPortal = vsotaKosov(zdruzene.map(function(p){ return { kosov: p.pieces }; }));
  if((e.rev || 0) === rev) pozabiPopravke(e);   // list, urejen med pošiljanjem, jih še potrebuje
  return "";
}
/* sledi neposlanega popravka (kaj je bilo spremenjeno tu) */
function pozabiPopravke(e){ delete e.popravki; delete e.osSpr; delete e.oeSpr; delete e.poskusAt; }

/* ── vrsta opravil ──
   Pošiljanje, stranke in listi tečejo drug za drugim: poteg med pošiljanjem bi pravkar poslan list štel za
   izbrisanega v portalu. Opravilo, ki že čaka, se ne doda še enkrat. Vsako vrne "" ali razlog, zakaj ni uspelo. */
var _vrsta = Promise.resolve(""), _vVrsti = {};
function vVrsto(ime, delo){
  if(!_vVrsti[ime]){
    _vVrsti[ime] = _vrsta.then(function(){ delete _vVrsti[ime]; return delo(); }).catch(napakaBesedilo);
    _vrsta = _vVrsti[ime];
  }
  return _vVrsti[ime];
}
/* ── prenos čakajočih listov ── */
var _zavrnjeniIzbrisani = [], _povedano = false, _zadnjiNeuspeh = 0;   // _povedano: prenos je svoje obvestilo že pokazal
function syncPush(){ return vVrsto("poslji", posljiCakajoce); }
async function posljiCakajoce(){
  var cakajo = entries.filter(function(e){ return !e.syncedAt; });
  if(!cakajo.length || !portalNastavljen() || !portalAuth){ syncZadnje = ""; risiSyncGumb(); return ""; }
  if(navigator.onLine === false){ syncZadnje = "Ni povezave"; risiSyncGumb(); return syncZadnje; }
  syncTecev = true; risiSyncGumb();
  var napaka = "", znova = false, poteg = false;
  try{
    for(var i = 0; i < cakajo.length; i++){
      var e = cakajo[i], rev = e.rev || 0;
      if(entries.indexOf(e) < 0) continue;   // medtem izbrisan na napravi
      try{
        if(await posljiEnega(e) === "poteg") poteg = true;
        /* list, urejen MED pošiljanjem, ostane v vrsti (sicer bi imel portal staro vsebino) */
        if((e.rev || 0) !== rev){ znova = true; continue; }
        if(!e.syncedAt) e.syncedAt = new Date().toISOString();
        e.syncNapaka = null; e.stevilkaZasedena = false;
      }catch(err){
        /* številka zasedena z DRUGIM listom: ostane v vrsti, predogled ponudi novo številko */
        e.stevilkaZasedena = !!(err && (err.stevilkaZasedena || err.code === "23505"));
        napaka = e.syncNapaka = e.stevilkaZasedena ? "Številka " + e.stevilka + " je v portalu že zasedena" : napakaBesedilo(err);
        if(napaka === "Ni povezave" || !portalAuth) break;
      }
    }
    await saveEntries();
  }finally{ syncTecev = false; }
  syncZadnje = napaka; _zadnjiNeuspeh = napaka ? Date.now() : 0;
  if(session) renderList(); risiSyncGumb();
  var iz = _zavrnjeniIzbrisani.splice(0); _povedano = iz.length > 0;
  if(_povedano) toast((iz.length === 1 ? "Spremni list " + iz[0] + " je" : "Spremni listi " + iz.join(", ") + " so") + " v portalu že " + sklon(iz.length, "izbrisan", "izbrisana", "izbrisani", "izbrisani") + ". Sprememba ni shranjena.");
  if(poteg) potegniIzPortala();
  if(znova) syncPush();
  return napaka;
}

/* ── stanje usklajenosti ──
   Šteje čas zadnjega USPEŠNEGA prenosa strank (k) in listov (p), ne le »ni neposlanih listov« (npr. tablica na WiFi
   tiskalnika brez interneta). Ko prenos ne uspeva dlje od 12 min ali prijava poteče, se pokaže vrstica z gumbom. */
var USKL_MEJA = 12 * 60000, usklNapaka = { k: "", p: "" };
function usklajenoKaj(k){ return (settings.uskl || {})[k] || 0; }
function usklajeno(){ return Math.min(usklajenoKaj("k"), usklajenoKaj("p")); }
function zabeleziUskl(kaj, napaka){
  var prazno = kaj === "k" ? !CLIENTS.length : !entries.length;
  usklNapaka[kaj] = napaka || "";
  if(!napaka){
    settings.uskl = settings.uskl || {};
    var prej = settings.uskl[kaj] || 0; settings.uskl[kaj] = Date.now();
    if(Date.now() - prej > 60000) saveSettings();
  }
  risiSyncGumb(); if(prazno && session) osveziVse();
  return napaka || "";
}
function kdajUskl(t){
  var d = new Date(t), h = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  return isoDan(new Date()) === isoDan(d) ? h : d.getDate() + ". " + (d.getMonth() + 1) + ". ob " + h;
}
function stanjeUskl(){
  if(!session) return null;
  if(!portalAuth) return { t: "Prijava v portal je potekla", gumb: "Prijava" };
  var n = usklNapaka.k || usklNapaka.p, u = usklajeno();
  if(!n || (u && Date.now() - u < USKL_MEJA)) return null;
  return { t: (n === "Ni povezave" ? "Ni povezave s portalom" : "Ni usklajeno s portalom") + (u ? " od " + kdajUskl(u) : ""), gumb: "Poskusi znova" };
}
function risiSyncGumb(){
  var el = $("uskl"), b = $("syncChip"); if(!el || !b) return;
  var st = stanjeUskl(), dela = syncTecev || rocnoTece;
  el.hidden = !st;
  if(st){ $("usklT").textContent = st.t; $("usklBtn").textContent = rocnoTece ? "Povezujem …" : st.gumb; $("usklBtn").disabled = rocnoTece; }
  var n = entries.filter(function(e){ return !e.syncedAt; }).length, brez = navigator.onLine === false || syncZadnje === "Ni povezave" || usklNapaka.p === "Ni povezave";
  b.hidden = !session || !!st;   // vsako dejstvo enkrat: ko je vrstica, gumba ni
  b.className = "sync-btn" + (dela ? "" : brez ? " bad" : n ? " warn" : "");
  b.innerHTML = dela ? "Usklajujem …" : brez ? "Ni povezave" : n ? stevilo(n) + " " + sklon(n, "čaka", "čakata", "čakajo", "čaka") + "<span> na prenos</span>" : "Usklajeno";
}
var rocnoTece = false;
function prijavaZnova(){
  var em = aktivniEmail, ime = session ? session.user : "";
  odloziPopravek();
  showAccountLogin("Prijava je potekla. Vpišite geslo.", em);
  /* kdor gesla ne pozna, se vrne k delu: listi se shranijo na napravi in počakajo na prijavo */
  if(ime){ $("acctBack").hidden = false; _prijavaNazaj = function(){ aktivniEmail = em; doLogin({ name: ime }); }; }
}
async function uskladi(){
  if(rocnoTece) return;
  if(!portalAuth){ prijavaZnova(); return; }
  rocnoTece = true; risiSyncGumb();
  try{
    var n1 = await syncPush(), n2 = await osveziKatalog(), n3 = await potegniIzPortala(), n = n1 || n2 || n3;
    if(n && !_povedano) toast(n);
  }finally{ rocnoTece = false; risiSyncGumb(); }
}
$("usklBtn").onclick = uskladi;
$("syncChip").onclick = uskladi;

/* ── stranke in artikli (portal je edini vir resnice) ── */
var katalogTecev = false;
var POLJA_ART = "name,legacy_id,sort_order,teza,viden_app,cena_sifra";
function vArtikel(a){ return { id: a.legacy_id || ("s" + a.id.slice(0, 8)), uuid: a.id, naziv: a.name, sy: true, teza: (a.teza == null || a.teza === "") ? null : parseFloat(a.teza), vid: (a.viden_app !== false) }; }
/* Vrstni red artiklov kot pri stranki v portalu (risiArtikleBox): po vrstnem redu cene v
   ceniku, nato po imenu. Prej je aplikacija uporabila svoj vrstni red. */
var cenikVrstni = null;
async function naloziCenikVrstni(){
  try{
    var r = await apiVse("pricelist?select=sifra,sort_order&deleted_at=is.null&order=sifra");
    var m = {}; r.forEach(function(x){ if(x.sort_order != null) m[x.sifra] = x.sort_order; });
    cenikVrstni = m;
  }catch(e){ if(!cenikVrstni) cenikVrstni = {}; }
}
function urediKotPortal(arts){
  var m = cenikVrstni || {};
  function v(a){ return (a.cena_sifra != null && m[a.cena_sifra] != null) ? m[a.cena_sifra] : null; }
  return (arts || []).slice().sort(function(a, b){
    var pa = v(a), pb = v(b);
    if(pa != null && pb != null && pa !== pb) return pa - pb;
    if(pa != null && pb == null) return -1;
    if(pa == null && pb != null) return 1;
    return String(a.name || "").localeCompare(String(b.name || ""), "sl");
  });
}
/* id stranke v aplikaciji: legacy_id (tablica) ali prvih 8 znakov uuid-ja — enako kot pri
   listih, prenesenih iz portala */
function kanonId(o){ return o.legacy_id || ("s" + o.id.slice(0, 8)); }
function osveziKatalog(){ return vVrsto("katalog", function(){ return prenesiKatalog().catch(napakaBesedilo).then(function(n){ katalogTecev = false; return zabeleziUskl("k", n); }); }); }
async function preveriDostop(){
  var kdo = aktivniEmail, prof;
  try{ prof = await portalProfil(); }catch(e){ return; }
  if(prof.dostop || kdo !== aktivniEmail || !session) return;
  if(SPLET){ prikaziSpletnoPrijavo(NI_DOSTOPA, prof.email); return; }
  var p = savedProfs.find(function(x){ return x.email === kdo; }); if(p){ p.dostop = false; await saveProfs(); }
  portalAuth = null; await savePortalAuth(); prikaziProfile(NI_DOSTOPA);
}
async function prenesiKatalog(){
  if(!portalNastavljen() || !portalAuth) return "Prijava v portal je potekla";
  if(navigator.onLine === false) return "Ni povezave";
  katalogTecev = true;
  /* kot v portalu: brez strank v košu in brez upokojenih artiklov */
  var orgs = await apiVse("orgs?select=id,name,legal_name,address,vat_id,legacy_id&deleted_at=is.null&order=name,id");
  var arts = await apiVse("articles?select=id,org_id," + POLJA_ART + "&aktiven=eq.true&order=sort_order,id");
  /* teže upokojenih artiklov: pri popravku starejšega lista bi ti kosi sicer šteli 0 kg */
  var upok = {}; (await apiVse("articles?select=id,org_id,teza&aktiven=eq.false&teza=not.is.null&order=id")).forEach(function(a){ (upok[a.org_id] = upok[a.org_id] || {})[a.id] = parseFloat(a.teza); });
  await naloziCenikVrstni();
  if(!orgs.length){ preveriDostop(); return "V portalu ni strank"; }   // prazen odgovor ne izprazni naprave; morda je bil računu odvzet dostop
  /* preimenovan artikel: portal popravi ime tudi na zadnjih listih, časa popravka pa ne spremeni → postavke prenesi znova */
  var prej = {}, preimenovani = {}, jih = false;
  CLIENTS.forEach(function(c){ c.artikli.forEach(function(a){ if(a.uuid) prej[a.uuid] = a.naziv; }); });
  arts.forEach(function(a){ if(prej[a.id] != null && prej[a.id] !== a.name) preimenovani[a.id] = jih = true; });
  if(jih) entries.forEach(function(e){ if(e.syncedAt && (e.postavke || []).some(function(p){ return p.uuid && preimenovani[p.uuid]; })) e.postavkeZnova = true; });
  var artPoOrg = {};
  arts.forEach(function(a){ (artPoOrg[a.org_id] = artPoOrg[a.org_id] || []).push(a); });
  /* Seznam strank se zgradi NA NOVO iz portala, stranka = uuid v portalu. Prej se je
     lokalni seznam dopolnjeval (tudi po imenu), zato je lahko stranka dobila artikle
     druge stranke — pri hitrem menjavanju strank so se pokazali napačni artikli. */
  var novi = [], zaseden = {}, idOrg = {};
  /* najprej stranke, ki jih naprava že pozna (obdržijo svoj id — nanj kažejo shranjeni listi), nato nove */
  orgs.forEach(function(o){
    var star = CLIENTS.find(function(c){ return c.orgUuid === o.id; });
    if(star && !zaseden[star.id]){ idOrg[o.id] = star.id; zaseden[star.id] = true; }
  });
  orgs.forEach(function(o){
    if(idOrg[o.id]) return;
    var id = kanonId(o);
    if(zaseden[id]) id = "s" + o.id.slice(0, 8);
    if(zaseden[id]) id = "u" + o.id;
    idOrg[o.id] = id; zaseden[id] = true;
  });
  orgs.forEach(function(o){
    novi.push({ id: idOrg[o.id], orgUuid: o.id, naziv: o.name, podjetje: o.legal_name || "", naslov: o.address || "", davcna: o.vat_id || "",
      artikli: urediKotPortal(artPoOrg[o.id] || []).map(vArtikel), upok: upok[o.id], sy: true });
  });
  /* stranka neposlanega ali pravkar urejanega lista ostane (da ga lahko dokončaš), tudi če je v portalu ni več */
  entries.forEach(function(e){
    if((e.syncedAt && e.id !== editingId) || zaseden[e.strankaId]) return;
    var c = clientById(e.strankaId); if(c){ novi.push(c); zaseden[c.id] = true; }
  });
  var izbrana = clientById(selectedId), nova = selectedId && novi.find(function(c){ return c.id === selectedId; });
  if(izbrana && nova && nova !== izbrana) ohraniVpisane(izbrana, nova.artikli);
  CLIENTS = novi;
  /* izbrana stranka je bila medtem v portalu izbrisana */
  if(selectedId && !editingId && !nova){ praznOsnutek(); toast("Izbrane stranke v portalu ni več"); }
  await saveClients();
  if(session) osveziVnos();
  return "";
}
/* ob izbiri stranke: artikli TE stranke naravnost iz portala (po uuid stranke) */
var _zahtevaArt = 0;
async function osveziStrankinArtikle(cid){
  var c = clientById(cid); if(!c || !c.orgUuid || !portalAuth) return false;
  var moja = ++_zahtevaArt;
  try{
    if(!cenikVrstni) await naloziCenikVrstni();
    var arts = await apiVse("articles?select=id," + POLJA_ART + "&org_id=eq." + c.orgUuid + "&aktiven=eq.true&order=sort_order,id");
    var novi = urediKotPortal(arts).map(vArtikel);
    ohraniVpisane(c, novi); c.artikli = novi;
    await saveClients();
    /* med čakanjem je bila izbrana druga stranka → ne izrisuj (njen zahtevek pride sam) */
    if(moja === _zahtevaArt && selectedId === cid) osveziVnos();
    return true;
  }catch(e){ return false; }
}

/* ── listi iz portala (novi, popravljeni, izbrisani, potrjeni) ──
   Dotika se samo listov, ki so že v portalu, nikoli tistih, ki še čakajo na pošiljanje.
   Za poslane velja, kar piše v portalu — tudi teža, opombi in podatki stranke, ki se spremenijo brez časa popravka. */
var pullTecev = false, zadnjiPoteg = 0;
function oknoOd(){ return isoDan(new Date(+zdaj() - 180 * 864e5)); }
function potegniIzPortala(){ return vVrsto("poteg", function(){ return prenesiListe().catch(napakaBesedilo).then(function(n){ pullTecev = false; return zabeleziUskl("p", n); }); }); }
function glavaIzPortala(r){
  var o = r.orgs || {}, cl = o.id ? CLIENTS.find(function(c){ return c.orgUuid === o.id; }) : null, potrjen = r.potrjeno === true;
  return { portalId: r.id, stevilka: (r.doc_seq || "") + "/" + (r.doc_year || String(r.doc_date || "").slice(0, 4)), datum: r.doc_date, ustvarjeno: r.created_at || null,
    strankaId: cl ? cl.id : (o.id ? kanonId(o) : ""), orgUuid: o.id || null,
    strankaNaziv: o.name || "", strankaPodjetje: o.legal_name || "", strankaNaslov: o.address || "", strankaDavcna: o.vat_id || "",
    izdal: r.issued_name || "", prevoz: r.transport === "izredni" ? "izredni" : "redni", kg: r.weight_kg == null ? "" : r.weight_kg,
    opombaStranka: r.opomba_stranka || "", opombaEvidenca: r.opomba_evidenca || "",
    popravil: r.popravil || null, popravljeno_at: r.popravljeno_at || null, potrjeno: potrjen, zaklenjen: potrjen };
}
function prevzemiGlavo(e, r){
  var n = glavaIzPortala(r), spremenjeno = false;
  Object.keys(n).forEach(function(k){ if(JSON.stringify(n[k]) !== JSON.stringify(e[k])){ e[k] = n[k]; spremenjeno = true; } });
  pozabiPopravke(e);
  return spremenjeno;
}
var _starejsi = 0;   // šteje spremembe starejših listov: tista med prenosom celega arhiva zahteva še enega
async function prenesiListe(){
  if(!portalNastavljen() || !portalAuth) return "Prijava v portal je potekla";
  if(navigator.onLine === false) return "Ni povezave";
  pullTecev = true; var starejsi = _starejsi;
  /* Osvežujejo se listi zadnjih 180 dni. Splet starejših ne hrani (shramba brskalnika je majhna in skupna s portalom),
     tablica (datoteke) hrani vse: cel arhiv prenese enkrat na dan in kadar kateri od starejših čaka na prenos. */
  var okno = oknoOd(), vse = !SPLET && (Math.abs(Date.now() - (settings.polni || 0)) > 72e6 ||
    !entries.some(function(e){ return e.syncedAt; }) || entries.some(function(e){ return e.syncedAt && (e.osveziIzPortala || e.postavkeZnova) && String(e.datum || "") < okno; }));
  var meja = vse ? "" : okno;
  var vrstice = await apiVse("delivery_notes?select=id,legacy_id,doc_year,doc_seq,doc_date,created_at,total_pieces,weight_kg,transport,issued_name,opomba_stranka,opomba_evidenca,popravil,popravljeno_at,potrjeno,orgs(id,name,legal_name,address,vat_id,legacy_id)" +
    "&deleted_at=is.null" + (meja ? "&doc_date=gte." + meja : "") + "&order=doc_date.desc,id");
  if(!vrstice.length && entries.some(function(e){ return e.syncedAt; })) return "";   // prazen odgovor (npr. račun brez pravic) ne izprazni naprave
  var sporni = null;
  if(entries.some(function(e){ return e.vSporu; })){
    sporni = {}; (await apiVse("delivery_note_conflicts?select=id,note_id&order=id")).forEach(function(k){ sporni[k.note_id] = true; });
  }
  /* od tu do prenosa postavk brez čakanja: vnos na napravi se vmes ne more spremeniti */
  var poKljucu = {}, postavke = {}, vrstica = {}, spremenjeno = false, urejaniId = editingId, urejani = entryById(editingId);
  vrstice.forEach(function(r){ poKljucu[r.legacy_id || ("p" + r.id)] = r; vrstica[r.id] = r; });
  entries = entries.filter(function(e){
    if(!e.syncedAt) return true;
    var r = poKljucu[e.id];
    if(!r){
      if(meja && String(e.datum || "") < meja && (!SPLET || e.id === editingId)) return true;   // starejši od okna: na tablici ostane, na spletu le, če je ravno v urejanju
      spremenjeno = true; return false;
    }
    if(sporni && e.vSporu && !sporni[r.id]){ delete e.vSporu; spremenjeno = true; }
    /* list, ki ga uporabnik prav zdaj ureja, se ne prepiše (in osnova se ne premakne) — spor zazna pošiljanje */
    if(e.id === editingId){ if(!!e.potrjeno !== (r.potrjeno === true)){ e.potrjeno = e.zaklenjen = r.potrjeno === true; spremenjeno = true; } return true; }
    if(prevzemiGlavo(e, r)) spremenjeno = true;
    if(e.kosovPortal == null) e.kosovPortal = e.skupajKosov;
    if(!istiCas(r.popravljeno_at, e.portalPopravljenoAt)) e.osveziIzPortala = true;
    if(e.osveziIzPortala || e.postavkeZnova || (r.total_pieces != null && r.total_pieces !== e.kosovPortal)) postavke[r.id] = e;
    return true;
  });
  /* listi, ki jih naprava še nima */
  var imamo = {}; entries.forEach(function(e){ imamo[e.id] = true; });
  vrstice.forEach(function(r){
    var k = r.legacy_id || ("p" + r.id); if(imamo[k]) return;
    var e = { id: k, postavke: [], skupajKosov: r.total_pieces || 0, saved: true, syncedAt: new Date().toISOString(), syncNapaka: null, prenesenIzPortala: true, osveziIzPortala: true };
    prevzemiGlavo(e, r); entries.push(e); postavke[r.id] = e; spremenjeno = true;
  });
  /* Postavke za nove in popravljene. Do uspešnega prenosa ostane oznaka osveziIzPortala: lista brez postavk
     (ali s starimi) aplikacija ne pokaže, ne natisne in ne da urejati. */
  var idi = Object.keys(postavke), napaka = "";
  for(var i = 0; i < idi.length && napaka !== "Ni povezave"; i += 100){
    var kos = idi.slice(i, i + 100);
    try{
      var poListu = {};
      (await apiVse("delivery_note_items?note_id=in.(" + kos.join(",") + ")&select=note_id,article_id,article_name,pieces&order=note_id,sort_order,id")).forEach(function(p){ (poListu[p.note_id] = poListu[p.note_id] || []).push(p); });
      kos.forEach(function(nid){
        var e = postavke[nid]; if(!e.syncedAt) return;   // medtem popravljen na napravi
        e.postavke = (poListu[nid] || []).map(function(p){ return { id: null, uuid: p.article_id || null, naziv: p.article_name, kosov: p.pieces }; });
        e.skupajKosov = vsotaKosov(e.postavke); e.kosovPortal = vrstica[nid].total_pieces;
        e.portalPopravljenoAt = vrstica[nid].popravljeno_at || null;
        delete e.osveziIzPortala; delete e.postavkeZnova;
      });
    }catch(x){ napaka = napakaBesedilo(x); }
  }
  zadnjiPoteg = Date.now();
  if(vse && !napaka && starejsi === _starejsi){ settings.polni = Date.now(); saveSettings(); }
  if(spremenjeno || idi.length){
    await saveEntries();
    if(urejaniId && editingId === urejaniId && !entryById(editingId)){ konecUrejanja(); toast("Spremni list " + (urejani ? urejani.stevilka + " " : "") + "je v portalu izbrisan"); }
    if(session) osveziVse();
  }
  return napaka;
}
function osveziIzPortala(){ osveziKatalog(); return potegniIzPortala(); }
function polnaSinh(){ osveziKatalog(); syncPush(); return potegniIzPortala().then(function(n){ if(!n) preveriRazlicico(); return n; }); }

/* ── nova različica (tablica se ne posodobi sama kot splet) ── */
var novaRazlicica = "", _razlicicaOb = 0;
async function preveriRazlicico(){
  if(SPLET || Date.now() - _razlicicaOb < 6 * 3600000) return;
  try{
    var r = await fetchT("https://portal.smartclean.si/tablica/verzija.json", { cache: "no-store" }, 12000), v = String((await r.json()).v || "");
    _razlicicaOb = Date.now();
    var a = v.split(".").map(Number), b = APP_VERZIJA.split(".").map(Number);
    novaRazlicica = (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])) ? v : ""; if(session) risiNogo();
  }catch(e){}
}

/* ── urnik ──
   Živa povezava (realtime) prinese spremembe takoj. Poteg celotnega arhiva je
   zavarovanje: vsakih 5 min, ko živa povezava deluje, sicer vsako minuto (prej
   vsakih 20 s ne glede na stanje — na telefonu veliko prenesenih podatkov). */
setInterval(function(){
  novDan();
  if(!portalAuth || !session) return;
  /* čakajoče pošlji takoj; po neuspehu (npr. stranke še ni v portalu) šele čez 2 min */
  if(entries.some(function(e){ return !e.syncedAt && !e.stevilkaZasedena; }) && Date.now() - _zadnjiNeuspeh > 120000) syncPush();
  if(document.visibilityState !== "visible") return;
  if(Date.now() - zadnjiPoteg > (rtZivo ? 300000 : 60000)){ osveziIzPortala(); preveriRazlicico(); }
  else risiSyncGumb();
}, 30000);
window.addEventListener("online", function(){ risiSyncGumb(); if(!portalAuth) return; try{ zaziviRealtime(); }catch(e){} polnaSinh(); });
window.addEventListener("offline", risiSyncGumb);
document.addEventListener("visibilitychange", function(){
  if(document.visibilityState !== "visible") return;
  novDan();
  if(!portalAuth || !session) return;
  if(!rtZivo){ try{ zaziviRealtime(); }catch(e){} }
  if(Date.now() - zadnjiPoteg > 15000) osveziIzPortala();
});

/* ══════════ TABLICA (Capacitor) ══════════ */
function nativnaPriprava(){
  if(!jeNativno()) return;
  $("izklopBtn").hidden = false;
  try{
    var App = Capacitor.Plugins.App;
    /* sistemski gumb »nazaj«: zapre odprto okno namesto izhoda iz aplikacije */
    App.addListener("backButton", function(){
      var pin = $("pinOkno"); if(pin){ $("pinPreklic").click(); return; }
      var top = odprtaOkna[odprtaOkna.length - 1];
      if(top){ if(top === "oknoPotrdi") $("ptNe").click(); else zapriOkno(top); return; }
      if(editingId){ cancelEdit(); return; }
      if(!$("prijavaObr").hidden && !$("acctBack").hidden) $("acctBack").click();
    });
    App.addListener("resume", function(){ if(shrambaZaklenjena) location.reload(); });
  }catch(e){}
}

/* Tablica brez dovoljenja za datoteke (npr. po ponovni namestitvi): stari podatki so
   v mapi Dokumenti, a jih aplikacija ne vidi. Ne nadaljuj (ne prepiši jih s praznimi). */
function pokaziZaklepShrambe(){
  var el = document.createElement("div"); el.className = "pin zaklep"; el.id = "zaklepShrambe";
  el.innerHTML = '<div class="pin-in"><div class="wordmark">Smart<span>Clean</span></div>' +
    '<div class="pin-ime">Aplikacija potrebuje dostop do datotek</div>' +
    '<button type="button" class="btn" id="zsOdpri">Odpri nastavitve</button></div>';
  document.body.appendChild(el);
  $("zsOdpri").onclick = function(){ try{ pdfPlugin().requestPermission(); }catch(e){} };
}

/* Prijava na nizkih telefonih: ob dotiku polja se slogan skrije, da polja ostanejo nad tipkovnico
   (iPhone bi sicer stran ob vsakem polju premaknil gor in nazaj dol). Samo ob dotiku. */
(function(){
  var a = $("prijava"); if(!a) return;
  var dotik = 0, ura = null;
  function jePolje(x){ return x && /^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName); }
  a.addEventListener("touchstart", function(e){ if(jePolje(e.target)) dotik = Date.now(); }, { passive: true, capture: true });
  a.addEventListener("focusin", function(e){ if(!jePolje(e.target)) return; clearTimeout(ura); if(Date.now() - dotik < 1200 && window.innerHeight < 780) a.classList.add("auth-tipk"); });
  a.addEventListener("focusout", function(){ clearTimeout(ura); ura = setTimeout(function(){ if(!jePolje(document.activeElement) || !a.contains(document.activeElement)) a.classList.remove("auth-tipk"); }, 300); });
})();

/* ══════════ ZAGON ══════════ */
(async function init(){
  setTimeout(function(){
    if(!$("prijava").hidden || !$("app").hidden || $("zaklepShrambe")) return;
    try{ window.scBootDone(); }catch(e){}
    showAccountLogin("Strežnik se ne odziva. Preverite, ali ima naprava internet.");
  }, 32000);
  try{
    nativnaPriprava();
    await loadSettings(); applyTheme();
    await loadProfs(); await loadClients(); await loadEntries(); await loadPortalAuth();
    await ensurePdfPerm();
    buildKeypad(); risiIskanje();
    if(shrambaZaklenjena){ pokaziZaklepShrambe(); return; }
    try{ realtimeKlient(); }catch(e){}
    if(SPLET){ await spletZacni(); return; }
    /* tablica: zadnji uporabnik vstopi sam (brez kode); izbira profilov le, če ga ni */
    var zadnji = settings.zadnjiProfil && savedProfs.find(function(p){ return p.email === settings.zadnjiProfil && p.refresh_token; });
    if(zadnji && vstopiZadnjega(zadnji)) return;
    if(!session && $("prijava").hidden) prikaziProfile();
  }finally{
    requestAnimationFrame(function(){ try{ window.scBootDone(); }catch(e){} });
  }
})();

/* za preizkuse (samo branje stanja) */
window.__pralnica = { verzija: APP_VERZIJA, varianta: VARIANTA, stanje: function(){
  return { entries: entries, CLIENTS: CLIENTS, profili: savedProfs.map(function(p){ return p.name; }), session: session, portal: !!portalAuth, rtZivo: rtZivo,
  okna: Object.keys(_okna).map(function(k){ return k + (_okna[k].zapiram ? ":zapiram" : "") + (_okna[k].morf ? ":raste" : ""); }), odprta: odprtaOkna.slice() }; } };
})();
