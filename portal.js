/* SmartClean portal */
(function () {

  const $ = id => document.getElementById(id);
  // različica strani (index.html naloži portal.js?v=…): primerja se z APP_VERZIJA — stara stran z novo kodo se enkrat naloži znova
  var _STRAN_V = (function () { try { var m = /[?&]v=([^&#]+)/.exec((document.currentScript && document.currentScript.src) || ''); return m ? decodeURIComponent(m[1]) : ''; } catch (e) { return ''; } })();
  // Stara ikona na začetnem zaslonu (»black-translucent«): trak na vrhu je višji od 12 px (sega pod uro).
  try { var _vrh = document.getElementById('sc-vrh'); if (_vrh && _vrh.getBoundingClientRect().height > 20) document.documentElement.classList.add('sc-pod-uro'); } catch (e) {}
  const cfg = window.SC_CONFIG || {};
  const createClient = window.supabase.createClient;
  function escape_(s) {
    return String(s !== null && s !== void 0 ? s : '').replace(/[&<>"']/g, c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[c]);
  }
  // Skupni oblikovalniki: toLocaleString z možnostmi ob vsakem klicu zgradi novega (seznam 3000 kosov bi stal pol sekunde)
  const FM_ST = new Intl.NumberFormat('sl-SI', { useGrouping: 'always' });   // 'always': tisočice tudi pri štirih števkah (1.616 ob 12.640)
  const FM_CENA = new Intl.NumberFormat('sl-SI', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
  const FM_DAN = new Intl.DateTimeFormat('sl-SI', { day: 'numeric', month: 'numeric', year: 'numeric' });
  const FM_URA = new Intl.DateTimeFormat('sl-SI', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Ljubljana' });
  const FM_DANURA = new Intl.DateTimeFormat('sl-SI', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Ljubljana' });
  const fmCas = (f, t) => isNaN(t) ? '—' : f.format(t);   // neveljaven datum bi sicer ustavil izris
  const stevilo = n => FM_ST.format(Number(n || 0));
  const datum = d => d ? fmCas(FM_DAN, new Date(d + 'T00:00:00')) : '—';
  // Obdobje na zaslonu: skupni mesec in letošnje leto se ne ponavljata (dokumenti imajo polna datuma)
  function obdobje(od, doo) {
    if (od === doo) return datum(od);
    const a = od.split('-').map(Number), b = doo.split('-').map(Number);
    if (a[0] !== b[0]) return datum(od) + ' – ' + datum(doo);
    return (a[2] + '.' + (a[1] === b[1] ? '–' : ' ' + a[1] + '. – ') + b[2] + '. ' + b[1] + '.' + (b[0] === slo().getFullYear() ? '' : ' ' + b[0])).replace(/ /g, '\u00a0');
  }
  const datumcas = d => d ? fmCas(FM_DANURA, new Date(d)) : '';

  /* ── tema (svetlo / temno / samodejno) ────────────────────────────── */
  function temaPref() { try { return localStorage.getItem('sc-portal-theme') || 'dark'; } catch (e) { return 'dark'; } }
  function autoTemna() { const h = new Date().getHours(); return !(h >= 7 && h < 19); }
  function uporabiTemo() {
    const p = temaPref();
    const eff = p === 'auto' ? (autoTemna() ? 'dark' : 'light') : (p === 'light' ? 'light' : 'dark');
    var de = document.documentElement;
    if (de.dataset.theme && de.dataset.theme !== eff) {
      // Prehod teme (4.67, od začetka): ne prehaja vsak element posebej (podedovana barva besedila je zato zaostajala),
      // ampak se zvezno spremenijo SAMI barvni žetoni (--bg, --ink, --surface …, registrirani z @property v portal.css).
      // Vsi elementi v vsakem trenutku dobijo isto vmesno barvo → cel zaslon hkrati. Barva sistemskih pasov
      // (theme-color) se med prehodom posodablja sproti z isto krivuljo; na koncu Safari pasova še enkrat vzorči.
      var mirno = false; try { mirno = !de.classList.contains('zm-polno') && (matchMedia('(prefers-reduced-motion: reduce)').matches || de.classList.contains('zm-brez-anim')); } catch (e) {}
      var animira = !mirno && _temaZetoniAnimirani();
      clearTimeout(de._temaUra); cancelAnimationFrame(de._temaRaf || 0);
      if (!animira) {
        de.classList.add('sc-notrans');
        de.dataset.theme = eff; nastaviPas(eff === 'light' ? '#ffffff' : '#0a0a0a');
        void de.offsetWidth; osveziPasove();
        requestAnimationFrame(function () { requestAnimationFrame(function () { de.classList.remove('sc-notrans'); }); });
        return;
      }
      var od = getComputedStyle(de).getPropertyValue('--bg').trim() || (eff === 'light' ? '#0a0a0a' : '#ffffff');
      var cilj = eff === 'light' ? '#ffffff' : '#0a0a0a', t0 = performance.now(), D = TEMA_MS;
      de.classList.add('sc-tema-anim');
      void de.offsetWidth;
      de.dataset.theme = eff;
      // Vrstico z uro v aplikaciji z začetnega zaslona barva sistem po theme-color → sproti z isto krivuljo.
      // V Safariju pas vzorči stran sam (sproti); sprotno menjanje theme-color bi tam prehod strani zmotilo.
      if (de.classList.contains('sc-sam')) (function korak(now) {
        var x = Math.min(1, (now - t0) / D);
        nastaviPas(mesajBarvo(od, cilj, temaKrivulja(x)));
        if (x < 1) de._temaRaf = requestAnimationFrame(korak);
      })(t0);
      de._temaUra = setTimeout(function () { de.classList.remove('sc-tema-anim'); nastaviPas(cilj); osveziPasove(); }, D + 60);
    } else {
      de.dataset.theme = eff; nastaviPas(eff === 'light' ? '#ffffff' : '#0a0a0a');
    }
  }
  var TEMA_MS = 320;
  // ista krivulja kot prehod žetonov v CSS (cubic-bezier(.4,0,.2,1)) — pas ob uri in stran se spreminjata skupaj
  function temaKrivulja(x) {
    var lo = 0, hi = 1, t = x;
    for (var i = 0; i < 20; i++) { var u = 1 - t, bx = 3 * u * u * t * .4 + 3 * u * t * t * .2 + t * t * t; if (Math.abs(bx - x) < 1e-4) break; if (bx < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    var v = 1 - t; return 3 * v * t * t * 1 + t * t * t + 0 * v * v * t;
  }
  function hexRgb(c) {
    c = String(c).trim();
    var m = c.match(/^#([0-9a-f]{6})$/i); if (m) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
    m = c.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i); if (m) return [+m[1], +m[2], +m[3]];
    return [10, 10, 10];
  }
  function mesajBarvo(a, b, t) {
    var x = hexRgb(a), y = hexRgb(b);
    return '#' + [0, 1, 2].map(function (k) { return ('0' + Math.round(x[k] + (y[k] - x[k]) * t).toString(16)).slice(-2); }).join('');
  }
  function nastaviPas(barva) { try { var mc = document.querySelector('meta[name="theme-color"]'); if (mc) mc.setAttribute('content', barva); } catch (e) {} }
  // ali brskalnik zna zvezno spreminjati registrirane barvne žetone (@property): sicer hipna menjava
  function _temaZetoniAnimirani() {
    if (_temaZetoniAnimirani.v != null) return _temaZetoniAnimirani.v;
    var v = false;
    try { v = !!(window.CSS && CSS.registerProperty) && getComputedStyle(document.documentElement).getPropertyValue('--tema-test').trim() === 'rgb(1, 2, 3)'; } catch (e) {}
    return (_temaZetoniAnimirani.v = v);
  }
  // Safari (iPhone) barve spodnjega pasu po spremembi teme sam ne osveži: vzame jo iz fiksnega elementa ob
  // spodnjem robu (odprt meni) ali iz strani in jo ponovno oceni šele ob spremembi geometrije ali pomiku.
  // Neviden sunek (1 px za en okvir) ga prisili, da pas pobarva v novo barvo.
  function osveziPasove() {
    try {
      var sd = $('side'); if (sd && sd.classList.contains('on')) { sd.style.visibility = 'hidden'; requestAnimationFrame(function () { requestAnimationFrame(function () { sd.style.visibility = ''; }); }); }
      var y = window.scrollY, gor = y > 0 ? -1 : 1;
      window.scrollTo(0, y + gor); requestAnimationFrame(function () { window.scrollTo(0, y); });
    } catch (e) {}
  }
  // stanje, ki ga kaže barva gumba, še za bralnik zaslona
  function gumbStanje(kje) { kje.querySelectorAll('.seg-b,.tema-b,.adm-tabs .pris-tab').forEach(b => b.setAttribute('aria-pressed', b.classList.contains('on'))); }
  function oznaciTemo() {
    const p = temaPref();
    document.querySelectorAll('[data-tema]').forEach(b => b.classList.toggle('on', b.dataset.tema === p)); gumbStanje(document);
  }
  function nastaviTemo(pref) { try { localStorage.setItem('sc-portal-theme', pref); } catch (e) {} uporabiTemo(); oznaciTemo(); if (typeof shraniNastavitve === 'function') shraniNastavitve(); }
  uporabiTemo();

  /* ── PWA namestitev ──────────────────────────────────────────────── */
  let _pwaPrompt = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    _pwaPrompt = e;
    const b = $('pwaInstall');
    if (b) b.style.display = '';
  });
  window.addEventListener('appinstalled', () => {
    _pwaPrompt = null;
    const b = $('pwaInstall'); if (b) b.style.display = 'none';
    const h = $('pwaHint'); if (h) h.textContent = 'Aplikacija je nameščena';
  });

  $('themeBtn').addEventListener('click', () => {
    nastaviTemo(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  { var _tba = $('themeBtnAuth'); if (_tba) _tba.addEventListener('click', () => { nastaviTemo(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); }); }

  /* ── samodejna prijava (segment kot redni/izredni na tablici) ─────── */
  function autoLoginOn() { try { return localStorage.getItem('sc-autologin') !== '0'; } catch (e) { return true; } }
  function nastaviAuto(on) { try { localStorage.setItem('sc-autologin', on ? '1' : '0'); } catch (e) {} }
  function osveziAutoSege() {
    const on = autoLoginOn();
    document.querySelectorAll('.auto-seg').forEach(seg => {
      seg.querySelectorAll('.seg-b').forEach(b => b.classList.toggle('on', (b.dataset.auto === '1') === on));
    });
  }
  (function initAutoSeg() {
    document.querySelectorAll('.auto-seg .seg-b').forEach(b => b.addEventListener('click', () => {
      nastaviAuto(b.dataset.auto === '1');
      osveziAutoSege();
    }));
    osveziAutoSege();
  })();

  /* ── pogled: seznam / mreža (Arhiv, Fakture, Ceniki, Stranke) ─────── */
  function pogledPref() { try { return localStorage.getItem('sc-view') === 'grid' ? 'grid' : 'list'; } catch (e) { return 'list'; } }
  function uporabiPogled() {
    var de = document.documentElement, prej = de.dataset.view, v = pogledPref();
    de.dataset.view = v;
    // Prisotnost ima v mreži drugačno zgradbo kartic (naslovnica) kot strnjen seznam → ob preklopu jo izriši znova
    if (prej && prej !== v) { var pl = document.getElementById('prisList'); if (pl && pl.querySelector('.pris-zap')) prisRender(); }
  }
  function osveziPogledSege() {
    const v = pogledPref();
    document.querySelectorAll('.pogled-seg').forEach(seg => seg.querySelectorAll('.seg-b').forEach(b => b.classList.toggle('on', b.dataset.view === v))); gumbStanje(document);
  }
  function nastaviPogled(v) { try { localStorage.setItem('sc-view', v === 'grid' ? 'grid' : 'list'); } catch (e) {} uporabiPogled(); osveziPogledSege(); { const _s = document.querySelector('.sec:not(.hidden)'); if (_s) secVstop(_s, 'sec-pogled'); } if (typeof shraniNastavitve === 'function') shraniNastavitve(); }
  (function initPogled() {
    document.querySelectorAll('.pogled-seg .seg-b').forEach(b => b.addEventListener('click', () => nastaviPogled(b.dataset.view)));
    uporabiPogled(); osveziPogledSege();
  })();
  /* ── Zmogljivost (le na tej napravi, ne sinhronizira se): drsnik Varčno / Uravnoteženo / Zmogljivo ──
     Varčno izklopi animacije, zameglitev (backdrop-filter je za šibke grafične čipe najdražji), teksturo
     kartic (šum SVG z mešanjem barv na vsaki kartici) in nalaganje razdelkov vnaprej (podatki ob zagonu).
     Uravnoteženo (prej Samodejno): šibka naprava (≤ 1 GB pomnilnika, 2–3 GB s ≤ 4 jedri ali ≤ 2 jedri) vse izklopi; varčevanje s podatki
     izklopi le nalaganje vnaprej, želja po manj gibanja le animacije. Jedra na napravah Apple ne štejejo (iOS jih
     skriva in vrne 2), Chrome pomnilnik zaokroži navzdol (3 GB → 2). */
  var ZM_KLJUCI = ['anim', 'steklo', 'tekstura', 'vnaprej'];
  function zmSibka() {
    try {
      var mem = navigator.deviceMemory, jed = navigator.hardwareConcurrency, apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent || '');
      if (mem && mem < 2) return true;
      if (mem && mem <= 2 && jed && jed <= 4) return true;
      if (!apple && jed && jed <= 2) return true;
    } catch (e) {}
    return false;
  }
  function zmSamodejno() {
    var s = zmSibka(), p = false, m = false;
    try { p = !!(navigator.connection && navigator.connection.saveData); m = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
    return { anim: !s && !m, steklo: !s, tekstura: !s, vnaprej: !s && !p };
  }
  function zmBeri() {
    var z = null; try { z = JSON.parse(localStorage.getItem('sc-zmogljivost') || 'null'); } catch (e) {}
    if (!z || ['auto', 'polno', 'varcno'].indexOf(z.nacin) < 0) z = { nacin: 'auto' };   // »po meri« (stikala do 4.80) → Uravnoteženo
    var vse = z.nacin === 'polno' ? true : z.nacin === 'varcno' ? false : null, sam = z.nacin === 'auto' ? zmSamodejno() : null;
    var r = { nacin: z.nacin };
    ZM_KLJUCI.forEach(function (k) { r[k] = sam ? sam[k] : vse != null ? vse : z[k] !== false; });
    return r;
  }
  function zmUporabi() {
    var z = zmBeri(), de = document.documentElement;
    de.classList.toggle('zm-brez-anim', !z.anim);
    de.classList.toggle('zm-polno', z.nacin === 'polno');
    de.classList.toggle('zm-brez-stekla', !z.steklo);
    de.classList.toggle('zm-brez-teksture', !z.tekstura);
    return z;
  }
  // manj gibanja: sistemska želja ali Zmogljivost → Animacije izklopljene (vse animacije v JS to preverijo); Zmogljivo ima prednost pred sistemsko željo
  function manjGibanja() { try { var de = document.documentElement; if (de.classList.contains('zm-polno')) return false; return de.classList.contains('zm-brez-anim') || !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }
  var GIB_KRIVULJA = 'cubic-bezier(.32,.72,0,1)';   // ista kot --gib v portal.css
  // Zavihki, segmenti, izbira teme: poudarek zdrsne od prejšnjega gumba do novega, namesto da bi ena podlaga ugasnila in druga zasvetila.
  // Izmerimo ob kliku, tablet postavimo tik pred izrisom, po koncu ga ni več — zavihkov ni treba prilagajati.
  document.addEventListener('click', function (e) {
    var g = e.target.closest && e.target.closest('.pris-tab,.seg-b,.tema-b'), sk = g && g.parentElement;
    if (!g || !sk.matches('.pris-tabs,.seg,.tema-izbira') || manjGibanja()) return;
    var star = sk.querySelector(':scope > .on'), tece = sk.querySelector(':scope > .gib-tablet');
    if (!star || star === g) return;
    var x0 = star.offsetLeft, y0 = star.offsetTop, w0 = star.offsetWidth;
    if (tece) { var r = tece.getBoundingClientRect(), k = sk.getBoundingClientRect(); x0 = r.left - k.left; y0 = r.top - k.top; w0 = r.width; tece.remove(); }
    requestAnimationFrame(function () {
      var sk2 = sk.matches('.sk-tabs') ? document.querySelector('.sec:not(.hidden) .sk-tabs') : sk;   // zavihki skupine so v vsakem razdelku svoji
      var nov = sk2 && sk2.isConnected && sk2.querySelector(':scope > .on'); if (!nov) return;
      var x = nov.offsetLeft, y = nov.offsetTop, w = nov.offsetWidth; if (x === x0 && y === y0) return;
      var t = document.createElement('i'); t.className = 'gib-tablet';
      t.style.cssText = 'left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + nov.offsetHeight + 'px';
      sk2.classList.add('gib-drsi'); sk2.appendChild(t);
      var konec = function () { if (!t.parentNode) return; sk2.classList.add('gib-mir'); sk2.classList.remove('gib-drsi'); t.remove(); void sk2.offsetWidth; sk2.classList.remove('gib-mir'); };
      t.animate([{ transform: 'translate(' + (x0 - x) + 'px,' + (y0 - y) + 'px)', width: w0 + 'px' }, { transform: 'none', width: w + 'px' }], { duration: 400, easing: GIB_KRIVULJA }).finished.then(konec, konec);
    });
  }, true);
  document.addEventListener('touchstart', function () {}, { passive: true });   // brez tega iOS na dotik ne vklopi :active (odziv gumbov in kartic)
  // drsnik: Varčno = vse izklopljeno, Uravnoteženo = vse, kar naprava zmore (zmSamodejno), Zmogljivo = vse vklopljeno
  var ZM_STOPNJE = ['varcno', 'auto', 'polno'], ZM_IMENA = ['Varčno', 'Uravnoteženo', 'Zmogljivo'];
  function zmOznaci() {
    var z = zmBeri(), i = ZM_STOPNJE.indexOf(z.nacin), dr = document.getElementById('zmDrsnik');
    document.querySelectorAll('[data-zm]').forEach(function (b) { b.classList.toggle('on', b.dataset.zm === z.nacin); });
    if (dr) { dr.style.setProperty('--zm-x', i / 2); dr.setAttribute('aria-valuenow', i); dr.setAttribute('aria-valuetext', ZM_IMENA[i]); }
  }
  function zmNastavi(nacin) {
    try { localStorage.setItem('sc-zmogljivost', JSON.stringify({ nacin: nacin })); } catch (e) {}
    zmUporabi(); zmOznaci();
  }
  (function initZmogljivost() {
    zmUporabi();
    document.querySelectorAll('[data-zm]').forEach(function (b) { b.addEventListener('click', function () { zmNastavi(b.dataset.zm); }); });   // tudi glasovno upravljanje (»klikni Varčno«)
    var dr = document.getElementById('zmDrsnik');
    if (dr) {   // stopnja najbližje prstu ali miški; puščice, Home in End s tipkovnico
      var izberi = function (i) { i = Math.max(0, Math.min(2, i)); if (ZM_STOPNJE[i] !== zmBeri().nacin) zmNastavi(ZM_STOPNJE[i]); };
      var izX = function (x) { var r = dr.getBoundingClientRect(), rob = parseFloat(getComputedStyle(dr).getPropertyValue('--zm-rob')) || 36; return Math.round(Math.max(0, Math.min(1, (x - r.left - rob) / Math.max(1, r.width - 2 * rob))) * 2); };
      // miška: izbira ob pritisku in vleka z gumbom; prst: dotik ali vodoravna vleka (navpično se stran pomika naprej)
      var st = null, konec = function () { st = null; dr.classList.remove('vlecem'); };
      var vleci = function (e) { st.vlece = true; dr.classList.add('vlecem'); try { dr.setPointerCapture(e.pointerId); } catch (x) {} };
      dr.addEventListener('pointerdown', function (e) {
        if (e.button) return;
        st = { id: e.pointerId, x: e.clientX, y: e.clientY, mis: e.pointerType === 'mouse', vlece: false };
        if (st.mis) { vleci(e); izberi(izX(e.clientX)); }
      });
      dr.addEventListener('pointermove', function (e) {
        if (!st || e.pointerId !== st.id) return;
        if (st.mis && !(e.buttons & 1)) { konec(); return; }
        if (!st.vlece) { var dx = Math.abs(e.clientX - st.x); if (dx > 8 && dx > Math.abs(e.clientY - st.y)) vleci(e); else return; }
        izberi(izX(e.clientX));
      });
      dr.addEventListener('pointerup', function (e) {
        if (!st || e.pointerId !== st.id) return;
        if (!st.vlece && Math.abs(e.clientX - st.x) < 8 && Math.abs(e.clientY - st.y) < 8) izberi(izX(e.clientX));   // dotik
        konec();
      });
      dr.addEventListener('pointercancel', konec);
      dr.addEventListener('lostpointercapture', function (e) { if (e.target === dr && st && st.vlece) konec(); });   // ne ob prevzemu od stopnje (prst jo zajame sam)
      dr.addEventListener('keydown', function (e) {
        var i = ZM_STOPNJE.indexOf(zmBeri().nacin);
        var k = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: 2 }[e.key];
        if (k != null) { e.preventDefault(); izberi(k); }
      });
    }
    zmOznaci();
  })();
  // ── Sinhronizacija nastavitev med napravami (shranjeno v profil uporabnika) ──
  var SINH_KLJUCI = ['sc-portal-theme', 'sc-view', 'sc-menu-order', 'sc-cust-order'];
  function zberiNastavitve() { var o = {}; SINH_KLJUCI.forEach(function (k) { try { var v = localStorage.getItem(k); if (v != null) o[k] = v; } catch (e) {} }); return o; }
  function uporabiNastavitve(o) { if (!o || typeof o !== 'object') return; SINH_KLJUCI.forEach(function (k) { if (o[k] != null) { try { localStorage.setItem(k, o[k]); } catch (e) {} } }); }
  var _shraniNastT = null;
  function shraniNastavitve() {
    if (!JAZ) return;
    clearTimeout(_shraniNastT);
    _shraniNastT = setTimeout(function () {
      var n = zberiNastavitve();
      try {
        sb.rpc('shrani_nastavitve', { n: n }).then(function (r) {
          if (r && r.error) { try { sb.from('profiles').update({ nastavitve: n }).eq('id', JAZ).then(function () {}, function () {}); } catch (e) {} }
        }, function () {});
      } catch (e) {}
    }, 400);
  }

  /* ── nastavitve ───────────────────────────────────────────────────── */
  let KEY = cfg.key && !cfg.key.startsWith('TUKAJ') ? cfg.key : null;
  let URL_ = cfg.url || null;
  if (!KEY) {
    try {
      KEY = localStorage.getItem('sc-portal-key');
    } catch (e) {}
  }
  if (!URL_) {
    try {
      URL_ = localStorage.getItem('sc-portal-url');
    } catch (e) {}
  }
  if (!KEY || !URL_) {
    $('loginForm').style.display = 'none';
    const box = document.createElement('div');
    box.innerHTML = '<div class="field"><label for="kUrl">Naslov projekta</label>' + '<input type="text" id="kUrl" value="' + escape_(URL_ || '') + '" placeholder="https://….supabase.co"/></div>' + '<div class="field"><label for="kKey">Publishable key</label>' + '<input type="text" id="kKey" placeholder="sb_publishable_…"/></div>' + '<button type="button" class="btn" id="kSave">Shrani in nadaljuj</button>';
    $('loginForm').parentNode.insertBefore(box, $('loginMsg'));
    { const _sub = document.querySelector('.sub'); if (_sub) _sub.textContent = 'Portal še ne ve, kje je vaša baza. Vpišite podatke iz Supabase → Project Settings → API Keys.'; }
    $('kSave').addEventListener('click', () => {
      const u = document.getElementById('kUrl').value.trim();
      const k = document.getElementById('kKey').value.trim();
      if (!/^https:\/\/.+\.supabase\.co\/?$/.test(u) || !k.startsWith('sb_publishable_')) {
        const m = $('loginMsg');
        m.className = 'msg bad show';
        m.textContent = !k.startsWith('sb_publishable_') ? 'Ključ se mora začeti s sb_publishable_. Če se začne s sb_secret_, je napačen in ne sme v brskalnik.' : 'Naslov mora izgledati kot https://nekaj.supabase.co';
        return;
      }
      try {
        localStorage.setItem('sc-portal-url', u.replace(/\/$/, ''));
        localStorage.setItem('sc-portal-key', k);
      } catch (e) {}
      location.reload();
    });
  }
  /* ══════════ POVEZAVA (kot Discord) ══════════
     Ko baza ni dosegljiva (brez interneta, prekinjena povezava), je pod zgornjo vrstico trak »Ni povezave«.
     Portal sam preverja čez 2, 4, 8 … do 10 s, med zagonom do 4 s (»Poskusi zdaj« takoj); ob vrnitvi trak za trenutek pozeleni
     in podatki se osvežijo (seznami, čipi, živi kanal). Zazna: »offline« brskalnika in neuspel klic v bazo.
     Počasna povezava: ko zahteva visi več kot 6 s ali živi kanal ne dobi odgovora na utrip, portal izmeri
     majhno zahtevo (zdravje baze); traja več kot 2,5 s → trak »Počasna povezava« (počasna poizvedba na
     hitri povezavi traku ne prižge).
     Trak je v zgornji vrstici, nikoli čez zgornji rob zaslona (iOS, #sc-vrh). */
  var POV = { stanje: 'ok', cakaj: 2000, ura: null, tik: null, do: 0, el: null, merim: false, pocasiUra: null, vidno: 0 };
  var _izvFetch = window.fetch.bind(window);
  // Branje (GET, bralne funkcije) ob izpadu ne vrne napake: počaka, da je povezava spet tu, in se ponovi — nalaganje teče,
  // trak pove, zakaj (kot v aplikacijah). Prej je razdelek pokazal »Napaka: Load failed«, zagon pa prijavo.
  // Pisanje se ne ponavlja samo (napaka gre uporabniku, ki odloči).
  function povFetch(vir, opt) {
    if (jeVarnoPonoviti(vir, opt)) return povBeriVztrajno(vir, opt);
    return povZeton(vir, opt, false).then(function (o) { if (!o) { povNapaka(); throw new TypeError('Failed to fetch'); } return povPisi(vir, o); });
  }
  // Pisanje brez odgovora ne drži okna: ob izpadu (ali po 30 s) se konča z napako povezave in uporabnik odloči.
  // Nalaganje datotek meje nima: velika datoteka na počasni povezavi sme trajati.
  var _povPise = [];
  function povPisi(vir, opt) {
    var u = String((vir && vir.url) || vir || '');
    if (!URL_ || u.indexOf(URL_) !== 0 || u.indexOf('/storage/v1/') >= 0) return povFetchEnkrat(vir, opt);
    var ctl = new AbortController(), zunanji = opt && opt.signal, z = { t0: Date.now(), poteklo: false };
    z.konec = function () { z.poteklo = true; ctl.abort(); };
    if (zunanji) { if (zunanji.aborted) ctl.abort(); else zunanji.addEventListener('abort', function () { ctl.abort(); }); }
    var ura = setTimeout(z.konec, 30000), pospravi = function () { clearTimeout(ura); var i = _povPise.indexOf(z); if (i >= 0) _povPise.splice(i, 1); };
    _povPise.push(z);
    return povFetchEnkrat(vir, Object.assign({}, opt || {}, { signal: ctl.signal })).then(function (r) { pospravi(); return r; },
      function (e) { pospravi(); throw z.poteklo ? new TypeError('Failed to fetch') : e; });
  }
  // Seja, ki se med izpadom ni mogla osvežiti: supabase bi zahtevo prijavljene osebe poslal z javnim ključem in baza bi
  // odgovorila s praznim seznamom ali »ni dovoljenja«. Zahteva zato počaka na veljaven žeton (pisanje: napaka povezave).
  // Vrne možnosti s pravim žetonom ali null (žetona še ni). znova: ponovljena zahteva, njen žeton je medtem lahko potekel.
  function povPrijavljen() { try { return !!JAZ; } catch (e) { return false; } }
  async function povZeton(vir, opt, znova) {
    var u = String((vir && vir.url) || vir || '');
    if (!URL_ || u.indexOf(URL_) !== 0 || u.indexOf('/auth/v1/') >= 0 || !opt || !opt.headers || !povPrijavljen()) return opt || {};
    var gl = new Headers(opt.headers), zdaj = gl.get('Authorization') || '';
    if (!znova && zdaj && zdaj !== 'Bearer ' + KEY) return opt;
    if (POV.stanje === 'ni') return null;
    if (zdaj === 'Bearer ' + KEY) povSejaZnova();
    var s = null; try { s = await sb.auth.getSession(); } catch (e) { return null; }
    if (s && s.error) { POV.brezSeje = true; return null; }
    var z = s && s.data && s.data.session && s.data.session.access_token;
    if (z) gl.set('Authorization', 'Bearer ' + z);   // brez shranjene seje (odjava drugje) gre zahteva, kot je: portal se ob tem naloži znova
    return Object.assign({}, opt, { headers: gl });
  }
  // supabase-js si neuspelo osvežitev seje zapomni za minuto; ko je povezava spet tu, naj poskusi takoj
  function povSejaZnova() { try { if (sb && sb.auth && sb.auth.lastRefreshFailure) sb.auth.lastRefreshFailure = null; } catch (e) {} }
  function jeVarnoPonoviti(vir, opt) {
    var u = String((vir && vir.url) || vir || '');
    if (!URL_ || u.indexOf(URL_) !== 0 || u.indexOf('/functions/v1/') >= 0) return false;
    var m = String((opt && opt.method) || (vir && vir.method) || 'GET').toUpperCase();
    if (m === 'GET' || m === 'HEAD') return true;
    var i = u.indexOf('/rest/v1/rpc/'); if (i < 0) return false;
    var fn = u.slice(i + 13).split('?')[0];
    return !!DELI_BRALNE[fn] && fn.indexOf('touch_') !== 0;   // utrip prisotnosti se ne nabira med izpadom
  }
  var _povCakalci = [];
  function povObNazaj(f) { _povCakalci.push(f); return function () { var i = _povCakalci.indexOf(f); if (i >= 0) _povCakalci.splice(i, 1); }; }
  function povJavi() { _povCakalci.splice(0).forEach(function (f) { try { f(); } catch (e) {} }); }
  // počakaj, da baza spet odgovarja: med izpadom do vrnitve povezave; po eni spodleteli zahteva preveri bazo
  // (dosegljiva → znova po kratkem, rastočem premoru; sicer izpad in čakanje)
  function povPocakaj(premor) {
    return new Promise(function (ok) {
      var enkrat = false;
      function naprej(ms) { if (enkrat) return; enkrat = true; povSejaZnova(); setTimeout(ok, ms); }
      if (POV.stanje === 'ni' || POV.stanje === 'povezujem') { povObNazaj(function () { naprej(300); }); return; }
      povPreveri(8000).then(function (dela) {
        if (dela) { naprej(premor || 800); return; }
        povIzpad(); povObNazaj(function () { naprej(300); });
      });
    });
  }
  function povBeriVztrajno(vir, opt) {
    var zunanji = opt && opt.signal;
    return new Promise(function (ok, ne) {
      var konec = false, ctl = null, sami = false, odj = null, premor = 800, t0 = 0, ponovno = false;
      function zakljuci(f, v) { if (konec) return; konec = true; if (odj) odj(); if (zunanji) zunanji.removeEventListener('abort', prekinjeno); f(v); }
      function prekinjeno() { sami = false; if (ctl) ctl.abort(); zakljuci(ne, new DOMException('Prekinjeno', 'AbortError')); }
      if (zunanji) { if (zunanji.aborted) { ne(new DOMException('Prekinjeno', 'AbortError')); return; } zunanji.addEventListener('abort', prekinjeno); }
      function cakaj() { povPocakaj(premor).then(function () { premor = Math.min(15000, premor * 2); poskusi(); }); }
      function poskusi() {
        if (konec) return;
        var zn = ponovno; ponovno = true;
        povZeton(vir, opt, zn).then(function (o) { if (konec) return; if (o) poslji(o); else cakaj(); }, function (e) { zakljuci(ne, e); });
      }
      function poslji(moznosti) {
        ctl = new AbortController(); sami = false; t0 = Date.now();
        // zahteva, ki visi iz časa izpada: ko se povezava vrne, jo prekini in pošlji znova
        if (odj) odj();
        odj = povObNazaj(function () { odj = null; if (!konec && Date.now() - t0 > 1500) { sami = true; ctl.abort(); } });
        povFetchEnkrat(vir, Object.assign({}, moznosti || {}, { signal: ctl.signal })).then(function (r) { zakljuci(ok, r); }, function (e) {
          if (konec) return;
          if (sami) { poskusi(); return; }
          if ((zunanji && zunanji.aborted) || (e && e.name === 'AbortError')) { zakljuci(ne, e); return; }
          if (premor >= 3200) povPocasi();   // baza odgovarja na preverjanje, ta zahteva pa ponavljajo pada: vsaj povej, da traja
          cakaj();
        });
      }
      poskusi();
    });
  }
  function povFetchEnkrat(vir, opt) {
    var visi = setTimeout(povMeri, window.__SC && window.__SC.zaganjam ? 3000 : 6000), pise = jePisanje(vir, opt);   // med zagonom čaka zagonski zaslon: hitreje povej, zakaj
    return _izvFetch(vir, opt).then(function (r) { clearTimeout(visi); if (pise) pozabiDeli(); if (POV.stanje === 'ni' || POV.stanje === 'povezujem') povNazaj(); return povOdgovor(vir, opt, r); },
      function (e) { clearTimeout(visi); if (pise) pozabiDeli(); if (!(e && e.name === 'AbortError')) povNapaka(); throw e; });
  }
  // Ura naprave se lahko razlikuje od strežnikove. Rok žetona zato velja po uri naprave (knjižnica ga izračuna sama, kadar v odgovoru
  // ne piše), zahteva, ki jo strežnik zavrne zaradi poteklega žetona, pa gre enkrat znova z novim: izvedena ni bila, zato tudi pisanje.
  var _povNov = null;
  function povNovZeton(star) {
    if (!_povNov) {
      var spusti = function () { _povNov = null; };
      _povNov = sb.auth.getSession().then(function (s) {
        var z = s && s.data && s.data.session && s.data.session.access_token; if (z && z !== star) return z;
        return sb.auth.refreshSession().then(function (n) { return n && n.data && n.data.session && n.data.session.access_token; });
      });
      _povNov.then(spusti, spusti);
    }
    return _povNov;
  }
  function povOdgovor(vir, opt, r) {
    var u = String((vir && vir.url) || vir || ''); if (!URL_ || u.indexOf(URL_) !== 0) return r;
    if (/\/auth\/v1\/(token|verify)\b/.test(u)) {
      return !r.ok ? r : r.clone().json().then(function (j) {
        if (!j || !j.expires_in || !j.expires_at) return r;
        delete j.expires_at; return new Response(JSON.stringify(j), { status: r.status, headers: { 'Content-Type': 'application/json' } });
      }).catch(function () { return r; });
    }
    if (r.status !== 401 || u.indexOf('/auth/v1/') >= 0 || !opt || !opt.headers) return r;
    var gl = new Headers(opt.headers), star = (gl.get('Authorization') || '').replace('Bearer ', ''); if (!star || star === KEY) return r;
    return povNovZeton(star).then(function (z) { return z && z !== star ? (gl.set('Authorization', 'Bearer ' + z), true) : false; }, function () { return false; })
      .then(function (znova) { return znova ? _izvFetch(vir, Object.assign({}, opt, { headers: gl })) : r; });
  }
  // ena spodletela zahteva še ni izpad (iOS jo ob vrnitvi v aplikacijo rad zavrne, branje se samo ponovi): najprej izmeri
  function povNapaka() { if (navigator.onLine === false) povIzpad(); else povMeri(); }
  async function povMeri() {
    if (POV.merim || (POV.stanje !== 'ok' && POV.stanje !== 'pocasi')) return;
    POV.merim = true;
    // odgovor, ki ne pride v 2,5 s, je že počasna povezava — ni treba čakati do konca meritve
    var t0 = Date.now(), pocasiUra = setTimeout(function () { if (POV.merim) povPocasi(); }, 2500), ok = await povPreveri(10000);
    clearTimeout(pocasiUra);
    POV.merim = false;
    if (!ok) { povIzpad(); return; }
    if (Date.now() - t0 > 2500) povPocasi();
  }
  function povPocasi() {
    if (POV.stanje !== 'ok' && POV.stanje !== 'pocasi') return;
    POV.stanje = 'pocasi'; povRisi();
    clearTimeout(POV.pocasiUra);
    POV.pocasiUra = setTimeout(function () { if (POV.stanje === 'pocasi') { POV.stanje = 'ok'; povRisi(); } }, 20000);
  }
  // utrip živega kanala (vsakih ~25 s): brez odgovora ali odgovor po več kot 4 s → izmeri. Čas utripa teče od pošiljanja,
  // zato šteje tudi čas, ko je bila stran v ozadju ali zamrznjena — tak utrip ne pove nič o povezavi.
  function povUtrip(st, ms) {
    if (document.hidden || Date.now() - POV.vidno < (ms || 0) + 1000) return;
    if (st === 'timeout' || (st === 'ok' && ms > 4000)) povMeri();
  }
  function povTrak() {
    if (!POV.el) {
      POV.el = document.createElement('div'); POV.el.className = 'pov-trak'; POV.el.setAttribute('role', 'status'); POV.el.setAttribute('aria-live', 'polite');
      POV.el.innerHTML = '<span class="pov-t"></span><button type="button" class="pov-zdaj">Poskusi znova</button>';
      POV.el.querySelector('.pov-zdaj').addEventListener('click', function () { povPoskus(); });
    }
    // med zagonom (in po prijavi) je čez vse zagonski zaslon: trak je tam, pod nalagalnim trakom
    var zag = document.getElementById('scBoot'), zagIn = zag && !zag.classList.contains('scBoot-hide') && zag.querySelector('.scBoot-in');
    var glava = zagIn || [document.querySelector('#app .topbar'), document.querySelector('#auth .auth-top')].filter(function (h) { return h && h.getClientRects().length > 0; })[0];   // offsetParent je pri pritrjeni (fixed) vrstici vedno null
    if (glava && POV.el.parentNode !== glava) {
      if (POV.el.parentNode) POV.el.parentNode.classList.remove('z-pov');
      glava.appendChild(POV.el); glava.classList.add('z-pov');
    }
    return POV.el;
  }
  function povRisi() {
    var el = povTrak(), t = el.querySelector('.pov-t'), z = el.querySelector('.pov-zdaj');
    el.dataset.st = POV.stanje;
    document.documentElement.classList.toggle('pov-vidno', POV.stanje !== 'ok');
    if (POV.stanje === 'ok') { el.classList.remove('show'); return; }
    el.classList.add('show');
    // en miren napis brez odštevanja; med ponovnim poskusom ostane »Ni povezave« (prej je napis vsakih nekaj sekund preskakoval)
    if (POV.stanje === 'spet') { t.textContent = 'Spet povezano'; z.hidden = true; }
    else if (POV.stanje === 'pocasi') { t.textContent = 'Počasna povezava'; z.hidden = true; }
    else { t.textContent = 'Ni povezave'; z.hidden = false; z.disabled = POV.stanje === 'povezujem'; }
  }
  function povIzpad() {
    if (POV.stanje === 'ni' || POV.stanje === 'povezujem') return;
    POV.stanje = 'ni'; POV.cakaj = 2000; povNacrtuj();
    _povPise.slice().forEach(function (z) { if (Date.now() - z.t0 > 1500) z.konec(); });
  }
  function povNacrtuj() {
    clearTimeout(POV.ura); clearInterval(POV.tik);
    POV.do = Date.now() + POV.cakaj;
    POV.ura = setTimeout(povPoskus, POV.cakaj);
    povRisi();
  }
  async function povPreveri(rok) {
    if (!URL_) return navigator.onLine !== false;
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, rok || 6000);
    try { var r = await _izvFetch(URL_ + '/auth/v1/health', { headers: { apikey: KEY }, cache: 'no-store', signal: ctl.signal }); return r.status < 500; }
    catch (e) { return false; } finally { clearTimeout(t); }
  }
  async function povPoskus() {
    if (POV.stanje === 'ok' || POV.stanje === 'spet') return;
    clearTimeout(POV.ura); clearInterval(POV.tik);
    POV.stanje = 'povezujem'; povRisi();
    var ok = await povPreveri();
    if (POV.stanje !== 'povezujem') return;   // vmes je uspela druga zahteva (trak je že »Spet povezano«)
    if (ok) { povNazaj(); return; }
    // med zagonom (zagonski zaslon čaka) pogosteje, sicer največ na 10 s — vrnitev povezave mora biti hitro vidna
    POV.stanje = 'ni'; POV.cakaj = Math.min(window.__SC && window.__SC.zaganjam ? 4000 : 10000, POV.cakaj * 2); povNacrtuj();
  }
  function povNazaj() {
    if (POV.stanje === 'ok' || POV.stanje === 'spet') return;
    clearTimeout(POV.ura); clearInterval(POV.tik);
    POV.stanje = 'spet'; povRisi();
    povSejaZnova(); povJavi();   // branja, ki čakajo na povezavo, gredo znova
    try { if (sb && sb.realtime) sb.realtime.connect(); } catch (e) {}
    try { if (JAZ) { if (JE_ZAPOSLENI()) { zapZivo(); prisAuto(); } else zivVse(); } } catch (e) {}
    setTimeout(function () { if (POV.stanje === 'spet') { POV.stanje = 'ok'; povRisi(); } }, 1800);
  }
  window.addEventListener('offline', povIzpad);
  window.addEventListener('online', function () { if (POV.stanje === 'ni') povPoskus(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { POV.vidno = Date.now(); if (navigator.onLine === false) povIzpad(); } });
  document.addEventListener('resume', function () { POV.vidno = Date.now(); });   // zamrznjena stran (Chrome) se je zbudila
  if (navigator.onLine === false) setTimeout(povIzpad, 0);

  const sb = URL_ && KEY ? createClient(URL_, KEY, { global: { fetch: povFetch }, realtime: { heartbeatCallback: povUtrip } }) : null;

  /* ══════════ ISTI PODATKI ENKRAT ══════════
     Ob zagonu portal v ozadju pripravi razdelke (prednaloziRazdelke) in vsak je sam bral iste tabele
     (artikli, cenik, liste obdobja za obračun) — 2- do 4-krat v nekaj sekundah. Zahteva z istim ključem, ki
     pravkar teče ali je tekla pred manj kot 8 s, se ne ponovi. Vsako pisanje iz portala (insert, update,
     upsert, delete, klic funkcije v bazi) in vsaka sprememba v živem toku to pozabita: po spremembi se vedno
     bere znova, prav tako ob poznejšem odpiranju razdelka. */
  var _DELI = {}, DELI_MS = 8000;
  function deli(kljuc, fn) {
    var z = _DELI[kljuc];
    if (z && (z.teka || Date.now() - z.cas < DELI_MS)) return z.p;
    var v = { teka: true, cas: 0, p: null };
    v.p = Promise.resolve().then(fn).then(function (r) { v.teka = false; v.cas = Date.now(); if (r && r.error && _DELI[kljuc] === v) delete _DELI[kljuc]; return r; },
      function (e) { if (_DELI[kljuc] === v) delete _DELI[kljuc]; throw e; });
    _DELI[kljuc] = v;
    return v.p;
  }
  var DELI_GEN = 0;   // poveča se ob vsakem pisanju (začetek in konec): branje, med katerim se je kaj zapisalo, ni zanesljivo
  function pozabiDeli() { _DELI = {}; DELI_GEN++; }
  // branje seznama, ki med tem ni zamudilo zapisa iz tega okna (sicer bi zaslon spet pokazal staro stanje)
  async function beriSveze(fn) {
    for (var i = 0; ; i++) { var g = DELI_GEN, r = await fn(); if (g === DELI_GEN || i > 1 || (r && r.error)) return r; }
  }
  // Baza je zapis zavrnila (napaka ima kodo). Brez odgovora je lahko vseeno shranjen, zato njegove datoteke ostanejo.
  function jeZavrnjen(e) { return !!(e && e.code); }
  var DELI_BRALNE = { touch_seen: 1, touch_last_login: 1, stranka_kosi: 1, app_prosta_stevilka: 1, app_pini_nastavljeni: 1, dn_weight: 1, rfid_po_strankah: 1, rfid_pregled: 1, app_stevilke_pregled: 1 };   // klici, ki le berejo
  // zahteva v bazo, ki piše (fetch odjemalca): ob koncu še enkrat pozabi — branje, ki se je začelo med pisanjem, bi sicer 8 s hranilo staro
  function jePisanje(vir, opt) {
    var m = String((opt && opt.method) || (vir && vir.method) || 'GET').toUpperCase();
    if (m === 'GET' || m === 'HEAD') return false;
    var u = String((vir && vir.url) || vir || ''), i = u.indexOf('/rest/v1/');
    if (i < 0) return false;
    var pot = u.slice(i + 9).split('?')[0];
    return pot !== 'audit_log' && !(pot.indexOf('rpc/') === 0 && DELI_BRALNE[pot.slice(4)]);
  }
  if (sb) {
    var _sbFrom = sb.from.bind(sb), _sbRpc = sb.rpc.bind(sb);
    sb.from = function (t) {
      var q = _sbFrom(t); if (t === 'audit_log') return q;
      ['insert', 'update', 'upsert', 'delete'].forEach(function (m) { var f = q[m]; if (typeof f === 'function') q[m] = function () { pozabiDeli(); return f.apply(q, arguments); }; });
      return q;
    };
    sb.rpc = function (ime) { if (!DELI_BRALNE[ime]) pozabiDeli(); return _sbRpc.apply(null, arguments); };
  }

  // Napaka v obrazcu: rdeča vrstica tik nad gumbi, polje dobi rdeč rob in pride v pogled. Prazno besedilo počisti.
  function napakaObr(msg, t, polje, mirno) {   // mirno: brez premika in fokusa (človek je že drugje)
    if (!msg) return;
    var st = msg._napSt = (msg._napSt || 0) + 1;
    var obr = msg.closest('.okno-telo,.sc-modal,.ur-form') || msg.parentNode;
    [].forEach.call(obr.querySelectorAll('.polje-napaka'), function (x) { x.classList.remove('polje-napaka'); x.removeAttribute('aria-invalid'); });
    msg.classList.toggle('napaka', !!t); msg.setAttribute('role', t ? 'alert' : 'status'); msg.textContent = brezPike(t);
    if (msg.classList.contains('msg')) ['bad', 'show'].forEach(function (r) { msg.classList.toggle(r, !!t); });   // Moj račun, Konzola: okvir se pokaže šele s .show
    if (!t) return;
    if (!polje) { if (!msg.closest('.nl-akc,.obr-akc,.sc-modal-acts')) msg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    var cs = polje.closest('.cs'), vidno = cs ? cs.querySelector('.cs-trigger') : polje;
    vidno.classList.add('polje-napaka'); vidno.setAttribute('aria-invalid', 'true');
    if (!mirno) {
      vidno.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches) vidno.focus({ preventScroll: true });   // na dotik bi se odprla tipkovnica
    }
    (/^(INPUT|SELECT|TEXTAREA)$/.test(polje.tagName) ? ['input', 'change'] : ['click']).forEach(function (d) { polje.addEventListener(d, function () { if (msg._napSt === st && msg.classList.contains('napaka')) napakaObr(msg, ''); }, { once: true }); });
  }

  /* ══════════ PRIJAVA ══════════ */
  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!sb) return;
    const btn = $('loginBtn');
    if (!$('email').value.trim()) { authMsg('Vpišite e-naslov.', true, 'email'); return; }
    if (!$('password').value) { authMsg('Vpišite geslo.', true, 'password'); return; }
    btn.disabled = true;
    btn.textContent = 'Prijavljam …';
    authMsg('');
    const {
      error
    } = await sb.auth.signInWithPassword({
      email: $('email').value.trim(),
      password: $('password').value
    });
    const prosto = () => { btn.disabled = false; btn.textContent = 'Prijavi se'; };
    if (error) {
      prosto();
      if (/invalid/i.test(error.message)) authMsg('E-naslov in geslo se ne ujemata.', true, 'password');
      else authMsg(/confirm/i.test(error.message) ? 'Ta račun še ni potrjen. Javite se administratorju.' : jeOmreznaNapaka(error) ? 'Ni povezave z internetom.' : /rate|too many/i.test(error.message) ? 'Preveč poskusov zapored. Poskusite čez nekaj minut.' : 'Prijava ni uspela. Poskusite znova.', true);
      return;
    }
    let ok; try { ok = await start(); } finally { prosto(); }
    if (ok === false) authMsg(zagonSporocilo(), true);
  });
  var AUTH_NASLOVI = { loginForm: 'Dobrodošli nazaj', regForm: 'Ustvarite račun', gesloForm: 'Novo geslo', newPwForm: 'Novo geslo' };
  var AUTH_TOK = 0;   // vsaka menjava na prijavnem zaslonu (podokno, korak nazaj): odgovor, ki pride pozneje, se ne uporabi
  function showAuthPane(which) {
    AUTH_TOK++;
    ['loginForm', 'regForm', 'gesloForm', 'newPwForm'].forEach(id => {
      const el = $(id);
      if (el) el.classList.toggle('hidden', id !== which);
    });
    ['loginPod', 'regOdpri'].forEach(id => { const el = $(id); if (el) el.classList.toggle('hidden', which !== 'loginForm'); });
    const bp = $('backToPickerBtn');
    if (bp && which !== 'loginForm') bp.style.display = 'none';
    const h = $('authNaslov'); if (h) h.textContent = which === 'loginForm' && !beriProfile().length ? 'Prijava' : AUTH_NASLOVI[which] || AUTH_NASLOVI.loginForm;
    authMsg('');
  }
  // Napaka polja stoji tik pod njim (rdeč rob), drugo sporočilo nad glavnim gumbom vidnega obrazca — prej pod vsemi povezavami, na telefonu zunaj zaslona
  function authMsg(t, slabo, polje) {
    const m = $('loginMsg'); if (!m) return;
    document.querySelectorAll('#authBox .polje-napaka').forEach(x => { x.classList.remove('polje-napaka'); x.removeAttribute('aria-invalid'); });
    const p = t && polje ? $(polje) : null, gumb = document.querySelector('#authBox form:not(.hidden) button[type="submit"]');
    m.className = t ? 'msg show' + (slabo ? ' bad' : '') + (p ? ' pri-polju' : '') : 'msg'; m.textContent = brezPike(t);
    if (!t) return;
    if (p) {
      p.closest('.field').appendChild(m); p.classList.add('polje-napaka'); p.setAttribute('aria-invalid', 'true');
      p.addEventListener('input', function () { if (m.classList.contains('pri-polju')) authMsg(''); }, { once: true }); try { p.focus(); } catch (e) {}
    } else if (gumb) gumb.parentNode.insertBefore(m, gumb);
    requestAnimationFrame(function () { try { m.scrollIntoView({ block: 'nearest' }); } catch (e) {} });
  }
  $('email').addEventListener('input', function () { $('authBox').classList.remove('za-profil'); });   // upravitelj gesel je vpisal drug račun: polje mora biti vidno
  $('forgotBtn').addEventListener('click', () => { if (REG_IMA) gesloZacni($('email').value.trim()); else location.reload(); });
  if ($('backToPickerBtn')) $('backToPickerBtn').addEventListener('click', () => {
    pokaziIzbirnik();
  });

  /* ══════════ REGISTRACIJA S POVABILOM IN POZABLJENO GESLO ══════════
     Strežniška funkcija »registracija« (79_povabila.sql): koda povabila → ime, e-naslov, geslo → 6-mestna koda
     po e-pošti → račun z vlogo iz povabila → prijava → fotografija (neobvezno) → portal.
     Pozabljeno geslo: e-naslov → koda po e-pošti in novo geslo → prijava. */
  // starejša stran (predpomnilnik, med objavo) nima obrazcev: brez tega bi se ustavil ves portal
  var REG_IMA = !!($('regForm') && $('gesloForm') && $('regOdpri'));   // starejša stran: brez registracije (ponovna naložitev: glej APP_VERZIJA)
  var REG = { korak: 'koda', koda: '', povabilo: null, ime: '', email: '', geslo: '', znovaDo: 0, slika: false };
  var REG_KORAKI = ['koda', 'podatki', 'potrdi', 'slika'];
  async function regKlic(telo) {
    try {
      var r = await sb.functions.invoke('registracija', { body: telo });
      if (!r.error) return r.data || {};
      var c = r.error.context;
      if (c && typeof c.json === 'function') { try { var j = await c.json(); if (j && j.napaka) return j; } catch (e) {} }
      return { napaka: jeOmreznaNapaka(r.error) || /fetch|network/i.test(String(r.error.message)) ? 'Ni povezave z internetom.' : 'Strežnik ni dosegljiv. Poskusite znova.' };
    } catch (e) { return { napaka: 'Ni povezave z internetom.' }; }
  }
  function kodaPrikaz(k) { k = String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10); return k.length > 5 ? k.slice(0, 5) + '-' + k.slice(5) : k; }
  // Prilepljeno celo sporočilo ali povezava: iz njega le koda povabila oziroma koda iz e-pošte
  function kodaIz(v) {
    var a = '[A-HJ-NP-Z2-9]', m = /[?&]koda=([A-Z0-9-]+)/i.exec(v) || new RegExp('(?:^|[^A-Z0-9])(' + a + '{5}-' + a + '{5})(?![A-Z0-9])', 'i').exec(v) || new RegExp('(?:^|[^A-Z0-9])(' + a + '{10})(?![A-Z0-9])', 'i').exec(v);
    return m ? m[1] : v;
  }
  function otpIz(v) { var m = /(?:^|\D)(\d{3})\s?(\d{3})(?!\d)/.exec(v); return m ? m[1] + m[2] : String(v).replace(/\D/g, '').slice(0, 6); }
  // moč gesla 0–4 (dolžina, črke, številke, mešano, simboli); strežnik zahteva vsaj 10 znakov s črkami in številkami
  function gesloMoc(g) { if (!g) return 0; var t = 0; if (g.length >= 10) t++; if (g.length >= 14) t++; if (/[a-zčšž]/.test(g) && /[A-ZČŠŽ]/.test(g)) t++; if (/\d/.test(g) && /[^\p{L}\d]/u.test(g)) t++; return Math.max(1, t); }
  function gesloNapaka(g) { return g.length < 10 || !/\p{L}/u.test(g) || !/\d/.test(g) ? 'Geslo naj ima vsaj 10 znakov, črke in številke.' : ''; }
  // Strežnik (Supabase) geslo zavrne v angleščini: isti razlog v slovenščini, z njegovimi zahtevami
  function gesloStreznik(er) {
    var t = String(er && er.message || ''), z = /at least (\d+) characters/i.exec(t);
    if (jeOmreznaNapaka(er)) return 'Ni povezave z internetom.';
    if (/same.*password|different from the old/i.test(t)) return 'Novo geslo mora biti drugačno od starega.';
    if (/reauth|nonce/i.test(t)) return 'Odjavite se, prijavite se znova in poskusite še enkrat.';
    if (/known to be weak|easy to guess|pwned|leaked/i.test(t)) return 'To geslo je preveč pogosto. Izberite drugo.';
    if (!z && !/one character of each|weak|short/i.test(t)) return 'Geslo ni shranjeno. Poskusite znova.';
    var del = [z ? 'vsaj ' + z[1] + ' znakov' : '', /xyz, ?ABC/.test(t) ? 'male in velike črke' : /xyzABC/.test(t) ? 'črke' : '', /0123456789/.test(t) ? 'številke' : '', /!@#/.test(t) ? 'simbol' : ''].filter(Boolean);
    return del.length ? 'Geslo naj ima ' + del.join(', ').replace(/, ([^,]*)$/, ' in $1') + '.' : 'Geslo je prešibko.';
  }
  function mocVezi(vnos, trak) { if (!vnos || !trak) return; vnos.addEventListener('input', function () { trak.dataset.m = vnos.value ? gesloMoc(vnos.value) : ''; }); }
  mocVezi($('regGeslo'), $('regMoc')); mocVezi($('gGeslo'), $('gMoc'));
  function regPripravi() {
    $('profilePicker').classList.add('hidden'); $('authBox').classList.remove('hidden');
    ['regKoda', 'regIme', 'regEmail', 'regGeslo', 'regOtp'].forEach(function (id) { if ($(id)) $(id).value = ''; });
    $('regMoc').dataset.m = ''; regGesloPolje('');
    showAuthPane('regForm');
  }
  function regOdpri(koda, izid) {   // izid: povabilo je že preverjeno (povezava)
    REG = { korak: 'koda', koda: '', povabilo: null, ime: '', email: '', geslo: '', znovaDo: 0, slika: false };
    regPripravi(); regKorak('koda');
    if (koda) { $('regKoda').value = kodaPrikaz(koda); regNaprej(izid); }
  }
  // Povezava povabila brez prijave: veljavno odpre registracijo (vrne ''), sicer vrne razlog za prijavni zaslon
  async function regIzPovezave(k) {
    var r = await Promise.race([regKlic({ dejanje: 'preveri', koda: k }), povPocakaj(5000)]), n = (r && r.napaka) || '';
    if (/že bila uporabljena/.test(n)) return 'Povabilo je že uporabljeno. Prijavite se.';
    if (/preklicano|poteklo/.test(n)) return n;
    regOdpri(k, r); return '';
  }
  // Začeta registracija preživi ponovno nalaganje: na telefonu gre oseba po kodo v pošto, brskalnik pa stran medtem odloži.
  // Gesla ni zraven (vpiše ga znova); velja, dokler velja koda iz pošte.
  var REG_KLJUC = 'sc-registracija';
  function regZapomni(da) {
    try {
      if (da) localStorage.setItem(REG_KLJUC, JSON.stringify({ koda: REG.koda, povabilo: REG.povabilo, ime: REG.ime, email: REG.email, poslanoOb: REG.poslanoOb, znovaDo: REG.znovaDo }));
      else localStorage.removeItem(REG_KLJUC);
    } catch (e) {}
  }
  function regOdprta() {
    try { var o = JSON.parse(localStorage.getItem(REG_KLJUC) || 'null'); if (o && o.koda && o.email && Date.now() - o.poslanoOb < 15 * 60000) return o; } catch (e) {}
    regZapomni(false); return null;
  }
  function regNadaljuj(o) {
    REG = Object.assign({ korak: 'potrdi', geslo: '', slika: false, kodaZacni: o.koda }, o);
    regPripravi();
    $('regKoda').value = kodaPrikaz(o.koda); $('regIme').value = o.ime; $('regEmail').value = o.email;
    regPovabiloNapis(); regPotrdi(true);
  }
  function regPovabiloNapis() { var r = REG.povabilo || {}; $('regPovabilo').innerHTML = '<span>' + escape_([r.vlogaIme || roleIme(r.vloga), r.stranka].filter(Boolean).join(' · ')) + '</span>'; }
  function regGesloPolje(napis) {   // geslo na koraku s kodo: stran se je vmes naložila znova ali pa ga je strežnik zavrnil
    var polje = $('regGeslo2Polje'); polje.classList.toggle('hidden', !napis); $('regGeslo2').value = '';
    if (napis) polje.querySelector('label').textContent = napis;
  }
  function regPotrdi(geslo) {
    $('regPoslano').innerHTML = 'Koda je na poti na <b>' + escape_(REG.email) + '</b>';
    $('regOtp').value = ''; regGesloPolje(geslo ? 'Geslo' : '');
    regKorak('potrdi'); znovaOdstevaj($('regZnova'), REG);
  }
  function regKorak(k) {
    REG.korak = k;
    document.querySelectorAll('#regForm .reg-korak').forEach(function (el) { el.classList.toggle('hidden', el.dataset.korak !== k); });
    var i = REG_KORAKI.indexOf(k);
    document.querySelectorAll('#regForm .reg-koraki i').forEach(function (el, j) { el.classList.toggle('on', k === 'konec' || j <= i); });
    var b = $('regBtn');
    b.textContent = { koda: 'Naprej', podatki: 'Naprej', potrdi: 'Potrdi', slika: REG.slika ? 'Naprej' : 'Dodaj fotografijo', konec: 'Odpri portal' }[k];
    $('regNazaj').classList.toggle('hidden', (k === 'slika' && REG.slika) || k === 'konec');
    $('regNazaj').textContent = k === 'koda' ? 'Nazaj na prijavo' : k === 'slika' ? 'Preskoči' : 'Nazaj';
    $('regZnova').classList.toggle('hidden', k !== 'potrdi');
    if (k === 'konec') $('authNaslov').textContent = ['Dobrodošli', REG.ime.split(' ')[0]].filter(Boolean).join(', ');
    else if (k === 'slika') $('authNaslov').textContent = 'Vaša fotografija';
    else $('authNaslov').textContent = AUTH_NASLOVI.regForm;
    authMsg('');
    var f = { koda: 'regKoda', podatki: 'regIme', potrdi: 'regOtp' }[k];
    if (f) setTimeout(function () { try { $(f).focus(); } catch (e) {} }, 60);
  }
  function znovaOdstevaj(gumb, stanje) {
    clearInterval(gumb._t);
    var tik = function () {
      var s = Math.ceil((stanje.znovaDo - Date.now()) / 1000);
      gumb.disabled = s > 0; gumb.textContent = s > 0 ? 'Pošlji znova čez ' + s + ' s' : 'Pošlji znova';
      if (s <= 0) clearInterval(gumb._t);
    };
    tik(); gumb._t = setInterval(tik, 1000);
  }
  async function regNaprej(izid) {
    var b = $('regBtn'); if (b.disabled) return;
    var k = REG.korak;
    if (k === 'konec') { b.disabled = true; b.classList.add('nalaga'); try { if (await start() === false) { authMsg(zagonSporocilo(), true); } } finally { b.disabled = false; b.classList.remove('nalaga'); } return; }
    if (k === 'slika') { if (REG.slika) regKorak('konec'); else $('regSlikaDat').click(); return; }
    var tok = AUTH_TOK, ziv = function () { return tok === AUTH_TOK; };
    b.disabled = true; b.classList.add('nalaga');
    try {
      if (k === 'koda') {
        var koda = $('regKoda').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (koda.length !== 10) { authMsg('Koda ima 10 znakov.', true, 'regKoda'); return; }
        var r = izid || await regKlic({ dejanje: 'preveri', koda: koda });
        if (!ziv()) return;
        if (r.napaka) { authMsg(r.napaka, true, /povezav|dosegljiv/i.test(r.napaka) ? '' : 'regKoda'); return; }
        REG.koda = koda; REG.povabilo = r; regPovabiloNapis();
        if (r.ime && !$('regIme').value) $('regIme').value = r.ime;   // zaposleni, kot je v evidenci ur
        regKorak('podatki');
      } else if (k === 'podatki') {
        var ime = $('regIme').value.trim().replace(/\s+/g, ' '), email = $('regEmail').value.trim().toLowerCase(), geslo = $('regGeslo').value;
        if (ime.length < 2) { authMsg('Vpišite ime in priimek.', true, 'regIme'); return; }
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { authMsg('E-naslov ni veljaven.', true, 'regEmail'); return; }
        var gn = gesloNapaka(geslo); if (gn) { authMsg(gn, true, 'regGeslo'); return; }
        if (email === REG.email && ime === REG.ime && REG.koda === REG.kodaZacni && Date.now() - (REG.poslanoOb || 0) < 14 * 60000) {
          REG.geslo = geslo; regPotrdi(false); return;
        }
        var r2 = await regKlic({ dejanje: 'zacni', koda: REG.koda, ime: ime, email: email, geslo: geslo });
        if (!ziv()) return;
        if (r2.napaka) { authMsg(r2.napaka, true, { ime: 'regIme', email: 'regEmail', geslo: 'regGeslo' }[r2.polje]); return; }
        REG.ime = ime; REG.email = email; REG.geslo = geslo; REG.znovaDo = Date.now() + 60000; REG.poslanoOb = Date.now(); REG.kodaZacni = REG.koda;
        regZapomni(true); regPotrdi(false);
      } else if (k === 'potrdi') {
        var otp = $('regOtp').value.replace(/\D/g, '');
        if (otp.length !== 6) { authMsg('Koda ima 6 številk.', true, 'regOtp'); return; }
        if (!$('regGeslo2Polje').classList.contains('hidden')) {   // strežnik je geslo zavrnil: novo
          var g2 = $('regGeslo2').value, gn2 = gesloNapaka(g2); if (gn2) { authMsg(gn2, true, 'regGeslo2'); return; }
          REG.geslo = g2;
        }
        var r3 = await regKlic({ dejanje: 'potrdi', email: REG.email, koda: otp, geslo: REG.geslo });
        if (!r3.napaka && !ziv()) { pokaziPrijavo(REG.email, 'Račun je ustvarjen. Prijavite se.'); return; }   // oseba je vmes odšla: račun vseeno obstaja
        if (!ziv()) return;
        // odgovor na prejšnji poskus se je lahko izgubil: račun že obstaja in vpisano geslo to pove
        var znotraj = /ni več|že obstaja|že bila uporabljena/i.test(r3.napaka || '') && !(await sb.auth.signInWithPassword({ email: REG.email, password: REG.geslo })).error;
        if (!ziv()) return;
        if (r3.napaka && !znotraj) {
          if (/ni več veljavna|ni več odprta/i.test(r3.napaka)) { REG.poslanoOb = 0; regZapomni(false); }   // Naprej znova pošlje kodo
          if (r3.polje === 'geslo') { regGesloPolje('Novo geslo'); authMsg(r3.napaka, true, 'regGeslo2'); }
          else { authMsg(r3.napaka, true, /povezav|dosegljiv/i.test(r3.napaka) ? '' : 'regOtp'); $('regOtp').select(); }
          return;
        }
        var pr = znotraj ? {} : await sb.auth.signInWithPassword({ email: REG.email, password: REG.geslo });
        if (pr.error) { pokaziPrijavo(REG.email, 'Račun je ustvarjen. Prijavite se.'); return; }
        REG.geslo = ''; regZapomni(false);
        $('regAv').innerHTML = '<span>' + escape_(zacetnice(REG.ime)) + '</span>'; $('regAv').style.backgroundImage = ''; $('regAv').classList.remove('ima');
        regKorak('slika');
      }
    } finally { b.disabled = false; b.classList.remove('nalaga'); }
  }
  // privzeta profilna slika: prva črka imena in priimka (enako v aplikaciji RFID in aplikaciji za spremne liste)
  function zacetnice(ime) {
    var d = String(ime || '').trim().split(/\s+/).filter(Boolean);
    return ((d[0] || '?').charAt(0) + (d.length > 1 ? d[d.length - 1].charAt(0) : '')).toUpperCase();
  }
  if (REG_IMA) $('regForm').addEventListener('submit', function (e) { e.preventDefault(); regNaprej(); });
  if (REG_IMA) $('regOdpri').addEventListener('click', function () { regOdpri(''); });
  if (REG_IMA) $('regNazaj').addEventListener('click', function () {
    if (REG.korak === 'slika') { regKorak('konec'); return; }
    AUTH_TOK++;
    if (REG.korak === 'podatki' || REG.korak === 'potrdi') { regKorak(REG.korak === 'potrdi' ? 'podatki' : 'koda'); return; }
    pokaziPrijavo('');
  });
  if (REG_IMA) $('regKoda').addEventListener('input', function (e) { if (e.isComposing) return; var v = kodaPrikaz(kodaIz(this.value)); if (v !== this.value) this.value = v; });
  if (REG_IMA) $('regKoda').addEventListener('compositionend', function () { var v = kodaPrikaz(kodaIz(this.value)); if (v !== this.value) this.value = v; });
  if (REG_IMA) $('regOtp').addEventListener('input', function () { var v = otpIz(this.value); if (v !== this.value) this.value = v; if (v.length === 6 && $('regGeslo2Polje').classList.contains('hidden')) regNaprej(); });
  if (REG_IMA) $('regZnova').addEventListener('click', async function () {
    var g = this; g.disabled = true;
    var tok = AUTH_TOK, r = await regKlic({ dejanje: 'znova', email: REG.email });
    if (tok !== AUTH_TOK) return;
    if (r.napaka) {
      g.disabled = false;
      if (/ni več odprta/i.test(r.napaka)) { REG.poslanoOb = 0; regZapomni(false); regKorak('podatki'); }   // podatki so že vpisani: Naprej pošlje novo kodo
      authMsg(r.napaka, true); return;
    }
    REG.poslanoOb = Date.now(); REG.znovaDo = Date.now() + 60000; regZapomni(true); znovaOdstevaj(g, REG); authMsg('Nova koda je na poti.');
  });
  // fotografija: takoj po prijavi (seja obstaja), pomanjšana na 512 px
  if (REG_IMA) $('regAv').addEventListener('click', function () { $('regSlikaDat').click(); });
  if (REG_IMA) $('regSlikaDat').addEventListener('change', async function () {
    var f = this.files && this.files[0]; this.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type)) { authMsg('Izberite sliko.', true); return; }
    var av = $('regAv'), b = $('regBtn');
    av.classList.add('nalaga'); b.disabled = true;
    try {
      var u = (await sb.auth.getUser()).data.user; if (!u) throw new Error('Ni seje.');
      var blob = await pomanjsajSliko(f, 512).catch(function () { return f; });
      var ct = blob.type || 'image/jpeg', pot = u.id + '/avatar.' + (ct === 'image/png' ? 'png' : 'jpg');
      var up = await sb.storage.from('avatars').upload(pot, blob, { upsert: true, contentType: ct, cacheControl: '3600' });
      if (up.error) throw up.error;
      var url = sb.storage.from('avatars').getPublicUrl(pot).data.publicUrl + '?v=' + Date.now();
      var upd = await sb.from('profiles').update({ avatar_url: url }).eq('id', u.id);
      if (upd.error) throw upd.error;
      av.style.backgroundImage = 'url("' + url + '")'; av.classList.add('ima'); REG.slika = true;
      regKorak('slika');
    } catch (e) { authMsg('Fotografije ni bilo mogoče naložiti. Lahko jo dodate pozneje v Mojem računu.', true); }
    finally { av.classList.remove('nalaga'); b.disabled = false; }
  });

  // ── pozabljeno geslo ──
  var GES = { korak: 'email', email: '', znovaDo: 0 };
  function gesloZacni(email) {
    $('profilePicker').classList.add('hidden'); $('authBox').classList.remove('hidden');
    GES = { korak: 'email', email: '', znovaDo: 0 };
    $('gEmail').value = email || ''; $('gOtp').value = ''; $('gGeslo').value = ''; $('gMoc').dataset.m = '';
    showAuthPane('gesloForm'); gesloKorak('email');
  }
  function gesloKorak(k) {
    GES.korak = k;
    document.querySelectorAll('#gesloForm .reg-korak').forEach(function (el) { el.classList.toggle('hidden', el.dataset.korak !== k); });
    $('gBtn').textContent = k === 'email' ? 'Pošlji kodo' : 'Nastavi geslo';
    $('gZnova').classList.toggle('hidden', k !== 'koda');
    $('gNazaj').textContent = k === 'email' ? 'Nazaj na prijavo' : 'Nazaj';
    authMsg('');
    setTimeout(function () { try { $(k === 'email' ? 'gEmail' : 'gOtp').focus(); } catch (e) {} }, 60);
  }
  if (REG_IMA) $('gesloForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var b = $('gBtn'); if (b.disabled) return;
    var tok = AUTH_TOK, ziv = function () { return tok === AUTH_TOK; };
    b.disabled = true; b.classList.add('nalaga');
    try {
      if (GES.korak === 'email') {
        var email = $('gEmail').value.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { authMsg('E-naslov ni veljaven.', true, 'gEmail'); return; }
        var r = await regKlic({ dejanje: 'pozabljeno', email: email });
        if (!ziv()) return;
        if (r.koda === 'NI_EPOSTE') {   // e-pošta s kodo še ni nastavljena (RESEND_API_KEY): povezava prek Supabase kot doslej
          var rp = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
          authMsg(rp.error ? (/rate|limit/i.test(rp.error.message) ? 'Preveč poskusov zapored. Poskusite čez nekaj minut.' : 'Pošiljanje ni uspelo.') : 'Če račun obstaja, je povezava za novo geslo na poti.', !!rp.error);
          return;
        }
        if (r.napaka) { authMsg(r.napaka, true); return; }
        GES.email = email; GES.znovaDo = Date.now() + 60000;
        $('gPoslano').innerHTML = 'Če račun za <b>' + escape_(email) + '</b> obstaja, je koda na poti';
        gesloKorak('koda'); znovaOdstevaj($('gZnova'), GES);
      } else {
        var otp = $('gOtp').value.replace(/\D/g, ''), geslo = $('gGeslo').value;
        if (otp.length !== 6) { authMsg('Koda ima 6 številk.', true, 'gOtp'); return; }
        var gn = gesloNapaka(geslo); if (gn) { authMsg(gn, true, 'gGeslo'); return; }
        var r2 = await regKlic({ dejanje: 'ponastavi', email: GES.email, koda: otp, geslo: geslo });
        if (!ziv()) return;
        if (r2.napaka) { authMsg(r2.napaka, true, /povezav|dosegljiv/i.test(r2.napaka) ? '' : r2.polje === 'geslo' ? 'gGeslo' : 'gOtp'); return; }
        var pr = await sb.auth.signInWithPassword({ email: GES.email, password: geslo });
        if (pr.error) { pokaziPrijavo(GES.email, 'Geslo je nastavljeno. Prijavite se.'); return; }
        authMsg('Geslo je nastavljeno.');
        if (await start() === false) authMsg(zagonSporocilo(), true);
      }
    } finally { b.disabled = false; b.classList.remove('nalaga'); }
  });
  if (REG_IMA) $('gNazaj').addEventListener('click', function () { AUTH_TOK++; if (GES.korak === 'koda') { gesloKorak('email'); return; } pokaziPrijavo($('gEmail').value.trim()); });
  if (REG_IMA) $('gOtp').addEventListener('input', function () { var v = otpIz(this.value); if (v !== this.value) this.value = v; });
  if (REG_IMA) $('gZnova').addEventListener('click', async function () {
    var g = this; g.disabled = true;
    var r = await regKlic({ dejanje: 'pozabljeno', email: GES.email });
    if (r.napaka) { authMsg(r.napaka, true); g.disabled = false; return; }
    GES.znovaDo = Date.now() + 60000; znovaOdstevaj(g, GES); authMsg('Nova koda je na poti.');
  });
  $('newPwForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('newPwBtn');
    const p1 = $('newPw1').value,
      p2 = $('newPw2').value;
    if (gesloNapaka(p1)) { authMsg(gesloNapaka(p1), true, 'newPw1'); return; }
    if (p1 !== p2) { authMsg('Gesli se ne ujemata.', true, 'newPw2'); return; }
    btn.disabled = true;
    btn.textContent = 'Shranjujem …';
    const {
      error
    } = await sb.auth.updateUser({
      password: p1
    });
    btn.disabled = false;
    btn.textContent = 'Nastavi geslo';
    if (error) { authMsg(gesloStreznik(error), true, 'newPw1'); return; }
    authMsg('Geslo je nastavljeno.');
    setTimeout(start, 900);
  });
  $('logoutBtn').addEventListener('click', async () => {
    const nes = secNeshranjeno(); if (nes && !await secSmem(nes)) return;   // najprej vpraša, šele nato konča sejo
    ustaviUtrip();
    // Odjava VEDNO popolnoma ukine sejo (kot pri velikih). Ob vrnitvi te spusti noter
    // biometrija (strežniški WebAuthn izda novo sejo) ali geslo. Osvežitev strani te
    // NE odjavi — to ureja obnovitev seje ob nalaganju.
    // samo ta naprava (scope local): privzeto (global) je ukinilo VSE seje uporabnika — tudi tablico
    // v pralnici, ki je nato nehala pošiljati liste, dokler je nekdo ni znova prijavil
    try { await sb.auth.signOut({ scope: 'local' }); } catch (e) {}
    location.reload();
  });

  // Ura in datum na sredini glave
  (function () {
    var el = document.getElementById('clock'); if (!el) return;
    function tick() {
      var d = slo();
      var cas = d.toLocaleTimeString('sl-SI', { hour: '2-digit', minute: '2-digit' });
      var dat = d.toLocaleDateString('sl-SI', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      el.innerHTML = '<span class="clk-time">' + cas + '</span><span class="clk-date">' + dat + '</span>';
    }
    tick(); setInterval(tick, 15000);
  })();

  /* ── Prisotnost / zadnja prijava ─────────────────────────────────
     last_login = čas prijave; last_seen = zadnji utrip (na spletu, če < 2 min).
     Uporabimo varno RPC funkcijo, z rezervo na neposredni zapis (osebje sme). */
  var _utripTimer = null;
  // touch_last_login / touch_seen zapišeta čas v profil (security definer, le za prijavljenega);
  // prejšnja dodatna neposredna posodobitev profila je isto zapisala še enkrat (3 pisanja ob vsakem zagonu)
  function zabeleziPrijavo(uid) {
    try { sb.rpc('touch_last_login').then(function () {}, function () {}); } catch (e) {}
  }
  function utripni(uid) {
    try { sb.rpc('touch_seen').then(function () {}, function () {}); } catch (e) {}
  }
  function zacniUtrip(uid) {
    ustaviUtrip();
    utripni(uid);
    _utripTimer = setInterval(function () { if (!document.hidden) utripni(uid); }, 45000);
    document.addEventListener('visibilitychange', _vis);
    function _vis() { if (!document.hidden && JAZ) utripni(JAZ); }
    zacniUtrip._vis = _vis;
  }
  function ustaviUtrip() {
    if (_utripTimer) { clearInterval(_utripTimer); _utripTimer = null; }
    if (zacniUtrip._vis) { document.removeEventListener('visibilitychange', zacniUtrip._vis); zacniUtrip._vis = null; }
  }

  /* ══════════ STANJE ══════════ */
  let JAZ = null, JAZOD = 0,   // kdo je prijavljen in od kdaj ima račun
    JAZIME = '',
    JAZMAIL = '',
    OSEBJE = false,
    MOJEPODJETJE = null;
  var MOJPROFIL = {};
  var APP_VERZIJA = '5.29 · BETA';
  // stran in koda iste različice; sicer (objava v teku, star predpomnilnik) enkrat znova na različico — brez zanke
  (function () {
    var v = APP_VERZIJA.split(' ')[0], k = 'sc-stara-stran';
    try {
      if (_STRAN_V === v) { sessionStorage.removeItem(k); return; }
      if (sessionStorage.getItem(k) === v) return;
      sessionStorage.setItem(k, v); location.reload();
    } catch (e) {}
  })();
  var NALAGANJE = '<div class="sc-load" aria-hidden="true"><span class="sc-load-line"></span></div>';
  // Stale-while-revalidate: ob ponovnem obisku razdelka NE pobriši vsebine v nalagalnik —
  // obdrži prejšnjo (takojšen prikaz) in jo osveži v ozadju. Trak le ob prvem nalaganju.
  function sklonPranj(n) { n = Number(n) || 0; var m = Math.abs(n) % 100; return stevilo(n) + '\u00a0' + (m === 1 ? 'pranje' : m === 2 ? 'pranji' : (m === 3 || m === 4) ? 'pranja' : 'pranj'); }
  function pokaziNalaganje(box) { if (box && !box.dataset.loaded) box.innerHTML = NALAGANJE; }
  var _reloadVal = null;   // vrednost 'reload' ob nalaganju (za potisnjeno osvežitev)
  const JE_LASTNIK = () => (JAZMAIL || '').trim().toLowerCase() === 'filip@eflitte.si';
  // Super admin = lastnik ali profil s super_admin=true. Samo super admin vidi Fakture.
  const JE_SUPER = () => JE_LASTNIK() || !!(MOJPROFIL && MOJPROFIL.super_admin);
  const JE_ZAPOSLENI = () => !OSEBJE && !!(MOJPROFIL && MOJPROFIL.zaposleni);
  // Rang vloge (za hierarhijo urejanja): super=4, admin=3, osebje=2, zaposleni=1, stranka=0.
  function vlogaRang(v) { return v === 'super' ? 4 : v === 'admin' ? 3 : v === 'osebje' ? 2 : v === 'zaposleni' ? 1 : 0; }
  function mojRang() { if (JE_LASTNIK()) return 99; if (MOJPROFIL && MOJPROFIL.super_admin) return 3; if (OSEBJE) return 2; if (JE_ZAPOSLENI()) return 1; return 0; }

  /* ══════════ VLOGE & PRAVICE (Admin — ureja samo lastnik) ══════════ */
  // Razdelki, katerih vidnost/pravice je mogoče nastavljati po vlogah.
  var ADMIN_RAZDELKI = [
    ['domov', 'Domov'], ['dokumenti', 'Dokumenti'], ['prisotnost', 'Prisotnost'], ['stranke', 'Stranke'], ['reklamacije', 'Reklamacije'],
    ['arhiv', 'Spremni listi'], ['dostave', 'Dostave'], ['cipi', 'Perilo'], ['artikli', 'Cenik in artikli'], ['fakture', 'Fakture'], ['uporabniki', 'Uporabniki'],
    ['statistika', 'Statistika'], ['gorivo', 'Gorivo'], ['konzola', 'Konzola'], ['aplikacija', 'Aplikacije'], ['katalog', 'Katalog']
  ];
  var ADMIN_VLOGE = ['super', 'admin', 'osebje', 'zaposleni', 'stranka'];
  // razdelki, ki jih vloga sploh lahko dobi (Fakture in Gorivo vidi vodstvo, zaposleni le svoje ure, stranka svoje liste)
  function vlogaMozno(v, razdelek) {
    if (razdelek === 'konzola') return v === 'super';
    if (v === 'zaposleni') return razdelek === 'domov' || razdelek === 'prisotnost';
    if (v === 'stranka') return razdelek === 'domov' || razdelek === 'arhiv' || razdelek === 'katalog';
    if (razdelek === 'katalog') return false;
    return v !== 'osebje' || (razdelek !== 'fakture' && razdelek !== 'gorivo');
  }
  var ADMIN_IMENA_PRIVZ = { super: 'Super admin', admin: 'Admin', osebje: 'Osebje', zaposleni: 'Zaposleni', stranka: 'Stranka' };
  // Privzete vidne pravice (r,w,x,d) — ujemajo se z obstajajočim obnašanjem.
  function _perm(r, w, x, d) { return { r: !!r, w: !!w, x: !!x, d: !!d }; }
  var ADMIN_PRIVZ = {
    super: { dostave: _perm(1, 1, 1, 1), reklamacije: _perm(1, 1, 1, 1), cipi: _perm(1, 1, 1, 1), gorivo: _perm(1, 1, 1, 1), domov: _perm(1, 1, 1, 1), prisotnost: _perm(1, 1, 1, 1), arhiv: _perm(1, 1, 1, 1), katalog: _perm(0, 0, 0, 0), statistika: _perm(1, 1, 1, 1), artikli: _perm(1, 1, 1, 1), stranke: _perm(1, 1, 1, 1), dokumenti: _perm(1, 1, 1, 1), aplikacija: _perm(1, 1, 1, 1), fakture: _perm(1, 1, 1, 1), uporabniki: _perm(1, 1, 1, 1) },
    admin: { dostave: _perm(1, 1, 1, 1), reklamacije: _perm(1, 1, 1, 1), cipi: _perm(1, 1, 1, 1), gorivo: _perm(1, 1, 1, 1), domov: _perm(1, 1, 1, 1), prisotnost: _perm(1, 1, 1, 1), arhiv: _perm(1, 1, 1, 1), katalog: _perm(0, 0, 0, 0), statistika: _perm(1, 1, 1, 1), artikli: _perm(1, 1, 1, 1), stranke: _perm(1, 1, 1, 1), dokumenti: _perm(1, 1, 1, 1), aplikacija: _perm(1, 1, 1, 1), fakture: _perm(1, 1, 1, 1), uporabniki: _perm(1, 1, 1, 1) },
    osebje: { dostave: _perm(1, 1, 1, 1), reklamacije: _perm(1, 1, 1, 1), cipi: _perm(1, 1, 1, 1), gorivo: _perm(0, 0, 0, 0), domov: _perm(1, 1, 1, 1), prisotnost: _perm(1, 1, 1, 1), arhiv: _perm(1, 1, 1, 1), katalog: _perm(0, 0, 0, 0), statistika: _perm(1, 1, 1, 1), artikli: _perm(1, 1, 1, 1), stranke: _perm(1, 1, 1, 1), dokumenti: _perm(1, 1, 1, 1), aplikacija: _perm(1, 1, 1, 1), fakture: _perm(0, 0, 0, 0), uporabniki: _perm(0, 0, 0, 0) },
    zaposleni: { dostave: _perm(0, 0, 0, 0), reklamacije: _perm(0, 0, 0, 0), cipi: _perm(0, 0, 0, 0), gorivo: _perm(0, 0, 0, 0), domov: _perm(1, 0, 0, 0), prisotnost: _perm(1, 0, 0, 1), arhiv: _perm(0, 0, 0, 0), katalog: _perm(0, 0, 0, 0), statistika: _perm(0, 0, 0, 0), artikli: _perm(0, 0, 0, 0), stranke: _perm(0, 0, 0, 0), dokumenti: _perm(0, 0, 0, 0), aplikacija: _perm(0, 0, 0, 0), fakture: _perm(0, 0, 0, 0), uporabniki: _perm(0, 0, 0, 0) },
    stranka: { dostave: _perm(0, 0, 0, 0), reklamacije: _perm(0, 0, 0, 0), cipi: _perm(0, 0, 0, 0), gorivo: _perm(0, 0, 0, 0), domov: _perm(1, 0, 0, 0), prisotnost: _perm(0, 0, 0, 0), arhiv: _perm(1, 0, 0, 1), katalog: _perm(1, 0, 0, 0), statistika: _perm(0, 0, 0, 0), artikli: _perm(0, 0, 0, 0), stranke: _perm(0, 0, 0, 0), dokumenti: _perm(0, 0, 0, 0), aplikacija: _perm(0, 0, 0, 0), fakture: _perm(0, 0, 0, 0), uporabniki: _perm(0, 0, 0, 0) }
  };
  var ROLE_CFG = null;  // { imena:{...}, perm:{ vloga:{ razdelek:{r,w,x,d} } } }
  function roleIme(v) { return (ROLE_CFG && ROLE_CFG.imena && ROLE_CFG.imena[v]) || ADMIN_IMENA_PRIVZ[v] || v; }
  function rolePerm(v, razdelek, vrsta) {
    var base = (ROLE_CFG && ROLE_CFG.perm && ROLE_CFG.perm[v] && ROLE_CFG.perm[v][razdelek]) || (ADMIN_PRIVZ[v] && ADMIN_PRIVZ[v][razdelek]) || _perm(0, 0, 0, 0);
    return !!base[vrsta || 'r'] && vlogaMozno(v, razdelek);
  }
  function mojaVloga() { if (JE_LASTNIK()) return 'super'; if (MOJPROFIL && MOJPROFIL.super_admin) return 'admin'; if (OSEBJE) return 'osebje'; if (JE_ZAPOSLENI()) return 'zaposleni'; return 'stranka'; }
  // Sme trenutni uporabnik? Lastnik vedno; sicer po konfiguraciji vloge.
  function sme(razdelek, vrsta) { if (JE_LASTNIK()) return true; return rolePerm(mojaVloga(), razdelek, vrsta); }
  async function naloziRoleCfg() {
    // Začasna napaka baze ni razlog za privzete pravice (osebju pokažejo tudi Cenik in Statistiko): poskusi znova kot pri profilu, nato veljajo zadnje znane na tej napravi.
    for (var n = 0; ; n++) {
      try {
        var r = await sb.from('app_config').select('vrednost').eq('kljuc', 'role_config').maybeSingle();
        if (r && r.error) throw r.error;
        if (!r || !r.data || !r.data.vrednost) return;   // nikoli shranjene: veljajo ADMIN_PRIVZ
        var o = JSON.parse(r.data.vrednost);
        if (!o || typeof o !== 'object') throw new Error('role_config ni veljaven objekt');
        ROLE_CFG = o; try { localStorage.setItem('sc-vloge', r.data.vrednost); } catch (_) {}
        return;
      } catch (e) {
        if (n < 3) { await povPocakaj(1000 * (n + 1)); continue; }
        try { ROLE_CFG = JSON.parse(localStorage.getItem('sc-vloge')) || null; } catch (_) { ROLE_CFG = null; }
        try { console.warn('[vloge] nastavitev pravic ni bilo mogoče naložiti, veljajo ' + (ROLE_CFG ? 'zadnje znane' : 'PRIVZETE') + '. Razlog:', (e && e.message) || e); } catch (_) {}
        return;
      }
    }
  }
  // Dnevnik sprememb — zapiši dejanje (tiho; če tabele ni, se ne zgodi nič).
  // Napake se ne prikažejo uporabniku, a se zapišejo v konzolo — če dnevnik
  // ostane prazen, tu vidiš razlog (npr. manjka RLS pravilo → zaženi 33_audit_log.sql).
  function logDodaj(razdelek, akcija, opis) {
    try {
      sb.from('audit_log').insert({ razdelek: razdelek, akcija: akcija, opis: (opis || '').replace(/\u00a0/g, ' ').slice(0, 500), kdo_ime: JAZIME || JAZMAIL || 'osebje' })
        .then(function (r) { if (r && r.error) { try { console.warn('[audit_log] vpis zavrnjen:', r.error.message || r.error, '— preveri 33_audit_log.sql (RLS/pravice).'); } catch (e) {} } },
              function (e) { try { console.warn('[audit_log] vpis ni uspel:', e); } catch (_) {} });
    } catch (e) {}
  }
  function nastaviWho(ime) {
    $('who').innerHTML = '<span class="who-name">' + escape_(ime || '') + '</span>' + (OSEBJE || JE_ZAPOSLENI() ? '<span class="who-role">' + escape_(roleIme(mojaVloga())) + '</span>' : '');
  }
  function prvoIme() {
    let n = (JAZIME || '').trim();
    if (!n) return 'ekipa';
    if (n.indexOf('@') >= 0 && n.indexOf(' ') < 0) n = n.split('@')[0];
    n = n.split(/\s+/)[0].replace(/[._-]+/g, ' ').split(' ')[0];
    return n ? n.charAt(0).toUpperCase() + n.slice(1) : 'ekipa';
  }
  let ORGSEZNAM = [],   // za izbiro: brez izbrisanih
    ORGVSE = {},        // vse po id, tudi izbrisane (ime in podatki na listih, v fakturah in v tisku)
    ORGIME = {},
    ORGNEAKT = {},          // neaktivne stranke (baza jim ne ustvarja listov iz čipov)
    LISTI = [],
    LISTI_NAPAKA = false,   // napaka zadnjega nalaganja (loči jo od praznega arhiva)
    VSEHLISTOV = 0,
    _softDelDoc = true,     // ali obstaja stolpec documents.deleted_at (migracija 50)
    STAR_SET = new Set();   // note_id-ji, ki vsebujejo star zapis (postavka brez article_id)
  var MANJKA = [], BREZ_LISTA = [], _mkRisi = null;   // številke brez spremnega lista: nerešene in označene z »Ni lista«

  async function naloziOrge() {
    let r = await vseVrstice(function (a, b) { return sb.from('orgs').select('id,name,legal_name,address,vat_id,sort_order,active,deleted_at').order('name').order('id').range(a, b); });
    // Če tudi rezerva pade, ostane seznam prazen — brez te vrstice je videti kot »ni strank«.
    if (r.error) { try { console.warn('[stranke] seznama strank ni bilo mogoče naložiti:', (r.error.message || r.error)); } catch (_) {} if (ORGSEZNAM.length) return ORGSEZNAM; }
    // Vedno po abecedi. orgs.sort_order je ostanek ročnega razvrščanja strank, ki ga v
    // portalu ni več; stare vrednosti so nekatere stranke (npr. Gostišče Jezersko) vlekle na vrh.
    ORGIME = {}; ORGNEAKT = {}; ORGVSE = {};
    (r.data || []).forEach(o => { ORGVSE[o.id] = o; ORGIME[o.id] = o.name; if (o.active === false || o.deleted_at) ORGNEAKT[o.id] = 1; });
    ORGSEZNAM = razvrstiStranke((r.data || []).filter(o => !o.deleted_at), 'abeceda');
    strankeFiltri();
    return ORGSEZNAM;
  }
  // Izbirniki »Vse stranke« v razdelkih: seznam se je spremenil (nova, preimenovana, izbrisana stranka)
  const FILTRI_STRANK = {};
  function strankeFilter(id) {
    const s = $(id); if (!s) return null;
    FILTRI_STRANK[id] = 1; s.setAttribute('aria-label', 'Stranka');
    const opc = '<option value="">Vse stranke</option>' + ORGSEZNAM.map(o => `<option value="${o.id}">${escape_(o.name)}</option>`).join('');
    if (s._opc !== opc) { const v = s.value; s.innerHTML = opc; s._opc = opc; s.value = v; if (s.selectedIndex < 0) s.value = ''; }
    return s;
  }
  function strankeFiltri() { Object.keys(FILTRI_STRANK).forEach(strankeFilter); }
  // Možnosti za izbiro stranke v obrazcu. Stranka zapisa je lahko medtem izbrisana: ostane izbrana, sicer bi se zapis ob shranjevanju preselil k prvi na seznamu.
  function strankeOpc(izbrana, sez) {
    sez = sez || ORGSEZNAM;
    return (izbrana && !sez.some(o => o.id === izbrana) ? `<option value="${escape_(izbrana)}" selected>${escape_(ORGIME[izbrana] || '—')}</option>` : '') +
      sez.map(o => `<option value="${escape_(o.id)}"${o.id === izbrana ? ' selected' : ''}>${escape_(o.name)}</option>`).join('');
  }
  function strankePremik(o) {   // nova ali preimenovana stranka: na svoje mesto po abecedi
    ORGVSE[o.id] = o; ORGIME[o.id] = o.name;
    ORGSEZNAM = razvrstiStranke(ORGSEZNAM.filter(x => x.id !== o.id).concat([o]), 'abeceda');
    strankeFiltri();
  }
  /* ── vlečenje za razvrščanje (miška + dotik), prek namenskega ročaja ── */
  function dndSort(container, itemSel, handleSel, onDrop) {
    if (!container) return;
    container.querySelectorAll(handleSel).forEach(function (handle) {
      if (handle.dataset.dndWired) return;   // varno za večkraten klic (dinamično dodane vrstice)
      handle.dataset.dndWired = '1';
      handle.style.touchAction = 'none';
      handle.addEventListener('keydown', function (e) {   // tipkovnica: ↑ in ↓ prestavita vrstico
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        var item = handle.closest(itemSel), vse = [].slice.call(container.querySelectorAll(itemSel)), n = vse[vse.indexOf(item) + (e.key === 'ArrowUp' ? -1 : 1)];
        e.preventDefault(); if (!n) return;
        item.parentNode.insertBefore(item, e.key === 'ArrowUp' ? n : n.nextElementSibling); handle.focus({ preventScroll: true }); item.scrollIntoView({ block: 'nearest' });
        clearTimeout(container._dndUra); container._dndUra = setTimeout(function () { container._dndUra = 0; if (onDrop) onDrop([].slice.call(container.querySelectorAll(itemSel))); }, 600);
      });
      handle.addEventListener('pointerdown', function (e) {
        var item = handle.closest(itemSel); if (!item) return;
        e.preventDefault(); e.stopPropagation();
        if (item.setPointerCapture) { try { item.setPointerCapture(e.pointerId); } catch (er) {} }
        var startY = e.clientY, startX = e.clientX;
        var rect = item.getBoundingClientRect();
        var cs = getComputedStyle(item);
        // rezervni prostor (placeholder) na mestu elementa
        var ph = document.createElement(item.tagName);
        ph.className = 'dnd-ph';
        ph.style.height = rect.height + 'px';
        ph.style.margin = cs.margin;
        var prvotni = item.nextElementSibling;
        item.parentNode.insertBefore(ph, item);
        // dvigni element, da sledi kazalcu (brez preračunavanja postavitve seznama)
        item.classList.add('dnd-lift');
        item.style.width = rect.width + 'px';
        item.style.height = rect.height + 'px';
        item.style.position = 'fixed';
        item.style.left = rect.left + 'px';
        item.style.top = rect.top + 'px';
        item.style.margin = '0';
        var moved = false, caka = !!container._dndUra; clearTimeout(container._dndUra); container._dndUra = 0;   // premik s puščico, ki še ni shranjen, se shrani s tem
        function reals() {
          return [].slice.call(container.querySelectorAll(itemSel)).filter(function (el) { return el !== item && !el.classList.contains('dnd-ph'); });
        }
        var drsnik = container; while (drsnik && !drsnik.matches('.okno-telo,.sc-modal') && !(/auto|scroll/.test(getComputedStyle(drsnik).overflowY) && drsnik.scrollHeight > drsnik.clientHeight)) drsnik = drsnik.parentElement;
        var stran = !drsnik || drsnik === document.body || drsnik === document.documentElement; if (stran) drsnik = document.scrollingElement;
        var zadnji = null, okvir = 0;
        function obRobu() {   // kazalec ob zgornjem ali spodnjem robu: seznam se pomika
          okvir = 0; if (!zadnji) return;
          var r = stran ? { top: 0, bottom: window.innerHeight } : drsnik.getBoundingClientRect(), rob = 72, y = zadnji.clientY;
          var k = y < r.top + rob ? y - r.top - rob : y > r.bottom - rob ? y - r.bottom + rob : 0;
          if (!k) return;
          var prej = drsnik.scrollTop; drsnik.scrollTop += Math.max(-16, Math.min(16, k / 4));
          if (drsnik.scrollTop !== prej) { premakni(zadnji); okvir = requestAnimationFrame(obRobu); }
        }
        function move(ev) {
          moved = true; if (ev.cancelable) ev.preventDefault();
          zadnji = ev; premakni(ev); if (!okvir) okvir = requestAnimationFrame(obRobu);
        }
        function premakni(ev) {
          item.style.transform = 'translate(' + (ev.clientX - startX) + 'px,' + (ev.clientY - startY) + 'px)';
          var list = reals(); if (!list.length) return;
          // ZAZNAVA cilja iz POSTAVITVE (offset*), ne iz getBoundingClientRect —
          // ker transformi med FLIP-animacijo NE vplivajo na offset, se cilj ne trese.
          var phr = ph.getBoundingClientRect(), px = ev.clientX - phr.left + ph.offsetLeft, py = ev.clientY - phr.top + ph.offsetTop;   // rezervni prostor nima transforma: velja ne glede na to, kateri prednik se pomika
          var boxes = list.map(function (el) { return { el: el, L: el.offsetLeft, T: el.offsetTop, W: el.offsetWidth, H: el.offsetHeight }; });
          var isGrid = boxes.length > 1 && Math.abs(boxes[0].T - boxes[1].T) < boxes[0].H / 2;
          var target = null;
          for (var i = 0; i < boxes.length; i++) {
            var b = boxes[i], cy = b.T + b.H / 2, cx = b.L + b.W / 2, after;
            if (!isGrid) { after = py < cy; }
            else { after = (b.T > py + 1) || (Math.abs(cy - py) <= b.H / 2 && cx > px); }
            if (after) { target = b.el; break; }
          }
          // če je rezervni prostor že na pravem mestu, ne premikaj (prepreči utripanje)
          var refNow = ph.nextElementSibling; while (refNow === item) { refNow = refNow ? refNow.nextElementSibling : null; }
          if (refNow === (target || null)) return;
          // FLIP: zabeleži prikazane pozicije, premakni placeholder, animiraj razliko
          var before = list.map(function (el) { return el.getBoundingClientRect(); });
          if (target) container.insertBefore(ph, target); else container.appendChild(ph);
          list.forEach(function (el, idx) {
            var nb = el.getBoundingClientRect(); var dX = before[idx].left - nb.left, dY = before[idx].top - nb.top;
            if (dX || dY) { el.style.transition = 'none'; el.style.transform = 'translate(' + dX + 'px,' + dY + 'px)';
              requestAnimationFrame(function () { el.style.transition = 'transform .18s cubic-bezier(.2,0,0,1)'; el.style.transform = ''; }); }
          });
        }
        function esc(ev) { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); up({ type: 'pointercancel' }); } }
        function up(ev) {
          zadnji = null; cancelAnimationFrame(okvir);
          document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); window.removeEventListener('keydown', esc, true);
          var preklic = !!ev && ev.type === 'pointercancel'; if (preklic && ph.parentNode) ph.parentNode.insertBefore(ph, prvotni);
          // posedi element na mesto placeholderja (mehak doskok — X in Y, tudi v mreži)
          var endRect = ph.getBoundingClientRect();
          item.style.transition = 'transform .18s cubic-bezier(.2,0,0,1)';
          item.style.transform = 'translate(' + (endRect.left - rect.left) + 'px,' + (endRect.top - rect.top) + 'px)';
          var done = function () {
            if (ph.parentNode) ph.parentNode.insertBefore(item, ph);
            if (ph.parentNode) ph.parentNode.removeChild(ph);
            item.classList.remove('dnd-lift');
            item.style.position = ''; item.style.left = ''; item.style.top = ''; item.style.width = '';
            item.style.height = ''; item.style.margin = ''; item.style.transform = ''; item.style.transition = '';
            // počisti morebitne preostale prehode/transforme na sosedih
            reals().forEach(function (el) { el.style.transition = ''; el.style.transform = ''; });
            if (((moved && !preklic) || caka) && onDrop) onDrop([].slice.call(container.querySelectorAll(itemSel)));
          };
          if (moved) setTimeout(done, 180); else done();
        }
        document.addEventListener('pointermove', move, { passive: false }); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up); window.addEventListener('keydown', esc, true);
      });
    });
  }
  var DND_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';
  // Drobne ikone v besedilu (namesto znakov ✎ ⚠ ✚ 📁): ena debelina črte, barva iz besedila.
  function ikoT(pot) { return '<svg class="iko-t" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + pot + '</svg>'; }
  var IKO_T_POZOR = ikoT('<path d="M10.3 4.2 2.6 17.6A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-2.9L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.2M12 16.9v.1"/>');
  var IKO_T_SVINC = ikoT('<path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m13.5 8.5 3 3"/>');
  var IKO_T_PLUS = ikoT('<path d="M12 5v14M5 12h14"/>');
  var IKO_ZAPRI = '<svg class="iko-x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M17 7 7 17M7 7l10 10"/></svg>';
  var IKO_NAZAJ = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18 9 12l6-6"/></svg>';
  function ikoG(pot) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + pot + '</svg>'; }
  var IKO_TISK = ikoG('<path d="M7 8.5V3.5h10v5"/><rect x="3.5" y="8.5" width="17" height="8.5" rx="2"/><path d="M7 14h10v6.5H7z"/><path d="M17 11.5h.01"/>');
  var IKO_UREDI = ikoG('<path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m13.5 8.5 3 3"/>');
  var IKO_KOS = ikoG('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6"/>');
  var IKO_POVECAJ = ikoG('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3M11 8.4v5.2M8.4 11h5.2"/>');
  var IKO_POMANJSAJ = ikoG('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3M8.4 11h5.2"/>');
  var IKO_PRENOS = ikoG('<path d="M12 4v12M7 11l5 5 5-5"/><path d="M5 20h14"/>');
  var IKO_KLJUKICA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  var IKO_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  var IKO_ZGOD = ikoG('<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3.5 4.5V9H8"/><path d="M12 8v4.5l3 2"/>');   // star zapis
  var IKO_T_NAZAJ = ikoT('<path d="M15 6l-6 6 6 6"/>');
  var IKO_T_MAPA = ikoT('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>');
  // Oceni postavko: RDEČ, če ni izbran artikel; ORANŽEN, če je artikel brez količine.
  function _ocenaPostavke(row) {
    if (!row) return;
    var sel = row.querySelector('[data-pn]'), pk = row.querySelector('[data-pk]');
    var hasArt = !!(sel && (sel.value || '').trim());
    var qv = pk ? (pk.value || '').trim() : '';
    var hasQty = qv !== '' && Number(qv) > 0;
    if (sel) sel.classList.toggle('post-err', !hasArt);
    var btn = row.querySelector('[data-artbtn]'); if (btn) btn.classList.toggle('post-err', !hasArt);   // rdeč okvir na po meri izbirniku
    if (pk) pk.classList.toggle('post-warn', hasArt && !hasQty);
  }
  // Izolirani okvirček z ID izbranega artikla (levo od imena); prazen, dokler ni izbire.
  function _osveziPid(row) {
    if (!row) return;
    var sel = row.querySelector('[data-pn]'), pid = row.querySelector('[data-pid]');
    if (!sel || !pid) return;
    var o = sel.options[sel.selectedIndex] || null;
    pid.textContent = (o && o.value) ? (o.getAttribute('data-koda') || '') : '';
  }
  // Vnos količin kot v Excelu: stolpec količin je ena »kolona«.
  //  Enter / ↓ / Tab → naslednja vrstica · Shift+Enter / ↑ / Shift+Tab → prejšnja
  //  (↑↓ prej spreminjala število — nevarno), Backspace/Delete pobriše CELO število,
  //  lepljenje stolpca iz Excela se razporedi po vrsticah navzdol.
  function _pkSosed(inp, smer) {
    var el = inp && inp.closest ? inp.closest('.ur-post') : null;
    while (el) {
      el = smer > 0 ? el.nextElementSibling : el.previousElementSibling;
      if (el && el.classList && el.classList.contains('ur-post')) return el.querySelector('[data-pk]');
    }
    return null;
  }
  function _pkPojdi(inp, smer) { var n = _pkSosed(inp, smer); if (!n) return false; n.focus(); try { n.select(); } catch (e) {} return true; }
  function _pkEnter(e) {
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      if (e.target.value !== '') { e.target.value = ''; e.target.dispatchEvent(new Event('input', { bubbles: true })); }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); _pkPojdi(e.target, e.key === 'ArrowDown' ? 1 : -1); return; }
    if (e.key === 'Tab') { if (_pkPojdi(e.target, e.shiftKey ? -1 : 1)) e.preventDefault(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (!_pkPojdi(e.target, e.shiftKey ? -1 : 1)) { try { e.target.blur(); } catch (e3) {} }
  }
  document.addEventListener('paste', function (e) {
    var t = e.target; if (!(t && t.matches && t.matches('.ur-post input[data-pk],input[data-kosov],input[data-seq]'))) return;
    var txt = ((e.clipboardData || window.clipboardData) || { getData: function () { return ''; } }).getData('text') || '';
    var vr = txt.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map(function (v) { return v.split('\t').pop().trim(); });   // več stolpcev: zadnji je količina
    if (!t.matches('[data-pk]')) vr = [vr[0].replace(/\/\d+$/, '')];   // številka lista je lahko prilepljena z letom
    if (vr.length < 2 && /^\d*$/.test(vr[0]) && vr[0] === txt) return;   // samo števke: običajno lepljenje
    e.preventDefault();
    var inp = t, n = 0;
    for (var i = 0; i < vr.length && inp; i++) {
      var v = kosovIz(vr[i]);
      if (vr.length < 2 && !(v > 0)) break;   // besedilo v polju s številom ne naredi ničesar
      inp.value = v > 0 ? String(v) : ''; inp.dispatchEvent(new Event('input', { bubbles: true })); if (v > 0) n++;
      if (i < vr.length - 1) inp = _pkSosed(inp, 1);
    }
    var zmanjkalo = i < vr.length;
    if (vr.length > 1) toast('Prilepljeno: ' + n + (n === 1 ? ' količina' : (n === 2 ? ' količini' : (n < 5 ? ' količine' : ' količin'))) + (zmanjkalo ? ' (zmanjkalo je vrstic)' : ''));
  });
  // Ob fokusu količine se CELOTNO število označi — jasno se vidi, katero celico urejaš,
  // tipkanje pa število nadomesti (kot v Excelu). setTimeout, da klik ne razveljavi označbe.
  document.addEventListener('focusin', function (e) {
    var t = e.target;
    if (t && t.matches && t.matches('.ur-post input[data-pk]')) {
      t._vnos = false; setTimeout(function () { if (document.activeElement === t && !t._vnos) try { t.select(); } catch (e2) {} }, 0);   // če je prva števka že vpisana, bi jo označba podrla
    }
  });
  document.addEventListener('input', function (e) { if (e.target.matches && e.target.matches('.ur-post input[data-pk]')) e.target._vnos = true; }, true);
  // Ključ artikla v vrstici (sifra > article_id > ime) — za zaznavo dvojnikov.
  function _artKljuc(row) {
    var sel = row && row.querySelector('[data-pn]'); if (!sel) return '';
    var opt = sel.selectedOptions && sel.selectedOptions[0];
    var sif = opt && opt.dataset.sifra ? opt.dataset.sifra : '';
    var aid = opt && opt.dataset.aid ? opt.dataset.aid : '';
    var nm = (sel.value || '').trim().toLowerCase();
    if (sif) return 's' + sif; if (aid) return 'a' + aid; return nm ? ('n' + nm) : '';
  }
  // Če je isti artikel že v drugi vrstici: scrolla do nje, obrobo utripne in vrne true.
  function _dvojnikArtikla(row) {
    var k = _artKljuc(row); if (!k) return false;
    var cont = row.closest('[data-postavke]') || row.parentNode; if (!cont) return false;
    var rows = [].slice.call(cont.querySelectorAll('.ur-post'));
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] === row) continue;
      if (_artKljuc(rows[i]) === k) {
        var obst = rows[i];
        try { obst.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
        obst.classList.remove('post-flash'); void obst.offsetWidth; obst.classList.add('post-flash');
        setTimeout(function () { obst.classList.remove('post-flash'); }, 1400);
        return true;
      }
    }
    return false;
  }
  var EYE_ON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="2.6"/></svg>';
  var EYE_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 4l16 16"/><path d="M9.5 5.2A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.6"/><path d="M6.2 7.3A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 3.3-.6"/></svg>';

  /* ══════════ ZAGON ══════════ */
  // umakni zagonski zaslon; trak povezave (če je prižgan) gre iz njega v glavo
  function zagonKonec() {
    try { if (window.__SC) window.__SC.zaganjam = false; } catch (e) {}
    try { if (window.scBootDone) window.scBootDone(); } catch (e) {}
    if (POV.stanje !== 'ok') povRisi();
  }
  // Vrne false, če uporabnika ni mogoče preveriti (ni povezave, seja potekla/preklicana);
  // razlog je v ZAGON_NAPAKA. Prej je tiho končala in portal je obstal na golem
  // prijavnem zaslonu (»Peremo, vi pa blestite.«) brez obrazca.
  var ZAGON_NAPAKA = null;
  async function start() {
    ZAGON_NAPAKA = null;
    let _gu = null;
    // brez povezave (ali osvežitev seje ne uspe zaradi omrežja): zagonski zaslon pove stanje in počaka — ne prijava
    for (;;) {
      try { _gu = await sb.auth.getUser(); } catch (e) { if (jeOmreznaNapaka(e)) { await povPocakaj(1500); continue; } ZAGON_NAPAKA = e; return false; }
      if (_gu && _gu.error && jeOmreznaNapaka(_gu.error)) { await povPocakaj(1500); continue; }
      break;
    }
    const user = _gu && _gu.data && _gu.data.user;
    if (!user) { ZAGON_NAPAKA = (_gu && _gu.error) || new Error('ni uporabnika'); return false; }
    JAZ = user.id; JAZOD = +new Date(user.created_at) || 0;
    // hkrati s profilom: stranke in pravice vlog (neodvisni) — prej trije zaporedni klici
    var _orgeP = naloziOrge(), _vlogeP = naloziRoleCfg().catch(function () {});
    let profil = null;
    for (let _n = 0; ; _n++) {   // napaka baze ni račun stranke: počakaj in poskusi znova, sicer sporočilo na prijavi
      const _pr = await sb.from('profiles').select('full_name,is_staff,super_admin,active,zaposleni,nastavitve,avatar_url,phone,contact_email').eq('id', user.id).maybeSingle();
      if (!_pr.error) { profil = _pr.data || null; break; }
      if (_n >= 4) { JAZ = null; ZAGON_NAPAKA = _pr.error; ZAGON_NAPAKA.zacasna = true; return false; }
      await povPocakaj(1000 * (_n + 1));
    }
    if (profil && profil.active === false) {   // izklopljen račun
      JAZ = null; ZAGON_NAPAKA = new Error('izklopljen'); ZAGON_NAPAKA.izklopljen = true;
      try { await sb.auth.signOut({ scope: 'local' }); } catch (e) {}
      return false;
    }
    MOJPROFIL = profil || {};
    prednaloziAvatar(MOJPROFIL.avatar_url);   // Moj račun: slika je ob odprtju že naložena in dekodirana
    // uveljavi sinhronizirane nastavitve (tema, pogled, vrstni red menija, razvrstitve)
    if (profil && profil.nastavitve) { uporabiNastavitve(profil.nastavitve); uporabiTemo(); oznaciTemo(); uporabiPogled(); osveziPogledSege(); }
    OSEBJE = !!(profil !== null && profil !== void 0 && profil.is_staff);
    JAZIME = (profil && profil.full_name) || user.email;
    JAZMAIL = user.email || '';
    nastaviWho(JAZIME);
    zapomniProfil({ email: user.email, name: JAZIME, avatar: (profil && profil.avatar_url) || '', uid: user.id });
    $('racunMail').textContent = user.email;
    /* Zabeleži čas te prijave in začni sporočati prisotnost (kdo je na spletu). */
    zabeleziPrijavo(user.id);
    zacniUtrip(user.id);
    /* Naslov nastavimo že pred prikazom, da za trenutek ne utripne »Pregled«. */
    if ($('domovNaslov')) $('domovNaslov').textContent = OSEBJE ? (pozdrav() + ', ' + prvoIme()) : 'Vaš pregled';
    if (window.scBootZnova && window.scBootZnova()) await new Promise(ok => setTimeout(ok, 220));   // po prijavi se nalagalni zaslon pretopi čez prijavo (ob zagonu je že prikazan)
    $('auth').style.display = 'none';
    $('app').classList.add('show');
    if (POV.stanje !== 'ok') povRisi();   // trak iz (zdaj skrite) glave prijave v glavo portala
    await _orgeP;
    if (!OSEBJE && ORGSEZNAM.length === 1) MOJEPODJETJE = ORGSEZNAM[0];
    await _vlogeP;
    nastaviWho(JAZIME);   // imena vlog lahko lastnik spremeni (Admin)
    meni();
    // Domov potrebuje le zadnje liste: izriše se z njimi, vsi ostali pridejo v ozadju. Drugi začetni razdelek (#arhiv …) počaka na vse.
    var _zac = zacetniRazdelek(), _delno = _zac === 'domov' && (OSEBJE || MOJPROFIL.super_admin);
    await naloziListe(_delno ? { zadnji: true } : null);
    pojdi(_zac);   // ob ponovnem nalaganju ostane isti razdelek (#arhiv …), sicer Domov
    if (LISTI_DELNI) LISTI_POLNI = naloziListe().then(listiPolni, function () { LISTI_POLNI = null; });
    // Portal je sestavljen in prva stran izrisana → gladko umakni zagonski zaslon.
    try { requestAnimationFrame(zagonKonec); } catch (e) { zagonKonec(); }
    zazeniCustomSelecte();
    try { pokaziObvestila(); } catch (e) {}
    try { narociObvestila(); } catch (e) {}
    try { narociZivo(); } catch (e) {}
    try { preberiReload(); } catch (e) {}
    setTimeout(osnObnovi, 500);
    try { morebitiPromoBio(); } catch (e) {}
    // V OZADJU prednaloži razdelke, do katerih ima uporabnik dostop, da se ob
    // kliku odprejo TAKOJ (brez nalagalnega traku). Zamik, da ne moti prvega izrisa.
    try { setTimeout(function () { Promise.resolve(LISTI_POLNI).then(prednaloziRazdelke, prednaloziRazdelke); }, 700); } catch (e) {}   // prednalaganje z vsemi listi
  }
  // vsi listi so naloženi: odprt razdelek, ki jih bere, se tiho izriše znova (Domov: stolpci po mesecih)
  function listiPolni() {
    LISTI_POLNI = null;
    var sec = document.querySelector('.sec:not(.hidden)'), id = sec && sec.id;
    if (id === 'sec-arhiv' && _arhVKosu) return;
    if (_okno || zaposlenZDelom()) { setTimeout(listiPolni, 3000); return; }   // po koncu urejanja
    if (id === 'sec-domov') risiPregled(true);
    else if (id === 'sec-arhiv') risiArhiv();
    else if (id === 'sec-statistika') risiUcinek();
  }
  // Prednalaganje: renderira razdelke v skrite bloke (nastavi dataset.loaded), zamaknjeno,
  // da ne pošljemo vseh poizvedb naenkrat. Napake tiho spregleda.
  function prednaloziRazdelke() {
    if (OSEBJE && sme('reklamacije', 'r')) naloziReklamacije().then(null, function () {});   // okno lista pokaže svojo reklamacijo
    if (!zmBeri().vnaprej) return;   // Zmogljivost: brez nalaganja vnaprej (razdelek se naloži ob odprtju)
    var op = [];
    try {
      if (OSEBJE) {
        op.push(risiArhiv);
        if (sme('prisotnost', 'r')) op.push(risiPrisotnost);
        if (sme('statistika', 'r')) op.push(function () { return risiUcinek(true); });
        if (sme('stranke', 'r')) op.push(risiStranke);
        if (sme('reklamacije', 'r')) op.push(risiReklamacije);
        if (sme('artikli', 'r')) op.push(risiArtikli);
        if (JE_SUPER()) op.push(risiFakture);
        if (sme('uporabniki', 'r')) op.push(loadUsers);
        if (sme('dokumenti', 'r')) op.push(function () { return risiDokumenti(true); });
        if (sme('cipi', 'r')) op.push(function () { return risiCipe(true); });
      } else if (JE_ZAPOSLENI()) {
        op.push(risiPrisotnost);
      } else if (MOJEPODJETJE) {
        op.push(risiKatalog);
      }
    } catch (e) {}
    var i = 0;
    (function naprej() {
      if (i >= op.length) return;
      var fn = op[i++];
      try { Promise.resolve(fn()).catch(function () {}); } catch (e) {}
      setTimeout(naprej, 450);   // zamik med razdelki
    })();
  }

  /* ══════════ STRANSKI MENI ══════════ */
  const IKONE = {
    domov: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/>',
    arhiv: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v10.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V8"/><path d="M10 12h4"/>',
    stranke: '<path d="M3 20h18"/><path d="M5 20V6l7-3 7 3v14"/><path d="M9.5 20v-4h5v4"/>',
    katalog: '<path d="M4 5.5h7v13H4Z"/><path d="M13 5.5h7v13h-7Z"/>',
    uporabniki: '<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17.5" cy="10" r="2.4"/><path d="M15.5 19a4.5 4.5 0 0 1 5-4.4"/>',
    racun: '<circle cx="12" cy="8" r="3.4"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/>',
    uvoz: '<path d="M12 3v11"/><path d="M8 10.5 12 14.5l4-4"/><path d="M4 16v3.5h16V16"/>',
    fakture: '<path d="M6 3h9l3 3v15l-2.5-1.5L13 22l-2.5-1.5L8 22l-2-1.5L6 3Z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    statistika: '<path d="M3 3v18h18"/><rect x="7" y="11" width="3" height="7" rx="1"/><rect x="12" y="7" width="3" height="11" rx="1"/><rect x="17" y="14" width="3" height="4" rx="1"/>',
    ceniki: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0l-7.2-7.2A2 2 0 0 1 3 12V4a1 1 0 0 1 1-1h8a2 2 0 0 1 1.4.6l7.2 7.2a2 2 0 0 1 0 2.6Z"/><circle cx="7.5" cy="7.5" r="1.4"/>',
    prijave: '<circle cx="12" cy="8" r="3.4"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/><path d="M12 8v0"/>',
    prisotnost: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    ucinek: '<path d="M4 15a8 8 0 0 1 16 0"/><path d="M12 15l4-4"/><circle cx="12" cy="15" r="1.3"/>',
    artikli: '<path d="M3 12l8.5-8.5a2 2 0 0 1 1.4-.5H19a2 2 0 0 1 2 2v6.1a2 2 0 0 1-.6 1.4L12 21Z"/><circle cx="16.5" cy="7.5" r="1.3"/>',
    aplikacija: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 5.5h3"/><path d="M12 18.2h.01"/>',
    dokumenti: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>',
    cipi: '<rect x="3.5" y="13.5" width="17" height="6" rx="1.6"/><path d="M5.5 13.5v-3a1.5 1.5 0 0 1 1.5-1.5h10a1.5 1.5 0 0 1 1.5 1.5v3"/><path d="M8 9V6.5A1.5 1.5 0 0 1 9.5 5h5A1.5 1.5 0 0 1 16 6.5V9"/>',   // Perilo: kup zloženega perila
    rfid: '<path d="M9 8.5a5 5 0 0 1 0 7"/><path d="M12.5 6a8.5 8.5 0 0 1 0 12"/><path d="M16 3.5a12 12 0 0 1 0 17"/><circle cx="5.5" cy="12" r="1.3"/>',
    konzola: '<path d="M3 11v2a1 1 0 0 0 1 1h2l4 4V6L6 10H4a1 1 0 0 0-1 1Z"/><path d="M15 8a4 4 0 0 1 0 8"/><path d="M18 5a8 8 0 0 1 0 14"/>',
    nastavitve: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    admin: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9.5 12.2l1.8 1.8 3.4-3.6"/>',
    gorivo: '<path d="M4 20V5.5A1.5 1.5 0 0 1 5.5 4h6A1.5 1.5 0 0 1 13 5.5V20"/><path d="M3 20h11"/><path d="M6 8h4"/><path d="M13 10h3.5a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V9l-2.5-2.5"/>'
  };
  const ikona = k => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' + 'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IKONE[k] + '</svg>';
  // Osnovni (privzeti) glavni razdelki menija za trenutnega uporabnika.
  function glavniMeni() {
    // Lastnik: vedno vse (Admin ureja pravice ostalih, sebi jih ne more odvzeti).
    if (JE_LASTNIK()) {
      return [['domov', 'Domov'], ['dokumenti', 'Dokumenti'], ['prisotnost', 'Prisotnost'], ['stranke', 'Stranke'],
        ['arhiv', 'Spremni listi'], ['cipi', 'Perilo'], ['artikli', 'Cenik in artikli'], ['fakture', 'Fakture'], ['uporabniki', 'Uporabniki'],
        ['statistika', 'Statistika']];
    }
    // Ostali: vidnost razdelkov po pravicah vloge (nastavljivo v Admin).
    var vl = mojaVloga(), out = [];
    ADMIN_RAZDELKI.forEach(function (s) { if (s[0] !== 'konzola' && s[0] !== 'aplikacija' && rolePerm(vl, s[0], 'r')) out.push(s); });
    if (!out.some(function (x) { return x[0] === 'domov'; })) out.unshift(['domov', 'Domov']);
    // Reklamacije, Dostave in Gorivo so zavihki svoje skupine: v meniju je le njen prvi dovoljeni razdelek
    return out.filter(function (x) { var c = claniSkupine(skupinaOd(x[0])); return !c.length || c[0][0] === x[0]; });
  }
  // Sorodni razdelki so en vnos v meniju z zavihki na vrhu razdelka (meni 15 → 11).
  var SKUPINE = {
    uporabniki: { ime: 'Uporabniki', clani: [['uporabniki', 'Uporabniki'], ['admin', 'Vloge'], ['dnevnik', 'Dnevnik'], ['konzola', 'Konzola']] },
    arhiv: { ime: 'Spremni listi', clani: [['arhiv', 'Spremni listi'], ['dostave', 'Dostave']] },
    stranke: { ime: 'Stranke', clani: [['stranke', 'Stranke'], ['reklamacije', 'Reklamacije']] },
    statistika: { ime: 'Statistika', clani: [['statistika', 'Statistika'], ['gorivo', 'Gorivo']] },
    nastavitve: { ime: 'Nastavitve', clani: [['nastavitve', 'Splošno'], ['racun', 'Moj račun'], ['aplikacija', 'Aplikacije']] }
  };
  function smeRazdelek(k) {
    if (k === 'admin' || k === 'dnevnik' || k === 'konzola') return JE_LASTNIK();
    if (k === 'racun') return true;
    if (k === 'nastavitve') return OSEBJE || JE_LASTNIK();
    if (JE_ZAPOSLENI()) return false;
    return sme(k, 'r');
  }
  function claniSkupine(g) { return SKUPINE[g] ? SKUPINE[g].clani.filter(function (x) { return smeRazdelek(x[0]); }) : []; }
  function skupinaOd(k) { for (var g in SKUPINE) { if (SKUPINE[g].clani.some(function (x) { return x[0] === k; })) return g; } return k; }
  // Zavihki skupine v glavi, tik pod naslovom in pred filtri (ob preklopu ne skočijo); naslov razdelka = ime skupine.
  function risiSkupino(kam) {
    var g = skupinaOd(kam), clani = claniSkupine(g), sec = document.getElementById('sec-' + kam); if (!sec) return;
    var h2 = sec.querySelector('.head h2'), tabs = sec.querySelector('.sk-tabs');
    if (tabs && !tabs.querySelector('[data-sk]')) return;   // Prisotnost ima svoja zavihka
    if (h2 && !h2.dataset.izv) h2.dataset.izv = h2.textContent;
    if (!SKUPINE[g] || clani.length < 2) { if (tabs) tabs.parentNode.remove(); if (h2) h2.textContent = h2.dataset.izv; return; }
    if (h2) h2.textContent = SKUPINE[g].ime;
    if (!tabs) { tabs = document.createElement('div'); tabs.className = 'pris-tabs sk-tabs'; tabs.setAttribute('role', 'tablist');
      var gl = sec.querySelector('.head'), vr = document.createElement('div'); vr.className = 'sk-vrsta'; vr.appendChild(tabs); gl.insertBefore(vr, gl.querySelector('.filtri')); }
    tabs.innerHTML = clani.map(function (x) { return '<button type="button" role="tab" class="pris-tab' + (x[0] === kam ? ' on' : '') + '" aria-selected="' + (x[0] === kam) + '" data-sk="' + x[0] + '">' + escape_(x[1]) + '</button>'; }).join('');
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('.sk-tabs [data-sk]'); if (b && !b.classList.contains('on')) pojdi(b.dataset.sk); });
  // Bližnjice (računalnik): »/« ali Ctrl/⌘+K = iskanje na strani, »N« = glavno dejanje strani (Nov …).
  // Ne med tipkanjem v polje in ne, ko je odprto okno ali potrditev.
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.isComposing) return;
    var t = e.target, tip = t && (t.tagName || '');
    if (tip === 'INPUT' || tip === 'TEXTAREA' || tip === 'SELECT' || (t && t.isContentEditable)) return;
    if (_okno || document.querySelector('.sc-modal-back, .dok-lb')) return;
    var sec = document.querySelector('.sec:not(.hidden)'); if (!sec) return;
    var iskanje = (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K'));
    if (iskanje) {
      var f = sec.querySelector('.filtri input[type="search"], .filtri input[type="text"], .head input[type="search"]');
      if (f && f.offsetParent) { e.preventDefault(); f.focus(); f.select && f.select(); }
      return;
    }
    if ((e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      var g = sec.querySelector('.head-akc .btn.tb-prim');
      if (g && g.offsetParent && !g.disabled) { e.preventDefault(); g.click(); }
    }
  });
  function menijVrstni() { try { return JSON.parse(localStorage.getItem('sc-menu-order') || '[]') || []; } catch (e) { return []; } }
  // Uporabi shranjeni vrstni red; nove razdelke pripni na konec, neveljavne izpusti.
  // »Pregled« (domov) je vedno prvi in ga ni mogoče premakniti.
  function urediGlavni(g) {
    var ord = menijVrstni();
    var out;
    if (!ord.length) { out = g.slice(); }
    else {
      var poK = {}; g.forEach(function (x) { poK[x[0]] = x; });
      out = [];
      ord.forEach(function (k) { if (poK[k]) { out.push(poK[k]); delete poK[k]; } });
      g.forEach(function (x) { if (poK[x[0]]) out.push(x); });
    }
    // Prisili »domov« na prvo mesto.
    var di = out.findIndex(function (x) { return x[0] === 'domov'; });
    if (di > 0) { var d = out.splice(di, 1)[0]; out.unshift(d); }
    return out;
  }
  function meni() {
    let glavni, nast;
    glavni = urediGlavni(glavniMeni());
    var _ns = claniSkupine('nastavitve');
    nast = _ns.length > 1 ? [[_ns[0][0], 'Nastavitve', 'nastavitve']] : [['racun', 'Moj račun']];
    const veja = ([k, l, ik]) => `<a href="#${k}" data-go="${k}">${ikona(ik || k)}${l}</a>`;
    $('side').innerHTML = '<span class="side-slider" aria-hidden="true"></span>' + glavni.map(veja).join('') + '<div class="side-sep"></div>' + nast.map(veja).join('') +
      '<div class="side-foot">' + (OSEBJE ? '<button type="button" class="side-ver" title="Kaj je novega">Različica ' + escape_(APP_VERZIJA) + '</button>' : '') + '<a class="side-eflitte" href="https://eflitte.si" target="_blank" rel="noopener" aria-label="Izdelava eflitte">Izdelava <svg class="ef-logo" viewBox="0 0 437.86 136.56" aria-hidden="true"><use href="#efLogo"/></svg></a></div>';
    const _side = $('side');
    const _sl = _side.querySelector('.side-slider');
    const premakniDrsnik = a => {
      if (!_sl || !a) return;
      _sl.style.transform = 'translateY(' + a.offsetTop + 'px)';
      _sl.style.left = a.offsetLeft + 'px';
      _sl.style.width = a.offsetWidth + 'px';
      _sl.style.height = a.offsetHeight + 'px';
      _side.classList.add('sl-on');
    };
    meni._drsnik = () => { premakniDrsnik(_side.querySelector('a.on')); };
    _side.querySelectorAll('a[data-go]').forEach(a => {
      a.addEventListener('click', e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); pojdi(a.dataset.go); zapriMeni(); });
      a.addEventListener('mouseenter', () => premakniDrsnik(a));
    });
    _side.addEventListener('mouseleave', () => meni._drsnik());
  }
  function zapriMeni() {
    $('side').classList.remove('on');
    $('scrim').classList.remove('on');
    $('burger').classList.remove('open');
    $('burger').setAttribute('aria-expanded', 'false');
    document.body.classList.remove('meni-odprt');
    zgoUredi();
  }
  $('burger').addEventListener('click', () => {
    const on = $('side').classList.toggle('on');
    $('scrim').classList.toggle('on', on);
    $('burger').classList.toggle('open', on);
    $('burger').setAttribute('aria-expanded', on ? 'true' : 'false');
    document.body.classList.toggle('meni-odprt', on);
    zgoUredi();
  });
  $('scrim').addEventListener('click', zapriMeni);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('meni-odprt') && !zgoVrhnje()) { zapriMeni(); $('burger').focus(); } });
  // ── Nazaj (gumb brskalnika, gib z roba telefona) ──
  // Odprto okno, vprašanje, slika ali meni ima svoj vnos v zgodovini. Nazaj zato zapre vrhnjega (neshranjeno vpraša) in portal
  // ostane odprt. Ko se zadnji zapre drugače, se vnos umakne. Brez odprtega okna gre Nazaj na prejšnji razdelek, na isto višino.
  var _zgo = { sam: false, ura: null, varno: null, caka: null, gib: false, mir: 0 };
  try { history.scrollRestoration = 'manual'; if (history.state && history.state.sloj) history.replaceState(null, ''); } catch (e) {}
  function zgoVnos() { try { return !!(history.state && history.state.sloj); } catch (e) { return false; } }
  function zgoVrhnje() { return [].slice.call(document.querySelectorAll('body > .okno-back.show, body > .sc-modal-back.show, body > .dok-lb.show')).pop() || null; }
  function zgoUredi() {
    clearTimeout(_zgo.ura); if (_zgo.sam) return;
    if (document.body.classList.contains('meni-odprt') || document.querySelector('body > .okno-back, body > .sc-modal-back, body > .dok-lb')) {
      if (zgoVnos()) return;
      var mir = _zgo.mir - Date.now(); if (mir > 0) { _zgo.ura = setTimeout(zgoUredi, mir); return; }
      try { history.pushState({ sloj: 1 }, ''); } catch (e) {}
    } else if (zgoVnos()) _zgo.ura = setTimeout(zgoUmakni, 400);   // naslednje okno morda že prihaja
  }
  function zgoUmakni() {
    if (_zgo.sam || !zgoVnos()) return;
    _zgo.sam = true; clearTimeout(_zgo.varno);
    _zgo.varno = setTimeout(function () { _zgo.sam = false; zgoUredi(); }, 1500);
    history.back();
  }
  // Naslov strani (razdelek, mapa); dodaj = nov vnos v zgodovini. Če je zgoraj vnos okna, dobi pravi naslov tudi vnos pod njim.
  function zgoNaslov(url, dodaj) {
    try {
      if (!_zgo.sam && (dodaj || !zgoVnos())) { clearTimeout(_zgo.ura); history[dodaj && !zgoVnos() ? 'pushState' : 'replaceState'](null, '', url); return; }
      _zgo.caka = { url: url, dodaj: dodaj || !!(_zgo.caka && _zgo.caka.dodaj) };
      history.replaceState({ sloj: 1 }, '', url); zgoUredi();
    } catch (e) {}
  }
  function zgoZapriVrhnje(gib) {
    var v = zgoVrhnje(); if (!v && !document.body.classList.contains('meni-odprt')) return false;
    _zgo.gib = !!gib;   // stran je premaknil že gib telefona: okno se umakne brez animacije
    if (gib) _zgo.mir = Date.now() + 700;   // Safari po gibu še drži sliko prejšnje strani; nov vnos bi jo zadržal za nekaj sekund
    if (v) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); else zapriMeni();
    _zgo.gib = false;
    if (gib && v && !v.classList.contains('show')) v.style.display = 'none';
    if (zgoVrhnje()) zgoUredi();   // okno ostaja (vprašanje, odprt spustni meni, shranjevanje)
    return true;
  }
  window.addEventListener('popstate', function (e) {
    var sam = _zgo.sam, c = _zgo.caka; _zgo.sam = false; clearTimeout(_zgo.varno);
    if (zgoVnos()) { zgoUredi(); return; }   // Naprej na vnos okna, ki ga ni več
    if (c) { _zgo.caka = null; try { history[c.dodaj ? 'pushState' : 'replaceState'](null, '', c.url); } catch (x) {} }
    if (sam) { zgoUredi(); return; }
    if (zgoZapriVrhnje(e.hasUAVisualTransition) || c || !JAZ || !_secZdaj) return;
    var k = zacetniRazdelek(); if (k === _secZdaj) { dokIzNaslova(e.state); return; }   // mape v Dokumentih
    _zgo.gib = !!e.hasUAVisualTransition; if (_zgo.gib) _zgo.mir = Date.now() + 700;   // prehod je pokazal že gib telefona
    if (k === 'dokumenti') dokIzNaslova(e.state); else pojdi(k, true);
    _zgo.gib = false;
    var y = _secZdaj === k && _secY[k]; if (y) { window.scrollTo(0, y); requestAnimationFrame(function () { if (_secZdaj === k) window.scrollTo(0, y); }); }
  });
  if (window.MutationObserver) new MutationObserver(zgoUredi).observe(document.body, { childList: true });
  // ── Prijava na nizkih telefonih: ob dotiku polja se slogan skrije, da polja ostanejo nad tipkovnico ──
  // (iPhone bi sicer stran ob vsakem polju premaknil gor in nazaj dol). Samo ob dotiku — ne ob
  // samodejnem fokusu ob odprtju; med poljema (Naprej) razred ostane.
  (function () {
    var a = $('auth'); if (!a) return;
    var dotik = 0, ura = null;
    var jePolje = function (x) { return x && /^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName); };
    a.addEventListener('touchstart', function (e) { if (jePolje(e.target)) dotik = Date.now(); }, { passive: true, capture: true });
    a.addEventListener('focusin', function (e) {
      if (!jePolje(e.target)) return;
      clearTimeout(ura);
      if (Date.now() - dotik < 1200 && window.innerHeight < 780) a.classList.add('auth-tipk');
    });
    a.addEventListener('focusout', function () {
      clearTimeout(ura);
      ura = setTimeout(function () { if (!jePolje(document.activeElement) || !a.contains(document.activeElement)) a.classList.remove('auth-tipk'); }, 300);
    });
  })();
  // ── Prijava: naslovnica je svila, ki počasi valovi (WebGL), v tonih teme. Riše le, ko je vidna (po prijavi
  // sprosti sliko); manj gibanja (Varčno, sistemska želja) → en mirujoč posnetek; brez WebGL ostane podlaga. ──
  (function () {
    var cv = document.querySelector('.auth-svila'); if (!cv) return;
    // senca, sredina, luč, odsev, zastor pod sloganom; moč odseva, sijaj pobočij, vinjeta, moč zastora — temna in svetla tema
    var TEMI = [
      [[1, 2, 2], [14, 17, 16], [74, 81, 78], [226, 238, 232], [1, 2, 2], .7, .1, .2, .62],
      [[180, 186, 183], [228, 231, 230], [250, 251, 251], [255, 255, 255], [248, 249, 249], .4, .1, .1, .66]
    ];
    var FS = [
      '#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif',
      'uniform vec2 uR;uniform float uT,uI,uB,uV,uZa;uniform vec3 uS,uM,uL,uH,uZ;',
      // višina tkanine: gube čez smer u, vzdolž v počasi vijugajo
      'float vis(vec2 p,float t){',
      '  float u=p.x*.80+p.y*.60, v=-p.x*.60+p.y*.80;',
      '  float w=sin(v*1.05+t*.9)*.55+sin(v*.42-t*.6+1.3)*.95;',
      '  return sin(u*2.2+w)*.5+sin(u*1.0-w*.7+t*.35)*.85+sin(u*4.4+w*1.6-t*.5)*.07;',
      '}',
      'void main(){',
      '  vec2 du=vec2(.80,.60), dv=vec2(-.60,.80);',
      '  vec2 p=(gl_FragCoord.xy-.5*uR)/max(uR.x,uR.y)*6.;',
      '  float e=.003, h=vis(p,uT);',
      '  float hu=(vis(p+du*e,uT)-h)/e, hv=(vis(p+dv*e,uT)-h)/e;',
      // odsev raztegnjen vzdolž gub (kot pri svili): naklon vzdolž gube šteje manj
      '  vec3 m=normalize(vec3(-hu*2.2,-hv*.55,1.));',
      '  vec3 n=vec3(m.x*du+m.y*dv,m.z);',
      '  vec3 L=normalize(vec3(-.45,.62,.64));',
      '  float d=dot(n,L)*.5+.5; d=d*d*(3.-2.*d);',
      '  float nh=max(dot(n,normalize(L+vec3(0.,0.,1.))),0.);',
      '  vec3 c=mix(uS,uM,d); c=mix(c,uL,smoothstep(.55,1.,d)*.7+pow(1.-n.z,2.)*uB);',
      '  c+=uH*(pow(nh,60.)*uI+pow(nh,10.8)*.12);',
      '  vec2 g=gl_FragCoord.xy/uR; c*=1.-uV+uV*smoothstep(1.25,.15,length(g-vec2(.62,.70)));',
      // zastor spodaj levo, da je slogan berljiv tudi, ko čezenj zdrsne odsev
      '  c=mix(c,uZ,(1.-smoothstep(0.,.66,g.y))*(1.-.5*smoothstep(.3,1.,g.x))*uZa);',
      // tresenje proti stopnicam v prelivih
      '  c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;',
      '  gl_FragColor=vec4(c,1.);',
      '}'].join('\n');
    var gl = null, U = {}, zanka = 0, zadnji = 0, t0 = 0, tema = null, vidna = false, sw = 0, sh = 0;
    var svetla = function () { return document.documentElement.getAttribute('data-theme') === 'light' ? 1 : 0; };
    function zacni() {
      try { gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' }); } catch (e) { gl = null; }
      if (!gl) return false;
      var senc = function (vrsta, izv) { var o = gl.createShader(vrsta); gl.shaderSource(o, izv); gl.compileShader(o); return gl.getShaderParameter(o, gl.COMPILE_STATUS) ? o : null; };
      var vs = senc(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'), fs = senc(gl.FRAGMENT_SHADER, FS);
      if (!vs || !fs) { gl = null; return false; }
      var pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { gl = null; return false; }
      gl.useProgram(pr);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);   // en trikotnik čez celo platno
      var a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      ['uR', 'uT', 'uI', 'uB', 'uV', 'uZa', 'uS', 'uM', 'uL', 'uH', 'uZ'].forEach(function (k) { U[k] = gl.getUniformLocation(pr, k); });
      sw = sh = 0;
      return true;
    }
    function narisi(zdaj) {
      if (!gl || gl.isContextLost()) return;
      var w = cv.clientWidth, h = cv.clientHeight; if (w < 2 || h < 2) return;
      var k = Math.max(1, Math.min(2, window.devicePixelRatio || 1) * .65);   // svila je mehka: manjša ločljivost zadošča
      var W = Math.round(w * k), H = Math.round(h * k);
      if (W !== sw || H !== sh) { cv.width = sw = W; cv.height = sh = H; gl.viewport(0, 0, W, H); }
      // prehod teme sledi žetonom (.32 s), brez skoka
      var cilj = svetla(), dt = zadnji ? Math.min(.1, (zdaj - zadnji) / 1000) : 1;
      tema = tema == null || manjGibanja() ? cilj : tema + Math.max(-dt / .32, Math.min(dt / .32, cilj - tema));
      var m = function (i) { var A = TEMI[0][i], B = TEMI[1][i]; return typeof A === 'number' ? A + (B - A) * tema : [0, 1, 2].map(function (j) { return (A[j] + (B[j] - A[j]) * tema) / 255; }); };
      gl.uniform2f(U.uR, W, H);
      gl.uniform1f(U.uT, 1 + (manjGibanja() ? 0 : ((zdaj - t0) / 1000) * .07 % 600));
      gl.uniform3fv(U.uS, m(0)); gl.uniform3fv(U.uM, m(1)); gl.uniform3fv(U.uL, m(2)); gl.uniform3fv(U.uH, m(3)); gl.uniform3fv(U.uZ, m(4));
      gl.uniform1f(U.uI, m(5)); gl.uniform1f(U.uB, m(6)); gl.uniform1f(U.uV, m(7)); gl.uniform1f(U.uZa, m(8));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      zadnji = zdaj;
      if (!cv.classList.contains('ziva')) cv.classList.add('ziva');
    }
    function korak(zdaj) {
      zanka = 0;
      if (!vidna || !gl) return;
      if (zdaj - zadnji >= 30 || tema !== svetla()) narisi(zdaj);   // ~30 sličic na sekundo zadošča za počasno valovanje
      if (!manjGibanja() || tema !== svetla()) zanka = requestAnimationFrame(korak);
    }
    function pozeni() { if (!zanka && vidna && gl) zanka = requestAnimationFrame(korak); }
    if (!zacni()) return;
    t0 = performance.now();
    cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); if (zanka) cancelAnimationFrame(zanka); zanka = 0; });
    cv.addEventListener('webglcontextrestored', function () { if (zacni()) { zadnji = 0; pozeni(); } });
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (v) {
        vidna = v[v.length - 1].isIntersecting;
        if (vidna) { zadnji = 0; pozeni(); }
        else if ($('auth').style.display === 'none') { cv.width = cv.height = 1; sw = sh = 0; }   // portal odprt: sprosti sliko
      }).observe(cv);
    } else { vidna = true; pozeni(); }
    if (window.ResizeObserver) new ResizeObserver(function () { if (manjGibanja()) { zadnji = 0; pozeni(); } }).observe(cv);
    new MutationObserver(pozeni).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  })();
  // ── Različica v meniju: pritisk pokaže vse posodobitve (spremembe.json, ob objavi dodaj vnos) ──
  var _spremembeOdpiram = false;
  async function odpriSpremembe() {
    if (_spremembeOdpiram || document.querySelector('.spr-modal')) return;
    _spremembeOdpiram = true;
    var seznam;
    try {
      var r = await fetch('spremembe.json?v=' + encodeURIComponent(APP_VERZIJA), { cache: 'no-cache' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      seznam = await r.json();
    } catch (e) { toast('Seznama posodobitev ni bilo mogoče naložiti.'); return; }
    finally { _spremembeOdpiram = false; }
    zapriMeni();
    var zdaj = String(APP_VERZIJA).split(' ')[0];
    var dat = function (d) { var p = String(d || '').split('-'); return p.length === 3 ? (+p[2]) + '. ' + (+p[1]) + '. ' + p[0] : ''; };
    // čas objave po slovenskem času s časovnim pasom: »20. 10. 2026 ob 19:58 · CEST (UTC+2)«
    var casObjave = function (x) {
      var t = x.c ? new Date(x.c) : null; if (!t || isNaN(t)) return dat(x.d);
      var tz = 'Europe/Ljubljana', oz = '';
      try {
        var off = (new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(t).find(function (p) { return p.type === 'timeZoneName'; }) || {}).value || '';
        var m = /GMT([+-]\d+)/.exec(off), u = m ? +m[1] : null;
        oz = u === 2 ? 'CEST (UTC+2)' : u === 1 ? 'CET (UTC+1)' : off;
      } catch (e) {}
      return t.toLocaleDateString('sl-SI', { timeZone: tz, day: 'numeric', month: 'numeric', year: 'numeric' }) + ' ob ' +
        t.toLocaleTimeString('sl-SI', { timeZone: tz, hour: '2-digit', minute: '2-digit' }) + (oz ? ' · ' + oz : '');
    };
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    back.innerHTML = '<div class="sc-modal spr-modal" role="dialog" aria-modal="true"><h4>Posodobitve</h4><p class="obr-pod">Trenutna različica ' + escape_(APP_VERZIJA) + '</p>' +
      '<div class="spr-seznam">' + (Array.isArray(seznam) ? seznam : []).map(function (x) {
        var tr = String(x.v) === zdaj;
        return '<section class="spr-v' + (tr ? ' zdaj' : '') + '"><div class="spr-vh"><b>' + escape_(String(x.v)) + '</b>' + '<span class="spr-d">' + escape_(casObjave(x)) + '</span></div>' +
          '<ul>' + (x.t || []).map(function (t) { return '<li>' + escape_(String(t)) + '</li>'; }).join('') + '</ul></section>';
      }).join('') + '</div></div>';
    obrazecOkno(back);
  }
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.side-ver')) odpriSpremembe(); });
  // Klik na logotip (zgoraj levo) → Domov.
  { var _hl = $('homeLogo'); if (_hl) { _hl.style.cursor = 'pointer'; _hl.addEventListener('click', function () { pojdi('domov'); zapriMeni(); }); _hl.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pojdi('domov'); zapriMeni(); } }); } }
  // Onemogoči nehoteno spreminjanje števil s kolescem miške (scroll) — velja povsod.
  // Ko z miško podrsaš nad izbranim number poljem, se polje odjavi (blur) in stran se normalno pomika, vrednost pa ostane.
  document.addEventListener('wheel', function (e) {
    var t = e.target;
    if (t && t.tagName === 'INPUT' && (t.type === 'number') && t === document.activeElement) { t.blur(); }
  }, { passive: true });

  /* ══════════ USMERJANJE ══════════ */
  /* ── Naslov razdelka ostane viden med pomikanjem (telefon/tablica ≤ 900 px) ── */
  var _pgMiniRaf = 0;
  function pgMiniOsvezi() {
    _pgMiniRaf = 0;
    var el = $('pgMini'); if (!el) return;
    var ozko = window.matchMedia && matchMedia('(max-width:900px)').matches;
    var h2 = ozko ? document.querySelector('.sec:not(.hidden) .head h2') : null;
    var tb = document.querySelector('.topbar'), meja = tb ? tb.getBoundingClientRect().bottom : 64;
    // naslov v pasu je ime razdelka (Domov), ne pozdrav »Dober dan, …«
    var t = h2 ? (h2.closest('#sec-domov') ? 'Domov' : h2.textContent.trim()) : '';
    var pokazi = !!(t && h2.getBoundingClientRect().bottom < meja + 2);
    if (pokazi && $('pgMiniT').textContent !== t) $('pgMiniT').textContent = t;
    el.classList.toggle('vidna', pokazi);
  }
  function pgMiniZahtevaj() { if (!_pgMiniRaf) _pgMiniRaf = requestAnimationFrame(pgMiniOsvezi); }
  window.addEventListener('scroll', pgMiniZahtevaj, { passive: true });
  window.addEventListener('resize', pgMiniZahtevaj);
  { const pm = $('pgMini'); if (pm) pm.addEventListener('click', function () { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); } }); }

  // Spremni listi ene stranke (iz okna stranke ali fakture): z obdobjem ali brez, po želji samo nepotrjeni
  function arhivZa(org, od, doo, nepotrjeni) {
    if ($('arhivIsci')) $('arhivIsci').value = '';
    $('arhivOd').value = od || ''; $('arhivDo').value = doo || '';
    if (_okno) oknoZapri(true);
    ARH_NEPOTRJENI = !!nepotrjeni; pojdi('arhiv');
    var o = $('arhivOrg'); if (o) { o.value = org || ''; o.dispatchEvent(new Event('change')); }
  }
  // En spremni list (iz reklamacije): iskanje pokaže samo njega in ga odpre
  function arhivList(id) {
    var l = LISTI.find(function (x) { return x.id === id; }); if (!l) return;
    arhivZa(''); $('arhivIsci').value = l.number || ''; risiArhiv();
    var v = document.querySelector('#arhivList .a-row[data-id="' + id + '"]'); if (v) odpriList(v);
  }
  // Fakture → »N listov še ni potrjenih · preglej«: Arhiv s to stranko in samo nepotrjenimi
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-razlicice]')) { e.stopPropagation(); razliciceOdpri(); return; }
    var b = e.target.closest && e.target.closest('[data-faknep]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    arhivZa(b.dataset.faknep, FAK_ZADNJI && FAK_ZADNJI.od, FAK_ZADNJI && FAK_ZADNJI.doo, true);   // isto obdobje kot osnova za račun
  }, true);
  function zacetniRazdelek() {
    var h = String(location.hash || '').replace(/^#/, '').split('/')[0];   // #dokumenti/Mapa → dokumenti
    return /^[a-z]+$/.test(h) && document.getElementById('sec-' + h) ? h : 'domov';
  }
  var _secZdaj = null;
  var GIB_SEZNAMI = '.rows,.fak-grid,.art-skupine';
  // Razdelek pokaže kartice prejšnjega obiska in jih izriše znova, ko pridejo sveži podatki. Nove kartice zato ne začnejo vala
  // od začetka (dvojna animacija), ampak tam, kjer je bil (--gib-tek). Če kartic še ni (nalagalni trak), se val začne ob prvem izrisu.
  function secVstop(el, smer) {
    if (el._gibKonec) el._gibKonec();
    void el.offsetWidth;
    el.classList.add('sec-anim'); if (smer) el.classList.add(smer);
    var polni = function (s) { return s.children.length > 0; };
    var t0 = [].some.call(el.querySelectorAll(GIB_SEZNAMI), polni) ? performance.now() : 0, ura;
    var mo = new MutationObserver(function (zapisi) {
      var novi = [];
      zapisi.forEach(function (z) {
        [].forEach.call(z.addedNodes, function (n) {
          if (n.nodeType !== 1) return;
          if (n.matches(GIB_SEZNAMI)) novi.push(n);
          else if (z.target.matches(GIB_SEZNAMI)) novi.push(z.target);
          else novi.push.apply(novi, n.querySelectorAll(GIB_SEZNAMI));
        });
      });
      novi = novi.filter(polni); if (!novi.length) return;
      if (!t0) { t0 = performance.now(); clearTimeout(ura); ura = setTimeout(konec, 1000); return; }
      var tek = Math.round(performance.now() - t0) + 'ms';
      novi.forEach(function (s) { s.style.setProperty('--gib-tek', tek); });
    });
    var konec = el._gibKonec = function () {   // razred mora iti, sicer bi se vsak kasnejši izris seznama znova animiral
      clearTimeout(ura); mo.disconnect(); el._gibKonec = null;
      el.classList.remove('sec-anim', 'sec-levo', 'sec-desno', 'sec-pogled');
      el.querySelectorAll('[style*="--gib-tek"]').forEach(function (s) { s.style.removeProperty('--gib-tek'); });
    };
    mo.observe(el, { childList: true, subtree: true });
    ura = setTimeout(konec, t0 ? 1000 : 6000);
  }
  // Razdelka z obrazcem na strani; shrani() vrne true, ko je zapisano
  function secNeshranjeno() {
    if (_secZdaj === 'admin' && _adminSpr) return { varuj: 'Shrani pravice?', shrani: adminShrani, zavrzi: function () { adminSpremenjeno(false); } };
    if (_secZdaj === 'racun' && profilSpremenjen()) return { varuj: 'Shrani profil?', shrani: profilShrani, zavrzi: napolniProfil };
    return null;
  }
  async function secSmem(o) { var i = await oknoVprasaj(o); if (i === 'zavrzi') o.zavrzi(); return i === 'zavrzi' || (i === 'shrani' && await o.shrani()); }
  async function secZapusti(o, kam, nazaj) {
    if (secZapusti.tece) return; secZapusti.tece = true;
    var naprej = await secSmem(o);
    secZapusti.tece = false;
    if (naprej) pojdi(kam, nazaj); else zgoNaslov('#' + _secZdaj, nazaj);   // ostanemo: tudi po gumbu Nazaj naslov kaže razdelek na zaslonu
  }
  var _secY = {};   // kje je bil razdelek, ko smo ga zapustili
  function pojdi(kam, nazaj) {   // nazaj: naslov je že zamenjal brskalnik
    var nes = kam !== _secZdaj && secNeshranjeno(); if (nes) { secZapusti(nes, kam, nazaj); return; }
    if (_okno) oknoZapri(true);
    if (kam === 'ceniki') kam = 'artikli';   // star naslov razdelka
    // Admin & Konzola: samo lastnik.
    if ((kam === 'admin' || kam === 'dnevnik' || kam === 'konzola') && !JE_LASTNIK()) kam = 'domov';
    // Fakture so na voljo samo super adminom.
    if (kam === 'fakture' && !JE_SUPER()) kam = 'domov';
    // Dostop do razdelka po pravicah vloge (lastnik ima vedno vse).
    if (!JE_LASTNIK() && ['racun', 'nastavitve', 'ucinek'].indexOf(kam) < 0) {
      var _r = ADMIN_RAZDELKI.some(function (s) { return s[0] === kam; });
      if (_r && !sme(kam, 'r')) kam = 'domov';
    }
    // Zaposleni vidi samo Pregled, Prisotnost in Moj račun.
    if (JE_ZAPOSLENI() && ['domov', 'prisotnost', 'racun'].indexOf(kam) < 0) kam = 'domov';
    // razdelek v naslovu (#arhiv): osvežitev ali ponovni zagon aplikacije na začetnem zaslonu ostane tu
    try { var _h = kam === 'domov' ? location.pathname + location.search : '#' + kam; if ((location.hash || '') !== (kam === 'domov' ? '' : '#' + kam)) zgoNaslov(_h, !!_secZdaj && kam !== _secZdaj && !nazaj); } catch (e) {}
    if (_secZdaj && kam !== _secZdaj) _secY[_secZdaj] = window.scrollY;
    document.querySelectorAll('.sec').forEach(s => {
      s.classList.toggle('hidden', s.id !== 'sec-' + kam);
    });
    // Gladek prehod na novo prikazani razdelek. Med zavihki iste skupine glava stoji, vsebina pride s strani, v smeri zavihka.
    var _ns = document.getElementById('sec-' + kam);
    if (_ns && kam !== _secZdaj && !_zgo.gib) {
      var _cl = _secZdaj && skupinaOd(_secZdaj) === skupinaOd(kam) ? claniSkupine(skupinaOd(kam)).map(function (x) { return x[0]; }) : [];
      var _sm = _cl.indexOf(kam) - _cl.indexOf(_secZdaj);
      secVstop(_ns, _cl.length ? (_sm > 0 ? 'sec-desno' : 'sec-levo') : '');
    }
    _secZdaj = kam;
    document.querySelectorAll('#side a[data-go]').forEach(a => {
      const tu = skupinaOd(a.dataset.go) === skupinaOd(kam); a.classList.toggle('on', tu);
      if (tu) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    risiSkupino(kam);
    if (meni._drsnik) meni._drsnik();
    window.scrollTo(0, 0);
    pgMiniZahtevaj();
    if (kam !== 'arhiv') { arhIzbiraKonec(); ARH_PRAVKAR.clear(); }   // način »Izberi« velja le v Arhivu
    if (kam === 'domov') risiPregled();
    if (kam === 'arhiv') { if (LISTI_POLNI) { pokaziNalaganje($('arhivList')); LISTI_POLNI.then(function () { if (_secZdaj === 'arhiv') risiArhiv(); }); } else risiArhiv(); }
    if (kam === 'fakture') risiFakture();
    if (kam === 'stranke') risiStranke();
    if (kam === 'reklamacije') risiReklamacije();
    if (kam === 'dostave') risiDostave();
    if (kam === 'katalog') risiKatalog();
    if (kam === 'uporabniki') loadUsers();
    if (kam === 'nastavitve') risiNastavitve();
    if (kam === 'racun') { napolniProfil(); napolniBio(); }
    if (kam === 'konzola') { risiKonzola(); }
    if (kam === 'aplikacija') risiAplikacijo();
    if (kam === 'dokumenti') { _dokVKosu = false; risiDokumenti(); }   // koš je bil odprt ob prejšnjem obisku
    if (kam === 'cipi') risiCipe();
    if (kam === 'prisotnost') risiPrisotnost();
    if (kam === 'statistika' || kam === 'ucinek') { if (LISTI_POLNI) LISTI_POLNI.then(function () { if (_secZdaj === kam) risiUcinek(); }); else risiUcinek(); }
    if (kam === 'artikli') risiArtikli();
    if (kam === 'gorivo') risiGorivo();
    if (kam === 'admin') risiAdmin();
    if (kam === 'dnevnik') risiDnevnik();
  }

  /* ══════════ GORIVO (tankanja + računi) ══════════
     Eno vozilo. Poraba se računa iz razlike stanj števca med zaporednima
     tankanjema in litrov POZNEJŠEGA tankanja — standardni način »od polnega
     do polnega«. Ob delnem tankanju je posamezen odsek previsok ali prenizek,
     povprečje čez več tankanj pa se izravna; v kartici to tudi piše.
     Računi so v svojem bucketu »gorivo« (glej baza/55_gorivo.sql), ne med
     Dokumenti — tam ima pravila vse osebje, Gorivo pa je samo za vodstvo. */
  var GORIVO = null, GOR_URL = {}, GOR_URL_DO = {}, _gorLeto = 'vse';
  var GOR_CENE = null, GOR_CENE_NAPAKA = null, _gorCeneTecejo = false, _gorCeneZadnjiPoskus = 0;
  var GOR_MAX_MB = 10, GOR_DDV = 22;

  // Znesek na računu je Z DDV; neto izpeljemo. Stopnja je shranjena pri zapisu,
  // zato sprememba DDV ne premakne preteklih tankanj.
  function gorNeto(znesek, ddv) { var d = (ddv == null ? GOR_DDV : Number(ddv)); return (Number(znesek) || 0) / (1 + d / 100); }
  function gorEurPar(bruto, ddv) { return cenaFmt(bruto) + '<small class="gor-neto">' + cenaFmt(gorNeto(bruto, ddv)) + '</small>'; }

  // Uradna (najvišja dovoljena) maloprodajna cena dizla za ta dan — z gov.si.
  // Ni nujno cena, ki si jo plačal: servis sme prodajati ceneje, avtocestni dražje.
  function gorUradnaCena(dat) {
    if (!dat) return null;
    var c = (GOR_CENE || []).find(function (x) { return x.velja_od <= dat && dat <= x.velja_do; });
    return c || null;
  }

  async function naloziCeneGoriva() {
    try {
      var r = await sb.from('fuel_prices').select('velja_od,velja_do,dizel,nmb95,ddv')
        .order('velja_od', { ascending: false }).limit(500);
      if (r.error) throw r.error;
      GOR_CENE = r.data || []; GOR_CENE_NAPAKA = null;
    } catch (e) {
      GOR_CENE = []; GOR_CENE_NAPAKA = (e && e.message) || String(e);
    }
  }

  // Sveže cene rabimo takrat, ko za DANES nimamo nobene — torej v trenutku, ko
  // se izteče zadnje objavljeno obdobje.
  //
  // Prej je bil pogoj »najnovejša je starejša od dveh dni«. Ker vlada objavlja
  // po tednih, je to pomenilo do dva dni brez cene: staro obdobje se je izteklo,
  // novega pa še nismo pobrali, ker »še ni dovolj staro«. Prvi dnevi vsakega
  // novega tedna bi bili brez predloga v obrazcu.
  function gorRabiSveze(zadnjaVeljaDo, danes) {
    if (!zadnjaVeljaDo) return true;
    return zadnjaVeljaDo < danes;
  }

  // Osveži z gov.si. Urnika ni treba nastavljati — preverimo ob vsakem odprtju
  // razdelka, klic pa je poceni, ker funkcija piše samo spremembe.
  async function osveziCeneGoriva() {
    if (_gorCeneTecejo) return false;
    var zadnja = (GOR_CENE || [])[0];
    if (!gorRabiSveze(zadnja && zadnja.velja_do, danes10())) return false;
    // Kadar vlada novega obdobja še ni objavila, ne trkamo ob vsakem odprtju.
    if (Date.now() - _gorCeneZadnjiPoskus < 30 * 60 * 1000) return false;
    _gorCeneZadnjiPoskus = Date.now();
    _gorCeneTecejo = true;
    try {
      var r = await sb.functions.invoke('cene-goriva', { body: {} });
      if (r && r.data && r.data.ok) { await naloziCeneGoriva(); return true; }
      GOR_CENE_NAPAKA = (r && r.data && r.data.error) || 'cen ni bilo mogoče osvežiti';
    } catch (e) {
      GOR_CENE_NAPAKA = (e && e.message) || String(e);
    } finally { _gorCeneTecejo = false; }
    return false;
  }

  function gorLitriFmt(l) { return (Number(l) || 0).toLocaleString('sl-SI', { maximumFractionDigits: 2, useGrouping: 'always' }) + '\u00a0l'; }
  function gorKmFmt(km) { return km == null ? '—' : stevilo(km) + ' km'; }

  async function naloziGorivo() {
    var r = await deli('gorivo', function () {
      return sb.from('fuel_logs')
        .select('id,datum,litri,znesek,ddv,km,tankal,opomba,storage_path,mime,velikost,created_at,popravil,popravljeno_at')
        .is('deleted_at', null).order('datum', { ascending: false }).order('created_at', { ascending: false });
    });
    if (r.error) throw r.error;   // prejšnji podatki ostanejo
    GORIVO = (r.data || []).map(function (x) {
      return { id: x.id, datum: x.datum, litri: parseFloat(x.litri) || 0, znesek: parseFloat(x.znesek) || 0,
        ddv: (x.ddv == null ? GOR_DDV : parseFloat(x.ddv)),
        km: (x.km == null ? null : parseInt(x.km, 10)), tankal: x.tankal || '', opomba: x.opomba || '',
        storage_path: x.storage_path || '', mime: x.mime || '', velikost: x.velikost || 0,
        popravil: x.popravil || '', popravljeno_at: x.popravljeno_at || null };
    });
  }

  // Poraba na odsek: tankanja po datumu, odsek teče med zaporednima zanesljivima stanjema števca. Vanj gre tudi gorivo
  // vmesnih tankanj brez stanja (sicer bi bila poraba prenizka). Zanesljiva stanja so najdaljše naraščajoče zaporedje:
  // tipkarska napaka na števcu ne pokvari sosednjih odsekov.
  function gorPoraba(vrstice) {
    var s = vrstice.slice().sort(function (a, b) { return a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : (a.km || 0) - (b.km || 0); });
    var k = s.filter(function (x) { return x.km != null; }), dol = [], prej = [], naj = -1, velja = {};
    k.forEach(function (x, i) {
      dol[i] = 1; prej[i] = -1;
      for (var j = 0; j < i; j++) if (k[j].km < x.km && dol[j] + 1 > dol[i]) { dol[i] = dol[j] + 1; prej[i] = j; }
      if (naj < 0 || dol[i] > dol[naj]) naj = i;
    });
    for (; naj >= 0; naj = prej[naj]) velja[k[naj].id] = 1;
    var po = {}, od = null, v = null;
    s.forEach(function (x) {
      if (v) { v.litri += x.litri; v.znesek += x.znesek; v.neto += gorNeto(x.znesek, x.ddv); }
      if (!velja[x.id]) return;
      if (od && v.litri > 0) po[x.id] = { km: x.km - od.km, l100: v.litri / (x.km - od.km) * 100, litri: v.litri, znesek: v.znesek, neto: v.neto };
      od = x; v = { litri: 0, znesek: 0, neto: 0 };
    });
    return po;
  }

  function gorLeta() {
    var l = {};
    (GORIVO || []).forEach(function (x) { if (x.datum) l[x.datum.slice(0, 4)] = 1; });
    return Object.keys(l).sort().reverse();
  }
  function gorIzbrane() {
    var v = GORIVO || [];
    return _gorLeto === 'vse' ? v : v.filter(function (x) { return (x.datum || '').slice(0, 4) === _gorLeto; });
  }

  // Poraba in €/km se računata SAMO iz tankanj, ki imajo izmerjen odsek —
  // prvo tankanje in tista brez stanja števca nimajo prevoženih km, zato bi
  // njihovi litri in evri spačili razmerje.
  function gorPovzetek(vrstice, poraba) {
    var litri = 0, znesek = 0, neto = 0, kmSkup = 0, litriMer = 0, znesekMer = 0, netoMer = 0;
    vrstice.forEach(function (x) {
      var n = gorNeto(x.znesek, x.ddv);
      litri += x.litri; znesek += x.znesek; neto += n;
      var p = poraba[x.id];
      if (p) { kmSkup += p.km; litriMer += p.litri; znesekMer += p.znesek; netoMer += p.neto; }
    });
    return {
      litri: litri, znesek: znesek, neto: neto, km: kmSkup,
      cenaL: litri > 0 ? znesek / litri : null,
      cenaLneto: litri > 0 ? neto / litri : null,
      l100: kmSkup > 0 ? litriMer / kmSkup * 100 : null,
      eurKm: kmSkup > 0 ? znesekMer / kmSkup : null,
      eurKmNeto: kmSkup > 0 ? netoMer / kmSkup : null
    };
  }

  async function gorPodpisiUrl(pot) {
    if (!pot) return null;
    if (GOR_URL[pot] && GOR_URL_DO[pot] > Date.now() + 60000) return GOR_URL[pot];
    try {
      var s = await sb.storage.from('gorivo').createSignedUrl(pot, 3600);
      if (s && s.data && s.data.signedUrl) { GOR_URL[pot] = s.data.signedUrl; GOR_URL_DO[pot] = Date.now() + 3600000; return GOR_URL[pot]; }
    } catch (e) {}
    return null;
  }

  async function risiGorivo() {
    var box = $('gorList'); if (!box) return;
    if (!sme('gorivo', 'r')) { box.innerHTML = '<div class="empty"><h3>Gorivo za to vlogo ni na voljo</h3></div>'; return; }
    { var nb = $('gorNovoBtn'); nb.classList.toggle('hidden', !sme('gorivo', 'w')); if (!nb._vezan) { nb._vezan = true; nb.addEventListener('click', function () { gorObrazec(null); }); } }
    // znano takoj, sveže v ozadju
    var prejG = GORIVO === null ? null : JSON.stringify(GORIVO);
    if (prejG === null) pokaziNalaganje(box); else gorRisi();
    try { await naloziGorivo(); }
    catch (e) { if (GORIVO === null) { napakaZnova(box, e, risiGorivo); return; } }
    if (GOR_CENE === null) await naloziCeneGoriva();
    if (prejG !== null && JSON.stringify(GORIVO) === prejG) { osveziCeneGoriva(); return; }
    gorRisi();
    // Uradne cene dopolnimo v ozadju — izris ne čaka na gov.si.
    osveziCeneGoriva().then(function (novo) { if (novo) gorRisi(); });
  }

  function gorRisi() {
    var box = $('gorList'); if (!box) return;
    var vse = gorIzbrane();
    var poraba = gorPoraba(GORIVO || []);
    var p = gorPovzetek(vse, poraba);
    var lahkoPise = sme('gorivo', 'w');

    if (!(GORIVO || []).length) { box.innerHTML = '<div class="empty"><h3>Še ni tankanj</h3></div>'; box.dataset.loaded = '1'; return; }
    var leta = gorLeta();
    var letoSel = leta.length > 1 ? '<div class="uc-page-head"><select class="gor-leto" aria-label="Leto"><option value="vse"' + (_gorLeto === 'vse' ? ' selected' : '') + '>Vsa leta</option>' +
      leta.map(function (l) { return '<option value="' + l + '"' + (_gorLeto === l ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select></div>' : '';

    var stat = function (oznaka, v, pod) { return '<div class="stat"><div class="stat-num">' + v + '</div><div class="stat-lab">' + oznaka + '</div>' + (pod ? '<div class="stat-sub">' + pod + '</div>' : '') + '</div>'; };
    var dnevi = vse.map(function (x) { return x.datum; }).sort(), od = dnevi[0], doo = dnevi[dnevi.length - 1];
    var kart = '<div class="dom-kart uc-povz"><div class="stat-grid"><h3 class="dom-kart-h">' + obdobje(od, doo) + '</h3>' +
      stat('Gorivo', gorLitriFmt(p.litri), p.km > 0 ? stevilo(p.km) + ' km' : '') +
      stat('Strošek', p.znesek >= 1000 ? stevilo(Math.round(p.znesek)) + '\u00a0€' : cenaFmt(p.znesek), (p.znesek >= 1000 ? stevilo(Math.round(p.neto)) + '\u00a0€' : cenaFmt(p.neto)) + ' brez DDV') +
      stat('Cena na liter', p.cenaL != null ? cenaFmt(p.cenaL) : '—', p.cenaLneto != null ? cenaFmt(p.cenaLneto) + ' brez DDV' : '') +
      stat('Poraba na 100 km', p.l100 != null ? fmtStevilo1(p.l100) + '\u00a0l' : '—', p.eurKm != null ? '<span>' + cenaFmt(p.eurKm) + ' na km</span><i class="s-loc"> · </i><span>' + cenaFmt(p.eurKmNeto) + ' brez DDV</span>' : '') +
      '</div></div>';

    var vrstice = vse.map(function (x) {
      var po = poraba[x.id];
      var racun = x.storage_path
        ? '<button type="button" class="gor-rac" data-rac="' + escape_(x.id) + '" title="Odpri račun" aria-label="Odpri račun">' + GOR_IKONA_PDF + '</button>'
        : lahkoPise ? '<button type="button" class="link-btn gor-dod" data-ur="' + escape_(x.id) + '" title="Dodaj račun" aria-label="Dodaj račun"><span>Dodaj</span>' + GOR_IKONA_BREZ + '</button>' : '';
      return '<tr>' +
        '<td class="g-dat">' + datum(x.datum) + '</td>' +
        '<td class="g-lit pris-ure">' + gorLitriFmt(x.litri) + '</td>' +
        '<td class="g-zne pris-ure">' + gorEurPar(x.znesek, x.ddv) + '</td>' +
        '<td class="g-cen pris-ure">' + (x.litri > 0 ? gorEurPar(x.znesek / x.litri, x.ddv) : '') + '</td>' +
        '<td class="g-km pris-ure">' + (x.km == null ? '' : gorKmFmt(x.km)) + '</td>' +
        '<td class="g-por pris-ure">' + (po ? fmtStevilo1(po.l100) : '') + '</td>' +
        '<td class="g-tan">' + escape_(String(x.tankal || '').split(' ')[0]) + '<span class="g-pri">' + escape_(String(x.tankal || '').replace(/^\S+/, '')) + '</span></td>' +
        '<td class="g-rac gor-c">' + racun + '</td>' +
        (lahkoPise ? '<td class="g-ur"><button type="button" class="cgrp-btn ghost tb-ikona" data-ur="' + escape_(x.id) + '" title="Uredi" aria-label="Uredi tankanje ' + datum(x.datum) + '">' + IKO_T_SVINC + '</button></td>' : '') +
        '</tr>';
    }).join('');

    var glave = '<tr><th>Datum</th><th>Litri</th><th>Znesek<small>z DDV / brez</small></th><th>€/l<small>z DDV / brez</small></th><th>Števec</th><th>l/100&nbsp;km</th><th>Tankal</th><th class="gor-c">Račun</th>' +
      (lahkoPise ? '<th></th>' : '') + '</tr>';
    var tbl = vrstice ? '<table class="pris-tbl gor-tbl"><thead>' + glave + '</thead><tbody>' + vrstice + '</tbody></table>' : '<div class="empty"><h3>V tem letu ni tankanj</h3></div>';

    box.innerHTML = letoSel + kart + '<div class="pris-card"><div class="pris-h"><h3 class="sec-h">Tankanja</h3></div>' + tbl + '</div>';
    box.dataset.loaded = '1';

    var ls = box.querySelector('.gor-leto');
    if (ls) ls.addEventListener('change', function () { _gorLeto = this.value; gorRisi(); });
    box.querySelectorAll('[data-ur]').forEach(function (b) {
      b.addEventListener('click', function () { gorObrazec((GORIVO || []).find(function (x) { return x.id === b.dataset.ur; }) || null); });
    });
    box.querySelectorAll('[data-rac]').forEach(function (b) {
      b.addEventListener('click', function () {
        var rec = (GORIVO || []).find(function (x) { return x.id === b.dataset.rac; });
        if (rec) odpriVZavihku(function () { return gorPodpisiUrl(rec.storage_path); }, 'Računa ni bilo mogoče odpreti.');
      });
    });
  }

  var GOR_IKONA_BREZ = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 11.5v6"/><path d="M9 14.5h6"/></svg>';
  var GOR_IKONA_PDF = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 14h6"/><path d="M9 17h4"/></svg>';

  /* Obrazec za novo tankanje ali urejanje obstoječega. rec = null → novo. */
  function gorObrazec(rec) {
    if (!sme('gorivo', 'w')) { toast('Za to vlogo vnos ni dovoljen.'); return; }
    var nov = !rec;
    var back = document.createElement('div');
    back.className = 'sc-modal-back';
    back.innerHTML = '<div class="sc-modal gor-modal" role="dialog" aria-modal="true">' +
      '<h4>' + (nov ? 'Novo tankanje' : 'Uredi tankanje') + '</h4>' +
      '<div class="ur-form">' +
      '<div class="ur-grid ur-grid-3 gor-polja">' +
      '<label class="ur-f"><span>Datum</span><input type="date" data-datum value="' + escape_(nov ? danes10() : rec.datum) + '"></label>' +
      '<label class="ur-f"><span>Litri</span><input type="text" inputmode="decimal" autocomplete="off" data-litri value="' + (nov ? '' : vnosZapis(rec.litri)) + '"></label>' +
      '<label class="ur-f"><span>Cena na liter z DDV (€)</span><input type="text" inputmode="decimal" autocomplete="off" data-cenal></label>' +
      '<label class="ur-f"><span>Znesek z DDV (€)</span><input type="text" inputmode="decimal" autocomplete="off" data-znesek value="' + (nov ? '' : vnosZapis(rec.znesek, 2)) + '"><small data-neto></small></label>' +
      '<label class="ur-f"><span>Stanje števca (km)</span><input type="text" inputmode="numeric" autocomplete="off" data-km value="' + (nov || rec.km == null ? '' : rec.km) + '"></label>' +
      '<label class="ur-f"><span>Tankal</span><input type="text" data-tankal maxlength="60" value="' + escape_(nov ? (JAZIME || '') : rec.tankal) + '"></label>' +
      '</div>' +
      '<label class="ur-f"><span>Opomba</span><input type="text" data-opomba maxlength="200" value="' + escape_(nov ? '' : rec.opomba) + '"></label>' +
      '<div class="ur-f"><span>Račun</span><div class="gor-prilozi"><input type="file" data-rac accept="application/pdf,image/*" hidden><span data-racst></span><button type="button" class="btn-mini" data-rac-izberi></button><button type="button" class="btn-mini" data-odstrani>Odstrani</button></div></div>' +
      '<p class="u-sub ur-msg" data-msg></p>' +
      '</div>' +
      '<div class="sc-modal-acts">' +
      (nov ? '' : '<button type="button" class="sc-modal-btn danger" data-brisi>Izbriši</button>') +
      '<button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button>' +
      '<button type="button" class="sc-modal-btn primary" data-yes>' + (nov ? 'Dodaj' : 'Shrani') + '</button>' +
      '</div></div>';
    var zapri = obrazecOkno(back);

    var q = function (s2) { return back.querySelector(s2); };
    var msg = q('[data-msg]'), racst = q('[data-racst]');

    // Cena se predizpolni z uradno za izbrani dan, znesek pa sledi litrom —
    // dokler ju uporabnik ne vpiše sam. Ko vpiše, portal njegove vrednosti ne
    // povozi več: na računu je merodajen znesek, uradna cena je le najvišja
    // dovoljena in je servis lahko prodajal ceneje.
    var cenaRocno = !nov, znesekRocno = !nov;

    function osveziNeto() {
      var z = vnosZnesek(q('[data-znesek]').value);
      q('[data-neto]').textContent = z > 0 ? cenaFmt(gorNeto(z, GOR_DDV)) + ' brez DDV' : '\u00a0';
    }
    function izracunajZnesek() {
      if (znesekRocno) return;
      var l = vnosStevilo(q('[data-litri]').value), c = vnosStevilo(q('[data-cenal]').value);
      if (l > 0 && c > 0) { q('[data-znesek]').value = vnosZapis(Math.round(l * c * 100) / 100, 2); osveziNeto(); }
    }
    function nastaviUradnoCeno() {
      var c = gorUradnaCena(q('[data-datum]').value);
      q('[data-cenal]').placeholder = c ? vnosZapis(c.dizel) : '';
      if (!cenaRocno) { q('[data-cenal]').value = c ? vnosZapis(c.dizel) : ''; izracunajZnesek(); }
    }

    if (!nov) q('[data-cenal]').value = rec.litri > 0 ? vnosZapis(rec.znesek / rec.litri) : '';
    nastaviUradnoCeno();
    osveziNeto();

    q('[data-datum]').addEventListener('change', nastaviUradnoCeno);
    // litri × cena = znesek: ob spremembi enega se preračuna tisti, ki ni bil vpisan
    function izracunajCeno() {
      var l = vnosStevilo(q('[data-litri]').value), z = vnosZnesek(q('[data-znesek]').value);
      if (l > 0 && z > 0) q('[data-cenal]').value = vnosZapis(z / l);
    }
    q('[data-litri]').addEventListener('input', function () { if (znesekRocno) izracunajCeno(); else izracunajZnesek(); });
    q('[data-cenal]').addEventListener('input', function () { cenaRocno = true; znesekRocno = false; izracunajZnesek(); });
    q('[data-znesek]').addEventListener('input', function () { znesekRocno = true; cenaRocno = true; izracunajCeno(); osveziNeto(); });

    // račun: priložen že prej, izbran zdaj ali brez
    var racDat = q('[data-rac]');
    function racRisi() {
      var f = racDat.files && racDat.files[0], ima = !!f || (!nov && !!rec.storage_path && !back._odstraniRacun);
      racst.textContent = f ? f.name : ima ? 'Priložen' : '';
      q('[data-rac-izberi]').textContent = ima ? 'Zamenjaj' : 'Priloži';
      q('[data-odstrani]').hidden = !ima;
    }
    q('[data-rac-izberi]').addEventListener('click', function () { racDat.click(); });
    racDat.addEventListener('change', racRisi);
    q('[data-odstrani]').addEventListener('click', function () { racDat.value = ''; back._odstraniRacun = !nov && !!rec.storage_path; racRisi(); });
    racRisi();

    back._koncaj = modalVaruj(back, zapri);

    var brisi = q('[data-brisi]');
    if (brisi) brisi.addEventListener('click', async function () {
      var ok = await potrdiModal({ naslov: 'Izbriši tankanje?', nevarno: true,
        sporocilo: datum(rec.datum) + ' · ' + gorLitriFmt(rec.litri) + ' · ' + cenaFmt(rec.znesek), potrdi: 'Izbriši' });
      if (!ok) return;
      zaseden(brisi, true);
      var r = await sb.from('fuel_logs').update({ deleted_at: new Date().toISOString() }).eq('id', rec.id);
      zaseden(brisi, false);
      if (r.error) { napakaObr(msg, napakaBesedilo(r.error)); return; }
      var opis = 'Tankanje ' + datum(rec.datum) + ' · ' + gorLitriFmt(rec.litri); logDodaj('Gorivo', 'Izbrisano', opis);
      GORIVO = (GORIVO || []).filter(function (x) { return x.id !== rec.id; });
      zapri(); gorRisi();
      toastIzbris('Tankanje je izbrisano', 'fuel_logs', 'id', rec.id, function () { logDodaj('Gorivo', 'Obnovljeno', opis); GORIVO = [rec].concat((GORIVO || []).filter(function (x) { return x.id !== rec.id; })).sort(function (a, b) { return a.datum < b.datum ? 1 : (a.datum > b.datum ? -1 : 0); }); gorRisi(); });
    });

    function zaseden(b, da) { back.querySelectorAll('.sc-modal-acts button').forEach(function (x) { x.disabled = da; }); b.classList.toggle('nalaga', da); }
    q('[data-yes]').addEventListener('click', async function () {
      var btn = this, dNi = datumNapaka(q('[data-datum]'), 0), dat = q('[data-datum]').value;
      var litri = vnosStevilo(q('[data-litri]').value);
      var znesek = vnosZnesek(q('[data-znesek]').value);
      var kmStr = q('[data-km]').value.replace(/[\s.]/g, '').replace(/km$/i, '');   // »123.456 km«
      var km = kmStr === '' ? null : /^\d+$/.test(kmStr) ? parseInt(kmStr, 10) : NaN;
      var tankal = q('[data-tankal]').value.trim();
      var opomba = q('[data-opomba]').value.trim();

      if (dNi) { napakaObr(msg, dNi, q('[data-datum]')); return; }
      if (!(litri > 0)) { napakaObr(msg, 'Vpiši litre.', q('[data-litri]')); return; }
      if (znesek == null || !(znesek >= 0)) { napakaObr(msg, 'Vpiši znesek.', q('[data-znesek]')); return; }
      if (kmStr !== '' && (isNaN(km) || km < 0)) { napakaObr(msg, 'Stanje števca ni veljavno.', q('[data-km]')); return; }

      // Števec ne sme nazaj: to bi pokvarilo izračun porabe, zato raje opozorimo.
      if (km != null) {
        var prej = (GORIVO || []).filter(function (x) { return x.id !== (rec && rec.id) && x.km != null && x.datum <= dat; })
          .sort(function (a, b) { return a.datum < b.datum ? 1 : -1; })[0];
        if (prej && km < prej.km) {
          var vseeno = await potrdiModal({ naslov: 'Števec gre nazaj', potrdi: 'Vseeno shrani',
            sporocilo: 'Zadnje stanje (' + datum(prej.datum) + ') je ' + stevilo(prej.km) + ' km, tu pa ' + stevilo(km) + ' km.' });
          if (!vseeno) return;
        }
      }

      var f = q('[data-rac]').files && q('[data-rac]').files[0];
      if (f && f.size > GOR_MAX_MB * 1024 * 1024) { napakaObr(msg, 'Račun je večji od ' + GOR_MAX_MB + ' MB.', q('[data-rac-izberi]')); return; }

      napakaObr(msg, ''); zaseden(btn, true);   // dvojni pritisk ne doda dveh tankanj
      try {
        var polja = { datum: dat, litri: litri, znesek: znesek, ddv: (nov ? GOR_DDV : (rec.ddv != null ? rec.ddv : GOR_DDV)), km: km, tankal: tankal || null, opomba: opomba || null };

        var novaPot = null;
        if (f) {
          var konc = (f.name.match(/\.[A-Za-z0-9]+$/) || [''])[0].toLowerCase() || (f.type === 'application/pdf' ? '.pdf' : '');
          novaPot = 'racuni/' + dat.slice(0, 4) + '/' + dat + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + konc;
          var up = await sb.storage.from('gorivo').upload(novaPot, f, { contentType: f.type || 'application/octet-stream', cacheControl: '3600', upsert: false });
          if (up.error) throw up.error;
          polja.storage_path = novaPot; polja.mime = f.type || ''; polja.velikost = f.size;
        } else if (back._odstraniRacun) {
          polja.storage_path = null; polja.mime = null; polja.velikost = null;
        }

        var staraPot = rec && rec.storage_path;
        var res;
        if (nov) {
          back._id = back._id || novUuid();   // izgubljen odgovor in nov poskus: isto tankanje
          res = await sb.from('fuel_logs').upsert(Object.assign({ id: back._id }, polja), { onConflict: 'id' }).select('id,datum,litri,znesek,ddv,km,tankal,opomba,storage_path,mime,velikost,popravil,popravljeno_at').single();
        } else {
          polja = leSpremenjeno(polja, rec); if (!Object.keys(polja).length) { zapri(); return; }
          polja.popravil = JAZIME || 'osebje';
          polja.popravljeno_at = new Date().toISOString();
          res = await sb.from('fuel_logs').update(polja).eq('id', rec.id).is('deleted_at', null).select('id,datum,litri,znesek,ddv,km,tankal,opomba,storage_path,mime,velikost,popravil,popravljeno_at').maybeSingle();
          if (!res.error && !res.data) {   // izbrisal ga je kdo drug
            if (novaPot) { try { await sb.storage.from('gorivo').remove([novaPot]); } catch (e4) {} }
            GORIVO = (GORIVO || []).filter(function (x) { return x.id !== rec.id; }); zapri(); toast('Tankanje je medtem izbrisano'); gorRisi(); return;
          }
        }
        if (res.error) {
          // Baza je vrstico zavrnila: naložene datoteke ne puščamo za sabo. Brez odgovora (izpad) ostane, vrstica je lahko shranjena.
          if (novaPot && res.error.code) { try { await sb.storage.from('gorivo').remove([novaPot]); } catch (e2) {} }
          throw res.error;
        }
        // Šele ko je zapis res shranjen, pospravimo staro datoteko.
        if (staraPot && (novaPot || back._odstraniRacun)) { try { await sb.storage.from('gorivo').remove([staraPot]); } catch (e3) {} delete GOR_URL[staraPot]; }

        var d2 = res.data;
        var vrsta = { id: d2.id, datum: d2.datum, litri: parseFloat(d2.litri) || 0, znesek: parseFloat(d2.znesek) || 0,
          ddv: (d2.ddv == null ? GOR_DDV : parseFloat(d2.ddv)),
          km: (d2.km == null ? null : parseInt(d2.km, 10)), tankal: d2.tankal || '', opomba: d2.opomba || '',
          storage_path: d2.storage_path || '', mime: d2.mime || '', velikost: d2.velikost || 0,
          popravil: d2.popravil || '', popravljeno_at: d2.popravljeno_at || null };
        GORIVO = GORIVO || [];
        if (nov) GORIVO = GORIVO.filter(function (x) { return x.id !== vrsta.id; }).concat(vrsta);
        else GORIVO = GORIVO.map(function (x) { return x.id === vrsta.id ? vrsta : x; });
        GORIVO.sort(function (a, b) { return a.datum < b.datum ? 1 : (a.datum > b.datum ? -1 : 0); });

        logDodaj('Gorivo', nov ? 'Dodano' : 'Urejeno', 'Tankanje ' + datum(dat) + ' · ' + gorLitriFmt(litri) + ' · ' + cenaFmt(znesek));
        zapri();
        toast(nov ? 'Tankanje je dodano' : 'Tankanje je shranjeno');
        gorRisi();
      } catch (e) {
        napakaObr(msg, napakaBesedilo(e)); zaseden(btn, false);
      }
    });

    setTimeout(function () { try { q('[data-litri]').focus(); } catch (e) {} }, 60);
  }

  /* ══════════ PRISOTNOST (registracija delovnega časa) ══════════ */
  var ZAPOSLENI = null, PRISDOG = null, _prisDan = null, _prisMesec = false;
  var PRIS_UPO = [], PRIS_UPO_MAP = {};   // uporabniki portala (za povezavo zaposleni ↔ uporabnik)
  var _prisBlok = 'zaposleni';   // zavihek razdelka: 'zaposleni' | 'evidenca'
  var _prisView = 'dan', _prisOseba = null;   // pogled: 'dan' | 'mesec' | 'oseba'
  // Izbira meseca: brskalnik brez <input type="month"> (Safari na Macu, Firefox) dobi seznam mesecev z enako vrednostjo (YYYY-MM)
  var MESEC_POLJE = (function () { var i = document.createElement('input'); i.setAttribute('type', 'month'); return i.type === 'month'; })();
  function mesecPlus(m, n) { return isoLokalno(new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).slice(0, 7); }
  function mesecPolje(atributi, v, naj) {
    if (MESEC_POLJE) return '<input type="month" ' + atributi + ' value="' + v + '"' + (naj ? ' max="' + naj + '"' : '') + '>';
    var o = '', vrh = naj || mesecPlus(danes10().slice(0, 7), 1); if (v > vrh) vrh = v;
    for (var i = 0, m = vrh; i < 36 || m >= v; i++, m = mesecPlus(m, -1)) o += '<option value="' + m + '"' + (m === v ? ' selected' : '') + '>' + _mesecLabel(m) + '</option>';
    return '<select ' + atributi + '>' + o + '</select>';
  }
  function dniVMesecu(kljuc7) { var l = kljuc7.split('-'); return new Date(+l[0], +l[1], 0).getDate(); }
  // Premik obdobja: v dnevnem pogledu ±1 dan, v mesečnem/osebnem ±1 mesec.
  function prisPremakni(delta) {
    if (!_prisDan) _prisDan = danes10();
    var d;
    if (_prisView === 'dan') { d = new Date(_prisDan + 'T00:00:00'); d.setDate(d.getDate() + delta); }
    else { var p = _prisDan.slice(0, 7).split('-'); d = new Date(+p[0], (+p[1] - 1) + delta, 1); }
    _prisDan = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    prisObdobje();
  }
  var DNEVI_KR = ['ned', 'pon', 'tor', 'sre', 'čet', 'pet', 'sob'];

  function prisOrg() {
    if (ZAPOSLENI && ZAPOSLENI.length && ZAPOSLENI[0].org_id) return ZAPOSLENI[0].org_id;
    return (ORGSEZNAM && ORGSEZNAM[0]) ? ORGSEZNAM[0].id : null;
  }
  function isoLokalno(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  // ── Slovenski čas ── slo(ts) je Date, katerega lokalne vrednosti (getHours, getDate …) kažejo slovensko uro, tudi kadar je
  // naprava v drugem časovnem pasu; le za prikaz in koledar, ne za računanje s trenutki. izSlo('2026-12-29T06:00') je pravi trenutek slovenske ure.
  function sloZamik(t) {   // minute pred UTC; ura se premakne zadnjo nedeljo v marcu in oktobru ob 1.00 UTC
    var l = new Date(t).getUTCFullYear(), ned = function (m) { var d = new Date(Date.UTC(l, m, 31, 1)); return d - d.getUTCDay() * 864e5; };
    return t >= ned(2) && t < ned(9) ? 120 : 60;
  }
  function slo(ts) {
    var d = ts === undefined ? new Date() : new Date(ts), t = +d, raz = sloZamik(t) + d.getTimezoneOffset(); if (!raz) return d;
    return new Date(t + (sloZamik(t) + new Date(t + raz * 6e4).getTimezoneOffset()) * 6e4);
  }
  function izSlo(s) {
    var d = new Date(s), u; if (d.getTimezoneOffset() === -sloZamik(+d)) return d;
    u = Date.parse(s + 'Z'); return new Date(sloZamik(u - 72e5) === 120 ? u - 72e5 : u - 36e5);
  }
  function danes10() { return isoLokalno(slo()); }
  function uraMin(ts) { return fmCas(FM_URA, new Date(ts)); }
  function trajanjeH(sek) {
    var m = Math.round(sek / 60), h = Math.floor(m / 60); m = m % 60;
    return ((h ? h.toLocaleString('sl-SI', { useGrouping: 'always' }) + ' h' : '') + (h && m ? ' ' : '') + (m || !h ? m + ' min' : '')).replace(/ /g, '\u00a0');
  }
  function trajanjeIzvoz(sek) { return trajanjeH(sek).replace(/\u00a0/g, ' '); }

  // Spodnja meja nalaganja dogodkov: začetek PRIKAZANEGA meseca ALI zadnjih 62 dni (kar je prej),
  // da so vidni tudi starejši meseci (npr. julij), tabela »Trenutno prisotni« pa ostane sveža.
  function _prisMejaISO(sveze) {   // sveze: le zadnjih 62 dni
    var baseDan = (!sveze && _prisDan && _prisDan.length >= 7) ? _prisDan : danes10();
    var monthStart = baseDan.slice(0, 7) + '-01';
    var recent = isoLokalno(slo(Date.now() - 62 * 24 * 3600 * 1000));
    var dan = monthStart < recent ? monthStart : recent;   // ISO nizi se primerjajo leksikografsko
    return izSlo(dan + 'T00:00:00').toISOString();
  }
  var _prisOd = '', _prisDogP = null, _prisNapaka = null, _prisVseT = 0;   // od kdaj so vpisi naloženi · zadnje branje · napaka branja prikazanega obdobja · čas zadnjega celega branja
  // samo (samodejna osvežitev): pri starejšem mesecu se znova prebere le zadnjih 62 dni, vse skupaj na 5 minut
  function naloziPrisDog(samo) {
    var meja = _prisMejaISO(), sveze = _prisMejaISO(true), del = !!samo && _prisOd === meja && sveze > meja && Date.now() - _prisVseT < 300000, moj = _prisDogP = (async function () {
      var r = await vseVrstice(function (a, b) {
        return sb.from('att_events').select('id,employee_id,terminal_id,ts,type,source,potrjeno').gte('ts', del ? sveze : new Date(new Date(meja) - PRIS_NAJ_SEK * 1000).toISOString()).order('ts', { ascending: true }).order('id').range(a, b);
      }, del ? '' : 'prisotnost');
      if (_prisDogP !== moj) return _prisDogP;   // medtem je izbrano drugo obdobje: velja novejše branje (pozen odgovor bi zamenjal mesec na zaslonu)
      if (r.error) throw r.error;   // prejšnji podatki ostanejo: prazna evidenca ne sme biti videti kot »ni ur«
      if (del) { PRISDOG = PRISDOG.filter(function (d) { return new Date(d.ts) < new Date(sveze); }).concat(r.data); return; }
      _prisVseT = Date.now();
      // pred obdobjem ostane le prihod izmene, ki se konča v njem (nočna izmena čez mejo ni odhod brez prihoda)
      var zac = +new Date(meja), pred = {}; (r.data || []).forEach(function (d) { if (new Date(d.ts) < zac) pred[d.employee_id] = d; });
      PRISDOG = (r.data || []).filter(function (d) { return new Date(d.ts) >= zac || (pred[d.employee_id] === d && d.type === 'in'); }); _prisOd = meja;
    })();
    return moj;
  }
  // Po menjavi obdobja: novo obdobje je takoj na zaslonu (že naloženi vpisi ali nalaganje), nato sveži podatki.
  async function prisObdobje() {
    _prisNapaka = null; prisRender();
    try { await naloziPrisDog(); } catch (e) { if (_prisMejaISO() < _prisOd) _prisNapaka = e; else toast(napakaBesedilo(e)); }
    prisRender();
  }
  // Prikazano obdobje še ni naloženo → nalagalna črta ali napaka; sicer prazno
  function prisCaka() { return _prisMejaISO() < _prisOd ? (_prisNapaka ? '<div data-prisnapaka></div>' : NALAGANJE) : ''; }
  function prisCakaVezi(box) { var n = box.querySelector('[data-prisnapaka]'); if (n) napakaZnova(n, _prisNapaka, prisObdobje); }
  async function naloziPrisotnost(samo) {
    var dog = naloziPrisDog(samo); dog.catch(function () {});   // vse hkrati; napako prebere await spodaj
    // žeton kartice ni berljiv (68_kartice_skrite.sql) — portal vidi le, ali je kartica dodeljena
    var oboje = await Promise.all([sb.from('employees').select('id,org_id,ime,ima_kartico,active,created_at,profile_id').order('ime'),
      sb.from('profiles').select('id,email,full_name,created_at').order('email').then(null, function (x) { return { error: x }; })]), e = oboje[0], pu = oboje[1];
    if (e.error && /profile_id|column|schema/i.test(e.error.message || '')) {
      e = await sb.from('employees').select('id,org_id,ime,ima_kartico,active,created_at').order('ime');   // pred migracijo 48
    }
    if (e.error) throw e.error;
    ZAPOSLENI = (e.data || []).sort(function (a, b) { return String(a.ime).localeCompare(String(b.ime), 'sl'); });
    // Uporabniki portala (e-pošta + geslo) — za povezavo z zaposlenim in barvo osebe; ob napaki ostanejo prejšnji
    if (!pu.error) { PRIS_UPO = pu.data || []; PRIS_UPO_MAP = {}; PRIS_UPO.forEach(function (u) { PRIS_UPO_MAP[u.id] = u; }); }
    await dog;
  }
  // Zadnji vpis osebe do tega trenutka (vnaprej vpisan odhod še ne pomeni, da je oseba odšla)
  function prisZadnji(empId) {
    var last = null, zdaj = Date.now();
    PRISDOG.forEach(function (d) { if (d.employee_id === empId && (!last || d.ts > last.ts || (d.ts === last.ts && d.type === 'in')) && new Date(d.ts) <= zdaj) last = d; });
    return last;
  }
  // ── Izmene ── Vpisi ene osebe → izmene {dan, in, out, sek}. Izmena je na dnevu prihoda (lokalni čas), tudi če se konča
  // po polnoči. Odhod sodi k prihodu isti dan do 16 h, čez polnoč do 12 h; potem je bila odjava pozabljena: naslednji prihod
  // začne novo izmeno, poznejši odhod je brez prihoda (in: null, brez ur, a viden). Isto pravilo ima strežnik (funkcija punch).
  // Prihod, zapisan dvakrat (do 5 min), se ne šteje; poznejši začne novo izmeno, prejšnja je brez odhoda. Vpisan odhod velja do 16 h tudi čez polnoč (ročni vnos).
  var PRIS_NAJ_SEK = 57600, PRIS_NOC_SEK = 43200, PRIS_DVA_SEK = 300;
  function izmenaMogoca(od, doo) { return (new Date(doo) - new Date(od)) / 1000 <= (danLocal(od) === danLocal(doo) ? PRIS_NAJ_SEK : PRIS_NOC_SEK); }
  // Trajanje med izpisanima urama: kartica zapiše tudi sekunde, na zaslonu so minute (06:08–15:14 je 9 h 6 min, vsote se ujemajo z vrsticami)
  function sekMed(od, doo) { return (Math.floor(new Date(doo) / 60000) - Math.floor(new Date(od) / 60000)) * 60; }
  function izmene(dogodki) {
    var out = [], o = null, zad = null;
    // ob istem času najprej odhod: izmeni 06–14 in 14–22 se stikata
    dogodki.slice().sort(function (a, b) { return a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : a.type === b.type ? 0 : a.type === 'out' ? -1 : 1; }).forEach(function (d) {
      var sek = o ? sekMed(o.in.ts, d.ts) : 0;
      if (d.type === 'in') { if (!o || sek > PRIS_DVA_SEK) { o = { dan: danLocal(d.ts), in: d, out: null, sek: 0 }; out.push(o); } }
      else if (d.type === 'out') {
        if (o && sek <= PRIS_NAJ_SEK) { o.out = d; o.sek = sek; zad = d; }
        else if (!zad || sekMed(zad.ts, d.ts)) { out.push({ dan: danLocal(d.ts), in: null, out: d, sek: 0 }); zad = d; }   // isti odhod, zapisan dvakrat, ne šteje
        o = null;
      }
    });
    return out;
  }
  // Izmene vseh oseb, enkrat na nalaganje (id zaposlenega → izmene)
  function izmenePoOsebah(dogodki) {
    if (dogodki._izm && dogodki._izmN === dogodki.length) return dogodki._izm;
    var po = {}; dogodki.forEach(function (d) { (po[d.employee_id] = po[d.employee_id] || []).push(d); });
    Object.keys(po).forEach(function (id) { po[id] = izmene(po[id]); });
    dogodki._izm = po; dogodki._izmN = dogodki.length;
    return po;
  }
  // Izmena brez odhoda šteje do tega trenutka, dokler jo prislon kartice še lahko zaključi
  function izmenaTece(prihod) { var zdaj = Date.now(), s = prihod ? sekMed(prihod.ts, zdaj) : -1; return s >= 0 && izmenaMogoca(prihod.ts, zdaj) ? s : 0; }
  // Izmene osebe za dan ('YYYY-MM-DD'), mesec ('YYYY-MM') ali vse ('')
  function prisPari(empId, kljuc) {
    var r = { pari: [], odprti: [], sami: [], odprt: null, sek: 0, tece: 0 };   // odprti: prihodi brez odhoda, sami: odhodi brez prihoda
    (izmenePoOsebah(PRISDOG)[empId] || []).forEach(function (x) {
      if (x.dan.slice(0, kljuc.length) !== kljuc) return;
      if (!x.in) r.sami.push(x.out); else if (x.out) { r.pari.push([x.in, x.out]); r.sek += x.sek; } else { r.odprti.push(x.in); r.odprt = x.in; r.tece = izmenaTece(x.in); }
    });
    return r;
  }
  // Sekunde dela vseh zaposlenih v obdobju; velja(dan) izbere dneve. Povsod enako (Domov, Prisotnost, Statistika): zaključene
  // izmene in izmene, ki še tečejo. Samo izvoz šteje zaključene.
  function sekDela(dogodki, velja) {
    var po = izmenePoOsebah(dogodki), sek = 0;
    Object.keys(po).forEach(function (id) { po[id].forEach(function (x) { if (velja(x.dan)) sek += x.out ? x.sek : izmenaTece(x.in); }); });
    return sek;
  }
  // Povzetek obdobja (dan ali mesec) za enega zaposlenega: št. dni + skupne sekunde.
  function prisPovzetek(empId, kljuc) {
    var r = prisPari(empId, kljuc);
    var dnevi = {}; r.pari.forEach(function (p) { dnevi[danLocal(p[0].ts)] = true; });
    var zakljuceni = Object.keys(dnevi).length; if (r.tece) dnevi[danLocal(r.odprt.ts)] = true;
    return { dni: zakljuceni, sek: r.sek, dniZdaj: Object.keys(dnevi).length, sekZdaj: r.sek + r.tece, pari: r.pari, odprt: r.odprt, brez: r.odprti.filter(function (d) { return !izmenaTece(d); }), sami: r.sami };   // …Zdaj: z izmeno, ki teče (zaslon); brez: zaključeno (izvoz)
  }
  // Dnevi z manjkajočim vpisom (niso v seštevku ur): »16. 11., 21. 11.«
  function brezDni(brez) { return brez.map(function (d) { return datum(danLocal(d.ts)).replace(/ \d{4}$/, '').replace(/ /g, '\u00a0'); }).filter(function (d, i, v) { return v.indexOf(d) === i; }).join(', '); }
  function brezHtml(p) { return [['odhoda', p.brez], ['prihoda', p.sami]].map(function (x) { return x[1].length ? '<span class="pris-brez">Brez ' + x[0] + ' ' + brezDni(x[1]) + '</span>' : ''; }).join(''); }
  // Ali ima zaposleni kakršenkoli dogodek v obdobju (kljuc = dan 'YYYY-MM-DD' ali mesec 'YYYY-MM').
  function prisImaDogodke(empId, kljuc) {
    for (var i = 0; i < PRISDOG.length; i++) { var d = PRISDOG[i]; if (d.employee_id === empId && danLocal(d.ts).slice(0, kljuc.length) === kljuc) return true; }
    return false;
  }
  // Zaposleni za prikaz v Evidenci: aktivni + deaktivirani, ki imajo v obdobju ure.
  function prisOsebeZaEvidenco(kljuc) {
    return (ZAPOSLENI || []).filter(function (z) { return z.active || prisImaDogodke(z.id, kljuc); });
  }
  // Čipi prihod–odhod za en dan enega zaposlenega (za urejanje). Vrne {html, sek}.
  function prisChipiDan(empId, dayISO) {
    var r = prisPari(empId, dayISO);
    var chips = [], dodaj = function (ts, h) { chips.push({ ts: ts, h: h }); };
    r.pari.forEach(function (p) {
      var ids = p[0].id + ',' + p[1].id;
      var pot = !!(p[0].potrjeno && p[1].potrjeno);
      var ura = uraMin(p[0].ts) + '–' + uraMin(p[1].ts);
      dodaj(p[0].ts, '<span class="pris-chip pris-pair"><label class="pris-pot" title="Potrjeno"><input type="checkbox" class="pris-pair-chk" data-cpair="' + ids + '"' + (pot ? ' checked' : '') + ' aria-label="Potrjeno ' + ura + '"></label>' +
        '<button type="button" class="pris-chip-t" data-editpair="' + ids + '" title="Uredi">' + ura + '</button></span>');
    });
    var pol = function (d, brez, t) { dodaj(d.ts, '<span class="pris-chip open' + (brez ? ' brez' : '') + '"><button type="button" class="pris-chip-t" data-editpair="' + d.id + '" title="Uredi">' + t + '</button></span>'); };
    r.odprti.forEach(function (d) { var brez = !izmenaTece(d); pol(d, brez, 'od ' + uraMin(d.ts) + (brez ? ' · ni odhoda' : '')); });
    r.sami.forEach(function (d) { pol(d, true, 'do ' + uraMin(d.ts) + ' · ni prihoda'); });
    return { html: chips.sort(function (a, b) { return new Date(a.ts) - new Date(b.ts); }).map(function (c) { return c.h; }).join(' '), sek: r.sek + r.tece, pari: r.pari };
  }

  /* \u2500\u2500 Minimalni zapisovalnik XLSX (pravi Excel, brez knji\u017enice) \u2500\u2500 */
  function _xCrc32(buf) { var crc = 0xFFFFFFFF; for (var i = 0; i < buf.length; i++) { crc ^= buf[i]; for (var j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1)); } return (crc ^ 0xFFFFFFFF) >>> 0; }
  function _xB(s) { return new TextEncoder().encode(s); }
  function _xU16(n) { return [n & 255, (n >> 8) & 255]; }
  function _xU32(n) { return [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]; }
  function _xZip(files) {
    var chunks = [], central = [], offset = 0;
    files.forEach(function (f) {
      var crc = _xCrc32(f.data), nb = _xB(f.name), sz = f.data.length;
      var lh = [].concat(_xU32(0x04034b50), _xU16(20), _xU16(0), _xU16(0), _xU16(0), _xU16(0), _xU32(crc), _xU32(sz), _xU32(sz), _xU16(nb.length), _xU16(0));
      var lhb = new Uint8Array(lh.length + nb.length + sz); lhb.set(lh, 0); lhb.set(nb, lh.length); lhb.set(f.data, lh.length + nb.length);
      chunks.push(lhb);
      var cd = [].concat(_xU32(0x02014b50), _xU16(20), _xU16(20), _xU16(0), _xU16(0), _xU16(0), _xU16(0), _xU32(crc), _xU32(sz), _xU32(sz), _xU16(nb.length), _xU16(0), _xU16(0), _xU16(0), _xU16(0), _xU32(0), _xU32(offset));
      var cdb = new Uint8Array(cd.length + nb.length); cdb.set(cd, 0); cdb.set(nb, cd.length); central.push(cdb);
      offset += lhb.length;
    });
    var cdSize = 0; central.forEach(function (c) { cdSize += c.length; });
    var eocd = new Uint8Array([].concat(_xU32(0x06054b50), _xU16(0), _xU16(0), _xU16(files.length), _xU16(files.length), _xU32(cdSize), _xU32(offset), _xU16(0)));
    var total = offset + cdSize + eocd.length, out = new Uint8Array(total), pos = 0;
    chunks.forEach(function (c) { out.set(c, pos); pos += c.length; });
    central.forEach(function (c) { out.set(c, pos); pos += c.length; });
    out.set(eocd, pos); return out;
  }
  function _xEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function _xCol(c) { var s = ''; c++; while (c) { var m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = (c - m - 1) / 26; } return s; }
  // Slogi: s=1 glava (krepko + siva podlaga), s=2 krepko (skupaj vrstica).
  function _xSheet(rows, freeze) {
    var widths = [];
    rows.forEach(function (row) { (row || []).forEach(function (cell, ci) { var t = (cell && typeof cell === 'object') ? String(cell.v) : String(cell == null ? '' : cell); widths[ci] = Math.max(widths[ci] || 0, t.length); }); });
    var cols = widths.length ? '<cols>' + widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + Math.min(Math.max((w || 8) + 3, 11), 46) + '" customWidth="1"/>'; }).join('') + '</cols>' : '';
    var body = '';
    rows.forEach(function (row, ri) {
      var cells = '';
      (row || []).forEach(function (cell, ci) {
        var ref = _xCol(ci) + (ri + 1);
        if (cell === null || cell === undefined || cell === '') return;
        var val, s = 0, isNum;
        if (cell && typeof cell === 'object') { val = cell.v; s = cell.s || (cell.bold ? 1 : 0); isNum = (typeof val === 'number'); }
        else { val = cell; isNum = (typeof cell === 'number'); }
        var sAttr = s ? (' s="' + s + '"') : '';
        if (isNum) { cells += '<c r="' + ref + '"' + sAttr + '><v>' + val + '</v></c>'; }
        else { cells += '<c r="' + ref + '"' + sAttr + ' t="inlineStr"><is><t xml:space="preserve">' + _xEsc(val) + '</t></is></c>'; }
      });
      body += '<row r="' + (ri + 1) + '">' + cells + '</row>';
    });
    var views = freeze ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews>' : '';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + views + cols + '<sheetData>' + body + '</sheetData></worksheet>';
  }
  var _XSTYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00&quot; €&quot;"/><numFmt numFmtId="165" formatCode="#,##0"/><numFmt numFmtId="166" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDF2F0"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>';
  function _xImeSheeta(ime, i, vzeti) {
    var n = String(ime || ('List ' + (i + 1))).replace(/[\\\/\?\*\[\]:]/g, ' ').trim().slice(0, 31) || ('List ' + (i + 1));
    var base = n, k = 2;
    while (vzeti[n.toLowerCase()]) { n = (base.slice(0, 28) + ' ' + k).slice(0, 31); k++; }
    vzeti[n.toLowerCase()] = true; return n;
  }
  // Zapiši .xlsx z več sheeti: sheets = [{name, rows, freeze?}]
  function prenesiXlsx(ime, sheets) {
    var vzeti = {}, ct = '', wbSheets = '', wbRels = '', wsFiles = [];
    sheets.forEach(function (s, i) {
      var n = i + 1, nm = _xImeSheeta(s.name, i, vzeti);
      ct += '<Override PartName="/xl/worksheets/sheet' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      wbSheets += '<sheet name="' + _xEsc(nm) + '" sheetId="' + n + '" r:id="rId' + n + '"/>';
      wbRels += '<Relationship Id="rId' + n + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + n + '.xml"/>';
      wsFiles.push({ name: 'xl/worksheets/sheet' + n + '.xml', data: _xB(_xSheet(s.rows, s.freeze !== false)) });
    });
    var stylesRid = sheets.length + 1;
    wbRels += '<Relationship Id="rId' + stylesRid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';
    var files = [
      { name: '[Content_Types].xml', data: _xB('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + ct + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>') },
      { name: '_rels/.rels', data: _xB('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
      { name: 'xl/workbook.xml', data: _xB('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + wbSheets + '</sheets></workbook>') },
      { name: 'xl/_rels/workbook.xml.rels', data: _xB('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + wbRels + '</Relationships>') },
      { name: 'xl/styles.xml', data: _xB(_XSTYLES) }
    ].concat(wsFiles);
    var bytes = _xZip(files);
    var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = ime; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(a.href); }, 100);
  }
  function _mesecLabel(kljuc) { try { return new Date(kljuc + '-01T00:00:00').toLocaleDateString('sl-SI', { month: 'long', year: 'numeric' }); } catch (e) { return kljuc; } }

  // Izvoz ur ZA IZBRANI MESEC v pravi Excel (.xlsx): povzetek + sheet za vsako zaposleno.
  async function prisIzvoz() {
    var mesecKljuc = _prisDan.slice(0, 7);
    // Zagotovi, da so naloženi dogodki za izvoženi mesec (tudi če PRISDOG še ne pokriva tega meseca).
    try { await naloziPrisDog(); } catch (e) { toast('Izvoz ni uspel. ' + napakaBesedilo(e)); return; }
    // Izvozimo ISTE zaposlene kot v Evidenci: aktivne + deaktivirane, ki imajo v tem mesecu ure
    // (prej so bili v izvozu samo aktivni → deaktivirani z urami, npr. sezonci, so manjkali).
    var osebe = prisOsebeZaEvidenco(mesecKljuc);
    var B = function (t) { return { v: t, bold: true }; };      // glava
    var T = function (t) { return { v: t, s: 2 }; };            // krepko (skupaj)
    var dec = function (sek) { return Math.round(sek / 3600 * 100) / 100; };
    var mesecIme = _mesecLabel(mesecKljuc);
    var sheets = [];
    var imeIzvoz = function (z) { return z.ime + (z.active ? '' : ' (neaktiven)'); };
    // 1) Povzetek — vse zaposlene skupaj
    var manjka = [['brez', 'Brez odhoda'], ['sami', 'Brez prihoda']].filter(function (m) { return osebe.some(function (z) { return prisPovzetek(z.id, mesecKljuc)[m[0]].length; }); });
    var pov = [[{ v: 'Povzetek ur · ' + mesecIme, s: 2 }], [], [B('Zaposleni'), B('Dni'), B('Ure'), B('Ure (decimalno)')].concat(manjka.map(function (m) { return B(m[1]); }))];
    var skupSek = 0, skupDni = 0;
    osebe.forEach(function (z) {
      var p = prisPovzetek(z.id, mesecKljuc);
      skupSek += p.sek; skupDni += p.dni;
      pov.push([imeIzvoz(z), p.dni, trajanjeIzvoz(p.sek), { v: dec(p.sek) }].concat(manjka.map(function (m) { return brezDni(p[m[0]]); })));
    });
    pov.push([]);
    pov.push([T('Skupaj'), T(skupDni), T(trajanjeIzvoz(skupSek)), { v: dec(skupSek), s: 2 }]);
    sheets.push({ name: 'Povzetek', rows: pov, freeze: false });
    // 2) Sheet za vsako zaposleno — dnevne ure
    osebe.forEach(function (z) {
      var rows = [[B('Datum'), B('Prihod'), B('Odhod'), B('Ure'), B('Ure (decimalno)')]];
      var r = prisPari(z.id, mesecKljuc);
      r.pari.concat(r.odprti.filter(function (d) { return !izmenaTece(d); }).map(function (d) { return [d]; }), r.sami.map(function (d) { return [null, d]; })).sort(function (a, b) { return new Date((a[0] || a[1]).ts) - new Date((b[0] || b[1]).ts); }).forEach(function (p) {
        if (!p[0]) { rows.push([datum(danLocal(p[1].ts)), 'Ni prihoda', uraMin(p[1].ts)]); return; }
        if (!p[1]) { rows.push([datum(danLocal(p[0].ts)), uraMin(p[0].ts), 'Ni odhoda']); return; }
        var sek = sekMed(p[0].ts, p[1].ts);
        rows.push([datum(danLocal(p[0].ts)), uraMin(p[0].ts), uraMin(p[1].ts), trajanjeIzvoz(sek), dec(sek)]);
      });
      var pv = prisPovzetek(z.id, mesecKljuc);
      rows.push([]);
      rows.push([T('Skupaj (' + sklonDni(pv.dni) + ')'), '', '', T(trajanjeIzvoz(pv.sek)), { v: dec(pv.sek), s: 2 }]);
      sheets.push({ name: z.ime, rows: rows });
    });
    prenesiXlsx('ure_' + mesecKljuc + '.xlsx', sheets);
    toast('Izvoz je pripravljen: ure_' + mesecKljuc + '.xlsx');
  }

  // ── Listi za ročni vpis ur (natisni) ──
  // Za vsako izbrano zaposleno en list A4 na papirju podjetja (glava z logotipom): za vsak
  // dan v mesecu razen nedelje vrstica Prihod / Odhod / Podpis. Prazniki so označeni.
  function velikaNoc(Y) {   // gregorijanski izračun (Meeus/Jones/Butcher)
    var a = Y % 19, b = Math.floor(Y / 100), c = Y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
      g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
      l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
    return new Date(Y, Math.floor(n / 31) - 1, (n % 31) + 1);
  }
  // Dela prosti dnevi v Sloveniji (ki niso nujno nedelja); velikonočni ponedeljek se izračuna.
  function jePraznik(iso) {
    if (['01-01', '01-02', '02-08', '04-27', '05-01', '05-02', '06-25', '08-15', '10-31', '11-01', '12-25', '12-26'].indexOf(iso.slice(5)) >= 0) return true;
    var v = velikaNoc(+iso.slice(0, 4)), pon = new Date(v.getFullYear(), v.getMonth(), v.getDate() + 1);
    return iso === pon.getFullYear() + '-' + ('0' + (pon.getMonth() + 1)).slice(-2) + '-' + ('0' + pon.getDate()).slice(-2);
  }
  // Delovni dnevi meseca (vsi razen nedelje): [{ iso, oznaka: »sre 1. 10.«, sob, praznik }]
  function urDnevi(mesec) {
    var out = [], n = dniVMesecu(mesec), mm = +mesec.slice(5, 7);
    for (var d = 1; d <= n; d++) {
      var iso = mesec + '-' + ('0' + d).slice(-2), wd = new Date(iso + 'T00:00:00').getDay();
      if (wd === 0) continue;
      out.push({ iso: iso, oznaka: DNEVI_KR[wd] + ' ' + d + '. ' + mm + '.', sob: wd === 6, praznik: jePraznik(iso) });
    }
    return out;
  }
  function urListHtml(z, mesec) {
    var vrstice = urDnevi(mesec).map(function (d) {
      return '<tr class="' + (d.sob ? 'sob' : '') + (d.praznik ? ' praz' : '') + '"><td class="ur-dan">' + d.oznaka + (d.praznik ? '<span class="ur-praz">praznik</span>' : '') + '</td><td></td><td></td><td></td></tr>';
    }).join('');
    return '<section>' +
      '<div class="sc-box sc-num"><span>Evidenca delovnega časa</span><span class="sc-obd">' + escape_(_mesecLabel(mesec)) + '</span></div>' +
      dokNarocnik(z.ime || '', [], '', false, 'Zaposleni') +
      '<table class="sc-table ur-tbl"><thead><tr><th class="l">Dan</th><th>Prihod</th><th>Odhod</th><th>Podpis</th></tr></thead><tbody>' + vrstice + '</tbody></table>' +
      '</section>';
  }
  // PDF: enaka postavitev kot predogled (glava, naslov, ime, mreža za ročni vpis).
  function urPdfStran(doc, z, mesec) {
    var M = DPDF.M, R = doc.W - M, y = dpdfGlava(doc);
    y = dpdfNaslovOkvir(doc, y, 'Evidenca delovnega časa', _mesecLabel(mesec));
    y = dpdfNarocnik(doc, y, z.ime || '', '', [], false, 'Zaposleni') + 6 * PT;
    var W = R - M, kol = [M, M + W * 0.24, M + W * 0.41, M + W * 0.58, R];   // Dan | Prihod | Odhod | Podpis
    var st = [{ t: 'Dan', x: M + 8 * PT }, { t: 'Prihod', x: (kol[1] + kol[2]) / 2, align: 'center' }, { t: 'Odhod', x: (kol[2] + kol[3]) / 2, align: 'center' }, { t: 'Podpis', x: (kol[3] + kol[4]) / 2, align: 'center' }];
    y = dpdfTabGlava(doc, y, st);
    var dni = urDnevi(mesec), vrsta = 7.2 * 72 / 25.4, top = y, SIVA = [207 / 255, 207 / 255, 207 / 255];
    dni.forEach(function (d) {
      if (d.praznik) doc.rect(M, y, W, vrsta, { fill: [246 / 255, 246 / 255, 246 / 255] });
      var o = dpdfOsnova(y, 10 * PT, vrsta);
      var wd = doc.text(M + 8 * PT, o, d.oznaka, { size: 10 * PT, weight: 600, color: d.sob ? DPDF.SIVA : DPDF.INK });
      if (d.praznik) doc.text(M + 8 * PT + wd + 6 * PT, o, 'praznik', { size: 8.5 * PT, weight: 600, color: DPDF.POZOR });
      y += vrsta;
      doc.line(M, y, R, y, { width: 0.75 * PT, color: SIVA });
    });
    [kol[1], kol[2], kol[3]].forEach(function (cx) { doc.line(cx, top, cx, y, { width: 0.75 * PT, color: SIVA }); });
    doc.line(M, top, M, y, { width: 0.75 * PT, color: SIVA }); doc.line(R, top, R, y, { width: 0.75 * PT, color: SIVA });
  }
  async function urPdfPrenesi(osebe, mesec) {
    if (!(await pdfPripravljen())) return;
    var doc = new PDFDoc();
    osebe.forEach(function (z) { doc.addPage(); urPdfStran(doc, z, mesec); });
    pdfIzhod(doc, 'listi_ure_' + mesec + '.pdf');
  }
  // Okno: mesec + zaposleni (aktivni izbrani) → predogled (Natisni / Shrani kot PDF).
  function urListiModal(samo) {
    var zap = (ZAPOSLENI || []).filter(function (z) { return z.active || z.id === samo; }).sort(function (a, b) { return (b.id === samo) - (a.id === samo) || (a.ime || '').localeCompare(b.ime || '', 'sl', { sensitivity: 'base' }); });
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    var checks = zap.map(function (z) { return '<label class="fx-cli"><input type="checkbox" class="fx-org" value="' + escape_(z.id) + '"' + (!samo || z.id === samo ? ' checked' : '') + '><span>' + escape_(z.ime) + '</span></label>'; }).join('') || '<p class="u-sub">Ni aktivnih zaposlenih</p>';
    back.innerHTML = '<div class="sc-modal sc-modal-wide" role="dialog" aria-modal="true">' +
      '<h4>Listi za vpis ur</h4>' +
      '<div class="fx-dates"><label>Mesec' + mesecPolje('class="sc-modal-input ur-mesec"', (_prisDan || danes10()).slice(0, 7)) + '</label></div>' +
      '<label class="fx-cli fx-all"><input type="checkbox" class="fx-vse"' + (samo ? '' : ' checked') + '><span>Vsi zaposleni</span></label>' +
      '<div class="fx-cli-list">' + checks + '</div>' +
      '<div class="sc-modal-acts"><p class="ur-msg" data-msg></p><button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button><button type="button" class="sc-modal-btn primary" data-yes>Predogled</button></div>' +
      '</div>';
    var zapri = obrazecOkno(back);
    var mI = back.querySelector('.ur-mesec');
    var vse = back.querySelector('.fx-vse');
    var izb = function () { return Array.prototype.slice.call(back.querySelectorAll('.fx-org')); };
    vse.indeterminate = !!samo;
    vse.addEventListener('change', function () { izb().forEach(function (c) { c.checked = vse.checked; }); });
    back.querySelector('.fx-cli-list').addEventListener('change', function () { vse.checked = izb().every(function (c) { return c.checked; }); vse.indeterminate = !vse.checked && izb().some(function (c) { return c.checked; }); });
    var msg = back.querySelector('[data-msg]');
    back.querySelector('[data-yes]').addEventListener('click', function () {
      var mesec = mI.value;
      if (!/^\d{4}-\d{2}$/.test(mesec)) { napakaObr(msg, 'Izberi mesec.', mI); return; }
      var ids = izb().filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
      var osebe = zap.filter(function (z) { return ids.indexOf(z.id) >= 0; });
      back.querySelector('.obr-telo').addEventListener('change', function () { napakaObr(msg, ''); }, { once: true });
      if (!osebe.length) { napakaObr(msg, 'Izberi vsaj enega zaposlenega.'); return; }
      zapri();
      predogledDokument({
        naslov: 'Listi za vpis ur · ' + _mesecLabel(mesec),
        docHtml: dokHtml('Evidenca delovnega časa · ' + _mesecLabel(mesec), osebe.map(function (z) { return urListHtml(z, mesec); })),
        pdf: function () { return urPdfPrenesi(osebe, mesec); }
      });
    });
  }

  // »Odjavi« (zaposleni je pozabil tapniti odhod): isto okno za vnos ur, odprta izmena
  // dobi odhod = zdaj — ostane le še Shrani.
  function prisOdjavi(empId) {
    var l = prisZadnji(empId);
    if (!l || l.type !== 'in') { toast('Ta oseba ni prijavljena.'); return; }
    prisVnosUr(empId, danLocal(l.ts), { fokus: { odhod: true } });
  }
  var _prisTimer = null;
  // Samodejno osveževanje table "Trenutno prisotni" (brez ročnega refresha).
  function prisAuto() {
    var sec = document.getElementById('sec-prisotnost');
    if (!sec || sec.classList.contains('hidden')) return;      // ni odprto
    if (document.hidden) return;                                // zavihek v ozadju → ne obremenjuj baze
    if (_okno || document.querySelector('.sc-modal-back,.cs-open')) return;   // odprto okno, modal ali izbirnik → ne moti
    var ae = document.activeElement;                            // uporabnik nekaj tipka → ne moti
    if (ae && sec.contains(ae) && /INPUT|SELECT|TEXTAREA/.test(ae.tagName)) return;
    naloziPrisotnost(true).then(function () {
      if (!Array.isArray(ZAPOSLENI)) ZAPOSLENI = [];
      if (!Array.isArray(PRISDOG)) PRISDOG = [];
      prisRender();
    }).catch(function () {});
  }
  var PRIS_KOS = [];   // izbrisani v zadnjih 30 dneh
  async function prisKosNalozi() {
    if (JE_ZAPOSLENI() || !sme('prisotnost', 'w')) { PRIS_KOS = []; return; }
    try { var r = await sb.rpc('zaposleni_kos'); if (!r.error) PRIS_KOS = r.data || []; } catch (e) {}
  }
  function prisKosOdpri() {
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    back.innerHTML = '<div class="sc-modal" role="dialog" aria-modal="true"><h4>Nedavno izbrisani</h4><div class="mk-seznam">' + PRIS_KOS.map(function (k) {
      return '<div class="mk-vr"><div class="mk-st"><b>' + escape_(k.ime) + '</b><span>Izbrisano ' + escape_(kosDan(k.izbrisan_at)) + '</span></div><div class="mk-akc"><button type="button" class="cgrp-btn ghost" data-obnovi="' + escape_(k.id) + '">Obnovi</button></div></div>';
    }).join('') + '</div></div>';
    var zapri = obrazecOkno(back);
    back.querySelectorAll('[data-obnovi]').forEach(function (b) { b.addEventListener('click', async function () {
      b.disabled = true; b.classList.add('nalaga');
      var u = await sb.rpc('zaposleni_obnovi', { p_id: b.dataset.obnovi });
      if (u.error) { toast(napakaBesedilo(u.error)); b.disabled = false; b.classList.remove('nalaga'); return; }
      logDodaj('Prisotnost', 'Obnovljeno', 'Zaposleni »' + u.data + '«'); zapri(); await risiPrisotnost(); toast('Zaposleni je obnovljen');
    }); });
  }
  async function risiPrisotnost() {
    var box = $('prisList'); if (!box) return;
    if (!_prisDan) _prisDan = danes10();
    if (!JE_ZAPOSLENI()) prisZavihka(document.querySelector('#sec-prisotnost .head'));   // pred podatki, da vsebina pozneje ne skoči
    pokaziNalaganje(box);
    try {
      await Promise.all([naloziPrisotnost(), prisKosNalozi()]);
      if (!Array.isArray(ZAPOSLENI)) ZAPOSLENI = [];
      if (!Array.isArray(PRISDOG)) PRISDOG = [];
      prisRender();
      box.dataset.loaded = '1';
      if (!_prisTimer) {
        _prisTimer = setInterval(prisAuto, 12000);
        document.addEventListener('visibilitychange', function () { if (!document.hidden) prisAuto(); });   // ob vrnitvi takoj sveže
      }
    } catch (e) {
      if (!box.dataset.loaded) napakaZnova(box, e, function () { box.innerHTML = NALAGANJE; risiPrisotnost(); });
    }
  }
  function prisZavihka(gl) {
    var vr = gl.querySelector('.sk-vrsta'); if (!vr) { vr = document.createElement('div'); vr.className = 'sk-vrsta'; gl.appendChild(vr); }
    if (vr.dataset.blok === _prisBlok) return;
    vr.dataset.blok = _prisBlok;
    vr.innerHTML = '<div class="pris-tabs sk-tabs" role="tablist">' + [['zaposleni', 'Zaposleni'], ['evidenca', 'Evidenca']].map(function (x) {
      return '<button type="button" role="tab" class="pris-tab' + (x[0] === _prisBlok ? ' on' : '') + '" aria-selected="' + (x[0] === _prisBlok) + '" data-prisblok="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';
    vr.querySelectorAll('[data-prisblok]').forEach(function (b) { b.addEventListener('click', function () { if (_prisBlok === b.dataset.prisblok) return; _prisBlok = b.dataset.prisblok; window.scrollTo(0, 0); if (ZAPOSLENI && PRISDOG) prisRender(); else prisZavihka(gl); }); });
  }
  // Ponovni izris obdrži fokus tipkovnice: isti element poišče po id-ju ali podatkovnih oznakah, sicer po mestu
  // Prazen datum ali ura: Safari na Macu v praznem polju kaže današnji datum, kot bi bil vpisan → razred .prazno (portal.css)
  function praznoPolje(e) { e.classList.toggle('prazno', !e.value && !datumSlab(e)); }
  ['input', 'change'].forEach(function (v) { document.addEventListener(v, function (e) { if (e.target && /^(date|time)$/.test(e.target.type)) praznoPolje(e.target); }); });
  // Datum s tipkovnico. Brskalnik javi cel datum že po prvi števki, »26« prebere kot leto 0026, nevpisano leto pa pusti tako, kot je bilo v polju:
  // »31 12« bi bil januarja december novega leta. Kdor leta ne vpiše, misli najbližji tak dan. Leto, ki ga vpiše ali nastavi s puščico, in dan iz koledarja veljata.
  // p._dat = vpis od prihoda v polje ali izbire v koledarju do izhoda: bil in leto na začetku (v0 = bil ali danes), tip = pisano s tipkami, rocno = leto je vpisal človek
  var LIST_NAPREJ = 7;   // spremni list je mogoče pripraviti do teden dni vnaprej
  var DATUM_PARI = [['#arhivOd', '#arhivDo'], ['#fakOd', '#fakDo'], ['.fx-od', '.fx-do'], ['[data-zacetek]', '[data-konec]']];
  function jeDatum(p) { return !!p && /^(date|month)$/.test(p.type) && !!p.matches; }
  function datumSlab(p) { return !p.value && !!p.validity && p.validity.badInput; }   // nedokončan ali neobstoječ (31. 11.)
  function datumSeja(p) {
    if (p._dat && (!p._dat.koncano || datumSlab(p))) p._dat.koncano = false;   // nedokončan datum: vpis se nadaljuje
    else p._dat = { bil: p.value, v0: p.value || danes10(), leto: p.value.slice(0, 4) };
    return p._dat;
  }
  function datumNastavi(p, v) { if (p._dat) p._dat.leto = v.slice(0, 4); if (!v && datumSlab(p)) p.value = danes10().slice(0, p.type === 'month' ? 7 : 10); p.value = v; praznoPolje(p); }   // Safari 31. 11. pobriše le prek veljavnega datuma
  function datumJavi(p) { p._lastno = true; ['input', 'change'].forEach(function (d) { p.dispatchEvent(new Event(d, { bubbles: true })); }); p._lastno = false; }
  function datumPar(p, i) {   // drugo polje obdobja: 0 = »od« tega »do«, 1 = »do« tega »od«
    var par = DATUM_PARI.filter(function (x) { return p.matches(x[1 - i]); })[0];
    return par ? (p.closest('.ur-form,.sc-modal') || document).querySelector(par[i]) : null;
  }
  function datumLeto(p) {
    var v = p.value, s = p._dat, danes = danes10(); if (/^00[2-9]\d-/.test(v)) return '20' + v.slice(2);
    if (!s || !s.tip || s.rocno || !/^20\d\d-/.test(v) || /-02-29$/.test(v)) return v;
    var leto = function (x, n) { return +x.slice(0, 4) + n + v.slice(4); }, dan = function (x) { return (x + '-01').slice(0, 10); };
    var od = datumPar(p, 0), v0 = dan(s.v0), min = '', max = '9', trdo = false, x;
    if (od && od.value) {
      var voznja = p.matches('[data-konec]'), redna = p.matches('[data-redna]'), y;
      if (!p._odNov && s.bil >= od.value && v >= od.value && (voznja || v.slice(0, 7) === s.bil.slice(0, 7) || v <= vuDanPlus(danes, 31))) return v;   // popravek že izbranega konca: leto ostane
      x = leto(od.value, 0); if (x < od.value) x = leto(od.value, 1);   // sicer prvi tak dan po začetku
      y = leto(x, -1);
      if (/-12-31$/.test(x) && !(redna && y >= vuDanPlus(danes, -1))) return x;   // do konca leta
      if (redna ? y >= vuDanPlus(danes, -31) : (voznja ? y >= danes : x > vuDanPlus(danes, 31)) && vuDanPlus(y, 62) >= od.value) return y;   // tik pred začetkom: redna vožnja se konča že prej, drugje sporočilo
      return voznja || x <= vuDanPlus(danes, 183) ? x : v;
    }
    if (p.matches('[data-datum]') && v0 > vuDanPlus(danes, LIST_NAPREJ)) v0 = danes;   // zavrnjen datum v prihodnosti ni izhodišče
    // trdo: dan zunaj mej nima pomena (vožnja za nazaj, pregled za naprej), zato velja sosednje leto, tudi če ni najbližje
    if (p.matches('[data-zacetek]')) { trdo = true; min = [vuDanPlus(danes, -31), vuDanPlus(v0, -31)].sort()[0]; }
    else if (datumPar(p, 1) || p.matches('.vu-dan-in,#prisDatum,#prisDatumMoj,#ucDonutMesec')) { trdo = p.type === 'month' || !!datumPar(p, 1); max = danes; }
    var sme = function (y) { return dan(y) >= min && dan(y) <= max; };
    var blizje = function (y, t) { return Math.abs(new Date(dan(y)) - new Date(t)) < Math.abs(new Date(dan(v)) - new Date(t)); };
    for (var n = -1; n < 2; n += 2) { x = leto(v, n); if (sme(x) && ((blizje(x, danes) && blizje(x, v0)) || (trdo && !sme(v)))) return x; }
    return v;
  }
  function datumPopravi(p) { var v = datumLeto(p); if (v === p.value) return false; datumNastavi(p, v); datumJavi(p); return true; }
  function datumZaPar(p) {   // človek je spremenil p: »do« brez vpisanega leta se ravna po novem »od«
    var d = datumPar(p, 1); p._odNov = false; if (!d) return;
    d._odNov = true; if (d._dat && d._dat.tip && !d._dat.rocno) datumPopravi(d);
  }
  document.addEventListener('focus', function (e) { if (jeDatum(e.target)) datumSeja(e.target); }, true);
  document.addEventListener('pointerdown', function (e) { if (jeDatum(e.target) && e.target._dat) e.target._dat.tipka = false; }, true);
  document.addEventListener('keydown', function (e) {
    var p = e.target; if (!jeDatum(p)) return;
    var s = datumSeja(p); s.tipka = /^([\p{L}\d]|ArrowUp|ArrowDown|Backspace|Delete)$/u.test(e.key) && !e.metaKey && !e.ctrlKey; if (s.tipka) s.tip = true;
    if (e.key === 'Enter') datumPopravi(p);
    else if (s.tipka && /^\d$/.test(e.key) && p.type === 'date' && !p.value && !datumSlab(p)) { datumNastavi(p, danes10()); s.dopolnjen = true; }   // prazno polje: česar človek ne vpiše, je današnje
  }, true);
  document.addEventListener('input', function (e) {
    var p = e.target, s = jeDatum(p) && !p._lastno && p._dat; if (!s || s.koncano) return;
    if (!s.tipka) { p._dat = null; datumSeja(p); return; }   // izbira v koledarju
    if (p.value && p.value.slice(0, 4) !== s.leto) s.rocno = true;
    s.zTipko = true; s.tipka = s.dopolnjen = false;
  }, true);
  document.addEventListener('blur', function (e) {
    var p = e.target, s = jeDatum(p) && p._dat; if (!s || s.koncano || p === document.activeElement) return;   // fokus ostane v polju: drugo okno računalnika
    if (!datumPopravi(p) && s.dopolnjen) datumJavi(p);
    s.koncano = true; if (p.value !== s.bil) datumZaPar(p);
  }, true);
  document.addEventListener('change', function (e) { var p = e.target; if (jeDatum(p) && !(p._dat && !p._dat.koncano && p._dat.zTipko)) datumZaPar(p); });
  // Datum ob shranjevanju; naprej = koliko dni sme biti v prihodnosti (brez podatka ni meje)
  function datumNapaka(p, naprej) {
    datumPopravi(p); var v = p.value;
    return datumSlab(p) || (v && !/^20[2-9]\d-/.test(v)) ? 'Neveljaven datum.' : !v ? 'Vpiši datum.' : naprej != null && v > vuDanPlus(danes10(), naprej) ? 'Datum je v prihodnosti.' : '';
  }
  // Datum, ki premakne prikaz: velja 0,7 s po zadnji tipki, ob Enter in ob izhodu iz polja, izbira v koledarju takoj.
  // ob(vrednost, konec): konec = človek je polje zapustil, potrdil ali izbral dan; ob vrne false, če datuma (še) ne more prikazati
  function datumVnos(polje, ob) {
    if (polje._ob) { polje._ob = ob; return; }   // polje je ostalo pri ponovnem izrisu (izrisOkoli)
    polje._ob = ob;
    var ura = null, tipkano = 0, zunaj = polje !== document.activeElement, velja = polje.value;
    var oddaj = function (konec) {
      clearTimeout(ura); ura = null; if (!polje.isConnected) return;
      if (datumSlab(polje) || (polje.value && !/^20[2-9]\d-/.test(polje.value))) {   // »31 11«, »31 12 2«, »2526«
        if (konec) { polje._caka = false; datumNastavi(polje, velja); toast('Neveljaven datum'); }
        return;
      }
      var v = datumLeto(polje); if (v !== polje.value) datumNastavi(polje, v);
      polje._caka = false; if (polje._ob(v, konec) === false) polje._caka = true; else velja = polje.value;
    };
    var pocakaj = function () { clearTimeout(ura); polje._caka = true; ura = setTimeout(function () { oddaj(false); }, 700); };
    var pravkar = function () { return !zunaj && Date.now() - tipkano < 700; };
    polje.addEventListener('focus', function () { if (zunaj) { zunaj = false; velja = polje.value; } });
    polje.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { if (polje._caka) { e.preventDefault(); e.stopPropagation(); oddaj(true); } }
      else if (/^([\p{L}\d]|Backspace|Delete|Arrow.*)$/u.test(e.key)) { tipkano = Date.now(); if (ura || (polje._dat && polje._dat.dopolnjen)) pocakaj(); }
    });
    polje.addEventListener('input', function () { if (pravkar()) pocakaj(); });   // Safari med tipkanjem javi le input
    polje.addEventListener('change', function () { if (pravkar()) pocakaj(); else oddaj(true); });
    polje.addEventListener('blur', function () { if (polje === document.activeElement) return; zunaj = true; if (polje._caka) oddaj(true); });
  }
  // Klik, s katerim človek zapusti polje, velja: izris, ki bi zamenjal gumb pod miško, počaka nanj
  var _miska = false, _poKliku = [], _poKlikuT = null;
  function poKlikuZdaj() { clearTimeout(_poKlikuT); _miska = false; _poKliku.splice(0).forEach(function (f) { f(); }); }
  function poKliku(f) { if (!_miska) { f(); return; } _poKliku.push(f); clearTimeout(_poKlikuT); _poKlikuT = setTimeout(poKlikuZdaj, 800); }
  document.addEventListener('pointerdown', function (e) { _miska = e.pointerType === 'mouse'; }, true);
  ['pointerup', 'pointercancel'].forEach(function (v) { document.addEventListener(v, function () { if (_miska) setTimeout(poKlikuZdaj, 0); }, true); });
  // Ponovni izris, med katerim človek tipka v polje: polje ostane v strani, zamenja se vse okoli njega (nov element bi fokus z meseca vrnil na dan)
  function izrisOkoli(box, html, polje) {
    var t = document.createElement('div'), n; t.innerHTML = html;
    n = polje && polje === document.activeElement && polje._dat && polje._dat.tip && box.contains(polje) && t.querySelector('#' + polje.id);
    if (!n || n.type !== polje.type) { box.innerHTML = html; return; }
    for (var p = polje; p !== box; p = p.parentNode, n = n.parentNode) {
      [].slice.call(p.parentNode.childNodes).forEach(function (x) { if (x !== p) x.remove(); });
      while (n.previousSibling) p.parentNode.insertBefore(n.previousSibling, p.parentNode.firstChild);
      while (n.nextSibling) p.parentNode.appendChild(n.nextSibling);
    }
  }
  function fokusOhrani(box) {
    var a = document.activeElement, vsi = 'button,a[href],[tabindex],input,select,textarea';
    if (!a || a === document.body || !box.contains(a) || (/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && matchMedia('(pointer:coarse)').matches)) return function () {};
    var ozn = [].filter.call(a.attributes, function (x) { return /^data-/.test(x.name); }).map(function (x) { return '[' + x.name + '="' + CSS.escape(x.value) + '"]'; }).join('');
    var sel = a.id ? '#' + CSS.escape(a.id) : ozn ? a.tagName.toLowerCase() + ozn : '', st = box.querySelectorAll(vsi), mesto = [].indexOf.call(st, a), n = st.length;
    return function () {
      if (box.contains(document.activeElement)) return;
      var z = box.querySelectorAll(vsi), b = sel ? box.querySelector(sel) : z.length === n ? z[mesto] : null;
      if (b) b.focus({ preventScroll: true });
    };
  }
  function prisRender() {
    var box = $('prisList'); if (!box) return;
    var fokus = fokusOhrani(box);
    var _sy = window.scrollY, gl = document.querySelector('#sec-prisotnost .head');
    // Zaposleni vidi SAMO svoje ure (oseben pregled, brez ostalih).
    if (JE_ZAPOSLENI()) { var _vr = gl.querySelector('.sk-vrsta'); if (_vr) _vr.remove(); prisRenderMoje(box, _sy); return; }
    prisZavihka(gl);
    var aktivni = (ZAPOSLENI || []).filter(function (z) { return z.active; });
    // ── Blok 1: zaposleni (trenutno stanje + upravljanje) ──
    // Ena kartica namesto »Trenutno prisotni« + »Zaposleni«: vsak zaposleni je okvirček
    // (Seznam ali Mreža po nastavitvi Pogled), klik odpre okno s stanjem in dejanji.
    var danesD = danes10();
    var zapUrejeni = (ZAPOSLENI || []).slice().sort(function (a, b) { return (b.active ? 1 : 0) - (a.active ? 1 : 0); });   // aktivni najprej; sicer vrstni red ostane
    var prisotnihN = 0;
    var zapMreza = pogledPref() === 'grid';
    // Barva vsakega zaposlenega: povezan z računom ima barvo osebe iz Uporabnikov (in je nima nihče drug),
    // ostali dobijo preostale — barva se ne zamenja, ko se spremeni kdo drug.
    var zapBarve = {}, zasedene = {}, barveR = barveOseb(PRIS_UPO);
    zapUrejeni.forEach(function (z) { var b = z.profile_id && barveR[z.profile_id]; if (b) { zapBarve[z.id] = b; zasedene[b[0]] = 1; } });
    Object.assign(zapBarve, barveOseb(zapUrejeni.filter(function (z) { return !zapBarve[z.id]; }), zasedene));
    var mesto = function (z) { var l = z.active && prisZadnji(z.id); return !z.active ? 3 : !l || l.type !== 'in' ? 2 : !izmenaTece(l) ? 0 : 1; };   // manjka odhod, prisotni, odsotni, neaktivni
    var zapKartice = zapUrejeni.map(function (z, i) { return [mesto(z), i, z]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (x) {
      var z = x[2];
      var l = prisZadnji(z.id); var notri = !!(z.active && l && l.type === 'in');
      // prihod, ki ga odhod ne more več zaključiti: ni »prisoten«, ampak pozabljena odjava
      var brezOdhoda = notri && !izmenaTece(l);
      var odhodTxt = brezOdhoda ? 'ni odhoda · ' + datum(isoLokalno(slo(l.ts))).replace(/ \d{4}$/, '') + ' ' + uraMin(l.ts) : '';
      if (notri && !brezOdhoda) prisotnihN++;
      var upo = z.profile_id ? PRIS_UPO_MAP[z.profile_id] : null;
      var upoLbl = upo ? (upo.email || upo.full_name || 'povezan') : '';
      var dan = prisPari(z.id, danesD);
      var danUre = dan.sek + dan.tece >= 60 ? trajanjeH(dan.sek + dan.tece) : '';
      var intervali = dan.pari.map(function (p) { return uraMin(p[0].ts) + '–' + uraMin(p[1].ts); });
      var znak = !z.active ? 'Neaktiven' : (brezOdhoda ? '<span class="pz-st warn">' + odhodTxt.replace(/^n/, 'N') + '</span>' : notri ? '<span class="pz-st in">Na delu od ' + uraMin(l.ts) + '</span>' : 'Ni na delu');
      var pod = upoLbl || (z.ima_kartico ? 'kartica dodeljena' : 'brez kartice');
      var det = '<dl class="pris-zap-dl">' +
          '<dt>Stanje</dt><dd>' + znak + (notri ? ' <button type="button" class="cgrp-btn ghost pris-odjavi" data-odjavi="' + z.id + '">' + (brezOdhoda ? 'Vpiši odhod' : 'Odjavi') + '</button>' : '') + '</dd>' +
          (dan.pari.length ? '<dt>Danes</dt><dd><span>' + escape_(intervali.join(', ')) + (danUre ? ' · <b>' + danUre + '</b>' : '') + '</span></dd>' : '') +
          '<dt>Uporabnik</dt><dd>' + (upoLbl ? '<span>' + escape_(upoLbl) + '</span>' : '<span class="nic">Ni povezan</span>') + ' <button type="button" class="cgrp-btn ghost pris-odjavi" data-uporabnik="' + z.id + '" aria-label="' + (z.profile_id ? 'Spremeni uporabnika' : 'Poveži uporabnika') + '">' + (z.profile_id ? 'Spremeni' : 'Poveži') + '</button></dd>' +
          '<dt>Kartica</dt><dd>' + (z.ima_kartico ? 'Dodeljena' : '<span class="nic">Ni dodeljena</span>') + '</dd>' +
        '</dl>' +
        '<div class="u-acts">' +
          '<button type="button" class="ur-save" data-vnosur="' + z.id + '">Vnesi ure</button>' +
          '<button type="button" data-uredi="' + z.id + '">Preimenuj</button>' +
          '<button type="button" data-aktiv="' + z.id + '" data-v="' + (z.active ? '0' : '1') + '">' + (z.active ? 'Deaktiviraj' : 'Aktiviraj') + '</button>' +
          '<button type="button" class="danger" data-izbrisi="' + z.id + '">Izbriši</button>' +
        '</div>';
      // Mreža: naslovnica z imenom (barva osebe), stanje je na njej pod imenom (prisoten močneje, odsoten zbledelo); opravljene ure danes le, če so
      var barva = zapBarve[z.id];
      if (zapMreza) {
        var stanje = !z.active ? 'Neaktiven' : brezOdhoda ? 'Ni odhoda · ' + odhodTxt.replace(/^ni odhoda · /, '') : notri ? 'Na delu od ' + uraMin(l.ts) : 'Ni na delu';
        var ureTxt = (danUre && !brezOdhoda && z.active) ? 'Danes ' + danUre : '';   // opravljene ure danes: svoja vrstica na naslovnici
        return '<div class="lcell pz-cell' + (z.active ? '' : ' pris-neakt') + '"><button class="row pz" type="button" data-zid="' + z.id + '" aria-haspopup="dialog" title="' + escape_(pod) + '" style="' + naslovnica(barva, z.id) + '">' +
          '<span><span class="row-name"><span class="row-nm">' + escape_(z.ime) + '</span><span class="pz-cov-st' + (notri ? ' notri' : '') + '">' + escape_(stanje) + '</span>' + (ureTxt ? '<span class="pz-cov-ure">' + escape_(ureTxt) + '</span>' : '') + '</span></span>' +
          '<span class="chev" aria-hidden="true">›</span></button>' +
          '<div class="arts pris-zap-det">' + det + '</div></div>';
      }
      // ENA vrstica na zaposlenega: ime · stanje · ure danes (prej tri: ime, kartica, značka —
      // do mesečne evidence je bilo treba dolgo drseti). Kartica in uporabnik sta v oknu.
      var stKr = !z.active ? '<span class="pz-st off">Neaktiven</span>' : (brezOdhoda ? '<span class="pz-st warn">' + odhodTxt.replace(/^n/, 'N') + '</span>' : notri ? '<span class="pz-st in">Na delu od ' + uraMin(l.ts) + '</span>' : '<span class="pz-st">Ni na delu</span>');
      return '<div class="pz-cell' + (z.active ? '' : ' pris-neakt') + '"><button class="row pz" type="button" data-zid="' + z.id + '" aria-haspopup="dialog" title="' + escape_(pod) + '" style="' + naslovnica(barva, z.id) + '">' +
        '<span class="pz-ime"><span class="row-name"><span class="row-nm">' + escape_(z.ime) + '</span></span>' + stKr + '</span>' +
        '<span class="num pris-zap-ure">' + (danUre && !brezOdhoda ? 'Danes ' + danUre : '') + '</span><span class="chev" aria-hidden="true">›</span></button>' +
        '<div class="arts pris-zap-det">' + det + '</div></div>';
    }).join('');
    var aktivnihN = aktivni.length;
    var blok1 = '<div class="pris-zap-card">' + (aktivnihN ? '<div class="str-stolpci"><span>' + prisotnihN + ' / ' + aktivnihN + ' na delu</span></div>' : '') +
      (zapKartice ? '<div class="pris-zap ' + (zapMreza ? 'rows pz-mreza' : 'pz-seznam') + '">' + zapKartice + '</div>' : '<div class="empty"><h3>Še ni zaposlenih</h3></div>') +
      (PRIS_KOS.length ? '<p class="arh-kos-pov"><button type="button" class="link-btn" data-priskos>Nedavno izbrisani</button></p>' : '') + '</div>';

    // ── Blok 2: evidenca (dan/mesec/oseba) ──
    var mesecni = (_prisView === 'mesec' || _prisView === 'oseba');
    var kljuc = mesecni ? _prisDan.slice(0, 7) : _prisDan;
    var telo, nepotrjeni = [];
    var zberi = function (pari) { pari.forEach(function (p) { if (!(p[0].potrjeno && p[1].potrjeno)) nepotrjeni.push(p); }); };
    if (_prisView === 'oseba') {
      var mk = _prisDan.slice(0, 7);
      var zsel = (ZAPOSLENI || []).find(function (z) { return z.id === _prisOseba; }) || aktivni[0] || (ZAPOSLENI || [])[0] || null;
      if (zsel) _prisOseba = zsel.id;
      var opts = (ZAPOSLENI || []).map(function (z) {
        return '<option value="' + z.id + '"' + (zsel && z.id === zsel.id ? ' selected' : '') + '>' + escape_(z.ime) + (z.active ? '' : ' (neaktiven)') + '</option>';
      }).join('');
      var oRows = '', oTot = 0, oDni = 0;
      if (zsel) {
        var nDni = dniVMesecu(mk);
        for (var di = 1; di <= nDni; di++) {
          var dayISO = mk + '-' + ('0' + di).slice(-2);
          var wd = new Date(dayISO + 'T00:00:00').getDay();
          var c = prisChipiDan(zsel.id, dayISO); oTot += c.sek; if (c.sek) oDni++; zberi(c.pari);
          oRows += '<tr' + (wd === 0 || wd === 6 ? ' class="pris-vikend"' : '') + '>' +
            '<td class="pris-dan-c">' + DNEVI_KR[wd] + ' ' + di + '.</td>' +
            '<td class="pris-pairs">' + c.html + '</td>' +
            '<td class="pris-ure">' + (c.sek ? trajanjeH(c.sek) : '') + '</td>' +
            '<td class="pris-act"><button type="button" class="cgrp-btn ghost" data-rocniday="' + zsel.id + '|' + dayISO + '" title="Vnesi ure" aria-label="Vnesi ure ' + di + '. ' + (+mk.slice(5, 7)) + '.">' + IKO_T_PLUS + '</button></td></tr>';
        }
      }
      telo = '<div class="pris-oseba-sel"><select id="prisOsebaSel" class="sc-modal-input" aria-label="Zaposleni">' + (opts || '') + '</select>' + (oTot ? '<p><b>' + trajanjeH(oTot) + '</b>' + sklonDni(oDni) + '</p>' : '') + '</div>' +
        '<div class="pris-scroll"><table class="pris-tbl pris-tbl-oseba"><thead><tr><th>Dan</th><th>Prihod–odhod</th><th class="d">Ure</th><th></th></tr></thead><tbody>' +
        (oRows || '<tr><td colspan="4" class="uc-prazno">Še ni zaposlenih</td></tr>') + '</tbody></table></div>';
    } else if (_prisView === 'mesec') {
      var mSek = 0, mDni = 0;
      var mVrst = prisOsebeZaEvidenco(kljuc).map(function (z) {
        var pov = prisPovzetek(z.id, kljuc);
        mSek += pov.sekZdaj; mDni += pov.dniZdaj; zberi(pov.pari);
        return '<tr data-oseba="' + z.id + '" tabindex="0"><td>' + escape_(z.ime) + (z.active ? '' : ' <span class="u-sub">(neaktiven)</span>') + brezHtml(pov) + '</td><td class="pris-ure">' + (pov.dniZdaj || '') + '</td><td class="pris-ure">' + (pov.sekZdaj ? trajanjeH(pov.sekZdaj) : '') + '</td></tr>';
      }).join('');
      telo = '<div class="pris-scroll"><table class="pris-tbl pris-tbl-mesec"><thead><tr><th>Zaposleni</th><th class="d">Dni</th><th class="d">Ure</th></tr></thead><tbody>' +
        (mVrst || '<tr><td colspan="3" class="uc-prazno">Še ni zaposlenih</td></tr>') + '</tbody>' +
        (mVrst ? '<tfoot><tr><td>Skupaj</td><td class="pris-ure">' + mDni + '</td><td class="pris-ure">' + (mSek ? trajanjeH(mSek) : '') + '</td></tr></tfoot>' : '') +
        '</table></div>';
    } else {
      var dSek = 0;
      var dVrst = prisOsebeZaEvidenco(kljuc).map(function (z) {
        var c = prisChipiDan(z.id, kljuc);
        dSek += c.sek; zberi(c.pari);
        return '<tr><td>' + escape_(z.ime) + (z.active ? '' : ' <span class="u-sub">(neaktiven)</span>') + '</td><td class="pris-pairs">' + c.html + '</td><td class="pris-ure">' + (c.sek ? trajanjeH(c.sek) : '') + '</td>' +
          '<td class="pris-act"><button type="button" class="cgrp-btn ghost" data-rocni="' + z.id + '" title="Vnesi ure" aria-label="Vnesi ure ' + escape_(z.ime) + '">' + IKO_T_PLUS + '</button></td></tr>';
      }).join('');
      telo = '<div class="pris-scroll"><table class="pris-tbl pris-tbl-dan"><thead><tr><th>Zaposleni</th><th>Prihod–odhod</th><th class="d">Ure</th><th></th></tr></thead><tbody>' +
        (dVrst || '<tr><td colspan="4" class="uc-prazno">Še ni zaposlenih</td></tr>') + '</tbody>' +
        (dVrst ? '<tfoot><tr><td>Skupaj</td><td></td><td class="pris-ure">' + (dSek ? trajanjeH(dSek) : '') + '</td><td></td></tr></tfoot>' : '') +
        '</table></div>';
    }
    { var caka = prisCaka(); if (caka) { telo = caka; nepotrjeni = []; } }
    var blok2 = '<div class="pris-card pris-evid"><div class="pris-barvrsta">' +
        '<div class="pris-datum">' +
          '<button type="button" class="pris-nav" data-nav="-1" aria-label="Prejšnji"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg></button>' +
          (mesecni ? mesecPolje('id="prisDatum" aria-label="Mesec"', _prisDan.slice(0, 7)) : '<input type="date" id="prisDatum" aria-label="Datum" value="' + _prisDan + '">') +
          '<button type="button" class="pris-nav" data-nav="1" aria-label="Naslednji"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>' +
          ((mesecni ? (_prisDan.slice(0, 7) === danes10().slice(0, 7)) : (_prisDan === danes10())) ? '' : '<button type="button" class="dat-danes" id="prisDanes" title="Nazaj na danes">Danes</button>') +
        '</div>' +
        '<span class="pris-tabs"><button type="button" class="pris-tab' + (_prisView === 'dan' ? ' on' : '') + '" data-obd="dan">Dan</button>' +
        '<button type="button" class="pris-tab' + (_prisView === 'mesec' ? ' on' : '') + '" data-obd="mesec">Mesec</button>' +
        '<button type="button" class="pris-tab' + (_prisView === 'oseba' ? ' on' : '') + '" data-obd="oseba">Oseba</button></span>' +
      '</div>' +
      '<span class="pris-hbtns"><button type="button" class="cgrp-btn ghost pris-ure-listi" title="Natisni liste za vpis ur">' + IKO_TISK + 'Listi za vpis ur</button>' +
      '<button type="button" class="cgrp-btn ghost pris-izvoz">Izvozi ' + escape_(_mesecLabel(_prisDan.slice(0, 7))) + '</button></span>' +
      telo + (nepotrjeni.length && sme('prisotnost', 'w') ? '<div class="pris-noga"><button type="button" class="cgrp-btn pris-potrdi-vse">Potrdi vse</button></div>' : '') + '</div>';

    izrisOkoli(box, _prisBlok === 'evidenca' ? blok2 : blok1, $('prisDatum'));
    prisCakaVezi(box);

    var dat = $('prisDatum'); if (dat) datumVnos(dat, function (v) { v = v || danes10(); if (v.length === 7) v += '-01'; if (v === _prisDan) return; _prisDan = v; poKliku(prisObdobje); });
    { var pdn = $('prisDanes'); if (pdn) pdn.addEventListener('click', function () { _prisDan = danes10(); prisObdobje(); }); }
    box.querySelectorAll('[data-obd]').forEach(function (b) { b.addEventListener('click', function () { _prisView = b.dataset.obd; _prisMesec = (_prisView !== 'dan'); prisRender(); }); });
    box.querySelectorAll('[data-nav]').forEach(function (b) { b.addEventListener('click', function () { prisPremakni(parseInt(b.dataset.nav, 10)); }); });
    { var os = $('prisOsebaSel'); if (os) os.addEventListener('change', function () { _prisOseba = this.value; prisRender(); }); }
    box.querySelectorAll('[data-rocniday]').forEach(function (b) { b.addEventListener('click', function () { var p = String(b.dataset.rocniday).split('|'); prisRocni(p[0], p[1]); }); });
    { var pk = box.querySelector('[data-priskos]'); if (pk) pk.addEventListener('click', prisKosOdpri); }
    { var ib = box.querySelector('.pris-izvoz'); if (ib) ib.addEventListener('click', prisIzvoz); }
    { var ul = box.querySelector('.pris-ure-listi'); if (ul) ul.addEventListener('click', function () { urListiModal(_prisView === 'oseba' ? _prisOseba : null); }); }
    box.querySelectorAll('[data-odjavi]').forEach(function (b) { b.addEventListener('click', function () { prisOdjavi(b.dataset.odjavi); }); });
    box.querySelectorAll('[data-rocni]').forEach(function (b) { b.addEventListener('click', function () { prisRocni(b.dataset.rocni); }); });
    box.querySelectorAll('[data-vnosur]').forEach(function (b) { b.addEventListener('click', function () { prisVnosUr(b.dataset.vnosur, danes10()); }); });
    { var pv = box.querySelector('.pris-potrdi-vse'); if (pv) pv.addEventListener('click', function () { prisPotrdiVse(nepotrjeni); }); }
    box.querySelectorAll('[data-oseba]').forEach(function (v) {
      var odpri = function () { _prisOseba = v.dataset.oseba; _prisView = 'oseba'; _prisMesec = true; prisRender(); };
      v.addEventListener('click', odpri); v.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); odpri(); } });
    });
    box.querySelectorAll('[data-cpair]').forEach(function (cb) { cb.addEventListener('change', function (e) { e.stopPropagation(); prisPotrdiPar(cb.dataset.cpair, cb.checked); }); });
    box.querySelectorAll('[data-editpair]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); prisUrediPar(b.dataset.editpair); }); });
    box.querySelectorAll('[data-aktiv]').forEach(function (b) { b.addEventListener('click', function () { prisAktiv(b.dataset.aktiv, b.dataset.v === '1'); }); });
    box.querySelectorAll('[data-uredi]').forEach(function (b) { b.addEventListener('click', function () { prisPreimenuj(b.dataset.uredi); }); });
    box.querySelectorAll('[data-uporabnik]').forEach(function (b) { b.addEventListener('click', function () { prisPoveziUporabnika(b.dataset.uporabnik); }); });
    box.querySelectorAll('[data-izbrisi]').forEach(function (b) { b.addEventListener('click', function () { prisIzbrisi(b.dataset.izbrisi); }); });
    { var nz = $('prisNovBtn'); if (nz) nz.classList.toggle('hidden', !sme('prisotnost', 'w')); }
    box.querySelectorAll('.pris-zap .row[data-zid]').forEach(function (b) { b.addEventListener('click', function () { prisOdpriZap(b); }); });
    requestAnimationFrame(function () { window.scrollTo(0, _sy); });
    if (!_okno) fokus();
    oknoPoIzrisu();   // samodejna osvežitev (vsakih 12 s) in dejanja: okno dobi sveže stanje ali se zapre
  }
  function prisNajdiZap(id) { return document.querySelector('#prisList .pris-zap .row[data-zid="' + String(id).replace(/"/g, '\\"') + '"]'); }
  function prisOdpriZap(btn) {
    if (_okno) return;
    var id = btn.dataset.zid;
    oknoOdpri(btn, btn.nextElementSibling, function () { return prisNajdiZap(id); }, {
      ozko: true,
      osvezi: function (k) { return k.nextElementSibling; }
    });
  }
  // Oseben pregled ur za vlogo »Zaposleni«.
  function prisRenderMoje(box, _sy) {
    { var nz = $('prisNovBtn'); if (nz) nz.classList.add('hidden'); }
    var mk = _prisDan.slice(0, 7), moj = mojZaposleni(), zadnjiM = mk >= danes10().slice(0, 7);
    if (!moj) { box.innerHTML = '<div class="empty"><h3>Račun ni povezan z evidenco ur</h3></div>'; return; }
    var dnevi = mojiDnevi(moj.id, mk), sek = dnevi.reduce(function (s, d) { return s + d.sek; }, 0), caka = prisCaka();
    var puscica = function (d, ime, pot, off) { return '<button type="button" class="pris-nav" data-mnav="' + d + '" aria-label="' + ime + '"' + (off ? ' disabled' : '') + '><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="' + pot + '"/></svg></button>'; };
    box.innerHTML = '<div class="mu"><div class="pris-datum">' + puscica(-1, 'Prejšnji mesec', 'M15 6l-6 6 6 6') +
      mesecPolje('id="prisDatumMoj" aria-label="Mesec"', mk, danes10().slice(0, 7)) + puscica(1, 'Naslednji mesec', 'M9 6l6 6-6 6', zadnjiM) + '</div>' +
      (caka ? caka : dnevi.length ? '<p class="mu-skupaj"><b>' + trajanjeH(sek) + '</b><span>' + sklonDni(dneviZUrami(dnevi)) + '</span></p>' + mojiDneviHtml(dnevi) : '<div class="empty"><h3>V tem mesecu ni vpisov</h3></div>') + '</div>';
    prisCakaVezi(box);
    function skoci(delta) { var d = new Date(mk + '-01T00:00:00'); d.setMonth(d.getMonth() + delta); _prisDan = isoLokalno(d); prisObdobje(); }   // lokalni datum (toISOString je v UTC: 1. 11. → 31. 10.); prisObdobje naloži tudi starejše mesece
    datumVnos($('prisDatumMoj'), function (v) { if (v && v !== _prisDan.slice(0, 7)) { _prisDan = v + '-01'; poKliku(prisObdobje); } });
    box.querySelectorAll('[data-mnav]').forEach(function (b) { b.addEventListener('click', function () { skoci(parseInt(b.dataset.mnav, 10)); }); });
    requestAnimationFrame(function () { window.scrollTo(0, _sy); });
  }
  var _novZap = null;   // zadnji neuspeli poskus: isto ime še enkrat je isti človek (odgovor na prvi zapis se je lahko izgubil)
  function zapZaseden(ime, id) { return (ZAPOSLENI || []).some(function (z) { return z.id !== id && istoIme(z.ime, ime); }) ? 'Zaposleni s tem imenom že obstaja.' : ''; }
  async function prisDodajZap() {
    var ime = await vnesiModal({ naslov: 'Nov zaposleni', oznaka: 'Ime in priimek', privzeto: _novZap ? _novZap.ime : '', potrdi: 'Dodaj', preveri: function (v) { return imeManjka(v) || zapZaseden(v, _novZap && _novZap.id); } });
    if (ime === null) return;
    ime = imeCisto(ime);
    var org = prisOrg(); if (!org) { toast('Ni organizacije za zaposlenega.'); return; }
    if (!_novZap || _novZap.ime !== ime) _novZap = { ime: ime, id: novUuid() };
    var ins = await sb.from('employees').upsert({ id: _novZap.id, org_id: org, ime: ime, active: true }, { onConflict: 'id' });
    if (ins.error) { toast(napakaBesedilo(ins.error)); return; }
    _novZap = null; logDodaj('Prisotnost', 'Dodano', 'Zaposleni »' + ime + '«'); toast('Zaposleni je dodan'); await risiPrisotnost();
  }
  { const _nz = $('prisNovBtn'); if (_nz) _nz.addEventListener('click', prisDodajZap); }
  async function prisAktiv(empId, on) {
    var up = await sb.from('employees').update({ active: on }).eq('id', empId), z = (ZAPOSLENI || []).find(function (x) { return x.id === empId; });
    if (up.error) { toast(napakaBesedilo(up.error)); return; }
    logDodaj('Prisotnost', on ? 'Aktivirano' : 'Deaktivirano', 'Zaposleni »' + ((z || {}).ime || '') + '«');
    await risiPrisotnost();
  }
  async function prisPreimenuj(empId) {
    var z = (ZAPOSLENI || []).find(function (x) { return x.id === empId; }); if (!z) return;
    var novo = await vnesiModal({ naslov: 'Preimenuj zaposlenega', privzeto: z.ime, oznaka: 'Ime in priimek', potrdi: 'Shrani', preveri: function (v) { return imeManjka(v) || zapZaseden(v, empId); } });
    if (novo === null) return;
    novo = imeCisto(novo);
    var up = await sb.from('employees').update({ ime: novo }).eq('id', empId);
    if (up.error) { toast(napakaBesedilo(up.error)); return; }
    if (novo !== z.ime) logDodaj('Prisotnost', 'Preimenovano', 'Zaposleni »' + z.ime + '« → »' + novo + '«');
    toast('Ime je shranjeno'); await risiPrisotnost();
  }
  // Poveži zaposlenega (evidenca ur) z uporabnikom portala (e-pošta + geslo).
  function prisPoveziUporabnika(empId) {
    var z = (ZAPOSLENI || []).find(function (x) { return x.id === empId; }); if (!z) return;
    if (!PRIS_UPO || !PRIS_UPO.length) { toast('Ni uporabnikov portala za povezavo.'); return; }
    var opts = '<option value="">Brez povezave</option>' + PRIS_UPO.map(function (u) {
      var lbl = (u.full_name ? u.full_name + ' · ' : '') + (u.email || u.id);
      return '<option value="' + u.id + '"' + (z.profile_id === u.id ? ' selected' : '') + '>' + escape_(lbl) + '</option>';
    }).join('');
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    back.innerHTML = '<div class="sc-modal" role="dialog" aria-modal="true"><h4>Poveži z uporabnikom</h4><p class="obr-pod">' + escape_(z.ime) + '</p>' +
      '<label class="ur-f"><span>Uporabnik</span><select class="pu-sel">' + opts + '</select></label><p class="ur-msg" data-msg></p>' +
      '<div class="sc-modal-acts"><button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button><button type="button" class="sc-modal-btn primary" data-yes>Shrani</button></div></div>';
    var zapri = obrazecOkno(back), msg = back.querySelector('[data-msg]');
    back._koncaj = modalVaruj(back, zapri);
    back.querySelector('[data-yes]').addEventListener('click', async function () {
      var btn = this, val = back.querySelector('.pu-sel').value || null;
      if (val) { var ze = (ZAPOSLENI || []).find(function (x) { return x.profile_id === val && x.id !== empId; }); if (ze) { napakaObr(msg, 'Ta uporabnik je že povezan z zaposlenim ' + ze.ime + '.', back.querySelector('.pu-sel')); return; } }
      btn.disabled = true;
      var up = await sb.from('employees').update({ profile_id: val }).eq('id', empId);
      btn.disabled = false;
      if (up.error) { napakaObr(msg, napakaBesedilo(up.error)); return; }
      logDodaj('Prisotnost', 'Urejeno', 'Zaposleni »' + z.ime + '« ' + (val ? 'povezan z uporabnikom ' + ((PRIS_UPO_MAP[val] && PRIS_UPO_MAP[val].email) || '') : 'odvezan od uporabnika'));
      toast(val ? 'Uporabnik je povezan' : 'Povezava je odstranjena'); zapri(); await risiPrisotnost();
    });
  }
  async function prisIzbrisi(empId) {
    var z = (ZAPOSLENI || []).find(function (x) { return x.id === empId; }); if (!z) return;
    var ok = await potrdiModal({ naslov: 'Izbriši zaposlenega?', sporocilo: z.ime + ' · z vsemi urami', potrdi: 'Izbriši', nevarno: true });
    if (!ok) return;
    var del = await sb.rpc('zaposleni_izbrisi', { p_id: empId });
    if (del.error) { toast(napakaBesedilo(del.error)); return; }
    logDodaj('Prisotnost', 'Izbrisano', 'Zaposleni »' + z.ime + '«');
    if (_okno) oknoZapri();
    await risiPrisotnost();
    toast('Zaposleni je izbrisan', { besedilo: 'Razveljavi', ob: async function () {
      var u = await sb.rpc('zaposleni_obnovi', { p_id: empId });
      if (u.error) { toast(napakaBesedilo(u.error)); return; }
      logDodaj('Prisotnost', 'Obnovljeno', 'Zaposleni »' + z.ime + '«'); await risiPrisotnost();
    } });
  }
  // Kartice zaposlenim dodaja le skrbnik na C72 (aplikacija RFID → Kartica zaposlenega); portal pokaže, ali jo ima.
  // Potrdi/prekliči uro (par prihod–odhod). Označi obe (prihod + odhod).
  async function prisPotrdiPar(idsStr, on) {
    var ids = String(idsStr || '').split(',').filter(Boolean);
    if (!ids.length) return;
    var up = await sb.from('att_events').update({ potrjeno: on }).in('id', ids);
    if (up.error) { toast(napakaBesedilo(up.error)); prisRender(); return; }   // kljukica nazaj na zapisano
    ids.forEach(function (id) { var d = prisDogById(id); if (d) d.potrjeno = on; });
    prisRender();
  }
  // Vsi še nepotrjeni vpisi prikazanega dneva, meseca ali osebe (prej le vsaka izmena posebej)
  async function prisPotrdiVse(pari) {
    if (!pari.length) return;
    var n = pari.length, sklon = n % 100 === 1 ? 'vpis' : n % 100 === 2 ? 'vpisa' : (n % 100 === 3 || n % 100 === 4) ? 'vpise' : 'vpisov';
    var z = _prisView === 'oseba' && (ZAPOSLENI || []).find(function (x) { return x.id === _prisOseba; });
    var ok = await potrdiModal({ naslov: 'Potrdi ' + n + ' ' + sklon + ' ur?', sporocilo: (z ? z.ime + ' · ' : '') + (_prisView === 'dan' ? datum(_prisDan) : _mesecLabel(_prisDan.slice(0, 7))), potrdi: 'Potrdi' });
    if (!ok) return;
    var ids = []; pari.forEach(function (p) { ids.push(p[0].id, p[1].id); });
    for (var i = 0; i < ids.length; i += 100) {   // po 100: naslov zahteve ne sme biti predolg
      var del = ids.slice(i, i + 100), up = await sb.from('att_events').update({ potrjeno: true }).in('id', del);
      if (up.error) { toast(napakaBesedilo(up.error)); prisRender(); return; }
      del.forEach(function (id) { var d = prisDogById(id); if (d) d.potrjeno = true; });
    }
    prisRender(); toast('Ure so potrjene');
  }
  function hmLocal(ts) { var d = slo(ts); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function danLocal(ts) { return isoLokalno(slo(ts)); }
  function prisDogById(id) { return (PRISDOG || []).find(function (d) { return d.id === id; }); }
  // ══ VNOS UR — eno okno za vse ročne vpise ══
  // Prej so bila za isto opravilo tri različna okna (»+ ročno«, »Odjavi«, urejanje vpisa ✎).
  // Zdaj vse odpre to okno: izmene izbranega dne (obstoječe so že vpisane), ‹ › za prejšnji/
  // naslednji dan (ob premiku se spremembe shranijo — hitro prepisovanje lista z ur), ure se
  // tipkajo s številkami (730 → 07:30, 1530 → 15:30), »Zdaj« za odhod današnje izmene.
  // ── Izbirnik ure kot pri budilki: kolesi za uro in minute (pomik s prstom/kolescem, puščice, klik, tipkanje številk),
  // ob vsakem preskoku rahel tresljaj (Android: vibrate; iPhone: sistemski »haptic« stikala, kjer ga Safari dovoli).
  var VU_H = 40, _hapt = null;
  function haptika() {
    try { if (navigator.vibrate) { navigator.vibrate(5); return; } } catch (e) {}
    try {
      if (!_hapt) {
        _hapt = document.createElement('label'); _hapt.setAttribute('aria-hidden', 'true');
        _hapt.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;';
        var c = document.createElement('input'); c.type = 'checkbox'; c.setAttribute('switch', ''); c.tabIndex = -1;
        _hapt.appendChild(c); document.body.appendChild(_hapt);
      }
      _hapt.click();
    } catch (e) {}
  }
  function dvo(n) { return ('0' + n).slice(-2); }
  // Kolo kot pri budilki: vrti se v krogu (za 59 pride 00). Seznam je sedemkrat ponovljen; ko se kolo ustavi
  // zunaj srednje ponovitve, ga neopazno prestavimo nazaj na sredino (ista vrednost, isti videz).
  function vuKolo(n, val, ime, ob) {
    var K = 7, SRED = 3;
    var el = document.createElement('div'); el.className = 'vu-kolo'; el.tabIndex = 0;
    el.setAttribute('role', 'spinbutton'); el.setAttribute('aria-label', ime);
    el.setAttribute('aria-valuemin', '0'); el.setAttribute('aria-valuemax', String(n - 1));
    var html = '<div class="vu-kolo-pad"></div>';
    for (var k = 0; k < K; k++) for (var i = 0; i < n; i++) html += '<div class="vu-kolo-i" data-v="' + i + '"' + (k === SRED ? '' : ' aria-hidden="true"') + '>' + dvo(i) + '</div>';
    el.innerHTML = html + '<div class="vu-kolo-pad"></div>';
    var cur = -1, poz = -1, buf = '', bufT = null, mirT = null;
    function sredina(v) { return SRED * n + v; }
    function oznaci(p) {   // p = mesto v ponovljenem seznamu; vrne true, če se je spremenila vrednost
      if (p === poz) return false;
      var s0 = el.children[poz + 1]; if (s0) s0.classList.remove('on');
      poz = p; var t = el.children[p + 1]; if (t) t.classList.add('on');
      var v = p % n; if (v === cur) return false;
      cur = v; el.setAttribute('aria-valuenow', String(v)); el.setAttribute('aria-valuetext', dvo(v));
      return true;
    }
    function pojdi(p, gladko) { el.scrollTo({ top: p * VU_H, behavior: gladko ? 'smooth' : 'auto' }); }
    function naSredino() { if (Math.floor(poz / n) === SRED) return; var p = sredina(cur); oznaci(p); el.scrollTop = p * VU_H; }
    el.addEventListener('scroll', function () {
      var p = Math.max(0, Math.min(K * n - 1, Math.round(el.scrollTop / VU_H)));
      if (oznaci(p)) { haptika(); ob(cur); }
      clearTimeout(mirT); mirT = setTimeout(naSredino, 160);   // šele ko se kolo ustavi (vztrajnost na telefonu)
    }, { passive: true });
    el.addEventListener('click', function (e) { var t = e.target.closest('.vu-kolo-i'); if (t) pojdi([].indexOf.call(el.children, t) - 1, true); });
    el.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'PageDown' ? 5 : e.key === 'PageUp' ? -5 : 0;
      if (d) { e.preventDefault(); pojdi(poz + d, true); return; }
      if (/^[0-9]$/.test(e.key)) {   // tipkanje na računalniku: »7«, »15«, »30« — dve številki ali kratek premor
        e.preventDefault(); buf += e.key; clearTimeout(bufT);
        var v = +buf; if (v < n) pojdi(sredina(v), false);
        if (buf.length >= 2 || v * 10 >= n) {
          buf = '';
          var vsa = [].slice.call(el.closest('.vu-izm, .sc-modal').querySelectorAll('.vu-kolo')), ix = vsa.indexOf(el);
          if (vsa[ix + 1]) vsa[ix + 1].focus();
        } else bufT = setTimeout(function () { buf = ''; }, 900);
      }
    });
    el._nastavi = function (i) { var p = sredina(i); oznaci(p); el.scrollTop = p * VU_H; };
    el._nastavi(val);
    return el;
  }
  // Računalnik (miška, tipkovnica): polje ure s segmentoma kot v macOS — dvopičje je stalno, številke se tipkajo
  // (»7« → 07, »15« → 15, nato samodejno minute), ↑/↓ in kolesce miške spreminjata (minute po 5, s Shift po 1).
  function vuSeg(n, val, ime, ob, korak) {
    var el = document.createElement('span'); el.className = 'vu-seg'; el.tabIndex = 0;
    el.setAttribute('role', 'spinbutton'); el.setAttribute('aria-label', ime); el.setAttribute('aria-valuemin', '0'); el.setAttribute('aria-valuemax', String(n - 1));
    var cur = val, buf = '', bufT = null;
    function nastavi(v, tiho) { cur = ((v % n) + n) % n; el.textContent = dvo(cur); el.setAttribute('aria-valuenow', String(cur)); if (!tiho) ob(cur); }
    function naprej() { var vsa = [].slice.call(el.closest('.vu-izm, .sc-modal').querySelectorAll('.vu-seg')), ix = vsa.indexOf(el); if (vsa[ix + 1]) vsa[ix + 1].focus(); }
    el.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); buf = ''; nastavi(cur + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 1 : korak)); return; }
      if (e.key === 'ArrowRight' || e.key === ':') { e.preventDefault(); naprej(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); var vsa = [].slice.call(el.closest('.vu-izm, .sc-modal').querySelectorAll('.vu-seg')), ix = vsa.indexOf(el); if (vsa[ix - 1]) vsa[ix - 1].focus(); return; }
      if (e.key === 'Backspace') { e.preventDefault(); buf = ''; nastavi(0); return; }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault(); buf += e.key; clearTimeout(bufT);
        var v = +buf; if (v < n) nastavi(v); else { buf = e.key; nastavi(+e.key); }
        if (buf.length >= 2 || +buf * 10 >= n) { buf = ''; naprej(); } else bufT = setTimeout(function () { buf = ''; }, 1000);
      }
    });
    el.addEventListener('wheel', function (e) { if (Math.abs(e.deltaY) < 1) return; e.preventDefault(); nastavi(cur + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 1 : korak)); }, { passive: false });
    el.addEventListener('focus', function () { buf = ''; });
    el._nastavi = function (v) { nastavi(v, true); };
    nastavi(val, true);
    return el;
  }
  var VU_DOTIK = (function () { try { return matchMedia('(pointer:coarse)').matches; } catch (e) { return false; } })();
  // Ura »HH:MM« v škatli: telefon/tablica kolesi (budilka), računalnik polje s segmentoma; ob(hm) ob vsaki spremembi
  function vuUra(box, hm, ob) {
    var p = String(hm || '07:00').split(':'), h = +p[0] || 0, m = +p[1] || 0;
    if (!VU_DOTIK) {
      var sh = vuSeg(24, h, 'Ura', function (v) { h = v; ob(dvo(h) + ':' + dvo(m)); }, 1);
      var sm = vuSeg(60, m, 'Minute', function (v) { m = v; ob(dvo(h) + ':' + dvo(m)); }, 5);
      box.innerHTML = ''; box.classList.add('vu-polje'); box.appendChild(sh); box.insertAdjacentHTML('beforeend', '<span class="vu-dvo" aria-hidden="true">:</span>'); box.appendChild(sm);
      box._nastavi = function (v) { var q = String(v).split(':'); h = +q[0]; m = +q[1]; sh._nastavi(h); sm._nastavi(m); };
      return;
    }
    var kh = vuKolo(24, h, 'Ura', function (v) { h = v; ob(dvo(h) + ':' + dvo(m)); });
    var km = vuKolo(60, m, 'Minute', function (v) { m = v; ob(dvo(h) + ':' + dvo(m)); });
    box.innerHTML = ''; box.appendChild(kh); box.insertAdjacentHTML('beforeend', '<span class="vu-dvo" aria-hidden="true">:</span>'); box.appendChild(km);
    box._nastavi = function (v) { var q = String(v).split(':'); h = +q[0]; m = +q[1]; kh._nastavi(h); km._nastavi(m); };
    requestAnimationFrame(function () { kh._nastavi(h); km._nastavi(m); });   // scrollTop velja šele, ko je element postavljen
  }
  function vuPlusMin(hm, min) { var p = String(hm).split(':'), t = Math.min(23 * 60 + 59, Math.max(0, (+p[0]) * 60 + (+p[1]) + min)); return dvo(Math.floor(t / 60)) + ':' + dvo(t % 60); }
  function vuDanPlus(dan, n) { var d = new Date(dan + 'T12:00:00'); d.setDate(d.getDate() + n); return isoLokalno(d); }
  function vuDanNaziv(dan) {
    var d = new Date(dan + 'T12:00:00'), leto = d.getFullYear() !== slo().getFullYear();
    var s = d.toLocaleDateString('sl-SI', leto ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  // En dan iz baze (neodvisno od obdobja v PRISDOG): izmene, ki so se začele ta dan (konec je lahko po polnoči), vpisi dneva
  // brez para in sosednji izmeni, s katerima se vpis ne sme prekrivati.
  async function vuNalozi(empId, dan) {
    var od = izSlo(vuDanPlus(dan, -1) + 'T00:00:00').toISOString(), doo = izSlo(vuDanPlus(dan, 2) + 'T00:00:00').toISOString();
    var r = await sb.from('att_events').select('id,org_id,employee_id,terminal_id,ts,type,source,potrjeno').eq('employee_id', empId).gte('ts', od).lt('ts', doo).order('ts', { ascending: true });
    if (r.error) throw r.error;
    var vse = izmene(r.data || []), vPari = {};
    vse.forEach(function (x) { if (x.in) vPari[x.in.id] = 1; if (x.out) vPari[x.out.id] = 1; });
    return {
      pari: vse.filter(function (x) { return x.dan === dan; }),
      odvec: (r.data || []).filter(function (d) { return !vPari[d.id] && danLocal(d.ts) === dan; }),
      prej: vse.filter(function (x) { return x.in && x.dan < dan; }).pop() || null,
      potem: vse.filter(function (x) { return x.in && x.dan > dan; })[0] || null
    };
  }
  var _vuOdpiram = false;
  async function prisVnosUr(empId, danArg, opt) {
    opt = opt || {};
    var z = (ZAPOSLENI || []).find(function (x) { return x.id === empId; }); if (!z) return;
    var dan = (danArg && danArg.length === 10) ? danArg : ((_prisMesec || !_prisDan || _prisDan.length !== 10) ? danes10() : _prisDan);
    if (dan > danes10()) dan = danes10();
    // Najprej podatki, nato okno — odpre se takoj v končni velikosti (prej je raslo po nalaganju).
    if (_vuOdpiram) return;
    _vuOdpiram = true;
    var D;
    try { D = await vuNalozi(z.id, dan); }
    catch (e) { toast('Ur ni bilo mogoče naložiti. ' + napakaBesedilo(e)); return; }
    finally { _vuOdpiram = false; }
    var dotaknjeno = false, zaseden = false, zapriPo = false;
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    back.innerHTML = '<div class="sc-modal vu-modal" role="dialog" aria-modal="true"><h4>Vnos ur</h4><p class="obr-pod">' + escape_(z.ime) + '</p>' +
      '<div class="vu-dan"><button type="button" class="pris-nav" data-dan="-1" aria-label="Prejšnji dan"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg></button>' +
      '<label class="vu-dan-l"><span class="vu-dan-t"></span><input type="date" class="vu-dan-in" aria-label="Datum"></label>' +
      '<button type="button" class="pris-nav" data-dan="1" aria-label="Naslednji dan"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button></div>' +
      '<div class="vu-vrste"></div>' +
      '<button type="button" class="pris-int-add vu-dodaj">' + IKO_T_PLUS + 'Dodaj izmeno</button>' +
      '<div class="sc-modal-acts"><p class="ur-msg" data-msg></p><div class="vu-skupaj"></div><button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button><button type="button" class="sc-modal-btn primary" data-yes>Shrani</button></div></div>';
    var cilj = '', zaht = 0;   // dan, ki se še nalaga, in zadnja zahteva
    var zapri = obrazecOkno(back, function () { zaht++; });
    var q = function (s) { return back.querySelector(s); };
    var lst = q('.vu-vrste'), msg = q('[data-msg]'), dIn = q('.vu-dan-in');
    function sporoci(t) { napakaObr(msg, t); }
    function minut(hm) { var p = String(hm).split(':'); return (+p[0]) * 60 + (+p[1]); }
    function cas(hm, naslednji) { return izSlo((naslednji ? vuDanPlus(dan, naslednji === true ? 1 : naslednji) : dan) + 'T' + hm + ':00'); }   // true = naslednji dan, −1 = prejšnji
    // odhod brez prihoda: prihod, ki je po uri poznejši, je bil prejšnji dan (nočna izmena)
    function prejDan(r) { return !!r._sam && !!r._in && !!r._out && minut(r._in) > minut(r._out) ? -1 : 0; }
    function tece(r) { return !!r._in && cas(r._in) <= Date.now() && izmenaMogoca(cas(r._in), Date.now()); }   // izmena brez odhoda, ki še traja (tudi čez polnoč)
    // Izmena: prihod in odhod kot kolesi (budilka). Odprta izmena (brez odhoda) ima namesto koles eno polje »Vpiši odhod«
    // (ta čas: trenutni čas, sicer prihod + 8 h — kolo se pokaže in se da popraviti); nad njim »v teku« / »ni odhoda«.
    // Odhod pred prihodom je naslednji dan (izmena čez polnoč): oznaka nad kolesom to pove. Odhod brez prihoda ima polje »Vpiši prihod«.
    function izmena(i, inv, outv) {
      var r = document.createElement('div'); r.className = 'vu-izm'; r.dataset.i = i; r._in = inv; r._out = outv || ''; r._sam = !inv && !!outv;
      r.innerHTML = '<div class="vu-sk' + (inv ? '' : ' prazno') + '" data-k="in"><span class="vu-sk-t vu-prihod-t">Prihod</span><div class="vu-cas"></div>' +
          (inv ? '' : '<div class="vu-brez"><button type="button" class="vu-prihod-dodaj">Vpiši prihod</button></div>') + '</div>' +
        '<div class="vu-sk" data-k="out"><span class="vu-sk-t"><span class="vu-odhod-t">Odhod</span><span class="vu-teku"></span><button type="button" class="vu-odhod-x">Še dela</button></span><div class="vu-cas"></div>' +
          '<div class="vu-brez"><button type="button" class="vu-odhod-dodaj">Vpiši odhod</button></div></div>' +
        '<button type="button" class="pris-int-del vu-x" aria-label="Odstrani izmeno" title="Odstrani izmeno">' + IKO_KOS + '</button>';
      r._postaviPrihod = function () { var sk = r.querySelector('[data-k="in"]'); sk.classList.remove('prazno'); vuUra(sk.querySelector('.vu-cas'), r._in, function (v) { r._in = v; dotakni(); }); };
      if (inv) r._postaviPrihod();
      r._postaviOdhod = function () {
        var sk = r.querySelector('[data-k="out"]'), box = sk.querySelector('.vu-cas');
        sk.classList.toggle('prazno', !r._out);
        if (r._out) { if (!box.firstChild) vuUra(box, r._out, function (v) { r._out = v; dotakni(); }); else box._nastavi(r._out); }
        else box.innerHTML = '';
      };
      r._postaviOdhod();
      return r;
    }
    function vrste() { return [].slice.call(lst.querySelectorAll('.vu-izm')); }
    function ponudba() { return lst.querySelector('.vu-ponudba'); }   // prazen dan: ponujena izmena, ki je nihče še ni potrdil
    function dotakni() { var p = ponudba(); if (p) p.classList.remove('vu-ponudba'); dotaknjeno = true; sporoci(''); osveziStanje(); }
    function privzeta() {   // nova izmena: za zadnjo izmeno dneva, sicer 07:00–15:00 (danes: dokler traja, brez odhoda)
      var vs = vrste(), zad = vs.map(function (r) { return r._out || r._in; }).filter(Boolean).sort().pop();
      if (!vs.length && dan === danes10()) { var zdaj = hmLocal(new Date()); if (zdaj < '15:00') return { in: zdaj < '07:00' ? zdaj : '07:00', out: '' }; }
      var od = zad || '07:00'; return { in: od, out: vuPlusMin(od, 8 * 60) };
    }
    function osveziStanje() {
      var sek = 0, vs = vrste();
      vs.forEach(function (r, ix) {
        var t = tece(r), a = minut(r._in), b = r._out ? minut(r._out) : null, pd = prejDan(r); if (pd) a -= 1440;
        r.querySelector('.vu-prihod-t').textContent = pd ? 'Prihod · prejšnji dan' : 'Prihod';
        r.querySelector('[data-k="out"] .vu-teku').textContent = t ? 'v teku' : 'ni odhoda';
        r.querySelector('.vu-odhod-t').textContent = b !== null && b < a ? 'Odhod · naslednji dan' : 'Odhod';
        r.querySelector('.vu-odhod-x').hidden = !(t && r._out && ix === vs.length - 1);   // odprta je lahko le zadnja izmena
        if (r._in && b !== null && b !== a && r !== ponudba()) sek += sekMed(cas(r._in, pd), cas(r._out, b < a));   // noč premika ure ima 23 ali 25 ur
      });
      var sk = q('.vu-skupaj'), brez = !!ponudba(); sk.textContent = sek ? 'Skupaj ' + trajanjeH(sek) : brez ? 'Ni vpisa' : ''; sk.classList.toggle('brez', brez);
    }
    function zakleni(da) { lst.classList.toggle('vu-nalaga', da); lst.inert = da; }   // med shranjevanjem in menjavo dneva: kar bi se vpisalo zdaj, bi se izgubilo
    function pokaziDan(d) { q('.vu-dan-t').textContent = vuDanNaziv(d); dIn.max = danes10(); if (!dIn._caka) dIn.value = d; back.querySelector('[data-dan="1"]').disabled = d >= danes10(); }
    function risiVrste(fokus) {
      lst.innerHTML = '';
      D.pari.forEach(function (p, i) { lst.appendChild(izmena(i, p.in ? hmLocal(p.in.ts) : '', p.out ? hmLocal(p.out.ts) : '')); });
      if (!D.pari.length) { var pv = privzeta(), pon = izmena('n0', pv.in, pv.out); pon.classList.add('vu-ponudba'); lst.appendChild(pon); }   // prazen dan: ponujena izmena
      pokaziDan(dan); dotaknjeno = false; sporoci(''); osveziStanje();
      var el = null;
      if (fokus && fokus.id) { var ix = D.pari.findIndex(function (p) { return (p.in && p.in.id === fokus.id) || (p.out && p.out.id === fokus.id); }); if (ix >= 0) el = lst.querySelector('[data-i="' + ix + '"]'); }
      if (fokus && fokus.odhod) {   // »Odjavi«: odprta izmena dobi odhod = zdaj, pozabljena pa prihod + 8 h; ostane le še Shrani
        var od = D.pari.findIndex(function (p) { return !p.out; });
        if (od >= 0) { el = lst.querySelector('[data-i="' + od + '"]'); vpisiOdhod(el); }
      }
      if (el) { el.classList.add('vu-poudari'); setTimeout(function () { try { el.scrollIntoView({ block: 'nearest' }); } catch (e) {} }, 60); }
    }
    function vpisiOdhod(r) {
      r._out = tece(r) ? hmLocal(new Date()) : vuPlusMin(r._in, 8 * 60);
      if (r._out === r._in) r._out = vuPlusMin(r._in, 1);
      r._postaviOdhod(); dotakni();
    }
    function vpisiPrihod(r) { var m = (minut(r._out) + 960) % 1440; r._in = dvo(Math.floor(m / 60)) + ':' + dvo(m % 60); r._postaviPrihod(); dotakni(); }   // odhod − 8 h, pred polnočjo prejšnji dan
    // Menjava dneva: stare vrstice ostanejo (zbledele), dokler ne pridejo nove — brez praznega »Nalagam …«.
    // Hitri kliki na puščico se seštejejo: datum sledi takoj, ure pa se pokažejo za zadnji izbrani dan.
    async function naloziDan(novDan) {
      var moj = ++zaht, nov; cilj = novDan; zakleni(true); pokaziDan(novDan); sporoci('');
      try { nov = await vuNalozi(z.id, novDan); }
      catch (e) { if (moj === zaht) { cilj = ''; zakleni(false); pokaziDan(dan); sporoci('Dneva ni bilo mogoče naložiti. ' + napakaBesedilo(e)); } return; }
      if (moj !== zaht) return;
      D = nov; dan = novDan; cilj = ''; zakleni(false); risiVrste();
    }
    // Shrani izbrani dan natanko tak, kot je v oknu (ure_shrani: vse ali nič). Vrne false ob napaki, sicer izbrisane izmene.
    // naDan: puščica ali datum; okno gre takoj naprej, seznam pod njim se osveži v ozadju.
    async function shrani(naDan) {
      var rv = vrste(), napacna = function (r, t) { r.classList.add('napaka'); sporoci(t); r.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return false; };
      rv.forEach(function (r) { r.classList.remove('napaka'); });
      var brezIn = rv.filter(function (r) { return !r._in; })[0]; if (brezIn) return napacna(brezIn, 'Vpiši prihod ali odstrani izmeno.');
      var izm = rv.map(function (r) { var a = minut(r._in), b = r._out ? minut(r._out) : null, pd = prejDan(r); if (pd) a -= 1440; else if (b !== null && b < a) b += 1440; return { r: r, i: r.dataset.i, in: r._in, out: r._out, a: a, b: b, pd: pd }; })
        .sort(function (x, y) { return x.a - y.a; });
      for (var k = 0; k < izm.length; k++) {
        var x = izm[k], prej = izm[k - 1];
        if (x.b === x.a) return napacna(x.r, 'Prihod in odhod sta ob istem času.');
        if (x.b !== null && x.b - x.a > PRIS_NAJ_SEK / 60) return napacna(x.r, 'Izmena je lahko dolga največ 16 ur.');
        if (x.b === null && k < izm.length - 1) return napacna(x.r, 'Brez odhoda je lahko le zadnja izmena dneva.');
        if (prej && x.a < prej.b) return napacna(x.r, 'Izmeni ' + prej.in + '–' + prej.out + ' in ' + x.in + '–' + (x.out || '…') + ' se prekrivata.');
      }
      var prva = izm[0], zadnja = izm[izm.length - 1];
      if (prva && D.prej) {
        var pk = D.prej.out ? hmLocal(D.prej.out.ts) : '', pkTa = !!pk && danLocal(D.prej.out.ts) === dan;
        if (pk && prva.a < minut(pk) - (pkTa ? 0 : danLocal(D.prej.out.ts) === vuDanPlus(dan, -1) ? 1440 : 2880)) return napacna(prva.r, 'Prejšnja izmena se je končala ' + (pkTa ? 'ta dan' : 'dan prej') + ' ob ' + pk + '.');
        if (!D.prej.out && izmenaMogoca(D.prej.in.ts, cas(prva.in, prva.pd))) return napacna(prva.r, 'Izmena od prejšnjega dne ob ' + hmLocal(D.prej.in.ts) + ' še nima odhoda.');
      }
      if (zadnja && zadnja.b > 1440 && D.potem && D.potem.dan === vuDanPlus(dan, 1) && zadnja.b - 1440 > minut(hmLocal(D.potem.in.ts))) return napacna(zadnja.r, 'Naslednji dan se je izmena začela že ob ' + hmLocal(D.potem.in.ts) + '.');
      var popravi = [], vstavi = [], brisi = [], izbrisane = [], ohranjeni = {};
      var nov = function (r, tip, hm, nasl) { var k = '_id_' + tip; r[k] = r[k] || novUuid(); return { id: r[k], org_id: z.org_id, employee_id: z.id, type: tip, ts: cas(hm, nasl).toISOString() }; };   // stalen id: ponovljen Shrani popravi isti vpis
      izm.forEach(function (x) {
        var p = D.pari[+x.i], nasl = x.b !== null && x.b >= 1440;
        if (!p) { vstavi.push(nov(x.r, 'in', x.in)); if (x.out) vstavi.push(nov(x.r, 'out', x.out, nasl)); return; }
        ohranjeni[x.i] = true;
        if (!p.in) vstavi.push(nov(x.r, 'in', x.in, x.pd)); else if (hmLocal(p.in.ts) !== x.in) popravi.push({ id: p.in.id, ts: cas(x.in).toISOString(), prej: p.in.ts });
        if (p.out && !x.out) brisi.push(p.out.id);
        else if (p.out && (hmLocal(p.out.ts) !== x.out || (danLocal(p.out.ts) !== dan) !== nasl)) popravi.push({ id: p.out.id, ts: cas(x.out, nasl).toISOString(), prej: p.out.ts });
        else if (!p.out && x.out) vstavi.push(nov(x.r, 'out', x.out, nasl));
      });
      D.pari.forEach(function (p, i) { if (!ohranjeni[i]) { if (p.in) izbrisane.push(p.in); if (p.out) izbrisane.push(p.out); } });
      if (!popravi.length && !vstavi.length && !brisi.length && !izbrisane.length) { izbrisane.nic = true; return izbrisane; }   // nič spremenjenega
      // vpisi dneva brez para (npr. dvojni prihod) gredo ven: sicer bi se ob naslednjem branju sparili z novimi
      brisi = brisi.concat(izbrisane.concat(D.odvec).map(function (d) { return d.id; }));
      var gumbi = back.querySelectorAll('.sc-modal-acts button' + (naDan ? '' : ', .vu-dan button')); gumbi.forEach(function (b) { b.disabled = true; }); zaseden = true; zapriPo = false;
      zakleni(true); if (naDan) { cilj = naDan; pokaziDan(naDan); }
      var res = await sb.rpc('ure_shrani', { p_brisi: brisi, p_popravi: popravi, p_vstavi: vstavi });
      gumbi.forEach(function (b) { b.disabled = false; }); zaseden = false;
      if (res.error) { cilj = ''; zakleni(false); pokaziDan(dan); osveziStanje(); sporoci(res.error.hint === 'spremenjen' ? 'Ure tega dne so se medtem spremenile. Zapri okno in ga odpri znova.' : napakaKratko(res.error)); return false; }
      dotaknjeno = false;
      logDodaj('Prisotnost', 'Vnos ur', z.ime + ' · ' + datum(dan) + ' · ' + (izm.map(function (x) { return x.in + '–' + (x.out || '…'); }).join(', ') || 'brez izmen'));
      var seznam = naloziPrisDog().then(prisRender).catch(function () {});
      if (!naDan) { q('[data-yes]').disabled = true; await seznam; }   // okno se zapre, ko je seznam svež
      return izbrisane;
    }
    // »Ure so shranjene«; ob odstranjeni izmeni z Razveljavi
    function povej(izbrisane, besedilo) {
      if (izbrisane.nic) return;   // nič se ni spremenilo: brez »Shranjeno«
      if (!izbrisane.length) { toast(besedilo); return; }
      var opis = z.ime + ' · ' + datum(dan) + ' · ' + izbrisane.map(function (d) { return d.type === 'in' ? ', ' + hmLocal(d.ts) + '–' : hmLocal(d.ts); }).join('').replace(/^, /, '');
      toast('Izmena je odstranjena · ' + z.ime, { besedilo: 'Razveljavi', ob: async function () {
        var u = await sb.rpc('ure_shrani', { p_brisi: [], p_popravi: [], p_vstavi: izbrisane });
        if (u.error) { toast(napakaBesedilo(u.error)); return; }
        logDodaj('Prisotnost', 'Obnovljeno', opis);
        try { await naloziPrisDog(); } catch (e) {}
        prisRender();
      } });
    }
    async function pojdiNa(novDan) {
      if (!novDan || novDan > danes10()) return;
      if (zaseden) { if (cilj) { cilj = novDan; pokaziDan(novDan); } return; }   // prejšnji dan se še shranjuje: velja zadnji izbrani
      if (dotaknjeno) {
        var iz = await shrani(novDan); if (!iz) { dIn.value = dan; return; }
        povej(iz, 'Shranjeno · ' + vuDanNaziv(dan)); if (zapriPo) { zapri(); return; }
        novDan = cilj || novDan;
      }
      naloziDan(novDan);
    }
    back._neshranjeno = function () { return dotaknjeno; };
    back._koncaj = async function () {
      if (back._vprasa) return;
      if (zaseden) { zapriPo = true; return; }   // shranjevanje že teče: okno se zapre, ko je shranjeno
      if (dotaknjeno) { back._vprasa = true; var ok = await potrdiModal({ naslov: 'Zavrzi spremembe?', potrdi: 'Zavrzi', preklici: 'Nazaj', nevarno: true }); back._vprasa = false; if (!ok) return; }
      zapri();
    };
    back.querySelectorAll('[data-dan]').forEach(function (b) {
      b.addEventListener('click', function () {
        var d = parseInt(b.dataset.dan, 10), n = vuDanPlus(cilj || dan, d), m = vuDanPlus(n, d);
        if (new Date(n + 'T12:00:00').getDay() === 0 && m <= danes10()) n = m;   // nedelja se preskoči (kot na listu za ure)
        pojdiNa(n);
      });
    });
    datumVnos(dIn, function (v, konec) { if (v && v !== (cilj || dan) && v <= danes10()) pojdiNa(v); else if (konec) { if (v > danes10()) toast('Datum je v prihodnosti'); dIn.value = cilj || dan; } else return false; });
    dIn.addEventListener('click', function () { try { if (dIn.showPicker) dIn.showPicker(); } catch (e) {} });   // računalnik: klik kjerkoli odpre koledar
    q('.vu-dodaj').addEventListener('click', function () {
      if (cilj) return;   // vrstice se še menjajo
      if (ponudba()) { dotakni(); return; }
      var n = 'n' + (q('.vu-vrste')._st = (q('.vu-vrste')._st || 0) + 1), pv = privzeta();
      var r = izmena(n, pv.in, pv.out); lst.appendChild(r); dotakni();
      setTimeout(function () { try { r.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {} }, 30);
    });
    lst.addEventListener('click', function (e) {
      var r = e.target.closest('.vu-izm'); if (!r) return;
      if (r === ponudba()) dotakni();
      var naUro = function (k) { var s = !VU_DOTIK && r.querySelector('[data-k="' + k + '"] .vu-seg'); if (s) s.focus(); };   // takoj za klikom se tipka ura
      if (e.target.closest('.vu-odhod-dodaj')) { vpisiOdhod(r); naUro('out'); return; }
      if (e.target.closest('.vu-prihod-dodaj')) { vpisiPrihod(r); naUro('in'); return; }
      if (e.target.closest('.vu-odhod-x')) { r._out = ''; r._postaviOdhod(); dotakni(); return; }
      if (e.target.closest('.vu-x')) { r.parentNode.removeChild(r); dotakni(); }
    });
    q('[data-yes]').addEventListener('click', async function () {
      if (zaseden || cilj) return;
      // Shrani shrani, kar je v oknu (tudi privzeto izmeno praznega dne); brez sprememb samo zapre
      if (!dotaknjeno && !lst.querySelector('.vu-izm[data-i^="n"]')) { zapri(); return; }
      var iz = await shrani(); if (!iz) return;
      zapri(); povej(iz, 'Ure so shranjene · ' + z.ime + ' · ' + danKratko(dan));
    });
    risiVrste(opt.fokus);   // podatki so že naloženi
  }
  // Vsi trije vstopi odprejo isto okno.
  function prisRocni(empId, danArg) { prisVnosUr(empId, danArg); }
  function prisUrediPar(idsStr) {
    var ids = String(idsStr || '').split(',').filter(Boolean);
    var ev = prisDogById(ids[0]); if (!ev) { toast('Vpisa ni več.'); return; }
    prisVnosUr(ev.employee_id, danLocal(ev.ts), { fokus: { id: ev.id } });
  }

  /* ══════════ ARTIKLI (katalog po skupinah ID + teža + dodeljevanje) ══════════ */
  var _artOpen = {}, SKUPINE_IME = {}, SKUPINE_NAL = false;
  function artPrefix(koda) { var s = normId(koda); return /^[A-ZČŠŽ]{2}[0-9]{3}$/.test(s) ? s.slice(0, 2) : '—'; }
  function imeSkupine(pre) { return SKUPINE_IME[pre] || (pre === 'SC' ? 'Splošni cenik' : 'Cenik ' + pre); }
  // Naziv, zapisan z VELIKIMI ČRKAMI (iz registra), za prikaz v običajnem zapisu: »PLANINSKO DRUŠTVO JEZERSKO« →
  // »Planinsko Društvo Jezersko«, pravne oblike (d.o.o., s.p. …) z malimi. Točen zapis ostane v oknu stranke in v title.
  var PRAVNE_OBLIKE = /^(d\.o\.o\.|d\.d\.|s\.p\.|k\.d\.|d\.n\.o\.|z\.o\.o\.|so\.p\.|z\.b\.o\.)[,.]?$/i;
  var MALE_BESEDE = { in: 1, na: 1, za: 1, pri: 1, od: 1, do: 1, ter: 1, ali: 1, iz: 1, po: 1, z: 1, s: 1, v: 1, k: 1, o: 1 };
  function lepNaziv(s) {
    s = String(s || '');
    var brezOblik = s.split(/\s+/).filter(function (w) { return !PRAVNE_OBLIKE.test(w); }).join(' ');
    if (!s || /\p{Ll}/u.test(brezOblik) || (brezOblik.match(/\p{L}/gu) || []).length < 4) return s;
    var prva = true;
    return s.split(/(\s+|-)/).map(function (w) {
      if (!w.trim() || w === '-') return w;
      if (PRAVNE_OBLIKE.test(w)) return w.toLowerCase();
      var m = w.toLowerCase(), gola = m.replace(/[^\p{L}]/gu, '');
      var izid = (!prva && MALE_BESEDE[gola]) ? m : m.replace(/\p{L}/u, function (c) { return c.toUpperCase(); });
      prva = false; return izid;
    }).join('');
  }
  var SKUPINE_KOS = {};   // oznake cenikov v košu: zasedene, dokler je cenik mogoče obnoviti
  async function naloziSkupineImena() {
    try {
      var r = await deli('skupine', function () { return sb.from('article_groups').select('prefix,name,deleted_at'); }); if (r.error) return;
      var m = kosMejnik(); SKUPINE_NAL = true; SKUPINE_IME = {}; SKUPINE_KOS = {};
      (r.data || []).forEach(function (x) { if (x.deleted_at) { if (x.deleted_at >= m) SKUPINE_KOS[x.prefix] = 1; } else if (x.name) SKUPINE_IME[x.prefix] = x.name; });
    } catch (e) {}
  }
  // Enoten prikaz teže: brez presledka, vejica, nad 1000 kg v tonah.
  // 1kg · 12,45kg · 123,45kg · 1,2345t · 12,345t
  function tezaFmt(kg) {
    kg = Math.round((Number(kg) || 0) * 100) / 100;
    var v, u;
    if (kg >= 1000) { v = kg / 1000; u = 't'; } else { v = kg; u = 'kg'; }
    var s = v.toFixed(2);                 // max 2 decimalki povsod (kg in t)
    s = s.replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
    return s + '\u00a0' + u;   // nedeljiv presledek: »88,1 kg« (število in enota ostaneta skupaj)
  }
  function fmtTeza(t) { return tezaFmt(t); }
  function tezaVnos(t) {   // teža na kos v polju: »0,80«, več decimalk le, če so vpisane
    if (t == null || t === '' || isNaN(Number(t))) return '';
    return Number(t).toFixed(Math.max(2, (String(t).split('.')[1] || '').length)).replace('.', ',');
  }
  function artNextNum(pre) { var max = 0; (CENIK || []).forEach(function (x) { var s = normId(x.koda); if (s.slice(0, 2) === pre) { var n = parseInt(s.slice(2), 10); if (!isNaN(n) && n > max) max = n; } }); return pad3(max + 1); }
  function artikliGrupe() {
    var g = {};
    (CENIK || []).forEach(function (x) { if (x.deleted_at) return; var pre = artPrefix(x.koda); (g[pre] = g[pre] || []).push(x); });
    Object.keys(g).forEach(function (k) { g[k].sort(cenikSort); });
    return g;
  }
  /* ══ Naslovnica kartice: matirana podlaga z zrnom in dvema mehkima madežema. Barva ima pomen samo tam, kjer kaj pove:
     spremni listi po stanju (zelena = pregledano, oranžna = nepregledano, rdeča = prazno), uporabniki vsak svojo;
     stranke, fakture in ceniki so sivi — razlikujejo se po vzorcu (razpored in velikost madežev iz semena). ══ */
  var BARVA_SIVA = ['#8f979e', '#cdd3d8'];
  var BARVE_STANJA = { green: ['#2fa36b', '#9fe0c0'], yellow: ['#e08a1e', '#f6c98a'], red: ['#d9534f', '#f3aaa3'], siva: ['#8b9199', '#d0d4d9'] };   // siva: stranka (stanje lista je notranje)
  var BARVE_OSEB = [['#2f6fe0', '#8fb8ff'], ['#e0568a', '#ffb3cf'], ['#e08a1e', '#ffd08a'], ['#7a5ae0', '#c8b0ff'], ['#149aa6', '#8ee8ef'],
    ['#2fa36b', '#9fe0c0'], ['#c9a227', '#f0dc8c'], ['#d9534f', '#f3aaa3'], ['#4b5bd6', '#b3bcff'], ['#a3479c', '#e9b3e4']];
  // Barva osebe: ista v Uporabnikih in Prisotnosti (povezan zaposleni = isti človek). Izhaja iz oznake osebe; če jo že ima kdo,
  // ki je bil dodan prej, dobi naslednjo prosto. Nova oseba zato ne prebarva obstoječih. Vrne { id: barva }.
  function barveOseb(ljudje, vzete) {
    var n = BARVE_OSEB.length, zas = Object.assign({}, vzete), out = {};
    (ljudje || []).slice().sort(function (a, b) { return new Date(a.created_at || 0) - new Date(b.created_at || 0) || (a.id < b.id ? -1 : 1); }).forEach(function (x) {
      var i = zgoscek(x.id) % n;
      for (var k = 0; k < n && zas[BARVE_OSEB[i][0]]; k++) i = (i + 1) % n;   // po desetih osebah se barve ponovijo
      zas[BARVE_OSEB[i][0]] = 1; out[x.id] = BARVE_OSEB[i];
    });
    return out;
  }
  function zgoscek(s) { var h = 2166136261; s = String(s || ''); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  // barva: par [temnejša, svetlejša] ali null (siva); seme: stalen vzorec za isto stvar
  function naslovnica(barva, seme) {
    var b = barva || BARVA_SIVA, h = zgoscek(seme), h2 = zgoscek(h + ':' + seme);
    return '--c1:' + b[0] + ';--c2:' + b[1] + ';--j:' + (barva ? 1 : .9) +
      ';--p1:' + (6 + h % 52) + '% ' + (4 + (h >>> 7) % 46) + '%;--p2:' + (44 + (h >>> 13) % 52) + '% ' + (50 + (h >>> 19) % 48) + '%' +
      ';--r1:' + (48 + h2 % 40) + '% ' + (62 + (h2 >>> 6) % 50) + '%;--r2:' + (56 + (h2 >>> 12) % 44) + '% ' + (70 + (h2 >>> 18) % 40) + '%';
  }
  function cenikStrankeIme(orgId) {
    if (!CLANI) return '';
    var pre = strankaSkupina(orgId), od = CLANI.reduce(function (m, a) { var z = a.org_id === orgId ? zadnjiOd(CLANIPREJ[a.id]) : ''; return z > m ? z : m; }, '');
    if (pre) return imeSkupine(pre) + (od > danes10() ? ' ' + odKratko(od) : '');
    // brez enotne skupine: artikli s cenami iz več skupin = lasten cenik; brez cen = brez cenika
    return imaCenik(orgId) ? 'Lasten cenik' : 'Brez cenika';
  }
  function imaCenik(orgId) { return (CLANI || []).some(function (a) { return a.org_id === orgId && a.cena_sifra != null; }); }
  // Barve so znane, ko so naloženi cenik in artikli strank — takrat pobarvaj že izrisane kartice.
  var _barveObljuba = null;
  function zagotoviBarve() {
    if (!OSEBJE || (CENIK && CLANI && SKUPINE_NAL)) return Promise.resolve();
    if (!_barveObljuba) _barveObljuba = Promise.all([nalozicenik(), naloziClane(), naloziSkupineImena()]).then(pobarvajNaslovnice, function () {}).then(function () { _barveObljuba = null; });
    return _barveObljuba;
  }
  function pobarvajNaslovnice() {
    document.querySelectorAll('[data-cenik-org]').forEach(function (el) { var t = cenikStrankeIme(el.getAttribute('data-cenik-org')); el.textContent = t; el.hidden = !t; });
  }
  function strankaSkupina(orgId) {
    if (!CLANI) return null;
    var priced = CLANI.filter(function (a) { return a.org_id === orgId && a.cena_sifra != null; });
    if (!priced.length) return null;
    var prefs = {};
    for (var i = 0; i < priced.length; i++) { var p = CENIKMAP[priced[i].cena_sifra]; if (!p) return null; prefs[artPrefix(p.koda)] = 1; }
    var ks = Object.keys(prefs); return ks.length === 1 ? ks[0] : null;
  }
  // Stranka dobi natanko te artikle v tem vrstnem redu (prazen seznam → brez cenika). Vse naredi baza v enem zapisu
  // (85_cenik_stranke.sql). Kar je stranka že imela na listih, obdrži povezavo, težo in vidnost; nov artikel je v
  // aplikaciji skrit, dokler ga stranka ne dobi na spremni list ali ga kdo ne obkljuka »V aplikaciji«.
  // od: dan, od katerega velja drug cenik; starejši listi se obračunajo po prejšnjem (brez dneva: od začetka tega meseca)
  async function nastaviSkupinoStranki(orgId, sifre, od) {
    var r = await sb.rpc('stranka_cenik', { p_org: orgId, p_sifre: sifre || [], p_izprazni: !(sifre && sifre.length), p_od: od || null });
    if (r.error) throw r.error;
    return r.data || {};
  }
  // V odprtem ceniku se ureja vrstica ali je že kaj vpisano pri novem artiklu.
  function artUrejaSe() {
    var t = _okno && _okno.telo; if (!t) return false;
    return !!t.querySelector('.art-row-edit') || artNovVpisan(t.querySelector('.art-add-new'));
  }
  // … ali se razvršča: živa osvežitev počaka
  function artZaseden() {
    var t = _okno && _okno.telo;
    return artUrejaSe() || _artRedN > 0 || (!!t && (!!t.querySelector('.dnd-lift') || [].some.call(t.querySelectorAll('.art-rows'), function (r) { return r._dndUra; })));
  }
  async function risiArtikli() {
    var box = $('artList'); if (!box) return;
    pokaziNalaganje(box);
    try {
      var rc = await nalozicenik(true), ra = await naloziClane(true), nap = (rc && rc.error) || (ra && ra.error);
      if (nap && !box.dataset.loaded) throw nap;   // brez cenikov bi pisalo »Še ni cenikov«
      await naloziSkupineImena();
      if (!artZaseden()) artRender();   // napol vpisana cena ali nov artikel ostane; svežo vsebino prinese izris ob shranjevanju
      box.dataset.loaded = '1';
    } catch (e) { if (!box.dataset.loaded) napakaZnova(box, e, risiArtikli); }
  }
  function artVrsticaHtml(x) {
    var c = Number(x.cena1) || 0, pot = !!x.cena_potrjena;
    var stanje = c <= 0 ? 'cena-nic' : (pot ? 'cena-ok' : 'cena-ni');   // rdeča / zelena / oranžna
    return '<div class="art-row ' + stanje + '" data-s="' + x.sifra + '"><span class="art-r-id">' + escape_(normId(x.koda) || '—') + '</span>' +
      '<span class="art-r-nm">' + escape_(x.naziv || '') + '</span>' +
      '<span class="art-r-cena">' + cenaFmt(x.cena1) + (zadnjiOd(CENEPREJ[x.sifra]) > danes10() ? '<small>' + odKratko(zadnjiOd(CENEPREJ[x.sifra])) + '</small>' : '') + '</span>' +
      '<label class="art-chk' + (c <= 0 ? ' dis' : '') + '"><input type="checkbox" aria-label="Cena potrjena: ' + escape_(x.naziv || '') + '" data-cpot="' + x.sifra + '"' + (pot ? ' checked' : '') + (c <= 0 ? ' disabled' : '') + '><span class="art-chk-box"></span><span class="art-chk-t">Potrjena</span></label>' +
      '<span class="art-r-acts">' +
        '<button type="button" class="art-grip dnd-handle" data-rocaj="' + x.sifra + '" title="Povleci za razvrščanje" aria-label="Razvrsti: ' + escape_(x.naziv || '') + '">' + DND_ICON + '</button><button type="button" class="art-r-edit" data-aedit="' + x.sifra + '" title="Uredi" aria-label="Uredi: ' + escape_(x.naziv || '') + '">' + IKO_T_SVINC + '</button><button type="button" class="art-r-del" data-adel="' + x.sifra + '" title="Izbriši artikel" aria-label="Izbriši artikel: ' + escape_(x.naziv || '') + '">' + IKO_KOS + '</button></span></div>';
  }
  function artVrsticeVezi(kje) {
    kje.querySelectorAll('[data-aedit]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); artUredi(parseInt(b.dataset.aedit, 10)); }); });
    kje.querySelectorAll('[data-adel]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); artIzbrisi(parseInt(b.dataset.adel, 10)); }); });
    kje.querySelectorAll('[data-cpot]').forEach(function (cb) { cb.addEventListener('click', function (e) { e.stopPropagation(); }); cb.addEventListener('change', function (e) { e.stopPropagation(); artPotrdiCeno(parseInt(cb.dataset.cpot, 10), cb.checked); }); });
  }
  // Ena vrstica na novo: druge, ki se morda še urejajo, ostanejo kot so.
  function artVrsticaZnova(row, x) {
    var d = document.createElement('div'); d.innerHTML = artVrsticaHtml(x);
    var nova = d.firstChild, rows = row.parentNode;
    if (!rows) { artRender(); return; }
    if (_artPrikaz) _artPrikaz.v[x.sifra] = artOdtisVr(x);
    rows.replaceChild(nova, row); artVrsticeVezi(nova);
    dndSort(rows, '.art-row', '.art-grip', function () { artShraniVrstniRed(rows); });
  }
  // Kaj je v razdelku izrisano: cenik je lahko odprt ure, medtem ga spremeni kdo drug. Potrdi in shrani se le, kar se vidi.
  var _artPrikaz = null;
  function cenaOdtis(x) { return (Number(x.cena1) || 0) + '|' + zadnjiOd(CENEPREJ[x.sifra]); }
  function artOdtisVr(x) { return cenaOdtis(x) + '|' + (x.cena_potrjena ? 1 : 0) + '|' + normId(x.koda) + '|' + (x.naziv || ''); }
  function artOdtis() {
    var g = artikliGrupe(), v = {}; (CENIK || []).forEach(function (x) { v[x.sifra] = artOdtisVr(x); });
    return { v: v, s: JSON.stringify([SKUPINE_IME, Object.keys(g).sort().map(function (k) { return [k, g[k].map(function (x) { return x.sifra; })]; }), (ORGSEZNAM || []).map(function (o) { return [o.name, strankaSkupina(o.id)]; })]) };
  }
  function artVidna(sifra) { return String((_artPrikaz && _artPrikaz.v[sifra]) || '').split('|').slice(0, 2).join('|'); }
  // Svež cenik tik pred spremembo: true, ko je cena teh artiklov enaka izrisani; sicer pokaže novo
  async function artSeVidi(sifre) {
    var vidne = sifre.map(artVidna), r = await cenikZdaj();
    if (!r || !r.ok) { toast(napakaBesedilo(r && r.error)); return false; }
    var ni = sifre.filter(function (s) { return !CENIKMAP[s]; }), druge = sifre.filter(function (s, i) { return CENIKMAP[s] && cenaOdtis(CENIKMAP[s]) !== vidne[i]; });
    if (!ni.length && !druge.length) return true;
    if (artZaseden()) druge.forEach(function (s) { var row = document.querySelector('.art-row[data-s="' + s + '"]'); if (row && !row.classList.contains('art-row-edit')) artVrsticaZnova(row, CENIKMAP[s]); });   // napol vpisana cena drugje ostane
    else artRender();
    toast(druge.length ? (druge.length === 1 ? 'Cena »' + CENIKMAP[druge[0]].naziv + '« je medtem ' + cenaFmt(CENIKMAP[druge[0]].cena1) : 'Cene so se medtem spremenile') : ni.length === 1 ? 'Artikel je medtem izbrisan' : 'Artikli so medtem izbrisani');
    return false;
  }
  function artRender() {
    var box = $('artList'); if (!box) return;
    var _sy = window.scrollY;
    var grupe = artikliGrupe();
    var preSet = {}; Object.keys(grupe).forEach(function (k) { if (k !== '—') preSet[k] = 1; }); Object.keys(SKUPINE_IME).forEach(function (k) { preSet[k] = 1; });
    var prefs = Object.keys(preSet).sort(function (x, y) { return x === 'SC' ? -1 : y === 'SC' ? 1 : x.localeCompare(y); });
    if (grupe['—']) prefs.push('—');
    var strPoGrupi = {}; (ORGSEZNAM || []).forEach(function (o) { var g = strankaSkupina(o.id); if (g) (strPoGrupi[g] = strPoGrupi[g] || []).push(o); });
    // Gumba »+ Nov cenik« in »Uskladi artikle« sta v glavi razdelka (enotna orodna vrstica), ne več v seznamu.
    // Skupine se odpirajo v OKNU. _artOpen je zdaj le zahteva »odpri to skupino« (nov cenik,
    // dodan artikel, »Uredi v Ceniku ›« iz stranke) — v seznamu so skupine vedno zaprte.
    var zahtevana = Object.keys(_artOpen).filter(function (k) { return _artOpen[k]; })[0] || null;
    _artOpen = {};
    box.innerHTML = (prefs.length ? '<div class="art-skupine">' + prefs.map(function (pre) {
      var arts = grupe[pre] || []; var open = false; var str = strPoGrupi[pre] || [];
      var rows = arts.map(artVrsticaHtml).join('');
      var stranke = str.length ? escape_(str.map(function (o) { return ORGIME[o.id] || o.name; }).join(', ')) : 'Brez strank', koda = SKUPINE_IME[pre] || pre === 'SC' ? escape_(pre) + ' · ' : '';   // brez imena je koda že v naslovu
      return '<div class="cgrp' + (open ? ' open' : '') + '" data-pre="' + escape_(pre) + '"><div class="cgrp-head-row"><button type="button" class="cgrp-h' + (open ? ' open' : '') + '" data-artgrp="' + escape_(pre) + '" style="' + naslovnica(null, pre) + '">' +
        '<span class="cgrp-name"><span class="cgrp-nm">' + escape_(imeSkupine(pre)) + '</span><span class="cgrp-sub">' + koda + (str.length ? sklonStrank(str.length) : koda ? 'brez strank' : 'Brez strank') + '</span></span>' +
        '<span class="cgrp-count">' + sklonArtiklov(arts.length) + '</span><span class="cgrp-chev" aria-hidden="true">›</span></button></div>' +
        '<div class="cgrp-body' + (open ? ' show' : '') + '">' +
        '<div class="art-assign"><p class="art-assign-str">' + stranke + '</p><div class="art-assign-acts"><button type="button" class="cgrp-btn ghost art-preime" data-pre="' + escape_(pre) + '">Preimenuj</button><button type="button" class="cgrp-btn ghost art-dodeli" data-pre="' + escape_(pre) + '">Uredi stranke</button><button type="button" class="cgrp-btn art-potrdi" data-pre="' + escape_(pre) + '">Potrdi cene</button></div></div>' +
        '<div class="art-thead"><span>Šifra</span><span>Naziv</span><span>Cena</span><span>Potrjena</span><span></span></div><div class="art-rows">' + rows + '</div>' +
        '<div class="art-add-new art-edit-form"><label class="ae-lab ae-lab-id">Šifra<input type="text" class="ae-id art-nn-id" maxlength="5" autocapitalize="characters" autocomplete="off" value="' + escape_(pre + artNextNum(pre)) + '"></label>' +
          '<label class="ae-lab ae-lab-nm">Naziv<input type="text" class="art-nn-nm" autocomplete="off" placeholder="Nov artikel"></label>' +
          '<label class="ae-lab ae-lab-cena">Cena (€)<input type="text" inputmode="decimal" class="ae-cena art-nn-cena" autocomplete="off" placeholder="0,00"></label>' +
          '<button type="button" class="cgrp-btn art-nn-btn" data-pre="' + escape_(pre) + '">' + IKO_T_PLUS + 'Dodaj</button><p class="ur-msg" data-msg></p></div>' +
        '<div class="art-noga"><button type="button" class="cgrp-btn danger art-delskup" data-pre="' + escape_(pre) + '">Izbriši cenik</button></div>' +
        '</div></div>';
    }).join('') + '</div>' : '<div class="empty"><h3>Še ni cenikov</h3></div>');

    box.querySelectorAll('[data-artgrp]').forEach(function (h) { h.addEventListener('click', function () { artOdpriSkupino(h.dataset.artgrp); }); });
    box.querySelectorAll('.art-dodeli').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); artDodeli(b.dataset.pre, b); }); });
    box.querySelectorAll('.art-preime').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); artPreimenujSkupino(b.dataset.pre); }); });
    box.querySelectorAll('.art-delskup').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); artIzbrisiSkupino(b.dataset.pre); }); });
    box.querySelectorAll('.art-potrdi').forEach(function (b) { artPotrdiGumb(b.closest('.cgrp-body')); b.addEventListener('click', function (e) { e.stopPropagation(); artPotrdiVse(b); }); });
    box.querySelectorAll('.art-nn-btn').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); artDodajNov(b.dataset.pre, b.closest('.art-add-new')); }); });
    artVrsticeVezi(box);
    box.querySelectorAll('.art-rows').forEach(function (rw) { dndSort(rw, '.art-row', '.art-grip', function () { artShraniVrstniRed(rw); }); });
    requestAnimationFrame(function () { window.scrollTo(0, _sy); });
    oknoPoIzrisu();   // odprto okno skupine dobi svežo vsebino (ali se zapre, če skupine ni več)
    if (zahtevana && !_okno) artOdpriSkupino(zahtevana);
    $('artPov').classList.remove('hidden');
    _artPrikaz = artOdtis();
  }
  { const _an = $('artNovaBtn'); if (_an) _an.addEventListener('click', function () { artNovCenik(); }); }
  { const _au = $('artUskladiBtn'); if (_au) _au.addEventListener('click', function () { artUskladiVse(); }); }
  function artNajdiSkupino(pre) { return document.querySelector('#artList .cgrp[data-pre="' + String(pre).replace(/"/g, '\\"') + '"]'); }
  // Glava okna skupine: ime cenika, predpona, število strank in artiklov (iz trenutne kartice).
  function artGlavaOkna(k) {
    var d = document.createElement('div');
    var nm = k && k.querySelector('.cgrp-nm'), sub = k && k.querySelector('.cgrp-sub'), cnt = k && k.querySelector('.cgrp-count');
    d.innerHTML = '<h3 class="sec-h">' + escape_(nm ? nm.textContent : '') + '</h3>' +
      '<div class="okno-glava-sub">' + escape_([sub ? sub.textContent : '', cnt ? cnt.textContent : ''].filter(Boolean).join(' · ')) + '</div>';
    return d;
  }
  function artOdpriSkupino(pre) {
    if (_okno) return;
    var k = artNajdiSkupino(pre); if (!k) return;
    var body = k.querySelector('.cgrp-body'); if (!body) return;
    oknoOdpri(k, body, function () { return artNajdiSkupino(pre); }, {
      glava: artGlavaOkna,
      osvezi: function (k2) { return k2.querySelector('.cgrp-body'); },
      varuj: 'Shrani spremembe?', neshranjeno: artUrejaSe,
      shrani: function () { var t = _okno.telo, nov = t.querySelector('.art-add-new'); t.querySelectorAll('.ae-save').forEach(function (b) { b.click(); }); if (artNovVpisan(nov)) nov.querySelector('.art-nn-btn').click(); },
      zavrzi: function () {
        var t = _okno.telo;
        t.querySelectorAll('.art-row-edit').forEach(function (row) { var rec = CENIKMAP[+row.dataset.s]; if (rec) artVrsticaZnova(row, rec); });
        t.querySelectorAll('.art-add-new input').forEach(function (f) { f.value = f.defaultValue; });
      }
    });
  }
  function artNovVpisan(kje) { return !!kje && [].some.call(kje.querySelectorAll('input'), function (f) { return f.value !== f.defaultValue; }); }
  // »Shrani« ob zapiranju: ko je shranjeno vse, se okno zapre
  function artPoShranitvi() { var o = _okno; if (o && o.poShranitvi && !artUrejaSe()) { o.poShranitvi = false; oknoZapri(); } }
  async function artPotrdiCeno(sifra, on) {
    if (on && !await artSeVidi([sifra])) { artCenaStanje(sifra, !!(CENIKMAP[sifra] || {}).cena_potrjena); return; }
    var up = await sb.from('pricelist').update({ cena_potrjena: on }).eq('sifra', sifra);
    if (up.error) { toast(napakaBesedilo(up.error)); artRender(); return; }
    artCenaStanje(sifra, on);
  }
  function artCenaStanje(sifra, on) {
    var rec = CENIKMAP[sifra];
    if (rec) rec.cena_potrjena = on;
    var rec2 = (CENIK || []).find(function (p) { return p.sifra === sifra; }); if (rec2) rec2.cena_potrjena = on;
    var row = document.querySelector('.art-row[data-s="' + sifra + '"]');
    if (row) {
      var c = Number(rec ? rec.cena1 : 0) || 0, cb = row.querySelector('[data-cpot]');
      row.classList.remove('cena-ok', 'cena-ni', 'cena-nic');
      row.classList.add(c <= 0 ? 'cena-nic' : (on ? 'cena-ok' : 'cena-ni'));
      if (cb) cb.checked = on;
      if (_artPrikaz && rec) _artPrikaz.v[sifra] = artOdtisVr(rec);
      artPotrdiGumb(row.closest('.cgrp-body'));
    }
  }
  // »Potrdi cene« je v ceniku le, dokler sta nepotrjeni vsaj dve ceni (eno potrdi kljukica v vrstici).
  function artPotrdiGumb(kje) {
    var g = kje && kje.querySelector('.art-potrdi'); if (g) g.hidden = kje.querySelectorAll('.art-row.cena-ni').length < 2;
  }
  async function artPotrdiVse(gumb) {
    var kje = gumb.closest('.cgrp-body'); if (!kje || gumb.disabled) return;
    var sifre = [].map.call(kje.querySelectorAll('.art-row.cena-ni:not(.art-row-edit)'), function (r) { return parseInt(r.dataset.s, 10); });
    if (!sifre.length) return;
    var nastavi = async function (on) {
      var r = await sb.from('pricelist').update({ cena_potrjena: on }).in('sifra', sifre);
      if (r.error) { toast(napakaBesedilo(r.error)); return false; }
      sifre.forEach(function (s) { artCenaStanje(s, on); });
      logDodaj('Artikli', on ? 'Cene potrjene' : 'Potrditev preklicana', 'Cenik »' + imeSkupine(gumb.dataset.pre) + '« (' + sklonArtiklov(sifre.length) + ')');
      return true;
    };
    gumb.disabled = true;
    var ok = await artSeVidi(sifre) && await nastavi(true);
    gumb.disabled = false;
    if (ok) toast('Cene so potrjene · ' + sklonArtiklov(sifre.length), { besedilo: 'Razveljavi', ob: function () { nastavi(false); } });
  }
  // Zapisi vrstnega reda gredo zapored: velja zadnji, tudi ko prvi še potuje
  var _artRed = Promise.resolve(), _artRedN = 0;
  function artShraniVrstniRed(container) {
    var zapisi = function () { return artZapisiRed(container).catch(function (e) { toast(napakaBesedilo(e)); }).then(function () { _artRedN--; }); };
    _artRedN++; return (_artRed = _artRed.then(zapisi, zapisi));
  }
  async function artZapisiRed(container) {
    var els = [].slice.call(container.querySelectorAll('.art-row'));
    if (!els.length || !container.isConnected) return;
    // velja tudi pri vseh strankah (to bere tablica)
    var sifre = els.map(function (el) { return parseInt(el.dataset.s, 10); }).filter(function (s) { return !isNaN(s); });
    var r = await sb.rpc('cenik_vrstni_red', { p_sifre: sifre });
    if (r.error) { toast(napakaBesedilo(r.error)); artRender(); return; }   // vrstni red iz baze
    sifre.forEach(function (sif, i) {
      if (CENIKMAP[sif]) CENIKMAP[sif].sort_order = i;
      (CLANI || []).forEach(function (a) { if (a.cena_sifra === sif) a.sort_order = i; });
    });
    if (_artPrikaz) {   // ta vrstni red je že na zaslonu: živa osvežitev ga ne riše znova
      var o = JSON.parse(_artPrikaz.s), g = o[1].filter(function (x) { return x[1].indexOf(sifre[0]) >= 0; })[0];
      if (g) { g[1] = sifre; _artPrikaz.s = JSON.stringify(o); }
    }
    toast('Vrstni red je shranjen');
  }
  // Šifra artikla, ki ima v tem ceniku že isti naziv (na spremnem listu bi bila dva enaka)
  function nazivZaseden(pre, nm, sifra) {
    var x = (CENIK || []).filter(function (p) { return p.sifra !== sifra && artPrefix(p.koda) === pre && istoIme(p.naziv, nm); })[0];
    return x ? 'Ta naziv že ima ' + normId(x.koda) + '.' : '';
  }
  function artUredi(sifra) {
    var rec = CENIKMAP[sifra]; if (!rec) return;
    var osnova = cenaOdtis(rec), nazaj = function () { artVrsticaZnova(row, CENIKMAP[sifra] || rec); };
    var row = document.querySelector('.art-row[data-s="' + sifra + '"]'); if (!row) return;
    row.classList.add('art-row-edit');
    row.innerHTML = '<div class="art-edit-form">' +
      '<label class="ae-lab ae-lab-id">Šifra<input type="text" class="ae-id" maxlength="5"></label>' +
      '<label class="ae-lab ae-lab-nm">Naziv<input type="text" class="ae-nm"></label>' +
      '<label class="ae-lab ae-lab-cena">Cena (€)<input type="text" inputmode="decimal" class="ae-cena" placeholder="0,00"></label>' +
      '<label class="ae-lab ae-lab-od">Velja od<input type="date" class="ae-od"></label>' +
      '<button type="button" class="ur-save ae-save">Shrani</button><button type="button" class="cenik-x ae-cancel" title="Prekliči" aria-label="Prekliči">' + IKO_ZAPRI + '</button><p class="ur-msg" data-msg></p></div>';
    row.querySelector('.ae-nm').value = rec.naziv || '';
    row.querySelector('.ae-id').value = normId(rec.koda);
    row.querySelector('.ae-cena').value = String(rec.cena1 != null ? rec.cena1 : '').replace('.', ',');
    row.querySelector('.ae-cancel').addEventListener('click', nazaj);
    // »Velja od«: ko se cena spremeni in kadar zdajšnja ne velja od vedno. Svoj dan obdrži cena, ki še ne velja, in nepotrjena iz tega
    // meseca (popravek iste podražitve ali prvega vpisa); starejša gre med prejšnje, sicer bi nova veljala tudi za že obračunane mesece.
    var pCena = row.querySelector('.ae-cena'), pOd = row.querySelector('.ae-od'), prejOd = zadnjiOd(CENEPREJ[sifra]), odRocno = false;
    var osveziOd = function () {
      var c = vnosStevilo(pCena.value), zdaj = Number(rec.cena1) || 0, nova = c != null && !isNaN(c) && c !== zdaj;
      pOd.parentNode.hidden = !(prejOd || (nova && zdaj > 0));
      var svoj = prejOd && (prejOd > danes10() || (!rec.cena_potrjena && prejOd >= mesecPrvi(0))), nedavna = !rec.cena_potrjena && !prejOd && String(rec.updated_at || '') >= mesecPrvi(0);
      if (!odRocno) pOd.value = !nova || svoj ? prejOd : nedavna ? mesecPrvi(0) : cenaPrivzetoOd();
    };
    pCena.addEventListener('input', osveziOd); pOd.addEventListener('input', function () { odRocno = true; }); osveziOd();
    row.querySelector('.ae-save').addEventListener('click', async function () {
      var nm = imeCisto(row.querySelector('.ae-nm').value);
      var nid = normId(row.querySelector('.ae-id').value);
      var cRaw = row.querySelector('.ae-cena').value.trim();
      var gumb = this, narobe = function (bes, polje) { napakaObr(row.querySelector('[data-msg]'), bes, polje && row.querySelector(polje)); };
      if (gumb.disabled) return;
      if (!nm) return narobe('Vpiši naziv.', '.ae-nm');
      var dvojnik = !istoIme(nm, rec.naziv) && nazivZaseden(artPrefix(rec.koda), nm, sifra); if (dvojnik) return narobe(dvojnik, '.ae-nm');
      if (nid && !veljavenId(nid)) return narobe('Šifra ima 2 črki in 3 številke, na primer PV001.', '.ae-id');
      if (nid && artPrefix(rec.koda) !== '—' && artPrefix(nid) !== artPrefix(rec.koda)) return narobe('Šifre v tem ceniku imajo oznako ' + artPrefix(rec.koda) + '.', '.ae-id');
      if (nid && nid !== normId(rec.koda) && idZaseden(nid, sifra)) return narobe('Šifra ' + nid + ' že obstaja.', '.ae-id');
      var cena = vnosStevilo(cRaw);
      if (cena == null) cena = rec.cena1 || 0;
      if (isNaN(cena)) return narobe('Neveljavna cena.', '.ae-cena');
      cena = naCent(cena);
      var od = pOd.parentNode.hidden ? null : pOd.value, odNi = od !== null && cenaOdNapaka(pOd); if (odNi) return narobe(odNi, '.ae-od');
      // Shrani se le, kar je spremenjeno: cenik je lahko odprt že dlje, nova cena sodelavca mora ostati.
      var patch = {}, _spr = [], novNaziv = nm !== (rec.naziv || '');
      var cenaNova = cena !== (Number(rec.cena1) || 0) || (!!prejOd && od !== prejOd);
      if (nid && nid !== normId(rec.koda)) patch.koda = nid;
      if (!novNaziv && !cenaNova && !Object.keys(patch).length) { nazaj(); artPoShranitvi(); return; }
      var dela = function (da) { gumb.disabled = da; gumb.classList.toggle('nalaga', da); }; dela(true);
      var sv = await cenikZdaj();   // cenik je lahko odprt že ure
      if (!sv || !sv.ok || !CENIKMAP[sifra]) { dela(false); narobe(CENIKMAP[sifra] ? napakaBesedilo(sv && sv.error) : 'Artikel je medtem izbrisan.'); return; }
      if (cenaNova && cenaOdtis(CENIKMAP[sifra]) !== osnova) {   // sodelavčeve cene ne prepiši neopaženo: pokaži jo, naslednji pritisk velja
        rec = CENIKMAP[sifra]; osnova = cenaOdtis(rec); prejOd = zadnjiOd(CENEPREJ[sifra]); osveziOd(); dela(false);
        narobe('Cena je medtem ' + cenaFmt(rec.cena1) + (prejOd ? ' od ' + datum(prejOd) : '') + '.', '.ae-cena'); return;
      }
      if (Object.keys(patch).length) {
        var e1 = (await sb.from('pricelist').update(patch).eq('sifra', sifra)).error;
        if (e1) { dela(false); if (e1.code === '23505') { narobe('Šifra ' + nid + ' že obstaja.', '.ae-id'); return; } narobe(napakaBesedilo(e1)); return; }
        rec = CENIKMAP[sifra] || rec; Object.assign(rec, patch); zgradiCenikMap();   // cenik se je med vpisovanjem lahko osvežil v ozadju
      }
      if (cenaNova) {   // nova cena spet čaka na potrditev (93)
        var rc = await sb.rpc('cena_spremeni', { p_sifra: sifra, p_cena: cena, p_od: od });
        if (rc.error) { dela(false); narobe(napakaBesedilo(rc.error), '.ae-cena'); return; }
        rec = CENIKMAP[sifra] || rec; _spr.push('cena ' + (cena !== (Number(rec.cena1) || 0) ? cenaFmt(rec.cena1) + ' → ' : '') + cenaFmt(cena) + (od ? ' od ' + datum(od) : ''));
        rec.cena1 = Number(rc.data.cena1); rec.cena_potrjena = rc.data.cena_potrjena; rec.updated_at = new Date().toISOString(); CENEPREJ[sifra] = rc.data.prej || []; prejOd = zadnjiOd(CENEPREJ[sifra]);
      }
      if (novNaziv) {   // cenik, stranke in listi zadnjih treh mesecev v enem zapisu (87)
        try { await posodobiImeArtikla(sifra, nm); }
        catch (e2) { dela(false); narobe('Naziv ni spremenjen. ' + napakaBesedilo(e2), '.ae-nm'); return; }
        rec = CENIKMAP[sifra] || rec; rec.naziv = nm; _spr.unshift('naziv');
      }
      logDodaj('Artikli', 'Urejeno', 'Artikel »' + nm + '«' + (_spr.length ? ' (' + _spr.join(', ') + ')' : ''));
      toast('Artikel je shranjen'); artVrsticaZnova(row, rec); artPoShranitvi();
    });
    // Enter shrani, Esc prekliče samo vrstico (okno ostane odprto)
    row.querySelectorAll('input').forEach(function (el) { el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); row.querySelector('.ae-save').click(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); nazaj(); }
    }); });
    if (window.matchMedia('(hover:hover)').matches) { var cenaPolje = row.querySelector('.ae-cena'); cenaPolje.focus(); cenaPolje.select(); }
  }
  async function artIzbrisi(sifra) {
    var rec = CENIKMAP[sifra]; if (!rec) return;
    var ok = await potrdiModal({ naslov: 'Izbriši artikel?', sporocilo: (rec.naziv || ('#' + sifra)) + '\n\nIzbriše se tudi pri vseh strankah. Obnoviš ga lahko 30 dni.', potrdi: 'Izbriši', nevarno: true });
    if (!ok) return;
    // Najprej pri strankah (kar je na listih, baza upokoji: 84), nato v ceniku. Celi zapisi so za razveljavitev.
    var b = await sb.from('articles').select('*').eq('cena_sifra', sifra).eq('aktiven', true);
    if (b.error) { toast(napakaBesedilo(b.error)); return; }
    var e2 = (await sb.from('articles').delete().eq('cena_sifra', sifra).eq('aktiven', true)).error;
    if (e2) { toast(napakaBesedilo(e2)); return; }
    var e1 = (await sb.from('pricelist').update({ deleted_at: new Date().toISOString() }).eq('sifra', sifra)).error;
    if (e1) { if (b.data.length) await sb.from('articles').upsert(b.data); toast(napakaBesedilo(e1)); return; }
    CENIK = CENIK.filter(function (x) { return x.sifra !== sifra; }); zgradiCenikMap(); await naloziClane(true);
    logDodaj('Artikli', 'Izbrisano', 'Artikel »' + (rec.naziv || ('#' + sifra)) + '«');
    toast('Artikel je izbrisan', { besedilo: 'Razveljavi', ob: async function () {
      if (!await artIzKosa(sifra, rec.koda, rec.naziv)) return;
      if (b.data.length) { var ev = (await sb.from('articles').upsert(b.data)).error; if (ev) toast(napakaBesedilo(ev)); }
      await Promise.all([nalozicenik(true), naloziClane(true)]); logDodaj('Artikli', 'Obnovljeno', 'Artikel »' + (rec.naziv || ('#' + sifra)) + '«'); artRender();
    } });
    artRender();
  }
  // Artikel dobijo vse stranke, ki uporabljajo njegov cenik (nov ali obnovljen artikel); vrne število strank
  async function artStrankam(pre, sifra) {
    var cilj = (ORGSEZNAM || []).filter(function (o) { return strankaSkupina(o.id) === pre; }).map(function (o) { return o.id; });
    if (!cilj.length) return 0;
    var r = await sb.rpc('artikel_strankam', { p_sifra: sifra, p_orgs: cilj });
    if (r.error) throw r.error;
    await naloziClane(true);
    return (r.data || []).filter(function (x) { return x.nov; }).length;
  }
  async function artDodajNov(pre, wrap) {
    if (!wrap) return;
    var nm = imeCisto(wrap.querySelector('.art-nn-nm').value);
    var id = normId(wrap.querySelector('.art-nn-id').value) || (pre + artNextNum(pre));
    var cRaw = wrap.querySelector('.art-nn-cena').value.trim();
    var narobe = function (bes, polje) { napakaObr(wrap.querySelector('[data-msg]'), bes, polje && wrap.querySelector(polje)); };
    if (!nm) return narobe('Vpiši naziv.', '.art-nn-nm');
    if (!veljavenId(id)) return narobe('Šifra ima 2 črki in 3 številke, na primer PV001.', '.art-nn-id');
    if (pre !== '—' && artPrefix(id) !== pre) return narobe('Šifre v tem ceniku imajo oznako ' + pre + '.', '.art-nn-id');
    if (idZaseden(id, null)) return narobe('Šifra ' + id + ' že obstaja.', '.art-nn-id');
    var dvojnik = nazivZaseden(pre, nm, null); if (dvojnik) return narobe(dvojnik, '.art-nn-nm');
    var cena = vnosStevilo(cRaw) || (cRaw && isNaN(vnosStevilo(cRaw)) ? NaN : 0);
    if (isNaN(cena)) return narobe('Neveljavna cena.', '.art-nn-cena');
    cena = naCent(cena);
    var gumb = wrap.querySelector('.art-nn-btn'); if (gumb.disabled) return; gumb.disabled = true;
    var rec = { sifra: null, koda: id, naziv: nm, em: 'kos', cena1: cena, cena2: cena, org_id: null, sort_order: (CENIK ? CENIK.length : 0) };
    for (var poskus = 0; ; poskus++) {
      rec.sifra = await naslednjaSifra();
      var e = (await sb.from('pricelist').insert(rec)).error;
      if (!e) break;
      // Šifra je zasedena: vpisal jo je kdo drug ali pa prejšnji poskus, ki mu je odgovor ušel. Isti artikel obvelja.
      var ob = e.code === '23505' ? (await sb.from('pricelist').select('sifra,naziv,cena1').eq('koda', id).is('deleted_at', null).maybeSingle()).data : null;
      if (ob && ob.naziv === nm && Number(ob.cena1) === cena) { rec.sifra = ob.sifra; break; }
      if (ob || e.code !== '23505' || poskus > 2) { narobe(ob ? 'Šifra ' + id + ' že obstaja.' : napakaBesedilo(e), ob && '.art-nn-id'); gumb.disabled = false; return; }
    }
    var sifra = rec.sifra, naprej = wrap.contains(document.activeElement) && !matchMedia('(pointer:coarse)').matches;
    rec.updated_at = new Date().toISOString();
    if (!CENIKMAP[sifra]) CENIK.push(rec);
    zgradiCenikMap();
    var dodanih = 0;
    try { dodanih = await artStrankam(pre, sifra); }
    catch (e2) { toast('Artikel je v ceniku, strankam pa ni dodan. ' + napakaBesedilo(e2)); artRender(); return; }
    _artOpen = {}; _artOpen[pre] = true; logDodaj('Artikli', 'Dodano', 'Artikel »' + nm + '« (' + id + ')'); toast('Artikel je dodan' + (dodanih ? ' ' + stevilo(dodanih) + ' ' + (dodanih % 100 === 1 ? 'stranki' : dodanih % 100 === 2 ? 'strankama' : 'strankam') : '')); artRender(); artPoShranitvi();
    var nm2 = naprej && _okno && !_okno.zapiram && _okno.telo.querySelector('.art-nn-nm'); if (nm2) nm2.focus();   // naslednji artikel
  }
  // Modal »Nov cenik (skupina)«. opts.ime = predizpolnjeno ime; opts.onCreated(pre, ime)
  // se pokliče po uspešnem ustvarjanju (če ni podan, osveži pogled Artikli).
  // Oznaka šifer iz imena cenika: začetnici prvih dveh besed, sicer prvi črki; prva, ki je še prosta
  function cenikImeZasedeno(ime, pre) { return Object.keys(cenikZasedene()).some(function (k) { return k !== pre && !SKUPINE_KOS[k] && istoIme(imeSkupine(k), ime); }) ? 'Cenik s tem imenom že obstaja.' : ''; }
  function cenikZasedene() { var z = {}; (CENIK || []).forEach(function (x) { z[artPrefix(x.koda)] = 1; }); Object.keys(SKUPINE_IME).concat(Object.keys(SKUPINE_KOS)).forEach(function (k) { z[k] = 1; }); return z; }
  function cenikOznaka(ime) {
    var bes = String(ime || '').toUpperCase().split(/[^A-ZČŠŽ]+/).filter(Boolean), vse = bes.join(''), zas = cenikZasedene(), k = [];
    if (bes.length > 1) k.push(bes[0][0] + bes[1][0]);
    for (var i = 1; i < vse.length; i++) k.push(vse[0] + vse[i]);
    return k.filter(function (o) { return !zas[o]; })[0] || '';
  }
  function novCenikModal(opts) {
    opts = opts || {};
    var imeVal = opts.ime ? escape_(opts.ime) : '';
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    back.innerHTML = '<div class="sc-modal" role="dialog" aria-modal="true"><h4>Nov cenik</h4>' +
      '<label class="ur-f"><span>Ime cenika</span><input type="text" class="nc-ime" value="' + imeVal + '"></label>' +
      '<label class="ur-f"><span>Oznaka šifer</span><input type="text" class="nc-pre" maxlength="2" autocapitalize="characters" autocomplete="off" style="text-transform:uppercase"></label>' +
      '<label class="ur-f"><span>Artikli in cene</span><select class="nc-iz"><option value="">Prazen cenik</option>' + cenikMoznosti(artikliGrupe(), null, false).replace(/<option value=""[^>]*>[^<]*<\/option>$/, '') + '</select></label><p class="ur-msg" data-msg></p>' +
      '<div class="sc-modal-acts"><button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button><button type="button" class="sc-modal-btn primary" data-yes>Dodaj</button></div></div>';
    var zapri = obrazecOkno(back), msg = back.querySelector('[data-msg]');
    back._koncaj = modalVaruj(back, zapri);
    back.querySelector('.obr-telo').addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); back.querySelector('[data-yes]').click(); } });
    var pIme = back.querySelector('.nc-ime'), pPre = back.querySelector('.nc-pre'), rocno = false;
    var predlagaj = function () { if (!rocno) pPre.value = cenikOznaka(pIme.value); };
    pIme.addEventListener('input', predlagaj); pPre.addEventListener('input', function () { rocno = !!pPre.value; });
    predlagaj();
    setTimeout(function () { pIme.focus(); }, 60);
    back.querySelector('[data-yes]').addEventListener('click', async function () {
      var ime = imeCisto(back.querySelector('.nc-ime').value);
      var pre = normId(back.querySelector('.nc-pre').value);
      var btn = this, poljePre = back.querySelector('.nc-pre');
      if (!ime || cenikImeZasedeno(ime)) { napakaObr(msg, imeManjka(ime) || cenikImeZasedeno(ime), pIme); return; }
      if (!/^[A-ZČŠŽ]{2}$/.test(pre)) { napakaObr(msg, 'Oznaka ima dve črki.', poljePre); return; }
      if (cenikZasedene()[pre]) { napakaObr(msg, SKUPINE_KOS[pre] ? 'Oznako ' + pre + ' ima cenik v košu.' : 'Oznaka ' + pre + ' že obstaja.', poljePre); return; }
      btn.disabled = true;
      var r = await cenikImeShrani(pre, ime, true);
      btn.disabled = false;
      if (r.error) { napakaObr(msg, napakaBesedilo(r.error)); return; }
      SKUPINE_IME[pre] = ime;
      var iz = back.querySelector('.nc-iz').value, kop = iz ? await cenikKopiraj(iz, pre) : null;
      logDodaj('Artikli', 'Dodano', 'Cenik »' + ime + '«' + (iz && !kop.error ? ' po ceniku ' + imeCenika(iz) : ''));
      zapri();
      if (kop && kop.error) { toast('Cenik je dodan, artiklov pa ni bilo mogoče kopirati. ' + napakaBesedilo(kop.error)); artRender(); return; }
      if (typeof opts.onCreated === 'function') { opts.onCreated(pre, ime); }
      else { _artOpen = {}; _artOpen[pre] = true; toast('Cenik je dodan'); artRender(); }
    });
  }
  // Artikli drugega cenika z istimi zadnjimi tremi številkami, imeni in cenami, tudi s ceno, ki začne veljati pozneje (94).
  // Vse ali nič. Cene čakajo na potrditev.
  async function cenikKopiraj(iz, pre) {
    var r = await sb.rpc('cenik_kopiraj', { p_iz: iz, p_v: pre });
    await nalozicenik(true);
    return r;
  }
  function artNovCenik() { novCenikModal({}); }
  async function artPreimenujSkupino(pre) {
    var novo = await vnesiModal({ naslov: 'Preimenuj cenik', oznaka: 'Ime cenika', privzeto: imeSkupine(pre), potrdi: 'Shrani', preveri: function (v) { return imeManjka(v) || cenikImeZasedeno(v, pre); } });
    if (novo === null) return;
    novo = imeCisto(novo); if (novo === imeSkupine(pre)) return;
    var r = await cenikImeShrani(pre, novo);
    if (r.error) { toast(napakaBesedilo(r.error)); return; }
    logDodaj('Artikli', 'Preimenovano', 'Cenik »' + imeSkupine(pre) + '« → »' + novo + '«');
    if (novo) SKUPINE_IME[pre] = novo; else delete SKUPINE_IME[pre];
    toast('Ime cenika je shranjeno'); artRender();
  }
  // Cenik gre v koš kot en zapis: baza si zapomni ime, artikle in stranke (87) in jih vrne v enem koraku
  async function artIzbrisiSkupino(pre) {
    var arts = artikliGrupe()[pre] || [], ime = imeSkupine(pre);
    var ok = await potrdiModal({ naslov: 'Izbriši cenik?', sporocilo: ime + (arts.length ? ' · ' + sklonArtiklov(arts.length) + '\n\nIzbriše se tudi pri strankah. Obnoviš ga lahko 30 dni.' : ''), potrdi: 'Izbriši', nevarno: true });
    if (!ok) return;
    toast('Brišem cenik …');
    var r = await sb.rpc('cenik_izbrisi', { p_predpona: pre });
    if (r.error && r.error.code !== 'P0002') { toast(napakaBesedilo(r.error)); return; }   // P0002: medtem ga je izbrisal že kdo drug
    delete _artOpen[pre];
    await cenikNalozi(); artRender();
    if (r.error) { toast(napakaBesedilo(r.error)); return; }
    logDodaj('Artikli', 'Izbrisano', 'Cenik »' + ime + '«' + (arts.length ? ' (' + sklonArtiklov(arts.length) + ')' : ''));
    toast('Cenik je izbrisan', { besedilo: 'Razveljavi', ob: function () { cenikIzKosa(pre, ime).then(function (vrnjen) { if (vrnjen) artRender(); }); } });
  }
  async function cenikNalozi() { await Promise.all([nalozicenik(true), naloziClane(true), naloziSkupineImena()]); }
  async function cenikIzKosa(pre, ime) {
    var r = await sb.rpc('cenik_obnovi', { p_predpona: pre });
    if (r.error) { toast(r.error.code === '23505' ? 'Šifro iz tega cenika ima medtem drug artikel.' : napakaBesedilo(r.error)); return false; }
    await cenikNalozi();
    logDodaj('Artikli', 'Obnovljeno', 'Cenik »' + ime + '«'); toast('Cenik je obnovljen');
    return true;
  }
  // Šifro izbrisanega artikla je medtem lahko dobil drug: obnova ponudi naslednjo prosto (kot številka lista)
  async function artIzKosa(sifra, koda, naziv) {
    await cenikZdaj();
    var dvojnik = nazivZaseden(artPrefix(koda), naziv, sifra); if (dvojnik) { toast(dvojnik); return false; }
    var r = await sb.from('pricelist').update({ deleted_at: null }).eq('sifra', sifra);
    if (r.error && r.error.code === '23505') {
      var pre = artPrefix(koda), nova = pre + artNextNum(pre);
      var ok = await potrdiModal({ naslov: 'Šifra je zasedena', sporocilo: 'Šifro ' + normId(koda) + ' ima medtem drug artikel. Obnovim ga s šifro ' + nova + '?', potrdi: 'Obnovi kot ' + nova });
      if (!ok) return false;
      r = await sb.from('pricelist').update({ deleted_at: null, koda: nova }).eq('sifra', sifra);
    }
    if (r.error) { toast(napakaBesedilo(r.error)); return false; }
    return true;
  }
  // Iskanje v seznamu s kljukicami (brez šumnikov, po imenu); brez zadetka pove »Ni zadetkov«
  function seznamIsci(polje, sez, sel) {
    if (!polje) return;
    polje.addEventListener('input', function () {
      var q = iskBesede(polje.value), n = 0, p = sez.querySelector('.sez-prazno');
      sez.querySelectorAll(sel).forEach(function (l) { var t = l.querySelector('span'); l.hidden = !iskUjema(q, (t || l).textContent); if (!l.hidden) n++; });
      if (!p) { p = document.createElement('p'); p.className = 'u-sub sez-prazno'; p.textContent = 'Ni zadetkov'; sez.appendChild(p); }
      p.hidden = n > 0;
    });
  }
  // Cenik, artikli strank in stranke iz baze, preden se po njih kaj spremeni (medtem jih je lahko uredil kdo drug)
  async function cenikSveze() {
    delete _DELI.clani; var r = await Promise.all([cenikZdaj(), naloziClane(true), naloziOrge()]), c = r[0], k = r[1];
    var e = (!c || !c.ok) ? (c && c.error) || new Error('Cenika ni bilo mogoče naložiti.') : k && k.error;
    if (e) throw e;
  }
  // Artikli izbranega cenika tik pred dodelitvijo stranki (prazen seznam bi ji pobral vse artikle)
  async function cenikSifre(pre) {
    await cenikSveze();
    var s = (artikliGrupe()[pre] || []).map(function (x) { return x.sifra; });
    if (!s.length) throw new Error('Cenik je medtem izbrisan.');
    return s;
  }
  async function artDodeli(pre, gumb) {
    if (gumb.disabled) return;
    gumb.disabled = true; gumb.classList.add('nalaga');
    try { await cenikSveze(); } catch (e) { toast(napakaBesedilo(e)); return; } finally { gumb.disabled = false; gumb.classList.remove('nalaga'); }
    var arts = artikliGrupe()[pre] || []; var sifre = arts.map(function (x) { return x.sifra; });
    if (!sifre.length) { toast('Najprej dodaj artikel v cenik.'); return; }   // prazen cenik bi stranki pobral vse artikle
    var seznam = (ORGSEZNAM || []).slice().sort(function (a, b) { return (a.name || '').localeCompare(b.name || '', 'sl'); });
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    seznam.sort(function (a, b) { return (strankaSkupina(b.id) === pre) - (strankaSkupina(a.id) === pre); });   // stranke s tem cenikom najprej
    // desno zdajšnji cenik stranke: kljukica ga zamenja
    var rows = seznam.map(function (o) { var zdaj = strankaSkupina(o.id), checked = zdaj === pre; return '<label class="assign-chk"><input type="checkbox" data-org="' + o.id + '"' + (checked ? ' checked' : '') + '><span>' + escape_(o.name || '') + '</span>' + (checked ? '' : '<small>' + escape_(cenikStrankeIme(o.id)) + '</small>') + '</label>'; }).join('') || '<p class="u-sub">Ni strank</p>';
    back.innerHTML = '<div class="sc-modal sc-modal-sez" role="dialog" aria-modal="true"><h4>Stranke s tem cenikom</h4><p class="obr-pod">' + escape_(imeSkupine(pre)) + '</p>' +
      (seznam.length > 8 ? '<input type="search" class="sc-modal-input" placeholder="Iskanje strank …" aria-label="Iskanje strank" data-isci>' : '') +
      '<div class="art-chk-list">' + rows + '</div>' +
      '<div class="sc-modal-acts"><p class="ur-msg" data-msg></p><label class="ad-od" hidden>Velja od<input type="date" class="sc-modal-input"></label><button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button><button type="button" class="sc-modal-btn primary" data-yes>Shrani</button></div></div>';
    var zapri = obrazecOkno(back), isci = back.querySelector('[data-isci]'), odP = back.querySelector('.ad-od'), odI = odP.querySelector('input');
    back._koncaj = modalVaruj(back.querySelector('.art-chk-list'), zapri);
    // stranka, ki že ima drug cenik, dobi tega od izbranega dne
    odI.value = cenaPrivzetoOd();
    back.querySelector('.art-chk-list').addEventListener('change', function () { odP.hidden = ![].some.call(back.querySelectorAll('.assign-chk input'), function (c) { return c.checked && !c.defaultChecked && imaCenik(c.dataset.org); }); });
    seznamIsci(isci, back.querySelector('.art-chk-list'), '.assign-chk');
    back.querySelector('[data-yes]').addEventListener('click', async function () {
      // le spremenjene kljukice: cenik druge stranke je medtem lahko nastavil kdo drug
      var checks = [].filter.call(back.querySelectorAll('.assign-chk input'), function (c) { return c.checked !== c.defaultChecked; }), od = odP.hidden ? null : odI.value;
      if (od !== null && cenaOdNapaka(odI)) { napakaObr(back.querySelector('[data-msg]'), cenaOdNapaka(odI), odI); return; }
      zapri(); if (!checks.length) return;
      toast('Posodabljam cenike …');
      var napake = [];
      try { var c = await cenikZdaj(); if (!c || !c.ok) throw (c && c.error) || new Error('Cenika ni bilo mogoče naložiti.'); sifre = (artikliGrupe()[pre] || []).map(function (x) { return x.sifra; });
        if (!sifre.length && checks.some(function (c) { return c.checked; })) throw new Error('Cenik je medtem izbrisan.'); }
      catch (e) { toast(napakaBesedilo(e)); artRender(); return; }
      for (var i = 0; i < checks.length; i++) {
        var org = checks[i].dataset.org, zamenja = checks[i].checked && imaCenik(org);
        try {   // brez kljukice: brez cenika
          await nastaviSkupinoStranki(org, checks[i].checked ? sifre : [], zamenja ? od : null);
          logDodaj('Stranke', 'Urejeno', '»' + (ORGIME[org] || '') + '« · ' + (checks[i].checked ? imeCenika(pre) + (zamenja && od ? ' od ' + datum(od) : '') : 'Brez cenika'));
        }
        catch (e) { napake.push({ ime: ORGIME[org] || '', e: e }); }
      }
      await naloziClane(true);
      toast(napake.length ? napake.map(function (x) { return x.ime; }).join(', ') + ': ' + napakaBesedilo(napake[0].e) : 'Stranke so posodobljene');
      artRender();
    });
  }
  // Poskrbi, da ima vsaka stranka natanko vse artikle svojega cenika (doda manjkajoče).
  async function artUskladiVse() {
    var ok = await potrdiModal({ naslov: 'Uskladi artikle?', sporocilo: 'Strankam se dodajo manjkajoči artikli njihovega cenika in odstranijo odvečni.', potrdi: 'Uskladi' });
    if (!ok) return;
    toast('Usklajujem …');
    try { await cenikSveze(); } catch (e) { toast(napakaBesedilo(e)); return; }
    var grupe = artikliGrupe();
    var dodanih = 0, odstranjenih = 0, obdelanih = 0, napake = [];
    for (var oi = 0; oi < (ORGSEZNAM || []).length; oi++) {
      var org = ORGSEZNAM[oi];
      var pre = strankaSkupina(org.id);
      if (!pre) continue;
      var arts = grupe[pre] || [];
      var sifre = arts.map(function (x) { return x.sifra; });
      if (!sifre.length) continue;
      try { var r = await nastaviSkupinoStranki(org.id, sifre); dodanih += r.dodanih || 0; odstranjenih += r.odstranjenih || 0; obdelanih++; }
      catch (e) { napake.push({ ime: org.name || '', e: e }); }
    }
    await naloziClane(true);
    logDodaj('Artikli', 'Urejeno', 'Uskladitev artiklov (' + sklonStrank(obdelanih) + ', dodano: ' + sklonArtiklov(dodanih) + ')');
    toast(napake.length ? 'Ni usklajeno: ' + napake.map(function (x) { return x.ime; }).join(', ') + '. ' + napakaBesedilo(napake[0].e)
      : dodanih || odstranjenih ? [dodanih ? 'Dodano: ' + sklonArtiklov(dodanih) : '', odstranjenih ? 'Odstranjeno: ' + sklonArtiklov(odstranjenih) : ''].filter(Boolean).join(' · ') : 'Vse stranke so že usklajene.');
    artRender();
  }

  /* ══════════ UČINKOVITOST (kilaža + produktivnost) ══════════ */
  var UCEN_LISTI = null, UCEN_DOG = null, UC_TEZE = [];   // UC_TEZE: artikli brez teže v zadnjem letu (baza: teze_manjkajo)
  var _ucSort = 'kg_desc';   // Evidenca kg: <stolpec>_<smer> — ime_az|ime_za|kg_desc|kg_asc|eur_desc|eur_asc
  var _ucDonutRange = '3m', _uc3dAnim = false, _ucDonutMonth = null, _uc3dTweenFromSegs = null;
  var _ucLestEurSort = 'desc', _ucLestVse = false, _ucEvVse = false, EV_N = 10; // promet po strankah: smer; vse stranke ali prvih pet
  // Prihodek po strankah za OBSEG diagrama (Mesec/3m/Vse) — ločeno od Evidence kg.
  // Velja le za obdobje v ključu (od|do); po novem branju podatkov je »star«: ostane viden, dokler ne pride svež. napaka = ključ obdobja, ki se ni izračunalo.
  var _ucPr = { kljuc: null, fak: {}, tot: null, naKg: null, star: false, napaka: null }, _ucPrTece = null;
  function ucPrometIma() { return _ucPr.kljuc === ucDonutObdobje().key; }
  function ucPrometSme() { return arhSmeCene(); }   // znesek in €/kg: kdor vidi Fakture
  function ucDonutObdobje(r) {
    r = r || _ucDonutRange;
    if (r === 'mesec') {
      var mk = _ucDonutMonth || danes10().slice(0, 7);
      var y = parseInt(mk.slice(0, 4), 10), m = parseInt(mk.slice(5, 7), 10);
      var last = new Date(y, m, 0).getDate();
      return { od: mk + '-01', do: mk + '-' + ('0' + last).slice(-2), key: 'M|' + mk };
    }
    if (r === 'vse') return { od: '2000-01-01', do: danes10(), key: 'V|' + danes10() };
    var d = slo(), f = new Date(d.getFullYear(), d.getMonth() - 2, 1);
    return { od: f.getFullYear() + '-' + ('0' + (f.getMonth() + 1)).slice(-2) + '-01', do: danes10(), key: '3M|' + danes10() };
  }
  /* Vrstice lestvice €/kg po strankah — na osnovi OPRANEGA perila v obsegu diagrama.
     kg iz istega vira kot diagram (ucKgObseg), €/kg iz prihodka za isto obdobje. */
  var LEST_N = 5;   // toliko strank pokaže zaprt seznam
  function ucLestEurRows() {
    if (!ucPrometIma()) return _ucPr.napaka === ucDonutObdobje().key ? '<p class="u-sub" style="padding:10px 2px">Prometa ni bilo mogoče izračunati. <button type="button" class="link-btn" data-ucprznova>Poskusi znova</button></p>' : NALAGANJE;
    // Lestvica po SKUPNEM PRIHODKU (€) stranke; pod imenom kg in €/kg kot dodatek.
    var arr = Object.keys(_ucPr.fak).map(function (id) {
      var f = _ucPr.fak[id];
      return { id: id, ime: ORGIME[id] || '—', kg: f.kg, neto: f.neto, eur: (f.kg > 0 ? f.neto / f.kg : null) };
    }).filter(function (x) { return x.neto > 0 || x.kg > 0; });
    if (!arr.length) return '<p class="uc-krog-prazno">Ni podatkov v izbranem obdobju</p>';
    arr.sort(function (a, b) { return _ucLestEurSort === 'asc' ? a.neto - b.neto : b.neto - a.neto; });
    var n = arr.length;
    return (_ucLestVse ? arr : arr.slice(0, LEST_N)).map(function (o2, i) {
      return '<div class="uc-lest-row"><span class="uc-lest-rank">' + (_ucLestEurSort === 'asc' ? n - i : i + 1) + '.</span>' +
        '<span class="uc-lest-dan">' + escape_(o2.ime) + '</span>' +
        '<b class="uc-lest-v">' + cenaFmt(o2.neto) + '</b></div>';
    }).join('');
  }
  function ucPrometTot() { return ucPrometIma() ? stevilo(Math.round(_ucPr.tot)) + '\u00a0€' : _ucPr.napaka === ucDonutObdobje().key ? '—' : '<span class="stat-dots">···</span>'; }
  function ucLestSmer() {
    var asc = _ucLestEurSort === 'asc';
    return '<button type="button" class="uc-th on' + (asc ? ' gor' : '') + '" data-uclesteur aria-label="Vrstni red: ' + (asc ? 'najprej najmanjši' : 'najprej največji') + '">' + (asc ? 'Najmanjši' : 'Največji') +
      '<svg class="uc-th-p" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></button>';
  }
  function ucLestVec() {
    var n = ucPrometIma() ? Object.keys(_ucPr.fak).filter(function (id) { return _ucPr.fak[id].neto > 0 || _ucPr.fak[id].kg > 0; }).length : 0;
    return n > LEST_N ? '<button type="button" class="link-btn" data-uclestvec aria-expanded="' + _ucLestVse + '">' + (_ucLestVse ? 'Prvih ' + LEST_N : 'Vseh ' + stevilo(n)) + '</button>' : '';
  }
  // seznam prometa: nariši vrstice, smer in gumb (diagram ob njem ostane)
  function ucLestOsvezi() {
    var k = document.querySelector('#ucList .uc-lest-eur'); if (!k) return;
    k.querySelector('.uc-lest-eur-list').innerHTML = ucLestEurRows();
    k.querySelector('.uc-lest-foot').innerHTML = ucLestVec();
    k.querySelector('[data-uclesteur]').outerHTML = ucLestSmer();
    k.parentNode.classList.toggle('odprto', _ucLestVse);
  }
  async function ucNaloziPrihodekObseg() {
    var o = ucDonutObdobje();
    if (!ucPrometSme() || _ucPrTece === o.key || (_ucPr.kljuc === o.key && !_ucPr.star)) return;
    _ucPrTece = o.key;
    var nov = { kljuc: o.key, fak: {}, tot: 0, naKg: null, star: false, napaka: null }, kg = 0;
    try {
      var res = await fakZberi(o.od, o.do, null);
      if (res.error) throw res.error;
      res.skupine.forEach(function (g) { nov.fak[g.org_id] = { kg: g.kg || 0, neto: g.neto || 0 }; nov.tot += g.neto || 0; kg += g.kg || 0; });
      nov.naKg = kg > 0 ? nov.tot / kg : null;
    } catch (e) { nov = _ucPr.kljuc === o.key ? _ucPr : { kljuc: null, fak: {}, tot: null, naKg: null, star: false, napaka: o.key }; }
    if (_ucPrTece === o.key) _ucPrTece = null;
    if (ucDonutObdobje().key !== o.key) return;   // obdobje je bilo medtem zamenjano: svoj izračun že teče
    _ucPr = nov;
    var box = $('ucList'), sec = $('sec-statistika');
    if (box && sec && !sec.classList.contains('hidden')) {
      ucLestOsvezi();
      var pr = box.querySelector('.uc-promet'); if (pr) pr.innerHTML = ucPrometTot();
      /* Dopolni SAMO stolpec €/kg v Evidenci kg — ne prezidaj kartice, sicer
         prekinemo animacijo tortnega diagrama. */
      var cela = function (v) { return v != null ? cenaFmt(v) : '<span class="u-sub">—</span>'; };
      box.querySelectorAll('.uc-eur[data-org]').forEach(function (td) {
        var f = nov.fak[td.getAttribute('data-org')];
        td.innerHTML = cela(f && f.kg > 0 ? f.neto / f.kg : null);
      });
      var tt = box.querySelector('.uc-eur-tot'); if (tt) tt.innerHTML = cela(nov.naKg);
      strOsvezi();   // stroški: promet na kg in razlika
    }
  }

  async function naloziUcinek() {
    var tz = OSEBJE ? sb.rpc('teze_manjkajo', { p_od: danLocal(Date.now() - 365 * 864e5), p_do: danes10() }).then(function (r) { return r.error ? null : r.data; }, function () { return null; }) : null;
    // osebje ima v LISTI že vse liste (brez izbrisanih, živo osveženo) — brez še ene poizvedbe
    var vsi = LISTI;
    if (!OSEBJE || !Array.isArray(LISTI) || LISTI_NAPAKA) {
      var rl = await vseVrstice(function (a, b) { return sb.from('delivery_notes').select('id,org_id,doc_date,weight_kg').is('deleted_at', null).order('id').range(a, b); });
      if (rl.error) throw rl.error;
      vsi = rl.data || [];
    }
    UCEN_LISTI = vsi.filter(function (l) { return l.doc_date; }).map(function (l) { return { id: l.id, org_id: l.org_id, doc_date: l.doc_date, weight_kg: l.weight_kg }; });
    var rd = await vseVrstice(function (a, b) { return sb.from('att_events').select('id,employee_id,ts,type').order('ts', { ascending: true }).order('id').range(a, b); });
    if (rd.error) throw rd.error;
    UCEN_DOG = rd.data || [];
    UC_TEZE = (await tz) || UC_TEZE;
    _ucPr.star = true;   // tudi promet naj se izračuna znova (stari ostane viden)
  }
  // kg opranega perila med dnevoma (vključno): po strankah in skupaj
  function ucListiMed(od, doo) { return (UCEN_LISTI || []).filter(function (l) { return l.doc_date >= od && l.doc_date <= doo; }); }
  function ucKgObseg(range) { var o = ucDonutObdobje(range), m = {}; ucListiMed(o.od, o.do).forEach(function (l) { m[l.org_id] = (m[l.org_id] || 0) + (parseFloat(l.weight_kg) || 0); }); return m; }
  function ucKgOd(od, doo) { return ucListiMed(od, doo).reduce(function (s, l) { return s + (parseFloat(l.weight_kg) || 0); }, 0); }
  // Napis obdobja, ki velja za CELO stran Statistika (izbirnik Mesec / 3 meseci / Vse).
  function ucObdobjeLbl() {
    if (_ucDonutRange === 'vse') return 'ves čas';
    if (_ucDonutRange === 'mesec') return ucMesecIme(_ucDonutMonth || danes10().slice(0, 7));
    return 'zadnji 3 meseci';
  }
  // Skupni vir podatkov za Evidenco kg (tabela + izvoz): kg + €/kg po strankah.
  //
  // Prej je imela Evidenca svoj izbirnik obdobja (Dan/Mesec/Vse) in svoje branje
  // prihodka. Dve obdobji na eni strani sta se razhajali in ni bilo razvidno, katero
  // velja za katero številko. Odslej velja eno samo — tisto iz glave strani:
  // kilaža iz ucKgObseg (isti vir kot tortni diagram in stolpčni graf), €/kg pa iz
  // istega izračuna prihodka kot lestvica »Promet po strankah«.
  function ucEvidencaData() {
    var o = ucDonutObdobje();
    var mapK = ucKgObseg(_ucDonutRange) || {};
    var obKratko = _ucDonutRange === 'vse' ? 'do_' + o.do : _ucDonutRange === 'mesec' ? o.od.slice(0, 7) : o.od + '_' + o.do;
    var eurReady = ucPrometIma();
    var arr = Object.keys(mapK).map(function (id) {
      var f = eurReady ? _ucPr.fak[id] : null;
      return {
        id: id, ime: ORGIME[id] || '—', kg: mapK[id],
        eur: (f && f.kg > 0 && f.neto != null) ? f.neto / f.kg : null
      };
    }).filter(function (x) { return x.kg > 0; });
    var del = String(_ucSort || 'kg_desc').split('_'), kol = del[0], smer = del[1];
    arr.sort(function (a, b) {
      if (kol === 'ime') { var c = String(a.ime).localeCompare(String(b.ime), 'sl', { sensitivity: 'base' }); return smer === 'za' ? -c : c; }
      // Stranke brez izračunanega €/kg gredo na konec OBEH smeri: »ni podatka«
      // ni isto kot »najceneje«, prej pa je pri naraščajočem vodila prav ta skupina.
      if (kol === 'eur') {
        if (a.eur == null || b.eur == null) return (a.eur == null ? 1 : 0) - (b.eur == null ? 1 : 0);
        return smer === 'asc' ? a.eur - b.eur : b.eur - a.eur;
      }
      return smer === 'asc' ? a.kg - b.kg : b.kg - a.kg;
    });
    var kgSkup = arr.reduce(function (s, x) { return s + x.kg; }, 0);
    return {
      arr: arr, kgSkup: kgSkup, eurReady: eurReady,
      eurTot: (eurReady ? _ucPr.naKg : null),
      obLabel: _ucDonutRange === 'mesec' ? ucObdobjeLbl() : _ucDonutRange === 'vse' ? 'do ' + datum(o.do) : datum(o.od) + ' – ' + datum(o.do), obKratko: obKratko, ekljuc: o.key
    };
  }
  function ucUreSek(kljuc) { return sekDela(UCEN_DOG || [], function (d) { return d.slice(0, kljuc.length) === kljuc; }); }
  // ── Stolpčni graf se ravna po izbirniku obdobja na vrhu strani ─────────
  // Gostota se prilagodi: mesec → dnevi, 3 meseci → tedni, vse → meseci.
  function _ucK(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function _ucMesLab(mk) { var m = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'avg', 'sep', 'okt', 'nov', 'dec']; return m[+mk.slice(5, 7) - 1] + ' ' + mk.slice(2, 4); }
  // Napisi se izrišejo VSI, nato jih po dejanski meritvi toliko skrijemo, da se
  // preostali ne prekrivajo — fiksni korak tega ne zna, ker ob izrisu širine
  // kartice še ne poznamo.
  var _barsFitT = null;
  window.addEventListener('resize', function () {
    clearTimeout(_barsFitT);
    _barsFitT = setTimeout(function () { try { ucBarsFit(document); } catch (e) {} }, 150);
  });
  // Napis je celica mreže in se razpotegne čez ves stolpec, zato scrollWidth vrne
  // ŠIRINO STOLPCA, ne besedila — po njem je bil korak skoraj vedno 2, razmiki pa
  // neenakomerni. Tule izmerimo besedilo samo.
  function _barsTxtW(e) {
    try {
      var r = document.createRange();
      r.selectNodeContents(e);
      var w = r.getBoundingClientRect().width;
      return w > 0 ? w : e.scrollWidth;
    } catch (_) { return e.scrollWidth; }
  }
  var BARS_RAZMIK = 8;   // najmanjši vodoravni presledek med sosednjima napisoma (px)
  var _barsFitCakaPisave = false;
  function ucBarsFit(scope) {
    var rows = (scope || document).querySelectorAll('.bars-row');
    // Archivo se naloži šele po prvem izrisu. Dokler teče nadomestna pisava, so
    // črke drugače široke in meritev besedila zgreši — pri grafu po tednih je
    // ostal en sam napis od štirinajstih. Zato po naloženih pisavah izmerimo še
    // enkrat; takrat je status 'loaded' in se to ne ponovi.
    if (!_barsFitCakaPisave && document.fonts && document.fonts.status !== 'loaded') {
      _barsFitCakaPisave = true;
      try { document.fonts.ready.then(function () { try { ucBarsFit(document); } catch (e) {} }); } catch (e) {}
    }
    [].forEach.call(rows, function (row) {
      var cols = [].slice.call(row.querySelectorAll('.bars-col'));
      // Brez širine (skrit razdelek) bi bila meritev napačna in bi poskrili vse.
      if (!cols.length || !row.clientWidth) return;
      var colW = cols.length > 1 ? cols[1].getBoundingClientRect().left - cols[0].getBoundingClientRect().left : row.clientWidth;
      ['.bars-lab', '.bars-val'].forEach(function (sel) {
        var els = cols.map(function (c) { return c.querySelector(sel); }).filter(Boolean);
        if (!els.length) return;
        els.forEach(function (e) { e.style.visibility = ''; e.style.transform = ''; });
        var w = 1;
        els.forEach(function (e) { if (e.textContent.trim()) { var t = _barsTxtW(e); if (t > w) w = t; } });
        var step = Math.max(1, Math.ceil((w + BARS_RAZMIK) / Math.max(colW, 1)));
        if (step === 1) return;
        if (sel === '.bars-val') {
          var v = cols.map(function (c) { var b = c.querySelector('.bars-bar'); return parseFloat(b && b.style.getPropertyValue('--v')) || 0; });
          var naj = v.indexOf(Math.max.apply(null, v)), zdaj = cols.findIndex(function (c) { return c.classList.contains('zdaj'); });
          if (zdaj < 0) zdaj = cols.length - 1;
          var trk = naj !== zdaj && Math.abs(naj - zdaj) * colW < (_barsTxtW(els[naj]) + _barsTxtW(els[zdaj])) / 2 + BARS_RAZMIK;   // sosednja napisa: ostane tekoči
          els.forEach(function (e, i) { if (i !== zdaj && (i !== naj || trk)) e.style.visibility = 'hidden'; });
          // napis tekočega dne je širši od stolpca: dvigne se nad višje sosede, ki jih prekriva
          var pol = _barsTxtW(els[zdaj]) / 2 + 2, dvig = 0;
          cols.forEach(function (c, i) { if (i !== zdaj && Math.abs(i - zdaj) * colW - c.querySelector('.bars-bar').offsetWidth / 2 < pol) dvig = Math.max(dvig, v[i] - v[zdaj]); });
          if (dvig > 0) els[zdaj].style.transform = 'translateY(' + (-dvig * (parseFloat(getComputedStyle(row).getPropertyValue('--bar-max')) || 0)).toFixed(1) + 'px)';
          return;
        }
        // Zadnji stolpec je koristen (konec obdobja), a le če se ne zlepi s prejšnjim
        // prikazanim — prav zaradi tega sta se prej dotikala »367« in »—«.
        var zadnji = els.length - 1;
        var zadnjiPoKoraku = Math.floor(zadnji / step) * step;
        var kaziZadnjega = (zadnji - zadnjiPoKoraku) * colW >= w + BARS_RAZMIK;
        els.forEach(function (e, i) {
          var kaze = (i % step === 0) || (i === zadnji && kaziZadnjega);
          if (!kaze) e.style.visibility = 'hidden';
        });
      });
    });
  }
  function ucSerija(range) {
    var obd = ucDonutObdobje(range), listi = ucListiMed(obd.od, obd.do);
    var rows = [], naslov = '', idx = {}, zdaj = null;   // zdaj = tekoči dan/teden/mesec (poudarjen stolpec, kot na Domov)
    if (range === 'mesec') {
      var mk = _ucDonutMonth || danes10().slice(0, 7);
      var dni = new Date(+mk.slice(0, 4), +mk.slice(5, 7), 0).getDate();
      for (var i = 1; i <= dni; i++) { var k = mk + '-' + ('0' + i).slice(-2); rows.push({ key: k, lab: String(i), kg: 0, opis: datum(k) }); }
      rows.forEach(function (o) { idx[o.key] = o; });
      listi.forEach(function (l) { if (idx[l.doc_date]) idx[l.doc_date].kg += (parseFloat(l.weight_kg) || 0); });
      naslov = 'Teža po dnevih'; zdaj = danes10();
    } else if (range === 'vse') {
      var kljuci = listi.map(function (l) { return l.doc_date.slice(0, 7); }).sort();
      if (!kljuci.length) return { rows: [], naslov: 'Teža po mesecih' };
      var kon = kljuci[kljuci.length - 1], cy = +kljuci[0].slice(0, 4), cm = +kljuci[0].slice(5, 7);
      while (cy * 12 + cm <= +kon.slice(0, 4) * 12 + +kon.slice(5, 7)) {
        var mk2 = cy + '-' + ('0' + cm).slice(-2);
        rows.push({ key: mk2, lab: _ucMesLab(mk2), kg: 0, opis: ucMesecIme(mk2) });
        cm++; if (cm > 12) { cm = 1; cy++; }
      }
      rows.forEach(function (o) { idx[o.key] = o; });
      listi.forEach(function (l) { var km = l.doc_date.slice(0, 7); if (idx[km]) idx[km].kg += (parseFloat(l.weight_kg) || 0); });
      naslov = 'Teža po mesecih'; zdaj = danes10().slice(0, 7);
    } else {
      var d = slo(), fl = new Date(d.getFullYear(), d.getMonth() - 2, 1);
      var st = new Date(fl); st.setDate(st.getDate() - ((st.getDay() + 6) % 7));
      for (var c = new Date(st); c <= d; c.setDate(c.getDate() + 7)) {
        var z1 = c < fl ? fl : c, k1 = _ucK(z1), e = new Date(c); e.setDate(e.getDate() + 6);
        rows.push({ key: k1, kon: _ucK(e), lab: z1.getDate() + '. ' + (z1.getMonth() + 1) + '.', kg: 0, opis: 'teden ' + datum(k1) + ' – ' + datum(_ucK(e)) });
      }
      listi.forEach(function (l) {
        var kd = l.doc_date;
        for (var j = rows.length - 1; j >= 0; j--) { if (kd >= rows[j].key && kd <= rows[j].kon) { rows[j].kg += (parseFloat(l.weight_kg) || 0); break; } }
      });
      naslov = 'Teža po tednih'; zdaj = rows.length ? rows[rows.length - 1].key : null;
    }
    return { rows: rows, naslov: naslov, zdaj: zdaj };
  }
  function ucUreSekObseg(range) {
    if (range === 'mesec') return ucUreSek(_ucDonutMonth || danes10().slice(0, 7));
    if (range === 'vse') return ucUreSek('');
    var d = slo(), fl = new Date(d.getFullYear(), d.getMonth() - 2, 1);
    return ucUreSekOd(_ucK(fl));
  }
  function ucUreSekOd(odKljuc) { return sekDela(UCEN_DOG || [], function (d) { return d >= odKljuc; }); }
  function ucMesecIme(mk) { var p = mk.split('-'); var mes = ['januar', 'februar', 'marec', 'april', 'maj', 'junij', 'julij', 'avgust', 'september', 'oktober', 'november', 'december']; return (mes[parseInt(p[1], 10) - 1] || '') + ' ' + p[0]; }
  function fmtStevilo1(n) { return (Math.round((n || 0) * 10) / 10).toLocaleString('sl-SI', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: 'always' }); }
  /* ══════════ DELEŽ KG PO STRANKAH — ploščat krog (prej 3D, ki je deleže popačil) ══════════
     Najvišjih 5 strank + »Ostalo« (sivo). Barva sledi stranki, ne mestu: stranke, ki so največje v celem obdobju,
     imajo stalno barvo (Mesec / 3 meseci / Vse); paleta preverjena za barvno slepoto (dataviz validator, svetlo
     in temno). Sredina: skupaj kg, ob dotiku/miški ime in delež. Seznam ob krogu nosi vse številke (tudi brez barv). */
  var KROG_N = 5;
  function ucDonutSegs(range) {
    var map = ucKgObseg(range) || {};
    var arr = Object.keys(map).map(function (id) { return { id: id, ime: ORGIME[id] || '—', kg: map[id] }; }).filter(function (x) { return x.kg > 0; }).sort(function (a, b) { return b.kg - a.kg; });
    var total = arr.reduce(function (s, x) { return s + x.kg; }, 0);
    if (!total) return { segs: [], total: 0 };
    var vse = ucKgObseg('vse') || {};
    var stalni = Object.keys(vse).sort(function (a, b) { return (vse[b] || 0) - (vse[a] || 0); }).slice(0, KROG_N);
    var prikaz = arr.slice(0, KROG_N), zasedeni = {};
    prikaz.forEach(function (x) { var ix = stalni.indexOf(x.id); if (ix >= 0) { x.slot = ix + 1; zasedeni[x.slot] = 1; } });
    var prosti = [1, 2, 3, 4, 5].filter(function (n) { return !zasedeni[n]; });
    prikaz.forEach(function (x) { if (!x.slot) x.slot = prosti.shift(); });
    var segs = prikaz.map(function (x) { return { ime: x.ime, kg: x.kg, slot: x.slot }; });
    var ostalo = total - segs.reduce(function (s, x) { return s + x.kg; }, 0);
    if (ostalo > 0.0001) segs.push({ ime: 'Ostalo', kg: ostalo, slot: 0, n: arr.length - prikaz.length });
    return { segs: segs, total: total };
  }
  var _uc3dRAF = null;   // združljivost: ni več animacije po okvirjih
  function ucKrogHtml(d) {
    if (!d.total) return '<p class="uc-krog-prazno">Ni podatkov v izbranem obdobju</p>';
    var R = 78, C = 2 * Math.PI * R, rez = d.segs.length > 1 ? 2.4 : 0, off = 0, krogi = '';
    d.segs.forEach(function (sg, i) {
      var len = sg.kg / d.total * C, vid = Math.max(0.6, len - rez);
      krogi += '<circle class="uc-krog-s" aria-hidden="true" data-i="' + i + '" cx="100" cy="100" r="' + R + '" style="stroke:var(--krog-' + sg.slot + ');stroke-dasharray:' + vid.toFixed(2) + ' ' + (C - vid).toFixed(2) + ';stroke-dashoffset:' + (-off).toFixed(2) + '"/>';
      off += len;
    });
    var vrste = d.segs.map(function (sg, i) {
      var pct = sg.kg / d.total * 100;
      return '<li class="uc-krog-v" data-i="' + i + '" tabindex="0"><span class="uc-krog-pika" style="background:var(--krog-' + sg.slot + ')"></span>' +
        '<span class="uc-krog-ime">' + escape_(sg.ime) + (sg.n ? '<span class="uc-krog-n"> · ' + sg.n + '</span>' : '') + '</span>' +
        '<span class="uc-krog-kg">' + escape_(fmtKg(sg.kg)) + '</span><b class="uc-krog-pct">' + (pct < 1 ? '<1' : Math.round(pct)) + ' %</b></li>';
    }).join('');
    return '<div class="uc-krog"><div class="uc-krog-g">' +
      '<svg class="uc-krog-svg" viewBox="0 0 200 200" role="img" aria-label="Delež kg po strankah"><defs><mask id="ucKrogMaska"><circle class="uc-krog-maska" cx="100" cy="100" r="' + R + '" style="stroke-dasharray:' + C.toFixed(2) + ';stroke-dashoffset:0"/></mask></defs>' +
      '<g mask="url(#ucKrogMaska)" transform="rotate(-90 100 100)">' + krogi + '</g></svg>' +
      '<div class="uc-krog-sred" aria-live="polite"><b class="uc-krog-st"></b><span class="uc-krog-op"></span></div></div>' +
      '<ol class="uc-krog-leg">' + vrste + '</ol></div>';
  }
  function ucKrogPovezi(stage, d, animiraj) {
    var root = stage.querySelector('.uc-krog'); if (!root) return;
    var st = root.querySelector('.uc-krog-st'), op = root.querySelector('.uc-krog-op');
    function poudari(i) {
      root.classList.toggle('hot', i != null);
      root.querySelectorAll('[data-i]').forEach(function (el) { el.classList.toggle('on', i != null && el.dataset.i === String(i)); });
      if (i == null) { st.textContent = op.textContent = ''; return; }
      var sg = d.segs[+i]; st.textContent = Math.round(sg.kg / d.total * 100) + ' %'; op.textContent = sg.ime;
    }
    root.querySelectorAll('[data-i]').forEach(function (el) {
      el.addEventListener('pointerenter', function () { poudari(el.dataset.i); });
      el.addEventListener('pointerleave', function () { poudari(null); });
      el.addEventListener('focus', function () { poudari(el.dataset.i); });
      el.addEventListener('blur', function () { poudari(null); });
      el.addEventListener('click', function () { poudari(root.querySelector('[data-i="' + el.dataset.i + '"].on.uc-krog-s') && el.classList.contains('uc-krog-s') ? null : el.dataset.i); });
    });
    var reduce = manjGibanja();
    if (_ucKrogIo) { _ucKrogIo.disconnect(); _ucKrogIo = null; }
    // osvežitev, ko krog še čaka na vstop, ga ne sme pokazati končanega
    if ((animiraj || _ucKrogCaka) && !reduce) {   // krog se izriše v smeri urinega kazalca, seznam se pojavi za njim
      var m = root.querySelector('.uc-krog-maska'), C = parseFloat(m.style.strokeDasharray);
      m.style.strokeDashoffset = C; root.classList.add('vstop');
      var zacni = function () {
        _ucKrogCaka = false; _uc3dMirno = Date.now() + 1000;   // osvežitev s svežimi podatki počaka konec animacije (ucPoAnimaciji)
        requestAnimationFrame(function () { requestAnimationFrame(function () { m.style.transition = 'stroke-dashoffset .9s cubic-bezier(.22,.61,.36,1)'; m.style.strokeDashoffset = 0; root.classList.remove('vstop'); }); });
      };
      if (!window.IntersectionObserver) { zacni(); return; }
      // krog je lahko pod robom zaslona: brez čakanja bi se animiral neviden in uporabnik bi ga videl že končanega
      _ucKrogCaka = true;
      _ucKrogIo = new IntersectionObserver(function (v, io) { if (!v[v.length - 1].isIntersecting) return; io.disconnect(); _ucKrogIo = null; zacni(); }, { threshold: .35 });
      _ucKrogIo.observe(root);
    }
  }
  var _ucKrogIo = null, _ucKrogCaka = false;
  window.addEventListener('beforeprint', function () { var m = document.querySelector('.uc-krog.vstop .uc-krog-maska'); if (m) { m.style.strokeDashoffset = 0; m.closest('.uc-krog').classList.remove('vstop'); } });
  function uc3dAnimate(stage, range, animate) { var d = ucDonutSegs(range); stage.innerHTML = ucKrogHtml(d); ucKrogPovezi(stage, d, animate); }
  function uc3dTween(stage, from, to) { stage.innerHTML = ucKrogHtml(to); ucKrogPovezi(stage, to, true); }
  // Odtis podatkov Statistike: ali se je po osvežitvi v ozadju kaj spremenilo.
  function ucOdtis() {
    var kg = 0; (UCEN_LISTI || []).forEach(function (l) { kg += parseFloat(l.weight_kg) || 0; });
    var dog = UCEN_DOG || [];
    return [(UCEN_LISTI || []).length, Math.round(kg * 100), dog.length, dog.length ? dog[dog.length - 1].id : '', ucBrezTeze()].join('|');
  }
  // Animacija diagrama se je včasih pokvarila: (1) osvežitev v ozadju je diagram izrisala
  // znova sredi animacije (skok na konec), (2) prednalaganje in odprtje razdelka sta hkrati
  // nalagala in izrisovala (animacija je skočila ali stekla dvakrat). Zdaj: ena poizvedba
  // naenkrat (ucNalozi), izriše le zadnji klic (_ucGen), osvežitev počaka konec animacije.
  var _ucNal = null, _ucGen = 0, _uc3dMirno = 0;
  // ── Kosi brez teže ── Artikel pri stranki nima teže, zato njegovi kosi štejejo 0 kg: teža, teža na uro in €/kg so napačni.
  // Ena teža na ime velja za vse stranke, kjer manjka; baza sproti popravi težo listov. Pod odstotkom vseh kosov ne moti.
  function ucBrezTeze() { return UC_TEZE.reduce(function (s, x) { return s + Number(x.kosov || 0); }, 0); }
  function ucTezeObv() {
    var n = ucBrezTeze(); if (!n || !OSEBJE) return '';
    if (n < .01 * LISTI.reduce(function (s, l) { return s + (l.total_pieces || 0); }, 0)) return '';
    return '<button type="button" class="preg-status ps-warn ps-klik uc-teze" data-ucteze><span class="ps-bes">' + sklonKosov(n) + ' brez teže</span> <span class="ps-akc">Vpiši</span></button>';
  }
  function tezeOdpri() {
    if (!UC_TEZE.length || document.querySelector('.tz-modal')) return;
    var vrste = UC_TEZE.slice(), back = document.createElement('div'); back.className = 'sc-modal-back';
    back.innerHTML = '<div class="sc-modal tz-modal" role="dialog" aria-modal="true"><h4>Manjkajoče teže</h4><div class="tz-sez"><div class="tz-vr tz-gl"><span>' + sklonArtiklov(vrste.length) + '</span><span>Teža (kg)</span></div>' +
      vrste.map(function (x, i) {
        var od = tezaVnos(x.najmanj), doo = tezaVnos(x.najvec);
        return '<label class="tz-vr"><span class="tz-ime"><b>' + escape_(x.ime) + '</b><span>' + sklonStrank(x.strank) + ' · ' + sklonKosov(Number(x.kosov)) + (od ? ' · drugje ' + od + (od === doo ? '' : '–' + doo) + '\u00a0kg' : '') + '</span></span>' +
          '<input type="text" class="sc-modal-input" inputmode="decimal" autocomplete="off" data-i="' + i + '" value="' + (od === doo ? od : '') + '" placeholder="0,00" aria-label="Teža v kg: ' + escape_(x.ime) + '"></label>';
      }).join('') + '</div><p class="ur-msg" data-msg></p><div class="sc-modal-acts obr-akc"><button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button><button type="button" class="sc-modal-btn primary" data-yes>Shrani</button></div></div>';
    var zapri = obrazecOkno(back), msg = back.querySelector('[data-msg]');
    back._koncaj = modalVaruj(back, zapri);
    back.querySelector('[data-yes]').addEventListener('click', async function () {
      var btn = this, polja = [].slice.call(back.querySelectorAll('.tz-sez input')), teze = [], slabo = null;
      polja.forEach(function (p) {
        var t = vnosStevilo(p.value); if (t == null || slabo) return;
        if (!(t > 0 && t <= 50)) { slabo = p; return; }
        teze.push({ i: +p.dataset.i, teza: t, artikli: vrste[+p.dataset.i].artikli });
      });
      if (slabo) { napakaObr(msg, 'Neveljavna teža', slabo); return; }
      if (!teze.length) { napakaObr(msg, 'Vpiši vsaj eno težo', polja[0]); return; }
      napakaObr(msg, ''); btn.disabled = true; btn.classList.add('nalaga');
      var p_teze = teze.map(function (x) { return { teza: x.teza, artikli: x.artikli }; }), r = await sb.rpc('teze_vpisi', { p_teze: p_teze });
      if (r.error) { napakaObr(msg, napakaBesedilo(r.error)); btn.disabled = false; btn.classList.remove('nalaga'); return; }
      var ze = r.data === 0, nekaj = !ze && r.data < p_teze.reduce(function (s, x) { return s + x.artikli.length; }, 0);
      if (!ze) logDodaj('Artikli', 'Urejeno', 'Manjkajoče teže · ' + teze.slice(0, 5).map(function (x) { return vrste[x.i].ime + ' ' + tezaVnos(x.teza) + ' kg'; }).join(', ') + (teze.length > 5 ? ' in še ' + (teze.length - 5) : ''));
      zapri();
      var osvezi = async function (nazaj) {
        pozabiDeli(); await Promise.all([naloziClane(true), zivOsveziListe()]);
        if (_secZdaj !== 'statistika') return;
        var prej = ucDonutSegs(_ucDonutRange);
        try { await ucNalozi(); } catch (e) { return; }
        _uc3dTweenFromSegs = prej; _uc3dAnim = false; ucRender();   // diagram se le preoblikuje
      };
      if (ze) toast('Teže je medtem vpisal že nekdo drug');
      else toast(nekaj ? 'Nekatere teže je medtem vpisal že nekdo drug' : teze.length === 1 ? 'Teža je shranjena' : 'Teže so shranjene', { besedilo: 'Razveljavi', ob: async function () {
        var z = await sb.rpc('teze_vpisi', { p_teze: p_teze, p_razveljavi: true });
        if (z.error) { toast(napakaBesedilo(z.error)); return; }
        logDodaj('Artikli', 'Razveljavljeno', 'Manjkajoče teže'); await osvezi(true);
      } });
      await osvezi(false);
    });
  }
  function ucNalozi() {
    if (!_ucNal) _ucNal = naloziUcinek().then(function (v) { _ucNal = null; return v; }, function (e) { _ucNal = null; throw e; });
    return _ucNal;
  }
  function ucPoAnimaciji(fn) {
    var t0 = Date.now();
    (function cakaj() {
      if ((_uc3dRAF || _ucKrogCaka || Date.now() < _uc3dMirno) && Date.now() - t0 < 8000) { setTimeout(cakaj, 120); return; }
      fn();
    })();
  }
  /* ══════════ STROŠKI NA KG (5.10) — Statistika, čisto spodaj ══════════
     Za isto obdobje kot ostala Statistika (Mesec / 3 meseci / Vse): stroški skupaj in na kg opranega perila,
     zraven promet na kg (brez DDV) in razlika; razčlenitev po vrstah s porabo na kg (l vode/kg, kWh/kg …).
     Gorivo se vzame iz razdelka Gorivo (brez DDV) — ne vpisuje se dvakrat. Vidi in vpisuje vodstvo (kot Gorivo). */
  var STROSKI = null, _strNal = null, _strNapaka = null;
  var STR_VRSTE = [['sredstva', 'Pralna sredstva', 'kg'], ['voda', 'Voda', 'm3'], ['elektrika', 'Elektrika', 'kwh'], ['plin', 'Plin', 'm3'],
    ['servis', 'Servis in vzdrževanje', ''], ['najemnina', 'Najemnina', ''], ['place', 'Plače', ''], ['drugo', 'Drugo', '']];
  var STR_ENOTE = { l: 'l', kg: 'kg', m3: 'm³', kwh: 'kWh' };
  function strVrsta(v) { var x = STR_VRSTE.filter(function (r) { return r[0] === v; })[0]; return x ? x[1] : v; }
  function strSme() { return JE_SUPER(); }   // enako kot app.sme_gorivo
  function eurNaKg(v) { return (Number(v) || 0).toLocaleString('sl-SI', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + '\u00a0€'; }
  function strNalozi() {
    if (!strSme()) return Promise.resolve(null);
    if (_strNal) return _strNal;
    _strNal = (async function () {
      var gorP = sme('gorivo', 'r') ? naloziGorivo().then(null, function () {}) : null;   // brez goriva so stroški vseeno uporabni
      var r = await vseVrstice(function (a, b) { return sb.from('stroski').select('id,datum,vrsta,opis,znesek,kolicina,enota,avtor').is('deleted_at', null).order('datum', { ascending: false }).order('id').range(a, b); });
      if (r.error) throw r.error;
      STROSKI = (r.data || []).map(function (x) { return Object.assign({}, x, { znesek: parseFloat(x.znesek) || 0, kolicina: x.kolicina == null ? null : parseFloat(x.kolicina) }); });
      await gorP; _strNapaka = null;
      return STROSKI;
    })().catch(function (e) { if (STROSKI === null) _strNapaka = e; throw e; }).finally(function () { _strNal = null; });
    return _strNal;
  }
  // Prvi mesec, za katerega stroške poznamo: prej na kg ne pove ničesar (»Vse« bi delilo decembrske stroške z letom perila).
  // Gorivo ima svoj razdelek in se je lahko začelo vpisovati prej: samo zase ne pove, koliko stane kilogram.
  function strZacetek() {
    var d = (STROSKI && STROSKI.length ? STROSKI : GORIVO || []).map(function (x) { return x.datum; }).filter(Boolean).sort()[0];
    return d ? d.slice(0, 7) + '-01' : '';
  }
  // poraba na kg opranega perila (enota → prikaz)
  function strPoraba(kol, enota, kg) {
    if (!kol || !enota) return '';
    var na = !kg ? '' : enota === 'm3' ? ' · ' + fmtStevilo1(kol * 1000 / kg) + '\u00a0l/kg' : enota === 'kwh' ? ' · ' + (kol / kg).toLocaleString('sl-SI', { maximumFractionDigits: 2 }) + '\u00a0kWh/kg'
      : enota === 'kg' ? ' · ' + fmtStevilo1(kol * 1000 / kg) + '\u00a0g/kg' : enota === 'l' ? ' · ' + fmtStevilo1(kol * 1000 / kg) + '\u00a0ml/kg' : '';
    return kol.toLocaleString('sl-SI', { maximumFractionDigits: 2, useGrouping: 'always' }) + '\u00a0' + STR_ENOTE[enota] + na;
  }
  function strHtml(kg) {
    if (!strSme()) return '';
    var o = ucDonutObdobje(), vObd = function (d) { return d >= o.od && d <= o.do; };
    var glava = '<div class="pris-h"><h3 class="sec-h">Stroški</h3>' +
      '<span class="pris-hbtns"><button type="button" class="cgrp-btn uc-str-novo tb-ikona" title="Dodaj strošek" aria-label="Dodaj strošek">' + IKO_T_PLUS + '</button></span></div>';
    if (STROSKI === null) return '<div class="pris-card uc-stroski">' + glava + (_strNapaka ? '<p class="u-sub uc-str-prazno">' + escape_(napakaKratko(_strNapaka)) + ' <button type="button" class="link-btn" data-strznova>Poskusi znova</button></p>' : NALAGANJE) + '</div>';
    var zac = strZacetek(); if (zac > o.od) kg = ucKgOd(zac, o.do);
    var vnosi = STROSKI.filter(function (x) { return vObd(x.datum); });
    var po = {};
    vnosi.forEach(function (x) {
      var g = po[x.vrsta] || (po[x.vrsta] = { ime: strVrsta(x.vrsta), eur: 0, kol: {}, n: 0 });
      g.eur += x.znesek; g.n++;
      if (x.kolicina && x.enota) g.kol[x.enota] = (g.kol[x.enota] || 0) + x.kolicina;
    });
    var gor = (GORIVO || []).filter(function (x) { return vObd(x.datum); });
    var gorEur = function (g) { return g.reduce(function (s, x) { return s + gorNeto(x.znesek, x.ddv); }, 0); };
    if (gor.length) po.gorivo = { ime: 'Gorivo', eur: gorEur(gor), eurKg: gorEur(gor.filter(function (x) { return x.datum >= zac; })), kol: { l: gor.reduce(function (s, x) { return s + (x.litri || 0); }, 0) }, n: gor.length, iz: 'Gorivo' };
    var sestej = function (kaj) { return Object.keys(po).reduce(function (s, k) { return s + kaj(po[k]); }, 0); }, zaKg = function (g) { return g.eurKg != null ? g.eurKg : g.eur; };
    var skupaj = sestej(function (g) { return g.eur; });
    var promet = ucPrometIma() ? _ucPr.naKg : null;
    var naKg = kg > 0 ? sestej(zaKg) / kg : null;
    var povz = skupaj > 0
      ? '<div class="stat-grid uc-str-povz">' + [['Stroški brez DDV', stevilo(Math.round(skupaj)) + '\u00a0€'], ['Stroški na kg', naKg != null ? eurNaKg(naKg) : '—'],
          ['Promet na kg', promet != null ? eurNaKg(promet) : ucPrometIma() || _ucPr.napaka === o.key ? '—' : '<span class="stat-dots">···</span>'], ['Razlika na kg', promet != null && naKg != null ? eurNaKg((Math.round(promet * 1000) - Math.round(naKg * 1000)) / 1000) : '—', promet != null && naKg != null && promet < naKg]]
          .map(function (x) { return '<div class="stat"><div class="stat-num' + (x[2] ? ' uc-str-minus' : '') + '">' + x[1] + '</div><div class="stat-lab">' + x[0] + '</div></div>'; }).join('') + '</div>'
      : '';
    var vrste = Object.keys(po).sort(function (a, b) { return po[b].eur - po[a].eur; });
    var tbl = vrste.length ? '<div class="gor-scroll"><table class="pris-tbl uc-str-tbl"><thead><tr><th>Vrsta</th><th>Znesek</th><th>€/kg</th><th class="uc-str-por">Poraba</th></tr></thead><tbody>' +
      vrste.map(function (k) {
        var g = po[k], por = Object.keys(g.kol).map(function (e) { return strPoraba(g.kol[e], e, g.iz ? 0 : kg); }).join(', ');   // gorivo: le litri (na kg perila nima pomena)
        return '<tr><td>' + (g.iz && smeRazdelek('gorivo') ? '<button type="button" class="uc-str-gor">' + escape_(g.ime) + '<span class="chev" aria-hidden="true">›</span></button>' : escape_(g.ime)) + (por ? '<span class="uc-str-por-m">' + escape_(por) + '</span>' : '') + '</td><td class="pris-ure">' + cenaFmt(g.eur) + '</td><td class="pris-ure">' + (kg > 0 ? eurNaKg(zaKg(g) / kg) : '') + '</td><td class="uc-str-por">' + escape_(por) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '';
    var seznam = vnosi.length ? '<details class="uc-str-vnosi"><summary>Vnosi · ' + stevilo(vnosi.length) + '</summary><div class="gor-scroll"><table class="pris-tbl uc-str-tbl"><tbody>' +
      vnosi.map(function (x) {
        return '<tr class="uc-str-vrst" data-str="' + escape_(x.id) + '" tabindex="0"><td>' + escape_(datum(x.datum)) + '</td><td>' + escape_(strVrsta(x.vrsta)) + (x.opis ? ' <span class="u-sub">· ' + escape_(x.opis) + '</span>' : '') + '</td>' +
          '<td class="pris-ure">' + cenaFmt(x.znesek) + '</td><td class="uc-str-por">' + escape_(x.kolicina && x.enota ? strPoraba(x.kolicina, x.enota, 0) : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></details>' : '';
    var prazno = !vrste.length ? '<p class="uc-krog-prazno">V tem obdobju ni vnesenih stroškov</p>' : '';
    return '<div class="pris-card uc-stroski">' + glava + povz + tbl + prazno + seznam + '</div>';
  }
  function strVezi(box) {
    var k = box.querySelector('.uc-stroski'); if (!k) return;
    var gor = k.querySelector('.uc-str-gor'); if (gor) gor.addEventListener('click', function () { pojdi('gorivo'); });
    var zn = k.querySelector('[data-strznova]'); if (zn) zn.addEventListener('click', function () { _strNapaka = null; strOsvezi(); strNalozi().then(strOsvezi, strOsvezi); });
    var n = k.querySelector('.uc-str-novo'); if (n) n.addEventListener('click', function () { strObrazec(null); });
    k.querySelectorAll('[data-str]').forEach(function (tr) {
      var odpri = function () { var x = (STROSKI || []).filter(function (s) { return s.id === tr.dataset.str; })[0]; if (x) strObrazec(x); };
      tr.addEventListener('click', odpri); tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') odpri(); });
    });
  }
  // osveži le kartico stroškov (diagram nad njo se ne izriše znova)
  function strOsvezi() {
    var box = $('ucList'), k = box && box.querySelector('.uc-stroski'); if (!k || typeof _strKgObd !== 'number') return;
    var odprto = !!(k.querySelector('.uc-str-vnosi') || {}).open;
    k.outerHTML = strHtml(_strKgObd);
    var nov = box.querySelector('.uc-stroski'); if (nov && odprto) { var d = nov.querySelector('.uc-str-vnosi'); if (d) d.open = true; }
    strVezi(box);
  }
  var _strKgObd = null;
  // Le polja, ki jih je okno spremenilo: kar je medtem popravil kdo drug, ostane
  function leSpremenjeno(novo, staro) {
    var o = {}, t = function (x) { return x == null ? '' : String(x); };
    Object.keys(novo).forEach(function (k) { if (t(novo[k]) !== t(staro[k])) o[k] = novo[k]; });
    return o;
  }
  function strObrazec(rec) {
    var nov = !rec;
    var vrstaOpc = STR_VRSTE.map(function (v) { return '<option value="' + v[0] + '"' + (rec && rec.vrsta === v[0] ? ' selected' : '') + '>' + v[1] + '</option>'; }).join('');
    var enotaOpc = function (izb) { return '<option value="">—</option>' + Object.keys(STR_ENOTE).map(function (e) { return '<option value="' + e + '"' + (izb === e ? ' selected' : '') + '>' + STR_ENOTE[e] + '</option>'; }).join(''); };
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    back.innerHTML = '<div class="sc-modal str-modal" role="dialog" aria-modal="true"><h4>' + (nov ? 'Nov strošek' : 'Uredi strošek') + '</h4><div class="ur-form">' +
      '<label class="ur-f"><span>Vrsta</span><select data-vrsta>' + vrstaOpc + '</select></label>' +
      '<div class="ur-grid nl-2"><label class="ur-f"><span>Datum</span><input type="date" data-datum value="' + escape_(nov ? [ucDonutObdobje().do, danes10()].sort()[0] : rec.datum) + '"></label>' +
      '<label class="ur-f"><span>Znesek brez DDV (€)</span><input type="text" inputmode="decimal" autocomplete="off" data-znesek value="' + (nov ? '' : vnosZapis(rec.znesek, 2)) + '"></label></div>' +
      '<div class="ur-grid nl-2"><label class="ur-f"><span>Količina</span><input type="text" inputmode="decimal" autocomplete="off" data-kolicina value="' + (nov ? '' : vnosZapis(rec.kolicina)) + '"></label>' +
      '<label class="ur-f"><span>Enota</span><select data-enota>' + enotaOpc(nov ? 'kg' : rec.enota) + '</select></label></div>' +
      '<label class="ur-f"><span>Opis</span><input type="text" data-opis maxlength="200" value="' + escape_(nov ? '' : rec.opis || '') + '"></label>' +
      '<p class="u-sub ur-msg" data-msg role="status" aria-live="polite"></p></div>' +
      '<div class="sc-modal-acts">' + (nov ? '' : '<button type="button" class="sc-modal-btn danger" data-brisi>Izbriši</button>') +
      '<button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button><button type="button" class="sc-modal-btn primary" data-yes>' + (nov ? 'Dodaj' : 'Shrani') + '</button></div></div>';
    var zapri = obrazecOkno(back), g = function (s) { return back.querySelector(s); };
    // privzeta enota po vrsti (voda m³, elektrika kWh …), dokler je uporabnik ne izbere sam
    var enotaRocno = !nov;
    g('[data-enota]').addEventListener('change', function () { enotaRocno = true; });
    g('[data-vrsta]').addEventListener('change', function () { if (enotaRocno) return; var v = STR_VRSTE.filter(function (r) { return r[0] === g('[data-vrsta]').value; })[0]; g('[data-enota]').value = v ? v[2] : ''; });
    if (nov) g('[data-vrsta]').dispatchEvent(new Event('change'));
    back._koncaj = modalVaruj(back, zapri);
    g('[data-yes]').addEventListener('click', async function () {
      var btn = this, msg = g('[data-msg]'), zn = vnosZnesek(g('[data-znesek]').value);
      if (zn == null || !(zn >= 0)) { napakaObr(msg, 'Vpiši znesek.', g('[data-znesek]')); return; }
      var kol = vnosZnesek(g('[data-kolicina]').value);
      if (kol != null && !(kol >= 0)) { napakaObr(msg, 'Količina ni veljavna.', g('[data-kolicina]')); return; }
      var dNi = datumNapaka(g('[data-datum]'), 0), dat = g('[data-datum]').value;
      if (dNi) { napakaObr(msg, dNi, g('[data-datum]')); return; }
      var zapis = { datum: dat, vrsta: g('[data-vrsta]').value, znesek: Math.round(zn * 100) / 100,
        kolicina: kol > 0 ? kol : null, enota: kol > 0 ? (g('[data-enota]').value || null) : null, opis: g('[data-opis]').value.trim() || null };
      var le = nov ? null : leSpremenjeno(zapis, rec); if (le && !Object.keys(le).length) { zapri(); return; }
      btn.disabled = true; btn.classList.add('nalaga');
      var r = nov ? await sb.from('stroski').upsert(Object.assign({ id: back._id = back._id || novUuid(), avtor: JAZIME || null }, zapis), { onConflict: 'id' }) : await sb.from('stroski').update(le).eq('id', rec.id).is('deleted_at', null).select('id');
      if (r.error) { napakaObr(msg, napakaBesedilo(r.error)); btn.disabled = false; btn.classList.remove('nalaga'); return; }
      if (!nov && !r.data.length) { zapri(); toast('Strošek je medtem izbrisan'); try { await strNalozi(); } catch (e) {} strOsvezi(); return; }
      logDodaj('Statistika', nov ? 'Strošek dodan' : 'Strošek urejen', strVrsta(zapis.vrsta) + ' · ' + datum(zapis.datum) + ' · ' + cenaFmt(zapis.znesek));
      zapri(); toast(nov ? 'Strošek je dodan' : 'Strošek je shranjen');
      try { await strNalozi(); } catch (e) {}
      strOsvezi();
    });
    var b = g('[data-brisi]');
    if (b) b.addEventListener('click', async function () {
      var ok = await potrdiModal({ naslov: 'Izbriši strošek?', sporocilo: strVrsta(rec.vrsta) + ' · ' + datum(rec.datum) + ' · ' + cenaFmt(rec.znesek), potrdi: 'Izbriši', nevarno: true });
      if (!ok) return;
      var r = await sb.from('stroski').update({ deleted_at: new Date().toISOString() }).eq('id', rec.id);
      if (r.error) { toast(napakaBesedilo(r.error)); return; }
      var opis = strVrsta(rec.vrsta) + ' · ' + datum(rec.datum) + ' · ' + cenaFmt(rec.znesek); logDodaj('Statistika', 'Strošek izbrisan', opis);
      zapri();
      var osvezi = async function () { try { await strNalozi(); } catch (e) {} strOsvezi(); };
      await osvezi(); toastIzbris('Strošek je izbrisan', 'stroski', 'id', rec.id, function () { logDodaj('Statistika', 'Strošek obnovljen', opis); return osvezi(); });
    });
    setTimeout(function () { var z = g('[data-znesek]'); if (z) z.focus(); }, 80);
  }

  async function risiUcinek(prefetch) {
    var box = $('ucList'); if (!box) return;
    if (prefetch && _ucNal) return;   // že nalaga
    ucObdRisi();
    var gen = ++_ucGen;
    // Podatki so že naloženi (prednalaganje ob prijavi ali prejšnji obisk): diagram nariši in
    // animiraj TAKOJ, sveže podatke naloži v ozadju. Prej se je ob vsakem odprtju čakalo na
    // bazo in diagrama za trenutek sploh ni bilo.
    if (!prefetch && box.dataset.loaded) {
      _uc3dAnim = true; ucRender();
      try {
        var prej = ucOdtis(), prejSegs = ucDonutSegs(_ucDonutRange);
        await ucNalozi();
        if (gen !== _ucGen) return;
        if (strSme()) strNalozi().then(strOsvezi, function () {});
        if (ucOdtis() === prej) { ucNaloziPrihodekObseg(); return; }
        // spremembe pokaži šele po koncu animacije; diagram se le preoblikuje (brez ponovne animacije)
        ucPoAnimaciji(function () {
          if (gen !== _ucGen) return;
          var nov = ucDonutSegs(_ucDonutRange);
          _uc3dTweenFromSegs = JSON.stringify(nov) === JSON.stringify(prejSegs) ? null : prejSegs;
          _uc3dAnim = false; ucRender();
        });
      } catch (e) {}
      return;
    }
    // Prepreči »najprej final, nato animacija«: ob ODPRTJU sinhrono zbriši morebitni že
    // prednaloženi (končni) diagram, da se med čakanjem na podatke ne izriše in nato reset.
    if (!prefetch) { var _pre = box.querySelector('.uc-krog-oder'); if (_pre) _pre.innerHTML = ''; }
    pokaziNalaganje(box);
    try {
      await ucNalozi();
      if (gen !== _ucGen) return;   // medtem je razdelek odprt znova (npr. med prednalaganjem) — izriše tisti klic
      _uc3dAnim = !prefetch;   // med prednalaganjem (skrito) NE animiramo; animira se šele ob odprtju
      ucRender();
      box.dataset.loaded = '1';
    } catch (e) { if (!box.dataset.loaded) napakaZnova(box, e, function () { risiUcinek(); }); }
  }
  // En sam izbirnik obdobja za celo stran. Izriše se enkrat (ob menjavi obdobja se le označi), mesec stoji levo od njega, da gumbi ostanejo na mestu.
  function ucObdRisi() {
    var h = $('ucObd'); if (!h) return;
    var menjaj = function (f) { _uc3dTweenFromSegs = ucDonutSegs(_ucDonutRange); f(); _uc3dAnim = false; ucRender(); };
    if (h._za !== danes10().slice(0, 7)) {   // enkrat (in znova v novem mesecu)
      h._za = danes10().slice(0, 7);
      h.innerHTML = '<span class="pris-tabs" role="group" aria-label="Obdobje">' + [['mesec', 'Mesec'], ['3m', '3 meseci'], ['vse', 'Vse']].map(function (o) { return '<button type="button" class="pris-tab" data-ucrange="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</span>' +
        '<span class="uc-d3-month" hidden>' + mesecPolje('id="ucDonutMesec" aria-label="Mesec"', _ucDonutMonth || h._za, h._za) + '</span>';
      h.querySelectorAll('[data-ucrange]').forEach(function (b) { b.addEventListener('click', function () { if (_ucDonutRange !== b.dataset.ucrange) menjaj(function () { _ucDonutRange = b.dataset.ucrange; }); }); });
      datumVnos($('ucDonutMesec'), function (v) { if (v && v !== (_ucDonutMonth || h._za)) menjaj(function () { _ucDonutMonth = v; }); });
    }
    h.querySelectorAll('[data-ucrange]').forEach(function (b) { var on = b.dataset.ucrange === _ucDonutRange; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    var m = $('ucDonutMesec'); m.closest('.uc-d3-month').hidden = _ucDonutRange !== 'mesec';
    if (_ucDonutMonth && m.value !== _ucDonutMonth) m.value = _ucDonutMonth;
  }
  function ucRender() {
    var box = $('ucList'); if (!box) return;
    var _sy = window.scrollY, fokus = fokusOhrani(box);
    if (!_ucDonutMonth) _ucDonutMonth = danes10().slice(0, 7);
    var mapMon = ucKgObseg(_ucDonutRange) || {};
    var kgMon = Object.keys(mapMon).reduce(function (s, k) { return s + mapMon[k]; }, 0);
    var ureMon = ucUreSekObseg(_ucDonutRange) / 3600;
    // ure in teža na uro: le od dneva, ko se je začela beležiti prisotnost (oznaka to pove); pred njim jih ni
    var obdM = ucDonutObdobje(), prviDan = UCEN_DOG && UCEN_DOG.length ? danLocal(UCEN_DOG[0].ts) : '';
    var imaUre = sme('prisotnost') && prviDan && prviDan <= obdM.do, ureOd = prviDan > obdM.od ? ' od ' + (_ucDonutRange === 'vse' && prviDan.slice(0, 4) !== danes10().slice(0, 4) ? datum(prviDan) : datum(prviDan).replace(/\s\d{4}$/, '')).replace(/\s/g, '\u00a0') : '';
    var kgh = ureMon > 0 ? (prviDan > obdM.od ? ucKgOd(prviDan, obdM.do) : kgMon) / ureMon : 0, cene = ucPrometSme();
    var ser = ucSerija(_ucDonutRange);
    var naj = Math.max.apply(null, ser.rows.map(function (o) { return o.kg; }).concat([1])), vTonah = naj >= 1000;

    ucObdRisi();
    // Povzetek obdobja: iste ploščice in stolpci kot kartica meseca na Domov.
    var stat = function (oznaka, v, razred) { return '<div class="stat"><div class="stat-num' + (razred ? ' ' + razred : '') + '">' + v + '</div><div class="stat-lab">' + oznaka + '</div></div>'; };
    var obd = ucObdobjeLbl();
    var cardPovz = '<div class="dom-kart uc-povz"><div class="stat-grid"><div class="dom-kart-h">' + escape_(obd.charAt(0).toUpperCase() + obd.slice(1)) + '</div>' +
      stat('Teža', escape_(fmtKg(kgMon))) + (cene ? stat('Promet brez DDV', ucPrometTot(), 'uc-promet') : '') + (imaUre ? stat('Delovne ure' + ureOd, stevilo(Math.round(ureMon))) + (kgh ? stat('Teža na uro' + ureOd, fmtStevilo1(kgh) + '\u00a0kg') : '') : '') + '</div>' +
      (ser.rows.length ? '<div class="bars"><h3 class="sec-h">' + escape_(ser.naslov) + (vTonah ? ' (t)' : ' (kg)') + '</h3><div class="bars-row">' +
        ser.rows.map(function (o) {
          return '<div class="bars-col' + (o.key === ser.zdaj ? ' zdaj' : '') + '" title="' + escape_(o.opis + ' · ' + fmtKg(o.kg)) + '">' +
            '<span class="bars-val">' + (o.kg ? (vTonah ? (o.kg / 1000).toFixed(2).replace('.', ',') : stevilo(Math.round(o.kg))) : '&nbsp;') + '</span>' +
            '<div class="bars-bar" style="--v:' + (o.kg / naj).toFixed(4) + '"></div>' +
            '<span class="bars-lab">' + escape_(o.lab) + '</span></div>';
        }).join('') + '</div></div>' : '') + '</div>';
    var cardDonut = '<div class="uc-card uc-donut3d-card">' +
      '<h3 class="sec-h">Delež teže po strankah</h3>' +
      '<div class="uc-d3-stage uc-krog-oder"></div></div>';
    var cardLestEur = '<div class="uc-card uc-lest-card uc-lest-eur"><div class="uc-lest-h"><h3 class="sec-h">Promet po strankah <span class="u-sub">brez DDV</span></h3>' + ucLestSmer() + '</div>' +
      '<div class="uc-lest-list uc-lest-eur-list">' + ucLestEurRows() + '</div><div class="uc-lest-foot">' + ucLestVec() + '</div></div>';
    var top = cardPovz + '<div class="uc-donut-row' + (_ucLestVse ? ' odprto' : '') + (cene ? '' : ' ena') + '">' + cardDonut + (cene ? cardLestEur : '') + '</div>';

    var d = ucEvidencaData();
    var eurReady = d.eurReady;
    function eurCela(v) { return !eurReady ? '<span class="u-sub">…</span>' : (v != null ? cenaFmt(v) : '<span class="u-sub">—</span>'); }
    var rows = (_ucEvVse ? d.arr : d.arr.slice(0, EV_N)).map(function (x) { return '<tr><td>' + escape_(x.ime) + '</td><td class="pris-ure">' + fmtKg(x.kg) + '</td>' + (cene ? '<td class="pris-ure uc-eur" data-org="' + escape_(x.id) + '">' + eurCela(x.eur) + '</td>' : '') + '</tr>'; }).join('') +
      (d.arr.length > EV_N ? '<tr class="uc-ev-vec"><td colspan="' + (cene ? 3 : 2) + '"><button type="button" class="link-btn" data-ucevvec aria-expanded="' + _ucEvVse + '">' + (_ucEvVse ? 'Prvih ' + EV_N : 'Vseh ' + stevilo(d.arr.length)) + '</button></td></tr>' : '');
    // Razvrščanje s klikom na naslov stolpca: prvi klik izbere stolpec, vsak naslednji
    // obrne smer. Puščico rišemo s tisto ikono, ki jo uporabljajo spustni meniji —
    // znaka ↓/↑ sta v tej pisavi višja od besedila in sedita pod črkovno črto.
    function thRazvrsti(kljuc, naslov, privzeta, razred) {
      var del = String(_ucSort || 'kg_desc').split('_');
      var na = del[0] === kljuc, smer = na ? del[1] : privzeta;
      var gor = (smer === 'asc' || smer === 'az');
      return '<th' + (razred ? ' class="' + razred + '"' : '') + (na ? ' aria-sort="' + (gor ? 'ascending' : 'descending') + '"' : '') + '>' +
        '<button type="button" class="uc-th' + (na ? ' on' + (gor ? ' gor' : '') : '') + '" data-sort="' + kljuc + '"' +
        ' title="Razvrsti po ' + escape_(naslov.toLowerCase()) + '">' + escape_(naslov) +
        '<svg class="uc-th-p" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>' +
        '</button></th>';
    }
    var tbl = '<table class="pris-tbl uc-ev-tbl"><thead><tr>' +
      thRazvrsti('ime', 'Stranka', 'az') + thRazvrsti('kg', 'Teža', 'desc') + (cene ? thRazvrsti('eur', '€/kg', 'desc') : '') +
      '</tr></thead><tbody>' +
      (rows || '<tr><td colspan="3" class="uc-prazno">Ni podatkov v izbranem obdobju</td></tr>') + '</tbody>' +
      (rows ? '<tfoot><tr><td>Skupaj</td><td class="pris-ure">' + fmtKg(d.kgSkup) + '</td>' + (cene ? '<td class="pris-ure uc-eur uc-eur-tot">' + eurCela(d.eurTot) + '</td>' : '') + '</tr></tfoot>' : '') + '</table>';
    var ev = '<div class="pris-card"><div class="pris-h">' +
      '<h3 class="sec-h">Evidenca kg</h3>' +
      '<span class="pris-hbtns"><button type="button" class="cgrp-btn ghost uc-izvoz">Izvozi</button></span></div>' +
      tbl + '</div>';

    _strKgObd = kgMon;
    box.innerHTML = ucTezeObv() + top + ev + strHtml(kgMon);
    { var tzg = box.querySelector('[data-ucteze]'); if (tzg) tzg.addEventListener('click', tezeOdpri); }
    strVezi(box); fokus();
    if (STROSKI === null && !_strNapaka && strSme()) strNalozi().then(strOsvezi, strOsvezi);
    // Napisi se redčijo po dejanski širini — šele ko je vsebina v dokumentu.
    try { ucBarsFit(box); } catch (e) {}
    var _svg3d = box.querySelector('.uc-krog-oder');
    if (_svg3d) {
      if (_uc3dTweenFromSegs) { uc3dTween(_svg3d, _uc3dTweenFromSegs, ucDonutSegs(_ucDonutRange)); _uc3dTweenFromSegs = null; }
      else uc3dAnimate(_svg3d, _ucDonutRange, _uc3dAnim);
    }
    _uc3dAnim = false;
    { var _le = box.querySelector('.uc-lest-eur'); if (_le) _le.addEventListener('click', function (e) {
      var g = e.target.closest('button'); if (!g) return;
      if (g.hasAttribute('data-ucprznova')) { _ucPr.napaka = null; ucLestOsvezi(); ucNaloziPrihodekObseg(); }
      else if (g.hasAttribute('data-uclesteur')) { _ucLestEurSort = _ucLestEurSort === 'desc' ? 'asc' : 'desc'; ucLestOsvezi(); var f = _le.querySelector('[data-uclesteur]'); if (f) f.focus({ preventScroll: true }); }
      else if (g.hasAttribute('data-uclestvec')) { _ucLestVse = !_ucLestVse; ucLestOsvezi(); if (!_ucLestVse) { var r = _le.getBoundingClientRect(); if (r.top < 0) _le.scrollIntoView({ block: 'nearest' }); } }
    }); }
    { var ev2 = box.querySelector('[data-ucevvec]'); if (ev2) ev2.addEventListener('click', function () {
      _ucEvVse = !_ucEvVse; ucRender(); var t = $('sec-statistika').querySelector('.uc-ev-tbl');
      if (t) requestAnimationFrame(function () { var g = t.querySelector('[data-ucevvec]'); if (g) g.focus({ preventScroll: true }); if (!_ucEvVse && t.getBoundingClientRect().top < 0) t.scrollIntoView({ block: 'center' }); });
    }); }
    var ib = box.querySelector('.uc-izvoz'); if (ib) ib.addEventListener('click', function () { ucIzvozOdpri(ib); });
    box.querySelectorAll('.uc-th[data-sort]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.dataset.sort;
        var obrni = (k === 'ime') ? { az: 'za', za: 'az' } : { desc: 'asc', asc: 'desc' };
        var privzeta = (k === 'ime') ? 'az' : 'desc';
        var del = String(_ucSort || 'kg_desc').split('_');
        _ucSort = k + '_' + (del[0] === k ? (obrni[del[1]] || privzeta) : privzeta);
        ucRender();
      });
    });
    ucNaloziPrihodekObseg();   // prihodek in €/kg za obdobje strani (lestvica + Evidenca kg)
    requestAnimationFrame(function () { window.scrollTo(0, _sy); });
  }
  // ── Izvoz Evidence kg: predogled + Excel ali PDF (za izbrano obdobje dan/mesec/vse) ──
  async function ucIzvozOdpri(gumb) {
    if (ucPrometSme() && !ucPrometIma()) {
      if (gumb.classList.contains('nalaga')) return;
      gumb.classList.add('nalaga'); ucNaloziPrihodekObseg();
      while (_ucPrTece) await povPocakaj(80);
      gumb.classList.remove('nalaga'); if (!gumb.isConnected) return;
    }
    var d = ucEvidencaData();
    if (!d.arr.length) { toast('Ni podatkov za izvoz.'); return; }
    predogledDokument({
      naslov: 'Evidenca kg · ' + d.obLabel,
      docHtml: ucKgDocHtml(d),
      xlsx: function () { ucKgXlsx(d); },
      pdf: function () { return ucKgPdf(d); }
    });
  }
  function _ucEurStr(v) { return v == null ? '—' : (Math.round(v * 100) / 100).toFixed(2).replace('.', ',') + ' €'; }
  function ucKgFileBase(d) { return 'evidenca_kg_' + (d.obKratko || 'obdobje').replace(/[^0-9A-Za-z-]/g, '_'); }
  // Predogled (HTML) — skupni slog dokumentov (glava z logotipom portala, tabela kot spremni list).
  function ucKgDocHtml(d) {
    var cene = ucPrometSme();
    var rows = d.arr.map(function (x) {
      return '<tr><td class="an">' + escape_(x.ime) + '</td><td class="r b">' + fmtKg(x.kg) + '</td>' + (cene ? '<td class="r b">' + _ucEurStr(x.eur) + '</td>' : '') + '</tr>';
    }).join('');
    return dokHtml('Evidenca kg ' + d.obLabel,
      '<div class="sc-box sc-num"><span>Evidenca kg</span><span class="sc-obd">' + escape_(d.obLabel) + '</span></div>' +
      '<table class="sc-table" data-nad="' + escape_('Evidenca kg · ' + d.obLabel) + '"><thead><tr><th class="l">Stranka</th><th class="r">Teža</th>' + (cene ? '<th class="r">&euro;/kg</th>' : '') + '</tr></thead><tbody>' + rows + '</tbody>' +
      '<tfoot><tr><td class="an">Skupaj</td><td class="r b">' + fmtKg(d.kgSkup) + '</td>' + (cene ? '<td class="r b">' + _ucEurStr(d.eurTot) + '</td>' : '') + '</tr></tfoot></table>');
  }
  // Excel (.xlsx)
  function ucKgXlsx(d) {
    var B = function (t) { return { v: t, bold: true }; };
    var T = function (t) { return { v: t, s: 2 }; };
    var cene = ucPrometSme(), vr = function (v) { return cene ? v : v.slice(0, 2); };   // €/kg le, kdor vidi Fakture
    var rows = [[{ v: 'Evidenca kg · ' + d.obLabel, s: 2 }], [], vr([B('Stranka'), B('Teža (kg)'), B('€/kg')])];
    d.arr.forEach(function (x) { rows.push(vr([x.ime, { v: Math.round(x.kg * 100) / 100 }, x.eur != null ? { v: Math.round(x.eur * 100) / 100 } : '—'])); });
    rows.push([]);
    rows.push(vr([T('Skupaj'), { v: Math.round(d.kgSkup * 100) / 100, s: 2 }, d.eurTot != null ? { v: Math.round(d.eurTot * 100) / 100, s: 2 } : '—']));
    prenesiXlsx(ucKgFileBase(d) + '.xlsx', [{ name: 'Evidenca kg', rows: rows }]);
    toast('Excel je pripravljen.');
  }
  // PDF (prava datoteka, vektorsko) — isti slog kot predogled.
  async function ucKgPdf(d) {
    if (!(await pdfPripravljen())) return;
    var doc = new PDFDoc(); doc.addPage();
    var M = DPDF.M, R = doc.W - M;
    var y = dpdfGlava(doc);
    y = dpdfNaslovOkvir(doc, y, 'Evidenca kg', d.obLabel);
    var cene = ucPrometSme(), vr = function (v) { return cene ? v : v.slice(0, 2); };
    var cKg = R - 6 - (cene ? 110 : 0), cEur = R - 6;
    var st = vr([{ t: 'Stranka', x: M + 6 }, { t: 'Teža', x: cKg, align: 'right' }, { t: '€/kg', x: cEur, align: 'right' }]);
    y += 4 * PT; y = dpdfTabGlava(doc, y, st);
    y = dpdfTabela(doc, y, st, d.arr.map(function (x) {
      return vr([{ t: x.ime, x: M + 6, w: 600 }, { t: fmtKg(x.kg), x: cKg, align: 'right', w: 700 }, { t: _ucEurStr(x.eur), x: cEur, align: 'right', w: 700 }]);
    }), 30, 'Evidenca kg · ' + d.obLabel);
    doc.line(M, y + 0.56, R, y + 0.56, { width: 1.5 * PT, color: DPDF.INK });
    var osn = dpdfOsnova(y + 8 * PT, 10 * PT, 15 * PT);
    doc.text(M + 6, osn, 'Skupaj', { size: 10 * PT, bold: true, color: DPDF.INK });
    doc.text(cKg, osn, fmtKg(d.kgSkup), { size: 10 * PT, bold: true, align: 'right', color: DPDF.INK });
    if (cene) doc.text(cEur, osn, _ucEurStr(d.eurTot), { size: 10 * PT, bold: true, align: 'right', color: DPDF.INK });
    pdfIzhod(doc, ucKgFileBase(d) + '.pdf');
  }

  /* ══════════ SPREMNI LISTI ══════════ */
  // Zagon (5.07): Domov se izriše že z listi zadnjih 45 dni (ena zahteva, ~300 listov), vsi ostali pridejo v ozadju
  // (LISTI_POLNI = obljuba polnega nalaganja; dokler teče, je LISTI_DELNI). Arhiv in Statistika počakata nanjo.
  var LISTI_DELNI = false, LISTI_POLNI = null, LISTI_ZADNJI_DNI = 45;
  const LIST_STOLPCI = 'id,number,doc_date,total_pieces,weight_kg,org_id,issued_name,popravil,popravljeno_at,popravki,source,transport,potrjeno,legacy_id,opomba_avtor,opomba_at,opomba_stranka,opomba_evidenca';
  async function naloziListe(opt) {
    if (JE_ZAPOSLENI()) { LISTI = []; VSEHLISTOV = 0; LISTI_NAPAKA = false; return; }
    if (opt && opt.zadnji && (OSEBJE || MOJPROFIL.super_admin)) {
      const _mkZ = Promise.all([naloziManjkajoce(), naloziKonflikte()]);
      const od = isoLokalno(slo(Date.now() - LISTI_ZADNJI_DNI * 864e5));
      const rz = await sb.from('delivery_notes').select(LIST_STOLPCI)
        .is('deleted_at', null).gte('doc_date', od).order('doc_date', { ascending: false }).order('id', { ascending: false }).range(0, 999);
      if (rz.error || (rz.data || []).length >= 1000) return naloziListe();   // napaka ali nenavadno veliko listov: kar vse
      LISTI = rz.data || []; LISTI_NAPAKA = false; LISTI_DELNI = true; VSEHLISTOV = LISTI.length;
      await Promise.race([_mkZ, new Promise(ok => setTimeout(ok, 600))]);
      return;
    }
    // Stranka bere prek pogleda brez internih stolpcev (66_listi_stranke.sql): interna
    // opomba, pisna opomba osebja in dnevnik popravkov ne pridejo v njen brskalnik.
    if (!OSEBJE && !MOJPROFIL.super_admin) {
      const rs = await vseVrstice((od, do_) => sb.from('listi_stranke').select('id,number,doc_date,total_pieces,org_id,issued_name,popravljeno_at,source,transport,potrjeno,legacy_id,opomba_stranka').order('doc_date', { ascending: false }).order('id', { ascending: false }).range(od, do_));
      LISTI_NAPAKA = (rs && rs.error) || false;
      LISTI = (rs && !rs.error && rs.data) ? rs.data : [];
      VSEHLISTOV = LISTI.length;
      STAR_SET = new Set();
      return;
    }
    const _mk = Promise.all([naloziManjkajoce(), naloziKonflikte()]);
    // Beri VSE liste po straneh (brez 1000-vrstičnega limita — mora delati še čez leta).
    // Stabilna paginacija: doc_date + id kot razločevalo.
    const r = await vseVrstice((od, do_) => sb.from('delivery_notes').select(LIST_STOLPCI).is('deleted_at', null).order('doc_date', { ascending: false }).order('id', { ascending: false }).range(od, do_), 'listi');
    if (r.error && LISTI.length && !LISTI_DELNI) return;   // osvežitev ni uspela: ostane zadnje znano
    LISTI_NAPAKA = r.error || false;
    LISTI = r.error ? [] : r.data || [];
    LISTI_DELNI = false;
    VSEHLISTOV = LISTI.length;   // naloženi so vsi (prej še ena zahteva samo za štetje)
    if (LISTI.some(l => l.org_id && !ORGVSE[l.org_id])) await naloziOrge();   // stranka je dodana medtem (tablica, sodelavec)
    await Promise.race([_mk, new Promise(ok => setTimeout(ok, 1500))]);   // počasen odgovor le pozneje posodobi stanje na Domovu
    // Zberi liste s starim zapisom (postavka brez povezave na artikel → article_id IS NULL)
    // Pregled CELE tabele postavk je daleč najdražja poizvedba ob prijavi, rabimo
    // pa jo le za oznako »star zapis« in števec nepotrjenih — zato v ozadje.
    // nabor ostane do novega (živo osveževanje bi sicer oznake za trenutek skrilo)
    if (OSEBJE) naloziStarSet();
  }
  var _starP = null, _starZadnji = 0;
  function naloziStarSet() {
    if (_starP) return _starP;
    if (Date.now() - _starZadnji < 120000) return Promise.resolve();   // najdražja poizvedba: ob živem osveževanju največ vsaki 2 min
    _starZadnji = Date.now();
    _starP = (async function () {
      try {
        const rs = await vseVrstice((od, do_) =>
          sb.from('delivery_note_items').select('note_id').is('article_id', null).order('id').range(od, do_), 'stari');
        if (rs && rs.error) throw rs.error;
        const set = new Set();
        (rs && rs.data ? rs.data : []).forEach(r => { if (r && r.note_id) set.add(r.note_id); });
        STAR_SET = set;
        try { zivNarisi([]); } catch (e) {}   // le viden razdelek in šele, ko nihče ne ureja
      } catch (e) {
        _starZadnji = 0;
        STAR_SET = new Set();
        try { console.warn('[star_set] oznak »star zapis« ni bilo mogoče naložiti:', (e && e.message) || e); } catch (_) {}
      } finally { _starP = null; }
    })();
    return _starP;
  }
  const prazniListi = kdo => '<div class="rows"><div class="empty"><h3>Še ni spremnih listov</h3></div></div>';
  // Ločeno stanje za NAPAKO pri nalaganju (ne prikazuj kot »prazno«) — z gumbom za ponovni poskus.
  const napakaListi = () => '<div class="rows">' + napakaHtml(LISTI_NAPAKA, 'data-act="liste-ponovi"') + '</div>';
  document.addEventListener('click', async function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-act="liste-ponovi"]') : null;
    if (!b) return;
    b.disabled = true; b.textContent = 'Nalagam …';
    try { await naloziListe(); } catch (_) {}
    try { risiArhiv(); } catch (_) {}
    try { risiPregled(); } catch (_) {}
  });

  /* ══════════ PREGLED ══════════ */
  // Oblikovanje števke v KPI ploščici. Teža med štetjem ostane v enoti in decimalkah končne vrednosti (cilj),
  // da ne skače »0,08 t« → »142,6 kg«.
  function _fmtStat(v, fmt, konec, cilj) {
    if (fmt === 'tona') {
      if (konec) return fmtTona(v);
      var kon = fmtTona(cilj == null ? v : cilj), tone = /\st$/.test(kon), dec = ((kon.split(',')[1] || '').match(/\d/g) || []).length;
      return (tone ? v / 1000 : v).toLocaleString('sl-SI', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: false }) + '\u00a0' + (tone ? 't' : 'kg');
    }
    return stevilo(Math.round(v));
  }
  // »Big-tech« štetje do cilja (od 0 ali od prejšnje vrednosti).
  function _countUp(el, target, fmt, dur, od) {
    dur = dur || 900; od = od || 0; var t0 = 0; el._v = od; el.textContent = _fmtStat(od, fmt, false, target);
    function ease(x) { return 1 - Math.pow(1 - x, 3); }
    function fr(now) { if (!t0) t0 = now; var p = Math.min(1, (now - t0) / dur); el._v = od + (target - od) * ease(p); el.textContent = _fmtStat(el._v, fmt, false, target); if (p < 1) requestAnimationFrame(fr); else el.textContent = _fmtStat(target, fmt, true); }
    requestAnimationFrame(fr);
  }
  function _brezGibanja() { return manjGibanja(); }
  // prej = vrednosti pred osvežitvijo v živo: brez nove vstopne animacije, šteje le številka, ki se je spremenila.
  // Osvežitev med vstopno animacijo (npr. zakasnjena poizvedba ob zagonu) jo nadaljuje, ne začne znova.
  var _statT0 = 0;
  function _animStat(grid, prej) {
    if (!grid) return;
    var reduce = _brezGibanja(), pret = Date.now() - _statT0;
    if (!prej) _statT0 = Date.now();
    if (!prej || pret < 1000) [].slice.call(grid.querySelectorAll('.stat')).forEach(function (t, i) { t.style.setProperty('--si', i); if (prej) t.style.animationDelay = (i * 70 - pret) + 'ms'; t.classList.add('stat-in'); });
    grid.querySelectorAll('.stat-num[data-count]').forEach(function (el) {
      var target = parseFloat(el.getAttribute('data-count')) || 0, fmt = el.getAttribute('data-fmt') || 'int';
      var p = prej && prej[el.getAttribute('data-k')], od = p ? parseFloat(p.c) : NaN;
      if (reduce || (prej && (isNaN(od) || od === target))) { el.textContent = _fmtStat(target, fmt, true); return; }
      if (prej) _countUp(el, target, fmt, 600, od); else _countUp(el, target, fmt);
    });
  }
  // Oddelane ure (tekoči mesec) — iz att_events; par in/out po zaposlenih.
  async function _domUreSek() {
    var mk = danes10().slice(0, 7);
    var r = await deli('ure|' + mk, function () { return vseVrstice(function (a, b) { return sb.from('att_events').select('employee_id,ts,type').gte('ts', izSlo(mk + '-01T00:00:00').toISOString()).order('ts', { ascending: true }).order('id', { ascending: true }).range(a, b); }); });
    if (r.error) throw r.error;
    return sekDela(r.data, function (d) { return d.slice(0, 7) === mk; });
  }
  async function _domUreFill() {
    var el = document.querySelector('#statGrid .stat-num[data-pending="ure"]'); if (!el) return;
    var sek; try { sek = await _domUreSek(); } catch (e) { el.closest('.stat').remove(); return; }
    var ure = Math.round(sek / 3600), od = parseFloat(el.getAttribute('data-od'));
    if (!document.body.contains(el)) return;
    el.setAttribute('data-count', ure); el.setAttribute('data-fmt', 'int'); el.removeAttribute('data-pending'); el.removeAttribute('data-od');
    if (_brezGibanja() || od === ure) el.textContent = stevilo(ure); else if (!isNaN(od)) _countUp(el, ure, 'int', 600, od); else _countUp(el, ure, 'int');
  }
  // Po potrditvi na Domov: osveži pasico in seznam (le če je Domov odprt).
  // 1 list še ni potrjen · 2 lista še nista potrjena · 3 listi še niso potrjeni · 5 listov še ni potrjenih
  function nepotrjeniBesedilo(n) {
    var m = n % 100;
    return stevilo(n) + (m === 1 ? ' list še ni potrjen' : m === 2 ? ' lista še nista potrjena' : (m === 3 || m === 4) ? ' listi še niso potrjeni' : ' listov še ni potrjenih');
  }
  // ── Manjkajoče številke spremnih listov (baza: 20261102120000_manjkajoce_stevilke.sql) ──
  async function naloziManjkajoce() {
    try {
      var r = await sb.rpc('app_stevilke_pregled');
      if (!r || r.error || !Array.isArray(r.data)) return;
      MANJKA = r.data.filter(function (x) { return !x.brez_lista; });
      BREZ_LISTA = r.data.filter(function (x) { return x.brez_lista; });
      var b = $('arhivBrezBtn'); if (b) b.classList.toggle('hidden', !BREZ_LISTA.length);
      if (LISTI.length) risiDomovStatus();
      if (_mkRisi) _mkRisi();
    } catch (e) {}
  }
  function manjkaBesedilo(m) {
    var n = m.length, d = n % 100, st = m.map(function (x) { return x.stevilka + (x.leto && +x.leto !== slo().getFullYear() ? '/' + x.leto : ''); });
    var gl = d === 2 ? 'Manjkata' : (d === 3 || d === 4) ? 'Manjkajo' : 'Manjka', sam = d === 1 ? 'številka' : d === 2 ? 'številki' : (d === 3 || d === 4) ? 'številke' : 'številk';
    return n > 4 ? gl + ' <b>' + stevilo(n) + ' ' + sam + '</b> spremnih listov' : gl + ' ' + sam + ' <b>' + (n === 2 ? st.join('</b> in <b>') : st.join(', ')) + '</b>';
  }
  // Stanje na Domovu (samo osebje): zadnji list naj bo od zadnjega delovnega dne (nedelje in prazniki ne štejejo), vsi listi potrjeni, nobena številka ne manjka.
  function risiDomovStatus() {
    var el = $('domovStatus'); if (!el) return;
    var html = '';
    if (OSEBJE && LISTI.length) {
      var zadnjiDatum = LISTI.reduce(function (m, l) { return (l.doc_date && l.doc_date > m) ? l.doc_date : m; }, '');
      var _d = slo(); _d.setHours(12, 0, 0, 0);
      do { _d.setDate(_d.getDate() - 1); } while (_d.getDay() === 0 || jePraznik(isoLokalno(_d)));
      var azuren = zadnjiDatum && zadnjiDatum >= isoLokalno(_d);
      var nepotrjeni = LISTI.filter(function (l) { return (l.total_pieces > 0) && l.potrjeno !== true && !STAR_SET.has(l.id); }).length;
      var opozori = function (podatek, vsebina, dejanje) { return '<button type="button" class="preg-status ps-warn ps-klik" ' + podatek + '><span class="ps-bes">' + vsebina + '</span> <span class="ps-akc">' + dejanje + '</span></button>'; };
      if (!azuren) html += opozori('data-arhiv', 'Zadnji spremni list je od ' + (zadnjiDatum ? datum(zadnjiDatum) : '—'), 'Odpri');
      if (nepotrjeni > 0) html += opozori('data-nepotrjeni', nepotrjeniBesedilo(nepotrjeni), 'Preglej');
      if (KONFLIKTI.length) html += opozori('data-razlicice', razlicicBesedilo(KONFLIKTI.length), 'Reši');
      if (MANJKA.length) html += opozori('data-manjka', manjkaBesedilo(MANJKA), 'Uredi');
      if (!html) html = '<div class="preg-status ps-ok">Vse pregledano in dodano · zadnji list ' + (zadnjiDatum ? datum(zadnjiDatum) : '—') + '</div>';
    }
    if (el._html === html) return;
    el._html = html; el.innerHTML = html;
    el.querySelectorAll('.ps-klik').forEach(function (p) {
      p.addEventListener('click', function () { if (p.hasAttribute('data-manjka')) { manjkaOdpri(); return; } arhivZa('', '', '', p.hasAttribute('data-nepotrjeni')); });
    });
  }
  // Vsaka manjkajoča številka: Dodaj list (obrazec s to številko) ali Ni lista (ne opozarja več, Vrni jo vrne).
  function manjkaOdpri() {
    if (document.querySelector('.mk-modal')) return;
    var w = sme('arhiv', 'w');
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    back.innerHTML = '<div class="sc-modal mk-modal" role="dialog" aria-modal="true"><h4></h4><div class="mk-seznam"></div></div>';
    var sez = back.querySelector('.mk-seznam');
    var vrsta = function (x, meta, gumbi) {
      return '<div class="mk-vr"><div class="mk-st"><b>' + x.stevilka + '/' + x.leto + '</b>' + (meta ? '<span>' + escape_(meta) + '</span>' : '') + '</div>' + (w ? '<div class="mk-akc" data-k="' + x.leto + '/' + x.stevilka + '">' + gumbi + '</div>' : '') + '</div>';
    };
    var najdi = function (k) { return MANJKA.concat(BREZ_LISTA).filter(function (x) { return x.leto + '/' + x.stevilka === k; })[0]; };
    _mkRisi = function () {
      if (!MANJKA.length && !BREZ_LISTA.length) { zapri(); return; }
      back.querySelector('h4').textContent = MANJKA.length ? 'Manjkajoče številke' : 'Številke brez lista';
      sez.innerHTML = MANJKA.map(function (x) {
        return vrsta(x, x.prej_datum ? 'Prejšnji list ' + datum(x.prej_datum) : '', '<button type="button" class="cgrp-btn ghost" data-ni>Ni lista</button><button type="button" class="cgrp-btn" data-dodaj>Dodaj list</button>');
      }).join('') + (BREZ_LISTA.length && MANJKA.length ? '<p class="u-sub mk-pod">Ni lista</p>' : '') + BREZ_LISTA.map(function (x) {
        return vrsta(x, (x.oznacil ? x.oznacil + ' · ' : '') + (x.oznaceno ? datum(x.oznaceno.slice(0, 10)) : ''), '<button type="button" class="cgrp-btn ghost" data-vrni>Vrni</button>');
      }).join('');
    };
    var zapri = function () {};
    var tRazpored = 0;   // vrstice se po označitvi premaknejo: drugi dotik dvojnega pritiska ne sme zadeti naslednje številke
    sez.addEventListener('click', async function (e) {
      var g = e.target.closest('button'), ak = g && g.closest('.mk-akc'); if (!ak || Date.now() - tRazpored < 450) return;
      var x = najdi(ak.dataset.k); if (!x) return;
      if (g.hasAttribute('data-dodaj')) {
        var vDomov = !$('sec-domov').classList.contains('hidden');
        zapri(); novList(vDomov ? $('domovNovBtn') : null, x);
        return;
      }
      var brez = g.hasAttribute('data-ni');
      ak.querySelectorAll('button').forEach(function (b) { b.disabled = true; }); g.classList.add('nalaga');
      if (!await manjkaOznaci(x, brez)) { ak.querySelectorAll('button').forEach(function (b) { b.disabled = false; }); g.classList.remove('nalaga'); return; }
      tRazpored = Date.now();
      if (brez) toast('Številka ' + x.stevilka + ': ni lista', { besedilo: 'Razveljavi', ob: function () { manjkaOznaci(x, false); } });
    });
    _mkRisi();
    zapri = obrazecOkno(back, function () { _mkRisi = null; });
  }
  async function manjkaOznaci(x, brez) {
    var r = await sb.rpc('app_stevilka_brez_lista', { p_leto: x.leto, p_stevilka: x.stevilka, p_brez: brez });
    if (r.error) { toast(napakaBesedilo(r.error)); return false; }
    if (r.data === false) { toast('List s številko ' + x.stevilka + ' že obstaja.'); await naloziListe(); risiDomovStatus(); return false; }
    logDodaj('Arhiv', brez ? 'Številka brez lista' : 'Številka spet manjka', x.stevilka + '/' + x.leto);
    await naloziManjkajoce();
    return true;
  }
  // ── Zaposleni: svoje ure (samo branje). Dnevi z vpisi, najnovejši zgoraj; kljuc = 'YYYY-MM' ali prazno za vse naložene ──
  function mojZaposleni() {
    return (ZAPOSLENI || []).find(function (z) { return z.profile_id === JAZ; }) ||
      (ZAPOSLENI || []).find(function (z) { return (z.ime || '').trim().toLowerCase() === (JAZIME || '').trim().toLowerCase(); }) || null;
  }
  function mojiDnevi(empId, kljuc) {
    var dnevi = {};
    (izmenePoOsebah(PRISDOG || [])[empId] || []).forEach(function (x) { if (!kljuc || x.dan.slice(0, kljuc.length) === kljuc) dnevi[x.dan] = 1; });
    return Object.keys(dnevi).sort().reverse().map(function (dan) {
      var r = prisPari(empId, dan);
      return { dan: dan, sek: r.sek + r.tece, odprt: r.odprt, casi: r.pari.map(function (p) { return [p[0].ts, uraMin(p[0].ts) + '–' + uraMin(p[1].ts)]; }).concat(r.odprti.map(function (d) { return [d.ts, 'od ' + uraMin(d.ts)]; }), r.sami.map(function (d) { return [d.ts, 'do ' + uraMin(d.ts)]; }))
        .sort(function (a, b) { return new Date(a[0]) - new Date(b[0]); }).map(function (c) { return c[1]; }) };
    });
  }
  function dneviZUrami(dnevi) { return dnevi.filter(function (d) { return d.sek; }).length; }   // dan brez odhoda nima ur in se ne šteje (kot v Evidenci in izvozu)
  function mojiDneviHtml(dnevi) {
    var d0 = danes10();
    return '<ul class="mu-dnevi">' + dnevi.map(function (d) {
      var dt = new Date(d.dan + 'T00:00:00'), ime = d.dan === d0 ? 'Danes' : DNEVI_KR[dt.getDay()] + ', ' + dt.getDate() + '. ' + (dt.getMonth() + 1) + '.';
      return '<li><span class="mu-dan">' + ime + '</span><span class="mu-casi">' + d.casi.map(function (c) { return '<span>' + c + '</span>'; }).join('') + '</span>' +
        (d.sek ? '<b class="mu-ure">' + trajanjeH(d.sek) + '</b>' : d.dan === d0 && d.odprt ? '<span class="mu-ure">Na delu</span>' : '<span class="mu-ure ni">Ni ' + (d.odprt ? 'odhoda' : 'prihoda') + '</span>') + '</li>';
    }).join('') + '</ul>';
  }
  async function risiPregledZap() {
    var mesec = slo().toLocaleDateString('sl-SI', { month: 'long' });
    $('sec-domov').classList.add('zap');
    $('domovNaslov').textContent = pozdrav() + ', ' + prvoIme();
    $('domovPod').textContent = '';
    { const ak = $('domovAkc'); if (ak) ak.classList.add('hidden'); }
    var risi = function () {
      var moj = mojZaposleni(), k = $('domovKart');
      $('domovStatus').innerHTML = ''; $('mesecni').innerHTML = '';
      k.classList.toggle('hidden', !moj);
      // zamenja se le, kar je drugačno: osvežitev vsako minuto ne zmoti branja
      var zam = function (el, html) { var p = el.firstElementChild; if (p && p._htm === html) return false; el.innerHTML = html; el.firstElementChild._htm = html; return true; };
      if (!moj) { zam($('zadnji'), '<div class="empty"><h3>Račun ni povezan z evidenco ur</h3></div>'); return; }
      var m = mojiDnevi(moj.id, danes10().slice(0, 7)), sek = m.reduce(function (s, d) { return s + d.sek; }, 0), zadnji = mojiDnevi(moj.id).slice(0, 6);
      $('statGrid').classList.add('manj');
      zam($('statGrid'), '<div class="dom-kart-h">' + escape_(mesec.charAt(0).toUpperCase() + mesec.slice(1)) + '</div>' +
        '<div class="stat"><div class="stat-num">' + trajanjeH(sek) + '</div><div class="stat-lab">Ure</div></div>' +
        '<div class="stat"><div class="stat-num">' + dneviZUrami(m) + '</div><div class="stat-lab">Dni</div></div>');
      if (!zam($('zadnji'), '<div class="dom-zadnji-h"><h3 class="sec-h">Zadnji dnevi</h3>' + (zadnji.length ? '<button type="button" class="link-btn" data-vsi>Vse ure</button>' : '') + '</div>' +
        (zadnji.length ? mojiDneviHtml(zadnji) : '<div class="empty"><h3>Še ni vpisov</h3></div>'))) return;
      var v = $('zadnji').querySelector('[data-vsi]'); if (v) v.addEventListener('click', function () { pojdi('prisotnost'); });
    };
    if (ZAPOSLENI && PRISDOG) risi();   // takoj z znanim, nato sveže
    try { await naloziPrisotnost(true); }
    catch (e) { if (!ZAPOSLENI || !PRISDOG) { ZAPOSLENI = null; $('domovKart').classList.add('hidden'); napakaZnova($('zadnji'), e, risiPregledZap); return; } }   // sicer ostane zadnje znano
    if (!$('sec-domov').classList.contains('hidden')) risi();
  }
  function risiPregledStatus() { if ($('sec-domov') && !$('sec-domov').classList.contains('hidden') && !_okno) risiPregled(true); }
  // tiho = osvežitev v živo (druga naprava, ponovna povezava, potrditev): brez ponovne vstopne animacije
  function risiPregled(tiho) {
    if (JE_ZAPOSLENI()) return risiPregledZap();
    const zdaj = slo();
    $('domovNaslov').textContent = OSEBJE ? pozdrav() + ', ' + prvoIme() : pozdrav();   // račun stranke je pogosto »Recepcija …«
    $('domovPod').textContent = !OSEBJE && MOJEPODJETJE ? MOJEPODJETJE.name : '';
    { const _ak = $('domovAkc'); if (_ak) _ak.classList.toggle('hidden', !OSEBJE); }
    let zacetekMeseca = new Date(zdaj.getFullYear(), zdaj.getMonth(), 1);
    if (!OSEBJE && LISTI.length) {   // stranka brez dostav v tem mesecu: zadnji mesec, ko so bile
      const zad = LISTI.reduce((m, l) => String(l.doc_date) > m ? String(l.doc_date) : m, '').slice(0, 7);
      if (zad && zad < isoLokalno(zdaj).slice(0, 7)) zacetekMeseca = new Date(+zad.slice(0, 4), +zad.slice(5, 7) - 1, 1);
    }
    const kljucMeseca = isoLokalno(zacetekMeseca).slice(0, 7), vMesecu = LISTI.filter(l => String(l.doc_date).slice(0, 7) === kljucMeseca);
    const kosovMesec = vMesecu.reduce((s, l) => s + (l.total_pieces || 0), 0);
    const kgMesec = vMesecu.reduce((s, l) => s + (parseFloat(l.weight_kg) || 0), 0);
    // ena kartica za tekoči mesec: številke, pod njimi zadnjih šest mesecev (stranka teže ne vidi)
    const kartice = [
      { lab: 'Spremni listi', num: vMesecu.length, fmt: 'int' },
      { lab: 'Kosi', num: kosovMesec, fmt: 'int' }
    ].concat(OSEBJE ? [{ lab: 'Teža', num: kgMesec, fmt: 'tona' }] : []).concat(OSEBJE && sme('prisotnost') ? [{ lab: 'Delovne ure', pending: 'ure' }] : []);
    $('statGrid').classList.toggle('manj', kartice.length < 4);
    const _mesec = zacetekMeseca.toLocaleDateString('sl-SI', zacetekMeseca.getFullYear() === zdaj.getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' });
    var prej = null;
    if (tiho) { prej = {}; [].forEach.call($('statGrid').querySelectorAll('.stat-num[data-k]'), function (el) { prej[el.getAttribute('data-k')] = { c: el._v != null ? el._v : el.getAttribute('data-count'), t: el.textContent }; }); }
    $('statGrid').innerHTML = '<div class="dom-kart-h">' + escape_(_mesec.charAt(0).toUpperCase() + _mesec.slice(1)) + '</div>' + kartice.map(function (k) {
      var num, pp = prej && prej[k.lab];
      if (k.text != null) num = escape_(k.text);
      else if (k.pending) num = (pp && pp.c != null) ? escape_(pp.t) : '<span class="stat-dots">···</span>';
      else num = escape_(_fmtStat(k.num, k.fmt, true));
      var attr = (k.pending) ? ' data-pending="' + k.pending + '"' + ((pp && pp.c != null) ? ' data-od="' + escape_(pp.c) + '"' : '') : ((k.text == null) ? ' data-count="' + k.num + '" data-fmt="' + k.fmt + '"' : '');
      return '<div class="stat"><div class="stat-num" data-k="' + escape_(k.lab) + '"' + attr + '>' + num + '</div>' +
        '<div class="stat-lab">' + escape_(k.lab) + '</div><div class="stat-sub">' + escape_(k.sub || '') + '</div></div>';
    }).join('');
    _animStat($('statGrid'), prej);
    if (OSEBJE) _domUreFill();

    /* zadnjih šest mesecev */
    risiDomovStatus();
    $('domovKart').classList.toggle('hidden', !LISTI.length && !!LISTI_NAPAKA);   // neznano ni nič
    if (!LISTI.length) {
      $('mesecni').innerHTML = '';
      $('zadnji').innerHTML = LISTI_NAPAKA ? napakaListi() : prazniListi(OSEBJE ? 'osebje' : 'stranka');
      return;
    }
    const meseci = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(zdaj.getFullYear(), zdaj.getMonth() - i, 1);
      const konec = new Date(zdaj.getFullYear(), zdaj.getMonth() - i + 1, 1);
      const kos = LISTI.filter(l => {
        const x = new Date(l.doc_date);
        return x >= d && x < konec;
      }).reduce((s, l) => s + (l.total_pieces || 0), 0);
      meseci.push({
        ime: d.toLocaleDateString('sl-SI', {
          month: 'short'
        }),
        zdaj: d.getTime() === zacetekMeseca.getTime(),
        kos
      });
    }
    const naj = Math.max(...meseci.map(m => m.kos), 1);
    $('mesecni').innerHTML = '<div class="bars"><h3 class="sec-h">Kosi po mesecih</h3><div class="bars-row">' + meseci.map(m => `<div class="bars-col${m.zdaj ? ' zdaj' : ''}">
        <span class="bars-val">${m.kos ? stevilo(m.kos) : ''}</span>
        <div class="bars-bar" style="--v:${(m.kos / naj).toFixed(4)}"></div>
        <span class="bars-lab">${escape_(m.ime)}</span></div>`).join('') + '</div></div>';
    const stKljuc = l => { const d = String(l.number || '').split('/'); return (parseInt(d[1], 10) || 0) * 1e7 + (parseInt(d[0], 10) || 0); };
    const razvrsceni = LISTI.slice().sort((a, b) => stKljuc(b) - stKljuc(a));
    const zadnjiListi = razvrsceni.slice(0, 6).sort((a, b) => String(b.doc_date || '').localeCompare(String(a.doc_date || '')) || stKljuc(b) - stKljuc(a));
    $('zadnji').innerHTML = '<div class="dom-zadnji-h"><h3 class="sec-h">Zadnji spremni listi</h3>' +
      (razvrsceni.length > zadnjiListi.length ? '<button type="button" class="link-btn" data-vsi>Vsi spremni listi</button>' : '') + '</div>' + tabelaListov(zadnjiListi, true, null, true);
    { const _v = $('zadnji').querySelector('[data-vsi]'); if (_v) _v.addEventListener('click', () => arhivZa('')); }
    $('zadnji').querySelectorAll('.a-row').forEach(b => b.addEventListener('click', () => odpriList(b)));
    vrsticaOznaci($('zadnji'));
    $('zadnji').querySelectorAll('.arh-chk.clk').forEach(c => {
      c.addEventListener('click', e => { e.stopPropagation(); potrdiList(c).then(risiPregledStatus); });
      c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); potrdiList(c).then(risiPregledStatus); } });
    });
    prednaloziPostavke(zadnjiListi);
  }

  /* ══════════ OKNO: kartica se razpre v okno (Arhiv, Stranke) ══════════
     Vsebina kartice (.a-det / .arts) se za čas odprtja PRESELI v okno in se ob
     zaprtju vrne na svoje mesto — urejanje, tisk, opombe in brisanje delajo naprej
     na istem elementu. Okno zraste iz kartice in se vanjo vrne: premik + clip-path,
     ne scale, zato se besedilo med animacijo ne razteguje. */
  var _okno = null;
  var OKNO_KRIVULJA = GIB_KRIVULJA;
  // Telefon (okno čez cel zaslon): okno iz gumba + pride od spodaj kot sistemski list v Safariju (Deli, Dodaj na začetni zaslon)
  // in odide nazaj dol — brez pretapljanja strani in obrazca (lastnik, 2026-11-23). Na večjem zaslonu ostane pogovorno okno.
  var OKNO_LIST_MS = 520, OKNO_LIST_ZAPRI_MS = 320;
  function oknoList() { try { return window.matchMedia('(max-width:560px)').matches; } catch (e) { return false; } }
  var OKNO_RAST_MS = 480, OKNO_KRCENJE_MS = 340, OKNO_POJAV_MS = 600;   // pojav = --gib-t4, kot .sc-modal
  // telefon: okno v mirovanju nima zaobljenih robov, med rastjo in krčenjem pa jih ima (kartica je zaobljena)
  function oknoRobovi(panel, odpri, ms) {
    if (parseFloat(getComputedStyle(panel).borderTopLeftRadius)) return;
    panel.animate(odpri ? [{ borderRadius: '30px' }, { borderRadius: '0px' }] : [{ borderRadius: '0px' }, { borderRadius: '30px' }], { duration: ms, easing: OKNO_KRIVULJA, fill: odpri ? 'none' : 'forwards' });
  }
  function oknoMirno() { return manjGibanja(); }
  // Glava okna je kopija kartice (isti podatki, ista statusna barva), postavljena za okno.
  function oknoGlava() {
    var o = _okno; if (!o) return;
    if (o.glavaFn) {   // okno brez kartice (npr. nov spremni list iz gumba): naslov + ×
      o.glava.className = 'okno-glava okno-glava-naslov';
      var n = o.glavaFn(o.kartica);
      o.glava.innerHTML = ''; o.glava.appendChild(n); if (!o.pojav) { o.glava.classList.add('z-nazaj'); o.glava.appendChild(o.nz); } o.glava.appendChild(o.x);
      o.panel.setAttribute('aria-label', n.textContent.trim());
      return;
    }
    var k = o.kartica, cel = k.closest('.lcell');
    o.glava.className = 'okno-glava' + (cel ? ' ' + [].filter.call(cel.classList, function (c) { return c !== 'lcell' && c !== 'open'; }).join(' ') : '');
    var kop = document.createElement('div');
    kop.className = [].filter.call(k.classList, function (c) { return c !== 'okno-vir' && c !== 'arh-flash'; }).join(' ') + ' okno-kartica' + (k.dataset.uid ? ' k-upor' : k.closest('#content') ? ' k-stranka' : '');
    kop.innerHTML = k.innerHTML;
    kop.querySelectorAll('[style]').forEach(function (el) { el.removeAttribute('style'); });   // odvito ime (marquee) ob hoverju
    // potrditev lista: v oknu gumb »Potrdi« oziroma tihi »Potrjen« (klik prekliče); kljukica s kartice bi stanje podvojila
    var chk = kop.querySelector('.arh-chk');
    if (chk) {
      var sme_ = chk.classList.contains('clk'), pot = chk.classList.contains('on'), st = document.createElement(sme_ ? 'button' : 'span');
      st.className = 'a-potrdi' + (pot ? ' on' : '') + (sme_ ? '' : ' le-stanje');
      if (pot) st.innerHTML = IKO_KLJUKICA + 'Potrjen'; else st.textContent = sme_ ? 'Potrdi' : chk.classList.contains('leg') ? 'Star zapis' : 'Prazen list';
      if (sme_) {
        st.type = 'button'; if (pot) st.title = 'Prekliči potrditev';
        st.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          var izv = _okno && _okno.kartica.querySelector('.arh-chk.clk'); if (!izv) return;
          var p = potrdiList(izv); oknoGlava(); p.then(oknoGlava, oknoGlava);   // ob napaki potrdiList vrne stanje nazaj
        });
      }
      chk.remove(); kop.appendChild(st);
    }
    // telefon: naslovnica kartice kot pasica na vrhu okna (okno čez cel zaslon, × v pasici levo zgoraj)
    var pas = document.createElement('div'); pas.className = 'okno-pasica'; pas.setAttribute('aria-hidden', 'true');
    var slog = k.getAttribute('style'); if (slog) pas.setAttribute('style', slog);
    o.glava.innerHTML = ''; o.glava.appendChild(pas); o.glava.appendChild(kop); o.glava.appendChild(o.nz); o.glava.appendChild(o.x);
    var nasl = k.querySelector('.a-num, .row-nm');
    o.panel.setAttribute('aria-label', nasl ? nasl.textContent.trim() : 'Podrobnosti');
  }
  // Kartica na mestu, kjer je okno nastalo: od tam okno zraste in tja se vrne.
  // Raste OKNO SAMO (z vsebino in senco), a le s transform: okno se razteguje, njegova
  // vsebina pa z NASPROTNIM raztegom ostane v pravi velikosti in se razkriva z robom okna.
  // Vse to izvaja grafična kartica — brez ponovnega izrisa vsebine (clip-path ga je zahteval)
  // in brez ločene površine, za katero je senca okna zamujala.
  // Nasprotni razteg je pravilen le, če je v vsakem trenutku točno 1/s, zato ključe
  // izračunamo v 40 korakih z isto krivuljo (linearno med koraki).
  function oknoKrivulja(x1, y1, x2, y2) {
    function b(t, a1, a2) { var u = 1 - t; return 3 * u * u * t * a1 + 3 * u * t * t * a2 + t * t * t; }
    return function (x) {
      if (x <= 0) return 0; if (x >= 1) return 1;
      var lo = 0, hi = 1, t = x;
      for (var i = 0; i < 28; i++) { var bx = b(t, x1, x2); if (Math.abs(bx - x) < 1e-5) break; if (bx < x) lo = t; else hi = t; t = (lo + hi) / 2; }
      return b(t, y1, y2);
    };
  }
  var OKNO_ODPRI = oknoKrivulja(.32, .72, 0, 1), OKNO_ZAPRI = OKNO_ODPRI;
  function oknoKljuci(o, krivulja, zapri) {
    var c = o.kartica.getBoundingClientRect(), p = o.panel.getBoundingClientRect();
    var sx0 = Math.max(0.02, c.width / p.width), sy0 = Math.max(0.02, c.height / p.height);
    var dx = c.left - p.left, dy = c.top - p.top, N = 40, okno = [], notr = [];
    for (var i = 0; i <= N; i++) {
      var t = i / N, e = krivulja(t);
      var f = zapri ? e : 1 - e;   // delež »kartice«: 1 = kartica, 0 = okno
      var sx = 1 + (sx0 - 1) * f, sy = 1 + (sy0 - 1) * f;
      okno.push({ offset: t, transform: 'translate(' + (dx * f) + 'px,' + (dy * f) + 'px) scale(' + sx + ',' + sy + ')' });
      // Nasprotni razteg omejen na 1/0,5: dokler je okno manjše od 50 %, je vsebina prosojna
      // (ob odpiranju se pretopi šele po 110 ms, ob zapiranju izgine v 110 ms) — kadar je vidna,
      // je vedno v pravi velikosti (preverjeno za kartice od 1 % do 50 % velikosti okna).
      // Brez omejitve je bil razteg pri majhni kartici tudi 8-kraten in brskalnik je moral
      // vsebino izrisati v 8-kratni velikosti: dvakrat več dela in zatikanje na počasnejših napravah.
      notr.push({ offset: t, transform: 'scale(' + (1 / Math.max(sx, 0.5)) + ',' + (1 / Math.max(sy, 0.5)) + ')' });
    }
    return { okno: okno, notr: notr };
  }
  // Kopija leži v oknu (zunaj seznama), zato nanjo ne delujejo pravila, ki veljajo le znotraj
  // seznama (npr. kompaktne vrstice v Prisotnosti: ».pz-seznam .row.pz«) — brez tega je bil prvi
  // okvir odpiranja in zadnji zapiranja drugačen od kartice (poskok). Zato vsak element kopije
  // dobi izračunani slog izvirnika (tudi stanje »miška nad njo«).
  var OKNO_DUH_SLOG = ['display', 'box-sizing', 'grid-template-columns', 'grid-template-rows', 'grid-template-areas',
    'grid-row-start', 'grid-row-end', 'grid-column-start', 'grid-column-end', 'row-gap', 'column-gap',
    'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'align-items', 'align-self', 'justify-content', 'justify-self', 'order',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'min-width', 'max-width', 'min-height', 'position', 'top', 'right', 'bottom', 'left', 'transform',
    'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'text-overflow',
    'white-space', 'overflow-x', 'overflow-y', 'color', 'opacity', 'visibility', 'vertical-align', 'font-variant-numeric',
    'background-color', 'background-image', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius', 'box-shadow',
    '-webkit-line-clamp', '-webkit-box-orient', 'text-decoration-line'];
  // Kopija je že v dokumentu: prepišemo le lastnosti, ki se od izvirnika razlikujejo (od zgoraj
  // navzdol, da otroci podedujejo popravke staršev) — enake ostanejo nedotaknjene, brez zaokroževanja.
  function oknoDuhSlog(izv, kop, koren) {
    var a = getComputedStyle(izv), b = getComputedStyle(kop), imaSlog = izv.hasAttribute('style');
    // element z lastno animacijo (utripajoča pika »na spletu«): ne zamrzni trenutne faze, kopija je mirna
    var anim = izv.getAnimations && izv.getAnimations().some(function (x) { return x.playState === 'running' && x.effect && x.effect.getComputedTiming().iterations === Infinity; });
    for (var i = 0; i < OKNO_DUH_SLOG.length && !anim; i++) {
      var p = OKNO_DUH_SLOG[i];
      // koren: velikost in mesto določa ovoj; vsebina z lastnim slogom (odvito ime ob hoverju) ostane na začetku
      if (koren && /^(min-height|margin|top|right|bottom|left|transform)/.test(p)) continue;
      if (!koren && imaSlog && /^(transform|left|margin)/.test(p)) continue;
      var v = a.getPropertyValue(p); if (b.getPropertyValue(p) !== v) kop.style.setProperty(p, v);
    }
    if (izv instanceof SVGElement) return;
    for (var j = 0; j < izv.children.length && j < kop.children.length; j++) oknoDuhSlog(izv.children[j], kop.children[j], false);
  }
  // Natančna kopija kartice na njenem mestu med animacijo: prvi okvir odpiranja in zadnji
  // okvir zapiranja sta videti kot kartica sama — kartica se poveča v okno (in skrči nazaj),
  // namesto da bi nad njo zrasla kopija, ona pa izginila šele na koncu.
  function oknoDuh(o) {
    // Ovoj dobi razrede starša kartice (.lcell s statusom, mreža skupin …), da kopijo
    // oblikujejo ista pravila kot kartico v seznamu.
    var k = o.kartica, r = k.getBoundingClientRect(), star = k.parentElement;
    var ovoj = document.createElement('div');
    ovoj.className = (star ? [].filter.call(star.classList, function (c) { return c !== 'open' && c !== 'hidden'; }).join(' ') + ' ' : '') + 'okno-duh';
    ovoj.style.left = r.left + 'px'; ovoj.style.top = r.top + 'px';
    ovoj.style.width = r.width + 'px'; ovoj.style.height = r.height + 'px';
    ovoj.setAttribute('aria-hidden', 'true');
    // Videz kartice v trenutku klika (tudi stanje »miška nad njo«: ozadje, obroba, senca),
    // sicer bi kopija ob kliku za trenutek utripnila v videz brez hoverja.
    var kop = k.cloneNode(true);
    kop.classList.remove('okno-vir', 'arh-flash');
    ['id', 'data-id', 'data-i', 'aria-expanded', 'style'].forEach(function (a) { kop.removeAttribute(a); });
    kop.querySelectorAll('[style],[data-pot],[tabindex]').forEach(function (el) { el.removeAttribute('style'); el.removeAttribute('data-pot'); el.removeAttribute('tabindex'); });
    kop.setAttribute('tabindex', '-1');
    // brez prehodov: kopija naj takoj prevzame videz kartice (tudi barve »miška nad njo«), ne pa animira do njega
    kop.style.transition = 'none'; kop.style.animation = 'none';
    kop.querySelectorAll('*').forEach(function (el) { el.style.transition = 'none'; el.style.animation = 'none'; });
    ovoj.appendChild(kop);
    o.back.appendChild(ovoj);   // nad oknom: prvi okvir odpiranja / zadnji zapiranja je kartica
    // ob zapiranju je kartica že skrita (okno-vir) — slog beremo, kot da je vidna (isti korak, brez izrisa)
    var vir = k.classList.contains('okno-vir'); if (vir) k.classList.remove('okno-vir');
    oknoDuhSlog(k, kop, true);
    if (vir) k.classList.add('okno-vir');
    return ovoj;
  }
  // moznosti.glava: funkcija(kartica), ki vrne element glave (sicer kopija kartice);
  // moznosti.obZaprtju: klic, ko je okno zaprto in vsebina vrnjena na svoje mesto;
  // moznosti.osvezi: funkcija(nova kartica) → nova vsebina po ponovnem izrisu seznama
  //   (za razdelke, ki ob vsaki spremembi izrišejo vse na novo, npr. Cenik & Artikli).
  function oknoOdpri(kartica, vsebina, najdi, moznosti) {
    moznosti = moznosti || {};
    if (_okno) oknoZapri(true);
    var back = document.createElement('div'); back.className = 'okno-back';
    var zatemni = document.createElement('div'); zatemni.className = 'okno-zatemni'; back.appendChild(zatemni);
    var panel = document.createElement('div'); panel.className = 'okno' + (moznosti.ozko ? ' okno-ozko' : '');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.tabIndex = -1;
    var notr = document.createElement('div'); notr.className = 'okno-notr';
    var glava = document.createElement('div');
    var telo = document.createElement('div'); telo.className = 'okno-telo';
    var x = document.createElement('button'); x.type = 'button'; x.className = 'doc-x okno-x'; x.setAttribute('aria-label', 'Zapri'); x.innerHTML = IKO_ZAPRI;
    // telefon: Nazaj levo (iz urejanja na podrobnosti, sicer zapre), × desno
    var nz = document.createElement('button'); nz.type = 'button'; nz.className = 'doc-x okno-nazaj'; nz.setAttribute('aria-label', 'Nazaj'); nz.innerHTML = IKO_NAZAJ;
    nz.addEventListener('click', function () { var p = telo.querySelector('[data-preklici]'); if (p && p.offsetParent) p.click(); else oknoKoncaj(); });
    notr.appendChild(glava); notr.appendChild(telo); panel.appendChild(notr); back.appendChild(panel);
    var o = _okno = { back: back, panel: panel, notr: notr, glava: glava, telo: telo, x: x, nz: nz, kartica: kartica, vsebina: vsebina, najdi: najdi,
      id: kartica.dataset.id, fok: fokOpis(kartica), dom: { parent: vsebina.parentNode, next: vsebina.nextSibling, id: vsebina.id },
      glavaFn: moznosti.glava || null, obZaprtju: moznosti.obZaprtju || null, osvezi: moznosti.osvezi || null,
      varuj: moznosti.varuj || null, neshranjeno: moznosti.neshranjeno || null, shrani: moznosti.shrani || null, zavrzi: moznosti.zavrzi || null, odtis: null,
      pojav: !!(moznosti.pojav || kartica.classList.contains('tb-prim') || kartica.classList.contains('nov-plav')) };
    if (o.varuj) o.odtis = oknoOdtis(o);
    oknoGlava();
    vsebina.removeAttribute('id');   // po ponovnem izrisu ima nova kartica element z istim id-jem
    vsebina.classList.add('show');
    telo.appendChild(vsebina);       // ponovna vstavitev znova sproži animacijo razkritja vsebine (adReveal)
    // Stran pod oknom naj ne drsi; širino drsnika nadomesti odmik, da se nič ne premakne.
    var drsnik = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.classList.add('okno-zaklep');
    if (drsnik > 0) document.documentElement.style.paddingRight = drsnik + 'px';
    document.body.appendChild(back);
    x.addEventListener('click', function () { oknoKoncaj(); });
    // Zapri ob kliku na ozadje — a ne, če se je izbira besedila začela v oknu in končala zunaj.
    back.addEventListener('mousedown', function (e) { o.zunaj = e.target === back; });
    back.addEventListener('click', function (e) { if (e.target === back && o.zunaj) oknoKoncaj(); o.zunaj = false; });
    document.addEventListener('keydown', oknoTipka, true);
    o.visina = panel.offsetHeight;
    o.vvPoln = window.visualViewport ? window.visualViewport.height : 0;
    o.sy = window.scrollY;
    // Menjava vsebine (podrobnosti ↔ urejanje, nalaganje) naj višino okna spremeni gladko.
    if (window.ResizeObserver && !oknoMirno()) {
      o.ro = new ResizeObserver(function () {
        // Telefon: okno je visoko kot zaslon. Raztegnjena vsebina bi ob zasuku sledila animaciji in jo prožila v krogu (okno bi obviselo na pol poti).
        if (oknoList()) { o.visina = panel.offsetHeight; return; }
        var tece = o.visAnim && o.visAnim.playState === 'running', prej = tece ? panel.offsetHeight : o.visina;   // nova sprememba med animacijo: naprej od tam, kjer je okno zdaj
        if (tece) o.visAnim.cancel();
        var h = panel.offsetHeight;
        o.visAnim = !o.morf && !o.zapiram && Math.abs(h - prej) > 2 && panel.animate && !back.classList.contains('okno-tipk') ? panel.animate([{ height: prej + 'px' }, { height: h + 'px' }], { duration: 340, easing: OKNO_KRIVULJA }) : null;
        o.visina = h;
      });
      o.ro.observe(vsebina);
    }
    void back.offsetWidth; back.classList.add('show');   // zatemnitev začne takoj (brez čakanja na naslednji okvir)
    // Okno iz gumba + ne raste iz drobnega kroga (pomanjšano okno je bilo raztegnjen pravokotnik z odrezano vsebino):
    // pride kot pogovorna okna portala — iz rahle pomanjšave, kratka pot navzgor, gumb ostane na mestu.
    if (oknoMirno() || !panel.animate) { if (!o.pojav) kartica.classList.add('okno-vir'); back.classList.add('okno-cel'); oknoFokus(o); return; }
    o.morf = true;
    if (o.pojav) {
      var konecPojava = function () { o.morf = false; if (o.zapiram) return; o.visina = panel.offsetHeight; back.classList.add('okno-cel'); oknoVidno(); };
      if (oknoList()) {
        o.list = true; back.classList.add('okno-list');   // med premikom zgornji rob in senca (temna tema: list se loči od potemnjene strani)
        oknoRobovi(panel, true, OKNO_LIST_MS);
        panel.animate([{ transform: 'translate3d(0,100%,0)' }, { transform: 'none' }], { duration: OKNO_LIST_MS, easing: OKNO_KRIVULJA }).finished.then(konecPojava, konecPojava);
        oknoFokus(o);
        return;
      }
      oknoRobovi(panel, true, OKNO_POJAV_MS);
      panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 40, easing: 'ease', fill: 'backwards' });   // stran se najprej zatemni, nato pride okno
      panel.animate([{ transform: 'translate3d(0,14px,0) scale(.965)' }, { transform: 'none' }], { duration: OKNO_POJAV_MS, easing: OKNO_KRIVULJA }).finished.then(konecPojava, konecPojava);
      oknoFokus(o);
      return;
    }
    var kl = oknoKljuci(o, OKNO_ODPRI, false);
    var duh = oknoDuh(o);
    kartica.classList.add('okno-vir');   // kartica se spremeni v okno: njeno mesto se izprazni takoj
    // Okno (s senco) raste iz kartice; kopija kartice nad njim izgine; vsebina se pretopi.
    panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 70, easing: 'linear' });
    duh.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, delay: 30, easing: 'ease', fill: 'forwards' });
    notr.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 70, easing: 'ease', fill: 'backwards' });
    notr.animate(kl.notr, { duration: OKNO_RAST_MS, easing: 'linear' });
    var konecRasti = function () { duh.remove(); o.morf = false; o.visina = panel.offsetHeight; back.classList.add('okno-cel'); oknoVidno(); };   // odprto: telefon — polno ozadje (Safari po njem pobarva pasova); tipkovnica, odprta med rastjo
    oknoRobovi(panel, true, OKNO_RAST_MS);
    panel.animate(kl.okno, { duration: OKNO_RAST_MS, easing: 'linear' }).finished.then(konecRasti, konecRasti);
    oknoFokus(o);
  }
  // Dvojni klik: okno se odpre že ob prvem kliku, drugi pa pade nanj — na ozadje (takoj ga zapre) ali na gumb v njem.
  // Enako ob zapiranju: drugi klik na »Izbriši« v potrditvi bi odprl vrstico pod njo ali pritisnil »Razveljavi«. Klik na istem mestu v 400 ms zato ne velja, če je tam medtem druga plast.
  // Pritisk, narejen prej kot 350 ms po tem, ko je okno prišlo na stran, zato ne velja, tudi če je počasna naprava okno risala dlje (tipkovnica in skripte varovala ne potrebujejo).
  (function () {
    var PLAST = '.okno-back,.sc-modal-back,.dok-lb', odprto = new WeakMap(), zavrnjen = false, zadnji = null;
    new MutationObserver(function (m) {
      m.forEach(function (x) { [].forEach.call(x.addedNodes, function (n) { if (n.nodeType === 1 && n.matches(PLAST)) odprto.set(n, performance.now()); }); });
    }).observe(document.body, { childList: true });
    var zapira = function (b) { return !!b && b.isConnected && b.matches(PLAST) && !b.classList.contains('show'); };   // počasna naprava okno zapira dlje kot 400 ms
    var straza = function (e) {
      if (!e.isTrusted || !e.detail) return;
      var p = e.target && e.target.closest ? e.target.closest(PLAST + ',#side') : null, zdaj = performance.now(), cas = e.timeStamp > zdaj - 5000 && e.timeStamp <= zdaj ? e.timeStamp : zdaj;   // čas pritiska, ne obdelave
      var prej = !!p && cas - (odprto.get(p) || -1e9) < 350 || !!zadnji && zadnji.p !== p && (cas - zadnji.t < 400 || zapira(zadnji.p)) && Math.abs(e.clientX - zadnji.x) < 20 && Math.abs(e.clientY - zadnji.y) < 20;
      if (e.type === 'mousedown') zavrnjen = prej; else { prej = prej || zavrnjen; zavrnjen = false; if (!prej) zadnji = { p: p, t: cas, x: e.clientX, y: e.clientY }; }
      if (prej) { e.preventDefault(); e.stopPropagation(); }
    };
    document.addEventListener('mousedown', straza, true); document.addEventListener('click', straza, true);
    // Klik med zapiranjem okna velja strani pod njim: zapiranje se konča takoj, sicer se vrstica ne bi odprla
    document.addEventListener('click', function (e) { if (!e.defaultPrevented && _okno && _okno.zapiram && _okno.koncaj) _okno.koncaj(); }, true);
  })();
  // Dotik ob odprtem izbirniku, meniju ali seznamu obvestil ga le zapre: vrstice ali gumba pod prstom ne sproži (kot v sistemu)
  (function () {
    var mimo = false, SVOJE = '.cs-open,.cs-trigger,.dk-meni,.dk-vec:not([aria-expanded="true"]),#notifPanel,#notifBtn';
    document.addEventListener('pointerdown', function (e) {
      mimo = !!document.querySelector('.cs-open,.dk-meni,#notifPanel:not(.hidden)') && !(e.target.closest && e.target.closest(SVOJE));
    }, true);
    document.addEventListener('click', function (e) {
      if (!mimo) return; mimo = false;
      if (!e.isTrusted || !e.detail) return;   // tipkovnica in skripte
      e.preventDefault(); e.stopPropagation(); notifOdprt(false);
    }, true);
  })();
  // ── Okno in tipkovnica ──
  // iOS ob vpisu v polje premakne celo stran (tudi zaklenjeno), pritrjeno okno pa pusti na starem mestu: okno zdrsne
  // navzgor (glava izgine), vrstica z gumbi obvisi sredi zaslona, pod oknom se skozi prosojno tipkovnico vidi Domov.
  // Puščici nad tipkovnico skočita le na vidna polja, zato sta preskočili vrstico pod vrstico z gumbi. Okno zato, dokler
  // je tipkovnica odprta, pokrije natanko vidni del nad njo; polje z vnosom in sosednji vrstici ostanejo nad vrstico z gumbi.
  // iPhone polje ob dotiku postavi na sredino vidnega dela in stran premakne z lastno animacijo, ki ji okno ne more slediti
  // (poskoči in zdrsne nazaj). Zato polje na sredino postavimo sami, že ob dotiku: iOS potem nima česa premikati.
  var _tipkH = {};   // izmerjene višine tipkovnic po vrsti (številčnica, števila, črke)
  try { _tipkH = JSON.parse(localStorage.getItem('sc-tipk') || '{}') || {}; } catch (e) { _tipkH = {}; }
  var _dotikT = 0;   // puščici nad tipkovnico nista dotik strani
  document.addEventListener('touchstart', function () { _dotikT = Date.now(); }, { passive: true, capture: true });
  function oknoTipkPolje(el) { return !!(el && el.matches && el.matches('input:not([type]),input[type=text],input[type=number],input[type=email],input[type=tel],input[type=search],input[type=password],input[type=url],textarea')); }
  function oknoTipkVrsta(el) {
    if (el.tagName === 'TEXTAREA') return 'crke';
    if (/^(numeric|decimal|tel)$/.test(el.inputMode || '') || el.type === 'tel') return 'stevilcnica';
    return el.type === 'number' ? 'stevila' : 'crke';
  }
  function oknoTipk(o, y, h) {
    o.back.classList.add('okno-tipk');
    o.back.style.setProperty('--tipk-y', Math.round(y) + 'px');
    o.back.style.setProperty('--tipk-h', Math.round(h) + 'px');
    o.tipkVis = Math.round(h);
    o.visina = o.panel.offsetHeight;
  }
  function oknoTipkKonec(o) {
    clearTimeout(o.tipkZapUra);
    if (!o.back.classList.contains('okno-tipk')) return;
    o.back.classList.remove('okno-tipk');
    ['--tipk-y', '--tipk-h', '--tipk-rob'].forEach(function (p) { o.back.style.removeProperty(p); });
    o.tipkVis = 0; o.rob = 0;
    o.visina = o.panel.offsetHeight;
    oknoStranNazaj(o);
  }
  // Stran pod oknom je iOS med vnosom morda premaknil (pod oknom se ne vidi): nazaj, kjer je bila ob odprtju.
  function oknoStranNazaj(o) { if (o.sy != null && Math.abs(window.scrollY - o.sy) > 1) window.scrollTo(0, o.sy); }
  function oknoVrhnje() { return _obrazci[_obrazci.length - 1] || _okno; }
  function oknoVidno() {
    var o = oknoVrhnje(), vv = window.visualViewport; if (!o || !vv || o.zapiram || o.morf) return;
    var akt = document.activeElement, vnos = oknoTipkPolje(akt) && o.panel.contains(akt);
    var tipk = o.back.classList.contains('okno-tipk');
    o.vvPoln = vnos ? Math.max(o.vvPoln || 0, vv.height) : vv.height;
    if (!(vnos && vv.height < o.vvPoln - 100)) {
      if (o.tipkNapoved) return;
      if (vnos && tipk) {
        // ob prehodu na drugo polje (puščici) iOS za hip javi, da tipkovnice ni: okno ostane, sledi le premiku
        o.back.style.setProperty('--tipk-y', Math.round(vv.offsetTop) + 'px');
        clearTimeout(o.tipkZapUra);
        o.tipkZapUra = setTimeout(function () {
          var v = window.visualViewport;
          if (oknoVrhnje() === o && !o.zapiram && v && v.height >= o.vvPoln - 100) oknoTipkKonec(o);
        }, 350);
        return;
      }
      oknoTipkKonec(o); return;
    }
    var bilo = tipk && !o.tipkNapoved ? o.tipkVis : 0;
    o.tipkNapoved = false; clearTimeout(o.tipkUra); clearTimeout(o.tipkZapUra);
    var h = Math.round(o.vvPoln - vv.height), vrsta = oknoTipkVrsta(akt);
    if (_tipkH[vrsta] !== h) { _tipkH[vrsta] = h; try { localStorage.setItem('sc-tipk', JSON.stringify(_tipkH)); } catch (e) {} }
    oknoTipk(o, vv.offsetTop, vv.height);
    if (Math.abs(bilo - o.tipkVis) > 1) oknoPokaziPolje(akt);   // le ob spremembi višine — ne med uporabnikovim drsenjem
  }
  // Polje z vnosom na sredino vidnega dela. Zadnjim poljem doda prostor nad vrstico z gumbi, da pridejo do sredine.
  function oknoNaSredino(o, el, gladko) {
    var telo = o.telo; if (!telo.contains(el)) return;
    var b = o.back.getBoundingClientRect(), r = el.getBoundingClientRect();
    var vis = el.tagName === 'TEXTAREA' ? Math.min(r.height, 44) : r.height;   // večvrstično polje: šteje prva vrstica (kazalček)
    var d = Math.round(r.top + vis / 2 - (b.top + (o.tipkVis || b.height) / 2));
    var pros = telo.scrollHeight - telo.clientHeight - telo.scrollTop;
    if (d > pros) { o.rob = (o.rob || 0) + Math.ceil(d - pros); o.back.style.setProperty('--tipk-rob', o.rob + 'px'); }
    if (Math.abs(d) < 1) return;
    if (gladko && !manjGibanja()) { oknoDrsi(telo, telo.scrollTop + d); return; }
    telo._drsi = null; telo.scrollTop += d;
  }
  // Gladek premik seznama (puščici nad tipkovnico); brskalnikov gladki pomik iOS ob menjavi polja prekine.
  function oknoDrsi(telo, cilj) {
    var od = telo.scrollTop, t0 = performance.now(), dotik = _dotikT, tok = telo._drsi = {};
    (function korak(t) {
      if (telo._drsi !== tok || _dotikT !== dotik) return;   // nov premik ali prst na zaslonu: ustavi se
      var p = Math.min(1, Math.max(0, (t - t0) / 320));
      telo.scrollTop = od + (cilj - od) * OKNO_ODPRI(p);
      if (p < 1) requestAnimationFrame(korak); else telo._drsi = null;
    })(t0);
  }
  // Polje z vnosom naj bo vidno nad vrstico z gumbi, pri količinah tudi vrstici nad in pod njim.
  function oknoPokaziPolje(el) {
    var o = oknoVrhnje(); if (!o || !el || !o.telo.contains(el)) return;
    var telo = o.telo, vr = el.closest('.ur-post') || el, r = vr.getBoundingClientRect(), t = telo.getBoundingClientRect();
    var vrh = t.top + 8, dno = t.bottom, bar = telo.querySelector('.u-acts.nl-akc,.u-acts.obr-akc,.sc-modal-acts');
    if (bar && getComputedStyle(bar).position === 'sticky' && !bar.contains(el)) dno = Math.min(dno, bar.getBoundingClientRect().top);
    dno -= 8;
    var sos = function (x) { return x && x.classList && x.classList.contains('ur-post') ? x : null; };
    var nas = vr !== el ? sos(vr.nextElementSibling) : null, pre = vr !== el ? sos(vr.previousElementSibling) : null;
    var spodaj = nas ? nas.getBoundingClientRect().bottom : r.bottom, zgoraj = pre ? pre.getBoundingClientRect().top : r.top, d = 0;
    if (spodaj > dno) d = spodaj - dno; else if (zgoraj < vrh) d = zgoraj - vrh;
    if (r.top - d < vrh) d = r.top - vrh;   // vrstica z vnosom ima prednost pred sosednjima
    if (r.bottom - d > dno) d = r.bottom - dno;
    if (Math.abs(d) >= 1) telo.scrollTop += d;
  }
  document.addEventListener('focusin', function (e) {
    var o = oknoVrhnje(), el = e.target, vv = window.visualViewport;
    if (!o || o.zapiram || o.morf || !o.panel.contains(el) || !oknoTipkPolje(el)) return;
    clearTimeout(o.tipkZapUra);
    var tipk = o.back.classList.contains('okno-tipk');
    // telefon: okno se skrči že ob dotiku, na pričakovano višino tipkovnice, polje gre na sredino — iOS strani ne premakne
    if (vv && !tipk && Date.now() - _dotikT < 1500 && matchMedia('(max-width:560px) and (pointer:coarse)').matches) {   // brez dotika iOS tipkovnice ne odpre
      var h = _tipkH[oknoTipkVrsta(el)] || _tipkH.stevilcnica || _tipkH.crke || _tipkH.stevila || Math.round(vv.height * 0.46);
      if (vv.height - h > 200) {
        o.tipkNapoved = true; oknoTipk(o, vv.offsetTop, vv.height - h);
        clearTimeout(o.tipkUra); o.tipkUra = setTimeout(function () { o.tipkNapoved = false; oknoVidno(); }, 2000);   // tipkovnice ni (zunanja): nazaj
        oknoNaSredino(o, el, false);
        return;
      }
    }
    if (tipk) oknoNaSredino(o, el, Date.now() - _dotikT > 700);   // puščici: gladko; dotik: takoj, preden polje premakne iOS
    else oknoPokaziPolje(el);
  });
  if (window.visualViewport) { window.visualViewport.addEventListener('resize', oknoVidno); window.visualViewport.addEventListener('scroll', oknoVidno); }
  // Fokus na okno samo (bralnik zaslona prebere naslov okna, Tab gre na prvi gumb v njem).
  // Prej je bil na gumbu × — Safari je ob odprtju okoli njega izrisal debel obroč.
  function oknoFokus(o) { try { o.panel.focus({ preventScroll: true }); } catch (e) {} }
  function oknoTipka(e) {
    if (e.key !== 'Escape' || !_okno) return;
    // Najprej naj se zapre tisto, kar je odprto NAD oknom (potrditev, predogled, spustni meni).
    if (document.querySelector('.sc-modal-back, .dok-lb, .cs-open')) return;
    if (e.target.closest && e.target.closest('.art-row-edit')) return;   // Esc prekliče le vrstico, ki se ureja
    e.preventDefault(); oknoKoncaj();
  }
  // Okno z obrazcem (moznosti.varuj = naslov vprašanja): odtis je stanje polj ob zadnjem shranjenem izrisu, null = obrazec se še nalaga.
  function oknoOdtis(o) {
    var d = [].map.call(o.vsebina.querySelectorAll('input:not([type="hidden"],.cs-isci),select,textarea'), function (f) { return f.type === 'checkbox' || f.type === 'radio' ? f.checked : f.value; });
    [].forEach.call(o.vsebina.querySelectorAll('.seg-b.on'), function (b) { d.push(b.textContent); });
    [].forEach.call(o.vsebina.querySelectorAll('[role="switch"]'), function (b) { d.push(b.getAttribute('aria-checked')); });
    [].forEach.call(o.vsebina.querySelectorAll('[data-odtis]'), function (b) { d.push(b.getAttribute('data-odtis')); });
    return d.join('\u0001');
  }
  function oknoNeshranjeno(o) { return !!(o && o.varuj && (o.neshranjeno ? o.neshranjeno() : o.odtis != null && oknoOdtis(o) !== o.odtis)); }
  // Obrazec je pravkar izrisan ali shranjen: to je novo izhodišče. Če je shranjevanje sprožilo vprašanje ob zapiranju, se okno zdaj zapre.
  function oknoZapomni(vsebina, nalaga) {
    var o = _okno; if (!o || o.vsebina !== vsebina || !o.varuj) return;
    o.odtis = nalaga ? null : oknoOdtis(o);
    if (!nalaga && o.poShranitvi) { o.poShranitvi = false; setTimeout(function () { if (_okno === o) oknoZapri(); }); }
  }
  function oknoPoShranitvi() {
    var o = _okno; if (!o || !o.poShranitvi) return false;
    o.varuj = null; o.zavrzi = null; o.poShranitvi = false; oknoZapri(); return true;
  }
  function oknoVprasaj(o) {
    return new Promise(function (resolve) {
      var back = document.createElement('div'); back.className = 'sc-modal-back';
      back.innerHTML = '<div class="sc-modal okno-vpr" role="dialog" aria-modal="true"><h4></h4><div class="sc-modal-acts">' +
        '<button type="button" class="sc-modal-btn ghost nevarno" data-v="zavrzi">Zavrzi</button><button type="button" class="sc-modal-btn ghost" data-v="">Nadaljuj</button><button type="button" class="sc-modal-btn primary" data-v="shrani">' + escape_(o.varuj.split(' ')[0]) + '</button></div></div>';
      back.querySelector('h4').textContent = o.varuj;
      document.body.appendChild(back);
      _modalA11y(back);
      requestAnimationFrame(function () { back.classList.add('show'); });
      var done = false;
      function zapri(v) {
        if (done) return; done = true; back.classList.remove('show'); document.removeEventListener('keydown', onKey, true);
        setTimeout(function () { if (back.parentNode) back.parentNode.removeChild(back); }, 180); _modalVrniFokus(back); resolve(v);
      }
      function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zapri(''); } }
      document.addEventListener('keydown', onKey, true);
      back.addEventListener('click', function (e) { if (e.target === back) zapri(''); });
      back.querySelectorAll('[data-v]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); zapri(b.dataset.v); }); });
      modalFokus(back, back.querySelector('[data-v="shrani"]'));
    });
  }
  // zaprt ali osvežen zavihek z neshranjenim vnosom: brskalnik vpraša s svojim oknom
  window.addEventListener('beforeunload', function (e) {
    if (!oknoNeshranjeno(_okno) && !secNeshranjeno() && ![].some.call(document.querySelectorAll('.sc-modal-back.show'), function (b) { return b._neshranjeno && b._neshranjeno(); })) return;
    if (_osnVarno) return;   // stran nalaga portal sam, osnutek je shranjen
    if (!jeIos()) _osnZapuscam = 1;
    e.preventDefault(); e.returnValue = '';
  });
  // Zapiranje, ki ga sproži uporabnik (mimo okna, ×, Esc, Nazaj, Prekliči). kon = kaj namesto zapiranja okna (npr. nazaj na podrobnosti).
  async function oknoKoncaj(kon) {
    var o = _okno; if (!o || o.zapiram || o.sprasujem) return;
    if (!oknoNeshranjeno(o)) { if (kon) kon(); else oknoZapri(); return; }
    if (o.vsebina.querySelector('button.nalaga,[data-pv-ustvari]:disabled')) { if (!kon) o.poShranitvi = true; return; }   // shranjevanje že teče: okno se zapre, ko je shranjeno
    o.sprasujem = true;
    if (o.back.classList.contains('okno-tipk')) { try { document.activeElement.blur(); } catch (e) {} await new Promise(function (ok) { setTimeout(ok, 380); }); }
    var izbira = await oknoVprasaj(o);
    o.sprasujem = false;
    if (_okno !== o) return;
    if (izbira === 'zavrzi') { o.odtis = null; o.poShranitvi = false; if (kon) kon(); else { if (o.zavrzi) o.zavrzi(); oknoZapri(); } return; }
    if (izbira !== 'shrani') return;
    if (o.shrani) { o.poShranitvi = true; o.shrani(); return; }
    var g = [].filter.call(o.vsebina.querySelectorAll('[data-pv-ustvari],[data-shrani],[data-opomba-shrani],[data-ustvari]'), function (b) { return b.offsetParent; })[0];
    if (g) { o.poShranitvi = true; g.click(); }
  }
  function oknoZapri(takoj) {
    var o = _okno; if (!o || o.zapiram) return;
    o.zapiram = true;
    var tipk = o.back.classList.contains('okno-tipk');
    clearTimeout(o.tipkUra);
    if (tipk) { try { document.activeElement.blur(); } catch (e) {} }
    o.back.classList.remove('okno-cel');
    document.removeEventListener('keydown', oknoTipka, true);
    if (o.ro) o.ro.disconnect();
    var k = (o.najdi && o.najdi()) || null;   // po ponovnem izrisu je kartica nov element
    var konec = function () {
      if (o.koncano) return; o.koncano = true;
      if (tipk) oknoStranNazaj(o);
      o.back.remove();
      var v = o.vsebina;
      v.classList.remove('show'); if (o.dom.id) v.id = o.dom.id;
      // Vsebino vrni na njeno mesto; če je seznam medtem izrisan na novo, je stara odveč.
      if (o.dom.parent && o.dom.parent.isConnected) o.dom.parent.insertBefore(v, (o.dom.next && o.dom.next.parentNode === o.dom.parent) ? o.dom.next : null);
      else v.remove();
      if (!_okno || _okno === o) {
        document.querySelectorAll('.okno-vir').forEach(function (el) { el.classList.remove('okno-vir'); });
        document.documentElement.classList.remove('okno-zaklep');
        document.documentElement.style.paddingRight = '';
      } else if (o.kartica && o.kartica !== _okno.kartica) {
        // med zapiranjem je že odprto novo okno: pospravi le svoje, novega (izvor, zaklep strani) ne
        o.kartica.classList.remove('okno-vir');
      }
      if (_okno === o) _okno = null;
      if (k && !takoj) { try { k.focus({ preventScroll: true }); } catch (e) {} }
      else if (!takoj && _stipko && o.fok && !fokVrni(o.fok)) _fok = o.fok;   // izbrisan zapis: naprej z naslednjim
      if (o.obZaprtju) { try { o.obZaprtju(k); } catch (e) {} }
    };
    o.koncaj = konec;
    if (takoj || _zgo.gib || oknoMirno() || !o.panel.animate) { konec(); return; }
    o.back.classList.remove('show');
    if (o.pojav && !tipk) {   // okno iz gumba +: odide tako, kot je prišlo (izhod pogovornih oken portala)
      o.panel.getAnimations().forEach(function (a) { a.cancel(); });
      if (o.list) {   // telefon: list zdrsne nazaj dol
        oknoRobovi(o.panel, false, OKNO_LIST_ZAPRI_MS);
        o.panel.animate([{ transform: 'none' }, { transform: 'translate3d(0,100%,0)' }], { duration: OKNO_LIST_ZAPRI_MS, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).finished.then(konec, konec);
        return;
      }
      oknoRobovi(o.panel, false, 220);
      o.panel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease', fill: 'forwards' });
      o.panel.animate([{ transform: 'none' }, { transform: 'translate3d(0,14px,0) scale(.965)' }], { duration: 220, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).finished.then(konec, konec);
      return;
    }
    if (!k || tipk) {   // kartice ni več (izbrisana, izpadla iz filtra) ali se zapira tipkovnica → okno samo izgine
      o.panel.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(8px) scale(.98)' }], { duration: 200, easing: 'ease', fill: 'forwards' }).finished.then(konec, konec);
      return;
    }
    if (o.kartica !== k) o.kartica.classList.remove('okno-vir');   // okno gre drugam (npr. gumb → kartica novega lista): izvor se vrne takoj
    o.kartica = k;
    k.classList.add('okno-vir');   // med krčenjem je mesto še prazno; kartica se vrne, ko je okno spet ona
    // Kartica mora biti na zaslonu, sicer bi se okno skrčilo nekam izven pogleda.
    var r = k.getBoundingClientRect(), tb = document.querySelector('.topbar'), vrh = tb ? tb.offsetHeight : 0;
    if (r.bottom < vrh || r.top > window.innerHeight) { try { k.scrollIntoView({ block: 'center' }); } catch (e) {} }
    // Morebitna še tekoča rast ali sprememba višine: izhodišče mora biti mirujoče okno.
    o.panel.getAnimations().forEach(function (a) { a.cancel(); });
    o.notr.getAnimations().forEach(function (a) { a.cancel(); });
    var kl = oknoKljuci(o, OKNO_ZAPRI, true);
    var duh = oknoDuh(o);
    o.notr.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, easing: 'ease', fill: 'forwards' });
    o.notr.animate(kl.notr, { duration: OKNO_KRCENJE_MS, easing: 'linear', fill: 'forwards' });
    duh.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 130, delay: 60, easing: 'ease', fill: 'both' });
    o.panel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, delay: 130, easing: 'linear', fill: 'forwards' });   // senca okna ugasne, ko je okno že kartica
    oknoRobovi(o.panel, false, OKNO_KRCENJE_MS);
    o.panel.animate(kl.okno, { duration: OKNO_KRCENJE_MS, easing: 'linear', fill: 'forwards' }).finished.then(konec, konec);
  }
  // Seznam pod oknom je bil izrisan na novo (shranjevanje, brisanje, osvežitev):
  // poveži okno z novo kartico ali ga zapri, če kartice ni več.
  function oknoPoIzrisu() {
    var o = _okno; if (!o || o.zapiram) return;
    var k = o.najdi && o.najdi();
    if (!k) {
      if (oknoNeshranjeno(o)) return;   // neshranjeno urejanje ne izgine zaradi osvežitve seznama
      if (o.vsebina._note && !o.izbrisan && !LISTI.some(function (l) { return l.id === o.vsebina._id; })) toast('Spremni list je medtem izbrisan');
      oknoZapri(); return;
    }
    if (k !== o.kartica) { o.kartica = k; if (!o.morf) k.classList.add('okno-vir'); }
    if (o.osvezi) { var nova = o.osvezi(k); if (nova && nova !== o.vsebina) oknoZamenjajVsebino(nova); }
    if ('_kartica' in o.vsebina) o.vsebina._kartica = k;
    oknoGlava();
  }
  // Seznam je izrisan na novo in ima svežo vsebino za odprto okno: zamenjaj jo v oknu.
  // Stara vsebina je odveč; ob zaprtju se nova vrne na mesto v novem izrisu.
  function oknoZamenjajVsebino(nova) {
    var o = _okno; if (!o) return;
    if (o.ro) o.ro.unobserve(o.vsebina);
    o.vsebina.remove();
    o.dom = { parent: nova.parentNode, next: nova.nextSibling, id: nova.id };
    nova.removeAttribute('id'); nova.classList.add('show');
    o.telo.appendChild(nova); o.vsebina = nova;
    if (o.ro) o.ro.observe(nova);
  }

  /* ══════════ ARHIV ══════════ */
  // mera: 'kg' / 'cena' — ob razvrščanju po teži ali vrednosti kartica pokaže še to vrednost.
  // Naslov dneva nad spremnimi listi: »Danes, 21. oktober«, »Včeraj, …«, »Torek, 14. oktober« (leto le, če ni letošnje).
  function mesecNaslov(iso) { var t = new Date(String(iso || '').slice(0, 7) + '-15T12:00:00').toLocaleDateString('sl-SI', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); }
  function danKratko(iso) { return new Date(String(iso || '').slice(0, 10) + 'T12:00:00').toLocaleDateString('sl-SI', { day: 'numeric', month: 'long' }).replace(/\s/g, '\u00a0'); }
  function danNaslov(iso) {
    var s = String(iso || '').slice(0, 10); if (!s) return '—';
    var d = new Date(s + 'T12:00:00'), z = slo(); z.setHours(12, 0, 0, 0);
    var razlika = Math.round((z - d) / 864e5);
    var dm = danKratko(s) + (d.getFullYear() !== z.getFullYear() ? ' ' + d.getFullYear() : '');
    if (razlika === 0) return 'Danes, ' + dm;
    if (razlika === 1) return 'Včeraj, ' + dm;
    var dan = d.toLocaleDateString('sl-SI', { weekday: 'long' });
    return dan.charAt(0).toUpperCase() + dan.slice(1) + ', ' + dm;
  }
  // poDnevih: listi so razvrščeni po datumu → nad vsakim dnem naslov dneva (datum ni več na kartici)
  function tabelaListov(vrstice, klikljivo, mera, poDnevih) {
    if (!vrstice.length) return LISTI_NAPAKA ? napakaListi() : prazniListi(OSEBJE ? 'osebje' : 'stranka');
    var _zadnjiDan = null;
    return '<div class="rows' + (poDnevih ? ' po-dnevih' : '') + (OSEBJE ? '' : ' brez-kljuk') + '">' + vrstice.map((l, i) => {
      var _dan = String(l.doc_date || '').slice(0, 10), _glava = '';
      // stranka ima večinoma en list na dan: naslov je mesec, dan pa na kartici
      var _skup = OSEBJE ? _dan : _dan.slice(0, 7);
      if (poDnevih && _skup !== _zadnjiDan) { _glava = '<div class="a-dan" role="heading" aria-level="3">' + escape_(OSEBJE ? danNaslov(_dan) : mesecNaslov(_dan)) + '</div>'; _zadnjiDan = _skup; }
      let mer = '';
      if (mera === 'kg') mer = '<span class="num a-mer">' + (l.weight_kg != null ? tezaFmt(l.weight_kg) : '') + '</span>';
      else if (mera === 'cena') {
        const v = arhVrednost(l);
        mer = '<span class="num a-mer" title="' + (v == null ? 'Vrednost še ni izračunana' : 'Vrednost brez DDV' + (v.brez ? ' · ' + sklonPostavk(v.brez) + ' brez cene' : '')) + '">' + (v == null ? '' : cenaFmt(v.neto) + (v.brez ? '*' : '')) + '</span>';
      }
      const prazno = !(l.total_pieces > 0);
      const legacy = STAR_SET.has(l.id);   // vsebuje star zapis (postavka brez povezave na artikel)
      const pot = l.potrjeno === true;
      const stat = !OSEBJE ? 'siva' : prazno ? 'red' : (pot ? 'green' : 'yellow');
      const zaklep = prazno || legacy;                 // ni mogoče potrditi
      const clk = OSEBJE && !zaklep;
      const chkTitle = legacy ? 'Star zapis, ni ga mogoče potrditi' : (prazno ? 'Prazen list, ni ga mogoče potrditi' : (pot ? 'Prekliči potrditev' : 'Potrdi'));
      const chk = !OSEBJE ? '' : '<span class="arh-chk' + (pot ? ' on' : '') + (clk ? ' clk' : ' dis') + (legacy && !prazno ? ' leg' : '') + '"' + (clk ? ' data-pot="' + l.id + '" role="button" tabindex="0" aria-label="' + chkTitle + ' ' + escape_(l.number || '') + '"' : '') + ' title="' + chkTitle + '">' + (pot ? IKO_KLJUKICA : (legacy && !prazno ? IKO_ZGOD : '')) + '</span>';
      // krožec za izbiro več listov (viden le v načinu »Izberi«, na mestu kljukice)
      const izbran = klikljivo && ARH_IZB && ARH_IZB.has(l.id);
      return _glava + `<div class="lcell arh-${stat}${izbran ? ' izbran' : ''}">
    <button class="a-row" type="button" data-i="${i}" data-id="${l.id}" style="${naslovnica(BARVE_STANJA[stat], l.id)}" aria-label="${escape_([l.number || 'Spremni list', OSEBJE && ORGIME[l.org_id], datum(l.doc_date), sklonKosov(l.total_pieces || 0)].filter(Boolean).join(', '))}" aria-expanded="false"${klikljivo && ARH_IZB ? ' aria-pressed="' + (izbran ? 'true' : 'false') + '"' : ''}
      ${klikljivo ? '' : 'style="cursor:default"'}>
      ${klikljivo ? '<span class="a-sel" aria-hidden="true"></span>' : ''}${chk}<span class="a-num">${escape_(l.number || '—')}${OSEBJE && l.popravljeno_at ? '<span class="a-pop" title="Popravljeno v aplikaciji' + (l.popravil ? ' · ' + escape_(l.popravil) : '') + '">' + IKO_T_SVINC + '</span>' : ''}</span>
      <span class="a-cli">${escape_(OSEBJE ? ORGIME[l.org_id] || '—' : danKratko(_dan))}${OSEBJE ? '' : '<span class="a-cli-k"> · ' + sklonKosov(l.total_pieces || 0) + '</span>'}${l.transport === 'izredni' ? '<span class="a-izr" title="Izredni prevoz">Izredni</span>' : ''}</span>
      <span class="a-foot${mer ? ' z-mero' : ''}"><span class="num a-date">${datum(l.doc_date)}</span>${OSEBJE && l.issued_name ? '<span class="a-izdal" title="Izdelal spremni list">' + escape_(l.issued_name) + '</span>' : ''}<span class="num a-qty">${sklonKosov(l.total_pieces || 0)}</span>${mer}</span>
      <span class="chev" aria-hidden="true">${klikljivo ? '›' : ''}</span>
    </button>
    <div class="a-det" id="det${i}"></div></div>`;
    }).join('') + '</div>';
  }
  // ── Dve različici lista (urejen na tablici, medtem pa potrjen ali spremenjen v portalu) ──────────────────────────
  var KONFLIKTI = [], KONF_PORTAL = {};   // KONF_PORTAL: isti listi, kot so zdaj v portalu
  async function naloziKonflikte() {
    if (!OSEBJE) { KONFLIKTI = []; return; }
    try {
      var r = await sb.from('delivery_note_conflicts').select('*').order('created_at', { ascending: true }); if (r.error) throw r.error;
      var ids = r.data.map(function (k) { return k.note_id; }).filter(Boolean), po = {};
      if (ids.length) {
        var l = await sb.from('delivery_notes').select('id,org_id,doc_date,number,transport,opomba_stranka,opomba_evidenca,popravki,potrjeno,deleted_at,delivery_note_items(article_name,pieces,sort_order)').in('id', ids); if (l.error) throw l.error;
        l.data.forEach(function (x) { po[x.id] = x; });
      }
      KONFLIKTI = r.data; KONF_PORTAL = po;
    } catch (e) {}   // ostane zadnje znano
  }
  function razlicicBesedilo(n) { var m = n % 100; return stevilo(n) + (m === 1 ? ' list ima' : m === 2 ? ' lista imata' : m === 3 || m === 4 ? ' listi imajo' : ' listov ima') + ' dve različici'; }
  function razliciceOdpri() { $('arhivKonflikti').dataset.open = '1'; arhivZa(''); }
  function risiKonflikti() {
    var box = $('arhivKonflikti'); if (!box) return;
    if (!OSEBJE || !KONFLIKTI.length) { box.innerHTML = ''; box.className = ''; box.removeAttribute('data-open'); return; }
    var open = box.dataset.open === '1';
    box.className = 'konf-card';
    box.innerHTML = '<div class="konf-head"><span class="konf-warn">' + IKO_T_POZOR + razlicicBesedilo(KONFLIKTI.length) + '</span><button type="button" class="btn-mini konf-toggle">' + (open ? 'Skrij' : 'Reši') + '</button></div>' +
      (open ? '<div class="konf-list">' + KONFLIKTI.map(risiEnKonflikt).join('') + '</div>' : '');
    box.querySelector('.konf-toggle').addEventListener('click', function () { box.dataset.open = open ? '0' : '1'; risiKonflikti(); });
    if (open) box.querySelectorAll('[data-keep]').forEach(function (b) { b.addEventListener('click', function () { resiKonflikt(b.dataset.id, b.dataset.keep); }); });
  }
  function popravkiOba(a, b) { var v = function (s) { return String(s || '').split('\n').filter(Boolean); }, p = v(a); return p.concat(v(b).filter(function (x) { return p.indexOf(x) < 0; })); }
  // Obe različici drug ob drugem: glava in opombi le, kadar se razlikujejo; enake postavke so sive
  function risiEnKonflikt(k) {
    var pn = KONF_PORTAL[k.note_id], vr = '', kosi = {}, red = [], izr = function (x) { return x.transport === 'izredni' ? 'Izredni' : 'Redni'; };
    var vrsta = function (ime, a, b, bes) { vr += '<tr class="' + (a === b ? 'enako' : '') + (bes ? ' konf-bes' : '') + '"><th scope="row">' + escape_(ime) + '</th><td>' + escape_(a || '–') + '</td><td>' + escape_(b || '–') + '</td></tr>'; };
    var razlika = function (ime, a, b, bes) { if (pn && a !== b) vrsta(ime, a, b, bes); };
    var stej = function (post, kam) { (post || []).forEach(function (x) { var ime = String(x.naziv || x.article_name || '').trim(), kl = ime.toLowerCase(); if (!kl) return; if (!kosi[kl]) { kosi[kl] = { ime: ime, p: 0, t: 0 }; red.push(kl); } kosi[kl][kam] += Number(x.kosov != null ? x.kosov : x.pieces) || 0; }); };
    if (pn) {
      stej((pn.delivery_note_items || []).slice().sort(function (a, b) { return a.sort_order - b.sort_order; }), 'p');
      razlika('Stranka', ORGIME[pn.org_id] || '', k.org_id && k.org_id !== pn.org_id ? ORGIME[k.org_id] || k.org_name || '' : ORGIME[pn.org_id] || '');
      razlika('Datum', datum(pn.doc_date), datum(k.doc_date || pn.doc_date)); razlika('Št.', pn.number, k.number || pn.number); razlika('Vrsta prevoza', izr(pn), izr(k));
    }
    stej(Array.isArray(k.postavke) ? k.postavke : [], 't');
    red.forEach(function (x) { var q = kosi[x]; vrsta(q.ime, q.p ? stevilo(q.p) : '', q.t ? stevilo(q.t) : ''); });
    if (k.opomba_stranka != null) razlika('Opomba na spremnem listu', pn && pn.opomba_stranka || '', k.opomba_stranka, true);   // null: na tablici ni bila spremenjena
    if (k.opomba_evidenca != null) razlika('Interna opomba', pn && pn.opomba_evidenca || '', k.opomba_evidenca, true);
    var dn = popravkiOba(pn && pn.popravki, k.popravki).reverse(); if (dn.length) vr += '<tr><td colspan="3"><div class="ur-popravki">' + dn.map(escape_).join('<br>') + '</div></td></tr>';
    var gumb = function (keep, bes, opis) { return '<button type="button" class="btn-mini konf-keep' + (keep === 'tablica' ? ' primary' : '') + '" data-keep="' + keep + '" data-id="' + escape_(String(k.id)) + '" aria-label="' + opis + '">' + bes + '</button>'; };
    return '<div class="konf-row"><div class="konf-title">' + escape_((pn && pn.number) || k.number || '—') + ' · ' + escape_((pn && ORGIME[pn.org_id]) || k.org_name || '—') + '</div>' +
      '<table class="konf-tbl"><thead><tr><td></td><th scope="col">Portal' + (!pn ? '<small>lista ni več</small>' : pn.deleted_at ? '<small>v košu</small>' : pn.potrjeno ? '<small>potrjen</small>' : '') + '</th><th scope="col">Tablica' + (k.popravil ? '<small>' + escape_(k.popravil) + '</small>' : '') + '</th></tr></thead><tbody>' + vr + '</tbody>' +
      '<tfoot><tr><td></td><td>' + (pn ? gumb('portal', 'Obdrži', 'Obdrži različico iz portala') : '') + '</td><td>' + (pn ? gumb('tablica', 'Obdrži', 'Obdrži različico s tablice') : gumb('portal', 'Zavrzi', 'Zavrzi različico s tablice')) + '</td></tr></tfoot></table></div>';
  }
  async function resiKonflikt(id, keep) {
    var k = KONFLIKTI.find(function (x) { return String(x.id) === String(id); }); if (!k) return;
    var tab = keep === 'tablica' && k.note_id, ni = !KONF_PORTAL[k.note_id], li = null;
    if (tab) {
      var rl = await sb.from('delivery_notes').select('org_id,doc_date,number,popravki,deleted_at').eq('id', k.note_id).maybeSingle();
      if (rl.error) { toast(napakaBesedilo(rl.error)); return; }
      li = rl.data; if (!li) { toast('Tega lista ni več'); return; }
    }
    var ok = await potrdiModal(ni ? { naslov: 'Zavrzi različico s tablice?', sporocilo: 'Spremnega lista ' + (k.number || '') + ' v portalu ni več.', potrdi: 'Zavrzi', preklici: 'Prekliči', nevarno: true } : { naslov: keep === 'tablica' ? 'Obdrži različico s tablice?' : 'Obdrži različico iz portala?', sporocilo: 'Spremni list ' + (k.number || '') + '. ' + (keep !== 'tablica' ? 'Različica s tablice se zavrže.' : li && li.deleted_at ? 'List je v košu, zato se tudi obnovi.' : 'Različica iz portala se prepiše.'), potrdi: 'Potrdi', preklici: 'Prekliči' });
    if (!ok) return;
    try {
      if (tab) {
        if (li.deleted_at && !await listIzKosa(k.note_id)) return;
        var patch = { weight_kg: k.weight_kg, transport: (k.transport === 'izredni' ? 'izredni' : 'redni'), issued_name: k.issued_name, popravil: k.popravil, popravljeno_at: new Date().toISOString(), popravki: popravkiOba(li.popravki, k.popravki).join('\n') || null };
        ['opomba_stranka', 'opomba_evidenca'].forEach(function (o) { if (k[o] != null) patch[o] = k[o]; });   // null = na tablici ni bila spremenjena
        var org = k.org_id && ORGVSE[k.org_id] ? k.org_id : li.org_id; if (org !== li.org_id) patch.org_id = org;
        if (k.doc_date && k.doc_date !== li.doc_date) patch.doc_date = k.doc_date;
        if (k.number && k.number !== li.number && k.doc_seq && k.doc_year) { patch.doc_seq = k.doc_seq; patch.doc_year = k.doc_year; }
        var items = await postavkeVrstice(org, (Array.isArray(k.postavke) ? k.postavke : []).filter(function (p) { return p && p.naziv; }).map(function (p) { return { naziv: String(p.naziv), kosov: Number(p.kosov) || 0, artId: null, sifra: null }; }));
        var e1 = (await sb.rpc('app_shrani_list', { p_id: k.note_id, p_list: patch, p_postavke: items, p_tudi_potrjen: true })).error; if (e1) throw e1;
        pozabiPostavke(k.note_id);
        logDodaj('Arhiv', 'Urejeno', 'Obdržana različica s tablice · ' + (k.number || ''));
      } else {
        logDodaj('Arhiv', 'Urejeno', 'Obdržana različica iz portala · ' + (k.number || ''));
      }
      var e2 = (await sb.from('delivery_note_conflicts').delete().eq('id', k.id)).error; if (e2) throw e2;
      toast(keep === 'tablica' ? 'Velja različica s tablice' : ni ? 'Različica je zavržena' : 'Velja različica iz portala');
      await naloziListe(); await naloziKonflikte(); risiArhiv();
    } catch (e) { toast(napakaBesedilo(e)); }
  }
  // ── Razvrščanje po vrednosti (Arhiv → »Cena«) ──
  // Vrednost lista = vsota (cena po ceniku × kosov) brez DDV, izračunana enako kot v Fakturah:
  // postavka → artikel (article_id, sicer ime pri stranki) → šifra cenika → cena, vse na dan lista.
  // Cene vidi le, kdor sme v Fakture. Postavke se berejo v _POST_CACHE (isti kot ob odpiranju lista),
  // zato po urejanju lista (pozabiPostavke) vrednost tistega lista samodejno izračunamo znova.
  var _arhArtMap = null, _arhCeneP = null, _arhCeneNapaka = false;
  function arhSmeCene() { return sme('fakture'); }
  function arhSortMoznosti() {
    var s = $('arhivSort'); if (!s) return;
    if (!OSEBJE) {   // stranka: brez razvrščanja po stranki in teži, išče po številki
      s.querySelectorAll('option[value^="stranka_"],option[value^="kg_"]').forEach(function (e) { e.remove(); });
      $('arhivIsci').placeholder = 'Številka …'; $('arhivIsci').setAttribute('aria-label', 'Iskanje po številki');
    }
    var ima = !!s.querySelector('option[value="cena_desc"]'), sme_ = arhSmeCene();
    if (sme_ && !ima) {
      [['cena_desc', 'Cena ↓'], ['cena_asc', 'Cena ↑']].forEach(function (o) {
        var e = document.createElement('option'); e.value = o[0]; e.textContent = o[1]; s.appendChild(e);
      });
    } else if (!sme_ && ima) {
      if (/^cena_/.test(s.value)) s.value = 'st_desc';
      s.querySelectorAll('option[value^="cena_"]').forEach(function (e) { e.remove(); });
    }
  }
  function arhCenePripravljene(listi) { return !!(_arhArtMap && CENIKMAP) && listi.every(function (l) { return _POST_CACHE[l.id]; }); }
  function arhVrednost(l) {
    var p = _POST_CACHE[l.id]; if (!p || !_arhArtMap || !CENIKMAP) return null;
    var neto = 0, brez = 0;
    p.forEach(function (it) {
      var c = cenaZaArtikel(artNaDan(_arhArtMap, it.artId, l.org_id, it.naziv, l.doc_date).sifra, l.doc_date);
      if (c != null) neto += c * (it.kosov || 0); else if (it.kosov) brez++;
    });
    return { neto: Math.round(neto * 100) / 100, brez: brez };
  }
  // Naloži cenik, povezave artikel → cenik in postavke listov, ki jih še ni v predpomnilniku.
  function arhCeneNalozi(listi) {
    if (_arhCeneP) return _arhCeneP;
    _arhCeneP = (async function () {
      try {
        var c = await nalozicenik(); if (!c || !c.ok) throw new Error('cenik');
        if (!_arhArtMap) _arhArtMap = await naloziArtMap(null);
        await postPreberi(listi.map(function (l) { return l.id; }).filter(function (id) { return id && !_POST_CACHE[id]; }));
        _arhCeneNapaka = false;
        return true;
      } catch (e) {
        _arhCeneNapaka = true;
        return false;
      } finally { _arhCeneP = null; }
    })();
    return _arhCeneP;
  }
  var ARH_NA_STRAN = 60, _arhStran = 0, _arhKljuc = null;
  var ARH_PRIKAZI_ID = null;   // nov spremni list: seznam se postavi na njegovo stran (po potrebi brez filtrov, ki bi ga skrili)
  // Številčenje strani: ‹ 1 … 4 5 6 … 15 ›  ·  61–120 od 852
  function arhStraniHtml(n, zac, vseh) {
    if (n <= 1) return '';
    var cur = _arhStran, b = [], prej = -1;
    b.push('<button type="button" class="arh-str arh-str-nav" data-str="' + (cur - 1) + '"' + (cur === 0 ? ' disabled' : '') + ' aria-label="Prejšnja stran">‹</button>');
    for (var i = 0; i < n; i++) {
      if (!(i === 0 || i === n - 1 || Math.abs(i - cur) <= 1)) continue;
      if (i - prej > 1) b.push('<span class="arh-str-tri" aria-hidden="true">…</span>');
      b.push('<button type="button" class="arh-str' + (i === cur ? ' on' : '') + '" data-str="' + i + '"' + (i === cur ? ' aria-current="page"' : '') + ' aria-label="Stran ' + (i + 1) + '">' + (i + 1) + '</button>');
      prej = i;
    }
    b.push('<button type="button" class="arh-str arh-str-nav" data-str="' + (cur + 1) + '"' + (cur >= n - 1 ? ' disabled' : '') + ' aria-label="Naslednja stran">›</button>');
    return '<nav class="arh-strani" aria-label="Strani arhiva"><div class="arh-str-gumbi">' + b.join('') + '</div>' +
      '<span class="arh-str-info">' + stevilo(zac + 1) + '–' + stevilo(Math.min(zac + ARH_NA_STRAN, vseh)) + ' od ' + stevilo(vseh) + '</span></nav>';
  }
  function risiArhiv() {
    _arhVKosu = false; arhPlavOsvezi();
    arhSortMoznosti();
    if (OSEBJE) {
      const sel = $('arhivOrg');
      sel.classList.remove('hidden');
      const _ab = $('arhivActBar'); if (_ab) _ab.classList.remove('hidden');
      const _kp = $('arhivKosPov'); if (_kp) _kp.classList.remove('hidden');   // »Nedavno izbrisani« pod seznamom (samo osebje)
      strankeFilter('arhivOrg');
      if (!sel._vezan) { sel._vezan = true; sel.addEventListener('change', risiArhiv); }
    }
    const q = iskBesede($('arhivIsci').value);
    const org = OSEBJE ? $('arhivOrg').value : '';
    // obdobje od–do (posamičen dan = od == do); prazno = vse
    let _od = ($('arhivOd') && $('arhivOd').value) || '';
    let _do = ($('arhivDo') && $('arhivDo').value) || '';
    ['arhivOd', 'arhivDo'].forEach(i => { const e = $(i); if (e) praznoPolje(e); });
    if (_od && _do && _od > _do) { const _t = _od; _od = _do; _do = _t; }
    { const xb = $('arhivObdX'); if (xb) xb.classList.toggle('hidden', !(_od || _do)); }
    const vDan = d => { const s = String(d || '').slice(0, 10); return (!_od || s >= _od) && (!_do || s <= _do); };
    const osnova = LISTI.filter(l => (!org || l.org_id === org) && vDan(l.doc_date) && (!q.length || iskUjema(q, (l.number || '') + ' ' + (ORGIME[l.org_id] || ''))));
    // Iskanje, filtri in razvrščanje veljajo za CEL arhiv; ob njihovi spremembi nazaj na 1. stran.
    const sortv = ($('arhivSort') && $('arhivSort').value) || 'st_desc', kljucF = [q, org, _od, _do, sortv, ARH_NEPOTRJENI].join('|');
    if (kljucF !== _arhKljuc) { _arhKljuc = kljucF; _arhStran = 0; ARH_PRAVKAR.clear(); }
    if (_okno && !_okno.zapiram && _okno.vsebina._id) ARH_PRAVKAR.add(_okno.vsebina._id);
    const nepotr = OSEBJE ? osnova.filter(jeZaPotrditev) : [];
    const vrstice = ARH_NEPOTRJENI ? osnova.filter(l => jeZaPotrditev(l) || ARH_PRAVKAR.has(l.id)) : osnova;
    const imeStr = l => (OSEBJE ? (ORGIME[l.org_id] || '') : (l.issued_name || ''));
    const stK = l => { const d = String(l.number || '').split('/'); return (parseInt(d[1], 10) || 0) * 1e7 + (parseInt(d[0], 10) || 0); };
    // Po teži / vrednosti: listi brez podatka gredo na konec v obeh smereh, enaki po številki (novejši prej).
    const poMeri = (mera, smer) => vrstice.sort((a, b) => {
      const x = mera(a), y = mera(b);
      if (x == null || y == null) return (x == null) - (y == null) || stK(b) - stK(a);
      return (x - y) * smer || stK(b) - stK(a);
    });
    const kgM = l => (l.weight_kg != null && !isNaN(parseFloat(l.weight_kg))) ? parseFloat(l.weight_kg) : null;
    const cenaM = l => { const v = arhVrednost(l); return v ? v.neto : null; };
    const poCeni = sortv === 'cena_desc' || sortv === 'cena_asc';
    const ceneManjkajo = poCeni && !arhCenePripravljene(vrstice);
    const dK = l => String(l.doc_date || '').slice(0, 10);
    const tocen = l => iskStevilka(q, l.number), imaTocen = q.length > 0 && vrstice.some(tocen);
    const poDnevih = !poCeni && !imaTocen && (sortv === 'st_asc' || sortv === 'st_desc');
    if (sortv === 'st_asc') vrstice.sort((a, b) => dK(a).localeCompare(dK(b)) || stK(a) - stK(b));
    else if (sortv === 'st_desc') vrstice.sort((a, b) => dK(b).localeCompare(dK(a)) || stK(b) - stK(a));
    else if (ceneManjkajo) vrstice.sort((a, b) => stK(b) - stK(a));
    else if (sortv === 'stranka_az') vrstice.sort((a, b) => imeStr(a).localeCompare(imeStr(b), 'sl', { sensitivity: 'base' }));
    else if (sortv === 'stranka_za') vrstice.sort((a, b) => imeStr(b).localeCompare(imeStr(a), 'sl', { sensitivity: 'base' }));
    else if (sortv === 'kg_desc') poMeri(kgM, -1);
    else if (sortv === 'kg_asc') poMeri(kgM, 1);
    else if (sortv === 'cena_desc') poMeri(cenaM, -1);
    else if (sortv === 'cena_asc') poMeri(cenaM, 1);
    if (imaTocen) vrstice.sort((a, b) => tocen(b) - tocen(a));   // iskana številka je prva (vrstni red ostalih ostane)
    $('arhivPod').textContent = LISTI.length ? stevilo(vrstice.length) + ' od ' + stevilo(VSEHLISTOV) + ' spremnih listov' + (ceneManjkajo ? (_arhCeneNapaka ? ' · vrednosti ni bilo mogoče izračunati' : ' · računam vrednosti …') : '') : 'v bazi še ni spremnih listov';
    // ── strani: največ ARH_NA_STRAN listov naenkrat (prej vsi na eni strani — pri tisočih počasno).
    arhFilterOznaka(nepotr.length);
    if (ARH_PRIKAZI_ID) {
      const ix = vrstice.findIndex(l => String(l.id) === ARH_PRIKAZI_ID);
      if (ix >= 0) { _arhStran = Math.floor(ix / ARH_NA_STRAN); ARH_PRIKAZI_ID = null; }
      else if (q.length || org || _od || _do || ARH_NEPOTRJENI) {   // filter ga skriva: brez filtrov (razvrstitev ostane)
        $('arhivIsci').value = ''; if ($('arhivOrg')) $('arhivOrg').value = ''; if ($('arhivOd')) $('arhivOd').value = ''; if ($('arhivDo')) $('arhivDo').value = '';
        ARH_NEPOTRJENI = false;
        return risiArhiv();
      } else ARH_PRIKAZI_ID = null;
    }
    const nStrani = Math.max(1, Math.ceil(vrstice.length / ARH_NA_STRAN));
    if (_arhStran > nStrani - 1) _arhStran = nStrani - 1;
    if (_arhStran < 0) _arhStran = 0;
    const zac = _arhStran * ARH_NA_STRAN, stran = vrstice.slice(zac, zac + ARH_NA_STRAN);
    ARH_VIDNI = stran;   // »Izberi vse« = listi na tej strani
    if (ARH_IZB) { const _obst = new Set(LISTI.map(l => l.id)); ARH_IZB.forEach(id => { if (!_obst.has(id)) ARH_IZB.delete(id); }); }   // medtem izbrisani
    if (!vrstice.length && LISTI.length && !LISTI_NAPAKA && ARH_NEPOTRJENI && !q.length && !org && !_od && !_do) {
      $('arhivList').innerHTML = '<div class="rows"><div class="empty"><h3>Vse je potrjeno</h3><button type="button" class="btn btn-narrow btn-alt" data-pocisti>Pokaži vse liste</button></div></div>';
      $('arhivList').querySelector('[data-pocisti]').addEventListener('click', () => { ARH_NEPOTRJENI = false; risiArhiv(); });
    } else if (!vrstice.length && LISTI.length && !LISTI_NAPAKA) {
      // iskanje/filtri ne najdejo ničesar (prej: »Spremnih listov še ni« — zavajajoče)
      $('arhivList').innerHTML = '<div class="rows"><div class="empty"><h3>Ni zadetkov</h3><button type="button" class="btn btn-narrow btn-alt" data-pocisti>Počisti filtre</button></div></div>';
      $('arhivList').querySelector('[data-pocisti]').addEventListener('click', () => {
        ['arhivIsci', 'arhivOd', 'arhivDo'].forEach(i => { const e = $(i); if (e) e.value = ''; });
        const o = $('arhivOrg'); if (o) { o.value = ''; o.dispatchEvent(new Event('change')); }
        ARH_NEPOTRJENI = false; risiArhiv();
      });
    } else
    $('arhivList').innerHTML = tabelaListov(stran, true, (sortv === 'kg_desc' || sortv === 'kg_asc') ? 'kg' : (poCeni && !ceneManjkajo ? 'cena' : null), poDnevih) + arhStraniHtml(nStrani, zac, vrstice.length);
    $('arhivList').querySelectorAll('[data-str]').forEach(b => b.addEventListener('click', () => {
      _arhStran = parseInt(b.dataset.str, 10) || 0; risiArhiv();
      const l = $('arhivList'); if (l) try { l.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
    }));
    if (ceneManjkajo && !_arhCeneNapaka) arhCeneNalozi(vrstice).then(ok => { if (ok && /^cena_/.test(($('arhivSort') || {}).value || '')) risiArhiv(); });
    $('arhivList').classList.toggle('izbira', !!ARH_IZB);
    prednaloziPostavke(stran);   // v ozadju pripravi postavke → prvo razpiranje je takoj gladko
    naloziKonflikte().then(risiKonflikti);
    document.querySelectorAll('#arhivList .a-row').forEach(b => {
      b.addEventListener('click', () => { if (ARH_IZB) arhIzbiraPreklopi(b); else odpriList(b); });
    });
    vrsticaOznaci($('arhivList'));
    document.querySelectorAll('#arhivList .arh-chk.clk').forEach(c => {
      c.addEventListener('click', e => { if (ARH_IZB) return; e.stopPropagation(); potrdiList(c); });
      c.addEventListener('keydown', e => { if (ARH_IZB) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); potrdiList(c); } });
    });
    arhIzbiraRisi();
    oknoPoIzrisu();
  }
  function arhFilterOznaka(n) {
    var b = $('arhivNep'); if (!b) return;
    b.hidden = !n && !ARH_NEPOTRJENI && !(OSEBJE && LISTI.some(jeZaPotrditev)); b.setAttribute('aria-pressed', ARH_NEPOTRJENI); b.innerHTML = 'Nepotrjeni <b>' + stevilo(n) + '</b>';
  }
  { const nb = $('arhivNep'); if (nb) nb.addEventListener('click', function () { ARH_NEPOTRJENI = !ARH_NEPOTRJENI; risiArhiv(); }); }
  // stanje kartice takoj ob dotiku: razred in barva naslovnice (CSS jo zvezno prelije, @property --c1/--c2)
  function arhStanjeKartice(lcell, potrjen) {
    if (!lcell) return;
    var stat = potrjen ? 'green' : 'yellow', b = BARVE_STANJA[stat], r = lcell.querySelector('.a-row');
    lcell.classList.remove('arh-green', 'arh-yellow'); lcell.classList.add('arh-' + stat);
    if (r && b) { r.style.setProperty('--c1', b[0]); r.style.setProperty('--c2', b[1]); }
  }
  async function potrdiList(chk) {
    const id = chk.dataset.pot; if (!id) return;
    const naVkljuceno = !chk.classList.contains('on');
    chk.classList.toggle('on', naVkljuceno);
    chk.innerHTML = naVkljuceno ? IKO_KLJUKICA : '';
    const lcell = chk.closest('.lcell');
    arhStanjeKartice(lcell, naVkljuceno);
    chk.title = naVkljuceno ? 'Prekliči potrditev' : 'Potrdi';
    if (ARH_NEPOTRJENI) ARH_PRAVKAR.add(id);
    const rec0 = (LISTI || []).find(x => x.id === id); if (rec0) rec0.potrjeno = naVkljuceno;   // osvežitev med čakanjem ne vrne stare barve
    const { error } = await sb.from('delivery_notes').update({ potrjeno: naVkljuceno }).eq('id', id);
    if (error) { toast(napakaBesedilo(error)); if (rec0) rec0.potrjeno = !naVkljuceno; chk.classList.toggle('on', !naVkljuceno); chk.innerHTML = !naVkljuceno ? IKO_KLJUKICA : ''; arhStanjeKartice(lcell, !naVkljuceno); return; }
    const rec = (LISTI || []).find(x => x.id === id); if (rec) rec.potrjeno = naVkljuceno;
    const st = rec && (rec.number || '');
    toast((st ? 'List ' + st : 'List') + (naVkljuceno ? ' je potrjen' : ' ni več potrjen'), { besedilo: 'Razveljavi', ob: function () {
      const k = chk.isConnected ? chk : [...document.querySelectorAll('.arh-chk.clk[data-pot="' + id + '"]')].find(x => x.offsetParent) || chk;
      if (k.classList.contains('on') === naVkljuceno) potrdiList(k).then(function () { if (_okno && !_okno.glavaFn) oknoGlava(); });
    } });
  }
  // ── Izbira več spremnih listov (kot »Izberi« na iPhonu) → skupen tisk ──
  // Gumb »Izberi« v orodni vrstici: dotik kartice jo izbere (namesto da jo odpre), spodaj se
  // pokaže vrstica s številom izbranih, »Izberi vse« (vidne po filtru) in »Natisni«.
  // Izbira ostane ob menjavi filtrov; izhod: »Prekliči«, Esc ali drug razdelek.
  var ARH_IZB = null, ARH_VIDNI = [], _arhBar = null;
  // Filter »Samo nepotrjeni« (vklopi ga pasica na Domov); viden kot oznaka z × nad seznamom.
  var ARH_NEPOTRJENI = false;
  var ARH_PRAVKAR = new Set();   // med delom v tem filtru potrjeni listi: vrstice pod kazalcem ne poskočijo, odprto okno ostane
  function jeZaPotrditev(l) { return (l.total_pieces > 0) && l.potrjeno !== true && !STAR_SET.has(l.id); }
  // Gumb »Izberi«: kljukica + Izberi; med izbiranjem × + Prekliči.
  function arhIzbiraGumb(vkljuceno) {
    var b = $('arhivIzberiBtn'); if (!b) return;
    b.innerHTML = vkljuceno ? IKO_X + '<span class="tb-lbl">Prekliči</span>' : IKO_KLJUKICA + '<span class="tb-lbl">Izberi</span>';
    b.setAttribute('aria-label', vkljuceno ? 'Prekliči izbiro' : 'Izberi več spremnih listov');
    b.setAttribute('aria-pressed', vkljuceno ? 'true' : 'false');
    b.classList.toggle('on', !!vkljuceno);
  }
  function arhIzbiraZacni() {
    if (_okno) oknoZapri(true);
    ARH_IZB = new Set();
    arhIzbiraGumb(true);
    arhIzbiraBar().classList.add('show');
    arhPlavOsvezi();
    risiArhiv();
  }
  function arhIzbiraKonec() {
    if (!ARH_IZB) return;
    ARH_IZB = null;
    arhIzbiraGumb(false);
    if (_arhBar) _arhBar.classList.remove('show');
    arhPlavOsvezi();
    var l = $('arhivList');
    if (l) {
      l.classList.remove('izbira');
      l.querySelectorAll('.lcell.izbran').forEach(c => c.classList.remove('izbran'));
      l.querySelectorAll('.a-row[aria-pressed]').forEach(r => r.removeAttribute('aria-pressed'));
    }
  }
  function arhIzbiraBar() {
    if (_arhBar) return _arhBar;
    var d = document.createElement('div');
    d.className = 'arh-izbira'; d.setAttribute('role', 'toolbar'); d.setAttribute('aria-label', 'Izbrani spremni listi');
    d.innerHTML = '<span class="arh-izb-n" aria-live="polite"></span>' +
      '<button type="button" class="btn btn-narrow btn-alt" data-vse>Izberi vse</button>' +
      '<button type="button" class="btn btn-narrow arh-tisk' + (OSEBJE ? ' btn-alt' : '') + '" data-tisk>' + IKO_TISK + '<span>Natisni</span></button>' +
      (OSEBJE ? '<button type="button" class="btn btn-narrow arh-potrdi" data-potrdi>' + IKO_KLJUKICA + '<span>Potrdi</span></button>' : '');
    document.body.appendChild(d);
    d.querySelector('[data-vse]').addEventListener('click', function () {
      if (!ARH_IZB) return;
      var vsi = ARH_VIDNI.length && ARH_VIDNI.every(l => ARH_IZB.has(l.id));
      ARH_VIDNI.forEach(l => { if (vsi) ARH_IZB.delete(l.id); else ARH_IZB.add(l.id); });
      document.querySelectorAll('#arhivList .a-row').forEach(r => {
        var on = ARH_IZB.has(r.dataset.id);
        r.closest('.lcell').classList.toggle('izbran', on); r.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      arhIzbiraRisi();
    });
    d.querySelector('[data-tisk]').addEventListener('click', arhIzbiraNatisni);
    var bp = d.querySelector('[data-potrdi]'); if (bp) bp.addEventListener('click', arhIzbiraPotrdi);
    _arhBar = d;
    return d;
  }
  function arhIzbiraRisi() {
    if (!ARH_IZB || !_arhBar) return;
    var n = ARH_IZB.size, vsi = ARH_VIDNI.length && ARH_VIDNI.every(l => ARH_IZB.has(l.id));
    _arhBar.querySelector('.arh-izb-n').textContent = n ? 'Izbrano: ' + sklonListov(n) : 'Izberi spremne liste';
    var bv = _arhBar.querySelector('[data-vse]'); bv.textContent = vsi ? 'Počisti' : 'Izberi vse'; bv.disabled = !ARH_VIDNI.length;
    var bp = _arhBar.querySelector('[data-potrdi]');
    if (bp && !bp._tece) { var np = LISTI.filter(l => ARH_IZB.has(l.id) && jeZaPotrditev(l)).length; bp.disabled = !np; bp.querySelector('span').textContent = np && np !== n ? 'Potrdi ' + np : 'Potrdi'; }   // številka le, če se ne potrdijo vsi izbrani
    var bt = _arhBar.querySelector('[data-tisk]'); if (!bt._tece) bt.disabled = !n;
  }
  function arhIzbiraPreklopi(btn) {
    var id = btn.dataset.id; if (!id || !ARH_IZB) return;
    if (ARH_IZB.has(id)) ARH_IZB.delete(id); else ARH_IZB.add(id);
    var on = ARH_IZB.has(id);
    btn.closest('.lcell').classList.toggle('izbran', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    arhIzbiraRisi();
  }
  // Potrdi vse izbrane, ki jih je mogoče potrditi (ne prazni, ne stari zapisi).
  async function arhIzbiraPotrdi() {
    if (!ARH_IZB) return;
    var bp = _arhBar.querySelector('[data-potrdi]');
    var ids = LISTI.filter(l => ARH_IZB.has(l.id) && jeZaPotrditev(l)).map(l => l.id);
    if (!ids.length) return;
    bp._tece = true; bp.disabled = true; bp.classList.add('nalaga');
    // kartice se prebarvajo takoj (prehod), seznam se izriše znova šele, ko je prehod končan
    var celice = ids.map(function (id) { var a = document.querySelector('#arhivList .a-row[data-id="' + id + '"]'); return a && a.closest('.lcell'); });
    celice.forEach(function (c) { arhStanjeKartice(c, true); });
    var _zac = Date.now();
    try {
      var vsi = ids, nap; ids = [];
      nap = await poKosih(vsi, async function (k) { var r = await sb.from('delivery_notes').update({ potrjeno: true }).in('id', k); if (!r.error) ids = ids.concat(k); return r; });
      if (nap) { celice.forEach(function (c, i) { if (ids.indexOf(vsi[i]) < 0) arhStanjeKartice(c, false); }); console.warn(nap); if (!ids.length) { toast('Potrjevanje ni uspelo. Poskusi znova.'); return; } }
      LISTI.forEach(l => { if (ids.indexOf(l.id) >= 0) l.potrjeno = true; });
      ids.forEach(id => { ARH_IZB.delete(id); ARH_PRAVKAR.add(id); });
      logDodaj('Arhiv', 'Potrjeno', sklonListov(ids.length));
      toast('Potrjeno: ' + sklonListov(ids.length) + (nap ? '. Drugih ni bilo mogoče potrditi.' : ''));
    } finally {
      bp._tece = false; bp.classList.remove('nalaga');
      setTimeout(risiArhiv, Math.max(0, 650 - (Date.now() - _zac)));
    }
  }
  // Izbrani listi v enem dokumentu (vsak na svoji strani A4), po številki naraščajoče.
  async function arhIzbiraNatisni() {
    if (!ARH_IZB || !ARH_IZB.size) return;
    var bt = _arhBar.querySelector('[data-tisk]');
    bt._tece = true; bt.disabled = true; bt.classList.add('nalaga');   // ikona ostane, gumb utripa
    try {
      var stK = l => { var d = String(l.number || '').split('/'); return (parseInt(d[1], 10) || 0) * 1e7 + (parseInt(d[0], 10) || 0); };
      var listi = LISTI.filter(l => ARH_IZB.has(l.id)).sort((a, b) => stK(a) - stK(b));
      if (!listi.length) { toast('Izbrani spremni listi niso več v arhivu.'); return; }
      var boxi;
      if (OSEBJE || MOJPROFIL.super_admin) {   // natisne se, kar je zdaj v bazi
        var sv = await svezListi(listi.map(l => l.id));
        boxi = listi.filter(l => sv[l.id]).map(l => ({ _note: sv[l.id].note, _items: sv[l.id].items }));
        if (!boxi.length) { toast('Izbrani spremni listi niso več v arhivu.'); return; }
      } else { await arhPostavke(listi.map(l => l.id)); boxi = listi.map(l => ({ _note: l, _items: _POST_CACHE[l.id] || [] })); }
      var en = boxi.length === 1, naslov = en ? 'Spremni list ' + (boxi[0]._note.number || '') : sklonListov(boxi.length);
      predogledDokument({ naslov: naslov, docHtml: dokHtml(en ? naslov : 'Spremni listi', boxi.map(spremniTeloHtml)), pdf: function () { return spremniPdfDownload(boxi); } });
    } catch (e) { toast(napakaBesedilo(e)); }
    finally { bt._tece = false; bt.classList.remove('nalaga'); arhIzbiraRisi(); }
  }
  // Postavke listov v predpomnilnik: po 100 listov (daljši naslov strežnik zavrne), šest branj hkrati. Med branjem spremenjen list se ne vpiše (razen vseeno).
  async function postPreberi(ids, vseeno) {
    var i = 0, nap = null, z = postStanje(ids);
    await Promise.all([1, 2, 3, 4, 5, 6].map(async function () {
      while (i < ids.length && !nap) {
        var del = ids.slice(i, i += 100), r = await vseVrstice(function (a, b) {
          return sb.from('delivery_note_items').select('note_id,article_name,article_id,pieces,sort_order').in('note_id', del).order('note_id', { ascending: true }).order('sort_order', { ascending: true }).order('id').range(a, b);
        });
        if (r.error) { nap = r.error; return; }
        var by = {}; r.data.forEach(function (it) { (by[it.note_id] = by[it.note_id] || []).push({ naziv: it.article_name, kosov: it.pieces, artId: it.article_id }); });
        del.forEach(function (id) { if (postVelja(z, id) || vseeno) _POST_CACHE[id] = by[id] || []; });
      }
    }));
    if (nap) throw nap;
  }
  // Postavke več listov naenkrat (predpomnilnik ima le prvih 80 iz seznama).
  async function arhPostavke(ids, poskus) {
    await postPreberi(ids.filter(id => !_POST_CACHE[id]), (poskus || 0) >= 2);   // tretjič: kar je v bazi zdaj (izpis nikoli prazen)
    // med branjem spremenjeni listi (natisne se, kar je zdaj v bazi): še enkrat
    if ((poskus || 0) < 2 && ids.some(id => !_POST_CACHE[id])) return arhPostavke(ids, (poskus || 0) + 1);
  }
  { const ib = $('arhivIzberiBtn'); if (ib) ib.addEventListener('click', () => { if (ARH_IZB) arhIzbiraKonec(); else arhIzbiraZacni(); }); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && ARH_IZB && !document.querySelector('.sc-modal-back, .okno-back')) arhIzbiraKonec(); });
  $('arhivIsci').addEventListener('input', risiArhiv);
  { const ss = $('arhivSort'); if (ss) ss.addEventListener('change', () => {
    // Ob vsaki izbiri »Cena« sveže povezave artikel → cenik (medtem so jih morda uredili v Strankah).
    if (/^cena_/.test(ss.value)) { _arhArtMap = null; _arhCeneNapaka = false; }
    risiArhiv();
  }); }
  ['arhivOd', 'arhivDo'].forEach(i => { if ($(i)) datumVnos($(i), () => { poKliku(risiArhiv); }); });
  { const xb = $('arhivObdX'); if (xb) xb.addEventListener('click', () => { const a = $('arhivOd'), b = $('arhivDo'); if (a) a.value = ''; if (b) b.value = ''; risiArhiv(); }); }
  { const _nb = $('arhivNovBtn'); if (_nb) _nb.addEventListener('click', () => novList()); }
  // »+« vedno pri roki (lastnik, 2026-11-19): ko gumb v glavi zdrsne pod zgornjo vrstico, se spodaj desno pokaže
  // okrogel + (okno zraste iz njega in se vanj vrne). Med izbiranjem ga ni (spodaj je vrstica izbire).
  var _arhPlav = null, _arhPlavZunaj = false;
  function arhPlavOsvezi() {
    if (!_arhPlav) return;
    var sec = $('sec-arhiv'), bar = $('arhivActBar');
    var vid = _arhPlavZunaj && !!sec && !sec.classList.contains('hidden') && !!bar && !bar.classList.contains('hidden') && !ARH_IZB && !_arhVKosu;
    _arhPlav.classList.toggle('show', vid);
    _arhPlav.tabIndex = vid ? 0 : -1;
    document.documentElement.classList.toggle('z-plav', vid);
  }
  { const _nb = $('arhivNovBtn');
    if (_nb && 'IntersectionObserver' in window) {
      const f = _arhPlav = document.createElement('button');
      f.type = 'button'; f.className = 'nov-plav'; f.tabIndex = -1; f.title = 'Nov spremni list'; f.setAttribute('aria-label', 'Nov spremni list');
      f.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
      document.body.appendChild(f);
      f.addEventListener('click', () => novList(f));
      const tb = document.querySelector('.topbar'), vrh = tb ? Math.round(tb.getBoundingClientRect().height) || 65 : 65;
      new IntersectionObserver(e => { _arhPlavZunaj = !e[e.length - 1].isIntersecting; arhPlavOsvezi(); }, { rootMargin: '-' + vrh + 'px 0px 0px 0px' }).observe(_nb);
      new MutationObserver(arhPlavOsvezi).observe($('sec-arhiv'), { attributes: true, attributeFilter: ['class'] });
    } }
  // Domov: isti nov spremni list — odpre se v Spremnih listih (okno zraste iz tamkajšnjega gumba, nov list se pokaže v seznamu)
  { const _db = $('domovNovBtn'); if (_db) _db.addEventListener('click', () => novList(_db)); }
  { const _bl = $('arhivBrezBtn'); if (_bl) _bl.addEventListener('click', () => manjkaOdpri()); }
  { const _kb = $('arhivKosBtn'); if (_kb) _kb.addEventListener('click', () => arhivKos()); }
  // ── »Nedavno izbrisano« (30 dni): vrstica = ime, kdaj, Obnovi in po potrebi dokončen izbris ──
  function kosHtml(naslov, vrstice, napaka) {
    return '<div class="kos-h"><button type="button" class="cgrp-btn ghost" data-kos-nazaj>' + IKO_T_NAZAJ + 'Nazaj</button><h3 class="sec-h">' + naslov + '</h3></div>' +
      (napaka ? '<p class="u-sub">' + escape_(napakaKratko(napaka)) + '</p>' : !vrstice.length ? '<p class="u-sub">V zadnjih 30 dneh ni nič izbrisano</p>' :
        '<div class="kos-sez">' + vrstice.map(function (v) {
          return '<div class="kos-vr"><span class="kos-t"><span class="kos-ime">' + escape_(v.ime) + '</span><span class="kos-pod">' + escape_(v.pod) + '</span></span>' +
            '<button type="button" class="btn-mini" ' + v.obnovi + '>Obnovi</button>' +
            (v.izbrisi ? '<button type="button" class="btn-mini danger kos-x" ' + v.izbrisi + ' title="Dokončno izbriši" aria-label="Dokončno izbriši: ' + escape_(v.ime) + '">' + IKO_KOS + '</button>' : '') + '</div>';
        }).join('') + '</div>');
  }
  function kosDan(ts) { return datum(isoLokalno(slo(ts))); }
  function kosZadnji(box) { return !box || box.querySelectorAll('.kos-vr').length < 2; }
  // Obvestilo o izbrisu z »Razveljavi«: vrne zapis (deleted_at = null), nato opravi »ob«
  function toastIzbris(besedilo, tabela, kljuc, id, ob) {
    toast(besedilo, { besedilo: 'Razveljavi', ob: async function () {
      var u = await sb.from(tabela).update({ deleted_at: null }).eq(kljuc, id);
      if (u.error) { toast(napakaBesedilo(u.error)); return; }
      try { await ob(); } catch (e) { toast(napakaBesedilo(e)); }
    } });
  }
  function kosMejnik() { return new Date(Date.now() - 30 * 864e5).toISOString(); }
  // Obnova stranke ali artikla: gumb počaka na bazo (vrni → true), nato opravi »ob« (sveži podatki in izris)
  function kosVezi(box, nazaj, vrni, ob) {
    box.querySelector('[data-kos-nazaj]').addEventListener('click', nazaj);
    box.querySelectorAll('[data-obnovi]').forEach(function (b) { b.addEventListener('click', async function () {
      b.disabled = true; b.classList.add('nalaga');
      if (!await vrni(b.dataset.obnovi)) { b.disabled = false; b.classList.remove('nalaga'); return; }
      await ob(b.dataset.obnovi);
    }); });
  }
  var _strVKosu = false;
  async function strKos() {
    var box = $('content'); if (!box) return;
    _strVKosu = true;
    $('strKosPov').classList.add('hidden'); box.innerHTML = NALAGANJE;
    var r = await sb.from('orgs').select('id,name,deleted_at').not('deleted_at', 'is', null).gte('deleted_at', kosMejnik()).order('deleted_at', { ascending: false });
    box.innerHTML = kosHtml('Nedavno izbrisane stranke', (r.data || []).map(function (o) { return { ime: o.name, pod: 'Izbrisana ' + kosDan(o.deleted_at), obnovi: 'data-obnovi="' + escape_(o.id) + '"' }; }), r.error);
    kosVezi(box, render, async function (id) {
      var o = (r.data || []).filter(function (x) { return x.id === id; })[0]; await naloziOrge();
      if (o && ORGSEZNAM.some(function (x) { return istoIme(x.name, o.name); })) { toast('Stranka s tem nazivom že obstaja.'); return false; }   // dva enaka zapisa bi listom delila stranko
      var u = await sb.from('orgs').update({ deleted_at: null }).eq('id', id); if (u.error) toast(napakaBesedilo(u.error)); return !u.error;
    }, async function (id) {
      await naloziOrge(); logDodaj('Stranke', 'Obnovljeno', ORGIME[id] || ''); toast('Stranka je obnovljena'); if (kosZadnji(box)) render(); else strKos();
    });
  }
  async function artKos() {
    var box = $('artList'); if (!box) return;
    $('artPov').classList.add('hidden'); box.innerHTML = NALAGANJE; _artPrikaz = null;
    var m = kosMejnik(), r = await Promise.all([
      vseVrstice(function (a, z) { return sb.from('pricelist').select('sifra,koda,naziv,deleted_at').gte('deleted_at', m).order('deleted_at', { ascending: false }).order('sifra').range(a, z); }),
      sb.from('article_groups').select('prefix,name,deleted_at').gte('deleted_at', m)
    ]);
    // cenik je en zapis: njegovi artikli (izbrisani v istem koraku) niso našteti posebej
    var sk = {}, kode = {}, imena = {}; (r[1].data || []).forEach(function (g) { sk[g.prefix + g.deleted_at] = { ime: g.name || imeSkupine(g.prefix), pre: g.prefix, cas: g.deleted_at, n: 0 }; });
    var vr = (r[0].data || []).filter(function (a) { kode[a.sifra] = a.koda; imena[a.sifra] = a.naziv; var g = sk[artPrefix(a.koda) + a.deleted_at]; if (g) g.n++; return !g; })
      .map(function (a) { return { cas: a.deleted_at, ime: a.naziv || normId(a.koda) || '', pod: ['Izbrisan ' + kosDan(a.deleted_at), normId(a.koda)].filter(Boolean).join(' · '), obnovi: 'data-obnovi="' + escape_(String(a.sifra)) + '"' }; });
    Object.keys(sk).forEach(function (k) { var g = sk[k]; vr.push({ cas: g.cas, ime: g.ime, pod: 'Izbrisan ' + kosDan(g.cas) + (g.n ? ' · ' + sklonArtiklov(g.n) : ''), obnovi: 'data-obnovi-cenik="' + escape_(g.pre) + '"' }); });
    vr.sort(function (a, b) { return b.cas.localeCompare(a.cas); });
    box.innerHTML = kosHtml('Nedavno izbrisani ceniki in artikli', vr, r[0].error || r[1].error);
    box.querySelectorAll('[data-obnovi-cenik]').forEach(function (b) { b.addEventListener('click', async function () {
      b.disabled = true; b.classList.add('nalaga');
      var ok = await cenikIzKosa(b.dataset.obnoviCenik, b.closest('.kos-vr').querySelector('.kos-ime').textContent);
      if (!ok) { b.disabled = false; b.classList.remove('nalaga'); return; }
      if (kosZadnji(box)) artRender(); else artKos();
    }); });
    kosVezi(box, artRender, function (s) { return artIzKosa(+s, kode[s], imena[s]); }, async function (s) {
      await nalozicenik(true); var a = CENIKMAP[+s];
      if (a) { try { await artStrankam(artPrefix(a.koda), +s); } catch (e) { toast(napakaBesedilo(e)); } }
      logDodaj('Artikli', 'Obnovljeno', 'Artikel »' + (a ? a.naziv : s) + '«'); toast('Artikel je obnovljen'); if (kosZadnji(box)) artRender(); else artKos();
    });
  }
  { const _sk = $('strKosBtn'); if (_sk) _sk.addEventListener('click', strKos); const _ak = $('artKosBtn'); if (_ak) _ak.addEventListener('click', artKos); }
  var _arhVKosu = false;
  async function arhivKos() {
    arhIzbiraKonec();
    var box = $('arhivList'); if (!box) return;
    _arhVKosu = true; arhPlavOsvezi();
    { var _kp = $('arhivKosPov'); if (_kp) _kp.classList.add('hidden'); }   // v košu povezava ni potrebna (vrne jo risiArhiv)
    box.innerHTML = NALAGANJE;
    var mejnik = new Date(Date.now() - 30 * 864e5).toISOString();
    var r = await sb.from('delivery_notes').select('id,number,doc_date,org_id,weight_kg,total_pieces,deleted_at')
      .not('deleted_at', 'is', null).gte('deleted_at', mejnik).order('deleted_at', { ascending: false });
    var arr = (r && !r.error) ? (r.data || []) : [], ime = {};
    box.innerHTML = kosHtml('Nedavno izbrisani spremni listi', arr.map(function (l) {
      return { ime: ime[l.id] = [l.number, ORGIME[l.org_id]].filter(Boolean).join(' · '), pod: 'Izbrisan ' + kosDan(l.deleted_at) + ' · ' + sklonKosov(l.total_pieces || 0), obnovi: 'data-obnovi="' + l.id + '"', izbrisi: 'data-dokoncno="' + l.id + '"' };
    }), r && r.error);
    box.querySelector('[data-kos-nazaj]').addEventListener('click', function () { risiArhiv(); });
    box.querySelectorAll('[data-obnovi]').forEach(function (bn) { bn.addEventListener('click', function () { spremniObnovi(bn.dataset.obnovi); }); });
    box.querySelectorAll('[data-dokoncno]').forEach(function (bn) { bn.addEventListener('click', function () { spremniIzbrisiDokoncno(bn.dataset.dokoncno, ime[bn.dataset.dokoncno]); }); });
  }
  // Številka lista v košu je prosta (61_stevilke_kos.sql). Če jo je medtem dobil drug list,
  // obnova ponudi naslednjo prosto številko, namesto napake »duplicate key«.
  async function listIzKosa(id) {   // true, ko je list spet v arhivu
    var r = await sb.from('delivery_notes').update({ deleted_at: null }).eq('id', id).select('number');
    if (r.error && /duplicate|unique/i.test(r.error.message || '')) {
      var st = (await sb.from('delivery_notes').select('doc_year,doc_seq').eq('id', id).maybeSingle()).data;
      var nx = st ? await sb.rpc('app_prosta_stevilka', { p_leto: st.doc_year }) : null;
      var nova = nx && !nx.error ? nx.data : null;
      if (!st || !nova) { toast('Številko tega lista ima medtem drug spremni list.'); return false; }
      var ok = await potrdiModal({ naslov: 'Številka je zasedena', sporocilo: 'Številko ' + st.doc_seq + '/' + st.doc_year + ' ima medtem drug spremni list. Obnovim ta list s številko ' + nova + '/' + st.doc_year + '?', potrdi: 'Obnovi kot ' + nova + '/' + st.doc_year, preklici: 'Prekliči' });
      if (!ok) return false;
      r = await sb.from('delivery_notes').update({ deleted_at: null, doc_seq: nova }).eq('id', id).select('number');
    }
    if (r.error) { toast(napakaBesedilo(r.error)); return false; }
    if (!(r.data || []).length) { toast('Spremni list je medtem dokončno izbrisan'); return false; }
    logDodaj('Arhiv', 'Obnovljeno', 'Spremni list ' + (r.data[0].number || ''));
    return true;
  }
  async function spremniObnovi(id, vArhiv) {
    if (!await listIzKosa(id)) return;
    var zadnji = kosZadnji($('arhivList'));
    toast('Spremni list je obnovljen'); await naloziListe(); if (vArhiv || zadnji) listiZnova(); else arhivKos();
  }
  async function spremniIzbrisiDokoncno(id, ime) {
    var ok = await potrdiModal({ naslov: 'Dokončno izbriši spremni list?', sporocilo: ime + '\n\nTega ni mogoče razveljaviti.', potrdi: 'Izbriši', nevarno: true });
    if (!ok) return;
    try {
      var r2 = await sb.from('delivery_notes').delete().eq('id', id).not('deleted_at', 'is', null).select('id'); if (r2.error) throw r2.error;   // postavke izbriše baza (ON DELETE CASCADE)
      if (!r2.data.length) { toast('Spremni list je medtem obnovljen'); await naloziListe(); arhivKos(); return; }
      delete _POST_CACHE[id];
      pozabiPostavke(id);
      logDodaj('Arhiv', 'Izbrisano dokončno', 'Spremni list ' + ime);
      toast('Spremni list je dokončno izbrisan'); arhivKos();
    } catch (e) { toast(napakaBesedilo(e)); }
  }
  // Predpomnilnik postavk (za takojšnje, gladko razpiranje kartic — brez skoka).
  var _POST_CACHE = {};
  // Postavke spremnega lista so predpomnjene. Po VSAKI spremembi je treba vnos
  // pozabiti, sicer se ob ponovnem odprtju lista prikažejo stare količine,
  // čeprav je shranjevanje uspelo. Brez argumenta počisti vse.
  // Branje, ki se je začelo pred pozabo (sprememba v živo, shranjevanje), se ne zapiše v predpomnilnik — sicer bi
  // počasnejše staro branje vrnilo stare količine (postStanje ob začetku, postVelja ob koncu).
  var _POST_GEN = 0, _POST_ZAB = {};
  function pozabiPostavke(id) {
    if (id) { delete _POST_CACHE[id]; delete _POST_NALAGA[id]; _POST_ZAB[id] = (_POST_ZAB[id] || 0) + 1; }
    else { _POST_CACHE = {}; _POST_NALAGA = {}; _POST_GEN++; }
  }
  function postStanje(ids) { var z = { g: _POST_GEN, n: {} }; ids.forEach(function (id) { z.n[id] = _POST_ZAB[id] || 0; }); return z; }
  function postVelja(z, id) { return z.g === _POST_GEN && (_POST_ZAB[id] || 0) === z.n[id]; }
  var _POST_NALAGA = {};   // listi, katerih postavke se ravno nalagajo (dva klica ob zagonu)
  async function prednaloziPostavke(listi) {
    var ids = (listi || []).map(function (l) { return l.id; }).filter(function (id) { return id && !_POST_CACHE[id] && !_POST_NALAGA[id]; }).slice(0, 80);
    if (!ids.length) return;
    var tok = {}, z = postStanje(ids);
    ids.forEach(function (id) { _POST_NALAGA[id] = tok; });
    try {
      // Stranično (brez meje 1000): pri 80 listih bi vsota postavk lahko presegla privzeto mejo in bi kateri list dobil nepopolne postavke.
      var r = await vseVrstice(function (a, b) {
        return sb.from('delivery_note_items').select('note_id,article_name,article_id,pieces,sort_order').in('note_id', ids).order('note_id', { ascending: true }).order('sort_order', { ascending: true }).order('id').range(a, b);
      });
      if (r && !r.error) {
        var by = {}; (r.data || []).forEach(function (it) { (by[it.note_id] = by[it.note_id] || []).push({ naziv: it.article_name, kosov: it.pieces, artId: it.article_id }); });
        ids.forEach(function (id) { if (postVelja(z, id)) _POST_CACHE[id] = by[id] || []; });
      }
    } catch (e) {}
    finally { ids.forEach(function (id) { if (_POST_NALAGA[id] === tok) delete _POST_NALAGA[id]; }); }
  }
  // Listi s postavkami naravnost iz baze, vsak v enem branju (list in postavke se vedno ujemajo). Izbrisanih v odgovoru ni.
  async function svezListi(ids) {
    const po = {};
    for (let i = 0; i < ids.length; i += 100) {
      const del = ids.slice(i, i + 100), z = postStanje(del);
      const r = await sb.from('delivery_notes').select(LIST_STOLPCI + ',delivery_note_items(id,article_name,article_id,pieces,sort_order)').in('id', del).is('deleted_at', null);
      if (r.error) throw r.error;
      (r.data || []).forEach(n => {
        const items = (n.delivery_note_items || []).slice().sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || (a.id < b.id ? -1 : 1)).map(p => ({ naziv: p.article_name, kosov: p.pieces, artId: p.article_id }));
        delete n.delivery_note_items;
        if (postVelja(z, n.id)) _POST_CACHE[n.id] = items;
        const l = LISTI.find(x => x.id === n.id); if (l) Object.assign(l, n);
        po[n.id] = { note: l || n, items: items };
      });
    }
    return po;
  }
  // v odprtem listu kdo kaj vpisuje ali se mu postavlja vprašanje
  function listSeUreja(o) { return !!(o.vsebina.querySelector('.ur-form') || document.querySelector('.sc-modal-back') || oknoNeshranjeno(o)); }
  function listIzbrisan(o) {
    toast('Spremni list je medtem izbrisan');
    if (_okno === o) { o.varuj = null; oknoZapri(); }
    naloziListe().then(listiZnova, function () {});
  }
  // Odprt list, ki se le bere: če ga je medtem popravila druga naprava, pokaže novo stanje
  async function osveziOdprtList() {
    const o = _okno, box = o && o.vsebina;
    if (!box || o.zapiram || !box._id || !box._note || !(OSEBJE || MOJPROFIL.super_admin) || listSeUreja(o)) return;
    const prej = JSON.stringify([box._items, box._note]);
    let s; try { s = (await svezListi([box._id]))[box._id]; } catch (e) { return; }
    if (_okno !== o || o.zapiram || listSeUreja(o)) return;
    if (!s) { listIzbrisan(o); return; }
    if (JSON.stringify([s.items, s.note]) === prej) return;
    box._items = s.items; box._note = s.note;
    risiListDetajl(box); listiZnova();
  }
  // Postavke lista v okvir: iz predpomnilnika (takoj) ali z enim poizvedovanjem.
  async function naloziDetajl(box, id) {
    box._id = id;
    box._note = LISTI.find(l => l.id === id) || {};
    if (!_POST_CACHE[id]) {
      const z = postStanje([id]);
      const { data, error } = await sb.from('delivery_note_items').select('article_name,article_id,pieces,sort_order').eq('note_id', id).order('sort_order');
      if (error) { box.innerHTML = '<div class="a-det-in"><div class="a-det-pad"><p class="u-sub">' + escape_(napakaKratko(error)) + '</p></div></div>'; return; }
      const post = (data || []).map(p => ({ naziv: p.article_name, kosov: p.pieces, artId: p.article_id }));
      if (postVelja(z, id)) _POST_CACHE[id] = post;
      box._items = post;
    } else box._items = _POST_CACHE[id];
    risiListDetajl(box);
    box.dataset.loaded = '1';
  }
  // Spremni list se odpre v OKNU (prej se je razprl v mreži). Vsebina se naloži
  // PRED odprtjem, da okno zraste naravnost v pravo višino.
  // Kliknjena vrstica čaka na vsebino, seznam se lahko medtem izriše na novo: okno se odpre iz nove vrstice, velja zadnji klik.
  // Kdor je medtem odšel v drug razdelek ali odprl meni, okna ne dobi.
  var _vrstaKlik = null;
  function vrsticaZdaj(btn, najdi) {
    const b = btn.isConnected ? btn : najdi(), velja = _vrstaKlik === btn.dataset.id;
    if (velja) _vrstaKlik = null;
    if (b) b.classList.remove('nalaga');
    return velja && b && b.offsetParent && !_okno && !zgoVrhnje() && !document.body.classList.contains('meni-odprt') ? b : null;
  }
  async function gumbBeri(gumb, beri) {   // true: okno se sme odpreti
    if (!gumb || gumb._nalagam) return false;
    gumb._nalagam = true; gumb.classList.add('nalaga');
    try { await beri(); } catch (e) {}
    gumb._nalagam = false; gumb.classList.remove('nalaga');
    return !_okno && !!gumb.offsetParent && !zgoVrhnje() && !document.body.classList.contains('meni-odprt');
  }
  function vrsticaOznaci(kje) { const b = _vrstaKlik && kje.querySelector('[data-id="' + String(_vrstaKlik).replace(/"/g, '\\"') + '"]'); if (b) b.classList.add('nalaga'); }
  async function odpriList(btn) {
    if (_okno || btn._nalagam) return;
    const kont = btn.closest('#zadnji') ? '#zadnji' : '#arhivList', najdi = () => document.querySelector(kont + ' .a-row[data-id="' + String(btn.dataset.id).replace(/"/g, '\\"') + '"]');   // tudi zadnji listi na Domov
    const box = btn.nextElementSibling && btn.nextElementSibling.classList.contains('a-det') ? btn.nextElementSibling : $('det' + btn.dataset.i);
    const id = btn.dataset.id, izPomnilnika = !!(box.dataset.loaded || _POST_CACHE[id]);
    if (!box.dataset.loaded) {
      btn._nalagam = true; btn.classList.add('nalaga'); _vrstaKlik = id;
      try { await naloziDetajl(box, id); }
      catch (e) { box.innerHTML = '<div class="a-det-in"><div class="a-det-pad"><p class="u-sub">Napaka pri nalaganju</p></div></div>'; }
      btn._nalagam = false; btn.classList.remove('nalaga');
      const nova = btn.isConnected ? btn : najdi();
      if (nova && nova !== btn && nova._nalagam) return;   // seznam je izrisan na novo in vrstica že pritisnjena še enkrat: odpre se sama
      const b = vrsticaZdaj(btn, najdi); if (!b) return;
      if (b !== btn) { odpriList(b); return; }   // seznam je izrisan na novo
    } else _vrstaKlik = null;
    oknoOdpri(btn, box, najdi, { varuj: 'Shrani spremembe?', zavrzi: () => risiListDetajl(box) });
    if (izPomnilnika) osveziOdprtList();
  }

  // Po shranjevanju se arhiv izriše na novo in razprta kartica se ob tem zapre.
  // Stran je doslej obstala na isti točkovni višini, kjer je bila po ponovnem
  // izrisu že povsem druga vsebina — videti je bilo, kot da nas je vrglo nekam
  // nižje. Zato shranjeni list poiščemo, ga razpremo in pripeljemo nazaj predse.
  async function pokaziList(id) {
    if (!id) return;
    // Urejeni list: okno ostane odprto in pokaže shranjeno stanje.
    const vOknu = !!(_okno && !_okno.zapiram && _okno.id === String(id));
    if (vOknu) { try { await naloziDetajl(_okno.vsebina, String(id)); } catch (e) {} }
    const row = document.querySelector('#arhivList .a-row[data-id="' + String(id).replace(/"/g, '\\"') + '"]');
    if (row && !row.offsetParent) return;   // odprto z Domova
    if (!row) {
      if (vOknu) return;
      // Po spremembi datuma ali stranke je list lahko padel iz trenutnega filtra.
      const l = $('arhivList'); if (l) try { l.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
      return;
    }
    // Merimo in poudarimo VRSTICO, ne ovojnice .lcell — ta je v seznamskem pogledu
    // display:contents in nima okvirja, zato bi bile njene mere same ničle.
    // Kartica naj bo na sredini zaslona: pri novem listu jo vidiš takoj, pri urejenem
    // pa se okno ob zaprtju vrne vanjo na pravem mestu.
    try {
      const tb = document.querySelector('.topbar');
      const odmik = (tb ? tb.offsetHeight : 0) + 14;          // lepljiva glava (na telefonu) ne sme prekriti vrstice
      const visina = row.offsetHeight;
      const prostor = window.innerHeight - odmik;
      let vrh = row.getBoundingClientRect().top + window.pageYOffset - odmik;
      if (visina > 0 && visina < prostor) vrh -= (prostor - visina) / 2;
      window.scrollTo({ top: Math.max(0, vrh), behavior: vOknu ? 'auto' : 'smooth' });
    } catch (e) { try { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e2) {} }
    if (vOknu) return;
    row.classList.add('arh-flash');
    setTimeout(function () { row.classList.remove('arh-flash'); }, 1700);
  }

  /* prikaz postavk + (samo osebje) gumbi Uredi / Izbriši */
  function risiListDetajl(box) {
    const items = box._items || [];
    const n = box._note || {};
    const seznam = items.length ? '<ul>' + items.map(p => `<li><span title="${escape_(p.naziv)}">${escape_(p.naziv)}</span><b>${stevilo(p.kosov)}</b></li>`).join('') + '</ul>' : '<p class="u-sub">Ta spremni list nima postavk</p>';
    // izpisano je le, kar odstopa: izredni prevoz in list, ki ni nastal v aplikaciji
    const pod = (n.transport === 'izredni' ? ['<span class="prevoz-znak izr">Izredni prevoz</span>'] : []).concat(OSEBJE && n.source === 'portal' ? ['Ustvarjeno v portalu'] : []);
    const podatki = pod.length ? '<p class="a-podatki">' + pod.join(' · ') + '</p>' : '';
    // zadnji popravek je v dnevniku lista (kdo, kdaj, kaj); v naslovu je le, če ga tam ni
    const pop = String(n.popravki || '').split('\n').filter(Boolean), kdoPop = n.popravil || 'osebje';
    const vDnevniku = n.popravljeno_at && pop.length && pop[pop.length - 1].indexOf(datum(danLocal(n.popravljeno_at)) + ' · ' + kdoPop + ':') === 0;
    const popravek = OSEBJE && n.popravljeno_at ? `<div class="ur-popravek">${IKO_T_SVINC}Popravljeno${vDnevniku ? '' : ' · ' + escape_(kdoPop) + ' · ' + datumcas(n.popravljeno_at)}${pop.length ? '<div class="ur-popravki">' + pop.reverse().map(escape_).join('<br>') + '</div>' : ''}</div>` : '';
    const gumbi = '<div class="u-acts a-ikone"><button type="button" data-natisni title="Natisni" aria-label="Natisni">' + IKO_TISK + '</button>' +
      (OSEBJE ? '<button type="button" data-uredi title="Uredi" aria-label="Uredi">' + IKO_UREDI + '</button><button type="button" class="danger" data-izbrisi title="Izbriši" aria-label="Izbriši">' + IKO_KOS + '</button>' : '') + '</div>';
    const reklL = OSEBJE && sme('reklamacije', 'r') ? (REKL || []).filter(r => r.note_id && r.note_id === n.id) : [];
    const rekl = reklL.length ? '<div class="str-pov a-rekl"><button type="button" class="str-pov-v" data-list-rekl><span>' + (reklL.length > 1 ? 'Reklamacije' : 'Reklamacija') + '</span><b>' + escape_(reklL.length > 1 ? stevilo(reklL.length) : reklVrsta(reklL[0].vrsta) + ', ' + (reklL[0].stanje === 'resena' ? 'rešena' : 'odprta')) + '</b><span class="chev" aria-hidden="true">›</span></button></div>' : '';
    box.innerHTML = '<div class="a-det-in"><div class="a-det-pad">' + seznam + podatki + rekl + popravek + opombeAppHtml(n) + opombaHtml(n) + gumbi + '</div></div>';
    box.querySelector('[data-natisni]').addEventListener('click', () => natisniList(box));
    if (rekl) box.querySelector('[data-list-rekl]').addEventListener('click', () => oknoKoncaj(() => { oknoZapri(true); reklZa(n.number || '', 'vse'); }));
    if (OSEBJE) {
      box.querySelector('[data-uredi]').addEventListener('click', () => oknoKoncaj(() => urediList(box)));   // nedokončana interna opomba: najprej vpraša
      box.querySelector('[data-izbrisi]').addEventListener('click', () => izbrisiList(box));
    }
    wireOpomba(box);
    oknoZapomni(box);
  }

  /* ── Opomba, ki je na spremnem listu natisnjena ── */
  function opombeAppHtml(n) {
    return n && n.opomba_stranka ? '<div class="opomba-blok"><div class="opomba-h">Opomba na spremnem listu</div>' +
      '<div class="opomba-prikaz"><div class="opomba-besedilo">' + escape_(n.opomba_stranka) + '</div></div></div>' : '';
  }

  /* ── Interna opomba (vidi jo le osebje; z avtorjem) ── */
  function opombaHtml(n) {
    if (!OSEBJE) return '';
    var t = (n && n.opomba_evidenca) || '';
    return '<div class="opomba-blok"><div class="opomba-h">Interna opomba</div>' +
      '<textarea class="opomba-vnos" data-opomba rows="2" maxlength="600" placeholder="Dodaj opombo …" aria-label="Interna opomba">' + escape_(t) + '</textarea>' +
      '<div class="opomba-acts"' + (t ? '' : ' hidden') + '>' + (t ? '<span class="opomba-avtor">' + escape_([n.opomba_avtor, n.opomba_at ? datumcas(n.opomba_at) : ''].filter(Boolean).join(' · ')) + '</span>' +
      '<button type="button" class="opomba-remove" data-opomba-brisi>Odstrani</button>' : '') +
      '<button type="button" class="opomba-save" data-opomba-shrani hidden>Shrani opombo</button>' +
      '</div><div class="msg" data-opomba-msg role="status" aria-live="polite"></div></div>';
  }
  function wireOpomba(box) {
    if (!OSEBJE) return;
    var sh = box.querySelector('[data-opomba-shrani]'), ta = box.querySelector('[data-opomba]'), prej = ta.value.trim();
    sh.addEventListener('click', function () { shraniOpombo(box, ta.value.trim(), sh); });
    ta.addEventListener('input', function () { var isto = ta.value.trim() === prej; sh.hidden = isto; sh.parentNode.hidden = isto && !prej; });
    var br = box.querySelector('[data-opomba-brisi]');
    if (br) br.addEventListener('click', function () { shraniOpombo(box, '', br); });
  }
  async function shraniOpombo(box, txt, gumb) {
    var m = box.querySelector('[data-opomba-msg]'), id = box._id, n = box._note || {}, ta = box.querySelector('[data-opomba]');
    if (ta.readOnly) return;   // drugi klik, medtem ko se shranjuje
    var dela = function (da) { ta.readOnly = da; gumb.classList.toggle('nalaga', da); box.querySelectorAll('[data-opomba-shrani],[data-opomba-brisi]').forEach(function (b) { b.disabled = da; }); }; dela(true);
    var prej = { opomba_evidenca: n.opomba_evidenca || null, opomba_avtor: n.opomba_avtor || null, opomba_at: n.opomba_at || null };
    var zapisi = async function (novo, vseeno) {
      var q = sb.from('delivery_notes').update(novo).eq('id', id);
      if (!vseeno) q = n.opomba_at ? q.eq('opomba_at', n.opomba_at) : q.is('opomba_at', null);
      var r = await q.select('id');
      if (r.error) return r.error;
      if (!(r.data || []).length) {   // opombo je medtem spremenil kdo drug
        var z = (await sb.from('delivery_notes').select('opomba_evidenca,opomba_avtor,opomba_at').eq('id', id).maybeSingle()).data;
        if (!z || vseeno) return new Error('Spremni list je medtem izbrisan.');
        if ((z.opomba_evidenca || '') === (n.opomba_evidenca || '') && z.opomba_at !== n.opomba_at) { n.opomba_at = z.opomba_at; return zapisi(novo); }   // ista opomba, le čas je dala baza
        var moje = await potrdiModal({ naslov: 'Opomba je medtem spremenjena', sporocilo: [z.opomba_avtor, z.opomba_at ? datumcas(z.opomba_at) : ''].filter(Boolean).join(' · ') + (z.opomba_evidenca ? '\n\n' + z.opomba_evidenca : ''), potrdi: 'Shrani moje', preklici: 'Nazaj' });
        if (!moje) return false;
        prej = z; return zapisi(novo, true);
      }
      Object.assign(n, novo);
      var li = LISTI.find(function (l) { return l.id === id; }); if (li) Object.assign(li, novo);
      logDodaj('Arhiv', novo.opomba_evidenca ? 'Interna opomba' : 'Interna opomba odstranjena', 'Spremni list ' + (n.number || '') + (novo.opomba_evidenca ? ': »' + novo.opomba_evidenca + '«' : ''));
      if (box._id === id && !box.querySelector('.ur-form')) risiListDetajl(box);
      return null;
    };
    m.className = 'msg show'; m.textContent = 'Shranjujem …';
    var e = await zapisi({ opomba_evidenca: txt || null, opomba_avtor: txt ? (JAZIME || 'osebje') : null, opomba_at: txt ? new Date().toISOString() : null });
    dela(false);
    if (e === false) { m.className = 'msg'; m.textContent = ''; return; }
    if (e) { m.className = 'msg bad show'; m.textContent = napakaKratko(e); return; }
    if (!txt) toast('Opomba je odstranjena', { besedilo: 'Razveljavi', ob: async function () { var e2 = await zapisi(prej); if (e2) toast(napakaBesedilo(e2)); } });
  }

  function razcleniStevilko(s) {
    const d = String(s || '').split(/[\/\-]/).map(x => parseInt(x, 10)).filter(x => !isNaN(x));
    const letos = slo().getFullYear();
    let seq, leto;
    if (d.length >= 2) {
      if (d[0] >= 2000 && d[1] < 2000) { leto = d[0]; seq = d[1]; } else { seq = d[0]; leto = d[1]; }
    } else { seq = d[0] || ''; leto = letos; }
    return { seq: seq || '', leto: leto || letos };
  }

  async function izbrisiList(box) {
    var _ok = await potrdiModal({ naslov: 'Izbriši spremni list?', sporocilo: [box._note.number, ORGIME[box._note.org_id]].filter(Boolean).join(' · ') + '\n\nObnoviš ga lahko 30 dni.', potrdi: 'Izbriši', nevarno: true });
    if (!_ok) return;
    const id = box._id, g = box.querySelector('[data-izbrisi]'); if (g) { g.disabled = true; g.classList.add('nalaga'); }
    // koš: podatek ostane (s postavkami), samo skrit. Rezerva brez stolpca deleted_at (migracija 50) briše dokončno.
    const r = await sb.from('delivery_notes').update({ deleted_at: new Date().toISOString() }).eq('id', id);
    if (r.error) { toast(napakaBesedilo(r.error)); if (g) { g.disabled = false; g.classList.remove('nalaga'); } return; }
    pozabiPostavke(id);
    logDodaj('Arhiv', 'Izbrisano', 'Spremni list ' + ((box._note && box._note.number) || '') + ' (v koš)');
    toast('Spremni list je izbrisan', { besedilo: 'Razveljavi', ob: () => spremniObnovi(id, true) });
    LISTI = LISTI.filter(l => l.id !== id); if (_okno) _okno.izbrisan = true;
    listiZnova();   // kartice ni več: okno se zapre
    await naloziListe();
    listiZnova();
  }
  // Seznam in Domov po spremembi lista (okno je lahko odprto iz obeh)
  function listiZnova() { risiArhiv(); if (!$('sec-domov').classList.contains('hidden')) risiPregled(true); }

  // Artikli izbrane stranke za postavke (id, naziv, šifra, koda, teža). Vrne false, če je med branjem izbrana druga stranka.
  async function nalozArtSez(box) {
    const os = box.querySelector('[data-org]'), org_id = os ? os.value : ''; let dan = '';
    const sez = { arts: [], stari: {}, uporaba: false, napaka: null, meje: [] };
    if (org_id) {
      try {
        const [, r, k] = await Promise.all([nalozicenik(),
          sb.from('articles').select('id,name,cena_sifra,teza,aktiven,umik_od').eq('org_id', org_id).order('sort_order').order('id'),
          sb.rpc('stranka_kosi', { p_org: org_id })]);
        if (r.error) throw r.error;
        dan = (box.querySelector('[data-datum]') || {}).value || danes10();   // šele zdaj: med branjem se je lahko spremenil
        const kosov = {}, vid = {}, umik = {}, ist = a => String(a.name || '').trim().toLowerCase(), kg = t => t != null && t !== '' ? parseFloat(t) : null, koda = s => s != null && CENIKMAP && CENIKMAP[s] ? normId(CENIKMAP[s].koda) : '';
        if (k && !k.error) (k.data || []).forEach(x => { kosov[x.article_id] = Number(x.kosov) || 0; });
        (r.data || []).forEach(a => {
          const z = { id: a.id, name: a.name || '', koda: koda(a.cena_sifra), sifra: a.cena_sifra, teza: kg(a.teza), _u: kosov[a.id] || 0 };
          if (a.umik_od) sez.meje.push(a.umik_od);
          if (a.umik_od ? dan >= a.umik_od : a.aktiven === false) { sez.stari[a.id] = z; return; }   // izbrisan iz cenika, na starih listih pa ostane
          if (a.cena_sifra != null) { if (vid[a.cena_sifra]) return; vid[a.cena_sifra] = 1; }
          if (a.umik_od) umik[ist(a)] = z;
          sez.arts.push(z);
        });
        sez.arts = sez.arts.filter(z => !umik[ist(z)] || umik[ist(z)] === z);   // isti artikel v starem in novem ceniku: pred menjavo velja stari
        // lastni artikli stranke, ki povezave še nimajo
        (CENIK || []).forEach(x => { if (x.org_id === org_id && !vid[x.sifra]) sez.arts.push({ id: null, name: x.naziv || '', koda: normId(x.koda), sifra: x.sifra, teza: kg(x.teza), _u: 0 }); });
        // kar je stranka že imela na listih: nov list ponudi le te, v vrstnem redu cenika
        sez.uporaba = sez.arts.some(a => a._u > 0);
      } catch (e) { sez.arts = []; sez.stari = {}; sez.napaka = napakaKratko(e); try { console.warn('[artikli] seznama za stranko ni bilo mogoče naložiti:', e); } catch (_) {} }
    }
    if (os && os.value !== org_id) return false;
    box._arts = sez.arts; box._artStari = sez.stari; box._imaUporabo = sez.uporaba; box._artsNapaka = sez.napaka; box._artMeje = sez.meje; box._artDan = dan;
    return true;
  }
  // Postavke v obrazcu (nov list in urejanje): izbirnik artikla, količina, vrstni red. Menjava stranke naloži njene
  // artikle s praznimi količinami, tudi ob vrnitvi na prejšnjo stranko: tuje postavke in številke ne ostanejo.
  function postavkeVnos(box, vrstniRed) {
    const pBox = box.querySelector('[data-postavke]'), os = box.querySelector('[data-org]'), osvezi = () => osveziKgPrikaz(box);
    // cur = artikel iz seznama ali postavka lista. Istoimenska artikla ločita id in šifra; po imenu le, kadar povezave ni.
    const moznosti = (sel, cur) => {
      const arts = box._arts || [], ime = String((cur && (cur.name || cur.naziv)) || '').trim(), id = cur && (cur.id || cur.artId);
      let i = cur ? arts.indexOf(cur) : -1;
      if (i < 0 && id) i = arts.findIndex(a => a.id && String(a.id) === String(id));
      if (i < 0 && ime) i = arts.findIndex(a => a.name.trim() === ime);
      const o = (a, izbran, napis) => '<option value="' + escape_(a.name) + '" data-aid="' + escape_(String(a.id || '')) + '" data-sifra="' + escape_(String(a.sifra != null ? a.sifra : '')) + '" data-teza="' + escape_(String(a.teza != null ? a.teza : '')) + '" data-koda="' + escape_(a.koda || '') + '"' + (izbran ? ' selected' : '') + '>' + escape_(napis || a.name) + '</option>';
      const star = ime && i < 0 ? (id && (box._artStari || {})[id]) || { name: ime } : null;
      sel.innerHTML = (star ? o(star, true, star.name + (star.id ? ' · ni več v ceniku' : ' · star zapis')) : '') + '<option value="">Izberi artikel</option>' + arts.map((a, j) => o(a, j === i)).join('');
    };
    const dodaj = (cur, kosov) => {
      const row = document.createElement('div');
      row.className = 'ur-post';
      row.innerHTML = `<button type="button" class="ur-grip dnd-handle" tabindex="-1" title="Povleci za razvrščanje" aria-label="Razvrsti">${DND_ICON}</button><span class="ur-pid" data-pid aria-hidden="true"></span><select data-pn class="ur-pn" aria-label="Artikel"></select><input type="number" inputmode="numeric" min="0" step="1" aria-label="Količina (kosov)" data-pk placeholder="kos" value="${kosov == null ? '' : kosov}"><button type="button" class="ur-del" data-del tabindex="-1" title="Odstrani vrstico" aria-label="Odstrani vrstico">${IKO_ZAPRI}</button>`;
      const sel = row.querySelector('[data-pn]'), pk = row.querySelector('[data-pk]');
      moznosti(sel, cur); _osveziPid(row);
      row.querySelector('[data-del]').addEventListener('click', () => { row.remove(); osvezi(); });
      sel.addEventListener('change', () => { if (_dvojnikArtikla(row)) { sel.value = ''; toast('Ta artikel je že na seznamu.'); } osvezi(); _ocenaPostavke(row); _osveziPid(row); });
      pk.addEventListener('input', () => { if (vrstniRed) _vnosRed(box, row); osvezi(); _ocenaPostavke(row); });
      pk.addEventListener('keydown', _pkEnter);
      pBox.appendChild(row);
      if (vrstniRed) _vnosRed(box, row);
      _ocenaPostavke(row);
      dndSort(pBox, '.ur-post', '.ur-grip', osvezi);
    };
    const premade = () => {
      pBox.innerHTML = '';
      if (box._artsNapaka) {
        pBox.innerHTML = '<p class="msg bad show">' + escape_(box._artsNapaka) + '</p><button type="button" class="link-btn" data-znova>Poskusi znova</button>';
        pBox.querySelector('[data-znova]').addEventListener('click', nalozi);
      } else {
        (box._imaUporabo ? box._arts.filter(a => a._u > 0) : box._arts || []).forEach(a => { if (a.name) dodaj(a); });
        if (!pBox.children.length) dodaj();
      }
      osvezi();
    };
    const nalozi = async () => {
      pBox.innerHTML = NALAGANJE;
      if (await nalozArtSez(box) && pBox.isConnected) premade();
    };
    if (os) os.addEventListener('change', nalozi);
    // Datum čez dan menjave cenika: ponudi artikle, ki so veljali takrat; že vpisane količine ostanejo
    const dIn = box.querySelector('[data-datum]');
    if (dIn) dIn.addEventListener('change', async () => {
      const zdaj = dIn.value; if (!zdaj || !(box._artMeje || []).some(m => (box._artDan < m) !== (zdaj < m))) return;
      const prej = [box._arts, box._artStari, box._imaUporabo, box._artMeje, box._artDan];
      if (!await nalozArtSez(box) || !pBox.isConnected) return;
      if (box._artsNapaka) { [box._arts, box._artStari, box._imaUporabo, box._artMeje, box._artDan] = prej; box._artsNapaka = null; return; }
      const vr = [...pBox.querySelectorAll('.ur-post')];
      if (vrstniRed && !vr.some(r => r.querySelector('[data-pk]').value)) { premade(); return; }
      vr.forEach(r => { const s = r.querySelector('[data-pn]'), o = s.selectedOptions[0]; moznosti(s, o && o.value ? { name: o.value, id: o.dataset.aid } : null); _osveziPid(r); });
      osvezi();
    });
    return { dodaj, premade, osvezi };
  }
  // Vrstice obrazca → postavke: prazne se preskočijo, isti artikel se sešteje. Količina brez artikla je napaka (vrne vrstico).
  function beriPostavke(vrstice) {
    let napaka = null;
    const post = zdruziPodvojene(vrstice.map(r => {
      const sel = r.querySelector('[data-pn]'), opt = sel && sel.selectedOptions && sel.selectedOptions[0], naziv = (sel ? sel.value : '').trim();
      const kosov = kosovIz(r.querySelector('[data-pk]').value);
      if (!naziv && kosov > 0 && !napaka) napaka = r;
      return { naziv, kosov, artId: opt && opt.dataset.aid ? opt.dataset.aid : null, sifra: opt && opt.dataset.sifra ? parseInt(opt.dataset.sifra, 10) : null, koda: opt && opt.value ? (opt.dataset.koda || '') : '' };
    }).filter(p => p.naziv && p.kosov > 0));
    return { post, napaka };
  }
  // Postavke za zapis: artikel brez povezave s stranko jo dobi, star zapis se poveže po imenu.
  async function postavkeVrstice(org_id, postavke) {
    const { data, error } = await sb.from('articles').select('id,name,aktiven').eq('org_id', org_id).order('aktiven').order('id');   // dejavni so zadnji: pri istem imenu obveljajo
    if (error) throw error;
    const poImenu = {}; let novi = false;
    (data || []).forEach(a => { poImenu[(a.name || '').trim().toLowerCase()] = a.id; });
    for (const p of postavke) {
      if (p.artId || p.sifra == null || isNaN(p.sifra)) continue;
      const r = await sb.rpc('artikel_strankam', { p_sifra: p.sifra, p_orgs: [org_id] });
      if (r.error) throw r.error;
      if (r.data && r.data[0]) { p.artId = r.data[0].id; novi = true; }
    }
    if (novi) naloziClane(true).catch(() => {});
    return postavke.map((p, i) => ({ article_name: p.naziv, article_id: p.artId || poImenu[p.naziv.trim().toLowerCase()] || null, pieces: p.kosov, sort_order: i }));
  }
  // Naslednja prosta številka v letu: najprej iz naloženih listov, nato iz baze, ki pozna tudi
  // številke, ki jih je tablica rezervirala in še ne poslala (70_rezervacija_stevilk.sql).
  function prostaLokalno(leto) {
    let najv = 0;
    LISTI.forEach(l => { const d = String(l.number || '').split('/'); if ((parseInt(d[1], 10) || 0) === leto) najv = Math.max(najv, parseInt(d[0], 10) || 0); });
    return najv + 1;
  }
  async function prostaStevilka(leto) {
    let r = null;
    try { r = await Promise.race([sb.rpc('app_prosta_stevilka', { p_leto: leto }), new Promise(ok => setTimeout(() => ok(null), 2500))]); } catch (e) {}
    return Math.max(prostaLokalno(leto), r && typeof r.data === 'number' ? r.data : 0);
  }
  // Polje »Leto« je skrito — letnica je že v datumu — shranjevanje pa ga bere, zato sledi datumu.
  // Številke tečejo za vsako leto posebej, zato se z letom zamenja tudi številka: januarja bi se
  // sicer list za 31. december shranil pod januarsko. Vrnitev na prejšnje leto vrne prejšnjo.
  // Velja za nov list in za urejanje obstoječega.
  function letoIzDatuma(box) {
    const dIn = box.querySelector('[data-datum]');
    const lIn = box.querySelector('[data-leto]');
    const sIn = box.querySelector('[data-seq]');
    if (!dIn || !lIn) return;
    const poLetu = {};
    let lastno = false, rocna = box._prosta === '';   // rocna: številko je vpisal človek (s papirja) in ostane tudi v drugem letu
    if (sIn) sIn.addEventListener('input', function () { if (!lastno) rocna = true; });
    const uskladi = async function () {
      const l = dIn.value.slice(0, 4);
      if (!/^20[2-9]\d-/.test(dIn.value) || l === lIn.value) return;   // med tipkanjem letnice so vmesne vrednosti (0002, 0020 …)
      if (sIn && !rocna) poLetu[lIn.value] = sIn.value;
      lIn.value = l;
      if (!sIn) return;
      if (rocna) { sIn.dispatchEvent(new Event('drugoleto')); return; }
      const nastavi = function (v) { lastno = true; sIn.value = v; sIn.dispatchEvent(new Event('samodejno')); sIn.dispatchEvent(new Event('input', { bubbles: true })); lastno = false; };
      if (poLetu[l]) { nastavi(poLetu[l]); return; }
      nastavi(prostaLokalno(+l));   // takoj, da »Naprej« nikoli ne prebere številke drugega leta
      const zacasna = sIn.value, p = await prostaStevilka(+l);
      if (lIn.value !== l || sIn.value !== zacasna) return;   // vmes je spet drugo leto ali vpisana številka
      if (String(p) !== zacasna) nastavi(p);
      if (dIn.isConnected) toast('Nova številka: ' + p + '/' + l);
    };
    dIn.addEventListener('input', uskladi);
    dIn.addEventListener('change', uskladi);
  }

  // Številka, ki jo že ima drug spremni list: povej takoj ob vpisu, ne šele ob shranjevanju (bazo varuje enolični indeks)
  function stevilkaZasedena(s, l) { return 'Številka ' + s + '/' + l + ' je že uporabljena'; }
  function stevilkaProsta(box, id) {
    const sIn = box.querySelector('[data-seq]'), s = parseInt(sIn.value, 10), l = box.querySelector('[data-leto]').value;
    if (!s || !LISTI.some(x => x.id !== id && String(x.number) === s + '/' + l)) return true;
    napakaObr(box.querySelector('[data-msg]'), stevilkaZasedena(s, l), sIn);
    return false;
  }
  // ── Glava lista pred postavkami (samo NOV list) ─────────────────────────
  // Pri NOVEM listu se stranka, datum in številka privzamejo (prazna, danes,
  // naslednja prosta) in jih je lahko spregledati. List, vpisan za nazaj, pod
  // napačno številko ali na napačno stranko, tiho pristane v napačnem
  // obračunskem obdobju ali pri napačnem naročniku — pri fakturah se to pokaže
  // šele, ko je račun že zunaj. Zato so postavke zaklenjene, dokler niso
  // potrjena vsa tri polja: sprememba vrednosti je potrditev sama po sebi,
  // sicer je tu kljukica. Letnica ostane vidna v kljukici pri številki.
  //
  // Pri UREJANJU teh vrat ni: vsa tri polja so bila zahtevana že ob nastanku
  // lista, zato bi bila ponovna potrditev ob vsakem popravku le napoto.
  function vnosVrata(box) {
    const pBox = box.querySelector('[data-postavke]');
    if (!pBox) return;
    const oIn = box.querySelector('[data-org]');
    const dIn = box.querySelector('[data-datum]');
    const sIn = box.querySelector('[data-seq]');
    const lIn = box.querySelector('[data-leto]');
    const dodaj = box.querySelector('[data-dodaj]');
    const dnes = danes10();   // lokalni datum (UTC bi med 0. in 2. uro vrnil včeraj)

    const vrata = document.createElement('div');
    vrata.className = 'ur-dv';
    vrata.innerHTML = '<span class="ur-dv-txt">Potrdi</span>'
      + '<span class="ur-dv-polja"></span>';
    const nadPostavkami = pBox.previousElementSibling;
    pBox.parentNode.insertBefore(vrata, nadPostavkami && nadPostavkami.classList.contains('ur-pod') ? nadPostavkami : pBox);
    const polja = vrata.querySelector('.ur-dv-polja');

    letoIzDatuma(box);

    const kosi = [];
    let tab = false, klik = null;   // zadnji pritisk v oknu: Tab naprej ali mesto klika
    box.addEventListener('keydown', function (e) { tab = e.key === 'Tab' && !e.shiftKey; klik = null; }, true);
    box.addEventListener('pointerdown', function (e) { tab = false; klik = [e.clientX, e.clientY]; }, true);
    const vsiOsvezi = function () { kosi.forEach(function (k) { k.osvezi(); }); };
    const potrdi = function (k, rocno) {
      const dNi = k.el === dIn && (dIn.value || datumSlab(dIn)) && datumNapaka(dIn, LIST_NAPREJ);
      if (dNi) { k.razveljavi(); napakaObr(box.querySelector('[data-msg]'), dNi, dIn, !rocno); return; }
      if (k.el === sIn && sIn.value && !stevilkaProsta(box)) { k.razveljavi(); return; }
      if (k.ok || !k.el.value) return;
      k.ok = true;
      k.gumb.classList.add('on');
      k.gumb.setAttribute('aria-pressed', 'true');
      k.el.classList.remove('dv-treba');
      vsiOsvezi();
      if (kosi.every(function (x) { return x.ok; })) odkleni(k, rocno);
    };
    const odkleni = function (k, rocno) {
      if (box._glavaOk) return;
      box._glavaOk = true;
      pBox.classList.remove('ur-zaklep');
      try { pBox.inert = false; } catch (_) {}
      const pod = klik && document.elementFromPoint(klik[0], klik[1]), vrsta = pod && pBox.contains(pod) && pod.closest('.ur-post');   // klik v seznam, ki je bil ob pritisku še zaklenjen
      vrata.remove();
      if (dodaj) dodaj.disabled = false;
      kosi.forEach(function (k) { k.el.classList.remove('dv-treba'); });
      // takoj na prvo količino — vnos se nadaljuje brez dodatnega klika (kot v Excelu)
      setTimeout(function () {
        var p1 = (vrsta || pBox).querySelector('input[data-pk]'), f = document.activeElement;
        if (!rocno && !tab && k && f && f !== k.el && box.contains(f) && f.matches('input,select,textarea')) return;   // kliknil je v drugo polje ali šel nazaj: ostane tam
        if (p1) { try { p1.focus({ preventScroll: true }); p1.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {} }
      }, 60);
    };
    const kos = function (el, ime, besedilo) {
      if (!el) return;
      const gumb = document.createElement('button');
      gumb.type = 'button';
      gumb.className = 'ur-dv-ok';
      gumb.setAttribute('aria-pressed', 'false');
      polja.appendChild(gumb);
      const k = { el: el, gumb: gumb, ok: false };
      k.osvezi = function () {
        gumb.disabled = !el.value;
        const h = '<span class="ur-dv-kljuk" aria-hidden="true">' + (k.ok ? IKO_KLJUKICA : '') + '</span>'
          + escape_(ime + (el.value ? ' ' + besedilo() : ''));
        if (h !== k.html) gumb.innerHTML = k.html = h;   // med pritiskom zamenjan gumb bi klik izgubil
      };
      k.osvezi();
      el.classList.add('dv-treba');
      let videl = null;   // klik potrdi le to, kar je na gumbu pisalo ob pritisku (izhod iz datuma lahko zamenja številko)
      gumb.addEventListener('pointerdown', function () { videl = gumb.textContent; });
      gumb.addEventListener('click', function () { const enako = videl === null || videl === gumb.textContent; videl = null; if (enako) potrdi(k, true); });
      el.addEventListener('input', vsiOsvezi);
      k.razveljavi = function () { k.ok = false; gumb.classList.remove('on'); gumb.setAttribute('aria-pressed', 'false'); el.classList.add('dv-treba'); };
      el.addEventListener('samodejno', k.razveljavi);   // številko je zamenjal portal (drugo leto): prejšnja potrditev ne velja
      el.addEventListener('drugoleto', function () { if (box._glavaOk) { stevilkaProsta(box); return; } k.razveljavi(); potrdi(k); });   // vpisana številka ostane, preveri se v drugem letu
      // Vtipkan datum potrdi izhod iz polja ali Enter, izbiro v koledarju takoj
      if (el === dIn) {
        el.addEventListener('keydown', function (e) { if (e.key === 'Enter' && el._dat && el._dat.tip) { potrdi(k, true); vsiOsvezi(); } });   // nedotaknjen datum: Enter na gumbu koledarja ga le odpre
        el.addEventListener('blur', function () { if (el === document.activeElement || !el._dat || !el._dat.tip) return; potrdi(k); vsiOsvezi(); });
      }
      // Predlagana številka, prepisana s papirja: vrednost je enaka, zato brskalnik spremembe ne javi
      if (el === sIn) {
        let pisano = false;
        const vpisana = function () { if (pisano) { pisano = false; potrdi(k); vsiOsvezi(); } };
        el.addEventListener('input', function (e) { pisano = e.isTrusted; });
        el.addEventListener('change', function () { pisano = false; });
        el.addEventListener('keydown', function (e) { if (e.key === 'Enter') vpisana(); });
        el.addEventListener('blur', function () { if (el !== document.activeElement) vpisana(); });
      }
      el.addEventListener('change', function () { if (!(el === dIn && el._dat && !el._dat.koncano && el._dat.zTipko)) potrdi(k); vsiOsvezi(); });
      kosi.push(k);
    };

    box._glavaOk = false;
    pBox.classList.add('ur-zaklep');
    try { pBox.inert = true; } catch (_) {}
    if (dodaj) dodaj.disabled = true;

    kos(oIn, 'Stranka', function () { const o = oIn.options[oIn.selectedIndex]; return o ? o.textContent : ''; });
    kos(dIn, 'Datum', function () { return dIn.value === dnes ? datum(dIn.value) + ' · danes' : datum(dIn.value); });
    kos(sIn, 'Št.', function () { return sIn.value + (lIn && lIn.value ? '/' + lIn.value : ''); });
    if (!kosi.length) { vrata.remove(); odkleni(); }
  }
  function opombePolja(n) {
    return '<div class="ur-opomba"><label class="ur-f"><span>Opomba na spremnem listu</span><textarea class="ur-opomba-txt" data-opomba-stranka rows="2" maxlength="600">' + escape_(n.opomba_stranka || '') + '</textarea></label>' +
      '<label class="ur-f"><span>Interna opomba</span><textarea class="ur-opomba-txt" data-opomba-interno rows="2" maxlength="600">' + escape_(n.opomba_evidenca || '') + '</textarea></label></div>';
  }
  async function urediList(box, sveze, moje) {
    oknoZapomni(box, true);
    const n = box._note, glava = x => JSON.stringify([x.org_id, x.number, x.doc_date, x.transport, x.opomba_stranka, x.opomba_evidenca, Date.parse(x.popravljeno_at) || 0]), prej = glava(n);
    // popravek izhaja iz zadnjega stanja v bazi: shranjene postavke bi prepisale, kar je medtem popravila tablica ali sodelavec
    const branje = sveze ? null : svezListi([box._id]).then(po => ({ list: po[box._id] }), e => ({ napaka: e }));
    const st = razcleniStevilko(n.number);
    const dnes = n.doc_date || danes10();
    const orgOpt = strankeOpc(n.org_id);
    box.innerHTML = `<div class="ur-form">
      <label class="ur-f"><span>Stranka</span><select data-org>${orgOpt}</select></label>
      <div class="ur-grid nl-2">
        <label class="ur-f"><span>Št.</span><input type="number" data-seq value="${st.seq}"></label>
        <label class="ur-f" hidden><span>Leto</span><input type="number" data-leto value="${st.leto}"></label>
        <label class="ur-f"><span>Datum</span><input type="date" data-datum value="${escape_(dnes)}"></label>
      </div>
      <p class="nl-izdal">Izdal: <b>${escape_(n.issued_name || '—')}</b></p>
      <div class="ur-f"><span>Vrsta prevoza</span>${segPrevoz(n.transport)}</div>
      <p class="ur-pod">Postavke</p>
      <div data-postavke>${NALAGANJE}</div>
      <button type="button" class="ur-add" data-dodaj hidden>${IKO_T_PLUS}Dodaj postavko</button>
      ${opombePolja(n)}
      <div class="u-acts nl-akc"><div class="nl-sum"><b data-sum-kos>0 kosov</b><output class="ur-kg-auto" data-teza-auto></output></div><button type="button" class="ur-save" data-shrani disabled>Shrani</button><button type="button" data-preklici>Prekliči</button><p class="u-sub ur-msg" data-msg></p></div></div>`;
    const pBox = box.querySelector('[data-postavke]');
    const vnos = postavkeVnos(box);
    box.querySelector('[data-dodaj]').addEventListener('click', () => { vnos.dodaj(); setTimeout(() => { const g = box.querySelector('.ur-post:last-child .cs-trigger'); if (g) g.click(); }, 0); });
    box.querySelector('[data-preklici]').addEventListener('click', () => oknoKoncaj(() => risiListDetajl(box)));
    box.querySelector('[data-shrani]').addEventListener('click', () => shraniList(box));
    wireSeg(box);
    letoIzDatuma(box);   // vrat s kljukicami tu ni — polja so bila zahtevana že ob nastanku lista
    const polja = () => [...box.querySelectorAll('[data-org],[data-seq],[data-leto],[data-datum],[data-opomba-stranka],[data-opomba-interno]')];
    const glavaZdaj = () => polja().map(e => e.value).concat(beriPrevoz(box)), glavaPrej = glavaZdaj(), spremenjena = () => glavaZdaj().map((v, i) => v === glavaPrej[i] ? null : v);
    box.querySelector('[data-seq]').addEventListener('change', () => stevilkaProsta(box, n.id));
    if (moje) {   // list je medtem popravil sodelavec: njegovo stanje, na njem pa to, kar je v obrazcu že spremenjeno
      polja().forEach((e, i) => { if (i && moje[i] != null) { e.value = moje[i]; e.dispatchEvent(new Event(e.matches('select,[data-datum]') ? 'change' : 'input', { bubbles: true })); } });
      if (moje[6]) box.querySelector('[data-tv="' + moje[6] + '"]').click();
    }
    if (!await nalozArtSez(box) || !pBox.isConnected) return;   // vmes druga stranka (njeni artikli se že nalagajo) ali preklic
    if (box._artsNapaka) { toast(box._artsNapaka); risiListDetajl(box); return; }   // brez artiklov bi postavke izgubile povezavo
    if (branje) {
      const b = await branje;
      if (!pBox.isConnected) return;
      if (b.napaka) { toast(napakaBesedilo(b.napaka)); risiListDetajl(box); return; }
      if (!b.list) { listIzbrisan(_okno); return; }
      box._note = b.list.note; box._items = b.list.items;
      if (glava(box._note) !== prej) { urediList(box, true, spremenjena()); return; }
    }
    pBox.innerHTML = '';
    (box._items || []).forEach(p => vnos.dodaj(p, p.kosov));
    if (!pBox.children.length) vnos.dodaj();
    vnos.osvezi();
    box.querySelector('[data-dodaj]').hidden = false; box.querySelector('[data-shrani]').disabled = false;
    oknoZapomni(box);
    if (moje && moje[0] != null) { const s = box.querySelector('[data-org]'); s.value = moje[0]; s.dispatchEvent(new Event('change', { bubbles: true })); }   // druga stranka: njeni artikli šele po postavkah
    if (spremenjena().some(v => v != null) && _okno && _okno.vsebina === box) _okno.odtis = '';   // spremenjena, še preden so prišle postavke
  }

  // Kaj se je spremenilo: enak zapis kot v aplikaciji na tablici (opisiSpremembe v aplikacija/app.js)
  function opisPopravka(n, stare, z, nove, prejOpomba) {
    const kos = m => { const o = {}; (m || []).forEach(p => { o[p.naziv] = (o[p.naziv] || 0) + (Number(p.kosov) || 0); }); return o; }, a = kos(stare), b = kos(nove), d = [], st = z.doc_seq + '/' + z.doc_year;
    if (n.org_id !== z.org_id) d.push((ORGIME[n.org_id] || 'Brez stranke') + '→' + (ORGIME[z.org_id] || ''));
    if (n.number !== st) d.push('št. ' + n.number + '→' + st);
    if (n.doc_date !== z.doc_date) d.push(datum(n.doc_date) + '→' + datum(z.doc_date));
    Object.keys(Object.assign({}, a, b)).forEach(k => { const x = a[k] || 0, y = b[k] || 0; if (x !== y) d.push(!x ? '+' + k + ' ' + y : !y ? '−' + k + ' (' + x + ')' : k + ' ' + x + '→' + y); });
    if (Number(n.weight_kg || 0) !== Number(z.weight_kg || 0)) d.push('teža ' + tezaFmt(n.weight_kg || 0) + '→' + tezaFmt(z.weight_kg || 0));
    if ((n.transport === 'izredni') !== (z.transport === 'izredni')) d.push('prevoz ' + (n.transport === 'izredni' ? 'izredni→redni' : 'redni→izredni'));
    if ((n.opomba_stranka || '') !== (z.opomba_stranka || '') || (z.opomba_evidenca != null && z.opomba_evidenca !== (n.opomba_evidenca || ''))) d.push('opomba posodobljena');
    return d.join(', ');
  }
  async function shraniList(box) {
    const q = s => box.querySelector(s);
    const msg = q('[data-msg]'), gumb = q('[data-shrani]');
    if (gumb.disabled) return;
    const dNi = datumNapaka(q('[data-datum]'), LIST_NAPREJ);   // najprej: z letnico se zamenja tudi številka
    const org_id = q('[data-org]').value;
    const seq = parseInt(q('[data-seq]').value, 10);
    const leto = parseInt(q('[data-leto]').value, 10);
    const doc_date = q('[data-datum]').value;
    const _kgEl = q('[data-teza-auto]');
    const _kgAuto = _kgEl && _kgEl.dataset.kg !== '' && _kgEl.dataset.kg != null ? Number(_kgEl.dataset.kg) : null;
    if (!org_id) { napakaObr(msg, 'Izberi stranko.', q('[data-org]')); return; }
    if (!seq || !leto) { napakaObr(msg, 'Vpiši številko.', q('[data-seq]')); return; }
    if (dNi) { napakaObr(msg, dNi, q('[data-datum]')); return; }
    const { post: postavke, napaka } = beriPostavke([...box.querySelectorAll('.ur-post')]);
    if (napaka) { napakaObr(msg, 'Izberi artikel.', napaka.querySelector('[data-pn]')); return; }
    if (!postavke.length) { napakaObr(msg, 'Vpiši količino vsaj pri enem artiklu.', q('.ur-post [data-pk]')); return; }
    const id = box._id;
    if (_okno && _okno.vsebina === box && !oknoNeshranjeno(_okno) && !STAR_SET.has(id)) { risiListDetajl(box); return; }   // nič spremenjenega: list ni popravljen
    napakaObr(msg, ''); msg.textContent = 'Shranjujem …';
    gumb.disabled = true; gumb.classList.add('nalaga');
    try {
      const rows = await postavkeVrstice(org_id, postavke);
      const zapis = {
        org_id, doc_seq: seq, doc_year: leto, doc_date,
        weight_kg: _kgAuto,
        transport: beriPrevoz(box),
        opomba_stranka: q('[data-opomba-stranka]').value.trim() || null,
        popravil: JAZIME || 'osebje',
        popravljeno_at: new Date().toISOString()
      };
      const interna = q('[data-opomba-interno]');   // le spremenjena (prazna jo izbriše): sicer bi prepisala opombo, ki jo je medtem dodal kdo drug
      if (interna.value.trim() !== interna.defaultValue.trim()) zapis.opomba_evidenca = interna.value.trim();
      // list in postavke v eni transakciji (65_shrani_list.sql); _osnova = popravek, iz katerega smo začeli
      let pred = box._note || {}, predPost = box._items, r, opis, dnevnik;
      const poskusi = box._poskusi = (box._poskusi || []).concat([zapis.popravljeno_at]);
      for (;;) {
        const nov = opisPopravka(pred, predPost, zapis, postavke), prej = String(pred.popravki || '');
        const naZacetku = pred === box._note, vpis = datum(danes10()) + ' · ' + zapis.popravil + ': ' + (nov || (STAR_SET.has(id) ? 'artikli povezani' : 'vrstni red postavk'));
        opis = nov || opis; dnevnik = nov || naZacetku ? (prej ? prej + '\n' : '') + vpis : prej || null;
        r = await sb.rpc('app_shrani_list', { p_id: id, p_tudi_potrjen: true, p_postavke: rows, p_list: Object.assign({ _osnova: pred.popravljeno_at || null }, zapis, { popravki: dnevnik }) });
        if (!r.error || r.error.hint !== 'spremenjen') break;
        const s = (await svezListi([id]))[id]; if (!s) { r = { error: { hint: 'izbrisan' } }; break; }
        // odgovor prejšnjega poskusa se je izgubil: list je spremenil ta obrazec, zato ne vpraša
        const nas = poskusi.some(x => Date.parse(x) === Date.parse(s.note.popravljeno_at));
        if (!nas && !await potrdiModal({ naslov: 'List je medtem spremenjen', sporocilo: [s.note.popravil, s.note.popravljeno_at ? datumcas(s.note.popravljeno_at) : ''].filter(Boolean).join(' · '), potrdi: 'Shrani moje', preklici: 'Nazaj' })) { msg.textContent = ''; return; }
        pred = Object.assign({}, s.note); predPost = s.items;
      }
      if (r.error && r.error.hint === 'izbrisan') { naloziListe().then(listiZnova, function () {}); throw new Error('Spremni list je medtem izbrisan.'); }
      if (r.error) throw r.error;
      pozabiPostavke(id);   // sicer ponovni prikaz pokaže stare postavke
      if (rows.every(x => x.article_id)) STAR_SET.delete(id);   // popravljen »Star zapis« se lahko takoj potrdi
      logDodaj('Arhiv', 'Urejeno', 'Spremni list ' + seq + '/' + leto + (opis ? ' · ' + opis : ''));
      toast('Spremni list je shranjen');
      if (_okno && _okno.vsebina === box) _okno.odtis = null;   // shranjeno: ob osvežitvi seznama se okno sme zapreti
      // Okno shranjeno pokaže takoj, cel seznam pride za njim: kar bi kdo še vpisal v že shranjen obrazec, bi se izgubilo.
      const l = LISTI.find(x => x.id === id), int = zapis.opomba_evidenca;
      if (l) {
        Object.assign(l, { org_id, doc_date, number: seq + '/' + leto, total_pieces: rows.reduce((v, x) => v + (x.pieces || 0), 0), weight_kg: _kgAuto, transport: zapis.transport, opomba_stranka: zapis.opomba_stranka, popravil: zapis.popravil, popravljeno_at: zapis.popravljeno_at, popravki: dnevnik },
          int === undefined ? {} : { opomba_evidenca: int || null, opomba_avtor: int ? zapis.popravil : null, opomba_at: int ? zapis.popravljeno_at : null });
        _POST_CACHE[id] = rows.map(x => ({ naziv: x.article_name, kosov: x.pieces, artId: x.article_id }));
        listiZnova(); pokaziList(id);
        naloziListe().then(function () { zivNarisi(); }).catch(function () {});   // pozneje: ne prekine dela, ohrani drsenje
      } else { await naloziListe(); listiZnova(); pokaziList(id); }
    } catch (e) {
      const zasedena = e && (e.code === '23505' || /duplicate|unique/i.test(e.message || ''));
      napakaObr(msg, zasedena ? stevilkaZasedena(seq, leto) : napakaBesedilo(e), zasedena ? q('[data-seq]') : null);
    } finally { gumb.disabled = false; gumb.classList.remove('nalaga'); }
  }

  /* ══════════ DOKUMENTI (predogled, tisk, PDF) — en slog za vse ══════════
     Vzor je spremni list (enak izgled kot v aplikaciji na tablici). Logotip je povsod ISTI
     kot v portalu (.wordmark): Playfair Display 700, razmik -0,03 em, »Smart« #0d1f17,
     »Clean« #1a6644 — v HTML kot besedilo v pisavi iz fonts/, v PDF kot vektorsko besedilo
     v isti pisavi (pdfgen.js). Nikoli slika ali nadomestna pisava. Logotip je na dokumentu
     ENKRAT, na vrhu. */
  var DOK_BIZ = ['BSMART d.o.o.', 'Škalska cesta 6, 3210 Slovenske Konjice', '+386 41 209 676', '+386 68 693 988', 'blanka.kovacic1@gmail.com'];
  // Absolutni naslovi pisav: delujejo tudi v tiskalnem oknu brez osnovnega naslova.
  function _dokPis(ime) { return new URL('fonts/' + ime, location.href).href; }
  var _DOK_LAT = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
  var _DOK_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
  function dokCss() {
    // font-display:block — dokument nikoli ne pokaže (ali natisne) nadomestne pisave.
    return "@font-face{font-family:'Archivo';font-style:normal;font-weight:100 900;font-display:block;src:url('" + _dokPis('archivo-latin-wght-normal.woff2') + "') format('woff2');unicode-range:" + _DOK_LAT + "}" +
      "@font-face{font-family:'Archivo';font-style:normal;font-weight:100 900;font-display:block;src:url('" + _dokPis('archivo-latin-ext-wght-normal.woff2') + "') format('woff2');unicode-range:" + _DOK_EXT + "}" +
      "@font-face{font-family:'Playfair Display';font-style:normal;font-weight:700;font-display:block;src:url('" + _dokPis('playfair-display-latin-700-normal.woff2') + "') format('woff2');unicode-range:" + _DOK_LAT + "}" +
      "@font-face{font-family:'Playfair Display';font-style:normal;font-weight:700;font-display:block;src:url('" + _dokPis('playfair-display-latin-ext-700-normal.woff2') + "') format('woff2');unicode-range:" + _DOK_EXT + "}" +
      `@page{size:A4;margin:0}
      *{box-sizing:border-box}
      html{background:#e9edeb}
      body{margin:0;background:#e9edeb;color:#0a0a0a;font-family:'Archivo',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
      .a4{position:relative;padding:12mm 12mm 14mm;color:#0a0a0a;background:#fff;min-height:297mm;break-after:page}
      .a4:last-child{break-after:auto}
      .a4+.a4{margin-top:14px}
      @media print{html,body{background:#fff}.a4{width:210mm;min-height:0;padding-bottom:0}.a4+.a4{margin-top:0}tr,.sc-tot,.sc-note{break-inside:avoid}}
      .sc-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:18px;padding-bottom:14px;border-bottom:1.5px solid #0a0a0a}
      .sc-wm{font-family:'Playfair Display',serif;font-weight:700;letter-spacing:-.03em;line-height:.9;font-size:32px;color:#0d1f17;white-space:nowrap}
      .sc-wm span{color:#1a6644}
      .sc-biz{font-size:9px;line-height:1.6;text-align:right;color:#666;white-space:nowrap;font-weight:500}
      .sc-box{border:1px solid #dcdcdc;border-radius:9px;padding:10px 14px;margin-bottom:10px}
      .sc-num{font-size:13px;font-weight:700;display:flex;justify-content:space-between;align-items:baseline;gap:12px}
      .sc-num b{font-variant-numeric:tabular-nums;letter-spacing:.01em}
      .sc-num .sc-obd{font-size:11px;font-weight:500;color:#666;font-variant-numeric:tabular-nums}
      .sc-client{display:flex;justify-content:space-between;gap:14px}
      .sc-client .cl{min-width:0;font-size:11px;line-height:14px;color:#666}
      .sc-client .sc-oz,.sc-sign{font-size:10px;line-height:12px;color:#666}
      .sc-client .cname{margin-top:3px;font-size:13px;line-height:16px;font-weight:700;color:#0a0a0a}
      .sc-client .sc-addr{margin-top:3px}
      .sc-client .sc-dates{margin-top:8px}
      .sc-sign{flex:0 0 72mm;min-height:19mm;border-left:1px solid #dcdcdc;padding-left:14px}
      table.sc-table{width:100%;border-collapse:collapse;font-size:10px;margin-top:4px}
      table.sc-table th{color:#0a0a0a;font-weight:700;font-size:10px;line-height:12px;padding:0 8px 7px;text-align:center;border-bottom:1.5px solid #0a0a0a}
      table.sc-table th.l{text-align:left}
      table.sc-table th.r,table.sc-table td.r{text-align:right}
      table.sc-table td{border-bottom:1px solid #ececec;padding:5px 8px;height:15px;font-variant-numeric:tabular-nums}
      table.sc-table td.an{color:#0a0a0a;font-weight:600;text-align:left}
      table.sc-table td.qty{font-weight:700;color:#0a0a0a}
      table.sc-table td.b{font-weight:700}
      table.sc-table tfoot td{border-top:1.5px solid #0a0a0a;border-bottom:none;font-weight:700;padding-top:8px}
      table.sc-list{margin-top:18px;font-size:12px}
      table.sc-list th{font-size:11px}
      table.sc-list td.qty{text-align:right;width:auto;white-space:nowrap}
      table.sc-list tr.sk td,table.sc-list tr.sk2 td{border-bottom:none;font-weight:700}
      table.sc-list tr.sk td{border-top:2px solid #0a0a0a;padding-top:8px}
      table.sc-list tr.sk2 td{padding-top:2px}
      .sc-nad{margin-bottom:10px;font-size:11px;line-height:1.2;font-weight:600;color:#666}
      .sc-nad+table.sc-table{margin-top:0}
      .sc-note{margin-top:10px;padding:8px 12px;border:1px solid #ddd;border-radius:8px;font-size:12px;white-space:pre-wrap}
      .sc-tot{margin:12px 0 0 auto;width:55%;font-size:11px}
      .sc-tot div{display:flex;justify-content:space-between;gap:12px;padding:5px 8px;border-bottom:1px solid #ececec}
      .sc-tot div span{color:#666}
      .sc-tot div b{font-variant-numeric:tabular-nums}
      .sc-tot .bruto{border-top:1.5px solid #0a0a0a;border-bottom:none;margin-top:-1px;padding-top:8px;font-size:13px}
      .sc-tot .bruto span{color:#0a0a0a;font-weight:700}
      .sc-pozor{margin-top:10px;font-size:10px;color:#8a5a00}
      table.ur-tbl{table-layout:fixed;margin-top:6px}
      table.ur-tbl th:nth-child(1){width:24%}
      table.ur-tbl th:nth-child(2),table.ur-tbl th:nth-child(3){width:17%}
      table.ur-tbl td{height:7.2mm;padding:0 8px;border:1px solid #cfcfcf;border-top:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      table.ur-tbl td.ur-dan{font-weight:600;white-space:nowrap}
      table.ur-tbl tr.sob td.ur-dan{color:#666}
      table.ur-tbl tr.praz td{background:#f6f6f6}
      .ur-praz{margin-left:6px;font-size:8.5px;font-weight:600;color:#8a5a00}`;
  }
  function dokGlavaHtml() {
    return '<div class="sc-head"><div class="sc-wm">Smart<span>Clean</span></div><div class="sc-biz">' + DOK_BIZ.map(escape_).join('<br>') + '</div></div>';
  }
  // telo: en list ali seznam listov — vsak list A4 ima glavo z logotipom enkrat, na vrhu.
  function dokHtml(naslov, telo) {
    var listi = Array.isArray(telo) ? telo : [telo];
    return '<!DOCTYPE html><html lang="sl"><head><meta charset="utf-8"><title>' + escape_(naslov) + '</title><style>' + dokCss() + '</style></head><body>' +
      listi.map(function (t) { return '<div class="a4">' + dokGlavaHtml() + t + '</div>'; }).join('') + '</body></html>';
  }
  // Strani dokumenta: kar ne gre na list A4, se nadaljuje na naslednjem, z glavo tabele; zadnji dve vrstici ostaneta pri vsoti (isto v PDF: dpdfTabela).
  function dokStrani(doc) {
    var MM = 96 / 25.4, novih = 0;
    var prelomi = function (list) {
      var o = list.getBoundingClientRect(), tab = list.querySelector('table.sc-table');
      if (!tab || o.height <= 297 * MM + 1) return null;
      var vr = [].slice.call(tab.tBodies[0].rows), vsot = vr.filter(function (r) { return /^sk/.test(r.className); }).length;
      var k = vr.findIndex(function (r) { return r.getBoundingClientRect().bottom > o.top + 283 * MM; });
      k = Math.min(k < 0 ? vr.length : k, vr.length - vsot - 2); if (k < 1) return null;
      var nov = doc.createElement('div'), nad = doc.createElement('div'), t = tab.cloneNode(false), telo = doc.createElement('tbody');
      nov.className = 'a4'; nad.className = 'sc-nad'; nad.textContent = (tab.dataset.nad || doc.title) + ' — nadaljevanje';
      vr.slice(k).forEach(function (r) { telo.appendChild(r); });
      t.appendChild(tab.tHead.cloneNode(true)); t.appendChild(telo); if (tab.tFoot) t.appendChild(tab.tFoot);
      nov.appendChild(nad); nov.appendChild(t); while (tab.nextSibling) nov.appendChild(tab.nextSibling);
      list.parentNode.insertBefore(nov, list.nextSibling); novih++;
      return nov;
    };
    [].slice.call(doc.querySelectorAll('.a4')).forEach(function (list) { while (list) list = prelomi(list); });
    return novih;
  }
  // Okvir naročnika: oznaka, ime, podatki; desno (neobvezno) prostor za podpis (isto v PDF: dpdfNarocnik)
  function dokNarocnik(naziv, vrstice, spodaj, podpis, oznaka) {
    return '<div class="sc-box sc-client"><div class="cl"><div class="sc-oz">' + (oznaka || 'Naročnik storitve') + '</div><div class="cname">' + escape_(naziv) + '</div>' +
      vrstice.filter(Boolean).map(function (v) { return '<div class="sc-addr">' + escape_(v) + '</div>'; }).join('') + (spodaj ? '<div class="sc-dates">' + spodaj + '</div>' : '') + '</div>' +
      (podpis ? '<div class="sc-sign">Podpis</div>' : '') + '</div>';
  }
  function sklonListov(n) { var m = n % 100; return stevilo(n) + '\u00a0' + (m === 1 ? 'spremni list' : m === 2 ? 'spremna lista' : (m === 3 || m === 4) ? 'spremni listi' : 'spremnih listov'); }
  function sklonArtiklov(n) { var m = n % 100; return stevilo(n) + '\u00a0' + (m === 1 ? 'artikel' : m === 2 ? 'artikla' : (m === 3 || m === 4) ? 'artikli' : 'artiklov'); }
  function sklonStrank(n) { var m = n % 100; return stevilo(n) + '\u00a0' + (m === 1 ? 'stranka' : m === 2 ? 'stranki' : (m === 3 || m === 4) ? 'stranke' : 'strank'); }
  function sklonPostavk(n) { var m = n % 100; return stevilo(n) + '\u00a0' + (m === 1 ? 'postavka' : m === 2 ? 'postavki' : (m === 3 || m === 4) ? 'postavke' : 'postavk'); }
  function sklonDni(n) { var m = n % 100; return stevilo(n) + '\u00a0' + (m === 1 ? 'dan' : m === 2 ? 'dneva' : (m === 3 || m === 4) ? 'dnevi' : 'dni'); }
  function sklonSlik(n) { var m = n % 100; return stevilo(n) + '\u00a0' + (m === 1 ? 'slika' : m === 2 ? 'sliki' : (m === 3 || m === 4) ? 'slike' : 'slik'); }
  function sklonKosov(n) { var m = n % 100; return stevilo(n) + '\u00a0' + (m === 1 ? 'kos' : m === 2 ? 'kosa' : (m === 3 || m === 4) ? 'kosi' : 'kosov'); }
  // »1 redni prevoz«, »2 redna prevoza«, »3 redni prevozi«, »5 rednih prevozov« (vrsta: 'redni' / 'izredni').
  function sklonPrevoz(n, vrsta) {
    var m = n % 100;
    var pr = m === 1 ? vrsta : m === 2 ? vrsta.replace(/i$/, 'a') : (m === 3 || m === 4) ? vrsta : vrsta.replace(/i$/, 'ih');
    return stevilo(n) + '\u00a0' + pr + ' ' + (m === 1 ? 'prevoz' : m === 2 ? 'prevoza' : (m === 3 || m === 4) ? 'prevozi' : 'prevozov');
  }
  function fakPrevozi(g) { return sklonPrevoz(g.redni || 0, 'redni') + (g.izredni ? ' · ' + sklonPrevoz(g.izredni, 'izredni') : ''); }

  // ── PDF v istem slogu: izris je v spremni-pdf.js (ena koda s aplikacijo za spremne liste) ──
  // Konstante ostanejo tudi tu (graditelji faktur, ur in evidence kg); pomočniki se povežejo,
  // ko zagotoviPdf() naloži pdfgen.js in spremni-pdf.js — vsak graditelj ga pokliče najprej.
  var PT = 0.75;
  var DPDF = { M: 34.02, SP: 39.69, INK: [10 / 255, 10 / 255, 10 / 255], SIVA: [102 / 255, 102 / 255, 102 / 255], SIVA2: [107 / 255, 114 / 255, 128 / 255],
    CRTA: [236 / 255, 236 / 255, 236 / 255], OKVIR: [220 / 255, 220 / 255, 220 / 255], OKVIR2: [221 / 255, 221 / 255, 221 / 255],
    POZOR: [138 / 255, 90 / 255, 0] };
  var DPDF_VRSTA = 26 * PT;
  var dpdfOsnova, dpdfGlava, dpdfOkvir, dpdfVrstice, dpdfTabGlava, dpdfTabVrsta, dpdfTabela, dpdfNadaljevanje, dpdfNovaStran, dpdfProstor, dpdfNarocnik;
  function pdfPovezi() {
    var P = window.SpremniPdf; P.BIZ = DOK_BIZ;
    dpdfOsnova = P.dpdfOsnova; dpdfGlava = P.dpdfGlava; dpdfOkvir = P.dpdfOkvir; dpdfVrstice = P.dpdfVrstice;
    dpdfTabGlava = P.dpdfTabGlava; dpdfTabVrsta = P.dpdfTabVrsta; dpdfTabela = P.dpdfTabela; dpdfNadaljevanje = P.dpdfNadaljevanje;
    dpdfNovaStran = P.dpdfNovaStran; dpdfProstor = P.dpdfProstor; dpdfNarocnik = P.dpdfNarocnik;
  }

  function spremniDocHtml(box) {
    return dokHtml('Spremni list ' + ((box._note || {}).number || ''), spremniTeloHtml(box));
  }
  // Teža na natisnjenem listu: le osebje (lastnik: stranke v portalu ne vidijo kilaže in cen)
  function spremniKg(n) { return OSEBJE && Number(n.weight_kg) > 0 ? tezaFmt(n.weight_kg) : ''; }
  // Vsebina enega spremnega lista (brez ovoja dokumenta) — za en list ali več izbranih v enem tisku.
  function spremniTeloHtml(box) {
    const n = box._note || {};
    const items = box._items || [];
    const org = ORGVSE[n.org_id] || {};
    const naziv = org.legal_name || org.name || ORGIME[n.org_id] || '—';
    const nazivSek = (org.legal_name && org.name && org.name !== org.legal_name) ? org.name : '';
    const rows = items.length
      ? items.map(p => `<tr><td class="an">${escape_(p.naziv)}</td><td class="qty">${stevilo(p.kosov)}</td></tr>`).join('')
      : '<tr><td class="an" colspan="2" style="color:var(--mid)">Ni postavk</td></tr>';
    const izdal = n.issued_name ? ` &nbsp;·&nbsp; Izdal: ${escape_(n.issued_name)}` : '';
    const prevozP = ` &nbsp;·&nbsp; ${n.transport === 'izredni' ? 'Izredni prevoz' : 'Redni prevoz'}`;
    const sk = (items.length ? `<tr class="sk"><td class="an">Skupaj</td><td class="qty">${stevilo(items.reduce((v, p) => v + (p.kosov || 0), 0))}</td></tr>` : '') +
      (spremniKg(n) ? `<tr class="${items.length ? 'sk2' : 'sk'}"><td class="an">Teža perila</td><td class="qty">${spremniKg(n)}</td></tr>` : '');
    // Na spremni list se tiska SAMO opomba za stranko (interna opomba ostane le v portalu) — enako kot v spletni aplikaciji.
    const opombaP = n.opomba_stranka ? `<div class="sc-note"><b>Opomba:</b> ${escape_(n.opomba_stranka)}</div>` : '';
    return `<div class="sc-box sc-num"><span>Št. spremnega lista: <b>${escape_(n.number || '—')}</b></span></div>
      ${dokNarocnik(naziv, [nazivSek, org.address], `Oddaja: ${datum(n.doc_date)}${izdal}${prevozP}`, true)}
      <table class="sc-table sc-list" data-nad="${escape_('Spremni list ' + (n.number || ''))}"><thead><tr><th class="l">Naziv artikla</th><th class="r">Kosov</th></tr></thead><tbody>${rows}${sk}</tbody></table>
      ${opombaP}`;
  }
  function natisniList(box) {
    predogledDokument({ naslov: 'Spremni list ' + escape_((box._note || {}).number || ''), docHtml: spremniDocHtml(box), pdf: function () { return spremniPdfDownload(box); } });
  }

  function segPrevoz(val) {
    const v = val === 'izredni' ? 'izredni' : 'redni';
    return `<div class="seg seg-prevoz" data-transport>
      <button type="button" class="seg-b${v === 'redni' ? ' on' : ''}" data-tv="redni">Redni</button>
      <button type="button" class="seg-b${v === 'izredni' ? ' on' : ''}" data-tv="izredni">Izredni prevoz</button>
    </div>`;
  }
  function wireSeg(box) {
    const seg = box.querySelector('[data-transport]');
    if (!seg) return;
    seg.querySelectorAll('.seg-b').forEach(b => b.addEventListener('click', () => {
      seg.querySelectorAll('.seg-b').forEach(x => x.classList.remove('on'));
      b.classList.add('on'); gumbStanje(seg);
    }));
    gumbStanje(seg);
  }
  function beriPrevoz(box) {
    const on = box.querySelector('[data-transport] .seg-b.on');
    return on && on.dataset.tv === 'izredni' ? 'izredni' : 'redni';
  }

  // samodejni izračun teže iz artiklov: Σ(teža na kos × kosov); teža živi na ceniku (cena_sifra)
  function vsotaKgPostavk(box) {
    var kg = 0, ima = false;
    box.querySelectorAll('.ur-post').forEach(function (r) {
      var sel = r.querySelector('[data-pn]'); var opt = sel && sel.selectedOptions && sel.selectedOptions[0];
      var kos = kosovIz(r.querySelector('[data-pk]').value);
      var t = (opt && opt.dataset.teza !== '' && opt.dataset.teza != null) ? parseFloat(opt.dataset.teza) : null;
      if (t != null && !isNaN(t)) { kg += t * kos; ima = true; }
    });
    return { kg: kg, ima: ima };
  }
  function osveziKgPrikaz(box) {
    var sk = box.querySelector('[data-sum-kos]');
    if (sk) { var n = 0; box.querySelectorAll('[data-pk]').forEach(function (i) { n += kosovIz(i.value); }); sk.textContent = sklonKosov(n); }
    var el = box.querySelector('[data-teza-auto]'); if (!el) return;
    var r = vsotaKgPostavk(box);
    el.textContent = r.ima ? tezaFmt(r.kg) : '';
    el.dataset.kg = r.ima ? String(Math.round(r.kg * 1000) / 1000) : '';
  }
  // Nov spremni list se odpre v OKNU, ki zraste iz gumba »+ Nov spremni list«.
  // Po shranjevanju se okno skrči v kartico novega lista, ob preklicu nazaj v gumb.
  // ×, Esc ali klik na ozadje okno le zaprejo — vpisano ostane in se ob ponovnem
  // odprtju pokaže (nenameren klik ob okno ne izbriše vnosa).
  function novListOkno(box, vir) {
    const gumb = vir || $('arhivNovBtn');
    oknoOdpri(gumb, box, () => gumb, {
      glava: () => { const h = document.createElement('h3'); h.className = 'sec-h'; h.textContent = box.querySelector('.nl-pregled') ? 'Predogled spremnega lista' : 'Nov spremni list'; return h; },
      varuj: 'Shrani spremni list?',
      obZaprtju: () => { osnKoncaj(box); box.innerHTML = ''; box.style.minHeight = ''; }   // + vedno začne s praznim obrazcem
    });
  }
  function novListZapri(box) {
    if (_okno && _okno.vsebina === box) oknoZapri();
    else { box.innerHTML = ''; box.classList.remove('show'); }
  }
  // ── Osnutek novega lista ── Telefon stran v ozadju lahko ugasne in jo ob vrnitvi naloži znova. Dokler je obrazec odprt, je vpisano na napravi.
  // Zaprt obrazec osnutek izbriše; obnovi se le, če je izginila stran. Obrazec, odprt v drugem zavihku, drži ključavnico.
  // Vsak uporabnik ima svoj osnutek; obrazec prepiše in izbriše le svojega (id), nedokončan list torej počaka, da pride na vrsto.
  var OSN_MS = 14 * 864e5, _osnT = 0, _osnMoj = false, _osnSpusti = null, _osnZapuscam = 0, _osnVarno = false;
  function osnKljuc() { return 'sc-nov-list-' + JAZ; }
  function osnBeri() { try { return JSON.parse(localStorage.getItem(osnKljuc()) || 'null'); } catch (e) { return null; } }
  function osnBrisi(id) { var o = osnBeri(); if (o && o.id === id) try { localStorage.removeItem(osnKljuc()); } catch (e) {} }
  function osnZacni(box) {
    box._osn = true; _osnMoj = !(navigator.locks && navigator.locks.request);
    if (!_osnMoj) navigator.locks.request(osnKljuc(), { ifAvailable: true }, function (l) { _osnMoj = !!l; return l && box._osn ? new Promise(function (ok) { _osnSpusti = ok; }) : null; }).catch(function () { _osnMoj = true; });
    if (box._osnVezan) return; box._osnVezan = true;
    ['input', 'change', 'click'].forEach(function (d) { box.addEventListener(d, function () { _osnZapuscam = 0; clearTimeout(_osnT); _osnT = setTimeout(osnShrani, 250); }); });
  }
  function osnKoncaj(box) {
    if (!box._osn) return; box._osn = false; clearTimeout(_osnT);
    if (_osnMoj) osnBrisi(box._legacy);
    if (_osnSpusti) { _osnSpusti(); _osnSpusti = null; }
  }
  function osnShrani() {
    clearTimeout(_osnT);
    var box = _okno && _okno.vsebina; if (!box || !box._osn || !_osnMoj || _okno.zapiram) return;
    try {
      var prej = osnBeri(); if (prej && prej.id !== box._legacy) return;
      if (!oknoNeshranjeno(_okno)) { osnBrisi(box._legacy); return; }
      var v = function (s) { var e = box.querySelector(s); return e ? e.value : ''; };
      localStorage.setItem(osnKljuc(), JSON.stringify({ t: Date.now(), id: box._legacy, org: v('[data-org]'), seq: v('[data-seq]'), auto: v('[data-seq]') === box._prosta, leto: +v('[data-leto]'), datum: v('[data-datum]'),
        glava: box._glavaOk !== false, prevoz: beriPrevoz(box), os: v('[data-opomba-stranka]'), oi: v('[data-opomba-interno]'), post: _postavkeNovega(box).post }));
    } catch (e) {}
  }
  async function osnNajdi() {   // nedokončan list, ki ga je treba obnoviti, sicer null
    var o = osnBeri(); if (!o || !OSEBJE || !sme('arhiv', 'w')) return null;
    if (!(Date.now() - o.t < OSN_MS)) { osnBrisi(o.id); return null; }
    try { if (navigator.locks && (await navigator.locks.query()).held.some(function (l) { return l.name === osnKljuc(); })) return null; } catch (e) {}   // obrazec je odprt v drugem zavihku
    var r = await sb.from('delivery_notes').select('id').eq('legacy_id', o.id).limit(1);
    if (!r.error && r.data && r.data.length) { osnBrisi(o.id); return null; }   // list je že ustvarjen, izgubil se je le odgovor
    return o;
  }
  async function osnObnovi() {
    var zasedeno = function () { return !!(_okno || document.querySelector('.sc-modal-back')) && !!setTimeout(osnObnovi, 1000); };
    if (!osnBeri() || zasedeno()) return;
    var o = await osnNajdi(); if (!o || zasedeno()) return;
    novList(!$('sec-domov').classList.contains('hidden') ? $('domovNovBtn') : null, null, o);
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) osnShrani(); });
  window.addEventListener('pagehide', function () { if (_osnZapuscam && _okno && _okno.vsebina._osn) osnKoncaj(_okno.vsebina); else osnShrani(); });   // brskalnik je vprašal in uporabnik je stran zapustil: vpisano je zavrgel
  let _novListNalog = 0;
  // pred = manjkajoča številka (leto, stevilka, prej_datum): obrazec z njo in z datumom prejšnjega lista; osn = nedokončan list (osnObnovi)
  async function novList(vir, pred, osn) {
    const box = $('novListBox');
    if (!box || _okno) return;
    // okno se odpre takoj z nalagalnim trakom; obrazec se pokaže, ko je pripravljen
    box.innerHTML = NALAGANJE; box.style.minHeight = 'min(60vh, 520px)';
    novListOkno(box, vir);
    oknoZapomni(box, true);
    const nalog = ++_novListNalog, zaprto = () => nalog !== _novListNalog || !_okno || _okno.vsebina !== box;
    if (!pred && !osn) { osn = await osnNajdi(); if (zaprto()) return; }   // + tik po ponovnem nalaganju strani
    const letos = pred ? pred.leto : osn ? osn.leto : slo().getFullYear();
    const [prosta] = await Promise.all([pred ? pred.stevilka : osn && !osn.auto ? osn.seq : prostaStevilka(letos), naloziOrge()]);   // tudi stranke, dodane medtem
    if (zaprto()) return;
    const dnes = danes10();   // lokalni datum (UTC bi med 0. in 2. uro vrnil včeraj)
    const orgOpt = '<option value="">Izberi stranko</option>' + strankeOpc();
    box.innerHTML = `<div class="ur-form">
      <label class="ur-f"><span>Stranka</span><select data-org>${orgOpt}</select></label>
      <div class="ur-grid nl-2">
        <label class="ur-f"><span>Št.</span><input type="number" data-seq value="${prosta}"></label>
        <label class="ur-f" hidden><span>Leto</span><input type="number" data-leto value="${letos}"></label>
        <label class="ur-f"><span>Datum</span><input type="date" data-datum value="${(pred && pred.prej_datum) || (osn && osn.datum) || dnes}"></label>
      </div>
      <p class="nl-izdal">Izdal: <b>${escape_(JAZIME || '—')}</b><input type="hidden" data-izdal value="${escape_(JAZIME || '')}"></p>
      <div class="ur-f"><span>Vrsta prevoza</span>${segPrevoz('redni')}</div>
      <p class="ur-pod">Postavke</p>
      <div data-postavke></div>
      <button type="button" class="ur-add" data-dodaj>${IKO_T_PLUS}Dodaj postavko zunaj seznama</button>
      ${opombePolja({})}
      <div class="u-acts nl-akc"><div class="nl-sum"><b data-sum-kos>0 kosov</b><output class="ur-kg-auto" data-teza-auto></output></div><button type="button" class="ur-save" data-shrani>Naprej</button><button type="button" data-preklici>Prekliči</button><p class="u-sub ur-msg" data-msg></p></div></div>`;
    box._legacy = osn ? osn.id : 'portal-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);   // en obrazec = en list, tudi ob ponovnem shranjevanju po izpadu povezave
    box._prosta = pred || (osn && !osn.auto) ? '' : String(prosta); box.querySelector('[data-seq]').addEventListener('samodejno', e => { box._prosta = e.target.value; });
    if (osn) box.querySelector('[data-org]').value = osn.org;
    const obrazec = box.querySelector('.ur-form');
    await nalozArtSez(box);
    if (zaprto()) return;
    const vnos = postavkeVnos(box, true);
    vnos.premade();
    box.querySelector('[data-dodaj]').addEventListener('click', () => { vnos.dodaj(); setTimeout(() => { const g = box.querySelector('.ur-post:last-child .cs-trigger'); if (g) g.click(); }, 0); });
    box.querySelector('[data-preklici]').addEventListener('click', () => oknoKoncaj(() => novListZapri(box)));
    box.querySelector('[data-shrani]').addEventListener('click', () => shraniNovList(box));
    wireSeg(box);
    if (osn) {
      osn.post.forEach(p => {
        const r = [...box.querySelectorAll('.ur-post')].find(x => { const o = x.querySelector('[data-pn]').selectedOptions[0]; return o && o.value && (p.artId ? o.dataset.aid === p.artId : o.value === p.naziv) && !kosovIz(x.querySelector('[data-pk]').value); });
        if (r) { const k = r.querySelector('[data-pk]'); k.value = p.kosov; k.dispatchEvent(new Event('input')); } else vnos.dodaj({ id: p.artId, name: p.naziv, sifra: p.sifra }, p.kosov);
      });
      box.querySelector('[data-opomba-stranka]').value = osn.os; box.querySelector('[data-opomba-interno]').value = osn.oi;
      if (osn.prevoz === 'izredni') box.querySelector('[data-tv="izredni"]').click();
    }
    if (osn && osn.glava && String(prosta) === osn.seq) { box._glavaOk = true; letoIzDatuma(box); } else vnosVrata(box);
    box.style.minHeight = '';
    if (!manjGibanja() && obrazec.animate) obrazec.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: 'ease' });   // obrazec namesto nalagalnega traku: brez preskoka
    oknoZapomni(box);
    osnZacni(box);
    if (osn) { _okno.odtis = ''; toast('Nedokončan spremni list je obnovljen'); }   // vpisano še ni shranjeno: zapiranje vpraša
  }

  // Vrstni red vnosa (nov spremni list): vrstica dobi zaporedno številko, ko ji prvič vpišeš količino;
  // če količino pobrišeš, jo izgubi. Predogled in shranjeni list sta v tem vrstnem redu.
  function _vnosRed(box, row) {
    var v = kosovIz((row.querySelector('[data-pk]') || {}).value);
    if (v > 0) { if (!row.dataset.vnos) row.dataset.vnos = String(box._vnosSt = (box._vnosSt || 0) + 1); }
    else delete row.dataset.vnos;
  }
  function _postavkeNovega(box) {
    const vrste = [...box.querySelectorAll('.ur-post')].map((r, i) => ({ r, i, v: parseInt(r.dataset.vnos, 10) || Infinity }));
    vrste.sort((a, b) => a.v - b.v || a.i - b.i);
    return beriPostavke(vrste.map(x => x.r));
  }
  // Pregled pred shranjevanjem je pravi spremni list na papirju (ista koda kot tisk), da se očitno loči od obrazca.
  // Nazaj vrne v obrazec (vse ostane), Ustvari shrani in zapre okno.
  var NL_PAPIR_CSS = ":host{display:block}" +
    ".a4{min-height:auto;aspect-ratio:210/297;padding:34px 36px 40px;font-family:'Archivo',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}" +
    ".sc-num{font-size:15px}.sc-client .cl{font-size:12px;line-height:16px}.sc-client .sc-oz,.sc-sign{font-size:11px;line-height:14px}.sc-client .cname{font-size:15px;line-height:19px}" +
    "table.sc-list{font-size:13px}table.sc-list th{font-size:12px;white-space:nowrap}table.sc-table td{height:auto;padding:8px}.sc-note{font-size:13px}" +
    "@media(max-width:560px){.a4{padding:20px 16px 24px}.sc-wm{font-size:26px}.sc-biz{font-size:8px}.sc-head{gap:10px;margin-bottom:14px}.sc-wm{flex:none}.sc-biz{white-space:normal;min-width:0}.sc-box{padding:9px 11px}.sc-sign{flex-basis:32%;min-height:0;padding-left:10px}}";
  function nlPregled(box, d) {
    var obr = box.querySelector('.ur-form'); if (!obr) return;
    var star = box.querySelector('.nl-pregled'); if (star) star.remove();
    var pv = document.createElement('div'); pv.className = 'nl-pregled';
    var kos = d.postavke.reduce(function (s2, p) { return s2 + p.kosov; }, 0);
    pv.innerHTML = '<div class="nl-miza"><div class="nl-papir"></div></div>' +
      (d.opInterno ? '<div class="ur-f nl-interna"><span>Interna opomba</span><div class="nl-pv nl-pv-txt">' + escape_(d.opInterno) + '</div></div>' : '') +
      '<div class="u-acts nl-akc"><button type="button" class="ur-save" data-pv-ustvari>Ustvari<span class="nl-dolgo"> spremni list</span></button><button type="button" data-pv-nazaj>Nazaj</button><p class="u-sub ur-msg" data-msg></p></div>';
    var list = { _note: { number: d.seq + '/' + d.leto, org_id: d.org_id, doc_date: d.doc_date, issued_name: d.izdal, weight_kg: d.kg, transport: d.prevoz, opomba_stranka: d.opStranka || null }, _items: d.postavke };
    pv.querySelector('.nl-papir').attachShadow({ mode: 'open' }).innerHTML = '<style>' + dokCss() + NL_PAPIR_CSS + '</style><div class="a4">' + dokGlavaHtml() + spremniTeloHtml(list) + '</div>';   // CSS dokumenta velja le za papir
    obr.hidden = true; box.appendChild(pv); oknoGlava();
    var t0 = Date.now();   // drugi dotik dvojnega pritiska na Naprej ne sme shraniti brez pregleda
    pv.querySelector('[data-pv-nazaj]').addEventListener('click', function () { if (!this.disabled) nlObrazec(box); });
    pv.querySelector('[data-pv-ustvari]').addEventListener('click', function () { if (Date.now() - t0 >= 400) shraniNovList(box, true); });
    nlNaVrh(box);
    // Enter na tipkovnici; na dotik ne, ker Safari ob fokusu iz kode okoli gumba izriše debel obroč
    if (matchMedia('(hover:hover)').matches) setTimeout(function () { try { pv.querySelector('[data-pv-ustvari]').focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  function nlObrazec(box) { var pv = box.querySelector('.nl-pregled'); if (pv) pv.remove(); var obr = box.querySelector('.ur-form'); if (obr) obr.hidden = false; oknoGlava(); nlNaVrh(box); }
  function nlNaVrh(box) { var t = box.closest('.okno-telo'); if (t) t.scrollTop = 0; }
  async function shraniNovList(box, potrjeno) {
    const q = s => box.querySelector(s);
    const pv = potrjeno ? q('.nl-pregled') : null;
    const msg = (pv && pv.querySelector('[data-msg]')) || q('.ur-form [data-msg]') || q('[data-msg]');
    const dNi = datumNapaka(q('[data-datum]'), LIST_NAPREJ);   // najprej: z letnico se zamenja tudi številka
    const org_id = q('[data-org]').value;
    const seq = parseInt(q('[data-seq]').value, 10);
    const leto = parseInt(q('[data-leto]').value, 10);
    const doc_date = q('[data-datum]').value;
    const _kgEl = q('[data-teza-auto]');
    const _kgAuto = _kgEl && _kgEl.dataset.kg !== '' && _kgEl.dataset.kg != null ? Number(_kgEl.dataset.kg) : null;
    const izdal = q('[data-izdal]').value.trim() || (JAZIME || null);
    const opStranka = q('[data-opomba-stranka]') ? q('[data-opomba-stranka]').value.trim() : '';
    const opInterno = q('[data-opomba-interno]') ? q('[data-opomba-interno]').value.trim() : '';
    if (!org_id) { napakaObr(msg, 'Izberi stranko.', q('[data-org]')); return; }
    if (!seq || !leto) { napakaObr(msg, 'Vpiši številko.', q('[data-seq]')); return; }
    if (dNi) { napakaObr(msg, dNi, q('[data-datum]')); return; }
    if (box._glavaOk === false) { napakaObr(msg, 'Potrdi stranko, datum in številko.', q('.ur-dv')); return; }
    const { post: postavke, napaka } = _postavkeNovega(box);
    if (napaka) { napakaObr(msg, 'Izberi artikel.', napaka.querySelector('[data-pn]')); return; }
    if (!postavke.length) { napakaObr(msg, 'Vpiši količino vsaj pri enem artiklu.', q('.ur-post [data-pk]')); return; }
    napakaObr(msg, '');
    if (!potrjeno) {   // najprej predogled lista, shrani šele Ustvari v predogledu
      nlPregled(box, { org_id, seq, leto, doc_date, izdal, prevoz: beriPrevoz(box), postavke, opStranka, opInterno, kg: _kgAuto, kgTxt: _kgEl ? _kgEl.textContent.trim() : '' });
      return;
    }
    const gUst = pv && pv.querySelector('[data-pv-ustvari]'), gNaz = pv && pv.querySelector('[data-pv-nazaj]');
    if (gUst) { if (gUst.disabled) return; gUst.disabled = true; gUst.classList.add('nalaga'); }   // dvojni klik ne ustvari dveh listov
    if (gNaz) gNaz.disabled = true;   // med shranjevanjem ostane pregled (sicer bi se napaka izpisala v odstranjen pregled)
    msg.textContent = 'Ustvarjam …';
    const okno = _okno;
    try {
      const rows = await postavkeVrstice(org_id, postavke);
      // list in postavke v eni transakciji (65_shrani_list.sql)
      const { data: novId, error } = await sb.rpc('app_shrani_list', { p_id: null, p_postavke: rows, p_list: {
        org_id, doc_seq: seq, doc_year: leto, doc_date,
        weight_kg: _kgAuto,
        transport: beriPrevoz(box),
        issued_name: izdal, source: 'portal',
        opomba_stranka: opStranka || null,
        opomba_evidenca: opInterno || null,
        legacy_id: box._legacy
      } });
      if (error && !/legacy/i.test(error.message || '') && (error.code === '23505' || /doc_seq_aktivni|duplicate key/i.test(error.message || ''))) {
        // številko je medtem dobil drug list (tablica, drug zavihek) — predlagaj naslednjo prosto, potrdi jo uporabnik
        let prosta = seq + 1;
        try { const r = await sb.rpc('app_prosta_stevilka', { p_leto: leto }); if (r && typeof r.data === 'number') prosta = Math.max(prosta, r.data); } catch (e) {}
        nlObrazec(box);   // številka se spremeni: nazaj v obrazec, kjer jo potrdiš
        const vSeq = q('[data-seq]'); vSeq.value = prosta;
        vSeq.dispatchEvent(new Event('input', { bubbles: true })); vSeq.dispatchEvent(new Event('change', { bubbles: true }));
        q('.ur-form [data-msg]').textContent = 'Številka ' + seq + '/' + leto + ' je medtem zasedena. Predlagana je ' + prosta + '/' + leto + '.';
        return;
      }
      if (error) throw error;
      const nova = { id: novId };
      logDodaj('Arhiv', 'Dodano', 'Spremni list ' + seq + '/' + leto + ' · ' + (ORGIME[org_id] || ''));
      const _zaTisk = { _note: { id: novId, number: seq + '/' + leto, org_id, doc_date, issued_name: izdal, weight_kg: _kgAuto, transport: beriPrevoz(box), opomba_stranka: opStranka || null },
        _items: postavke.map(p => ({ naziv: p.naziv, kosov: p.kosov })) };
      toast('Spremni list ' + seq + '/' + leto + ' je ustvarjen', { besedilo: 'Natisni', ob: () => natisniList(_zaTisk) });
      osnKoncaj(box); if (_okno && _okno.vsebina === box) _okno.odtis = null;   // shranjeno: okno se sme zapreti, tudi če se seznam še nalaga
      await naloziListe();
      const nid = nova && nova.id;
      ARH_PRIKAZI_ID = nid ? String(nid) : null;   // seznam na strani z novim listom (lastnik, 2026-11-19: »vedno scrolla do tja, kjer je bil ustvarjen«)
      risiArhiv();
      if (_okno && _okno !== okno && _okno.vsebina === box) {   // medtem je odprt že naslednji nov list
        if (!$('sec-domov').classList.contains('hidden')) risiPregled();
      } else if (_okno && _okno.vsebina === box) {
        // Okno se zapre (iz + izgine, iz kartice se skrči vanjo), nato se stran vedno pomakne do novega lista in ga poudari.
        const najdiNov = () => nid ? document.querySelector('#arhivList .a-row[data-id="' + String(nid).replace(/"/g, '\\"') + '"]') : null;
        if (najdiNov() && !$('sec-arhiv').classList.contains('hidden')) {
          _okno.najdi = najdiNov; _okno.id = String(nid);
          const prej = _okno.obZaprtju;
          _okno.obZaprtju = function (k) { prej(k); pokaziList(nid); };
        }
        novListZapri(box);
        if (!$('sec-domov').classList.contains('hidden')) risiPregled();   // ustvarjeno z Domova: ostane na Domovu
      } else {
        box.innerHTML = ''; box.classList.remove('show');
        pokaziList(nid);
      }
    } catch (e) {
      const zasedena = e && (e.code === '23505' || /duplicate|unique/i.test(e.message || ''));
      napakaObr(msg, zasedena ? stevilkaZasedena(seq, leto) : napakaBesedilo(e), zasedena ? q('[data-seq]') : null);
      if (gUst) { gUst.disabled = false; gUst.classList.remove('nalaga'); }   // v pregledu: poskusi znova ali Nazaj
      if (gNaz) gNaz.disabled = false;
    }
  }


  /* ══════════ FAKTURE (osnova za račun) ══════════ */
  let FAK_ZADNJI = null;
  function fakDatumOK(od, doo) { return od && doo && od <= doo; }
  function risiFakture() {
    strankeFilter('fakOrg');
    const od = $('fakOd'), doo = $('fakDo'), pr = _fakDefault(), stari = risiFakture._privzeto;
    if (!od.value || (stari && od.value === stari.od && doo.value === stari.doo)) { od.value = pr.od; doo.value = pr.doo; }   // nespremenjeno obdobje gre z dnevom naprej
    risiFakture._privzeto = pr;
    if (!risiFakture._wired) {
      $('fakBtn').addEventListener('click', () => { nalozifakture(); _fakObdToggle(); });
      var _fox = $('fakObdX'); if (_fox) _fox.addEventListener('click', function () { var d = _fakDefault(); if ($('fakOd')) $('fakOd').value = d.od; if ($('fakDo')) $('fakDo').value = d.doo; nalozifakture(); _fakObdToggle(); });
      // Sprememba obdobja (ali stranke) mora TAKOJ osvežiti rezultate.
      // Prej se je osvežilo šele na »Prikaži«: na zaslonu so ostale kartice
      // prejšnjega obdobja, FAK_ZADNJI pa je držal staro obdobje — gumb
      // »Natisni osnovo za račun« je zato tiskal številke prejšnjega obdobja,
      // čeprav sta polji kazali novo. Dve različni obdobji sta dali isto vsoto.
      var _fakT = null;
      function _fakOsveziKmalu() {
        _fakObdToggle();
        clearTimeout(_fakT);
        _fakT = setTimeout(function () {
          var o = $('fakOd'), d = $('fakDo');
          if (o && d && /^20\d\d/.test(o.value) && /^20\d\d/.test(d.value)) nalozifakture();   // med tipkanjem letnice so vmesne vrednosti (0002 …)
        }, 250);
      }
      ['fakOd', 'fakDo'].forEach(function (i) { if ($(i)) datumVnos($(i), function (v, konec) { if (!v && konec) { v = _fakDefault(); $(i).value = i === 'fakOd' ? v.od : v.doo; } _fakOsveziKmalu(); }); });
      if ($('fakOrg')) $('fakOrg').addEventListener('change', _fakOsveziKmalu);
      var _fx = $('fakXlsxBtn'); if (_fx) _fx.addEventListener('click', () => fakIzvozModal('xlsx'));
      var _fp = $('fakPdfBtn'); if (_fp) _fp.addEventListener('click', () => fakIzvozModal('pdf'));
      risiFakture._wired = true;
    }
    nalozifakture(true);
    _fakObdToggle();
  }
  // Privzeto obdobje Faktur = tekoči mesec (1. → danes). Gumb × ponastavi nanj.
  function _fakDefault() {
    var z = slo(), pad = function (n) { return String(n).padStart(2, '0'); };
    var iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
    // prvih 10 dni v mesecu se fakturira pretekli mesec → ta je privzet (prej vedno tekoči)
    if (z.getDate() <= 10) return { od: iso(new Date(z.getFullYear(), z.getMonth() - 1, 1)), doo: iso(new Date(z.getFullYear(), z.getMonth(), 0)) };
    return { od: iso(new Date(z.getFullYear(), z.getMonth(), 1)), doo: iso(z) };
  }
  function _fakObdToggle() {
    var x = $('fakObdX'); if (!x) return;
    var d = _fakDefault();
    var neDef = (($('fakOd') && $('fakOd').value) !== d.od) || (($('fakDo') && $('fakDo').value) !== d.doo);
    x.classList.toggle('hidden', !neDef);
  }
  // Zberi in izračunaj skupine po strankah za obdobje (orgIds: null/[] = vse, sicer seznam ID-jev).
  async function fakZberi(od, doo, orgIds) {
    // vedno sveže: cene se v živo ne osvežujejo, portal pa je lahko odprt več dni
    const cene = nalozicenik(true).then(c => { if (!c || !c.ok) throw (c && c.error) || new Error('Cenika ni bilo mogoče naložiti.'); return naloziArtMap(orgIds && orgIds.length === 1 ? orgIds[0] : null); });
    cene.catch(() => {});   // napako prebere await spodaj
    naloziClane(true).catch(() => {});   // hkrati s cenikom; naloziArtMap dobi isto branje
    const razl = naloziKonflikte();
    // Naloži VSE spremne liste v obdobju (stranično), brez trde meje — da noben list/stranka ne izpade iz obračuna.
    const r = await deli('fak|' + od + '|' + doo + '|' + (orgIds && orgIds.length ? orgIds.slice().sort().join(',') : ''), () => vseVrstice(function (a, b) {
      let q = sb.from('delivery_notes')
        .select('id,number,doc_date,weight_kg,total_pieces,org_id,transport,potrjeno,delivery_note_items(article_name,article_id,pieces)')
        .is('deleted_at', null)
        .gte('doc_date', od).lte('doc_date', doo)
        .order('doc_date', { ascending: true }).order('id', { ascending: true }).range(a, b);
      if (orgIds && orgIds.length === 1) q = q.eq('org_id', orgIds[0]);
      else if (orgIds && orgIds.length) q = q.in('org_id', orgIds);
      return q;
    }));
    if (r.error) return { error: r.error };
    const notes = r.data || [];
    if (notes.some(n => n.org_id && !ORGVSE[n.org_id])) await naloziOrge();
    await razl;
    // cene: postavka → artikel stranke → šifra cenika (najprej po povezavi, sicer po imenu); brez cenika ni osnove za račun
    let artmap;
    try { artmap = await cene; } catch (e) { return { error: e }; }
    const poOrg = {};
    notes.forEach(n => {
      const oid = n.org_id || '—';
      const g = poOrg[oid] || (poOrg[oid] = { org_id: oid, listov: 0, kg: 0, kosov: 0, kosovPostavke: 0, redni: 0, izredni: 0, artikli: {} });
      g.listov++;
      if (jeZaPotrditev(n)) g.nepotrjenih = (g.nepotrjenih || 0) + 1;   // opozorilo na kartici
      if (KONFLIKTI.some(k => k.note_id === n.id)) g.razlicic = (g.razlicic || 0) + 1;
      if (n.transport === 'izredni') g.izredni++; else g.redni++;
      g.kg += parseFloat(n.weight_kg) || 0;
      g.kosov += n.total_pieces || 0;
      (n.delivery_note_items || []).forEach(it => {
        const ime = (it.article_name || '—').trim() || '—', z = artNaDan(artmap, it.article_id, oid, ime, n.doc_date);
        const cena = cenaZaArtikel(z.sifra, n.doc_date), kljuc = ime + '|' + cena;   // cena se je sredi obdobja spremenila: dve vrstici
        const a = g.artikli[kljuc] || (g.artikli[kljuc] = { nm: ime, q: 0, cena: cena, teza: 0 });
        a.q += it.pieces || 0;
        a.teza = z.teza == null || a.teza == null ? null : a.teza + z.teza * (it.pieces || 0);
        g.kosovPostavke += it.pieces || 0;
      });
    });
    const skupine = Object.values(poOrg).sort((a, b) => (ORGIME[a.org_id] || '').localeCompare(ORGIME[b.org_id] || '', 'sl', { sensitivity: 'base' }));
    const cenikOn = !!(CENIK && CENIK.length);
    skupine.forEach(g => {
      g.postavke = Object.values(g.artikli).map(a => {
        return { nm: a.nm, q: a.q, cena: a.cena, teza: a.teza != null ? Math.round(a.teza * 1000) / 1000 : null, znesek: a.cena != null ? Math.round(Math.round(a.cena * 100) * a.q) / 100 : null };
      }).sort((a, b) => a.nm.localeCompare(b.nm, 'sl', { sensitivity: 'base' }) || (a.cena || 0) - (b.cena || 0));
      g.cenikOn = cenikOn;
      // računamo v celih centih: lebdeča vejica je pol centa kdaj zaokrožila navzdol (5,75 € → DDV 1,26 namesto 1,27 €)
      const netoC = g.postavke.reduce((sm, p) => sm + Math.round((p.znesek || 0) * 100), 0), ddvC = Math.round(netoC * Math.round(DDV_STOPNJA * 100) / 100);
      g.neto = netoC / 100;
      g.ddv = ddvC / 100;
      g.bruto = (netoC + ddvC) / 100;
      g.brezCene = g.postavke.filter(p => !p.cena && p.q > 0).length;   // tudi cena 0 €: artikel je dan, a se ne zaračuna
      // »Skupaj kosov« bere delivery_notes.total_pieces, postavke pa so seštevek delivery_note_items.pieces:
      // če se razideta (star ali nepopoln zapis), je račun notranje neskladen in to povemo
      g.neskladje = (g.kosov || 0) - g.kosovPostavke;
    });
    return { skupine: skupine };
  }
  // tiho: ponovno odprtje zavihka — prejšnji izris ostane brez zatemnitve, isti podatki se ne izrišejo znova (sicer vse utripne)
  let _fakNalog = 0;
  async function nalozifakture(tiho) {
    const list = $('fakList'), nalog = ++_fakNalog;
    const od = $('fakOd').value, doo = $('fakDo').value, orgFilter = $('fakOrg').value;
    if (!fakDatumOK(od, doo)) { list.innerHTML = '<div class="panel"><p class="u-sub">Datum »od« mora biti pred datumom »do«.</p></div>'; list._html = ''; FAK_ZADNJI = null; return; }
    // FAK_ZADNJI takoj razveljavimo: dokler se novo obdobje ne naloži, ne sme
    // nihče natisniti podatkov prejšnjega.
    FAK_ZADNJI = null;
    pokaziNalaganje(list);
    // Stare kartice zatemni le, če nalaganje traja opazno dlje. Prej so bile ob vsakem
    // odprtju zavihka za trenutek na 45 % — videti zamegljene, tudi ko je bilo nalaganje hipno.
    const _zatemni = tiho ? 0 : setTimeout(function () { list.style.opacity = '.45'; }, 350);
    const res = await fakZberi(od, doo, orgFilter ? [orgFilter] : null);
    clearTimeout(_zatemni);
    if (nalog !== _fakNalog) return;   // obdobje je medtem spremenjeno: počasnejši stari odgovor ne sme prepisati novega
    list.style.opacity = '';
    if (res.error) { napakaZnova(list, res.error, function () { pokaziNalaganje(list); nalozifakture(); }); list._html = ''; return; }
    const skupine = res.skupine;
    FAK_ZADNJI = { od, doo, skupine };
    if (!skupine.length) { list.innerHTML = '<div class="empty"><h3>V tem obdobju ni spremnih listov</h3></div>'; list._html = ''; return; }
    const den = !!(skupine[0] && skupine[0].cenikOn);
    const html = fakSkupajHtml(skupine) + '<div class="str-stolpci fak-stolpci' + (den ? '' : ' brez-cen') + '"><span>' + sklonStrank(skupine.length) + '</span><span>Listi</span>' + (den ? '<span>Kosi</span>' : '') + '<span>Teža</span><span>' + (den ? 'Znesek z DDV' : 'Kosi') + '</span></div><div class="fak-grid' + (den ? '' : ' brez-cen') + '">' + skupine.map((g, gi) => fakKartica(g, gi, skupine.length < 2)).join('') + '</div>';
    if (list._html === html && list.querySelector('.fak-grid')) { oknoPoIzrisu(); return; }
    list.innerHTML = html; list._html = html;
    list.dataset.loaded = '1';
    list.querySelectorAll('[data-fakprint]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); natisniFakturo(b, b.dataset.fakprint, od, doo); }));
    // Klik kjerkoli na kartici (ne le na napisu): prej je poslušala samo notranja vrstica z besedilom,
    // zato robovi in prazen prostor kartice niso odprli okna.
    list.querySelectorAll('.fak-card').forEach(c => {
      c.addEventListener('click', e => { if (e.target.closest('.fak-body, button, a, input, select')) return; fakOdpri(c); });
      c.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === c) { e.preventDefault(); fakOdpri(c); } });
    });
    oknoPoIzrisu();
  }
  // Nad karticami: znesek vseh strank v obdobju in nepotrjeni listi (nepreverjen mesec ne sme biti videti kot zaključen)
  function fakNepotrjeniHtml(n, org) {
    return n ? '<button type="button" class="preg-status ps-warn ps-klik" data-faknep="' + escape_(String(org || '')) + '"><span class="ps-bes">' + nepotrjeniBesedilo(n) + '</span> <span class="ps-akc">Preglej</span></button>' : '';
  }
  function fakRazlicicHtml(n) { return n ? '<button type="button" class="preg-status ps-warn ps-klik" data-razlicice><span class="ps-bes">' + razlicicBesedilo(n) + '</span> <span class="ps-akc">Reši</span></button>' : ''; }
  function fakSkupajHtml(skupine) {
    if (skupine.length < 2) return '';
    const vsi = skupine.reduce((c, g) => c + Math.round((g.bruto || 0) * 100), 0) / 100, vsota = k => skupine.reduce((c, g) => c + (g[k] || 0), 0);
    return '<div class="fak-skupaj">' + (skupine[0].cenikOn ? '<p><span>Skupaj z DDV</span><b>' + cenaFmt(vsi) + '</b></p>' : '') + fakNepotrjeniHtml(vsota('nepotrjenih')) + fakRazlicicHtml(vsota('razlicic')) + '</div>';
  }
  // Osnova za račun se odpre v OKNU (prej se je kartica razprla v mreži).
  // Kartico iščemo po stranki: po novem izrisu ima ista zaporedna številka lahko drugo stranko.
  function fakNajdi(org) { return document.querySelector('#fakList .fak-card[data-org="' + String(org).replace(/"/g, '\\"') + '"]'); }
  function fakGlavaOkna(k) {
    var d = document.createElement('div');
    var h = k && k.querySelector('.fak-card-info h3'), p = k && k.querySelector('.fak-card-info .u-sub');
    // znesek je v nogi okna, nepotrjeni listi so opozorilo na vrhu vsebine
    var deli = (FAK_ZADNJI ? [obdobje(FAK_ZADNJI.od, FAK_ZADNJI.doo)] : [])
      .concat(p ? [].map.call(p.querySelectorAll('span'), function (x) { return x.textContent; }) : []).map(escape_);
    d.innerHTML = '<h3 class="sec-h">' + escape_(h ? h.textContent : '') + '</h3><div class="okno-glava-sub">' + deli.join(' · ') + '</div>';   // naše oznake (escape_ že uporabljen)
    return d;
  }
  function fakOdpri(card) {
    if (_okno || !card) return;
    var body = card.querySelector('.fak-body'); if (!body) return;
    var org = card.dataset.org;
    oknoOdpri(card, body, function () { return fakNajdi(org); }, {
      glava: fakGlavaOkna,
      osvezi: function (k) { return k.querySelector('.fak-body'); }
    });
  }
  function fakBrezCene(g) { return 'Znesek ne vsebuje artiklov brez cene: ' + stevilo(g.brezCene); }
  function fakNeskladje(g) { return 'Seštevek postavk je ' + stevilo(g.kosovPostavke) + ' kosov, spremni listi navajajo ' + stevilo(g.kosov); }
  // Enaka opozorila na kartici, pri tisku, v PDF-ju in Excelu. Opozorilo le na eni poti pomeni, da nekdo izvozi napačno vsoto, ne da bi vedel.
  function fakOpozorila(g, money) {
    var o = [];
    if (g.neskladje) o.push(fakNeskladje(g));
    if (money && g.brezCene) o.push(fakBrezCene(g));
    if (g.nepotrjenih) o.push(nepotrjeniBesedilo(g.nepotrjenih));
    if (g.razlicic) o.push(razlicicBesedilo(g.razlicic));
    return o;
  }
  function fakKartica(g, gi, sama) {   // sama = edina stranka v seznamu (brez skupnega zneska nad njim)
    const ime = ORGIME[g.org_id] || 'Brez stranke';
    const post = g.postavke;
    const money = !!g.cenikOn;
    const rows = post.length ? post.map(p =>
      `<div class="fak-line"><span class="fak-l-nm">${escape_(p.nm)}</span>` +
      (money ? `<span class="fak-l-c">${p.cena != null ? cenaFmt(p.cena) : '—'}</span>` : '') +
      `<b class="fak-l-q">${stevilo(p.q)}</b>` +
      `<span class="fak-l-t">${p.teza ? cenaFmt(p.teza).replace('€', 'kg') : ''}</span>` +
      (money ? `<b class="fak-l-z">${p.znesek != null ? cenaFmt(p.znesek) : '—'}</b>` : '') +
      `</div>`).join('') : '<div class="fak-line fak-line-empty"><span class="u-sub">Brez postavk</span></div>';
    const head = money
      ? `<div class="fak-head fak-head-m"><span>Artikel</span><span>Cena</span><span>Kosi</span><span>Teža</span><span>Znesek</span></div>`
      : `<div class="fak-head fak-head-nm"><span>Artikel</span><span>Količina</span><span>Teža</span></div>`;
    const denar = money ? `<div class="fak-tot">
            <div class="fak-tot-r"><span>Brez DDV</span><b>${cenaFmt(g.neto)}</b></div>
            <div class="fak-tot-r"><span>DDV (22 %)</span><b>${cenaFmt(g.ddv)}</b></div>
            <div class="fak-tot-r fak-tot-bruto"><span>Z DDV</span><b>${cenaFmt(g.bruto)}</b></div>
          </div>` : '';
    const opozorila = fakNepotrjeniHtml(g.nepotrjenih, g.org_id) + fakRazlicicHtml(g.razlicic) + (g.neskladje ? `<p class="fak-warn">${fakNeskladje(g)}</p>` : '') + (money && g.brezCene ? `<p class="fak-warn">${fakBrezCene(g)}</p>` : '');
    // Pod imenom: ena siva vrstica (listi · kosi · teža) in ENO glavno število z oznako — znesek z DDV
    // (brez cenika: kosi). Prej sta bili teža in znesek enako veliki drug ob drugem in brez oznake, »—« za manjkajočo težo.
    const enota = t => t.replace(/\s(.+)$/, '<i class="fak-enota">\u00a0$1</i>');   // v stolpcih enoto pove glava
    const meta = [['l', enota(sklonListov(g.listov).replace(/\sspremn\S+/, ''))]].concat(money ? [['k', enota(sklonKosov(g.kosov))]] : []).concat(g.kg ? [['t', tezaFmt(g.kg)]] : [])
      .concat(g.izredni ? [['p', sklonPrevoz(g.izredni, 'izredni').replace(/ prevoz\S*$/, '<i class="fak-prev">$&</i>')]] : []).map(t => '<span class="fm-' + t[0] + '">' + t[1] + '</span>').join('');   // ločila » · « nariše CSS (na začetku vrstice skrita)
    const nepotr = g.nepotrjenih ? stevilo(g.nepotrjenih) + ' ' + (n => n === 1 ? 'nepotrjen' : n === 2 ? 'nepotrjena' : n === 3 || n === 4 ? 'nepotrjeni' : 'nepotrjenih')(g.nepotrjenih % 100) : '';
    const posebej = (nepotr ? `<span class="fak-nepotr">${nepotr}</span>` : '') + (g.izredni ? `<span>${sklonPrevoz(g.izredni, 'izredni')}</span>` : '');
    const glavno = (money ? `<b>${cenaFmt(g.bruto)}</b>` : `<b>${enota(sklonKosov(g.kosov))}</b>`) + (nepotr ? ` <span class="fak-nepotr">${nepotr}</span>` : money && sama ? ' <span>z DDV</span>' : '');
    return `<div class="fak-card" data-org="${escape_(String(g.org_id || ''))}" style="${naslovnica(null, g.org_id)}" role="button" tabindex="0" aria-label="${escape_(ime)}, osnova za račun">
      <div class="fak-card-h" data-faktoggle="${gi}">
        <div class="fak-card-info"><h3>${escape_(ime)}</h3><p class="u-sub fak-meta">${meta}</p><p class="fak-op">${posebej}</p><p class="fak-noga">${glavno}</p></div>
        <span class="fak-chev" aria-hidden="true">›</span>
      </div>
      <div class="fak-body" id="fakbody${gi}">
        <div class="fak-inner">
          ${opozorila ? '<div class="fak-opoz">' + opozorila + '</div>' : ''}
          ${head}
          <div class="fak-lines${money ? ' fak-lines-m' : ' fak-lines-nm'}">${rows}</div>
          <div class="fak-body-acts">${denar}<button type="button" class="btn-mini fak-print" data-fakprint="${escape_(String(g.org_id || ''))}" title="Natisni osnovo za račun">${IKO_TISK}Osnova za račun</button></div>
        </div>
      </div>
    </div>`;
  }
  // Osnova za račun: vsaka stranka na svojem listu A4 (glava z logotipom enkrat, na vrhu lista).
  function fakSekcijaHtml(g, od, doo) {
    const org = ORGVSE[g.org_id] || {};
    const naziv = org.legal_name || org.name || ORGIME[g.org_id] || '—';
    const money = !!g.cenikOn;
    const post = g.postavke;
    const kolonc = money ? 4 : 2;
    const rows = post.length ? post.map(p => money
      ? `<tr><td class="an">${escape_(p.nm)}</td><td class="r">${p.cena != null ? cenaFmt(p.cena) : '—'}</td><td class="r b">${stevilo(p.q)}</td><td class="r b">${p.znesek != null ? cenaFmt(p.znesek) : '—'}</td></tr>`
      : `<tr><td class="an">${escape_(p.nm)}</td><td class="r b">${stevilo(p.q)}</td></tr>`).join('') : `<tr><td class="an" colspan="${kolonc}" style="color:var(--mid)">Ni postavk</td></tr>`;
    const tot = `<div><span>Skupaj kosov</span><b>${stevilo(g.kosov)}</b></div>${g.kg ? '<div><span>Skupaj teža perila</span><b>' + tezaFmt(g.kg) + '</b></div>' : ''}` +
      (money ? `<div><span>Skupaj brez DDV</span><b>${cenaFmt(g.neto)}</b></div><div><span>DDV (22 %)</span><b>${cenaFmt(g.ddv)}</b></div><div class="bruto"><span>Skupaj z DDV</span><b>${cenaFmt(g.bruto)}</b></div>` : '');
    return `<section>
      <div class="sc-box sc-num"><span>Osnova za račun</span><span class="sc-obd">${datum(od)} – ${datum(doo)}</span></div>
      ${dokNarocnik(naziv, [org.address, org.vat_id ? 'ID za DDV: ' + org.vat_id : ''], sklonListov(g.listov) + ' · ' + fakPrevozi(g))}
      <table class="sc-table" data-nad="${escape_('Osnova za račun · ' + (ORGIME[g.org_id] || naziv))}"><thead>${money
        ? '<tr><th class="l">Naziv artikla</th><th class="r">Cena/kos</th><th class="r">Količina</th><th class="r">Znesek</th></tr>'
        : '<tr><th class="l">Naziv artikla</th><th class="r">Količina (kos)</th></tr>'}</thead><tbody>${rows}</tbody></table>
      <div class="sc-tot">${tot}</div>
      ${fakOpozorila(g, money).map(t => `<div class="sc-pozor">${escape_(t)}</div>`).join('')}
    </section>`;
  }
  function fakDokumentHtml(skupine, od, doo, naslovDok) {
    return dokHtml(naslovDok || 'Osnova za račun', skupine.map(g => fakSekcijaHtml(g, od, doo)));
  }
  // Osnova za račun gre iz baze: kartica je lahko odprta že ves dan, list ali cena pa sta medtem popravljena
  async function natisniFakturo(gumb, org, od, doo) {
    if (gumb.disabled) return;
    gumb.disabled = true; gumb.classList.add('nalaga');
    let r; try { r = await fakZberi(od, doo, /^—?$/.test(org) ? null : [org]); } catch (e) { r = { error: e }; }
    gumb.disabled = false; gumb.classList.remove('nalaga');
    if (r.error) { toast(napakaBesedilo(r.error)); return; }
    if (_secZdaj === 'fakture' && FAK_ZADNJI && FAK_ZADNJI.od === od && FAK_ZADNJI.doo === doo) nalozifakture(true);   // kartica kaže isto kot dokument
    const g = r.skupine.find(x => String(x.org_id || '') === org);
    if (!g) { toast('V tem obdobju ni spremnih listov'); return; }
    predogledDokument({
      naslov: 'Osnova za račun · ' + (ORGIME[g.org_id] || ''),
      docHtml: fakDokumentHtml([g], od, doo, 'Osnova za račun'),
      pdf: function () { return fakPdfDownload([g], od, doo); }
    });
  }

  /* ══════════ PDF (pravi prenos, brez knjižnice — pdfgen.js) ══════════ */
  /* pdfgen.js se naloži ŠELE ob prvi uporabi (~80 kB manj ob vsakem zagonu).
     index.html ga namenoma ne nalaga — brez tega nalagalnika PDF ne deluje. */
  var _pdfP = null;
  function naloziSkript(pot) {
    return new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = pot; sc.onload = resolve;
      sc.onerror = function () { reject(new Error(pot + ' se ni naložil')); };
      document.head.appendChild(sc);
    });
  }
  function zagotoviPdf() {
    if (typeof PDFDoc !== 'undefined' && window.SpremniPdf) return Promise.resolve(true);
    if (_pdfP) return _pdfP;
    _pdfP = (typeof PDFDoc !== 'undefined' ? Promise.resolve() : naloziSkript('pdfgen.js'))
      .then(function () { return window.SpremniPdf ? null : naloziSkript('spremni-pdf.js'); })
      .then(function () {
        if (typeof PDFDoc === 'undefined' || !window.SpremniPdf) throw new Error('PDF modula nista na voljo');
        pdfPovezi(); return true;
      });
    _pdfP.catch(function () { _pdfP = null; });
    return _pdfP;
  }
  // PDF iz graditeljev (spremni listi, fakture, ure, kg) gre v prenos — razen ko ga predogled
  // zajame kot datoteko (pdfKotDatoteka) za meni Deli na iPhonu (tam window.print() ne deluje).
  var _pdfZajem = null;
  function pdfIzhod(doc, ime) {
    if (_pdfZajem) { var z = _pdfZajem; _pdfZajem = null; z(new File([doc.build()], ime, { type: 'application/pdf' })); return; }
    doc.save(ime);
  }
  function pdfKotDatoteka(gradi) {
    return new Promise(function (resolve, reject) {
      _pdfZajem = resolve;
      Promise.resolve().then(gradi).then(function () {
        if (_pdfZajem === resolve) { _pdfZajem = null; reject(new Error('PDF ni nastal')); }
      }, function (e) { if (_pdfZajem === resolve) _pdfZajem = null; reject(e); });
    });
  }
  async function pdfPripravljen() {
    try { await zagotoviPdf(); return true; }
    catch (e) { toast('PDF modula ni bilo mogoče naložiti. Preveri povezavo in poskusi znova.'); return false; }
  }
  // Okvir z naslovom dokumenta (.sc-box.sc-num): levo naslov, desno (neobvezno) obdobje.
  function dpdfNaslovOkvir(doc, y, levo, desno) {
    var h = 10 * PT * 2 + 13 * 1.2 * PT;
    dpdfOkvir(doc, y, h);
    var osn = dpdfOsnova(y + 10 * PT, 13 * PT, 13 * 1.2 * PT);
    doc.text(DPDF.M + 14 * PT, osn, levo, { size: 13 * PT, bold: true, color: DPDF.INK });
    if (desno) doc.text(doc.W - DPDF.M - 14 * PT, osn, desno, { size: 11 * PT, weight: 600, color: DPDF.SIVA, align: 'right' });
    return y + h + 10 * PT;
  }
  function dpdfSestevkiVisina(vrstice) {
    var h = 12 * PT;
    vrstice.forEach(function (v) { h += v.bruto ? .5 * PT + 8 * PT + 13 * 1.2 * PT + 5 * PT : 10 * PT + 11 * PT * 1.2 + 1 * PT; });
    return h;
  }
  // Seštevki (.sc-tot): desna polovica, vrstice z oznako in vrednostjo; zadnja (bruto) poudarjena.
  function dpdfSestevki(doc, y, vrstice) {
    var R = doc.W - DPDF.M, L = R - (doc.W - 2 * DPDF.M) * 0.55, fs = 11 * PT;
    y += 12 * PT;
    vrstice.forEach(function (v) {
      if (v.bruto) {
        y -= 1 * PT; doc.line(L, y + 0.56, R, y + 0.56, { width: 1.5 * PT, color: DPDF.INK }); y += 1.5 * PT;
        var o = dpdfOsnova(y + 8 * PT, 13 * PT, 13 * 1.2 * PT);
        doc.text(L + 8 * PT, o, v.l, { size: 13 * PT, bold: true, color: DPDF.INK });
        doc.text(R - 8 * PT, o, v.v, { size: 13 * PT, bold: true, align: 'right', color: DPDF.INK });
        y += 8 * PT + 13 * 1.2 * PT + 5 * PT;
      } else {
        var os = dpdfOsnova(y + 5 * PT, fs, fs * 1.2);
        doc.text(L + 8 * PT, os, v.l, { size: fs, color: DPDF.SIVA });
        doc.text(R - 8 * PT, os, v.v, { size: fs, bold: true, align: 'right', color: DPDF.INK });
        y += 10 * PT + fs * 1.2;
        doc.line(L, y + 0.37, R, y + 0.37, { width: 1 * PT, color: DPDF.CRTA }); y += 1 * PT;
      }
    });
    return y;
  }
  function dpdfOdstavek(doc, y, besedilo, o) {
    var M = DPDF.M, maxW = doc.W - 2 * M, fs = o.size || 10 * PT;
    dpdfVrstice(doc, besedilo, fs, maxW, o).forEach(function (vr) {
      if (!dpdfProstor(doc, y, fs * 1.4)) y = dpdfNovaStran(doc);
      doc.text(M, dpdfOsnova(y, fs, fs * 1.4), vr, { size: fs, color: o.color || DPDF.INK, weight: o.weight });
      y += fs * 1.4;
    });
    return y;
  }
  // Osnova za račun (fakture) → prava .pdf datoteka, isti slog kot predogled. Vsaka stranka
  // na svojem A4 z glavo (logotip enkrat, na vrhu); nadaljevanje iste stranke je brez glave.
  async function fakPdfDownload(skupine, od, doo) {
    if (!(await pdfPripravljen())) return;
    var doc = new PDFDoc();
    var M = DPDF.M, R = doc.W - M, y;
    skupine.forEach(function (g) {
      var money = !!g.cenikOn, post = g.postavke || [];
      doc.addPage(); y = dpdfGlava(doc);
      var org = ORGVSE[g.org_id] || {};
      var naziv = org.legal_name || org.name || ORGIME[g.org_id] || '—';
      y = dpdfNaslovOkvir(doc, y, 'Osnova za račun', datum(od) + ' – ' + datum(doo));
      var vr = [org.address, org.vat_id ? 'ID za DDV: ' + org.vat_id : ''].filter(Boolean).map(function (t) { return { t: t, razmik: 3 * PT }; });
      vr.push({ t: sklonListov(g.listov) + ' · ' + fakPrevozi(g), razmik: 8 * PT });
      y = dpdfNarocnik(doc, y, naziv, '', vr, false);
      var cZ = R - 8 * PT, cK = cZ - 92, cC = cK - 92;
      var st = money ? [{ t: 'Naziv artikla', x: M + 8 * PT }, { t: 'Cena/kos', x: cC, align: 'right' }, { t: 'Količina', x: cK, align: 'right' }, { t: 'Znesek', x: cZ, align: 'right' }]
        : [{ t: 'Naziv artikla', x: M + 8 * PT }, { t: 'Količina (kos)', x: cZ, align: 'right' }];
      var sk = [{ l: 'Skupaj kosov', v: stevilo(g.kosov) }].concat(g.kg ? [{ l: 'Skupaj teža perila', v: tezaFmt(g.kg) }] : []);
      if (money) sk.push({ l: 'Skupaj brez DDV', v: cenaFmt(g.neto) }, { l: 'DDV (22 %)', v: cenaFmt(g.ddv) }, { l: 'Skupaj z DDV', v: cenaFmt(g.bruto), bruto: true });
      var vrs = post.length ? post.map(function (p) {
        var cel = [{ t: p.nm, x: M + 8 * PT, w: 600 }];
        if (money) cel.push({ t: p.cena != null ? cenaFmt(p.cena) : '—', x: cC, align: 'right' }, { t: stevilo(p.q), x: cK, align: 'right', w: 700 }, { t: p.znesek != null ? cenaFmt(p.znesek) : '—', x: cZ, align: 'right', w: 700 });
        else cel.push({ t: stevilo(p.q), x: cZ, align: 'right', w: 700 });
        return cel;
      }) : [[{ t: 'Ni postavk', x: M + 8 * PT }]];
      y += 4 * PT; y = dpdfTabGlava(doc, y, st);
      var opoz = fakOpozorila(g, money), opV = opoz.reduce(function (h, t, i) { return h + (i ? 6 : 10) * PT + dpdfVrstice(doc, t, 10 * PT, R - M, { size: 10 * PT }).length * 14 * PT; }, 0);   // opozorila ostanejo pri seštevkih
      y = dpdfTabela(doc, y, st, vrs, dpdfSestevkiVisina(sk) + opV, 'Osnova za račun · ' + (ORGIME[g.org_id] || naziv));
      y = dpdfSestevki(doc, y, sk);
      opoz.forEach(function (t, i) { y += (i ? 6 : 10) * PT; y = dpdfOdstavek(doc, y, t, { size: 10 * PT, color: DPDF.POZOR }); });
    });
    pdfIzhod(doc, fakDatoteka(skupine, od, doo) + '.pdf');
  }
  // Spremni list → prava .pdf datoteka, isti slog kot predogled (in aplikacija na tablici).
  // En list ali seznam izbranih (Arhiv → Izberi): vsak se začne na svoji strani, ena datoteka.
  async function spremniPdfDownload(boxi) {
    if (!(await pdfPripravljen())) return;
    var seznam = Array.isArray(boxi) ? boxi : [boxi];
    var doc = new PDFDoc();
    seznam.forEach(function (box) { doc.addPage(); spremniPdfStran(doc, box); });
    var ime = function (b) { return String(((b && b._note) || {}).number || 'brez').replace(/[\/\\:]+/g, '-'); };   // »1664/2026« → 1664-2026 (poševnica ni dovoljena v imenu datoteke)
    pdfIzhod(doc, seznam.length === 1 ? 'spremni_list_' + ime(seznam[0]) + '.pdf' : 'spremni_listi_' + ime(seznam[0]) + '_do_' + ime(seznam[seznam.length - 1]) + '.pdf');
  }
  function spremniPdfStran(doc, box) {
    var n = box._note || {}, items = box._items || [];
    var org = ORGVSE[n.org_id] || {};
    window.SpremniPdf.stran(doc, {
      stevilka: n.number || '',
      naziv: org.legal_name || org.name || ORGIME[n.org_id] || '—',
      nazivSek: (org.legal_name && org.name && org.name !== org.legal_name) ? org.name : '',
      oddaja: 'Oddaja: ' + datum(n.doc_date) + (n.issued_name ? '  ·  Izdal: ' + n.issued_name : '') + '  ·  ' + (n.transport === 'izredni' ? 'Izredni prevoz' : 'Redni prevoz'),
      postavke: items.map(function (p) { return { naziv: p.naziv, kosov: stevilo(p.kosov) }; }),
      naslov: org.address || '',
      skupaj: items.length ? stevilo(items.reduce(function (v, p) { return v + (p.kosov || 0); }, 0)) : '',
      kg: spremniKg(n),
      opomba: n.opomba_stranka || '',   // tiska se SAMO opomba za stranko (interna ostane v portalu)
    });
  }

  /* ══════════ TISK V GLAVNEM OKNU (telefoni, tablice) ══════════
     Iz iframe-a natisne dokument pravilno le brskalnik na računalniku. Safari na iPhonu/iPadu in
     Chrome na Androidu natisneta portal za predogledom ali prazno stran. Zato je dokument, dokler
     je predogled odprt, tudi v skriti plasti #sc-tisk glavnega okna (shadow DOM — slog portala
     nanj ne vpliva). Pri tisku je vidna samo ta plast (portal.css → html.sc-tisk-on) — tudi ko
     tiskaš iz menija brskalnika (iPhone: Deli → Natisni, računalnik: ⌘P / Ctrl+P). */
  var _tisk = null;
  function jeMobilnaNaprava() {
    var ua = navigator.userAgent || '';
    return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);   // iPad se predstavi kot Mac
  }
  // iPhone / iPad, portal kot aplikacija na začetnem zaslonu: iOS tam window.print() prezre
  // (preverjeno v simulatorju iOS 27: ni dialoga, ni dogodka beforeprint — tudi takoj ob dotiku).
  function jeIos() { var ua = navigator.userAgent || ''; return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); }
  function jeIosSam() {
    return jeIos() && (navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches));
  }
  // Pozdrav na Domov (prej »Pozdravljen/a« — poševnica je delovala nedokončano)
  function pozdrav() { var h = new Date().getHours(); return h < 10 ? 'Dobro jutro' : h < 18 ? 'Dober dan' : 'Dober večer'; }
  function tiskNativni() { try { var C = window.Capacitor; return (C && C.Plugins && C.Plugins.PralnicaPrint) || null; } catch (e) { return null; } }
  function tiskPlastPostavi(docHtml) {
    tiskPlastOdstrani();
    try {
      var d = new DOMParser().parseFromString(docHtml || '', 'text/html');
      var css = Array.prototype.map.call(d.querySelectorAll('style'), function (s) { return s.textContent; }).join('\n');
      var glob = [];
      // @font-face in @page v shadow DOM ne delujeta → v glavni dokument.
      css = css.replace(/@font-face\s*\{[^}]*\}/g, function (m) { glob.push(m); return ''; })
        .replace(/@page\s*\{[^}]*\}/g, function (m) { glob.push(m); return ''; })
        // html / body dokumenta → ovoja v plasti
        .replace(/(^|[\s,{}>+~(])(html|body)(?=[\s,{.:#\[>+~)])/g, '$1.dok-$2');
      var slog = document.createElement('style'); slog.id = 'sc-tisk-slog'; slog.textContent = glob.join('\n');
      document.head.appendChild(slog);
      var host = document.createElement('div'); host.id = 'sc-tisk'; host.setAttribute('aria-hidden', 'true');
      host.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{all:initial;display:block}' + css + '</style><div class="dok-html"><div class="dok-body">' + d.body.innerHTML + '</div></div>';
      document.body.appendChild(host);
      document.documentElement.classList.add('sc-tisk-on');
      _tisk = { host: host, slog: slog };
    } catch (e) { tiskPlastOdstrani(); }
  }
  function tiskPlastOdstrani() {
    document.documentElement.classList.remove('sc-tisk-on');
    if (_tisk) { [_tisk.host, _tisk.slog].forEach(function (n) { if (n && n.parentNode) n.parentNode.removeChild(n); }); }
    _tisk = null;
  }
  // Pisave dokumenta (logotip!) morajo biti naložene pred tiskom — nikoli nadomestna pisava.
  function tiskPisave() {
    var f = document.fonts; if (!f || !f.load) return Promise.resolve();
    var t = 'SmartClean AaČčŠšŽž0123';
    try { if (f.check('400 12px Archivo', t) && f.check('700 12px Archivo', t) && f.check('700 32px "Playfair Display"', t)) return null; } catch (e) {}
    var vse = Promise.all([f.load('400 12px Archivo', t), f.load('700 12px Archivo', t), f.load('700 32px "Playfair Display"', t)]).then(function () { return f.ready; });
    return Promise.race([vse, new Promise(function (r) { setTimeout(r, 4000); })]).catch(function () {});
  }
  function tiskGlavno() {
    if (!_tisk) { toast('Tiskanje ni uspelo. Zapri predogled in poskusi znova.'); return; }
    var tiskaj = function () { try { window.print(); } catch (e) { toast('Tiskanje ni uspelo.'); } };
    var p = tiskPisave();
    if (!p) { tiskaj(); return; }   // pisave so že naložene: dialog takoj (prej 2–3 s čakanja)
    p.then(tiskaj);
  }

  /* ══════════ PREDOGLED DOKUMENTA (skupni pop-up: natisni / shrani) ══════════ */
  function predogledDokument(opt) {
    opt = opt || {};
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    var xlsxBtn = opt.xlsx ? '<button type="button" class="sc-modal-btn primary" data-xlsx title="Shrani kot Excel">' + IKO_PRENOS + 'Excel</button>' : '';
    var pdfBtn = opt.pdf ? '<button type="button" class="sc-modal-btn primary" data-pdf title="Shrani kot PDF">' + IKO_PRENOS + 'PDF</button>' : '';
    back.innerHTML = '<div class="sc-modal doc-modal" role="dialog" aria-modal="true">' +
      '<div class="doc-head"><h4></h4><button type="button" class="doc-x doc-pov hidden" aria-label="Povečaj" aria-pressed="false">' + IKO_POVECAJ + '</button><button type="button" class="doc-x" data-zapri aria-label="Zapri">' + IKO_ZAPRI + '</button></div>' +
      '<div class="doc-stage" tabindex="0" role="group" aria-label="Dokument"><div class="doc-scaler"><iframe class="doc-frame" title="Predogled" tabindex="-1"></iframe></div></div>' +
      '<div class="sc-modal-acts doc-acts"><button type="button" class="sc-modal-btn ghost doc-tisk" data-print title="Natisni" aria-label="Natisni">' + IKO_TISK + '</button>' + xlsxBtn + pdfBtn + '</div></div>';
    back.querySelector('h4').textContent = vezano(opt.naslov || 'Predogled');
    document.body.appendChild(back); _modalA11y(back); modalFokus(back, back.querySelector('.doc-stage'));
    var fr = back.querySelector('.doc-frame');
    var scaler = back.querySelector('.doc-scaler');
    var stage = back.querySelector('.doc-stage');
    var A4W = 794;   // 210 mm @ 96 dpi
    var A4H = 1123, mera = 1, povecano = false, povB = back.querySelector('.doc-pov');
    function nastaviMero(k) {
      mera = k; fr.style.transform = 'scale(' + k + ')';
      scaler.style.width = (A4W * k) + 'px'; scaler.style.height = (A4H * k) + 'px';
    }
    function meraPoSirini() {   // po širini (večji, z drsenjem)
      var cs = getComputedStyle(stage), k = (stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / A4W;
      return !isFinite(k) || k <= 0 ? 1 : Math.min(k, 1.8);
    }
    function prilagodiA4() {
      try {
        var doc = fr.contentDocument; if (!doc || !doc.body) return;
        A4H = Math.max(doc.body.scrollHeight, 1123);   // vsaj ena A4 stran
        fr.style.width = A4W + 'px'; fr.style.height = A4H + 'px'; fr.style.transformOrigin = 'top left';
        var k = meraPoSirini(), drobno = k < .8;
        povB.classList.toggle('hidden', !drobno); if (!drobno) povecano = false;
        nastaviMero(povecano ? 1 : k);
      } catch (e) {}
    }
    // Telefon: list po širini zaslona je droben — dotik lista ali gumb ga pokaže v naravni velikosti in nazaj; točka pod prstom ostane na mestu
    function povecaj(x, y) {
      if (povB.classList.contains('hidden')) return;
      povecano = !povecano;
      povB.innerHTML = povecano ? IKO_POMANJSAJ : IKO_POVECAJ; povB.setAttribute('aria-label', povecano ? 'Pomanjšaj' : 'Povečaj'); povB.setAttribute('aria-pressed', povecano ? 'true' : 'false');
      var od = mera, cilj = povecano ? 1 : meraPoSirini(), sx = x * od - stage.scrollLeft, sy = y * od - stage.scrollTop, zac = 0;
      var korak = function (t) {
        if (!zac) zac = t;
        var p = Math.min(1, (t - zac) / 260), e = 1 - Math.pow(1 - p, 3);
        nastaviMero(od + (cilj - od) * e);
        stage.scrollLeft = x * mera - sx; stage.scrollTop = y * mera - sy;
        if (p < 1 && back.isConnected) requestAnimationFrame(korak);
      };
      requestAnimationFrame(korak);
    }
    povB.addEventListener('click', function () { povecaj(0, stage.scrollTop / mera); });
    fr.addEventListener('load', function () {
      prilagodiA4();
      try { if (dokStrani(fr.contentDocument)) { opt.docHtml = '<!DOCTYPE html>' + fr.contentDocument.documentElement.outerHTML; if (!done) tiskPlastPostavi(opt.docHtml); prilagodiA4(); } } catch (e) { console.warn('[strani]', e); }
      setTimeout(prilagodiA4, 60);
      try { fr.contentDocument.addEventListener('click', function (e) { povecaj(e.clientX, e.clientY); }); fr.contentDocument.addEventListener('keydown', onKey); } catch (e) {}   // po tisku in kliku je fokus v papirju
    });
    window.addEventListener('resize', prilagodiA4);
    fr.srcdoc = opt.docHtml || '';
    tiskPlastPostavi(opt.docHtml);
    // Aplikacija na začetnem zaslonu iPhona: tisk in PDF gresta prek menija Deli (»Natisni«,
    // »Shrani v Datoteke«). PDF se pripravi takoj ob odprtju predogleda, ker iOS meni Deli
    // odpre le neposredno ob dotiku — ne po čakanju na izdelavo PDF-ja.
    var iosDeli = !tiskNativni() && jeIosSam() && !!opt.pdf && !!navigator.share;
    var pdfDat = null, pdfNapaka = null;
    if (iosDeli) {
      back.querySelectorAll('[data-print],[data-pdf]').forEach(function (b) { b.disabled = true; b.classList.add('nalaga'); });
      pdfKotDatoteka(opt.pdf).then(function (f) { pdfDat = f; }, function (e) { pdfNapaka = e; })
        .then(function () { back.querySelectorAll('[data-print],[data-pdf]').forEach(function (b) { b.disabled = false; b.classList.remove('nalaga'); }); });
    }
    function deliPdf() {
      if (!pdfDat) { if (pdfNapaka) console.warn('[pdf]', pdfNapaka); toast(pdfNapaka ? 'PDF ni uspel. Poskusi znova.' : 'PDF se še pripravlja …'); return; }
      if (navigator.canShare && !navigator.canShare({ files: [pdfDat] })) { toast('Ta naprava ne zna deliti PDF-ja.'); return; }
      navigator.share({ files: [pdfDat], title: opt.naslov || 'SmartClean' }).catch(function (e) {
        if (e && e.name !== 'AbortError') toast('Meni Deli se ni odprl: ' + (e.message || e.name));
      });
    }
    requestAnimationFrame(function () { back.classList.add('show'); setTimeout(prilagodiA4, 40); setTimeout(function () { if (!done) back.classList.add('obr-cel'); }, 460); });
    var done = false;
    function zapri() { if (done) return; done = true; tiskPlastOdstrani(); window.removeEventListener('resize', prilagodiA4); back.classList.remove('obr-cel', 'show'); document.removeEventListener('keydown', onKey); _modalVrniFokus(back); setTimeout(function () { back.remove(); }, 320); }
    function onKey(e) { if (e.key === 'Escape') zapri(); }
    back.querySelector('[data-zapri]').addEventListener('click', zapri);
    back.addEventListener('click', function (e) { if (e.target === back) zapri(); });
    document.addEventListener('keydown', onKey);
    back.querySelector('[data-print]').addEventListener('click', function () {
      if (iosDeli) { deliPdf(); return; }
      // Aplikacija na tablici: domači tisk Androida (WebView window.print() ne pozna).
      var P = tiskNativni();
      if (!P && jeIosSam()) { toast('Na začetnem zaslonu iPhona tega dokumenta ni mogoče natisniti. Odpri portal v Safariju.'); return; }
      if (P) { P.print({ html: opt.docHtml || '', jobName: opt.naslov || 'SmartClean' }).catch(function () { toast('Tiskanje ni uspelo.'); }); return; }
      // Telefon / tablica v brskalniku: tisk glavnega okna (iz iframe-a ne deluje).
      if (jeMobilnaNaprava()) { tiskGlavno(); return; }
      // Računalnik: iframe (preverjeno). Natisni šele, ko so pisave dokumenta (tudi logotip) naložene.
      var natisni = function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { tiskGlavno(); } };
      try { var fd = fr.contentDocument && fr.contentDocument.fonts; if (fd && fd.ready) { fd.ready.then(natisni, natisni); return; } } catch (e) {}
      natisni();
    });
    var pb = back.querySelector('[data-pdf]');
    if (pb) pb.addEventListener('click', async function () {
      if (!opt.pdf) return;
      if (iosDeli) { deliPdf(); return; }
      var t = this.innerHTML; this.disabled = true; this.textContent = 'Pripravljam …';
      try { await opt.pdf(); } catch (e) { console.warn('[pdf]', e); toast('PDF ni uspel. Poskusi znova.'); }
      this.disabled = false; this.innerHTML = t;
    });
    var xb = back.querySelector('[data-xlsx]');
    if (xb) xb.addEventListener('click', function () { try { opt.xlsx(); } catch (e) { toast('Excel ni uspel.'); } });
  }
  // ── Izvoz (Excel / PDF): pojavno okno z izbiro obdobja in strank ──
  // Predogled Excel vsebine kot HTML tabele (za pop-up predogled).
  function fakXlsxPreviewHtml(skupine, od, doo) {
    const obd = datum(od) + ' – ' + datum(doo);
    const anyMoney = skupine.some(g => g.cenikOn), opozorila = skupine.some(_fakOpoz);
    const nd = n => escape_(String(n));
    const kgSt = n => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('sl-SI', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });   // kot v datoteki: stolpec je v kg, ne v t
    let povR = '';
    let sL = 0, sK = 0, sKg = 0, sN = 0, sD = 0, sB = 0;
    skupine.forEach(g => {
      const ime = ORGIME[g.org_id] || 'Brez stranke';
      sL += g.listov; sK += g.kosov; sKg += g.kg;
      let r = '<tr><td>' + nd(ime) + '</td><td class="n">' + stevilo(g.listov) + '</td><td class="n">' + stevilo(g.kosov) + '</td><td class="n">' + nd(kgSt(g.kg)) + '</td>';
      if (anyMoney) {
        sN += g.neto || 0; sD += g.ddv || 0; sB += g.bruto || 0;
        r += '<td class="n">' + (g.cenikOn ? nd(cenaFmt(g.neto)) : '—') + '</td><td class="n">' + (g.cenikOn ? nd(cenaFmt(g.ddv)) : '—') + '</td><td class="n">' + (g.cenikOn ? nd(cenaFmt(g.bruto)) : '—') + '</td>';
      }
      povR += r + (opozorila ? '<td class="op">' + nd(_fakOpoz(g)) + '</td>' : '') + '</tr>';
    });
    let povHead = '<tr><th>Stranka</th><th class="n">Spr. listov</th><th class="n">Kosov</th><th class="n">Teža (kg)</th>' + (anyMoney ? '<th class="n">Brez DDV</th><th class="n">DDV</th><th class="n">Z DDV</th>' : '') + (opozorila ? '<th>Opozorila</th>' : '') + '</tr>';
    let povSk = '<tr class="sk"><td>Skupaj</td><td class="n">' + stevilo(sL) + '</td><td class="n">' + stevilo(sK) + '</td><td class="n">' + nd(kgSt(sKg)) + '</td>' + (anyMoney ? '<td class="n">' + nd(cenaFmt(sN)) + '</td><td class="n">' + nd(cenaFmt(sD)) + '</td><td class="n">' + nd(cenaFmt(sB)) + '</td>' : '') + (opozorila ? '<td></td>' : '') + '</tr>';
    let listi = '<div class="sheet"><div class="tab">Povzetek</div><table>' + povHead + povR + povSk + '</table></div>';
    skupine.forEach(g => {
      const ime = ORGIME[g.org_id] || 'Brez stranke';
      const money = !!g.cenikOn;
      const post = g.postavke || [];
      let head = money ? '<tr><th>Artikel</th><th class="n">Cena/kos</th><th class="n">Količina</th><th class="n">Znesek</th></tr>' : '<tr><th>Artikel</th><th class="n">Količina</th></tr>';
      let rows = post.length ? post.map(p => money
        ? '<tr><td>' + nd(p.nm) + '</td><td class="n">' + (p.cena != null ? nd(cenaFmt(p.cena)) : '—') + '</td><td class="n">' + stevilo(p.q) + '</td><td class="n">' + (p.znesek != null ? nd(cenaFmt(p.znesek)) : '—') + '</td></tr>'
        : '<tr><td>' + nd(p.nm) + '</td><td class="n">' + stevilo(p.q) + '</td></tr>').join('') : '<tr><td colspan="' + (money ? 4 : 2) + '" class="empty">Brez postavk</td></tr>';
      let tot = money
        ? '<tr class="sk"><td>Skupaj kosov</td><td class="n"></td><td class="n">' + stevilo(g.kosov) + '</td><td class="n"></td></tr>' +
          '<tr class="sk"><td>Teža perila (kg)</td><td class="n"></td><td class="n">' + nd(kgSt(g.kg)) + '</td><td class="n"></td></tr>' +
          '<tr class="sk"><td>Skupaj brez DDV</td><td class="n"></td><td class="n"></td><td class="n">' + nd(cenaFmt(g.neto)) + '</td></tr>' +
          '<tr class="sk"><td>DDV (22 %)</td><td class="n"></td><td class="n"></td><td class="n">' + nd(cenaFmt(g.ddv)) + '</td></tr>' +
          '<tr class="sk bruto"><td>Skupaj z DDV</td><td class="n"></td><td class="n"></td><td class="n">' + nd(cenaFmt(g.bruto)) + '</td></tr>'
        : '<tr class="sk"><td>Skupaj kosov</td><td class="n">' + stevilo(g.kosov) + '</td></tr><tr class="sk"><td>Teža perila (kg)</td><td class="n">' + nd(kgSt(g.kg)) + '</td></tr>';
      // Predogled mora pokazati ISTA opozorila kot shranjena datoteka — sicer
      // uporabnik pregleda predogled, ne vidi težave, in vseeno izvozi prenizko vsoto.
      var opoz = fakOpozorila(g, money).map(function (t) { return '<div class="per">' + nd(t) + '</div>'; }).join('');
      listi += '<div class="sheet"><div class="tab">' + nd(ime) + '</div><div class="per">Obdobje: ' + nd(obd) + '</div><table>' + head + rows + tot + '</table>' + opoz + '</div>';
    });
    return '<!DOCTYPE html><html lang="sl"><head><meta charset="utf-8"><style>' +
      "*{box-sizing:border-box;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#16202b}" +
      'body{margin:0;font-size:12.5px;padding:16px;background:#fff}' +
      '.sheet{margin:0 0 26px}' +
      '.tab{display:inline-block;background:#1a6644;color:#fff;font-weight:700;font-size:11.5px;padding:5px 12px;border-radius:6px 6px 0 0}' +
      '.per{color:#5c6873;font-size:11px;margin:4px 0 6px}' +
      'table{border-collapse:collapse;width:100%}' +
      'th,td{border:1px solid #d7dedb;padding:5px 10px;text-align:left;white-space:nowrap}' +
      'th{background:#eef3f1;font-size:10px;text-transform:uppercase;letter-spacing:.03em}' +
      'td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}' +
      'td.empty{color:#8a97a0;text-align:left}' +
      'td.op{white-space:normal;min-width:200px;color:#8a5a00}' +
      'tr.sk td{font-weight:700;background:#f6f9f8}' +
      'tr.bruto td{border-top:2px solid #1a6644}' +
      '</style></head><body>' + listi + '</body></html>';
  }
  // Povzetek opozoril za eno stranko — v listu »Povzetek« se takoj vidi, pri
  // kateri stranki je z vsoto kaj narobe, brez odpiranja njenega lista.
  function fakDatoteka(skupine, od, doo) { return 'fakture_' + (skupine.length === 1 ? dokVarnoIme(ORGIME[skupine[0].org_id] || 'Brez stranke') + '_' : '') + od + '_' + doo; }
  function _fakOpoz(g) { return fakOpozorila(g, !!g.cenikOn).join(' · '); }
  function fakIzvozXlsx(od, doo, skupine) {
    const B = t => ({ v: t, bold: true });          // glava
    const T = t => ({ v: t, s: 2 });                 // krepko besedilo
    const EUR = n => ({ v: Math.round((Number(n) || 0) * 100) / 100, s: 3 });
    const EURb = n => ({ v: Math.round((Number(n) || 0) * 100) / 100, s: 4 });
    const INT = n => ({ v: Number(n) || 0, s: 5 });
    const INTb = n => ({ v: Number(n) || 0, s: 6 });
    const KG = n => ({ v: Math.round((Number(n) || 0) * 100) / 100, s: 7 });
    const KGb = n => ({ v: Math.round((Number(n) || 0) * 100) / 100, s: 8 });
    const obd = datum(od) + ' – ' + datum(doo);
    const anyMoney = skupine.some(g => g.cenikOn), opozorila = skupine.some(_fakOpoz);
    const zOpoz = (v, t) => opozorila ? v.concat([t]) : v;   // stolpec le, kadar je kaj opozoriti (enako kot v predogledu)
    const sheets = [];
    // 1) Povzetek — vse stranke skupaj
    let pov = [[{ v: 'Fakture · povzetek', s: 2 }], ['Obdobje:', obd], []];
    pov.push(anyMoney
      ? zOpoz([B('Stranka'), B('Spr. listov'), B('Kosov'), B('Teža (kg)'), B('Brez DDV'), B('DDV'), B('Z DDV')], B('Opozorila'))
      : zOpoz([B('Stranka'), B('Spr. listov'), B('Kosov'), B('Teža (kg)')], B('Opozorila')));
    let sL = 0, sK = 0, sKg = 0, sN = 0, sD = 0, sB = 0;
    skupine.forEach(g => {
      const ime = ORGIME[g.org_id] || 'Brez stranke';
      sL += g.listov; sK += g.kosov; sKg += g.kg;
      if (anyMoney) {
        sN += g.neto || 0; sD += g.ddv || 0; sB += g.bruto || 0;
        pov.push(zOpoz([ime, INT(g.listov), INT(g.kosov), KG(g.kg), g.cenikOn ? EUR(g.neto) : '—', g.cenikOn ? EUR(g.ddv) : '—', g.cenikOn ? EUR(g.bruto) : '—'], _fakOpoz(g)));
      } else pov.push(zOpoz([ime, INT(g.listov), INT(g.kosov), KG(g.kg)], _fakOpoz(g)));
    });
    pov.push([]);
    pov.push(anyMoney
      ? [T('Skupaj'), INTb(sL), INTb(sK), KGb(sKg), EURb(sN), EURb(sD), EURb(sB)]
      : [T('Skupaj'), INTb(sL), INTb(sK), KGb(sKg)]);
    sheets.push({ name: 'Povzetek', rows: pov, freeze: false });
    // 2) Sheet za vsako stranko — celoten izpis artiklov + skupna cena
    skupine.forEach(g => {
      const ime = ORGIME[g.org_id] || 'Brez stranke';
      const money = !!g.cenikOn;
      const post = g.postavke || [];
      let rows = [[{ v: ime + ' · osnova za račun', s: 2 }], ['Obdobje:', obd],
        ['Spremnih listov:', INT(g.listov), '', 'Prevozi:', fakPrevozi(g)], []];
      rows.push(money ? [B('Artikel'), B('Cena/kos'), B('Količina'), B('Znesek')] : [B('Artikel'), B('Količina')]);
      if (post.length) post.forEach(p => {
        rows.push(money
          ? [p.nm, p.cena != null ? EUR(p.cena) : '—', INT(p.q), p.znesek != null ? EUR(p.znesek) : '—']
          : [p.nm, INT(p.q)]);
      });
      else rows.push(['Brez postavk']);
      rows.push([]);
      if (money) {
        rows.push([T('Skupaj kosov'), '', INTb(g.kosov), '']);
        rows.push([T('Teža perila (kg)'), '', KGb(g.kg), '']);
        rows.push([T('Skupaj brez DDV'), '', '', EURb(g.neto)]);
        rows.push([T('DDV (22 %)'), '', '', EURb(g.ddv)]);
        rows.push([T('Skupaj z DDV'), '', '', EURb(g.bruto)]);
      } else {
        rows.push([T('Skupaj kosov'), INTb(g.kosov)]);
        rows.push([T('Teža perila (kg)'), KGb(g.kg)]);
      }
      fakOpozorila(g, money).forEach(function (t) { rows.push([{ v: t, s: 0 }]); });
      sheets.push({ name: ime, rows: rows });
    });
    prenesiXlsx(fakDatoteka(skupine, od, doo) + '.xlsx', sheets);
  }
  function fakIzvozModal(nacin) {
    const imaListe = {}; LISTI.forEach(l => { imaListe[l.org_id] = 1; });
    let ena = ($('fakOrg') && $('fakOrg').value) || '';   // stranka, izbrana nad seznamom: v oknu je prva in edina odkljukana
    const orgs = ORGSEZNAM.concat(Object.values(ORGVSE).filter(o => o.deleted_at && imaListe[o.id] && !ORGSEZNAM.some(x => x.id === o.id))).sort((a, b) => (b.id === ena) - (a.id === ena) || (a.name || '').localeCompare(b.name || '', 'sl', { sensitivity: 'base' }));
    const pad = n => String(n).padStart(2, '0');
    const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    let od0 = ($('fakOd') && $('fakOd').value) || '', do0 = ($('fakDo') && $('fakDo').value) || '';
    if (!od0 || !do0) { const z = slo(); od0 = iso(new Date(z.getFullYear(), z.getMonth(), 1)); do0 = iso(z); }
    if (!orgs.some(o => o.id === ena)) ena = '';
    const jePdf = nacin === 'pdf';
    const back = document.createElement('div'); back.className = 'sc-modal-back';
    const checks = orgs.map(o => `<label class="fx-cli"><input type="checkbox" class="fx-org" value="${escape_(o.id)}"${!ena || o.id === ena ? ' checked' : ''}><span>${escape_(o.name)}</span>${o.deleted_at ? '<small>Izbrisana</small>' : ''}</label>`).join('') || '<p class="u-sub">Ni strank</p>';
    back.innerHTML = '<div class="sc-modal sc-modal-wide" role="dialog" aria-modal="true">'
      + '<h4>' + (jePdf ? 'Osnova za račun' : 'Izvoz v Excel') + '</h4>'
      + '<div class="fx-dates"><label>Od<input type="date" class="sc-modal-input fx-od"></label><label>Do<input type="date" class="sc-modal-input fx-do"></label></div>'
      + '<label class="fx-cli fx-all"><input type="checkbox" class="fx-vse"' + (ena ? '' : ' checked') + '><span>Vse stranke</span></label>'
      + (orgs.length > 8 ? '<input type="search" class="sc-modal-input" placeholder="Iskanje strank …" aria-label="Iskanje strank" data-isci>' : '')
      + '<div class="fx-cli-list">' + checks + '</div>'
      + '<div class="sc-modal-acts"><p class="ur-msg" data-msg></p><button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button><button type="button" class="sc-modal-btn primary" data-yes>Predogled</button></div>'
      + '</div>';
    const zapri = obrazecOkno(back);
    seznamIsci(back.querySelector('[data-isci]'), back.querySelector('.fx-cli-list'), '.fx-cli');
    const odI = back.querySelector('.fx-od'), doI = back.querySelector('.fx-do');
    odI.value = od0; doI.value = do0;
    const vse = back.querySelector('.fx-vse');
    const orgi = () => Array.prototype.slice.call(back.querySelectorAll('.fx-org'));
    vse.indeterminate = !!ena;
    vse.addEventListener('change', () => orgi().forEach(c => { c.checked = vse.checked; }));
    back.querySelector('.obr-telo').addEventListener('change', () => napakaObr(msg, ''));
    back.querySelector('.fx-cli-list').addEventListener('change', () => { vse.checked = orgi().every(c => c.checked); vse.indeterminate = !vse.checked && orgi().some(c => c.checked); });
    const msg = back.querySelector('[data-msg]');
    back.querySelector('[data-yes]').addEventListener('click', async function () {
      const slab = [odI, doI].map(i => [datumNapaka(i), i]).find(x => x[0]); if (slab) { napakaObr(msg, slab[0], slab[1]); return; }
      const od = odI.value, doo = doI.value;
      if (!fakDatumOK(od, doo)) { napakaObr(msg, 'Datum »od« mora biti pred datumom »do«.', odI); return; }
      const izbrani = orgi().filter(c => c.checked).map(c => c.value);
      if (!izbrani.length) { napakaObr(msg, 'Izberi vsaj eno stranko.'); return; }
      const vseIzbrane = izbrani.length === orgi().length;
      const btn = this; btn.disabled = true; btn.textContent = 'Pripravljam …';
      napakaObr(msg, '');
      let res; try { res = await fakZberi(od, doo, vseIzbrane ? null : izbrani); } catch (e) { res = { error: e }; }
      if (!back.classList.contains('show')) return;   // okno je medtem zaprto: predogleda ne odpri
      btn.disabled = false; btn.textContent = 'Predogled';
      if (res.error) { napakaObr(msg, napakaBesedilo(res.error)); return; }
      const skupine = res.skupine || [];
      if (!skupine.length) { napakaObr(msg, 'V izbranem obdobju ni spremnih listov.'); return; }
      zapri();
      if (jePdf) {
        predogledDokument({
          naslov: 'Osnova za račun · ' + (vseIzbrane ? 'vse stranke' : sklonStrank(izbrani.length)),
          docHtml: fakDokumentHtml(skupine, od, doo, 'Osnova za račun'),
          pdf: function () { return fakPdfDownload(skupine, od, doo); }
        });
      } else {
        predogledDokument({
          naslov: 'Izvoz v Excel · ' + (vseIzbrane ? 'vse stranke' : sklonStrank(izbrani.length)),
          docHtml: fakXlsxPreviewHtml(skupine, od, doo),
          xlsx: function () { fakIzvozXlsx(od, doo, skupine); }
        });
      }
    });
  }

  /* ══════════ NASTAVITVE ══════════ */
  /* ══════════ CENIKI ══════════ */
  let CENIK = null;
  let CENIKMAP = null;
  let CENIKKOS = {};      // cene izbrisanih artiklov, ki so še na listih (Fakture, Statistika)
  let CLANI = null;       // dejavni artikli strank (articles)
  let CLANI_VSI = null;   // tudi upokojeni: izbrisani iz cenika ali iz prejšnjega cenika, a še na listih
  const DDV_STOPNJA = 0.22;
  function naCent(n) { return Math.round((Number(n) || 0) * 100 + 1e-7) / 100; }   // cena na kos: toliko pokaže cenik in toliko obračuna faktura
  function cenaFmt(n) { return FM_CENA.format(Number(n) || 0) + '\u00a0€'; }
  // Preimenuj artikel povsod: pri strankah in na listih zadnjih 3 mesecev, tudi potrjenih (šifra ostane ista). Napako vrže.
  async function posodobiImeArtikla(sifra, nm) {
    var pr = await sb.rpc('posodobi_ime_artikla', { p_sifra: sifra, p_ime: nm });
    if (pr.error) throw pr.error;
    (CLANI_VSI || []).forEach(function (a) { if (a.cena_sifra === sifra) a.name = nm; });
    pozabiPostavke();   // postavke listov so v pomnilniku s starim imenom — ob naslednjem odprtju se preberejo znova
  }
  // Število iz polja: »1.234,50«, »1234,5« in »12.5«; prazno → null, neveljaven vnos → NaN
  function vnosStevilo(v) {
    v = String(v == null ? '' : v).replace(/[\s\u00a0€]/g, '');
    if (!v) return null;
    if (v.indexOf(',') >= 0) v = v.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3}){2,}$/.test(v)) v = v.replace(/\./g, '');
    return /^(\d+\.?\d*|\.\d+)$/.test(v) ? parseFloat(v) : NaN;
  }
  // Kosi iz polja ali odložišča: »1.200« in »1 200« je tisoč dvesto, ne en kos
  function kosovIz(v) { v = String(v == null ? '' : v).trim(); return /^\d{1,3}([. ]\d{3})+$/.test(v) ? parseInt(v.replace(/\D/g, ''), 10) : Math.round(vnosStevilo(v)) || 0; }
  // Zneski in količine: »1.500« je tisoč petsto (tako piše na računih in tako izpisuje portal). Pri ceni na kos, teži in litrih je pika decimalna.
  function vnosZnesek(v) { var s = String(v == null ? '' : v).replace(/[\s\u00a0€]/g, ''); return /^[1-9]\d{0,2}(\.\d{3})+$/.test(s) ? parseInt(s.replace(/\./g, ''), 10) : vnosStevilo(v); }
  // Kosi, številke in kilometri so cela števila: pika, vejica in minus se ne vpišejo, zato je »1.200« 1200
  document.addEventListener('beforeinput', function (e) { if (e.inputType === 'insertText' && e.data && /\D/.test(e.data) && e.target.matches && e.target.matches('input[data-pk],input[data-kosov],input[data-seq],input[data-km]')) e.preventDefault(); });
  // Število → besedilo za polje: decimalna vejica, brez ločil tisočic (12.5 → »12,5«, z najmanj 2 mestoma »12,50«)
  function vnosZapis(v, najmanj) {
    if (v == null || v === '' || isNaN(v)) return '';
    var s = String(Math.round(v * 1000) / 1000).split('.'), d = s[1] || '';
    while (d.length < (najmanj || 0)) d += '0';
    return s[0] + (d ? ',' + d : '');
  }
  // Isti artikel (ID) sme biti na spremnem listu le 1×: podvojene združi (sešteje kose).
  function zdruziPodvojene(arr) {
    var videni = {}, out = [];
    (arr || []).forEach(function (p) {
      var kljuc = (p.sifra != null && !isNaN(p.sifra)) ? ('s' + p.sifra) : (p.artId ? ('a' + p.artId) : ('n' + (p.naziv || '').trim().toLowerCase()));
      if (videni[kljuc]) { videni[kljuc].kosov = (videni[kljuc].kosov || 0) + (p.kosov || 0); }
      else { videni[kljuc] = p; out.push(p); }
    });
    return out;
  }
  function zgradiCenikMap() {
    CENIKMAP = {};
    (CENIK || []).forEach(function (x) { CENIKMAP[x.sifra] = x; });
  }
  // Vrstni red strank: skupna nastavitev (ureja se v Strankah)
  function custOrderMode() { try { return localStorage.getItem('sc-cust-order') || 'promet'; } catch (e) { return 'promet'; } }
  function razvrstiStranke(list, mode, kgm) {
    var arr = list.slice();
    if (mode === 'abeceda') {
      arr.sort(function (a, b) { return (a.name || '').localeCompare(b.name || '', 'sl', { sensitivity: 'base' }); });
    } else {
      arr.sort(function (a, b) { return ((kgm && kgm[b.id]) || 0) - ((kgm && kgm[a.id]) || 0) || (a.name || '').localeCompare(b.name || '', 'sl', { sensitivity: 'base' }); });
    }
    return arr;
  }
  function cenikSort(a, b) {
    var sa = a.sort_order, sb2 = b.sort_order;
    if (sa != null && sb2 != null && sa !== sb2) return sa - sb2;
    if (sa != null && sb2 == null) return -1;
    if (sa == null && sb2 != null) return 1;
    return (a.naziv || '').localeCompare(b.naziv || '', 'sl');
  }
  async function nalozicenik(force) {
    if (CENIK && CENIKMAP && !force) return { ok: true };
    return deli('cenik', _naloziCenik);
  }
  // Tik pred spremembo mora biti cenik iz tega trenutka: skupno branje izpred nekaj sekund ne pove, kaj je medtem naredil sodelavec
  function cenikZdaj() { delete _DELI.cenik; return nalozicenik(true); }
  // Cena in cenik stranke veljata od nekega dne (93_cene_od.sql): zdajšnja vrednost je v ceniku oziroma pri artiklu stranke,
  // tu so prejšnje — vsaka velja za liste z datumom pred velja_do. Zato sprememba cene ne spremeni že obračunanih mesecev.
  var CENEPREJ = {}, CLANIPREJ = {};   // šifra / artikel stranke → prejšnje vrednosti po datumu
  function poKljucu(vrstice, kljuc) { var m = {}; (vrstice || []).forEach(function (x) { (m[x[kljuc]] = m[x[kljuc]] || []).push(x); }); return m; }
  function naDan(prej, dan, polje, zdaj) { var x = dan && (prej || []).filter(function (p) { return String(dan).slice(0, 10) < p.velja_do; })[0]; return x ? x[polje] : zdaj; }
  function zadnjiOd(prej) { return prej && prej.length ? prej[prej.length - 1].velja_do : ''; }   // od kdaj velja zdajšnja vrednost ('' = od vedno)
  function odKratko(iso) { var a = iso.split('-'); return 'od ' + (+a[2]) + '.\u00a0' + (+a[1]) + '.' + (iso > isoLokalno(slo(Date.now() + 330 * 864e5)) ? '\u00a0' + a[0] : ''); }
  // Nova cena privzeto velja od začetka meseca: do 15. od začetka tega, pozneje od začetka naslednjega (fakturira se po mesecih)
  function mesecPrvi(zamik) { var d = slo(); return isoLokalno(new Date(d.getFullYear(), d.getMonth() + zamik, 1)); }
  function cenaPrivzetoOd() { return mesecPrvi(slo().getDate() > 15 ? 1 : 0); }
  function cenaOdNapaka(p) { var od = p.value; return datumSlab(p) ? 'Neveljaven datum.' : !od ? 'Vpiši, od kdaj velja.' : !/^20\d\d-/.test(od) || od < '2020-01-01' || od > isoLokalno(slo(Date.now() + 720 * 864e5)) ? 'Neveljaven datum.' : ''; }
  async function _naloziCenik() {
    for (var i = 0; i < 2; i++) {
      var g = DELI_GEN, r = await Promise.all([
        vseVrstice(function (a, b) { return sb.from('pricelist').select('sifra,koda,naziv,em,cena1,cena2,teza,org_id,sort_order,deleted_at,cena_potrjena,updated_at').is('deleted_at', null).order('naziv').order('sifra').range(a, b); }, 'cenik'),
        vseVrstice(function (a, b) { return sb.from('cene_prej').select('sifra,velja_do,cena1').order('sifra').order('velja_do').range(a, b); }, 'cene_prej')
      ]), err = r[0].error || r[1].error;
      if (err) return { ok: false, error: err };   // deli() napake ne hrani
      if (g !== DELI_GEN && i === 0) continue;   // med branjem se je kaj zapisalo → še enkrat
      CENIK = r[0].data || []; CENEPREJ = poKljucu(r[1].data, 'sifra'); zgradiCenikMap(); return { ok: true };
    }
  }
  // Naloži VSE vrstice (Supabase privzeto vrne le 1000) — po straneh.
  // ključ: koliko strani je imelo zadnje enako branje na tej napravi — naslednjič gredo hkrati (en krog do strežnika namesto enega na stran)
  var _STRANI = {}; try { _STRANI = JSON.parse(localStorage.getItem('sc-strani')) || {}; } catch (e) {}
  async function vseVrstice(qFn, kljuc) {
    var all = [], kos = 1000, stran = 0, n = Math.max(1, Math.min(12, (kljuc && _STRANI[kljuc]) | 0));
    while (true) {
      var r = await Promise.all(Array.from({ length: n }, function (x, i) { var od = (stran + i) * kos; return qFn(od, od + kos - 1); }));
      var nap = r.filter(function (x) { return x.error; })[0];
      if (nap) return { error: nap.error, data: all };
      r.forEach(function (x) { all = all.concat(x.data || []); });
      stran += n; n = 1;
      if ((r[r.length - 1].data || []).length < kos) break;
    }
    var bilo = Math.max(1, Math.ceil(all.length / kos));
    if (kljuc && _STRANI[kljuc] !== bilo) { _STRANI[kljuc] = bilo; try { localStorage.setItem('sc-strani', JSON.stringify(_STRANI)); } catch (e) {} }
    return { data: all };
  }
  // Artikli cenika, ki ga stranka zapušča (umik_od, 94), ne štejejo več za njen cenik, na izbiro pa so za liste pred tem dnem
  function claniVelja() { CLANI = CLANI_VSI.filter(function (a) { return a.aktiven !== false && !a.umik_od; }); }
  // Ko dan pride, jih umakne prvi portal, ki bere cenik: potem jih ne ponudita več niti tablica in C72
  function claniUmik() {
    var zapadli = OSEBJE ? CLANI_VSI.filter(function (a) { return a.aktiven !== false && a.umik_od && a.umik_od <= danes10(); }) : [];
    if (!zapadli.length) return;
    zapadli.forEach(function (a) { a.aktiven = false; a.viden_app = false; }); sb.rpc('cenik_umakni').then(function () {}, function () {});
  }
  async function naloziClane(force) {
    if (CLANI && !force) return CLANI;
    return deli('clani', async function () {
      for (var i = 0; i < 2; i++) {
        var g = DELI_GEN, r = await Promise.all([
          vseVrstice(function (a, b) { return sb.from('articles').select('id,org_id,name,cena_sifra,sort_order,teza,aktiven,viden_app,umik_od').order('id').range(a, b); }, 'artikli'),
          vseVrstice(function (a, b) { return sb.from('articles_prej').select('article_id,velja_do,cena_sifra').order('article_id').order('velja_do').range(a, b); }, 'artikli_prej')
        ]), err = r[0].error || r[1].error;
        if (err) return { error: err };   // dosedanji artikli ostanejo; deli() napake ne hrani
        if (g === DELI_GEN || i === 1) {   // med branjem se je kaj zapisalo → še enkrat (ne prepiši pravkar shranjenega)
          CLANI_VSI = r[0].data || []; CLANIPREJ = poKljucu(r[1].data, 'article_id'); claniUmik(); claniVelja(); _arhArtMap = null; return CLANI;
        }
      }
    });
  }
  // Za obračun: postavka → artikel stranke → šifra cenika. Upokojen artikel obdrži svojo ceno; od dneva, ko je stranka dobila drug
  // cenik (umik_od, 94), velja cena istoimenskega v njem. Napako vrže: osnova za račun brez cen ne sme biti videti prava.
  async function naloziArtMap(orgFilter) {
    var nal = await naloziClane(true);
    if (nal && nal.error) throw nal.error;
    // pri istem imenu obvelja dejaven artikel, med več dejavnimi zadnji po id
    var data = (CLANI_VSI || []).filter(function (a) { return !orgFilter || a.org_id === orgFilter; })
      .sort(function (a, b) { return (a.aktiven !== false) - (b.aktiven !== false) || !a.umik_od - !b.umik_od || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    var map = { byId: {}, imena: {} }, kljuc = function (a) { return a.org_id + '|' + String(a.name || '').trim().toLowerCase(); };
    var kg = function (a) { return a.teza != null && a.teza !== '' ? parseFloat(a.teza) : null; };
    data.forEach(function (a) {
      var z = map.imena[kljuc(a)] || (map.imena[kljuc(a)] = { sifra: null, prej: null, teza: null });
      if (a.cena_sifra != null) { z.sifra = a.cena_sifra; z.prej = CLANIPREJ[a.id]; z.ziv = a.aktiven !== false; }
      if (kg(a) != null) z.teza = kg(a);
    });
    data.forEach(function (a) {
      var z = map.imena[kljuc(a)], od = a.aktiven === false && a.cena_sifra != null && z.ziv && a.umik_od, prej = CLANIPREJ[a.id];
      if (od) prej = (prej || []).filter(function (x) { return x.velja_do < od; }).concat({ velja_do: od, cena_sifra: a.cena_sifra }, (z.prej || []).filter(function (x) { return x.velja_do > od; }));
      map.byId[a.id] = { sifra: od ? z.sifra : a.cena_sifra, prej: prej, teza: kg(a) != null || a.aktiven !== false ? kg(a) : z.teza };
    });
    // cene izbrisanih artiklov, ki so še na listih
    var brez = {}, dodaj = function (z) { if (z.sifra != null) brez[z.sifra] = 1; (z.prej || []).forEach(function (x) { brez[x.cena_sifra] = 1; }); };
    Object.keys(map.byId).forEach(function (k) { dodaj(map.byId[k]); }); Object.keys(map.imena).forEach(function (k) { dodaj(map.imena[k]); });
    brez = Object.keys(brez).filter(function (s) { return !(CENIKMAP && CENIKMAP[s]) && !CENIKKOS[s]; });
    for (var i = 0; i < brez.length; i += 150) {
      var r = await sb.from('pricelist').select('sifra,koda,naziv,cena1').in('sifra', brez.slice(i, i + 150));
      if (r.error) throw r.error;
      (r.data || []).forEach(function (x) { CENIKKOS[x.sifra] = x; });
    }
    return map;
  }
  // Postavka lista na dan lista: šifra cenika in teža kosa (po povezavi z artiklom stranke, sicer po imenu)
  function artNaDan(map, artId, orgId, ime, dan) {
    var po = map.imena[orgId + '|' + String(ime || '').trim().toLowerCase()] || {}, z = (artId && map.byId[artId]) || po, s = z.sifra != null ? z : po;
    return { sifra: s.sifra != null ? naDan(s.prej, dan, 'cena_sifra', s.sifra) : null, teza: z.teza != null ? z.teza : po.teza };
  }
  function cenikZapis(sifra) { return sifra == null ? null : (CENIKMAP && CENIKMAP[sifra]) || CENIKKOS[sifra] || null; }
  function cenaZaArtikel(sifra, dan) { var x = cenikZapis(sifra); return x ? naDan(CENEPREJ[sifra], dan, 'cena1', x.cena1) : null; }   // brez dneva: zadnja vpisana
  // ── ID artiklov: 2 črki + 3 številke (npr. PV001). Uporabnik jih dodeljuje sam. ──
  function normId(s) { return String(s == null ? '' : s).trim().toUpperCase(); }
  function veljavenId(s) { return /^[A-ZČŠŽ]{2}[0-9]{3}$/.test(normId(s)); }
  function idZaseden(id, exceptSifra) { id = normId(id); if (!id || !CENIK) return null; var hit = CENIK.find(function (x) { return x.sifra !== exceptSifra && normId(x.koda) === id; }); return hit || null; }
  function pad3(n) { n = String(n); while (n.length < 3) n = '0' + n; return n; }
  // Ime cenika (nov ali preimenovan). Oznake cenika v košu ne vzame: tam je zapisano, katere artikle in stranke je imel.
  async function cenikImeShrani(pre, ime, nov) {
    var ob = await sb.from('article_groups').select('name,deleted_at').eq('prefix', pre).maybeSingle(), g = ob.data;
    if (ob.error) return ob;
    if (nov && g && (g.deleted_at ? g.deleted_at >= kosMejnik() : g.name && g.name !== ime)) return { error: new Error(g.deleted_at ? 'Oznako ' + pre + ' ima cenik v košu.' : 'Oznaka ' + pre + ' že obstaja.') };
    if (!nov && g && g.deleted_at) return { error: new Error('Cenik je medtem izbrisan.') };
    return sb.from('article_groups').upsert({ prefix: pre, name: ime || null, deleted_at: null, clani: null, updated_at: new Date().toISOString() }, { onConflict: 'prefix' });
  }
  // Naslednja prosta šifra (PK) v ceniku — upošteva TUDI mehko izbrisane vrstice, da ne pride do trka.
  async function naslednjaSifra() {
    var maxS = 900000;
    try { var r = await sb.from('pricelist').select('sifra').order('sifra', { ascending: false }).limit(1);
      if (!r.error && r.data && r.data[0] && typeof r.data[0].sifra === 'number') maxS = Math.max(maxS, r.data[0].sifra); } catch (e) {}
    (CENIK || []).forEach(function (x) { if (x.sifra > maxS) maxS = x.sifra; });
    return maxS + 1;
  }

  function risiNastavitve() {
    oznaciTemo();
    if (!risiNastavitve._wired) {
      document.querySelectorAll('#sec-nastavitve [data-tema]').forEach(b => {
        b.addEventListener('click', () => nastaviTemo(b.dataset.tema));
      });
      risiNastavitve._wired = true;
    }
    risiMenijRed();
  }
  // Razvrščanje razdelkov levega menija (povleci; isti drag & drop kot pri artiklih).
  function risiMenijRed() {
    var sec = $('sec-nastavitve'); if (!sec) return;
    var panel = sec.querySelector('.menu-order-panel');
    if (!panel) {
      panel = document.createElement('div'); panel.className = 'panel menu-order-panel';
      panel.innerHTML = '<h3 class="sec-h">Vrstni red menija</h3><ul class="menu-order-list"></ul><button type="button" class="btn btn-narrow btn-alt menu-order-reset">Povrni privzeti vrstni red</button>';
      sec.appendChild(panel);
      panel.querySelector('.menu-order-reset').addEventListener('click', function () {
        try { localStorage.removeItem('sc-menu-order'); } catch (e) {} shraniNastavitve();
        meni(); if (meni._drsnik) meni._drsnik(); risiMenijRed(); toast('Vrstni red menija je ponastavljen');
      });
    }
    var ul = panel.querySelector('.menu-order-list');
    var g = urediGlavni(glavniMeni());
    ul.innerHTML = g.map(function (x) {
      var zaklenjen = x[0] === 'domov';
      if (zaklenjen) {
        return '<li class="mo-locked" data-k="' + escape_(x[0]) + '"><span class="art-grip mo-spacer" aria-hidden="true"></span><span class="mo-ikona" aria-hidden="true">' + ikona(x[0]) + '</span><span class="mo-ime">' + escape_(x[1]) + '</span></li>';
      }
      return '<li data-k="' + escape_(x[0]) + '"><button type="button" class="art-grip dnd-handle" data-rocaj="' + escape_(x[0]) + '" title="Povleci za razvrščanje" aria-label="Razvrsti: ' + escape_(x[1]) + '">' + DND_ICON + '</button><span class="mo-ikona" aria-hidden="true">' + ikona(x[0]) + '</span><span class="mo-ime">' + escape_(x[1]) + '</span></li>';
    }).join('');
    dndSort(ul, 'li', '.dnd-handle', function (items) {
      // »domov« ostane vedno prvi, ne glede na položaj v seznamu.
      var red = items.map(function (li) { return li.dataset.k; }).filter(function (k) { return k !== 'domov'; });
      red.unshift('domov');
      try { localStorage.setItem('sc-menu-order', JSON.stringify(red)); } catch (e) {} shraniNastavitve();
      meni(); if (meni._drsnik) meni._drsnik();
      risiMenijRed(); // ponovno izriši, da »Pregled« vedno ostane na vrhu
    });
  }

  let _toastEl = null;
  // Napaka iz baze/omrežja → kratek slovenski stavek za uporabnika. Slovenska sporočila iz baze
  // (prožilci: »Lastnih pravic ni mogoče spremeniti.«) ostanejo; tehnična podrobnost gre v konzolo,
  // lastniku pa še v oklepaj (prej je vsak videl npr. »duplicate key value violates …«).
  // razdelka ni bilo mogoče naložiti: kaj je narobe in poskusi znova
  function napakaHtml(e, oznaka) {
    return '<div class="empty"><h3>Nalaganje ni uspelo</h3><p class="u-sub">' + escape_(napakaKratko(e)) + '</p><button type="button" class="cgrp-btn ghost" ' + (oznaka || 'data-znova') + '>Poskusi znova</button></div>';
  }
  function napakaZnova(box, e, ob) {
    box.innerHTML = napakaHtml(e);
    box.querySelector('[data-znova]').addEventListener('click', ob);
  }
  function napakaBesedilo(e) {
    var m = String((e && (e.message || e.error_description || e.details)) || e || '').trim();
    var k = String((e && e.code) || '');
    var teh = /[a-z]+_[a-z]+|permission|row-level|policy|violates|relation|column|syntax|function|null value|duplicate|fetch|jwt|token|constraint|undefined|TypeError|[{}]/i;
    // naše sporočilo = slovensko (prožilec v bazi ali Error iz portala), brez tehničnih izrazov
    var slo = /[čšžČŠŽ]/.test(m) || /(^|\s)(ni|niso|je|za|na|se|lahko|najprej|nimate|nista)(\s|[.,]|$)/i.test(m);
    var nasa = m && slo && !teh.test(m) && /^[A-ZČŠŽ]/.test(m) && m.length < 160;
    var t, jasno = false;
    if (k === 'TIMEOUT' || k === '57014') { t = 'Strežnik se ne odziva.'; jasno = true; }   // 57014: baza je prekinila predolgo poizvedbo
    else if (/failed to fetch|networkerror|load failed|network request failed|timeout/i.test(m)) { t = 'Ni povezave z internetom.'; jasno = true; }
    else if (/jwt expired|invalid jwt|refresh token|not authenticated/i.test(m)) { t = 'Seja je potekla. Potrebna je nova prijava.'; jasno = true; }
    else if (k === '23505' || /duplicate key|already exists/i.test(m)) t = 'Tak vnos že obstaja.';
    else if (k === '23503' || /foreign key/i.test(m)) t = 'Vnos je povezan z drugimi podatki, zato tega ni mogoče narediti.';
    else if (k === '23514' || k === '23502' || /check constraint|null value/i.test(m)) t = 'Vpisani podatki niso popolni ali veljavni.';
    else if (nasa) t = m.replace(/ nimate /, ' ni ');   // »Za to nimate dovoljenja.« iz baze
    else if (k === '42501' || /row-level security|permission denied/i.test(m)) t = 'Za to ni dovoljenja.';
    else t = 'Ni uspelo. Poskusi znova.';
    try { console.warn('[SmartClean] napaka:', e); } catch (_) {}
    if (!jasno && t !== m && m && JE_LASTNIK()) t += ' (' + m.slice(0, 120) + ')';
    return t;
  }
  // toast(besedilo [, { besedilo, ob }]) — z dejanjem (npr. Natisni, Razveljavi) ostane dlje
  // En stavek je povsod brez pike, dva s piko
  function brezPike(t) {
    t = String(t == null ? '' : t);
    return /[^.]\.$/.test(t) && !/[.!?]\s+[A-ZČŠŽ]/.test(t.replace(/npr\.\s/g, 'npr ')) ? t.slice(0, -1) : t;
  }
  function napakaKratko(e) { return brezPike(napakaBesedilo(e)); }   // za sporočila v obrazcih in praznih razdelkih
  function toast(t, akcija) {
    t = brezPike(t);
    if (!_toastEl) {
      _toastEl = document.createElement('div');
      _toastEl.className = 'sc-toast';
      _toastEl.setAttribute('role', 'status');
      _toastEl.setAttribute('aria-live', 'polite');
      ['mouseenter', 'focusin'].forEach(function (d) { _toastEl.addEventListener(d, function () { if (_toastEl.querySelector('.sc-toast-akc')) clearTimeout(_toastEl._h); }); });
      ['mouseleave', 'focusout'].forEach(function (d) { _toastEl.addEventListener(d, function () { if (_toastEl.classList.contains('show') && _toastEl.querySelector('.sc-toast-akc')) { clearTimeout(_toastEl._h); _toastEl._h = setTimeout(toastSkrij, 3000); } }); });
      document.body.appendChild(_toastEl);
    }
    _toastEl.textContent = t;
    _toastEl._n = (_toastEl._n || 0) + 1;
    _toastEl.classList.toggle('z-akcijo', !!akcija);
    if (akcija) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'sc-toast-akc'; b.textContent = akcija.besedilo; b.setAttribute('aria-keyshortcuts', 'Control+Z Meta+Z');
      b.addEventListener('click', function () { toastSkrij(); try { akcija.ob(); } catch (e) {} });
      _toastEl.appendChild(b);
    }
    _toastEl.classList.add('show');
    clearTimeout(_toastEl._h); clearInterval(_toastEl._l); toastLega(); _toastEl._l = setInterval(toastLega, 250);
    _toastEl._h = setTimeout(toastSkrij, akcija ? 7000 : Math.max(2600, Math.min(7000, 1400 + t.length * 55)));   // daljše besedilo ostane toliko dlje
  }
  // obvestilo ne sme ležati na gumbih odprtega okna: dvigne se nadnje (nad majhno okno pri dnu v celoti)
  function toastLega() {
    var okna = document.querySelectorAll('.okno-back .okno,.sc-modal-back .sc-modal'), o = okna[okna.length - 1], nov = '';
    if (o && o.getAnimations && o.getAnimations().length) return;   // okno še raste ali izginja
    _toastEl.style.bottom = '';
    var akc = o ? [].filter.call(o.querySelectorAll('.obr-akc,.nl-akc,.sc-modal-acts'), function (a) { return a.getClientRects().length; }).pop() : document.querySelector('.arh-izbira.show');
    if (akc) {
      var r = akc.getBoundingClientRect(), vrh = (o || akc).getBoundingClientRect().top, dno = window.innerHeight - parseFloat(getComputedStyle(_toastEl).bottom);
      if (r.top < dno && r.bottom > dno - _toastEl.offsetHeight) nov = Math.round(window.innerHeight - (vrh > _toastEl.offsetHeight + 80 ? vrh : r.top) + 10) + 'px';
    }
    _toastEl.style.bottom = nov;
  }
  // po izginotju brez gumba: skrit »Razveljavi« ne sme ostati pod prstom (npr. čez Potrdi)
  function toastSkrij() {
    if (!_toastEl) return;
    var n = _toastEl._n; _toastEl.classList.remove('show'); clearInterval(_toastEl._l);
    setTimeout(function () { if (_toastEl._n !== n || _toastEl.classList.contains('show')) return; _toastEl.classList.remove('z-akcijo'); var b = _toastEl.querySelector('.sc-toast-akc'); if (b) b.remove(); }, 260);
  }
  // Dostopnost modalnih oken: ujemi fokus znotraj okna (Tab kroži) in ga ob
  // zaprtju vrni na element, ki je okno odprl (kot pri velikih ponudnikih).
  function _modalA11y(back) {
    back._prejFokus = document.activeElement; back._prejOpis = fokOpis(back._prejFokus);   // na oknu, ne v eni spremenljivki: okna so lahko odprta drugo nad drugim
    var okno = back.querySelector('.sc-modal');
    var h = back.querySelector('h4');
    if (okno && h && h.textContent) {
      var mid = 'scm-' + Math.random().toString(36).slice(2, 8);
      h.id = mid; okno.setAttribute('aria-labelledby', mid);
    }
  }
  // ── Tipkovnica ── Tab kroži v vrhnjem oknu (z gumbom »Razveljavi« v obvestilu vred): stran pod njim je pokrita.
  // Ponoven izris element, na katerem je tipkovnica, odstrani, skrije ali izklopi in brskalnik bi začel znova na vrhu strani,
  // zato izberemo naslednika: isti id ali iste oznake data-*, čez pol sekunde pa element na istem mestu.
  var FOK_VSI = 'button,[href],input,select,textarea,[tabindex]', _fok = null, _stipko = false, _fokUra = null;
  function fokMoc(e) { return e.tabIndex >= 0 && !e.disabled && !e.closest('[inert]') && (e.checkVisibility ? e.checkVisibility({ checkVisibilityCSS: true }) : e.offsetParent !== null); }
  function fokVidni(kje) { return [].filter.call(kje.querySelectorAll(FOK_VSI), fokMoc); }
  function fokOpis(el) {
    var box = el && el.closest && el !== document.body && el.closest('.okno,.sc-modal,section[id],#side,.topbar'); if (!box) return null;
    var ozn = el.id ? '#' + CSS.escape(el.id) : [].filter.call(el.attributes, function (a) { return /^data-/.test(a.name) && a.name !== 'data-i' && a.name !== 'data-dnd-wired'; }).map(function (a) { return '[' + a.name + '="' + CSS.escape(a.value) + '"]'; }).join('');
    return { el: el, box: box, sel: ozn, mesto: fokVidni(box).indexOf(el) };
  }
  function fokVrni(o, poMestu) {
    if (!o) return false;
    var b = o.el.isConnected && fokMoc(o.el) ? o.el : null, v;
    if (!b && o.el.isConnected && o.el.disabled && !poMestu) return false;   // gumb med shranjevanjem: počaka, da se spet vklopi
    if (!b && o.sel) b = [].find.call(o.box.querySelectorAll(o.sel), fokMoc) || [].find.call(document.querySelectorAll('.sec:not(.hidden) ' + o.sel), fokMoc);
    if (!b && poMestu && o.mesto >= 0) { v = fokVidni(o.box); b = v[Math.min(o.mesto, v.length - 1)]; }
    if (b) try { b.focus({ preventScroll: !poMestu }); } catch (e) {}
    return !!b;
  }
  function fokIsci(o) {
    var od = Date.now(), korak = function () {
      clearTimeout(_fokUra); if (!_stipko || !o || o !== _fok || document.activeElement !== document.body) return;
      var t = Date.now() - od, dela = o.el.isConnected && o.el.disabled;
      if (!fokVrni(o, t > (dela ? 8000 : 500)) && t < 8500) _fokUra = setTimeout(korak, 60);
    };
    korak();
  }
  document.addEventListener('pointerdown', function () { _stipko = false; }, true);
  document.addEventListener('focusin', function (e) { _fok = _stipko ? fokOpis(e.target) : null; });
  document.addEventListener('focusout', function () {
    var o = _fok; setTimeout(function () {
      if (!o || o !== _fok || document.activeElement === o.el) return;
      if (document.activeElement === document.body && !(o.el.isConnected && fokMoc(o.el))) fokIsci(o); else _fok = null;
    }, 0);
  });
  new MutationObserver(function () { if (_stipko && _fok && !_fok.el.isConnected && document.activeElement === document.body) fokIsci(_fok); }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('keydown', function (e) {
    if (!_stipko || !_fok) { _stipko = true; _fok = fokOpis(document.activeElement); }
    var akc = _toastEl && _toastEl.classList.contains('show') && _toastEl.querySelector('.sc-toast-akc');
    if (akc && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && /^z$/i.test(e.key) && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); akc.click(); return; }   // ⌘Z = Razveljavi v obvestilu
    if (e.key !== 'Tab' || document.querySelector('.cs-open,.dk-meni')) return;
    var vsa = document.querySelectorAll('.sc-modal-back.show,.dok-lb'), plast = vsa[vsa.length - 1] || (_okno && !_okno.zapiram && _okno.back); if (!plast) return;
    var f = fokVidni(plast), n = f.length, a = document.activeElement; if (akc) f.push(akc); if (!f.length) { e.preventDefault(); return; }
    var i = f.indexOf(a), kam = null;
    if (i < 0) { if (!plast.contains(a)) kam = e.shiftKey ? f.length - 1 : 0; else if (e.shiftKey && a.matches('.okno,.sc-modal')) kam = f.length - 1; }
    else if (!e.shiftKey && (i === f.length - 1 || i === n - 1)) kam = (i + 1) % f.length;
    else if (e.shiftKey && (!i || i === n)) kam = (i + f.length - 1) % f.length;
    if (kam != null) { e.preventDefault(); f[kam].focus(); }
  }, true);
  // Glavni gumb dobi fokus le ob miški in tipkovnici; na dotik ga dobi okno samo, ker Safari okoli gumba izriše debel obroč
  function modalFokus(okvir, gumb) {
    var m = okvir.querySelector('.sc-modal') || okvir;
    try { if (gumb && matchMedia('(hover:hover)').matches) gumb.focus({ preventScroll: true }); else { m.tabIndex = -1; m.focus({ preventScroll: true }); } } catch (e) {}
  }
  function _modalVrniFokus(back) {
    var el = back._prejFokus; back._prejFokus = null;
    try { if (el && el.focus && document.contains(el)) el.focus({ preventScroll: true }); else if (_stipko && back._prejOpis && !fokVrni(back._prejOpis)) _fok = back._prejOpis; } catch (e) {}
  }
  // Je to okno vrhnje? Esc in Enter veljata samo zanj, ne tudi za okna pod njim.
  function modalVrhnji(back) { var vsa = document.querySelectorAll('.sc-modal-back.show'); return vsa[vsa.length - 1] === back && !document.querySelector('.cs-open'); }   // odprt izbirni seznam: Esc in Enter veljata zanj
  // Okno z obrazcem ali seznamom: naslov in × zgoraj, gumbi spodaj, vmes pomik; na telefonu čez cel zaslon, kot okna s kartic.
  // back = .sc-modal-back z .sc-modal > h4, vsebina, .sc-modal-acts. ×, Esc, klik zraven in [data-no] pokličejo back._koncaj
  // (privzeto zapre; npr. modalVaruj najprej vpraša). Vrne funkcijo, ki okno zapre.
  var _obrazci = [];   // odprta okna z obrazci (zgornje je zadnje): tipkovnica na telefonu gre za njimi
  function obrazecOkno(back, obZaprtju) {
    var m = back.querySelector('.sc-modal'), h = m.querySelector('h4'), pod = m.querySelector('.obr-pod'), glava = document.createElement('div'), telo = document.createElement('div'), done = false;
    m.classList.add('obr'); m.tabIndex = -1; glava.className = 'obr-glava'; telo.className = 'obr-telo';
    glava.innerHTML = '<button type="button" class="doc-x okno-x" aria-label="Zapri" title="Zapri">' + IKO_ZAPRI + '</button>';
    m.insertBefore(glava, m.firstChild); glava.insertBefore(h, glava.firstChild); if (pod) h.after(pod);
    while (glava.nextSibling) telo.appendChild(glava.nextSibling);
    m.appendChild(telo);
    var spor = telo.querySelector('.ur-msg'), akc = m.querySelector('.obr-telo > .sc-modal-acts'); if (spor && akc) akc.insertBefore(spor, akc.firstChild);   // napaka je vidna tudi, ko je obrazec daljši od zaslona
    var o = { back: back, panel: m, telo: telo, morf: true, vvPoln: window.visualViewport ? window.visualViewport.height : 0, sy: window.scrollY };
    function zapri() {
      if (done) return; done = o.zapiram = true; _obrazci = _obrazci.filter(function (x) { return x !== o; }); if (o.ro) o.ro.disconnect();
      back.classList.remove('obr-cel', 'show'); document.removeEventListener('keydown', tipka, true);
      setTimeout(function () { back.remove(); }, 320); _modalVrniFokus(back); if (obZaprtju) obZaprtju();
    }
    function tipka(e) { if (e.key !== 'Escape' || !modalVrhnji(back)) return; e.preventDefault(); e.stopPropagation(); back._koncaj(); }
    back._koncaj = zapri;
    glava.querySelector('.okno-x').addEventListener('click', function () { back._koncaj(); });
    telo.querySelectorAll('[data-no]').forEach(function (b) { b.addEventListener('click', function () { back._koncaj(); }); });
    // klik ob oknu zapre; ne pa, če se je izbira besedila začela v oknu in končala zunaj
    var zunaj = false;
    back.addEventListener('mousedown', function (e) { zunaj = e.target === back; });
    back.addEventListener('click', function (e) { if (e.target === back && zunaj) back._koncaj(); zunaj = false; });
    document.addEventListener('keydown', tipka, true);
    document.body.appendChild(back); _modalA11y(back); _obrazci.push(o);
    if (akc && window.ResizeObserver) { o.ro = new ResizeObserver(function () { m.classList.toggle('obr-dolgo', telo.scrollHeight > telo.clientHeight + 1); }); [telo].concat([].slice.call(telo.children)).forEach(function (x) { o.ro.observe(x); }); }
    void back.offsetWidth; back.classList.add('show');
    // odprto: na telefonu polno ozadje v barvi strani (Safari po njem pobarva pasova zgoraj in spodaj)
    setTimeout(function () { o.morf = false; if (done) return; back.classList.add('obr-cel'); oknoVidno(); }, 460);
    try { m.focus({ preventScroll: true }); } catch (e) {}
    return zapri;
  }
  document.addEventListener('keydown', function (e) {
    var p = e.target; if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.repeat || !p || p.tagName !== 'INPUT') return;
    if (/^(checkbox|radio|file|search)$/.test(p.type) || p.matches('.cs-isci,[data-isci],[data-pk],[list]') || p.closest('form,.vu-modal')) return;
    var o = p.closest('.art-add-new,.sc-modal.obr,.okno'); if (!o) return;
    var g = [].filter.call(o.querySelectorAll(o.matches('.art-add-new') ? '.art-nn-btn' : '.sc-modal-acts > .primary,.obr-akc > .ur-save'), function (b) { return b.offsetParent; });
    if (g.length !== 1) return;
    e.preventDefault();
    if (matchMedia('(pointer:coarse)').matches) p.blur(); else if (!g[0].disabled) g[0].click();
  });
  // Potrditveno okno V PORTALU (namesto brskalnikovega confirm). Vrne Promise<boolean>.
  function potrdiModal(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var danger = !!opts.nevarno;
      var back = document.createElement('div');
      back.className = 'sc-modal-back';
      back.innerHTML = '<div class="sc-modal" role="dialog" aria-modal="true"><h4></h4><p></p><div class="sc-modal-acts"><button type="button" class="sc-modal-btn ghost" data-no></button>' + (opts.druga ? '<button type="button" class="sc-modal-btn ghost" data-druga></button>' : '') + '<button type="button" class="sc-modal-btn ' + (danger ? 'danger' : 'primary') + '" data-yes></button></div></div>';
      back.querySelector('h4').textContent = opts.naslov || 'Potrditev';
      back.querySelector('p').textContent = brezPike(opts.sporocilo);
      if (opts.druga) { back.firstChild.classList.add('tri'); back.querySelector('[data-druga]').textContent = opts.druga; back.querySelector('[data-druga]').addEventListener('click', function (e) { e.stopPropagation(); zapri('druga'); }); }
      back.querySelector('[data-no]').textContent = opts.preklici || 'Prekliči';
      back.querySelector('[data-yes]').textContent = opts.potrdi || 'Potrdi';
      document.body.appendChild(back);
      _modalA11y(back);
      requestAnimationFrame(function () { back.classList.add('show'); });
      var done = false;
      function zapri(val) { if (done) return; done = true; back.classList.remove('show'); document.removeEventListener('keydown', onKey, true); setTimeout(function () { if (back.parentNode) back.parentNode.removeChild(back); }, 180); _modalVrniFokus(back); resolve(val); }
      function onKey(e) { if (!modalVrhnji(back) || e.repeat) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zapri(false); } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') zapri(true); }   // Enter na »Prekliči« prekliče
      back.querySelector('[data-no]').addEventListener('click', function (e) { e.stopPropagation(); zapri(false); });
      back.querySelector('[data-yes]').addEventListener('click', function (e) { e.stopPropagation(); zapri(true); });
      back.addEventListener('click', function (e) { if (e.target === back) zapri(false); });
      document.addEventListener('keydown', onKey, true);
      modalFokus(back, back.querySelector('[data-yes]'));
    });
  }
  // Vnosno okno (nadomešča window.prompt) — vrne niz ali null (preklic).
  // Okno z vnosi: klik zraven ali Esc ga ne zapre, če je kaj spremenjeno (kot okna z oknoKoncaj)
  function modalVaruj(back, zapri) {
    var stanje = function () { return [].map.call(back.querySelectorAll('input,select,textarea'), function (x) { return x.type === 'file' ? x.files.length : x.type === 'checkbox' ? x.checked : x.value; }).join('\u0001'); }, zac = stanje(), vprasa = false;
    var okvir = back.closest ? back.closest('.sc-modal-back') || back : back; okvir._neshranjeno = function () { return stanje() !== zac; };
    return async function () {
      var da = okvir.querySelector('[data-yes]'); if (vprasa || (da && da.disabled)) return;   // shranjevanje že teče: uspešno okno zapre samo
      if (stanje() !== zac) { vprasa = true; var ok = await potrdiModal({ naslov: 'Zavrzi spremembe?', potrdi: 'Zavrzi', preklici: 'Nazaj', nevarno: true }); vprasa = false; if (!ok) return; }
      zapri();
    };
  }
  function imeManjka(v) { return v ? '' : 'Vpiši ime.'; }   // vnesiModal: preveri
  function imeCisto(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }   // »Nadvložek  M« in »Nadvložek M« sta isti artikel
  function istoIme(a, b) { return imeCisto(a).toLowerCase() === imeCisto(b).toLowerCase(); }
  function vnesiModal(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var back = document.createElement('div');
      back.className = 'sc-modal-back';
      back.innerHTML = '<div class="sc-modal" role="dialog" aria-modal="true"><h4></h4><p></p><label class="ur-f vm-polje"><span></span><input type="text" class="sc-modal-input"></label><p class="ur-msg" data-msg></p><div class="sc-modal-acts">' +
        (opts.odstrani ? '<button type="button" class="sc-modal-btn danger" data-odstrani></button>' : '') + '<button type="button" class="sc-modal-btn ghost" data-no></button><button type="button" class="sc-modal-btn primary" data-yes></button></div></div>';
      back.querySelector('h4').textContent = opts.naslov || 'Vnos';
      var pEl = back.querySelector('p'); if (opts.sporocilo) pEl.textContent = opts.sporocilo; else pEl.style.display = 'none';
      var inp = back.querySelector('.sc-modal-input');
      inp.value = opts.privzeto || ''; if (opts.placeholder) inp.placeholder = opts.placeholder;
      var oz = back.querySelector('.vm-polje span'); if (opts.oznaka) oz.textContent = opts.oznaka; else { oz.remove(); inp.setAttribute('aria-label', opts.naslov || 'Vnos'); }
      if (opts.stevke) { inp.inputMode = 'numeric'; inp.autocomplete = 'off'; inp.maxLength = opts.stevke; inp.addEventListener('input', function () { var v = inp.value.replace(/\D/g, ''); if (v !== inp.value) inp.value = v; }); }
      var potrdi = function () { var n = opts.preveri && opts.preveri(inp.value.trim()); if (n) { napakaObr(back.querySelector('[data-msg]'), n, inp); return; } zapri(inp.value); };
      if (opts.odstrani) { var od = back.querySelector('[data-odstrani]'); od.textContent = opts.odstrani; od.addEventListener('click', function (e) { e.stopPropagation(); zapri(''); }); }
      back.querySelector('[data-no]').textContent = opts.preklici || 'Prekliči';
      back.querySelector('[data-yes]').textContent = opts.potrdi || 'Shrani';
      document.body.appendChild(back);
      _modalA11y(back);
      requestAnimationFrame(function () { back.classList.add('show'); });
      var done = false;
      function zapri(val) { if (done) return; done = true; back.classList.remove('show'); document.removeEventListener('keydown', onKey, true); setTimeout(function () { if (back.parentNode) back.parentNode.removeChild(back); }, 180); _modalVrniFokus(back); resolve(val); }
      var koncaj = modalVaruj(back, function () { zapri(null); });   // klik zraven ali Esc ne zavrže vpisanega besedila
      function onKey(e) { if (!modalVrhnji(back)) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); koncaj(); } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); if (!e.repeat) potrdi(); } }
      back.querySelector('[data-no]').addEventListener('click', function (e) { e.stopPropagation(); zapri(null); });
      back.querySelector('[data-yes]').addEventListener('click', function (e) { e.stopPropagation(); potrdi(); });
      back.addEventListener('click', function (e) { if (e.target === back) koncaj(); });
      document.addEventListener('keydown', onKey, true);
      setTimeout(function () { inp.focus(); inp.select(); }, 60);
    });
  }
  // ── Enotni spustni meniji (custom select) po standardu portala ──────────
  // Nativni <select> ostane (skrit) — vsa obstoječa logika (value/change) dela naprej.
  // Končni ↓/↑ v besedilu možnosti nariše kot SVG: znak iz pisave sedi na osnovni črti
  // in je videti zamaknjen navzdol. Nativni <option> obdrži znak (rezerva brez JS).
  var CS_SMER = { '↓': '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="6 13 12 19 18 13"/>',
                  '↑': '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="6 11 12 5 18 11"/>' };
  function csNapis(el, besedilo) {
    var m = /^(.*\S)\s*([↓↑])$/.exec(besedilo || '');
    el.textContent = m ? m[1] : (besedilo || '');
    if (m) el.insertAdjacentHTML('beforeend', '<svg class="cs-smer" role="img" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-label="' + (m[2] === '↓' ? 'padajoče' : 'naraščajoče') + '">' + CS_SMER[m[2]] + '</svg>');
  }
  function iskKljuc(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); }   // »cistilni« najde »Čistilni«
  // Iskalna polja: vse vpisane besede, v poljubnem vrstnem redu (»slon 1800« najde list 1800/2026 Hotela Slon)
  function iskBesede(v) { return iskKljuc(v).split(/\s+/).filter(Boolean); }
  function iskUjema(besede, t) { if (!besede.length) return true; var k = iskKljuc(t); return besede.every(function (b) { return k.indexOf(b) >= 0; }); }
  // »5« ali »5/2027« je natanko ta list (sicer ga skrijejo 15/2027, 1852/2027 …)
  function iskStevilka(besede, st) {
    var d = String(st || '').split('/'), leto = d[1] || '';
    return besede.some(function (b) { var m = /^0*(\d+)(?:\/(\d*))?$/.exec(b), y = (m && m[2]) || ''; return !!m && m[1] === d[0] && (leto.indexOf(y) === 0 || leto.slice(-y.length) === y); });
  }
  function olepsajSelect(sel) {
    try {
      if (!sel || sel._cs || sel.multiple || sel.dataset.noCs === '1') return;
      var wrap = document.createElement('div'); wrap.className = 'cs';
      if (sel.id) wrap.dataset.za = sel.id;   // za slog (npr. postavitev orodne vrstice na telefonu)
      sel.parentNode.insertBefore(wrap, sel); wrap.appendChild(sel);
      var trig = document.createElement('button'); trig.type = 'button'; trig.className = 'cs-trigger';
      trig.innerHTML = '<span class="cs-val"></span><span class="cs-arr" aria-hidden="true"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span>';
      wrap.appendChild(trig);
      if (sel.closest && sel.closest('.ur-post')) trig.tabIndex = -1;   // vrstica postavke: Tab/puščice iPhona med količinami
      sel._cs = true; sel.classList.add('cs-native'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true'); sel.focus = function (o) { trig.focus(o); };
      var valEl = trig.querySelector('.cs-val'), nap = sel.closest('label'), imeP = sel.getAttribute('aria-label') || (nap && nap.firstElementChild && nap.firstElementChild.tagName === 'SPAN' ? nap.firstElementChild.textContent : (sel.labels && sel.labels[0] || {}).textContent) || '';
      function syncVal() { var o = sel.options[sel.selectedIndex]; csNapis(valEl, o ? o.textContent : ''); if (imeP) trig.setAttribute('aria-label', imeP + ': ' + (o ? o.textContent : '')); trig.classList.toggle('neizbrano', !!o && !o.value && /^Izberi /.test(o.textContent)); }
      syncVal();
      var panel = null, isci = null, pod = null, meri = null, polna = 0;
      trig.setAttribute('aria-haspopup', 'listbox'); trig.setAttribute('aria-expanded', 'false');
      function zapri(fokus) {
        if (panel) { panel.remove(); panel = null; isci = null; }
        if (pod) { pod.remove(); pod = null; }
        if (meri) { meri.disconnect(); meri = null; }
        wrap.classList.remove('cs-open'); trig.setAttribute('aria-expanded', 'false');
        trig.removeAttribute('aria-activedescendant'); document.removeEventListener('mousedown', ven, true); document.removeEventListener('keydown', tipka, true); document.removeEventListener('scroll', sledi, true); window.removeEventListener('resize', sledi);
        if (fokus) trig.focus({ preventScroll: true });
      }
      function ven(e) { if (!wrap.contains(e.target)) zapri(); }
      function sledi(e) {   // seznam v vrhnji plasti gre za gumbom; ko se gumb v oknu skrije pod rob, se zapre
        if (!panel || (e.target.nodeType && panel.contains(e.target))) return;
        var q = trig.getBoundingClientRect(), nad = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
        if (nad && wrap.contains(nad)) postavi(); else zapri();
      }
      // telefon: seznam v oknu sega le do vidnega roba okna, sicer zadnjih možnosti ni mogoče doseči; ob odprtju se obrazec po potrebi pomakne
      function vOknu(premik) {
        var telo = wrap.closest('.okno-telo,.sc-modal-back'); if (!telo) return;
        var rob = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--spodaj')) || 12, treba = Math.min(polna, 260);
        var prostor = function () { return telo.getBoundingClientRect().bottom - rob - wrap.getBoundingClientRect().bottom - 5; }, je = prostor();
        if (!pod) { pod = document.createElement('i'); pod.className = 'cs-pod'; wrap.appendChild(pod); }   // drži prostor pod gumbom, da se obrazec med iskanjem ne premika
        if (premik && je < treba) { pod.style.height = 5 + polna + rob + 'px'; telo.scrollTop += Math.ceil(treba - je); je = prostor(); }
        var v = Math.max(140, Math.min(polna, je)); panel.style.maxHeight = v + 'px'; pod.style.height = 5 + v + rob + 'px';
      }
      function postavi(premik) {
        var okv = wrap.closest('.okno,.sc-modal'), q = wrap.getBoundingClientRect(), rob = okv ? okv.getBoundingClientRect() : { left: 0, right: document.documentElement.clientWidth }, s = panel.style;
        var desno = rob.right - 12 - q.left, levo = q.right - rob.left - 12, vrhnja = panel.popover === 'manual';
        s.maxWidth = Math.max(q.width, Math.min(340, Math.max(desno, levo > desno ? levo : 0))) + 'px'; if (vrhnja) s.minWidth = q.width + 'px';
        var naDesno = panel.offsetWidth > desno && levo > desno; panel.classList.toggle('cs-desno', naDesno);
        s.maxHeight = s.height = ''; if (!isci || !isci.value) polna = panel.offsetHeight;   // višina celega seznama, ne zadetkov iskanja
        if (!vrhnja) { vOknu(premik); return; }
        var H = window.innerHeight, spodaj = H - q.bottom - 17, zgoraj = q.top - 17, gor = polna > spodaj && zgoraj > spodaj;
        s.maxHeight = Math.min(polna, gor ? zgoraj : spodaj) + 'px'; if (gor) s.height = s.maxHeight;
        s.left = (naDesno ? q.right - panel.offsetWidth : q.left) + 'px'; s.top = gor ? 'auto' : q.bottom + 5 + 'px'; s.bottom = gor ? H - q.top + 5 + 'px' : 'auto';
        panel.classList.toggle('cs-gor', gor);
      }
      function vidne() { return [].filter.call(panel.querySelectorAll('.cs-opt:not(.dis)'), function (x) { return !x.hidden; }); }
      function oznaci(it) {
        var s = panel.querySelector('.cs-opt.akt'); if (s) s.classList.remove('akt');
        if (it) { it.classList.add('akt'); it.scrollIntoView({ block: 'nearest' }); (isci || trig).setAttribute('aria-activedescendant', it.id); }
      }
      function izberi(it) { sel.selectedIndex = parseInt(it.dataset.i, 10); syncVal(); sel.dispatchEvent(new Event('change', { bubbles: true })); zapri(); }
      function tipka(e) {
        if (e.key === 'Escape') { e.preventDefault(); zapri(true); return; }
        if (e.key === 'Tab') { zapri(); return; }
        var v = vidne(), i = v.indexOf(panel.querySelector('.cs-opt.akt'));
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); oznaci(v[Math.max(0, Math.min(v.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]); }
        else if (e.key === 'Enter' || (e.key === ' ' && !isci)) { e.preventDefault(); e.stopPropagation(); if (v[i]) { izberi(v[i]); trig.focus({ preventScroll: true }); } }
        else if (!isci && (e.key === 'Home' || e.key === 'End')) { e.preventDefault(); oznaci(v[e.key === 'Home' ? 0 : v.length - 1]); }
        else if (!isci && e.key.length === 1 && !e.ctrlKey && !e.metaKey) { e.preventDefault(); var c = iskKljuc(e.key); oznaci(v.slice(i + 1).concat(v).find(function (x) { return iskKljuc(x.textContent).indexOf(c) === 0; }) || v[i]); }   // črka: naslednja možnost, ki se z njo začne
      }
      function odpri() {
        if (panel) { zapri(); return; }
        if (sel.disabled) return;
        panel = document.createElement('div'); panel.className = 'cs-panel'; panel.setAttribute('role', 'listbox');
        if (sel.options.length > 12) {   // dolg seznam (stranke, artikli, zaposleni): polje za iskanje na vrhu
          panel.classList.add('cs-dolg');
          isci = document.createElement('input'); isci.type = 'text'; isci.className = 'cs-isci'; isci.placeholder = 'Išči …';
          isci.setAttribute('aria-label', 'Išči'); isci.autocomplete = 'off'; isci.spellcheck = false; isci.setAttribute('autocapitalize', 'off'); isci.enterKeyHint = 'done';
          ['input', 'change', 'keyup'].forEach(function (t) { isci.addEventListener(t, function (e) { e.stopPropagation(); }); });   // obrazec okoli izbirnika iskanja ne sme šteti za vnos
          isci.addEventListener('input', function () {
            var q = iskBesede(isci.value), prva = null;
            [].forEach.call(panel.querySelectorAll('.cs-opt'), function (it) {
              it.hidden = !!q.length && (!sel.options[it.dataset.i].value || !q.every(function (b) { return it._k.indexOf(b) >= 0; }));
              if (!it.hidden && !prva && !it.classList.contains('dis')) prva = it;
            });
            panel.querySelector('.cs-nic').hidden = !!prva;
            oznaci(q.length ? prva : null); panel.scrollTop = 0;
          });
          panel.appendChild(isci);
        }
        for (var i = 0; i < sel.options.length; i++) {
          var o = sel.options[i];
          var it = document.createElement('div'); it.className = 'cs-opt' + (i === sel.selectedIndex ? ' sel akt' : '') + (o.disabled ? ' dis' : '');
          it.id = 'cso' + i; it.setAttribute('role', 'option'); it.setAttribute('aria-selected', i === sel.selectedIndex ? 'true' : 'false');
          csNapis(it, o.textContent); it.dataset.i = i; if (isci) it._k = iskKljuc(o.textContent); panel.appendChild(it);
        }
        if (isci) { var nic = document.createElement('div'); nic.className = 'cs-nic'; nic.hidden = true; nic.textContent = 'Ni zadetkov'; panel.appendChild(nic); }
        panel.addEventListener('mousedown', function (e) { if (e.target === isci) return; e.preventDefault(); var it = e.target.closest('.cs-opt'); if (!it || it.classList.contains('dis')) return; izberi(it); });
        wrap.appendChild(panel); wrap.classList.add('cs-open'); trig.setAttribute('aria-expanded', 'true');
        if (panel.showPopover && matchMedia('(min-width:561px)').matches) { panel.popover = 'manual'; panel.showPopover(); document.addEventListener('scroll', sledi, true); window.addEventListener('resize', sledi); }   // okno bi seznam odrezalo
        else if (window.ResizeObserver && wrap.closest('.okno')) { meri = new ResizeObserver(function () { requestAnimationFrame(function () { if (panel) postavi(document.activeElement !== isci); }); }); meri.observe(wrap.closest('.okno')); }   // tipkovnica okno skrči in spet razširi
        postavi(true);
        var s = panel.querySelector('.cs-opt.sel'); if (s) s.scrollIntoView({ block: 'nearest' });
        document.addEventListener('mousedown', ven, true); document.addEventListener('keydown', tipka, true);
        if (isci && !matchMedia('(pointer:coarse)').matches) isci.focus({ preventScroll: true });   // na dotik tipkovnica ne skoči sama
      }
      trig.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); odpri(); });
      // onemogočen izbirnik (npr. med klicem): tudi lepši gumb
      var dis = function () { trig.disabled = sel.disabled; wrap.classList.toggle('cs-dis', sel.disabled); if (sel.disabled) zapri(); };
      dis(); try { new MutationObserver(dis).observe(sel, { attributes: true, attributeFilter: ['disabled'] }); } catch (e) {}
      sel.addEventListener('change', syncVal);
      try {   // vrednost, nastavljena iz kode, osveži tudi napis
        var op = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
        Object.defineProperty(sel, 'value', { configurable: true, get: function () { return op.get.call(sel); }, set: function (v) { op.set.call(sel, v); syncVal(); } });
      } catch (e) {}
      try { var mo = new MutationObserver(syncVal); mo.observe(sel, { childList: true, attributes: true, attributeFilter: ['value'] }); } catch (e) {}
    } catch (e) {}
  }
  function olepsajVse(root) { (root || document).querySelectorAll('select:not(.cs-native)').forEach(olepsajSelect); }
  function zazeniCustomSelecte() {
    olepsajVse(document);
    try {
      var mo = new MutationObserver(function (muts) {
        muts.forEach(function (m) {
          (m.addedNodes || []).forEach(function (n) {
            if (n.nodeType !== 1) return;
            if (n.tagName === 'SELECT') olepsajSelect(n);
            else if (n.querySelectorAll) n.querySelectorAll('select:not(.cs-native)').forEach(olepsajSelect);
          });
        });
      });
      mo.observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
  }

  /* ══════════ STRANKE (osebje) ══════════ */
  let ARTSTEVILO = {};
  function fmtKg(kg) { return tezaFmt(kg); }
  function fmtTona(kg) { return tezaFmt(kg); }
  function kgPoStrankiMesec() {
    const z = slo(), y = z.getFullYear(), m = z.getMonth(), map = {};
    LISTI.forEach(l => {
      const d = new Date(String(l.doc_date || '') + 'T00:00:00');
      if (d.getFullYear() === y && d.getMonth() === m) map[l.org_id] = (map[l.org_id] || 0) + (parseFloat(l.weight_kg) || 0);
    });
    return map;
  }
  async function risiStranke() {
    if (OSEBJE) { const b = $('novaStrankaBtn'); if (b) b.classList.remove('hidden'); }
    render();
  }
  function render() {
    var _sy = window.scrollY;
    _strVKosu = false;
    const q = iskBesede($('search').value);
    const kgm = kgPoStrankiMesec();
    // razvrstitev strank (skupna nastavitev; velja tudi za Cenik) — po prometu ali abecedno
    const ss = $('strankeSort'); if (ss) ss.value = custOrderMode();
    { const kp = $('strKosPov'); if (kp) kp.classList.toggle('hidden', !OSEBJE || !sme('stranke', 'w')); }
    let list = q.length ? ORGSEZNAM.filter(o => iskUjema(q, o.name + ' ' + (o.legal_name || ''))) : ORGSEZNAM.slice();
    list = razvrstiStranke(list, custOrderMode(), kgm);
    const skupajKg = ORGSEZNAM.reduce((s, o) => s + (kgm[o.id] || 0), 0);
    $('count').textContent = sklonStrank(ORGSEZNAM.length) + (LISTI_NAPAKA ? '' : ' · ' + fmtKg(skupajKg) + ' opranega ta mesec');
    if (!list.length) {
      $('content').innerHTML = '<div class="rows"><div class="empty"><h3>' + (ORGSEZNAM.length ? 'Ni zadetkov' : 'Še ni strank') + '</h3></div></div>';
      oknoPoIzrisu();
      return;
    }
    const naj = Math.max(...ORGSEZNAM.map(o => kgm[o.id] || 0), 1);
    $('content').innerHTML = '<div class="str-stolpci"><span>' + sklonStrank(list.length) + '</span><span class="ss-cen">Cenik</span><span class="ss-pct">Delež</span><span class="ss-num">Teža, ' + slo().toLocaleDateString('sl-SI', { month: 'long' }) + '</span></div><div class="rows">' + list.map((o, i) => {
      const kg = kgm[o.id] || 0;
      const _cen = cenikStrankeIme(o.id), _naz = lepNaziv(o.legal_name || '');
      return `<div class="lcell"><button class="row" type="button" data-id="${o.id}" data-i="${i}" style="${naslovnica(null, o.id)}" aria-expanded="false">
      <span><span class="row-name"><span class="row-nm">${escape_(o.name)}</span></span><br><span class="row-legal" title="${escape_(o.legal_name || '')}">${_naz.toLowerCase() === String(o.name || '').trim().toLowerCase() ? '' : escape_(_naz)}</span><span class="row-cenik" data-cenik-org="${o.id}"${_cen ? '' : ' hidden'}>${escape_(_cen)}</span></span>
      <span class="row-pct">${kg ? (Math.round(kg / skupajKg * 1000) / 10).toLocaleString('sl-SI') + '\u00a0%' : ''}</span>
      <span class="num${kg ? '' : ' nic'}">${LISTI_NAPAKA ? '' : fmtKg(kg)}</span>
      <span class="chev" aria-hidden="true">›</span>
    </button><div class="arts" id="a${i}"></div></div>`;
    }).join('') + '</div>';
    document.querySelectorAll('#content .row').forEach(b => { b.addEventListener('click', () => toggle(b)); strankaPredNalozi(b); });
    vrsticaOznaci($('content'));
    zagotoviBarve();
    oknoPoIzrisu();
    requestAnimationFrame(function () { window.scrollTo(0, _sy); });
  }
  $('search').addEventListener('input', render);
  { const ss = $('strankeSort'); if (ss) { ss.value = custOrderMode(); ss.addEventListener('change', function () { try { localStorage.setItem('sc-cust-order', ss.value); } catch (e) {} shraniNastavitve(); render(); }); } }
  { const b = $('novaStrankaBtn'); if (b) b.addEventListener('click', () => novaStranka()); }

  // Stranka se odpre v OKNU (prej se je razprla v mreži). Artikli se naložijo PRED
  // odprtjem — okno zraste naravnost v končno velikost, namesto da bi se odprlo prazno
  // (»Nalagam …«) in se artikli pojavili šele za njim.
  function strankaNalozi(btn) {
    const box = $('a' + btn.dataset.i);
    if (!box) return Promise.resolve();
    box._kartica = btn;   // značko »Splošni cenik« sinhroniziramo na kartici, ne na sosednjem elementu (ta je v oknu drug)
    if (box.dataset.loaded) return Promise.resolve();
    if (!box._nalaganje) {
      // loaded nastavi risiArtikleBox sam, le ob uspehu — po napaki se ob naslednjem odprtju poskusi znova.
      box._nalaganje = risiArtikleBox(box, btn.dataset.id, true)
        .then(null, function () {})
        .then(function () { box._nalaganje = null; });
    }
    return box._nalaganje;
  }
  async function toggle(btn) {
    if (_okno || btn._nalagam) return;
    const box = $('a' + btn.dataset.i), najdi = () => document.querySelector('#content .row[data-id="' + String(btn.dataset.id).replace(/"/g, '\\"') + '"]');
    if (!box.dataset.loaded) {
      btn._nalagam = true; btn.classList.add('nalaga'); _vrstaKlik = btn.dataset.id;
      await strankaNalozi(btn);
      btn._nalagam = false; btn.classList.remove('nalaga');
      const b = vrsticaZdaj(btn, najdi); if (!b) return;
      if (b !== btn) { const nov = $('a' + b.dataset.i); box.id = nov.id; nov.replaceWith(box); btn = b; }   // seznam je izrisan na novo: že naložena vsebina gre k novi kartici
    } else _vrstaKlik = null;
    box._kartica = btn;
    oknoOdpri(btn, box, najdi, {
      obZaprtju: () => { if (box.querySelector('[data-e-naziv]')) { delete box.dataset.loaded; box.innerHTML = ''; } }   // zaprto med urejanjem: naslednjič spet podatki
    });
  }
  // Ko se miška za trenutek ustavi nad kartico, začni nalagati artikle — do klika so
  // navadno že pripravljeni. Zamik, da prelet čez mrežo ne sproži desetin poizvedb.
  function strankaPredNalozi(btn) {
    var t = null;
    btn.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'mouse') return; t = setTimeout(function () { strankaNalozi(btn); }, 140); });
    btn.addEventListener('pointerleave', function () { clearTimeout(t); });
    btn.addEventListener('pointerdown', function () { strankaNalozi(btn); });   // dotik: začni že ob pritisku
  }
  // brezPomika: nalaganje v ozadju (pred odprtjem okna) — ne vračaj strani na staro višino,
  // sicer bi te med drsenjem vrglo nazaj, ko se nalaganje konča.
  async function risiArtikleBox(box, orgId, brezPomika) {
    var _sy = window.scrollY;
    // ob osvežitvi (box že ima vsebino) ne pokaži »Nalagam« — brez utripa
    if (!box.dataset.loaded) box.innerHTML = NALAGANJE;
    const org = ORGSEZNAM.find(o => o.id === orgId) || {}, danes = danes10(), ta = { od: danes.slice(0, 8) + '01', doo: danes };
    // vse hkrati: artikli, skupno število opranih kosov po artiklih (vseh časov), znesek tega meseca in odprte reklamacije
    const dodP = Promise.all([sb.rpc('stranka_kosi', { p_org: orgId }), arhSmeCene() ? fakZberi(ta.od, ta.doo, [orgId]) : null,
      sme('reklamacije', 'r') ? sb.from('reklamacije').select('id,stanje').eq('org_id', orgId).is('deleted_at', null) : null]
      .map(function (p) { return Promise.resolve(p).then(null, function () { return null; }); }));
    const r = (await Promise.all([sb.from('articles').select('id,org_id,name,cena_sifra,sort_order,teza,aktiven,viden_app,umik_od').eq('org_id', orgId).eq('aktiven', true).is('umik_od', null).order('sort_order').order('id'), nalozicenik()]))[0];
    if (r.error) { if (!box.dataset.loaded) box.innerHTML = '<p class="meta">' + escape_(napakaBesedilo(r.error)) + '</p>'; else toast(napakaBesedilo(r.error)); return; }
    const arts = r.data || [];
    // isti vrstni red kot v Ceniku: razvrsti po sort_order povezane cene (pricelist)
    arts.sort(function (a, b) {
      var pa = (a.cena_sifra != null && CENIKMAP && CENIKMAP[a.cena_sifra]) ? CENIKMAP[a.cena_sifra].sort_order : null;
      var pb = (b.cena_sifra != null && CENIKMAP && CENIKMAP[b.cena_sifra]) ? CENIKMAP[b.cena_sifra].sort_order : null;
      if (pa != null && pb != null && pa !== pb) return pa - pb;
      if (pa != null && pb == null) return -1;
      if (pa == null && pb != null) return 1;
      return (a.name || '').localeCompare(b.name || '', 'sl');
    });
    var kosMap = {}, dod = await dodP;
    if (dod[0] && !dod[0].error) (dod[0].data || []).forEach(function (x) { kosMap[x.article_id] = Number(x.kosov) || 0; });
    var mesecIme = slo().toLocaleDateString('sl-SI', { month: 'long' }), kgZdaj = kgPoStrankiMesec()[orgId];
    var povez = kgZdaj ? [['', 'Teža, ' + mesecIme, fmtKg(kgZdaj)]] : [], nListov = LISTI.filter(function (l) { return l.org_id === orgId; }).length, fg = dod[1] && dod[1].skupine && dod[1].skupine[0], rekl = (dod[2] && dod[2].data) || [], nRekl = rekl.length, nOdp = rekl.filter(function (r) { return r.stanje === 'odprta'; }).length;
    if (OSEBJE && nListov) povez.push(['listi', 'Spremni listi', LISTI_DELNI ? '' : stevilo(nListov)]);
    if (fg && fg.bruto) povez.push(['fak', 'Faktura, ' + mesecIme, cenaFmt(fg.bruto) + ' z DDV']);
    if (nRekl) povez.push(['rekl', 'Reklamacije', nOdp === nRekl ? reklOdprtih(nOdp) : stevilo(nRekl) + (nOdp ? ' · ' + reklOdprtih(nOdp) : '')]);
    const meta = [org.address ? escape_(org.address) : '', org.vat_id ? 'Davčna številka <b>' + escape_(org.vat_id) + '</b>' : ''].filter(Boolean).map(function (v) { return '<span>' + v + '</span>'; }).join('');
    let html = '<div class="str-glava"><p class="meta">' + meta + '</p>' + (OSEBJE ? '<button type="button" class="btn btn-alt str-edit" aria-label="Uredi podatke stranke">Uredi</button>' : '') + '</div>' +
      (povez.length ? '<div class="str-pov">' + povez.map(function (v) { return v[0] ? '<button type="button" class="str-pov-v" data-str-pov="' + v[0] + '"><span>' + v[1] + '</span><b>' + v[2] + '</b><span class="chev" aria-hidden="true">›</span></button>' : '<div class="str-pov-v"><span>' + v[1] + '</span><b>' + v[2] + '</b><span class="chev" aria-hidden="true">›</span></div>'; }).join('') + '</div>' : '');
    function idOznaka(a) {
      const k = (a.cena_sifra != null && CENIKMAP[a.cena_sifra]) ? CENIKMAP[a.cena_sifra].koda : null;
      return k ? '<span class="art-id">' + escape_(normId(k)) + '</span>' : '<span class="art-id art-id-none">brez šifre</span>';
    }
    // seznam artiklov z urejanjem teže (teža je NA ARTIKLU — pri vsaki stranki svoja)
    function tezaOznaka(a, idx) {
      if (OSEBJE) {
        var tv = tezaVnos(a.teza);
        return '<span class="str-art-teza"><input type="text" inputmode="decimal" class="str-teza-in" data-idx="' + idx + '" value="' + escape_(tv) + '" placeholder="0,00" aria-label="Teža na kos v kg: ' + escape_(a.name || '') + '"></span>';
      }
      return '<span class="str-art-teza u-sub">' + (a.teza != null && a.teza !== '' ? fmtTeza(a.teza) : '') + '</span>';
    }
    function kosovOznaka(a) {
      var n = kosMap[a.id] || 0;
      return '<span class="str-art-kos">' + (n ? '<span class="kos-b">oprano </span>' + stevilo(n) : '') + '</span>';
    }
    function appOznaka(a, idx) {
      var on = a.viden_app !== false;
      if (OSEBJE) return '<label class="str-art-app"><input type="checkbox" class="str-app-chk" data-idx="' + idx + '"' + (on ? ' checked' : '') + ' aria-label="V aplikaciji: ' + escape_(a.name || '') + '"></label>';
      return on ? '' : '<span class="str-art-app off" title="Skrit v aplikaciji">skrit</span>';
    }
    var artRows = arts.map(function (a, i) {
      return '<div class="str-art">' + idOznaka(a) + '<span class="str-art-nm">' + escape_(a.name || '') + '</span>' + kosovOznaka(a) + tezaOznaka(a, i) + appOznaka(a, i) + '</div>';
    }).join('');
    var _imaKos = Object.keys(kosMap).length > 0;
    html += '<div class="str-arts' + (_imaKos ? '' : ' brez-kos') + '">' + (arts.length ? '<div class="str-art str-art-h"><span class="str-art-nm">' + sklonArtiklov(arts.length) + '</span><span class="str-art-kos">' + (_imaKos ? 'Oprano' : '') + '</span><span class="str-art-teza">Teža (kg)</span><span class="str-art-app">V aplikaciji</span></div>' + artRows : '<p class="meta">Brez artiklov v ceniku</p>') + '</div>';
    if (OSEBJE && sme('artikli')) html += `<p class="art-cenik-hint"><button type="button" class="art-to-cenik" data-org="${orgId}">Uredi v Ceniku ›</button></p>`;
    if (OSEBJE) html += '<div class="str-rfid"></div>';
    box.innerHTML = html;
    if (OSEBJE) rfStrankaBlok(box.querySelector('.str-rfid'), orgId);
    if (OSEBJE) {
      { const eb = box.querySelector('.str-edit'); if (eb) eb.addEventListener('click', e => { e.stopPropagation(); urediStranko(box, orgId, eb); }); }
      box.querySelectorAll('[data-str-pov]').forEach(function (b) { b.addEventListener('click', function (e) {
        e.stopPropagation(); var kam = b.dataset.strPov;
        if (kam === 'listi') arhivZa(orgId);
        else if (kam === 'rekl') reklZa(org.name || '', nOdp === nRekl ? 'odprte' : 'vse');
        else { oknoZapri(true); $('fakOd').value = ta.od; $('fakDo').value = ta.doo; strankeFilter('fakOrg').value = orgId; $('fakOrg').dispatchEvent(new Event('change')); pojdi('fakture'); }
      }); });
      { const cl = box.querySelector('.art-to-cenik'); if (cl) cl.addEventListener('click', e => { e.stopPropagation(); var pre = strankaSkupina(orgId); _artOpen = {}; if (pre) _artOpen[pre] = true; pojdi('artikli'); }); }
      box.querySelectorAll('.str-teza-in').forEach(function (inp) {
        inp.addEventListener('click', function (e) { e.stopPropagation(); });
        inp.addEventListener('change', async function () {
          var a = arts[+inp.dataset.idx]; if (!a) return;
          var teza = vnosStevilo(inp.value), prej = tezaVnos(a.teza);
          if (teza != null && isNaN(teza)) { toast('Neveljavna teža.'); inp.value = prej; return; }
          var e1 = (await sb.from('articles').update({ teza: teza }).eq('id', a.id)).error;
          if (e1) { toast(napakaBesedilo(e1)); inp.value = prej; return; }
          a.teza = teza; inp.value = tezaVnos(teza);
          (CLANI_VSI || []).forEach(function (x) { if (x.id === a.id) x.teza = teza; });
          zivListi();   // baza je preračunala težo na vseh listih stranke
          logDodaj('Artikli', 'Urejeno', 'Teža »' + (a.name || '') + '« · ' + (teza != null ? tezaFmt(teza) : '—'));
          toast('Teža je shranjena.');
        });
      });
      box.querySelectorAll('.str-app-chk').forEach(function (chk) {
        chk.addEventListener('click', function (e) { e.stopPropagation(); });
        chk.addEventListener('change', async function () {
          var a = arts[+chk.dataset.idx]; if (!a) return;
          var val = chk.checked;
          var e1 = (await sb.from('articles').update({ viden_app: val }).eq('id', a.id)).error;
          if (e1) { toast(napakaBesedilo(e1)); chk.checked = !val; return; }
          a.viden_app = val;
          (CLANI_VSI || []).forEach(function (x) { if (x.id === a.id) x.viden_app = val; });
          logDodaj('Artikli', 'Urejeno', (val ? 'Viden v aplikaciji' : 'Skrit v aplikaciji') + ' · »' + (a.name || '') + '«');
          toast(val ? 'Artikel viden v aplikaciji.' : 'Artikel skrit v aplikaciji.');
        });
      });
    }
    // sinhroniziraj značko »Splošni cenik« na vrstici stranke (živo, ob vsaki spremembi artiklov)
    try {
      var _row = box._kartica || box.previousElementSibling;
      if (_row && _row.classList && _row.classList.contains('row')) {
        if (CLANI) { CLANI_VSI = CLANI_VSI.filter(function (a) { return a.org_id !== orgId || a.aktiven === false || a.umik_od; }).concat(arts); claniVelja(); }
        var _cn = _row.querySelector('.row-cenik'); if (_cn) { var _t = cenikStrankeIme(orgId); _cn.textContent = _t; _cn.hidden = !_t; }
        if (_okno && _okno.vsebina === box) oknoGlava();
      }
    } catch (e) {}
    box.dataset.loaded = '1';
    if (!brezPomika) requestAnimationFrame(function () { window.scrollTo(0, _sy); });
  }
  // Cenik stranke v obrazcu (nova in obstoječa): vsi ceniki z artikli in »Brez cenika«
  const imeCenika = k => k === 'SC' ? 'Splošni cenik' : imeSkupine(k);
  function cenikMoznosti(grupe, izbran, lasten) {
    const kljuci = Object.keys(grupe).filter(k => k !== '—' && (grupe[k] || []).length)
      .sort((a, b) => a === 'SC' ? -1 : b === 'SC' ? 1 : a.localeCompare(b, 'sl'));
    return (lasten ? '<option value="*" selected>Lasten cenik</option>' : '') + kljuci.map(k => `<option value="${escape_(k)}"${k === izbran ? ' selected' : ''}>${escape_(imeCenika(k))} · ${escape_(sklonArtiklov(grupe[k].length))}</option>`).join('') +
      `<option value=""${izbran === '' ? ' selected' : ''}>Brez cenika</option>`;
  }
  async function urediStranko(box, orgId, gumb) {
    if (gumb) { if (gumb.disabled) return; gumb.disabled = true; gumb.classList.add('nalaga'); }
    try { await Promise.all([nalozicenik(), naloziClane(), naloziSkupineImena()]); } catch (e) {}
    if (gumb) { gumb.disabled = false; gumb.classList.remove('nalaga'); }
    if (!box.isConnected) return;
    const o = ORGSEZNAM.find(x => x.id === orgId) || {}, sk = strankaSkupina(orgId), zCenami = !!CLANI && CLANI.some(a => a.org_id === orgId && a.cena_sifra != null);
    const zacetni = !CLANI ? null : sk || (zCenami ? '*' : '');
    box._cenik = zacetni;
    box.innerHTML = `<div class="ur-form">
      <label class="ur-f"><span>Naziv</span><input type="text" data-e-naziv value="${escape_(o.name || '')}"></label>
      <div class="ur-grid nl-2">
        <label class="ur-f"><span>Podjetje</span><input type="text" data-e-podjetje value="${escape_(o.legal_name || '')}"></label>
        <label class="ur-f"><span>Davčna številka</span><input type="text" data-e-davcna value="${escape_(o.vat_id || '')}"></label>
      </div>
      <label class="ur-f"><span>Naslov</span><input type="text" data-e-naslov value="${escape_(o.address || '')}"></label>
      ${zacetni == null ? '' : `<label class="ur-f"><span>Cenik</span><select data-e-cenik>${cenikMoznosti(artikliGrupe(), zacetni, zacetni === '*')}</select></label><label class="ur-f" data-e-od-polje hidden><span>Velja od</span><input type="date" data-e-od value="${cenaPrivzetoOd()}"></label>`}
      <div class="u-acts obr-akc"><p class="u-sub ur-msg" data-e-msg></p><button type="button" class="danger" data-e-izbrisi>Izbriši stranko</button><button type="button" class="ur-save" data-e-shrani data-shrani>Shrani</button><button type="button" data-e-preklici>Prekliči</button></div></div>`;
    box.querySelector('[data-e-naziv]').addEventListener('click', e => e.stopPropagation());
    { const cen = box.querySelector('[data-e-cenik]'); if (cen) cen.addEventListener('change', () => { box.querySelector('[data-e-od-polje]').hidden = !(cen.value && box._cenik && cen.value !== box._cenik); }); }   // zamenjava cenika: od kdaj
    box.querySelector('[data-e-preklici]').addEventListener('click', e => { e.stopPropagation(); oknoKoncaj(function () { if (_okno) _okno.varuj = null; risiArtikleBox(box, orgId); }); });
    if (_okno && _okno.vsebina === box) { _okno.varuj = 'Shrani spremembe?'; _okno.odtis = oknoOdtis(_okno); }
    box.querySelector('[data-e-shrani]').addEventListener('click', e => { e.stopPropagation(); shraniStranko(box, orgId); });
    box.querySelector('[data-e-izbrisi]').addEventListener('click', e => { e.stopPropagation(); izbrisiStrankoStranke(orgId); });
  }
  async function shraniStranko(box, orgId) {
    const g = s => box.querySelector(s), pred = ORGVSE[orgId] || {};
    const naziv = imeCisto(g('[data-e-naziv]').value);
    const msg = g('[data-e-msg]');
    if (!naziv) { napakaObr(msg, 'Vpiši naziv.', g('[data-e-naziv]')); return; }
    if (ORGSEZNAM.some(o => o.id !== orgId && (o.name || '').toLowerCase() === naziv.toLowerCase())) { napakaObr(msg, 'Druga stranka že ima ta naziv.', g('[data-e-naziv]')); return; }
    const patch = { name: naziv, legal_name: imeCisto(g('[data-e-podjetje]').value) || null, vat_id: g('[data-e-davcna]').value.trim() || null, address: g('[data-e-naslov]').value.trim() || null };
    [['name', '[data-e-naziv]'], ['legal_name', '[data-e-podjetje]'], ['vat_id', '[data-e-davcna]'], ['address', '[data-e-naslov]']].forEach(function (k) { const f = g(k[1]); if (f.value === f.defaultValue) delete patch[k[0]]; });   // nespremenjeno polje ne prepiše, kar je medtem vpisal kdo drug
    const gumb = g('[data-e-shrani]'), cen = g('[data-e-cenik]'), nov = cen && cen.value !== box._cenik ? cen.value : null;
    const odP = g('[data-e-od]'), od = nov && odP && !g('[data-e-od-polje]').hidden ? odP.value : null;
    if (gumb.disabled) return;
    if (od !== null && cenaOdNapaka(odP)) { napakaObr(msg, cenaOdNapaka(odP), odP); return; }
    if (Object.keys(patch).length || nov != null) {
      gumb.disabled = true; gumb.classList.add('nalaga');
      napakaObr(msg, ''); msg.textContent = 'Shranjujem …';
      let error = null;
      if (Object.keys(patch).length) error = (await sb.from('orgs').update(patch).eq('id', orgId)).error;
      if (!error && nov != null) {
        try {
          await nastaviSkupinoStranki(orgId, nov ? await cenikSifre(nov) : [], od); box._cenik = nov;
          logDodaj('Stranke', 'Urejeno', '»' + (patch.name || pred.name || '') + '« · ' + (nov ? imeCenika(nov) + (od ? ' od ' + datum(od) : '') : 'Brez cenika'));
          await naloziClane(true);
        } catch (e) { error = e; }
      }
      if (error) { gumb.disabled = false; gumb.classList.remove('nalaga'); napakaObr(msg, napakaBesedilo(error)); return; }
    }
    const o = _okno && _okno.vsebina === box ? _okno : null, zapri = o && o.poShranitvi;
    if (o) { o.varuj = null; o.poShranitvi = false; }
    strankePremik(Object.assign({}, pred, ORGVSE[orgId], patch));
    if (zapri) oknoZapri(); else await risiArtikleBox(box, orgId);   // sporočilo, ko obrazca ni več
    gumb.disabled = false; gumb.classList.remove('nalaga'); msg.textContent = '';   // podatkov ni bilo mogoče naložiti: obrazec ostane uporaben
    toast('Podatki so shranjeni'); render();
  }
  async function izbrisiStrankoStranke(orgId) {
    const ime = ORGIME[orgId] || '';
    if (!await potrdiModal({ naslov: 'Izbriši stranko?', sporocilo: ime + '\n\nSpremni listi in artikli ostanejo. Obnoviš jo lahko 30 dni.', potrdi: 'Izbriši', nevarno: true })) return;
    const { error } = await sb.from('orgs').update({ deleted_at: new Date().toISOString() }).eq('id', orgId);
    if (error) { toast(napakaBesedilo(error)); return; }
    ORGSEZNAM = ORGSEZNAM.filter(o => o.id !== orgId); ORGNEAKT[orgId] = 1; if (ORGVSE[orgId]) ORGVSE[orgId].deleted_at = new Date().toISOString(); strankeFiltri();   // ime ostane: listi in fakture ga še potrebujejo
    if (typeof CENIK !== 'undefined' && CENIK) zgradiCenikMap();
    logDodaj('Stranke', 'Izbrisano', ime);
    if (_okno) oknoZapri();
    render(); toastIzbris('Stranka je izbrisana', 'orgs', 'id', orgId, async function () { await naloziOrge(); logDodaj('Stranke', 'Obnovljeno', ime); render(); });
  }
  // Nova stranka se odpre v OKNU (kot nov spremni list) — skupaj s cenikom: splošni, skupina ali brez.
  async function novaStranka() {
    const box = $('novaStrankaBox');
    if (!box || _okno) return;
    const gumb = $('novaStrankaBtn');
    if (!await gumbBeri(gumb, () => Promise.all([nalozicenik(), naloziClane(), naloziSkupineImena()]))) return;
    box.innerHTML = `<div class="ur-form">
      <label class="ur-f"><span>Naziv</span><input type="text" data-naziv autocomplete="off"></label>
      <div class="ur-grid nl-2">
        <label class="ur-f"><span>Podjetje</span><input type="text" data-podjetje autocomplete="off"></label>
        <label class="ur-f"><span>Davčna številka</span><input type="text" data-davcna autocomplete="off"></label>
      </div>
      <label class="ur-f"><span>Naslov</span><input type="text" data-naslov autocomplete="off"></label>
      <label class="ur-f"><span>Cenik</span><select data-cenik>${cenikMoznosti(artikliGrupe(), null)}</select></label>
      <div class="u-acts obr-akc"><p class="u-sub ur-msg" data-msg role="status" aria-live="polite"></p><button type="button" data-preklici>Prekliči</button><button type="button" class="ur-save" data-shrani>Dodaj</button></div></div>`;
    box._legacy = box._poslano = null;
    box.querySelector('[data-preklici]').addEventListener('click', () => oknoKoncaj());
    box.querySelector('[data-shrani]').addEventListener('click', () => shraniNovaStranka(box));
    box.querySelector('[data-naziv]').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); shraniNovaStranka(box); } });
    oknoOdpri(gumb, box, () => $('novaStrankaBtn'), {
      ozko: true,
      glava: () => { const h = document.createElement('h3'); h.className = 'sec-h'; h.textContent = 'Nova stranka'; return h; },
      varuj: 'Shrani stranko?',
      obZaprtju: () => { box.innerHTML = ''; }
    });
    setTimeout(() => { const n = box.querySelector('[data-naziv]'); if (n) n.focus(); }, 380);
  }
  async function shraniNovaStranka(box) {
    const g = s => box.querySelector(s);
    const naziv = imeCisto(g('[data-naziv]').value);
    const msg = g('[data-msg]');
    if (!naziv) { napakaObr(msg, 'Vpiši naziv.', box.querySelector('[data-naziv]')); return; }
    if (box._poslano !== naziv && ORGSEZNAM.some(o => (o.name || '').toLowerCase() === naziv.toLowerCase())) { napakaObr(msg, 'Stranka s tem nazivom že obstaja.', box.querySelector('[data-naziv]')); return; }
    const podjetje = imeCisto(g('[data-podjetje]').value);
    const davcna = g('[data-davcna]').value.trim();
    const naslov = g('[data-naslov]').value.trim();
    const gumb = g('[data-shrani]');
    if (gumb.disabled) return;   // zapisovanje že teče
    gumb.disabled = true; gumb.classList.add('nalaga');
    napakaObr(msg, ''); msg.textContent = 'Shranjujem …';
    try {
      box._legacy = box._legacy || 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
      box._poslano = naziv;
      const { data: novOrg, error: e1 } = await sb.from('orgs').upsert({ name: naziv, legal_name: podjetje || null, address: naslov || null, vat_id: davcna || null, legacy_id: box._legacy }, { onConflict: 'legacy_id' }).select('id,name,legal_name,address,vat_id').single();
      if (e1) throw e1;
      strankePremik(novOrg);
      // cenik: stranka dobi artikle izbrane skupine (enako kot »Dodeli skupino« v Ceniku)
      const pre = g('[data-cenik]') ? g('[data-cenik]').value : '';
      let cenikNapaka = null;
      if (pre) {
        msg.textContent = 'Dodajam cenik …';
        try { await nastaviSkupinoStranki(novOrg.id, await cenikSifre(pre)); await naloziClane(true); }
        catch (e2) { cenikNapaka = e2; }
      }
      const sCenikom = pre && !cenikNapaka ? ' · ' + imeCenika(pre) : '';
      logDodaj('Stranke', 'Dodano', 'Stranka »' + novOrg.name + '«' + sCenikom);
      if (_okno && _okno.vsebina === box) oknoZapri();
      toast(cenikNapaka ? 'Stranka je ustvarjena, cenika pa ni bilo mogoče dodati. ' + napakaBesedilo(cenikNapaka) : 'Stranka ' + novOrg.name + ' ustvarjena' + sCenikom);
      render();
    } catch (e) {
      napakaObr(msg, napakaBesedilo(e));
    } finally { gumb.disabled = false; gumb.classList.remove('nalaga'); }
  }

  /* ══════════ KOLEDAR VOŽENJ (5.12) — Spremni listi → Dostave ══════════
     Kot iCloud koledar (lastnik, 2026-11-17): mesec Po–Ne, v dnevu stranke tega dne; izbran dan ima seznam postaj
     (ura, stranka, naslov, stanje). Vožnja = stranka na datum, lahko s ponavljanjem (vsak teden na izbrane dni,
     vsaka 2 tedna, vsak mesec) do konca. Zapis v »dostave« za dan in stranko: opravljeno (kdaj, kdo) ali izpuščena
     (ta dan izjemoma odpade). Isti podatki bodo vir za voznikovo aplikacijo (dostava.smartclean.si). */
  var DOST = { dan: null, mesec: null, voznje: null, zapisi: null, obseg: null, gen: 0 };
  var DOST_DNEVI = [[1, 'Po'], [2, 'To'], [3, 'Sr'], [4, 'Če'], [5, 'Pe'], [6, 'So'], [7, 'Ne']];
  var DOST_PON = [['ne', 'Ne ponavlja se'], ['tedensko', 'Vsak teden'], ['2tedna', 'Vsaka 2 tedna'], ['mesecno', 'Vsak mesec']];
  function dostDanTedna(iso) { return new Date(iso + 'T00:00:00').getDay() || 7; }
  function dostPonedeljek(iso) { var d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() - (dostDanTedna(iso) - 1)); return d; }
  function dostDniVoznje(v) { return (v.dnevi && v.dnevi.length) ? v.dnevi : [dostDanTedna(v.zacetek)]; }
  function dostVoznjaNaDan(v, iso) {
    if (iso < v.zacetek || (v.konec && iso > v.konec)) return false;
    if (v.ponavljanje === 'ne') return iso === v.zacetek;
    if (v.ponavljanje === 'mesecno') return +iso.slice(8) === +v.zacetek.slice(8);
    if (dostDniVoznje(v).indexOf(dostDanTedna(iso)) < 0) return false;
    if (v.ponavljanje === '2tedna') return Math.round((dostPonedeljek(iso) - dostPonedeljek(v.zacetek)) / 6048e5) % 2 === 0;
    return true;
  }
  // Dve vožnji k isti stranki na isti dan: enkratna pred redno, nato zgodnejša (enako kot dostava_dan v bazi, 87)
  function dostPrednost(a, b) {
    return (a.ponavljanje !== 'ne') - (b.ponavljanje !== 'ne') || String(a.ura || '99').localeCompare(String(b.ura || '99')) || String(a.created_at || '').localeCompare(String(b.created_at || ''));
  }
  // Sprememba in izbris redne vožnje veljata od odprtega dneva naprej (pretekli dan: od danes), kot v koledarju; prejšnje vožnje ostanejo
  function dostOd() { return DOST.dan > danes10() ? DOST.dan : danes10(); }
  function dostPrej(v, od) { var p = v.ponavljanje !== 'ne' && dostPrvi(v, v.zacetek); return !!p && p < od; }   // redna, ki je pred »od« že peljala: ta del ostane
  function dostDoPred(v, od) { var d = vuDanPlus(od, -1); return v.konec && v.konec < d ? v.konec : d; }
  // Redna vožnja ta dan odpade. Že opravljene dostave ne skrije.
  async function dostIzpusti(v, dan) {
    var org = v.org_id, r = await sb.from('dostave').insert({ datum: dan, org_id: org, voznja_id: v.id, izpuscena: true });
    if (r.error && r.error.code === '23505') r = await sb.from('dostave').update({ izpuscena: true }).eq('datum', dan).eq('org_id', org).is('opravljeno_at', null);
    return r;
  }
  // Enkratna, narejena s »Samo ta vožnja« (namesto = dan redne, 94): ko je ta dan ni več, tudi redna ta dan odpade
  var DOST_STOLPCI = 'id,org_id,zacetek,ura,ponavljanje,dnevi,konec,opomba,created_at,namesto';
  function dostRedna(v) { return v.ponavljanje === 'ne' && v.namesto && v.namesto === v.zacetek ? (DOST.voznje || []).filter(function (x) { return x.org_id === v.org_id && x.ponavljanje !== 'ne' && dostVoznjaNaDan(x, v.namesto); })[0] || null : null; }
  function dostVrni(org, dan) { return sb.from('dostave').update({ izpuscena: false }).eq('org_id', org).eq('datum', dan).eq('izpuscena', true); }
  // prvi dan od »od« naprej, na katerega vožnja res pade (začetek je lahko četrtek, vožnja pa ob ponedeljkih)
  function dostPrvi(v, od) {
    var d = new Date((od > v.zacetek ? od : v.zacetek) + 'T12:00:00');
    for (var i = 0; i < 62; i++, d.setDate(d.getDate() + 1)) if (dostVoznjaNaDan(v, isoLokalno(d))) return isoLokalno(d);
    return null;
  }
  function dostPonOpis(v) {
    if (!v || v.ponavljanje === 'ne') return 'Enkratna';
    var dn = dostDniVoznje(v).map(function (d) { return ['ponedeljek', 'torek', 'sreda', 'četrtek', 'petek', 'sobota', 'nedelja'][d - 1]; }).join(', ');
    return (v.ponavljanje === 'mesecno' ? 'Vsak mesec · ' + (+v.zacetek.slice(8)) + '. v mesecu' : (v.ponavljanje === '2tedna' ? 'Vsaka 2 tedna · ' : 'Vsak teden · ') + dn) + (v.konec ? ' · do ' + datum(v.konec) : '');
  }
  // dnevi mreže meseca: od ponedeljka pred 1. do nedelje po zadnjem (cele vrstice)
  function dostMreza(mesec) {
    var start = dostPonedeljek(mesec + '-01'), y = +mesec.slice(0, 4), m = +mesec.slice(5, 7);
    var zadnji = new Date(y, m, 0), konec = new Date(zadnji); konec.setDate(zadnji.getDate() + (7 - (zadnji.getDay() || 7)));
    var dni = [];
    for (var d = new Date(start); d <= konec; d.setDate(d.getDate() + 1)) dni.push(isoLokalno(d));
    return dni;
  }
  async function dostNalozi() {
    var dni = dostMreza(DOST.mesec), od = dni[0], do_ = dni[dni.length - 1], g = ++DOST.gen;
    var r = await Promise.all([
      vseVrstice(function (a, b) { return sb.from('dostave_voznje').select(DOST_STOLPCI).is('deleted_at', null).order('id').range(a, b); }),
      vseVrstice(function (a, b) { return sb.from('dostave').select('id,datum,org_id,voznja_id,izredna,izpuscena,opravljeno_at,opravil,opomba').gte('datum', od).lte('datum', do_).is('deleted_at', null).order('id').range(a, b); })
    ]);
    if (r[0].error) throw r[0].error;
    if (r[1].error) throw r[1].error;
    if (g !== DOST.gen) return false;
    DOST.voznje = (r[0].data || []).sort(dostPrednost);
    var z = {}; (r[1].data || []).forEach(function (x) { z[x.datum + '|' + x.org_id] = x; });
    DOST.zapisi = z; DOST.obseg = [od, do_];
    return true;
  }
  function dostOrg(id) { return ORGVSE[id] || null; }
  // postaje dne: vožnje, ki padejo na ta dan (brez izpuščenih); opravljene brez vožnje ostanejo vidne
  function dostPostaje(iso) {
    var po = {}, Z = DOST.zapisi || {};
    (DOST.voznje || []).forEach(function (v) {
      if (po[v.org_id] || !dostVoznjaNaDan(v, iso)) return;
      var o = dostOrg(v.org_id), z = Z[iso + '|' + v.org_id]; if (!o || (z && z.izpuscena)) return;
      if (o.deleted_at && iso >= danLocal(o.deleted_at)) return;   // izbrisane stranke voznik od takrat nima več na poti (opravljena dostava ostane spodaj)
      po[v.org_id] = { org: o, v: v, ura: v.ura ? String(v.ura).slice(0, 5) : '', zapis: z || null };
    });
    Object.keys(Z).forEach(function (k) {
      var z = Z[k]; if (z.datum !== iso || z.izpuscena || !z.opravljeno_at || po[z.org_id]) return;
      var o = dostOrg(z.org_id); if (o) po[z.org_id] = { org: o, v: null, ura: '', zapis: z };
    });
    return Object.keys(po).map(function (k) { return po[k]; }).sort(function (a, b) {
      return (a.ura || '99').localeCompare(b.ura || '99') || a.org.name.localeCompare(b.org.name, 'sl', { sensitivity: 'base' });
    });
  }
  // ura potrditve; za dan nazaj (potrjeno pozneje) je ura brez pomena
  function dostUra(z) { return isoLokalno(slo(z.opravljeno_at)) === z.datum ? uraMin(z.opravljeno_at) : ''; }
  // »Ni opravljeno« šele, ko voznik vožnje potrjuje (sicer bi bil ves pretekli koledar opozorilo)
  function dostPotrjuje() { return Object.keys(DOST.zapisi || {}).some(function (k) { return DOST.zapisi[k].opravljeno_at; }); }
  function dostListi(org, iso) { return LISTI.filter(function (l) { return l.org_id === org && l.doc_date === iso; }); }
  async function risiDostave() {
    var box = $('dostList'); if (!box) return;
    if (!DOST.dan) DOST.dan = danes10();
    if (!DOST.mesec) DOST.mesec = DOST.dan.slice(0, 7);
    if (!box.dataset.zgr) {
      box.dataset.zgr = '1';
      var nb = $('dostNovaBtn'); if (nb) nb.addEventListener('click', function () { dostObrazec(null); });
    }
    { var nb2 = $('dostNovaBtn'); if (nb2) nb2.classList.toggle('hidden', !sme('dostave', 'w')); }
    dostRisi();
    try { if (await dostNalozi()) dostRisi(); }
    catch (e) { var p = box.querySelector('.dost-dan-pan'); if (p) napakaZnova(p, e, risiDostave); }
  }
  function dostRisi() {
    var box = $('dostList'); if (!box) return;
    var dni = dostMreza(DOST.mesec), danes = danes10();
    if (DOST.voznje === null) { box.innerHTML = '<div class="dost-dan-pan">' + NALAGANJE + '</div>'; return; }   // prazen koledar bi z vožnjami zrasel
    var nalaga = !DOST.obseg || DOST.obseg[0] !== dni[0];   // vožnje so znane za vse mesece, stanje dostav še ne
    var potrjuje = dostPotrjuje();
    var ime = ucMesecIme(DOST.mesec); ime = ime.charAt(0).toUpperCase() + ime.slice(1);
    var puscica = function (s) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="' + s + '"/></svg>'; };
    var glava = '<div class="dost-kol-glava"><h3 class="dost-mesec">' + escape_(ime) + '</h3><span class="dost-kol-nav">' +
      '<button type="button" class="pris-nav" data-mnav="-1" aria-label="Prejšnji mesec">' + puscica('M15 6l-6 6 6 6') + '</button>' +
      (DOST.dan !== danes || DOST.mesec !== danes.slice(0, 7) ? '<button type="button" class="dat-danes" data-mdanes>Danes</button>' : '') +
      '<button type="button" class="pris-nav" data-mnav="1" aria-label="Naslednji mesec">' + puscica('M9 6l6 6-6 6') + '</button></span></div>';
    var mreza = '<div class="dost-mreza">' + DOST_DNEVI.map(function (d) { return '<span class="dost-mreza-h">' + d[1] + '</span>'; }).join('') +
      dni.map(function (iso) {
        var ps = dostPostaje(iso), drug = iso.slice(0, 7) !== DOST.mesec;
        var najvec = ps.length > 4 ? 3 : 4, stanje = function (p) { return p.zapis && p.zapis.opravljeno_at ? 'opr' : potrjuje && iso < danes && !nalaga ? 'ni' : ''; };
        var sez = ps.slice(0, najvec).map(function (p) { var o = stanje(p); return '<span class="dost-d-v' + (o ? ' ' + o : '') + '">' + (p.ura ? '<b>' + p.ura + '</b> ' : '') + escape_(p.org.name) + '</span>'; }).join('') +
          (ps.length > najvec ? '<span class="dost-d-vec">še ' + (ps.length - najvec) + '</span>' : '');
        var oz = ps.length ? '<span class="dost-d-oz" aria-hidden="true">' + ps.slice(0, 4).map(function (p) { var o = stanje(p); return '<i' + (o ? ' class="' + o + '"' : '') + '></i>'; }).join('') + '</span>' : '';
        return '<button type="button" class="dost-d' + (drug ? ' drug' : '') + (iso === danes ? ' danes' : '') + (iso === DOST.dan ? ' izbran' : '') + '" data-d="' + iso + '" tabindex="' + (iso === (dni.indexOf(DOST.dan) < 0 ? DOST.mesec + '-01' : DOST.dan) ? 0 : -1) + '" aria-pressed="' + (iso === DOST.dan) + '" aria-label="' + escape_(datum(iso) + (ps.length ? ', ' + sklonPostaj(ps.length) : '')) + '"' + (iso === DOST.dan ? ' aria-current="date"' : '') + '>' +
          '<span class="dost-d-st">' + (+iso.slice(8)) + '</span>' + oz + '<span class="dost-d-sez">' + sez + '</span></button>';
      }).join('') + '</div>';
    var ps = nalaga ? null : dostPostaje(DOST.dan), opr = ps ? ps.filter(function (p) { return p.zapis && p.zapis.opravljeno_at; }).length : 0;
    $('dostPod').textContent = ps && ps.length && DOST.dan === danes ? opr + ' / ' + ps.length + ' opravljenih danes' : '';
    var panel = '<div class="dost-dan-pan"><div class="dost-dan-h"><h3 class="sec-h">' + escape_(vuDanNaziv(DOST.dan)) + '</h3>' +
      (ps && ps.length ? '<span class="dost-dan-st">' + opr + ' / ' + ps.length + ' opravljenih</span>' : '') + '</div>' +
      (ps === null ? NALAGANJE : !ps.length ? '<p class="u-sub dost-prazno">Ta dan ni voženj</p>' : '<div class="dost-postaje' + (ps.some(function (p) { return p.ura; }) ? '' : ' brez-ur') + '">' + ps.map(function (p) {
        var o = !!(p.zapis && p.zapis.opravljeno_at), zam = !o && potrjuje && DOST.dan < danes, n = dostListi(p.org.id, DOST.dan).length, op = (p.zapis && p.zapis.opomba) || '';
        var pod = [o ? ('Opravljeno ' + dostUra(p.zapis)).trim() : zam ? 'Ni opravljeno' : '', op].filter(Boolean).join(' · ') || p.org.address || '';
        return '<button type="button" class="dost-stop' + (o ? ' opr' : zam || op ? ' ni' : '') + '" data-dost="' + escape_(p.org.id) + '" aria-haspopup="dialog"><span class="dost-stop-ura">' + escape_(p.ura) + '</span>' +
          '<span class="dost-stop-t"><span class="dost-stop-ime">' + escape_(p.org.name) + '</span>' + (pod ? '<span class="dost-stop-nasl">' + escape_(pod) + '</span>' : '') + '</span>' +
          '<span class="dost-stop-st">' + escape_(!o && n ? sklonListov(n) : '') + '</span><span class="chev" aria-hidden="true">›</span></button>';
      }).join('') + '</div>') + '</div>';
    var fokus = fokusOhrani(box);
    box.innerHTML = '<div class="dost-kol">' + glava + mreza + '</div>' + panel; fokus();
    box.querySelector('.dost-mreza').addEventListener('keydown', function (e) {
      var k = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key], vsi = [].slice.call(this.querySelectorAll('[data-d]')), n = k && vsi[vsi.indexOf(e.target.closest('[data-d]')) + k];
      if (k) e.preventDefault(); if (n) { vsi.forEach(function (b) { b.tabIndex = b === n ? 0 : -1; }); n.focus(); }
    });
    box.querySelectorAll('[data-mnav]').forEach(function (b) { b.addEventListener('click', function () { var y = +DOST.mesec.slice(0, 4), m = +DOST.mesec.slice(5, 7) - 1 + parseInt(b.dataset.mnav, 10); var me = isoLokalno(new Date(y, m, 1)).slice(0, 7); DOST.dan = me === danes.slice(0, 7) ? danes : me + '-01'; dostNaMesec(me); }); });
    var md = box.querySelector('[data-mdanes]'); if (md) md.addEventListener('click', function () { DOST.dan = danes10(); dostNaMesec(DOST.dan.slice(0, 7)); });
    box.querySelectorAll('[data-d]').forEach(function (b) { b.addEventListener('click', function () {
      DOST.dan = b.dataset.d;
      if (DOST.dan.slice(0, 7) !== DOST.mesec) dostNaMesec(DOST.dan.slice(0, 7)); else dostRisi();
    }); });
    box.querySelectorAll('[data-dost]').forEach(function (b) { b.addEventListener('click', function () { dostOdpri(b); }); });
    oknoPoIzrisu();
    // odprta postaja: stanje je medtem lahko spremenil voznik
    var od = _okno && !_okno.zapiram && _okno.vsebina;
    if (od && od._postaja && od.querySelector('.dost-det') && !od.querySelector('button.nalaga')) dostRisiOkno(od, od._postaja);
  }
  // prosto besedilo za prikaz: datum in število z enoto se ne prelomita (»21. 12. 2026«, »0,58 €«, »82 kosov«)
  function vezano(s) { return String(s == null ? '' : s).replace(/(\d\.) (?=\d)/g, '$1\u00a0').replace(/(\d) (?=(?:€|%|kg|t|l|km|kos[a-zč]*)(?![a-zčšž\d]))/g, '$1\u00a0'); }
  function sklonPostaj(n) { var m = n % 100; return n + '\u00a0' + (m === 1 ? 'postaja' : m === 2 ? 'postaji' : (m === 3 || m === 4) ? 'postaje' : 'postaj'); }
  async function dostNaMesec(mesec) {
    DOST.mesec = mesec; dostRisi();
    try { if (await dostNalozi()) dostRisi(); } catch (e) { toast(napakaBesedilo(e)); }
  }
  async function dostOsvezi() { try { await dostNalozi(); } catch (e) {} dostRisi(); }
  function dostPostaja(org) { return dostPostaje(DOST.dan).filter(function (p) { return p.org.id === org; })[0] || null; }
  function dostNajdi(org) { return document.querySelector('#dostList [data-dost="' + String(org).replace(/"/g, '\\"') + '"]'); }
  function dostOdpri(btn) {
    if (_okno) return;
    var org = btn.dataset.dost, dan = DOST.dan, box = document.createElement('div'); box.className = 'dost-okno'; box._postaja = org;
    dostRisiOkno(box, org);
    oknoOdpri(btn, box, function () { return DOST.dan === dan ? dostNajdi(org) : null; }, {
      ozko: true,
      glava: function () { var o = dostOrg(org), d = document.createElement('div'); d.innerHTML = '<h3 class="sec-h">' + escape_(o ? o.name : '') + '</h3>' + (box.querySelector('.dost-obr') ? '' : '<div class="okno-glava-sub">' + escape_(vuDanNaziv(dan)) + '</div>'); return d; }
    });
  }
  function dostRisiOkno(box, org) {
    var p = dostPostaja(org); if (!p) return;
    var z = p.zapis, v = p.v, w = sme('dostave', 'w'), listi = dostListi(org, DOST.dan), opr = !!(z && z.opravljeno_at), naslov = p.org.address || '';
    var stanje = opr ? 'Opravljeno' + (dostUra(z) ? ' ob ' + dostUra(z) : '') + (z.opravil ? ' · ' + z.opravil : '') : DOST.dan >= danes10() ? 'Čaka' : dostPotrjuje() ? 'Ni opravljeno' : '';
    var koncana = !!v && v.ponavljanje !== 'ne' && !dostPrvi(v, dostOd());   // urejanje končane vrste bi prepisalo pretekle dni
    box.innerHTML = '<div class="dost-det"><dl class="okno-dl">' +
      (naslov ? '<dt>Naslov</dt><dd>' + escape_(naslov) + '</dd>' : '') +
      (p.ura ? '<dt>Ura</dt><dd>' + escape_(p.ura) + '</dd>' : '') +
      (v && v.ponavljanje !== 'ne' ? '<dt>Ponavljanje</dt><dd>' + escape_(dostPonOpis(v)) + '</dd>' : '') +
      (v && v.opomba ? '<dt>Opomba za voznika</dt><dd class="rekl-besedilo">' + escape_(v.opomba) + '</dd>' : '') +
      (z && z.opomba ? '<dt>Opomba voznika</dt><dd class="rekl-besedilo">' + escape_(z.opomba) + '</dd>' : '') +
      (listi.length ? '<dt>' + (listi.length > 1 ? 'Spremni listi' : 'Spremni list') + '</dt><dd>' + escape_(listi.map(function (l) { return l.number + ' · ' + sklonKosov(l.total_pieces || 0); }).join(', ')) + '</dd>' : '') +
      (stanje ? '<dt>Stanje</dt><dd>' + escape_(stanje) + '</dd>' : '') + '</dl>' +
      '<div class="u-acts dost-akc">' +
        (naslov ? '<a class="dost-zemljevid" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(naslov) + '" target="_blank" rel="noopener">Zemljevid</a>' : '') +
        (w && v && !opr ? (v.ponavljanje === 'ne' ? '<button type="button" class="danger" data-dbrisi>Izbriši vožnjo</button>' : '<button type="button" data-dizpusti>Izpusti ta dan</button>') : '') +
        (w && v && !koncana ? '<button type="button" data-duredi>Uredi vožnjo</button>' : '') +
        (w ? (opr ? '<button type="button" data-dopr="0">Ni opravljeno</button>' : DOST.dan <= danes10() ? '<button type="button" class="ur-save" data-dopr="1">Opravljeno</button>' : '') : '') +
      '</div></div>';
    var g = function (s) { return box.querySelector(s); }, dan = DOST.dan;
    // Zapis za dan in stranko (opravljeno / izpuščena). Voznik ga je medtem lahko že odprl; njegova potrditev obvelja.
    async function zapisi(sprememba, b) {
      b.disabled = true; b.classList.add('nalaga');
      var varuj = sprememba.opravljeno_at || sprememba.izpuscena, popravi = function (id) { var u = sb.from('dostave').update(sprememba).eq('id', id); return (varuj ? u.is('opravljeno_at', null) : u).select('id'); };
      var r = z ? await popravi(z.id) : await sb.from('dostave').insert(Object.assign({ datum: dan, org_id: org, voznja_id: v ? v.id : null }, sprememba));
      if (r.error && r.error.code === '23505') {
        var ob = await sb.from('dostave').select('id').eq('datum', dan).eq('org_id', org).is('deleted_at', null).maybeSingle();
        if (ob.data) r = await popravi(ob.data.id);
      }
      if (r.error || (varuj && r.data && !r.data.length)) {
        b.disabled = false; b.classList.remove('nalaga');
        if (r.error) toast(napakaBesedilo(r.error)); else { toast('Dostava je že opravljena'); dostOsvezi(); }
        return false;
      }
      return true;
    }
    if (g('[data-dopr]')) g('[data-dopr]').addEventListener('click', async function () {
      var vkl = this.dataset.dopr === '1';
      if (!await zapisi({ opravljeno_at: vkl ? new Date().toISOString() : null, opravil: vkl ? (JAZIME || null) : null }, this)) return;
      logDodaj('Dostave', vkl ? 'Opravljeno' : 'Ni opravljeno', p.org.name + ' · ' + datum(dan));
      if (!vkl) toast(p.org.name + ' · ' + datum(dan) + ' ni opravljeno', { besedilo: 'Razveljavi', ob: async function () {
        var u = await sb.from('dostave').update({ opravljeno_at: z.opravljeno_at, opravil: z.opravil }).eq('id', z.id).is('opravljeno_at', null);
        if (u.error) toast(napakaBesedilo(u.error)); else { logDodaj('Dostave', 'Opravljeno', p.org.name + ' · ' + datum(dan)); dostOsvezi(); }
      } });
      await dostOsvezi(); if (!box.isConnected) return;
      if (dostPostaja(org)) { dostRisiOkno(box, org); oknoGlava(); } else oknoZapri();   // postaja brez vožnje je bila tu le zaradi opravljene dostave
    });
    if (g('[data-dizpusti]')) g('[data-dizpusti]').addEventListener('click', async function () {
      if (!await zapisi({ izpuscena: true }, this)) return;
      logDodaj('Dostave', 'Izpuščeno', p.org.name + ' · ' + datum(dan));
      if (_okno) oknoZapri();
      await dostOsvezi(); toast(p.org.name + ' · ' + datum(dan) + ' izpuščeno', { besedilo: 'Razveljavi', ob: async function () { var u = await sb.from('dostave').update({ izpuscena: false }).eq('org_id', org).eq('datum', dan); if (u.error) toast(napakaBesedilo(u.error)); else { logDodaj('Dostave', 'Ni izpuščeno', p.org.name + ' · ' + datum(dan)); dostOsvezi(); } } });
    });
    if (g('[data-dbrisi]')) g('[data-dbrisi]').addEventListener('click', async function () {
      dostIzbrisi(v, datum(dan));
    });
    if (g('[data-duredi]')) g('[data-duredi]').addEventListener('click', function () { dostObrazec(v, box, org); });
    if (_okno && _okno.vsebina === box) oknoGlava();
  }
  async function dostIzbrisi(v, kdaj) {
    var od = dostOd(), tece = dostPrej(v, od), redna = dostRedna(v), ime = (ORGIME[v.org_id] || '') + ' · ' + kdaj;
    if (!await potrdiModal({ naslov: 'Izbriši vožnjo?', sporocilo: ime + (tece ? '\n\nOd ' + datum(od) + ' naprej' : ''), potrdi: 'Izbriši', nevarno: true })) return;
    if (tece) ime += ' · od ' + datum(od);
    var r = await sb.from('dostave_voznje').update(tece ? { konec: dostDoPred(v, od) } : { deleted_at: new Date().toISOString() }).eq('id', v.id);
    if (!r.error && redna) r = await dostIzpusti(redna, v.namesto);
    if (r.error) { toast(napakaBesedilo(r.error)); return; }
    logDodaj('Dostave', 'Vožnja izbrisana', ime);
    if (_okno) { _okno.varuj = null; oknoZapri(); }
    dostOsvezi();
    toast('Vožnja je izbrisana', { besedilo: 'Razveljavi', ob: async function () {
      var u = await sb.from('dostave_voznje').update(tece ? { konec: v.konec } : { deleted_at: null }).eq('id', v.id);
      if (!u.error && redna) u = await dostVrni(v.org_id, v.namesto);
      if (u.error) toast(napakaBesedilo(u.error)); else { logDodaj('Dostave', 'Vožnja obnovljena', ime); dostOsvezi(); }
    } });
  }
  // obrazec vožnje: v = null → nova (okno iz gumba »Vožnja«, datum = izbran dan); sicer urejanje v odprtem oknu postaje
  function dostObrazec(v, box, orgPostaje) {
    var nova = !v; if (nova && _okno) return;
    var gumb = $('dostNovaBtn');
    if (nova) box = document.createElement('div'), box.className = 'dost-okno';
    var opc = strankeOpc(v && v.org_id, ORGSEZNAM.filter(function (o) { return !ORGNEAKT[o.id] || (v && v.org_id === o.id); }));
    var odprta = v && v.ponavljanje !== 'ne' ? dostPrvi(v, dostOd()) : null, redna = !!odprta, dniRocno = false;
    var zac = !v ? DOST.dan : odprta || v.zacetek, dn = v ? dostDniVoznje(v) : [dostDanTedna(zac)];   // redna: odprta vožnja, ne začetek vrste
    box.innerHTML = '<div class="ur-form dost-obr">' +
      '<label class="ur-f"><span>Stranka</span><select data-org>' + (nova ? '<option value="">Izberi stranko</option>' : '') + opc + '</select></label>' +
      '<div class="ur-grid nl-2"><label class="ur-f"><span data-zacetek-ime></span><input type="date" data-zacetek value="' + escape_(zac) + '"></label>' +
      '<label class="ur-f"><span>Ura</span><input type="time" data-ura value="' + escape_(v && v.ura ? String(v.ura).slice(0, 5) : '') + '"></label></div>' +
      '<label class="ur-f"><span>Ponavljanje</span><select data-pon>' + DOST_PON.map(function (x) { return '<option value="' + x[0] + '"' + ((v ? v.ponavljanje : 'ne') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label>' +
      '<div class="ur-f" data-dni-polje><span>Dnevi</span><span class="dost-obr-dni" role="group" aria-label="Dnevi">' + DOST_DNEVI.map(function (d) { var on = dn.indexOf(d[0]) >= 0; return '<button type="button" class="dost-dan' + (on ? ' on' : '') + '" data-dan="' + d[0] + '" aria-pressed="' + on + '">' + d[1] + '</button>'; }).join('') + '</span></div>' +
      '<label class="ur-f" data-konec-polje><span>Do</span><input type="date" data-konec' + (redna ? ' data-redna' : '') + ' value="' + escape_(v && v.konec ? v.konec : '') + '"></label>' +
      '<label class="ur-f"><span>Opomba za voznika</span><input type="text" data-opomba maxlength="200" value="' + escape_(v && v.opomba || '') + '"></label>' +
      '<div class="u-acts obr-akc"><p class="u-sub ur-msg" data-msg role="status" aria-live="polite"></p>' + (nova ? '' : '<button type="button" class="danger" data-brisi>Izbriši vožnjo</button>') + '<button type="button" data-preklici>Prekliči</button><button type="button" class="ur-save" data-shrani>' + (nova ? 'Dodaj' : 'Shrani') + '</button></div></div>';
    var g = function (s) { return box.querySelector(s); };
    function vidnost() {
      var p = g('[data-pon]').value;
      g('[data-dni-polje]').hidden = !(p === 'tedensko' || p === '2tedna'); g('[data-konec-polje]').hidden = p === 'ne';
      g('[data-zacetek-ime]').textContent = p === 'ne' || (redna && p === v.ponavljanje) ? 'Datum' : 'Od';
    }
    vidnost(); g('[data-pon]').addEventListener('change', vidnost); praznoPolje(g('[data-ura]')); praznoPolje(g('[data-konec]'));
    g('[data-zacetek]').addEventListener('change', function () { if (dniRocno) return; var on = box.querySelectorAll('.dost-obr-dni .dost-dan.on'); if (on.length <= 1) { box.querySelectorAll('.dost-obr-dni .dost-dan').forEach(function (b) { var x = +b.dataset.dan === dostDanTedna(g('[data-zacetek]').value || DOST.dan); b.classList.toggle('on', x); b.setAttribute('aria-pressed', x); }); } });
    box.querySelector('.dost-obr-dni').addEventListener('click', function (e) { var b = e.target.closest('.dost-dan'); if (!b) return; dniRocno = true; var on = !b.classList.contains('on'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    g('[data-preklici]').addEventListener('click', function () { if (nova) oknoKoncaj(); else oknoKoncaj(function () { if (_okno) _okno.varuj = null; dostRisiOkno(box, orgPostaje); }); });
    if (g('[data-brisi]')) g('[data-brisi]').addEventListener('click', async function () {
      dostIzbrisi(v, dostPonOpis(v));
    });
    g('[data-shrani]').addEventListener('click', async function () {
      var btn = this, msg = g('[data-msg]'), org = g('[data-org]').value, pon = g('[data-pon]').value, zP = g('[data-zacetek]'), kP = g('[data-konec]');
      var zNi = datumNapaka(zP), kNi = pon !== 'ne' && (kP.value || datumSlab(kP)) ? datumNapaka(kP) : '', zacetek = zP.value, konec = pon === 'ne' ? '' : kP.value;
      if (!org) { napakaObr(msg, 'Izberi stranko.', g('[data-org]')); return; }
      if (zNi) { napakaObr(msg, zNi === 'Vpiši datum.' ? 'Izberi datum.' : zNi, zP); return; }
      if (kNi) { napakaObr(msg, kNi, kP); return; }
      var dnevi = (pon === 'tedensko' || pon === '2tedna') ? [].map.call(box.querySelectorAll('.dost-obr-dni .dost-dan.on'), function (b) { return +b.dataset.dan; }) : [];
      if ((pon === 'tedensko' || pon === '2tedna') && !dnevi.length) { napakaObr(msg, 'Izberi vsaj en dan.'); return; }
      var zap = { org_id: org, zacetek: zacetek, ura: g('[data-ura]').value || null, ponavljanje: pon, dnevi: dnevi, konec: konec || null, opomba: g('[data-opomba]').value.trim() || null };
      var pred = v && { org_id: v.org_id, zacetek: zac, ura: v.ura ? String(v.ura).slice(0, 5) : null, ponavljanje: v.ponavljanje, dnevi: v.dnevi || [], konec: v.konec || null, opomba: v.opomba || null };
      if (v && String(dnevi) === String(dn)) pred.dnevi = dnevi;   // dnevi brez zapisa = dan začetka
      var razlika = Object.keys(zap).filter(function (k) { return v && String(zap[k] == null ? '' : zap[k]) !== String(pred[k] == null ? '' : pred[k]); }), je = function (k) { return razlika.indexOf(k) >= 0; };
      var le = function () { var x = {}; razlika.forEach(function (k) { x[k] = zap[k]; }); return x; };   // le spremenjeno: ostalo je medtem lahko popravil kdo drug
      var vceraj = vuDanPlus(danes10(), -1), leKonec = redna && String(razlika) === 'konec';   // redno vožnjo je mogoče končati tudi pred odprtim dnem
      if (konec && konec < (leKonec ? (v.zacetek > vceraj ? v.zacetek : vceraj) : zacetek)) { napakaObr(msg, 'Datum »do« je pred začetkom.', g('[data-konec]')); return; }
      // Kot v koledarju: druga ura, dan ali opomba velja samo za odprto vožnjo ali tudi za naslednje. Drug vzorec velja od vpisanega dne.
      var premik = je('zacetek'), samo = false, selitev = datum(zac) + ' → ' + datum(zacetek);
      if (redna && pon === 'ne') { if (!await potrdiModal({ naslov: 'Konec ponavljanja?', sporocilo: 'Po ' + datum(zacetek) + ' te vožnje ne bo več.', potrdi: 'Shrani' })) return; }
      else if (redna && razlika.length && !je('org_id') && !je('ponavljanje') && !je('konec') && !dniRocno) {
        var brez = premik && razlika.length === 1 && pon === 'tedensko';   // isti dnevi v tednu: drug datum pomeni le prestavitev te vožnje
        var izb = await potrdiModal(brez ? { naslov: 'Prestavi vožnjo?', sporocilo: selitev, potrdi: 'Prestavi' }
          : { naslov: 'Kaj naj se spremeni?', sporocilo: premik ? selitev : datum(zac), druga: 'Samo ta vožnja', potrdi: 'Tudi vse naslednje' });
        if (!izb) return;
        samo = brez || izb === 'druga';
        var zv = DOST.zapisi && DOST.zapisi[zac + '|' + v.org_id];
        if (samo && zv && zv.opravljeno_at) { napakaObr(msg, 'Dostava je že opravljena.'); return; }
      }
      btn.disabled = true; btn.classList.add('nalaga'); napakaObr(msg, '');
      var id = box._id = box._id || novUuid();   // izgubljen odgovor in nov poskus: ista vožnja
      var dodaj = function (x) { return sb.from('dostave_voznje').upsert(Object.assign({ id: id }, zap, x || {}), { onConflict: 'id' }); };
      var popravi = async function (x) { var u = await sb.from('dostave_voznje').update(x).eq('id', v.id).is('deleted_at', null).select('id'); return !u.error && !u.data.length ? { ni: true } : u; };
      var zapisi = async function () {
        if (nova) return dodaj();
        // vožnjo je medtem lahko izbrisal ali spremenil kdo drug: iz stare slike ne naredi nove vrste
        var s = await sb.from('dostave_voznje').select(DOST_STOLPCI).eq('id', v.id).is('deleted_at', null).maybeSingle(), d = s.data;
        if (s.error) return s;
        if (!d || (redna && !leKonec && !dostVoznjaNaDan(d, zac))) return box._poskus === id ? {} : { ni: true };   // prejšnji poskus je lahko uspel, le odgovora ni bilo
        Object.keys(zap).forEach(function (k) {   // česar to okno ni spremenilo, obvelja iz baze
          if (je(k) || k === 'zacetek' || (k === 'konec' && pon === 'ne') || (k === 'dnevi' && !(d.dnevi || []).length)) return;
          zap[k] = k === 'ura' && d.ura ? String(d.ura).slice(0, 5) : d[k];
        });
        if (samo) {   // enkratna vožnja ima ta dan prednost pred redno; prestavljena: prvotni dan odpade
          var e = await dodaj({ ponavljanje: 'ne', dnevi: [], konec: null, namesto: zac });
          return !e.error && premik ? dostIzpusti(v, zac) : e;
        }
        if (redna && razlika.length && !leKonec) {   // stara vrsta se konča dan prej, nova se začne z naslednjo vožnjo
          var od = zacetek > danes10() ? zacetek : danes10(), prvi = pon === 'ne' ? zacetek : dostPrvi(zap, od), nasl = dostPrvi(v, vuDanPlus(zac, 1));
          if (premik && prvi === zacetek && zacetek > zac && !(nasl && nasl <= zacetek)) od = zac;   // odprta vožnja se je premaknila naprej: na prvotni dan ne pelje več
          // vrsta, ki še ni peljala, se le popravi; začne se z odprto vožnjo in ne z dnem, ko je bila vpisana
          if (!dostPrej(v, od)) return popravi(Object.assign(le(), premik || je('ponavljanje') || je('dnevi') ? { zacetek: prvi || zacetek } : {}));
          var n = prvi ? await dodaj({ zacetek: prvi }) : {};
          return n.error ? n : popravi({ konec: dostDoPred(v, od) });
        }
        if (!razlika.length) return {};
        var naj = premik || je('org_id') ? dostRedna(v) : null, u = await popravi(le());
        return naj && !u.error && !u.ni ? dostIzpusti(naj, v.namesto) : u;
      };
      var r = await zapisi();
      if (r.ni) { if (_okno) { _okno.varuj = null; oknoZapri(); } dostOsvezi(); toast('Vožnja je medtem spremenjena ali izbrisana'); return; }
      if (r.error) { box._poskus = id; napakaObr(msg, napakaBesedilo(r.error)); btn.disabled = false; btn.classList.remove('nalaga'); return; }
      box._id = null;   // naslednje shranjevanje v tem oknu je nova vožnja
      // če je bil ta dan pri tej stranki prej izpuščen, vožnja sicer ne bi bila vidna
      if (nova || premik || samo) { try { await sb.from('dostave').update({ izpuscena: false }).eq('org_id', org).eq('datum', zacetek).eq('izpuscena', true); } catch (e) {} }
      if (nova || razlika.length) logDodaj('Dostave', nova ? 'Vožnja dodana' : samo && premik ? 'Vožnja prestavljena' : 'Vožnja urejena', (ORGIME[org] || '') + ' · ' + (samo ? premik ? selitev : datum(zacetek) : dostPonOpis(zap) + (redna ? ' · od ' + datum(zacetek) : '')) + (je('ura') && zap.ura ? ' · ' + zap.ura : ''));
      if (_okno) _okno.varuj = null;
      if (nova) {
        if (_okno) oknoZapri(); DOST.dan = dostPrvi(zap, zacetek) || zacetek;
        if (DOST.dan.slice(0, 7) !== DOST.mesec) dostNaMesec(DOST.dan.slice(0, 7)); else dostOsvezi();
        toast('Vožnja je dodana');
      }
      else if (premik) {
        oknoZapri(); DOST.dan = samo ? zacetek : dostPrvi(zap, zacetek) || zacetek;
        if (DOST.dan.slice(0, 7) !== DOST.mesec) dostNaMesec(DOST.dan.slice(0, 7)); else dostOsvezi();
        toast(samo ? 'Vožnja je prestavljena' : 'Vožnja je shranjena', samo ? { besedilo: 'Razveljavi', ob: async function () {
          var u = await sb.from('dostave_voznje').update({ deleted_at: new Date().toISOString() }).eq('id', id);
          if (!u.error) u = await dostVrni(org, zac);
          if (u.error) toast(napakaBesedilo(u.error)); else { logDodaj('Dostave', 'Vožnja prestavljena', (ORGIME[org] || '') + ' · ' + datum(zacetek) + ' → ' + datum(zac)); dostOsvezi(); }
        } } : null);
      }
      else {
        if (oknoPoShranitvi()) dostOsvezi();
        else { await dostOsvezi(); if (dostPostaja(orgPostaje)) dostRisiOkno(box, orgPostaje); else if (_okno) oknoZapri(); }
        toast('Vožnja je shranjena');   // ko obrazca ni več
      }
    });
    if (nova) {
      oknoOdpri(gumb, box, function () { return $('dostNovaBtn'); }, {
        ozko: true,
        glava: function () { var h = document.createElement('h3'); h.className = 'sec-h'; h.textContent = 'Nova vožnja'; return h; },
        varuj: 'Shrani vožnjo?'
      });
    } else if (_okno) { _okno.varuj = 'Shrani spremembe?'; oknoGlava(); }
    oknoZapomni(box);
  }

  /* ══════════ REKLAMACIJE (5.08) — evidenca po strankah ══════════
     Zavihek pod Strankami (SKUPINE.stranke). Kartica = naslovnica (stranka; barva = stanje: oranžna odprta, zelena rešena)
     → datum → vrsta in kosi ›. Klik odpre okno s podrobnostmi, fotografijami in dejanji (Uredi, Rešeno / Odpri znova, Izbriši).
     »Nova reklamacija« odpre obrazec v oknu. Fotografije: bucket »dokumenti«, reklamacije/<id>/… (pomanjšane na 1600 px).
     Samo evidenca — nič se ne zaračuna (odločitev lastnika 2026-11-17). */
  var REKL = null, REKL_URL = {}, REKL_URL_DO = {}, REKL_ODPRTA = null;   // REKL_ODPRTA: kartica odprtega okna ostane, dokler je okno odprto (tudi če je filter ne bi več pokazal)
  var REKL_VRSTE = [['izgubljen', 'Izgubljen kos'], ['poskodovan', 'Poškodovan kos'], ['neociscen', 'Neočiščeno'], ['napacna_dostava', 'Napačna dostava'], ['drugo', 'Drugo']];
  function reklVrsta(v) { var x = REKL_VRSTE.filter(function (r) { return r[0] === v; })[0]; return x ? x[1] : v; }
  var REKL_FILTER = '';   // izbira v tem obisku; povezava s stranke ali lista shranjene izbire ne spremeni
  function reklFilter() { try { return REKL_FILTER || localStorage.getItem('sc-rekl-filter') || 'odprte'; } catch (e) { return 'odprte'; } }
  function reklPokazi(f) { var s = $('reklFilter'); REKL_FILTER = f; s.value = f; s.dispatchEvent(new Event('change', { bubbles: true })); }
  function reklZa(iskano, f) { pojdi('reklamacije'); $('reklIsci').value = iskano; reklPokazi(f); }
  function reklOdprtih(n) { var m = n % 100; return stevilo(n) + (m === 1 ? ' odprta' : m === 2 ? ' odprti' : (m === 3 || m === 4) ? ' odprte' : ' odprtih'); }
  function reklPoId(id) { return (REKL || []).filter(function (x) { return x.id === id; })[0] || null; }
  function reklListSt(r) { var l = r && r.note_id && LISTI.filter(function (x) { return x.id === r.note_id; })[0]; return l ? l.number : ''; }
  function reklKosi(r) { return r.kosov && r.artikel ? r.kosov + '\u00a0×\u00a0' + r.artikel : r.kosov ? sklonKosov(r.kosov) : (r.artikel || ''); }
  var REKL_STOLPCI = 'id,org_id,note_id,datum,vrsta,artikel,kosov,opis,slike,stanje,resitev,resena_at,resil,avtor,created_at';
  function reklRed(a, b) { return String(b.datum).localeCompare(String(a.datum)) || String(b.created_at).localeCompare(String(a.created_at)); }
  function reklVpisi(r) { REKL = (REKL || []).filter(function (x) { return x.id !== r.id; }).concat([r]).sort(reklRed); }
  async function naloziReklamacije() {
    var r = await beriSveze(function () {
      return vseVrstice(function (a, b) { return sb.from('reklamacije').select(REKL_STOLPCI).is('deleted_at', null).order('datum', { ascending: false }).order('created_at', { ascending: false }).order('id').range(a, b); });
    });
    if (r.error) throw r.error;
    REKL = r.data || [];
    return REKL;
  }
  // Zapis iz baze tik pred spremembo: medtem ga je lahko dopolnil kdo drug. Izbrisan → null, napako vrže.
  async function reklSveza(id) {
    var r = await sb.from('reklamacije').select(REKL_STOLPCI).eq('id', id).is('deleted_at', null).maybeSingle();
    if (r.error) throw r.error;
    if (r.data) reklVpisi(r.data); else REKL = (REKL || []).filter(function (x) { return x.id !== id; });
    return r.data || null;
  }
  function reklIzbrisana() { if (_okno) { _okno.varuj = null; oknoZapri(); } reklRisi(); toast('Reklamacija je medtem izbrisana'); }
  async function risiReklamacije() {
    var box = $('reklList'); if (!box) return;
    if (!box.dataset.zgr) {
      box.dataset.zgr = '1';
      var nb = $('reklNovaBtn'); if (nb) nb.addEventListener('click', function () { reklObrazec(null); });
      var i = $('reklIsci'); if (i) i.addEventListener('input', reklRisi);
      var f = $('reklFilter'); if (f) { f.value = reklFilter(); f.addEventListener('change', function () { if (REKL_FILTER !== f.value) { REKL_FILTER = f.value; try { localStorage.setItem('sc-rekl-filter', f.value); } catch (e) {} } reklRisi(); }); }
    }
    { var nb2 = $('reklNovaBtn'); if (nb2) nb2.classList.toggle('hidden', !sme('reklamacije', 'w')); }
    pokaziNalaganje(box);
    try { await naloziReklamacije(); }
    catch (e) { if (!box.dataset.loaded) napakaZnova(box, e, risiReklamacije); return; }
    reklRisi();
  }
  function reklRisi() {
    var box = $('reklList'); if (!box || !REKL) return;
    var q = iskBesede(($('reklIsci') || {}).value), f = reklFilter();
    var odprtih = REKL.filter(function (r) { return r.stanje === 'odprta'; }).length;
    $('sec-reklamacije').classList.toggle('brez-podatkov', !REKL.length);
    $('reklPod').textContent = odprtih ? reklOdprtih(odprtih) : '';
    var stListov = q.filter(function (b) { return /^\d+\/\d/.test(b); }), ostalo = q.filter(function (b) { return stListov.indexOf(b) < 0; });   // »5/2027« je natanko ta list, ne tudi 15/2027
    var najdeni = REKL.filter(function (r) { return stListov.every(function (b) { return iskStevilka([b], reklListSt(r)); }) && (!ostalo.length || iskUjema(ostalo, [ORGIME[r.org_id], reklVrsta(r.vrsta), r.artikel, r.opis, r.resitev, reklListSt(r), datum(r.datum)].join(' '))); });
    var list = REKL.filter(function (r) {
      if (r.id === REKL_ODPRTA) return true;
      if (f === 'odprte' && r.stanje !== 'odprta') return false;
      if (f === 'resene' && r.stanje !== 'resena') return false;
      return najdeni.indexOf(r) >= 0;
    });
    if (!list.length && q.length && najdeni.length) {   // zadetki so le med drugimi (rešenimi oziroma odprtimi)
      box.innerHTML = '<div class="rows"><div class="empty"><h3>Ni zadetkov med ' + (f === 'odprte' ? 'odprtimi' : 'rešenimi') + '</h3><button type="button" class="btn ghost" data-rekl-vse>' + (f === 'odprte' ? 'Rešene' : 'Odprte') + ' · ' + stevilo(najdeni.length) + '</button></div></div>';
      box.querySelector('[data-rekl-vse]').addEventListener('click', function () { reklPokazi('vse'); });
      box.dataset.loaded = '1'; oknoPoIzrisu(); return;
    }
    if (!list.length) {
      box.innerHTML = '<div class="rows"><div class="empty"><h3>' + (!REKL.length ? 'Še ni reklamacij' : q.length ? 'Ni zadetkov' : f === 'odprte' ? 'Ni odprtih reklamacij' : 'Ni reklamacij') + '</h3></div></div>';
      box.dataset.loaded = '1'; oknoPoIzrisu(); return;
    }
    box.innerHTML = '<div class="rows rekl-kart">' + list.map(function (r) {
      var kosi = reklKosi(r), nasl = escape_(reklVrsta(r.vrsta)) + (kosi ? '<span class="rekl-lo">\u00a0· </span><span class="rekl-ko">' + escape_(kosi) + '</span>' : '');
      return '<div class="lcell' + (r.stanje === 'resena' ? ' rekl-resena' : '') + '"><button class="row" type="button" data-rekl="' + escape_(r.id) + '" style="' + naslovnica(BARVE_STANJA[r.stanje === 'resena' ? 'green' : 'yellow'], r.id) + '" aria-haspopup="dialog">' +
        '<span><span class="row-name"><span class="row-nm">' + escape_(ORGIME[r.org_id] || 'Stranka') + '</span></span><br><span class="row-legal">' + nasl + '</span></span>' +
        '<span class="num">' + escape_(datum(r.datum)) + '</span><span class="chev" aria-hidden="true">›</span></button></div>';
    }).join('') + '</div>';
    box.dataset.loaded = '1';
    box.querySelectorAll('[data-rekl]').forEach(function (b) { b.addEventListener('click', function () { reklOdpri(b); }); });
    oknoPoIzrisu();
  }
  function reklNajdi(id) { return document.querySelector('#reklList [data-rekl="' + String(id).replace(/"/g, '\\"') + '"]'); }
  function reklGlava(id, naslov) {
    return function () {
      var d = document.createElement('div'), r = reklPoId(id);
      if (!r) { d.innerHTML = '<h3 class="sec-h">' + escape_(naslov || 'Reklamacija') + '</h3>'; return d; }
      d.innerHTML = '<h3 class="sec-h">' + escape_(ORGIME[r.org_id] || 'Reklamacija') + '</h3><div class="okno-glava-sub">' + escape_(datum(r.datum) + ' · ' + reklVrsta(r.vrsta) + (r.stanje === 'resena' ? ' · rešena' : '')) + '</div>';
      return d;
    };
  }
  function reklOdpri(btn) {
    if (_okno) return;
    var r = reklPoId(btn.dataset.rekl); if (!r) return;
    var box = document.createElement('div'); box.className = 'rekl-okno';
    reklRisiPodrobno(box, r.id);
    REKL_ODPRTA = r.id;
    oknoOdpri(btn, box, function () { return reklNajdi(r.id); }, { ozko: true, glava: reklGlava(r.id), obZaprtju: function () { REKL_ODPRTA = null; setTimeout(reklRisi, 0); } });
  }
  async function reklSlikeUrl(poti) {
    var manjka = poti.filter(function (p) { return !(REKL_URL[p] && REKL_URL_DO[p] > Date.now() + 300000); });
    if (manjka.length) {
      try { var su = await sb.storage.from('dokumenti').createSignedUrls(manjka, 3600); (su.data || []).forEach(function (x) { if (x && x.signedUrl && x.path) { REKL_URL[x.path] = x.signedUrl; REKL_URL_DO[x.path] = Date.now() + 3600000; } }); } catch (e) {}
    }
    return poti.map(function (p) { return REKL_URL[p] || ''; });
  }
  function reklRisiPodrobno(box, id) {
    var r = reklPoId(id); if (!r) return;
    var w = sme('reklamacije', 'w'), st = reklListSt(r);
    box.innerHTML = '<div class="rekl-det"><dl class="okno-dl">' +
      (reklKosi(r) ? '<dt>Kosi</dt><dd>' + escape_(reklKosi(r)) + '</dd>' : '') +
      (st ? '<dt>Spremni list</dt><dd><button type="button" class="link-btn" data-rekl-list>' + escape_(st) + '</button></dd>' : '') +
      (r.opis ? '<dt>Opis</dt><dd class="rekl-besedilo">' + escape_(r.opis) + '</dd>' : '') +
      '<dt>Stanje</dt><dd>' + (r.stanje === 'resena' ? 'Rešena' + (r.resena_at ? ' ' + escape_(datum(isoLokalno(slo(r.resena_at)))) : '') + (r.resil ? ' · ' + escape_(r.resil) : '') : 'Odprta') + '</dd>' +
      (r.resitev ? '<dt>Rešitev</dt><dd class="rekl-besedilo">' + escape_(r.resitev) + '</dd>' : '') +
      (r.avtor ? '<dt>Vpisal</dt><dd>' + escape_(r.avtor) + '</dd>' : '') + '</dl>' +
      ((r.slike || []).length ? '<div class="rekl-slike">' + r.slike.map(function (p, i) { return '<button type="button" class="rekl-slika" data-slika="' + i + '" aria-label="Fotografija ' + (i + 1) + '"><img alt="" decoding="async"></button>'; }).join('') + '</div>' : '') +
      (w ? '<div class="u-acts rekl-akc"><button type="button" class="danger" data-rekl-brisi>Izbriši</button><button type="button" data-rekl-uredi>Uredi</button>' +
        (r.stanje === 'odprta' ? '<button type="button" class="ur-save" data-rekl-resi>Označi kot rešeno</button>' : '<button type="button" data-rekl-odpri>Odpri znova</button>') + '</div>' : '') + '</div>';
    if ((r.slike || []).length) reklSlikeUrl(r.slike).then(function (urls) {
      box.querySelectorAll('.rekl-slika').forEach(function (b, i) { var img = b.querySelector('img'); if (img && urls[i]) img.src = urls[i]; });
    });
    box.querySelectorAll('.rekl-slika').forEach(function (b) { b.addEventListener('click', function () { odpriVZavihku(async function () { return (await reklSlikeUrl([r.slike[+b.dataset.slika]]))[0]; }, 'Fotografije ni bilo mogoče odpreti.'); }); });
    var g = function (s) { return box.querySelector(s); };
    if (g('[data-rekl-list]')) g('[data-rekl-list]').addEventListener('click', function () { arhivList(r.note_id); });
    if (g('[data-rekl-uredi]')) g('[data-rekl-uredi]').addEventListener('click', async function () {
      var b = this, s; b.disabled = true; b.classList.add('nalaga');
      try { s = await reklSveza(id); }
      catch (e) { toast(napakaBesedilo(e)); b.disabled = false; b.classList.remove('nalaga'); return; }
      if (!b.isConnected) return;
      if (s) reklObrazec(s, box); else reklIzbrisana();
    });
    if (g('[data-rekl-resi]')) g('[data-rekl-resi]').addEventListener('click', async function () {
      var t = await vnesiModal({ naslov: 'Označi kot rešeno', oznaka: 'Kako je bila rešena', privzeto: r.resitev || '', potrdi: 'Rešeno' });
      if (t === null) return;
      await reklShraniStanje(id, box, { stanje: 'resena', resitev: String(t).trim() || null, resena_at: new Date().toISOString(), resil: JAZIME || null }, 'Rešeno');
    });
    if (g('[data-rekl-odpri]')) g('[data-rekl-odpri]').addEventListener('click', async function () {
      if (!await reklShraniStanje(id, box, { stanje: 'odprta', resena_at: null, resil: null }, 'Odprto znova')) return;
      toast('Reklamacija je spet odprta', { besedilo: 'Razveljavi', ob: function () { reklShraniStanje(id, box, { stanje: 'resena', resena_at: r.resena_at, resil: r.resil }, 'Rešeno'); } });
    });
    if (g('[data-rekl-brisi]')) g('[data-rekl-brisi]').addEventListener('click', async function () {
      var ok = await potrdiModal({ naslov: 'Izbriši reklamacijo?', sporocilo: (ORGIME[r.org_id] || '') + ' · ' + datum(r.datum) + ' · ' + reklVrsta(r.vrsta), potrdi: 'Izbriši', nevarno: true });
      if (!ok) return;
      var u = await sb.from('reklamacije').update({ deleted_at: new Date().toISOString() }).eq('id', r.id);
      if (u.error) { toast(napakaBesedilo(u.error)); return; }
      var opis = (ORGIME[r.org_id] || '') + ' · ' + datum(r.datum) + ' · ' + reklVrsta(r.vrsta); logDodaj('Reklamacije', 'Izbrisano', opis);
      REKL = REKL.filter(function (x) { return x.id !== r.id; });
      if (_okno) oknoZapri();
      reklRisi(); toastIzbris('Reklamacija je izbrisana', 'reklamacije', 'id', r.id, function () { logDodaj('Reklamacije', 'Obnovljeno', opis); reklVpisi(r); reklRisi(); });
    });
  }
  // Zapiše se le, če je reklamacija še v stanju, ki ga kaže okno; sicer okno pokaže, kaj je medtem naredil kdo drug.
  async function reklShraniStanje(id, box, sprememba, dnevnik) {
    var prej = reklPoId(id); if (!prej) return false;
    var u = await sb.from('reklamacije').update(sprememba).eq('id', id).eq('stanje', prej.stanje).is('deleted_at', null).select(REKL_STOLPCI).maybeSingle(), r = u.data;
    try { if (u.error) throw u.error; if (!r) r = await reklSveza(id); }
    catch (e) { toast(napakaBesedilo(e)); return false; }
    if (!r) { reklIzbrisana(); return false; }
    if (u.data) { reklVpisi(r); logDodaj('Reklamacije', dnevnik, (ORGIME[r.org_id] || '') + ' · ' + datum(r.datum) + ' · ' + reklVrsta(r.vrsta)); }
    else toast(r.stanje === 'resena' ? 'Reklamacija je že rešena' : 'Reklamacija je že odprta');
    if (!box.isConnected) reklRisi();   // Razveljavi po zaprtju okna
    else { reklRisiPodrobno(box, id); if (_okno && _okno.glavaFn) oknoGlava(); }   // kartice se izrišejo ob zaprtju okna (rešena izgine iz »Odprte« šele takrat)
    return !!u.data;
  }
  // pomanjšana fotografija (daljša stranica največ 1600 px), JPEG
  // id, ki ga določi brskalnik: ponovljen zapis po izgubljenem odgovoru dopolni istega, ne ustvari drugega
  function novUuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
    var h = [].map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
  }
  function reklSlikaBlob(file) {
    return new Promise(function (ok, ne) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        try {
          var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
          c.toBlob(function (b) { b ? ok(b) : ne(new Error('slika')); }, 'image/jpeg', 0.82);
        } catch (e) { ne(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); ne(new Error('Fotografije ni bilo mogoče prebrati.')); };
      img.src = url;
    });
  }
  // obrazec: r = null → nova (okno iz gumba »Nova reklamacija«), sicer urejanje v odprtem oknu (box)
  async function reklObrazec(r, box) {
    var nova = !r;
    if (nova && _okno) return;
    var gumb = $('reklNovaBtn');
    if (nova) { if (!await gumbBeri(gumb, naloziClane)) return; box = $('reklNovaBox'); }
    var vrstaOpc = REKL_VRSTE.map(function (v) { return '<option value="' + v[0] + '"' + (r && r.vrsta === v[0] ? ' selected' : '') + '>' + v[1] + '</option>'; }).join('');
    var id = r ? r.id : novUuid(), slike = (r && r.slike || []).slice(), nove = [], opuscene = [];   // opuscene: naložene, nato odstranjene iz obrazca
    box.innerHTML = '<div class="ur-form rekl-obr">' +
      '<label class="ur-f"><span>Stranka</span><select data-org>' + (nova ? '<option value="">Izberi stranko</option>' : '') + strankeOpc(r && r.org_id) + '</select></label>' +
      '<div class="ur-grid nl-2 rekl-dv"><label class="ur-f"><span>Datum</span><input type="date" data-datum value="' + escape_(r ? r.datum : danes10()) + '"></label>' +
      '<label class="ur-f"><span>Vrsta</span><select data-vrsta>' + vrstaOpc + '</select></label></div>' +
      '<label class="ur-f"><span>Spremni list</span><select data-list></select></label>' +
      '<div class="ur-grid nl-2 rekl-ak"><label class="ur-f"><span>Artikel</span><input type="text" data-artikel list="reklArtikli" autocomplete="off" value="' + escape_(r && r.artikel || '') + '"><datalist id="reklArtikli"></datalist></label>' +
      '<label class="ur-f"><span>Kosi</span><input type="number" min="1" step="1" inputmode="numeric" data-kosov value="' + escape_(r && r.kosov ? String(r.kosov) : '') + '"></label></div>' +
      '<label class="ur-f"><span>Opis</span><textarea rows="3" data-opis>' + escape_(r && r.opis || '') + '</textarea></label>' +
      '<div class="ur-f"><span>Fotografije</span><div class="rekl-slike rekl-slike-ur" data-slike></div><input type="file" accept="image/*" multiple hidden data-datoteke></div>' +
      '<div class="u-acts obr-akc"><p class="u-sub ur-msg" data-msg role="status" aria-live="polite"></p><button type="button" data-preklici>Prekliči</button><button type="button" class="ur-save" data-shrani>' + (nova ? 'Dodaj' : 'Shrani') + '</button></div></div>';
    var g = function (s) { return box.querySelector(s); };
    function napolniOdvisno() {   // artikli in spremni listi izbrane stranke
      var org = g('[data-org]').value, vezan = r && r.org_id === org ? r.note_id : null;   // že vezan list ostane na izbiro, tudi star ali izbrisan
      g('#reklArtikli').innerHTML = (CLANI || []).filter(function (a) { return a.org_id === org && a.name; }).map(function (a) { return '<option value="' + escape_(a.name) + '"></option>'; }).join('');
      var meja = isoLokalno(slo(Date.now() - 120 * 864e5));
      var listi = LISTI.filter(function (l) { return l.id === vezan || (l.org_id === org && l.doc_date >= meja); }).filter(function (l, i) { return i < 80 || l.id === vezan; });
      g('[data-list]').innerHTML = '<option value="">Brez spremnega lista</option>' +
        (vezan && !listi.some(function (l) { return l.id === vezan; }) ? '<option value="' + escape_(vezan) + '" selected>' + (LISTI_DELNI ? 'Starejši' : 'Izbrisan') + ' spremni list</option>' : '') +
        listi.map(function (l) { return '<option value="' + escape_(l.id) + '"' + (l.id === vezan ? ' selected' : '') + '>' + escape_(l.number + ' · ' + datum(l.doc_date)) + '</option>'; }).join('');
    }
    function risiSlike() {
      var h = g('[data-slike]');
      h.dataset.odtis = slike.concat(nove.map(function (n) { return n.url; })).join('|');
      h.innerHTML = slike.map(function (p, i) { return '<span class="rekl-slika"><img alt="" data-pot="' + escape_(p) + '"><button type="button" class="rekl-slika-x" data-x-star="' + i + '" aria-label="Odstrani fotografijo">' + IKO_ZAPRI + '</button></span>'; }).join('') +
        nove.map(function (n, i) { return '<span class="rekl-slika"><img alt="" src="' + n.url + '"><button type="button" class="rekl-slika-x" data-x-nova="' + i + '" aria-label="Odstrani fotografijo">' + IKO_ZAPRI + '</button></span>'; }).join('') +
        '<button type="button" class="rekl-slika rekl-slika-dodaj" data-dodaj aria-label="Dodaj fotografijo">' + IKO_T_PLUS + '</button>';
      if (slike.length) reklSlikeUrl(slike).then(function (u) { h.querySelectorAll('img[data-pot]').forEach(function (img, i) { if (u[i]) img.src = u[i]; }); });
    }
    // Opuščen vnos: naložene fotografije se izbrišejo le, če jih reklamacija v bazi res nima (odgovor na zapis se je lahko izgubil).
    async function pospravi() {
      var poti = opuscene.concat(nove.map(function (n) { URL.revokeObjectURL(n.url); return n.pot; }).filter(Boolean));
      if (!poti.length) return;
      var x = await sb.from('reklamacije').select('slike').eq('id', id).maybeSingle(); if (x.error) return;
      var ima = (x.data && x.data.slike) || [], proste = poti.filter(function (p) { return ima.indexOf(p) < 0; });
      if (proste.length) { try { await sb.storage.from('dokumenti').remove(proste); } catch (e) {} }
      if (x.data) naloziReklamacije().then(reklRisi, function () {});
    }
    napolniOdvisno(); risiSlike();
    if (!nova && !CLANI) naloziClane().then(function () { if (g('[data-org]')) napolniOdvisno(); }, function () {});
    g('[data-org]').addEventListener('change', napolniOdvisno);
    g('.rekl-obr').addEventListener('click', function (e) {
      if (e.target.closest('[data-dodaj]')) { g('[data-datoteke]').click(); return; }
      var xs = e.target.closest('[data-x-star]'); if (xs) { slike.splice(+xs.dataset.xStar, 1); risiSlike(); return; }
      var xn = e.target.closest('[data-x-nova]'); if (xn) { var n = nove.splice(+xn.dataset.xNova, 1)[0]; URL.revokeObjectURL(n.url); if (n.pot) opuscene.push(n.pot); risiSlike(); return; }
    });
    g('[data-datoteke]').addEventListener('change', function () {
      [].forEach.call(this.files || [], function (f) { if (/^image\//.test(f.type) || /\.(jpe?g|png|heic|webp)$/i.test(f.name)) nove.push({ f: f, url: URL.createObjectURL(f) }); });
      this.value = ''; risiSlike();
    });
    function vPodrobno() { if (_okno) { _okno.varuj = null; _okno.zavrzi = null; } reklRisiPodrobno(box, id); if (_okno) oknoGlava(); }
    g('[data-preklici]').addEventListener('click', function () { if (nova) oknoKoncaj(); else oknoKoncaj(function () { pospravi(); vPodrobno(); }); });
    g('[data-shrani]').addEventListener('click', async function () {
      var btn = this, msg = g('[data-msg]'), org = g('[data-org]').value;
      if (!org) { napakaObr(msg, 'Izberi stranko.', g('[data-org]')); return; }
      var dP = g('[data-datum]'), dNi = (dP.value || datumSlab(dP)) && datumNapaka(dP, 0);
      if (dNi) { napakaObr(msg, dNi, dP); return; }
      var kos = kosovIz(g('[data-kosov]').value);
      var zapis = { org_id: org, datum: g('[data-datum]').value || (r ? r.datum : danes10()), vrsta: g('[data-vrsta]').value, artikel: g('[data-artikel]').value.trim() || null,
        kosov: kos > 0 ? kos : null, note_id: g('[data-list]').value || null, opis: g('[data-opis]').value.trim() || null };
      btn.disabled = true; btn.classList.add('nalaga'); napakaObr(msg, '');
      try {
        // najprej fotografije, nato vpis v enem kosu: če slika spodleti, ne ostane pol reklamacije
        var nalozene = [], odstranjene = (r && r.slike || []).filter(function (p) { return slike.indexOf(p) < 0; }).concat(opuscene);
        for (var i = 0; i < nove.length; i++) {
          if (nove[i].pot) { nalozene.push(nove[i].pot); continue; }
          msg.textContent = 'Nalagam fotografije … ' + (i + 1) + ' / ' + nove.length;
          var blob = await reklSlikaBlob(nove[i].f), pot = 'reklamacije/' + id + '/' + Date.now().toString(36) + '-' + i + '.jpg';
          var up = await sb.storage.from('dokumenti').upload(pot, blob, { contentType: 'image/jpeg', cacheControl: '3600', upsert: false });
          if (up.error) throw up.error;
          nove[i].pot = pot; nalozene.push(pot);
        }
        var sh = null;
        if (nova) sh = await sb.from('reklamacije').upsert(Object.assign(zapis, { id: id, slike: nalozene, avtor: JAZIME || null, stanje: 'odprta' }), { onConflict: 'id' }).select(REKL_STOLPCI).single();
        else {   // zapiše se le, kar je spremenjeno: obrazec ne prepiše, kar je medtem vpisal kdo drug
          Object.keys(zapis).forEach(function (k) { if (String(zapis[k] == null ? '' : zapis[k]) === String(r[k] == null ? '' : r[k])) delete zapis[k]; });
          if (nalozene.length || odstranjene.length) {
            var sv = await reklSveza(id);
            if (sv) zapis.slike = (sv.slike || []).filter(function (p) { return odstranjene.indexOf(p) < 0 && nalozene.indexOf(p) < 0; }).concat(nalozene);
          }
          if (!Object.keys(zapis).length) { if (!oknoPoShranitvi()) vPodrobno(); return; }
          sh = await sb.from('reklamacije').update(zapis).eq('id', id).is('deleted_at', null).select(REKL_STOLPCI).maybeSingle();
          if (!sh.error && !sh.data) { pospravi(); reklIzbrisana(); return; }
        }
        if (sh.error) throw sh.error;
        var z = sh.data; reklVpisi(z);
        if (odstranjene.length) { try { await sb.storage.from('dokumenti').remove(odstranjene); } catch (e2) {} }
        logDodaj('Reklamacije', nova ? 'Dodano' : 'Urejeno', (ORGIME[z.org_id] || '') + ' · ' + datum(z.datum) + ' · ' + reklVrsta(z.vrsta));
        nove.forEach(function (n) { URL.revokeObjectURL(n.url); });
        if (nova) { if (_okno) { _okno.varuj = null; oknoZapri(); } toast('Reklamacija je vpisana'); }
        else if (!oknoPoShranitvi()) vPodrobno();
        reklRisi(); naloziReklamacije().then(reklRisi, function () {});
      } catch (e) { napakaObr(msg, napakaBesedilo(e)); btn.disabled = false; btn.classList.remove('nalaga'); }
    });
    if (nova) {
      oknoOdpri(gumb, box, function () { return $('reklNovaBtn'); }, {
        ozko: true,
        glava: function () { var h = document.createElement('h3'); h.className = 'sec-h'; h.textContent = 'Nova reklamacija'; return h; },
        varuj: 'Shrani reklamacijo?', obZaprtju: function () { box.innerHTML = ''; }, zavrzi: pospravi
      });
    } else if (_okno) { _okno.varuj = 'Shrani spremembe?'; _okno.zavrzi = pospravi; }
    oknoZapomni(box);
    if (nova) setTimeout(function () { var s = g('[data-org]'); if (s) s.focus(); }, 380);
  }

  /* ══════════ KATALOG (stranka) ══════════ */
  async function risiKatalog() {
    if (!MOJEPODJETJE) {
      $('katalogList').innerHTML = '<div class="rows"><div class="empty">' + '<h3>Račun ni povezan s podjetjem</h3></div></div>';
      return;
    }
    var kbox = $('katalogList');
    pokaziNalaganje(kbox);
    const {
      data, error
    } = await sb.from('artikli_stranke').select('name').eq('org_id', MOJEPODJETJE.id).order('sort_order').order('id');
    if (error) {
      if (!kbox.dataset.loaded) {
        $('katalogPod').textContent = '';
        napakaZnova(kbox, error, function () { risiKatalog(); });
      }
      return;
    }
    $('katalogPod').textContent = data && data.length ? sklonArtiklov(data.length) : '';
    kbox.innerHTML = data && data.length ? '<ul class="kat-sez">' + data.map(a => '<li>' + escape_(a.name) + '</li>').join('') + '</ul>' : '<div class="empty"><h3>Katalog je prazen</h3></div>';
    kbox.dataset.loaded = '1';
  }

  /* ══════════ APLIKACIJA ZA TABLICO ══════════
     Namestitveni paket leži poleg spletne različice, ne v kodi portala.
     Če ga še ni, to tu tudi piše — namesto strani 404. */
  // ?v= ob vsaki novi različici aplikacije (aplikacija/zgradi.py): brskalnik in predpomnilnik vzameta nov paket.
  var APK_POT = 'tablica/Pralnica-sync.apk?v=11.21';
  var RFID_APK_POT = 'rfid/SmartClean-RFID.apk?v=1.10';   // aplikacija-rfid/zgradi.py (VERZIJA)

  function risiAplikacijo() {
    var p = document.getElementById('apkPanel');
    if (!p) return;
    var url = new URL(APK_POT, location.href).href;

    var ver = function (pot) { var v = (/[?&]v=([^&]+)/.exec(pot) || [])[1]; return v ? 'Različica ' + escape_(v) : ''; };
    var vrsta = function (id, naslov, pod, akcija) {
      return '<div class="nast-vr nast-app"' + (id ? ' id="' + id + '"' : '') + '><div><h3 class="nast-im">' + naslov + '</h3>' + (pod ? '<p class="nast-pod">' + pod + '<span class="apk-mb"></span></p>' : '') + '</div>' + akcija + '</div>';
    };
    var prenesi = function (u, ime) { return '<a class="btn btn-alt btn-narrow apk-dl" href="' + escape_(u) + '" download aria-label="Prenesi ' + ime + '">Prenesi</a>'; };
    var rfidUrl = new URL(RFID_APK_POT, location.href).href;
    p.innerHTML = '<div class="panel nast">' +
      vrsta('', 'Spletna aplikacija', '', '<a class="btn btn-alt btn-narrow" href="mobile/" target="_blank" rel="noopener" aria-label="Odpri spletno aplikacijo">Odpri</a>') +
      vrsta('apkTablet', 'Tablica (Android)', ver(APK_POT), prenesi(url, 'aplikacijo za tablico')) +
      (sme('cipi', 'r') ? vrsta('apkRfid', 'SmartClean RFID (Android)', ver(RFID_APK_POT), prenesi(rfidUrl, 'SmartClean RFID')) : '') +
      vrsta('', 'Dostava', '', '<a class="btn btn-alt btn-narrow" href="https://dostava.smartclean.si" target="_blank" rel="noopener" aria-label="Odpri aplikacijo Dostava">Odpri</a>') +
      '</div>';

    // Gumb »Prenesi« je viden TAKOJ (skupaj z ostalimi); velikost (MB) se le pripiše, ko HEAD odgovori.
    [[url, 'apkTablet'], [rfidUrl, 'apkRfid']].forEach(function (a) {
      if (!document.getElementById(a[1])) return;
      fetch(a[0], { method: 'HEAD' }).then(function (r) {
        if (!r.ok) throw new Error('ni ga');
        var mb = Number(r.headers.get('content-length') || 0) / 1048576;
        var t = document.getElementById(a[1]); if (!t) return;
        var mbEl = t.querySelector('.apk-mb');
        if (mbEl && mb) mbEl.textContent = ' · ' + fmtStevilo1(mb) + '\u00a0MB';
      }).catch(function () {
        var t = document.getElementById(a[1]); if (!t) return;
        var dl = t.querySelector('.apk-dl');
        if (dl) dl.outerHTML = '<span class="nast-pod">Trenutno ni na voljo</span>';
      });
    });
  }

  /* ══════════ DOKUMENTI (4.67) — mape in datoteke ══════════
     Model: tabela documents (mapa = pot nadrejene mape, '' = koren; ime; je_mapa), datoteke v zasebnem bucketu
     »dokumenti«. Varnost je v bazi (71_dokumenti_varnost.sql): dostop le aktivno osebje in lastnik, zaklenjene mape
     ni mogoče brisati/premikati, premik mape je ena transakcija (dok_premakni), imena so v mapi unikatna.
     Videz: kartice z naslovnico kot drugod (slika = predogled, ostalo = vrsta na sivi podlagi), datoteka se odpre
     v oknu (predogled, podatki, dejanja). Pot mape je v naslovu strani (#dokumenti/Mapa/Podmapa) — nazaj deluje. */
  var DOKUMENTI = null, _dokPot = '', _dokNalagam = false, _dokVKosu = false;
  // .in() z dolgim seznamom preseže dovoljeno dolžino naslova: po 100 naenkrat. Vrne napako ali null.
  async function poKosih(ids, delaj) { for (var i = 0; i < ids.length; i += 100) { var r = await delaj(ids.slice(i, i + 100)); if (r && r.error) return r.error; } return null; }
  function dokVpisi(r) { DOKUMENTI = [r].concat(DOKUMENTI || []); }   // seznam se morda še ni naložil
  var DOK_URL = {}, DOK_URL_DO = {};   // podpisane povezave (le za prikazane slike) in njihov iztek
  var DOK_MAX_MB = 25;
  var DOK_DOVOLJENE = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif'];
  var IKO_MAPA = ikoG('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>');
  var IKO_KLJUC = ikoG('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>');
  var IKO_VEC = ikoG('<path d="M5 12h.01M12 12h.01M19 12h.01"/>');
  var IKO_KAMERA = ikoG('<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>');
  var IKO_NALOZI = ikoG('<path d="M12 16V5M7 10l5-5 5 5"/><path d="M5 20h14"/>');
  var IKO_ODPRI = ikoG('<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>');
  var _dokZacetnaPot = dokPotIzHash();   // globoka povezava (#dokumenti/Računi) — pojdi() naslov skrajša, zato jo shranimo takoj

  function dokPotIzHash() {
    var h = location.hash || ''; if (h.indexOf('#dokumenti') !== 0) return null;
    var r = h.slice(10).replace(/^\//, '');
    return r ? r.split('/').map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } }).join('/') : '';
  }
  function dokHash(pot) { return '#dokumenti' + (pot ? '/' + pot.split('/').map(encodeURIComponent).join('/') : ''); }
  function dokIzKosa() { _dokVKosu = false; if ($('dokKosPov')) $('dokKosPov').hidden = !sme('dokumenti', 'x'); }
  function dokPojdi(pot, zamenjaj) {
    _dokPot = pot || ''; dokIzKosa();
    if (!zamenjaj && !zgoVnos()) try { history.replaceState({ y: window.scrollY }, ''); } catch (e) {}   // Nazaj se vrne na isto mesto
    zgoNaslov(dokHash(_dokPot), !zamenjaj);
    if ($('dokIsci')) $('dokIsci').value = '';
    dokRisi(); window.scrollTo(0, 0);
  }
  // Nazaj/Naprej med mapami
  function dokIzNaslova(st) {
    var p = dokPotIzHash(); if (p == null) return;
    var sec = $('sec-dokumenti');
    if (!sec || sec.classList.contains('hidden')) { if (sec && sme('dokumenti', 'r')) { _dokZacetnaPot = p; pojdi('dokumenti', true); } return; }
    if (p === _dokPot && !_dokVKosu) return;
    dokZapriMeni();
    _dokPot = p; dokIzKosa(); dokRisi();
    window.scrollTo(0, (st && st.y) || 0);
  }

  function dokImeRow(r) { return r.ime || r.opomba || (r.storage_path ? r.storage_path.split('/').pop().replace(/^\d+_/, '') : 'datoteka'); }
  function dokPotMape(r) { return (r.mapa ? r.mapa + '/' : '') + dokImeRow(r); }
  function dokPripona(r) { var m = /\.([a-z0-9]+)$/i.exec(dokImeRow(r)); return (m ? m[1] : '').toLowerCase(); }
  function dokVrsta(r) {
    var e = dokPripona(r), mime = (r.mime || '').toLowerCase();
    if (/^image\//.test(mime) || /^(jpe?g|png|gif|webp|heic|heif)$/.test(e)) return 'slika';
    if (e === 'pdf' || mime.indexOf('pdf') >= 0) return 'pdf';
    return 'datoteka';
  }
  function dokOznaka(r) { var e = dokPripona(r); return (e || (dokVrsta(r) === 'pdf' ? 'pdf' : 'dat')).toUpperCase().slice(0, 4); }
  function dokVelikost(b) { if (b == null || b === '') return ''; b = Number(b) || 0; if (b < 1024) return b + ' B'; if (b < 1048576) return Math.round(b / 1024) + ' KB'; return (Math.round(b / 104857.6) / 10).toLocaleString('sl-SI') + ' MB'; }
  function dokTranslit(s) { return String(s == null ? '' : s).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D'); }
  function dokVarnoIme(s) { var v = dokTranslit(s).replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').replace(/^[_.]+|_+$/g, ''); return v || 'datoteka'; }
  function dokStoragePot(cilj, ime) {
    var seg = String(cilj || '').split('/').filter(Boolean).map(dokVarnoIme);
    return (seg.length ? seg.join('/') + '/' : '') + Date.now() + '_' + Math.random().toString(36).slice(2, 6) + '_' + dokVarnoIme(ime);
  }
  // Ime (mape ali datoteke) iz vnosa: brez / in \, ne samo pike, največ 200 znakov
  function dokPocistiIme(s) { s = String(s == null ? '' : s).replace(/[\/\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200); return /^\.*$/.test(s) ? '' : s; }
  function dokObstaja(ime, cilj, jeMapa, razenId) {
    var k = dokTranslit(ime).toLowerCase();
    return (DOKUMENTI || []).some(function (x) { return x.id !== razenId && (x.mapa || '') === (cilj || '') && !!x.je_mapa === !!jeMapa && dokTranslit(dokImeRow(x)).toLowerCase() === k; });
  }
  function dokUnikatnoImeV(name, cilj, jeMapa, razenId) {
    if (!dokObstaja(name, cilj, jeMapa, razenId)) return name;
    var m = /^(.*?)(\.[a-z0-9]+)?$/i.exec(name), baza = m[1], ext = m[2] || '', i = 2;
    while (dokObstaja(baza + ' (' + i + ')' + ext, cilj, jeMapa, razenId)) i++;
    return baza + ' (' + i + ')' + ext;
  }
  function dokZaklenjen(r) {   // r ali katera od nadrejenih map je zaklenjena (enako preverja baza)
    if (r.je_mapa && r.zaklenjeno) return true;
    var mp = r.mapa || '';
    return (DOKUMENTI || []).some(function (f) { if (!f.je_mapa || !f.zaklenjeno) return false; var p = dokPotMape(f); return mp === p || mp.indexOf(p + '/') === 0; });
  }
  function dokOtroci(r) { var p = dokPotMape(r); return (DOKUMENTI || []).filter(function (x) { return x.id !== r.id && ((x.mapa || '') === p || (x.mapa || '').indexOf(p + '/') === 0); }); }
  function dokNajdi(id) { return (DOKUMENTI || []).filter(function (x) { return x.id === id; })[0] || null; }
  // Mapa, v katero gre nov zapis, mora biti še tam: sicer datoteke ne bi videl nihče. Če je ni, seznam osveži in pokaže najbližjo.
  async function dokMapaJe(pot) {
    if (!pot) return true;
    var i = pot.lastIndexOf('/'), r = await sb.from('documents').select('id').eq('je_mapa', true).eq('mapa', i < 0 ? '' : pot.slice(0, i)).eq('ime', pot.slice(i + 1)).is('deleted_at', null).limit(1);
    if (r.error) throw r.error;
    if (r.data.length) return true;
    await risiDokumenti(true);
    while (_dokPot && !(DOKUMENTI || []).some(function (x) { return x.je_mapa && dokPotMape(x) === _dokPot; })) _dokPot = _dokPot.slice(0, Math.max(0, _dokPot.lastIndexOf('/')));
    if (_secZdaj === 'dokumenti') { zgoNaslov(dokHash(_dokPot)); if (!_dokVKosu) dokRisi(); }
    return false;
  }
  function dokMapeNi(pot) { return 'Mapa »' + pot.split('/').pop() + '« je medtem preimenovana, premaknjena ali izbrisana.'; }
  // Svež zapis pred preimenovanjem ali premikom: baza vedno zapiše ime in mapo skupaj
  async function dokSvez(r) {
    var s = await sb.from('documents').select('id,mapa,ime,storage_path,je_mapa,zaklenjeno').eq('id', r.id).is('deleted_at', null).maybeSingle();
    if (s.error) { toast(napakaBesedilo(s.error)); return null; }
    if (!s.data) { toast(r.je_mapa ? 'Mapa je medtem izbrisana' : 'Datoteka je medtem izbrisana'); risiDokumenti(); return null; }
    var v = dokNajdi(r.id); s.data.mapa = s.data.mapa || '';
    if (!v || (v.mapa || '') !== s.data.mapa || (s.data.ime && dokImeRow(v) !== s.data.ime)) await risiDokumenti(true);   // premaknjena mapa: tudi njena vsebina
    return s.data;
  }

  // ── nalaganje seznama: črta le ob prvem nalaganju, sicer prikaže zadnje znano in osveži v ozadju ──
  var _dokGen = 0;
  async function risiDokumenti(prednalozi) {
    var box = $('dokList'), sec = $('sec-dokumenti'); if (!box) return;
    if (prednalozi && sec && !sec.classList.contains('hidden')) prednalozi = false;   // razdelek je že odprt: izriši
    var w = sme('dokumenti', 'w'), x = sme('dokumenti', 'x');
    ['dokNovaMapa', 'dokNaloziBtn', 'dokSkenirajBtn'].forEach(function (id) { var b = $(id); if (b) b.hidden = !w; });
    if ($('dokKosPov')) $('dokKosPov').hidden = !x || !DOKUMENTI;
    if (!DOKUMENTI && !box.firstChild) box.innerHTML = NALAGANJE;
    if (!prednalozi && _dokZacetnaPot != null) { _dokPot = _dokZacetnaPot; _dokZacetnaPot = null; zgoNaslov(dokHash(_dokPot)); }
    else if (!prednalozi) { var hp = dokPotIzHash(); if (hp != null && hp !== _dokPot) _dokPot = hp; else if (hp == null) zgoNaslov(dokHash(_dokPot)); }
    if (DOKUMENTI && !prednalozi && !_dokVKosu) dokRisi();
    var gen = ++_dokGen, res;
    try {
      res = await beriSveze(function () { return vseVrstice(function (a, b) {
        return sb.from('documents').select('id,storage_path,mime,velikost,created_at,mapa,ime,je_mapa,zaklenjeno,opomba')
          .is('deleted_at', null).order('created_at', { ascending: false }).order('id', { ascending: false }).range(a, b);
      }); });
    } catch (e) { res = { error: e }; }
    if (gen !== _dokGen) return;
    if (res.error) {
      if (!DOKUMENTI && !prednalozi) {
        napakaZnova(box, res.error, function () { risiDokumenti(); });
      }
      return;
    }
    DOKUMENTI = (res.data || []).map(function (r) { if (r.mapa == null) r.mapa = ''; return r; });
    if ($('dokKosPov') && !_dokVKosu) $('dokKosPov').hidden = !x;
    if (prednalozi) dokPodpisi(DOKUMENTI.filter(function (r) { return (r.mapa || '') === _dokPot; }));   // sličice so ob odprtju že podpisane
    else if (!_dokVKosu) dokRisi();
  }

  // podpiše le slike, ki so prikazane (sličice); povezave veljajo 1 h, obnovijo se 5 min pred iztekom
  async function dokPodpisi(vrstice) {
    var zdaj = Date.now();
    var poti = vrstice.filter(function (r) { return r.storage_path && dokVrsta(r) === 'slika' && !(DOK_URL[r.storage_path] && DOK_URL_DO[r.storage_path] > zdaj + 300000); }).map(function (r) { return r.storage_path; });
    if (!poti.length) return false;
    try {
      var su = await sb.storage.from('dokumenti').createSignedUrls(poti, 3600);
      (su && su.data ? su.data : []).forEach(function (x) { if (x && x.path && x.signedUrl) { DOK_URL[x.path] = x.signedUrl; DOK_URL_DO[x.path] = zdaj + 3600000; } });
      return true;
    } catch (e) { return false; }
  }
  async function dokPovezava(r, sekund, prenos) {
    var opt = prenos ? { download: dokImeRow(r) } : undefined;
    var s = await sb.storage.from('dokumenti').createSignedUrl(r.storage_path, sekund || 300, opt);
    if (s.error || !s.data) throw s.error || new Error('Povezave ni bilo mogoče ustvariti.');
    return s.data.signedUrl;
  }

  function dokVrstice() {
    var q = dokTranslit(($('dokIsci') && $('dokIsci').value) || '').trim().toLowerCase();
    var vsi = DOKUMENTI || [], sort = ($('dokSort') && $('dokSort').value) || 'novi';
    var mape, dat;
    if (q) {
      var ujema = function (r) { return dokTranslit(dokImeRow(r)).toLowerCase().indexOf(q) >= 0; };
      mape = vsi.filter(function (r) { return r.je_mapa && ujema(r); });
      dat = vsi.filter(function (r) { return !r.je_mapa && ujema(r); });
    } else {
      var v = vsi.filter(function (r) { return (r.mapa || '') === _dokPot; });
      mape = v.filter(function (r) { return r.je_mapa; }); dat = v.filter(function (r) { return !r.je_mapa; });
    }
    var poImenu = function (a, b) { return dokImeRow(a).localeCompare(dokImeRow(b), 'sl', { numeric: true, sensitivity: 'base' }); };
    mape.sort(poImenu);
    if (sort === 'ime') dat.sort(poImenu);
    else if (sort === 'vel') dat.sort(function (a, b) { return (Number(b.velikost) || 0) - (Number(a.velikost) || 0); });
    else dat.sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
    return { mape: mape, dat: dat, q: q };
  }
  function dokMetaMape(r) {
    var p = dokPotMape(r), n = (DOKUMENTI || []).filter(function (x) { return (x.mapa || '') === p; }).length;
    return n === 0 ? 'Prazna' : n + ' ' + (n === 1 ? 'element' : n === 2 ? 'elementa' : (n === 3 || n === 4) ? 'elementi' : 'elementov');
  }
  function dokMetaDat(r, zPotjo) {
    var d = [dokVelikost(r.velikost), r.created_at ? datum(String(r.created_at).slice(0, 10)) : ''].filter(Boolean);
    if (zPotjo) d.push(r.mapa ? r.mapa.replace(/\//g, ' › ') : 'Dokumenti');
    return d.join(' · ');
  }

  function dokRisi() {
    var box = $('dokList'); if (!box || !DOKUMENTI) return;
    var r = dokVrstice(), w = sme('dokumenti', 'w'), x = sme('dokumenti', 'x');
    $('sec-dokumenti').classList.toggle('brez-podatkov', !DOKUMENTI.length);
    var pod = $('dokPod');
    if (pod) { var nd = DOKUMENTI.filter(function (q) { return !q.je_mapa; }).length, m = nd % 100; pod.textContent = nd ? stevilo(nd) + ' ' + (m === 1 ? 'dokument' : m === 2 ? 'dokumenta' : (m === 3 || m === 4) ? 'dokumenti' : 'dokumentov') : ''; }
    // pot (le v podmapi)
    var potEl = $('dokPot');
    if (potEl) {
      var deli = _dokPot ? _dokPot.split('/') : [], acc = '';
      potEl.hidden = !deli.length || !!r.q;
      potEl.innerHTML = '<button type="button" class="dk-crumb" data-pot="">Dokumenti</button>' + deli.map(function (d, i) {
        acc = acc ? acc + '/' + d : d;
        return '<span class="dk-sep" aria-hidden="true">›</span>' + (i === deli.length - 1 ? '<span class="dk-crumb on" aria-current="page">' + escape_(d) + '</span>' : '<button type="button" class="dk-crumb" data-pot="' + escape_(acc) + '">' + escape_(d) + '</button>');
      }).join('');
    }
    if (!r.mape.length && !r.dat.length) {
      box.innerHTML = '<div class="rows"><div class="empty"><h3>' + (r.q ? 'Ni zadetkov' : 'Prazna mapa') + '</h3></div></div>';
      box._dkOdtis = '';
      return;
    }
    // kartica = .row kot drugod (seznam in mreža z naslovnico); »⋯« je sosednji gumb (ne gumb v gumbu)
    var imaVec = function (rr) { return w || x || (!rr.je_mapa && sme('dokumenti', 'd')); };   // mapa brez pravice urejanja nima dejanj
    var kartica = function (rr, razred, nasl, meta) {
      return '<div class="lcell dk-cell"><button type="button" class="row dk-kart ' + razred + '" data-id="' + escape_(rr.id) + '" style="' + naslovnica(null, rr.je_mapa ? 'mapa:' + dokPotMape(rr) : rr.id) + '">' +
        nasl + '<span class="dk-tx"><span class="dk-ime">' + dokImeHtml(dokImeRow(rr)) + '</span><span class="dk-meta">' + escape_(meta) + '</span></span></button>' +
        (imaVec(rr) ? '<button type="button" class="dk-vec" data-id="' + escape_(rr.id) + '" aria-label="Možnosti za ' + escape_(dokImeRow(rr)) + '" aria-haspopup="menu" aria-expanded="false">' + IKO_VEC + '</button>' : '') + '</div>';
    };
    var html = '<div class="rows dk-rows">';
    r.mape.forEach(function (m) {
      html += kartica(m, 'dk-mapa', '<span class="dk-nasl"><span class="dk-ik">' + IKO_MAPA + '</span>' + (m.zaklenjeno ? '<span class="dk-zakl" title="Zaklenjeno">' + IKO_KLJUC + '</span>' : '') + '</span>',
        r.q ? (m.mapa ? m.mapa.replace(/\//g, ' › ') : 'Dokumenti') : dokMetaMape(m));
    });
    r.dat.forEach(function (d) {
      var slika = dokVrsta(d) === 'slika', url = slika ? DOK_URL[d.storage_path] : '';
      html += kartica(d, 'dk-dat', '<span class="dk-nasl' + (slika ? ' dk-slika' : '') + '">' + (url ? '<img src="' + escape_(url) + '" alt="" loading="lazy" decoding="async">' : '<span class="dk-vrsta">' + escape_(dokOznaka(d)) + '</span>') + '</span>', dokMetaDat(d, !!r.q));
    });
    html += '</div>';
    var odtis = html.replace(/<img [^>]*>/g, '');   // brez povezav (te se obnavljajo) — enak seznam se ne izriše znova
    if (box._dkOdtis === odtis && box.querySelector('.dk-rows')) return;
    box._dkOdtis = odtis;
    box.innerHTML = html;
    dokSlikePokazi(box);
    box.querySelectorAll('.dk-kart').forEach(function (k) {
      k.addEventListener('click', function () {
        var rr = dokNajdi(k.dataset.id); if (!rr) return;
        if (rr.je_mapa) dokPojdi(dokPotMape(rr)); else dokOdpri(k, rr);
      });
      k.addEventListener('contextmenu', function (e) { var v = k.parentNode.querySelector('.dk-vec'); if (!v) return; e.preventDefault(); dokMeni(v, k.dataset.id); });
    });
    box.querySelectorAll('.dk-vec').forEach(function (v) { v.addEventListener('click', function (e) { e.stopPropagation(); dokMeni(v, v.dataset.id); }); });
    // sličice: podpiši prikazane slike, nato jih vstavi (brez ponovnega izrisa seznama)
    dokPodpisi(r.dat).then(function (nove) {
      if (!nove) return;
      box.querySelectorAll('.dk-dat').forEach(function (k) {
        var rr = dokNajdi(k.dataset.id), n = k.querySelector('.dk-nasl.dk-slika'); if (!rr || !n || n.querySelector('img')) return;
        var u = DOK_URL[rr.storage_path]; if (u) n.innerHTML = '<img src="' + escape_(u) + '" alt="" loading="lazy" decoding="async">';
      });
      dokSlikePokazi(box);
    });
  }
  // ime s puščico: zadnjih nekaj znakov in › ostanejo skupaj (puščica nikoli sama v novi vrstici)
  function dokImeHtml(ime) {
    var m = /^([\s\S]*\s)?(\S+)$/.exec(ime) || [null, '', ime], gl = m[1] || '', zad = m[2];
    if (zad.length > 12) { gl += zad.slice(0, -5); zad = zad.slice(-5); }
    return escape_(gl) + '<span class="dk-zad">' + escape_(zad) + '<span class="dk-chev" aria-hidden="true">›</span></span>';
  }
  // sličica se pokaže, ko je naložena (brez utripa napol izrisane slike)
  function dokSlikePokazi(box) {
    box.querySelectorAll('.dk-nasl img:not(.ok)').forEach(function (im) {
      if (im.complete && im.naturalWidth) { im.classList.add('ok'); return; }
      im.addEventListener('load', function () { im.classList.add('ok'); }, { once: true });
      im.addEventListener('error', function () {   // povezava je potekla ali slike ni: pokaži vrsto, povezava se ob naslednjem izrisu obnovi
        var k = im.closest('.dk-kart'), rr = k && dokNajdi(k.dataset.id), n = im.parentNode;
        if (rr) delete DOK_URL[rr.storage_path];
        if (n) n.innerHTML = '<span class="dk-vrsta">' + escape_(rr ? dokOznaka(rr) : 'IMG') + '</span>';
      }, { once: true });
    });
  }

  // ── datoteka v oknu: predogled, podatki, dejanja ──
  function dokOdpri(kartica, r) {
    var box = document.createElement('div'); box.className = 'dk-okno';
    var slika = dokVrsta(r) === 'slika', pdf = dokVrsta(r) === 'pdf';
    var w = sme('dokumenti', 'w'), x = sme('dokumenti', 'x'), dl = sme('dokumenti', 'd'), zakl = dokZaklenjen(r);
    box.innerHTML = '<div class="dk-pred' + (slika ? ' dk-pred-slika' : '') + '" style="' + naslovnica(null, r.id) + '">' + (slika ? '' : '<span class="dk-vrsta">' + escape_(dokOznaka(r)) + '</span>') + '</div>' +
      '<dl class="okno-dl">' + (dokVelikost(r.velikost) ? '<dt>Velikost</dt><dd>' + escape_(dokVelikost(r.velikost)) + '</dd>' : '') +
      (r.created_at ? '<dt>Naloženo</dt><dd>' + escape_(datumcas(r.created_at)) + '</dd>' : '') + '<dt>Mapa</dt><dd>' + escape_(r.mapa ? r.mapa.replace(/\//g, ' › ') : 'Dokumenti') + '</dd></dl>' +
      '<div class="u-acts">' +
        (x ? '<button type="button" class="danger" data-a="izbrisi"' + (zakl ? ' disabled title="V zaklenjeni mapi"' : '') + '>Izbriši</button>' : '') +
        (w ? '<button type="button" data-a="preime"' + (zakl ? ' disabled' : '') + '>Preimenuj</button><button type="button" data-a="premakni"' + (zakl ? ' disabled' : '') + '>Premakni</button><button type="button" data-a="kopiraj">Kopiraj</button>' : '') +
        (dl && pdf ? '<button type="button" data-a="odpri">' + IKO_ODPRI + 'Odpri</button>' : '') +
        (dl ? '<button type="button" class="ur-save" data-a="prenesi">' + IKO_PRENOS + 'Prenesi</button>' : '') +
      '</div>';
    oknoOdpri(kartica, box, function () { return document.querySelector('#dokList .dk-kart[data-id="' + String(r.id).replace(/"/g, '\\"') + '"]'); }, {
      ozko: !slika,
      glava: function () { var h = document.createElement('h3'); h.className = 'sec-h'; h.textContent = dokImeRow(r); return h; }
    });
    if (slika) {
      var pr = box.querySelector('.dk-pred');
      (DOK_URL[r.storage_path] && DOK_URL_DO[r.storage_path] > Date.now() + 60000 ? Promise.resolve(DOK_URL[r.storage_path]) : dokPovezava(r, 3600)).then(function (u) {
        pr.innerHTML = '<img src="' + escape_(u) + '" alt="' + escape_(dokImeRow(r)) + '">';
        pr.querySelector('img').addEventListener('click', function () { dokLightbox(u, dokImeRow(r)); });
      }).catch(function () {});
    }
    box.querySelectorAll('[data-a]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.dataset.a;
        if (a === 'prenesi') dokPrenesi(r, b);
        else if (a === 'odpri') dokOdpriVZavihku(r);
        else { oknoZapri(true); dokAkcija(a, r); }
      });
    });
  }
  function dokLightbox(url, ime) {
    var back = document.createElement('div'); back.className = 'dok-lb'; back.setAttribute('role', 'dialog'); back.setAttribute('aria-modal', 'true'); back.setAttribute('aria-label', ime || 'Slika');
    back.innerHTML = '<button type="button" class="dok-lb-x" aria-label="Zapri">' + IKO_ZAPRI + '</button><img src="' + escape_(url) + '" alt="' + escape_(ime || '') + '">';
    document.body.appendChild(back);
    requestAnimationFrame(function () { back.classList.add('show'); modalFokus(back, back.querySelector('.dok-lb-x')); });
    function zapri() { back.classList.remove('show'); document.removeEventListener('keydown', onk, true); setTimeout(function () { if (back.parentNode) back.parentNode.removeChild(back); }, 180); }
    function onk(e) { if (e.key === 'Escape') { e.stopPropagation(); zapri(); } }
    back.addEventListener('click', function (e) { if (e.target === back || e.target.closest('.dok-lb-x')) zapri(); });
    document.addEventListener('keydown', onk, true);
  }

  // ── meni ⋯ (mape in hitra dejanja za datoteke) ──
  function dokZapriMeni() {
    var m = document.querySelector('.dk-meni'); if (m) { var izv = m._izvor; m.remove(); if (izv) { izv.setAttribute('aria-expanded', 'false'); } }
    document.removeEventListener('pointerdown', _dokMeniZunaj, true); document.removeEventListener('keydown', _dokMeniTipka, true); window.removeEventListener('resize', dokZapriMeni);
  }
  function _dokMeniZunaj(e) { if (!e.target.closest('.dk-meni')) dokZapriMeni(); }
  function _dokMeniTipka(e) {
    var m = document.querySelector('.dk-meni'); if (!m) return;
    var gumbi = [].slice.call(m.querySelectorAll('button:not([disabled])')), i = gumbi.indexOf(document.activeElement);
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); var izv = m._izvor; dokZapriMeni(); if (izv) izv.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); (gumbi[i + 1] || gumbi[0]).focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (gumbi[i - 1] || gumbi[gumbi.length - 1]).focus(); }
  }
  function dokMeni(izvor, id) {
    var odprt = document.querySelector('.dk-meni'); var isti = odprt && odprt._izvor === izvor; dokZapriMeni(); if (isti) return;
    var r = dokNajdi(id); if (!r) return;
    var w = sme('dokumenti', 'w'), x = sme('dokumenti', 'x'), d = sme('dokumenti', 'd'), zakl = dokZaklenjen(r), it = [];
    if (!r.je_mapa && d) it.push(['prenesi', 'Prenesi']);
    if (w) { it.push(['preime', 'Preimenuj', zakl]); it.push(['premakni', 'Premakni', zakl]); it.push(['kopiraj', 'Kopiraj']); }
    if (r.je_mapa && w) it.push(['zakleni', r.zaklenjeno ? 'Odkleni' : 'Zakleni']);
    if (x) it.push(['izbrisi', 'Izbriši', zakl, 'danger']);
    if (!it.length) return;
    var m = document.createElement('div'); m.className = 'dk-meni'; m.setAttribute('role', 'menu'); m._izvor = izvor;
    m.innerHTML = it.map(function (a) { return '<button type="button" role="menuitem" class="' + (a[3] || '') + '" data-a="' + a[0] + '"' + (a[2] ? ' disabled title="Mapa je zaklenjena"' : '') + '>' + escape_(a[1]) + '</button>'; }).join('');
    document.body.appendChild(m); izvor.setAttribute('aria-expanded', 'true');
    var rc = izvor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
    var top = rc.bottom + 6; if (top + mh > window.innerHeight - 8) top = Math.max(8, rc.top - mh - 6);
    m.style.top = (top + window.scrollY) + 'px';
    m.style.left = (Math.max(8, Math.min(rc.right - mw, document.documentElement.clientWidth - mw - 8)) + window.scrollX) + 'px';
    m.querySelectorAll('[data-a]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); dokZapriMeni(); dokAkcija(b.dataset.a, r, izvor); }); });
    modalFokus(m, m.querySelector('button:not([disabled])'));
    setTimeout(function () { document.addEventListener('pointerdown', _dokMeniZunaj, true); document.addEventListener('keydown', _dokMeniTipka, true); window.addEventListener('resize', dokZapriMeni); }, 0);
  }
  function dokAkcija(a, r, izvor) {
    if (a === 'prenesi') dokPrenesi(r, izvor);
    else if (a === 'preime') dokPreimenuj(r);
    else if (a === 'premakni') dokPremakniKam(r, false);
    else if (a === 'kopiraj') dokPremakniKam(r, true);
    else if (a === 'zakleni') dokZakleni(r);
    else if (a === 'izbrisi') dokIzbrisi(r);
  }

  // ── dejanja ──
  async function dokZakleni(r) {
    if (!sme('dokumenti', 'w')) return;
    var nov = !r.zaklenjeno;
    var u = await sb.from('documents').update({ zaklenjeno: nov }).eq('id', r.id);
    if (u.error) { toast(napakaBesedilo(u.error)); return; }
    r = dokNajdi(r.id) || r; r.zaklenjeno = nov; logDodaj('Dokumenti', nov ? 'Zaklenjeno' : 'Odklenjeno', 'Mapa »' + dokPotMape(r) + '«');
    dokRisi(); toast(nov ? 'Mapa zaklenjena' : 'Mapa odklenjena');
  }
  async function dokPreimenuj(r) {
    if (!sme('dokumenti', 'w')) return;
    var staro = dokImeRow(r), ext = r.je_mapa ? '' : (/(\.[a-z0-9]+)$/i.exec(staro) || ['', ''])[1];
    var polno = function (v) { v = dokPocistiIme(v); return v && ext && v.toLowerCase().slice(-ext.length) !== ext.toLowerCase() ? v + ext : v; };   // pripona ostane (sicer se datoteka ne odpre pravilno)
    var vnos = await vnesiModal({ naslov: r.je_mapa ? 'Preimenuj mapo' : 'Preimenuj datoteko', privzeto: ext ? staro.slice(0, -ext.length) : staro, potrdi: 'Shrani',
      preveri: function (v) { v = polno(v); return !v ? imeManjka('') : v !== staro && dokObstaja(v, r.mapa || '', r.je_mapa, r.id) ? (r.je_mapa ? 'Mapa' : 'Datoteka') + ' s tem imenom že obstaja.' : ''; } });
    if (vnos == null) return;
    var novo = polno(vnos); if (novo === staro) return;
    var sv = await dokSvez(r); if (!sv) return;
    r = dokNajdi(r.id) || r; staro = dokImeRow(r);
    var e = (await sb.rpc('dok_premakni', { p_id: r.id, p_mapa: sv.mapa, p_ime: novo })).error;
    if (e) { toast(napakaBesedilo(e)); return; }
    r = dokNajdi(r.id) || r;   // seznam se je medtem lahko osvežil
    var stariPot = (r.mapa ? r.mapa + '/' : '') + staro;
    r.ime = novo;
    if (r.je_mapa) { var nov = dokPotMape(r); dokOtroci({ id: r.id, mapa: r.mapa, ime: staro }).forEach(function (c) { c.mapa = nov + (c.mapa || '').slice(stariPot.length); }); if (_dokPot === stariPot || _dokPot.indexOf(stariPot + '/') === 0) { _dokPot = nov + _dokPot.slice(stariPot.length); zgoNaslov(dokHash(_dokPot)); } }
    logDodaj('Dokumenti', 'Preimenovano', '»' + staro + '« → »' + novo + '«');
    dokRisi(); toast('Ime je spremenjeno');
  }
  function dokMapeSeznam(izkljuci) {
    var out = [{ pot: '', label: 'Dokumenti' }];
    (DOKUMENTI || []).filter(function (x) { return x.je_mapa; }).forEach(function (f) {
      var pot = dokPotMape(f);
      if (izkljuci && (pot === izkljuci || pot.indexOf(izkljuci + '/') === 0)) return;
      out.push({ pot: pot, label: 'Dokumenti › ' + pot.replace(/\//g, ' › ') });
    });
    out.sort(function (a, b) { return a.label.localeCompare(b.label, 'sl', { numeric: true }); });
    return out;
  }
  function dokIzberiMapo(naslov, potrdi, izkljuci, privzeta) {
    return new Promise(function (resolve) {
      var mape = dokMapeSeznam(izkljuci);
      var back = document.createElement('div'); back.className = 'sc-modal-back';
      back.innerHTML = '<div class="sc-modal dk-izbira" role="dialog" aria-modal="true" aria-label="' + escape_(naslov) + '"><h4>' + escape_(naslov) + '</h4>' +
        '<div class="dk-mape" role="listbox">' + mape.map(function (m) { return '<button type="button" role="option" class="dk-mapa-i' + (m.pot === privzeta ? ' on' : '') + '" aria-selected="' + (m.pot === privzeta) + '" data-pot="' + escape_(m.pot) + '">' + IKO_MAPA + '<span>' + escape_(m.label) + '</span></button>'; }).join('') + '</div>' +
        '<div class="sc-modal-acts"><button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button><button type="button" class="sc-modal-btn primary" data-yes>' + escape_(potrdi) + '</button></div></div>';
      var izbrano = privzeta == null ? '' : privzeta, izid = null, zapriOkno = obrazecOkno(back, function () { resolve(izid); });
      back.querySelectorAll('.dk-mapa-i').forEach(function (b) { b.addEventListener('click', function () { izbrano = b.dataset.pot; back.querySelectorAll('.dk-mapa-i').forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); }); }); b.addEventListener('dblclick', function () { izid = b.dataset.pot; zapriOkno(); }); });
      back.querySelector('[data-yes]').addEventListener('click', function () { izid = izbrano; zapriOkno(); });
      var prvi = back.querySelector('.dk-mapa-i.on') || back.querySelector('.dk-mapa-i');
      setTimeout(function () { if (prvi) { prvi.focus({ preventScroll: true }); prvi.scrollIntoView({ block: 'nearest' }); } }, 60);
    });
  }
  async function dokPremakniKam(r, kopija) {
    if (!sme('dokumenti', 'w')) return;
    var cilj = await dokIzberiMapo(kopija ? 'Kopiraj v mapo' : 'Premakni v mapo', kopija ? 'Kopiraj' : 'Premakni', r.je_mapa ? dokPotMape(r) : null, r.mapa || '');
    if (cilj == null) return;
    if (!kopija && cilj === (r.mapa || '')) return;
    var sv = await dokSvez(r); if (!sv) return;
    r = dokNajdi(r.id) || r;
    if (!kopija && cilj === sv.mapa) { dokRisi(); return; }
    try { if (!await dokMapaJe(cilj)) { toast(dokMapeNi(cilj)); return; } } catch (e) { toast(napakaBesedilo(e)); return; }
    if (kopija) { try { await dokKopirajV(r, cilj); } catch (e) { risiDokumenti(); return; } dokRisi(); return; }   // po napaki pokaži, kaj je v bazi
    var ime = dokUnikatnoImeV(dokImeRow(r), cilj, r.je_mapa), stariPot = dokPotMape(r);
    var e = (await sb.rpc('dok_premakni', { p_id: r.id, p_mapa: cilj, p_ime: ime })).error;
    if (e) { toast(napakaBesedilo(e)); return; }
    r = dokNajdi(r.id) || r;
    var otroci = r.je_mapa ? dokOtroci({ id: r.id, mapa: stariPot.split('/').slice(0, -1).join('/'), ime: stariPot.split('/').pop() }) : [];
    r.mapa = cilj; r.ime = ime;
    if (r.je_mapa) { var nov = dokPotMape(r); otroci.forEach(function (c) { c.mapa = nov + (c.mapa || '').slice(stariPot.length); }); }
    logDodaj('Dokumenti', 'Premaknjeno', '»' + stariPot + '« → »' + (cilj || 'Dokumenti') + '«');
    dokRisi(); toast('Premaknjeno v »' + (cilj ? cilj.split('/').pop() : 'Dokumenti') + '«');
  }
  async function dokKopirajV(r, cilj, globina) {
    var ime = dokUnikatnoImeV(dokImeRow(r), cilj, r.je_mapa);
    try {
      if (!r.je_mapa) {
        var pot = dokStoragePot(cilj, ime);
        var cp = await sb.storage.from('dokumenti').copy(r.storage_path, pot); if (cp.error) throw cp.error;
        var ins = await sb.from('documents').insert({ mapa: cilj, ime: ime, storage_path: pot, mime: r.mime || '', velikost: r.velikost || null, je_mapa: false }).select('id,mapa,ime,storage_path,mime,velikost,je_mapa,zaklenjeno,created_at').single();
        if (ins.error) { if (jeZavrnjen(ins.error)) try { await sb.storage.from('dokumenti').remove([pot]); } catch (e2) {} throw ins.error; }
        dokVpisi(ins.data);
      } else {
        var im = await sb.from('documents').insert({ mapa: cilj, ime: ime, je_mapa: true, storage_path: '' }).select('id,mapa,ime,je_mapa,storage_path,zaklenjeno,created_at').single();
        if (im.error) throw im.error;
        dokVpisi(im.data);
        var stari = dokPotMape(r), novi = dokPotMape(im.data);
        var neposredni = (DOKUMENTI || []).filter(function (x) { return x.id !== im.data.id && (x.mapa || '') === stari; });
        for (var i = 0; i < neposredni.length; i++) await dokKopirajV(neposredni[i], novi, (globina || 0) + 1);
      }
      if (!globina) { logDodaj('Dokumenti', 'Kopirano', '»' + dokPotMape(r) + '« → »' + (cilj || 'Dokumenti') + '«'); toast('Kopirano v »' + (cilj ? cilj.split('/').pop() : 'Dokumenti') + '«'); }
    } catch (e) { toast(napakaBesedilo(e)); throw e; }
  }
  async function dokIzbrisi(r) {
    if (!sme('dokumenti', 'x')) return;
    if (dokZaklenjen(r)) { toast(r.je_mapa && r.zaklenjeno ? 'Mapa je zaklenjena.' : 'Element je v zaklenjeni mapi.'); return; }
    if (r.je_mapa) { await risiDokumenti(true); r = dokNajdi(r.id); if (!r) { toast('Mapa je medtem izbrisana'); return; } }
    var otroci = r.je_mapa ? dokOtroci(r) : [];
    var ok = await potrdiModal({ naslov: r.je_mapa ? 'Izbriši mapo?' : 'Izbriši datoteko?', sporocilo: dokImeRow(r) + (otroci.length ? ' · z vso vsebino (' + stevilo(otroci.length) + ')' : '') + '\n\nObnoviš jo lahko 30 dni.', potrdi: 'Izbriši', nevarno: true });
    if (!ok) return;
    var ids = [r.id].concat(otroci.map(function (c) { return c.id; })), kdaj = new Date().toISOString();
    var u = await poKosih(ids, function (k) { return sb.from('documents').update({ deleted_at: kdaj }).in('id', k); });
    if (u) { toast(napakaBesedilo(u)); risiDokumenti(); return; }
    DOKUMENTI = (DOKUMENTI || []).filter(function (x) { return ids.indexOf(x.id) < 0; });
    logDodaj('Dokumenti', 'Izbrisano', '»' + dokPotMape(r) + '«' + (otroci.length ? ' z vsebino (' + otroci.length + ')' : ''));
    dokRisi();
    toast(r.je_mapa ? 'Mapa je izbrisana' : 'Datoteka je izbrisana', { besedilo: 'Razveljavi', ob: async function () {
      var o = await poKosih(ids, function (k) { return sb.from('documents').update({ deleted_at: null }).in('id', k).eq('deleted_at', kdaj); });
      if (o) toast(napakaBesedilo(o));
      await risiDokumenti(); if (_dokVKosu) dokKos();
      if (!o) { logDodaj('Dokumenti', 'Obnovljeno', '»' + dokPotMape(r) + '«'); toast(r.je_mapa ? 'Mapa je obnovljena' : 'Datoteka je obnovljena'); }
    } });
  }

  // ── koš: skupine, izbrisane hkrati (mapa z vsebino je ena vrstica) ──
  async function dokKos() {
    var box = $('dokList'); if (!box || !sme('dokumenti', 'x')) return;
    _dokVKosu = true;
    var mejnik = new Date(Date.now() - 30 * 864e5).toISOString();
    var q = await vseVrstice(function (a, b) { return sb.from('documents').select('id,ime,mapa,storage_path,je_mapa,deleted_at,velikost,mime').not('deleted_at', 'is', null).gte('deleted_at', mejnik).order('deleted_at', { ascending: false }).order('id').range(a, b); });
    if ($('dokPot')) $('dokPot').hidden = true;
    if ($('dokKosPov')) $('dokKosPov').hidden = true;
    var arr = q.error ? [] : (q.data || []), skupine = {};
    arr.forEach(function (d) { (skupine[d.deleted_at] = skupine[d.deleted_at] || []).push(d); });
    var vrh = [];
    Object.keys(skupine).forEach(function (k) {
      var g = skupine[k], poti = {}; g.forEach(function (d) { if (d.je_mapa) poti[dokPotMape(d)] = 1; });
      g.forEach(function (d) { if (!poti[d.mapa || '']) vrh.push({ r: d, n: g.length - 1, kdaj: k }); });
    });
    box.innerHTML = kosHtml('Nedavno izbrisani dokumenti', vrh.map(function (v) {
      var d = v.r, kam = 'data-id="' + escape_(d.id) + '"';
      return { ime: dokImeRow(d), pod: ['Izbrisano ' + kosDan(v.kdaj), v.n && d.je_mapa ? 'z vso vsebino (' + stevilo(v.n) + ')' : '', d.mapa ? d.mapa.replace(/\//g, ' › ') : ''].filter(Boolean).join(' · '),
        obnovi: 'data-obnovi="' + escape_(v.kdaj) + '" ' + kam, izbrisi: 'data-dokoncno="' + escape_(v.kdaj) + '" ' + kam };
    }), q.error);
    box.querySelector('[data-kos-nazaj]').addEventListener('click', function () { dokIzKosa(); dokRisi(); });
    function skupina(kdaj, id) {
      var g = skupine[kdaj] || [], glava = g.filter(function (d) { return d.id === id; })[0]; if (!glava) return [];
      if (!glava.je_mapa) return [glava];
      var p = dokPotMape(glava); return [glava].concat(g.filter(function (d) { return d.id !== id && ((d.mapa || '') === p || (d.mapa || '').indexOf(p + '/') === 0); }));   // mapa prva: po njej sprašujeta potrditev in obnova
    }
    box.querySelectorAll('[data-obnovi]').forEach(function (b) { b.addEventListener('click', function () { dokObnovi(skupina(b.dataset.obnovi, b.dataset.id)); }); });
    box.querySelectorAll('[data-dokoncno]').forEach(function (b) { b.addEventListener('click', function () { dokIzbrisiDokoncno(skupina(b.dataset.dokoncno, b.dataset.id)); }); });
  }
  async function dokObnovi(g) {
    if (!g.length) return;
    var glava = g[0];
    // manjkajoče nadrejene mape: obnovi iz koša ali ustvari znova
    var potrebne = [], deli = (glava.mapa || '').split('/').filter(Boolean), acc = '';
    deli.forEach(function (d) { acc = acc ? acc + '/' + d : d; potrebne.push(acc); });
    var obstojece = {}; (DOKUMENTI || []).forEach(function (f) { if (f.je_mapa) obstojece[dokPotMape(f)] = 1; });
    for (var i = 0; i < potrebne.length; i++) {
      var p = potrebne[i]; if (obstojece[p]) continue;
      var stars = p.lastIndexOf('/') >= 0 ? p.slice(0, p.lastIndexOf('/')) : '', ime = p.slice(p.lastIndexOf('/') + 1);
      var iz = await sb.from('documents').select('id').eq('je_mapa', true).eq('mapa', stars).eq('ime', ime).not('deleted_at', 'is', null).limit(1);
      var e = iz.data && iz.data[0] ? (await sb.from('documents').update({ deleted_at: null }).eq('id', iz.data[0].id)).error
        : (await sb.from('documents').insert({ mapa: stars, ime: ime, je_mapa: true, storage_path: '' })).error;
      if (e) { toast(napakaBesedilo(e)); return; }
      obstojece[p] = 1;
    }
    var u = await poKosih(g.map(function (d) { return d.id; }), function (k) { return sb.from('documents').update({ deleted_at: null }).in('id', k); });
    if (u) { toast(u.code === '23505' ? 'V mapi že obstaja element z enakim imenom. Najprej ga preimenuj.' : napakaBesedilo(u)); return; }
    logDodaj('Dokumenti', 'Obnovljeno', '»' + dokPotMape(glava) + '«');
    toast(glava.je_mapa ? 'Mapa je obnovljena' : 'Datoteka je obnovljena');
    var zadnji = kosZadnji($('dokList')); await risiDokumenti(true);
    if (zadnji) { dokIzKosa(); dokRisi(); } else dokKos();
  }
  async function dokIzbrisiDokoncno(g) {
    if (!g.length) return;
    var ok = await potrdiModal({ naslov: g[0].je_mapa ? 'Dokončno izbriši mapo?' : 'Dokončno izbriši datoteko?', sporocilo: dokImeRow(g[0]) + (g.length > 1 ? ' · z vso vsebino' : '') + '\n\nTega ni mogoče razveljaviti.', potrdi: 'Izbriši', nevarno: true });
    if (!ok) return;
    var poti = [], izbrisanih = 0;   // najprej zapis, nato datoteke; kar je kdo medtem obnovil, ostane
    var d = await poKosih(g.map(function (x) { return x.id; }), async function (k) {
      var r = await sb.from('documents').delete().in('id', k).not('deleted_at', 'is', null).select('id,storage_path');
      (r.data || []).forEach(function (x) { izbrisanih++; if (x.storage_path) poti.push(x.storage_path); }); return r;
    });
    if (poti.length) { try { await sb.storage.from('dokumenti').remove(poti); } catch (e) {} }
    if (d) { toast(napakaBesedilo(d)); dokKos(); return; }
    if (!izbrisanih) { toast(g[0].je_mapa ? 'Mapa je medtem obnovljena' : 'Datoteka je medtem obnovljena'); risiDokumenti(true); dokKos(); return; }
    logDodaj('Dokumenti', 'Dokončno izbrisano', '»' + dokPotMape(g[0]) + '«');
    toast('Dokončno izbrisano'); dokKos();
  }

  // ── prenos in odpiranje ──
  function dokJeIosApp() { return document.documentElement.classList.contains('sc-sam') && /iP(hone|ad|od)/.test(navigator.userAgent); }
  async function dokPrenesi(r, gumb) {
    if (!sme('dokumenti', 'd') || !r.storage_path) return;
    var ime = dokImeRow(r);
    if (gumb) gumb.classList.add('nalaga');
    try {
      var dl = await sb.storage.from('dokumenti').download(r.storage_path);
      if (dl.error || !dl.data) throw dl.error || new Error('Prenos ni uspel.');
      var blob = dl.data;
      // aplikacija na začetnem zaslonu iPhona: prenos prek menija Deli (povezava za prenos tam ne deluje)
      if (dokJeIosApp() && navigator.canShare) {
        var f = new File([blob], ime, { type: blob.type || r.mime || 'application/octet-stream' });
        if (navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) {} return; }
      }
      var u = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = u; a.download = ime; document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); URL.revokeObjectURL(u); }, 4000);
    } catch (e) { toast(napakaBesedilo(e)); }
    finally { if (gumb) gumb.classList.remove('nalaga'); }
  }
  function dokOdpriVZavihku(r) { return odpriVZavihku(function () { return dokPovezava(r, 600); }); }
  async function odpriVZavihku(povezava, napaka) {
    var okno = window.open('', '_blank');   // odpri takoj (sicer brskalnik okno blokira), naslov nastavi, ko je povezava znana
    try { if (okno) okno.opener = null; } catch (e) {}   // odprta datoteka nima dostopa do portala
    try { var u = await povezava(); if (!u) throw new Error(napaka); if (okno) okno.location.href = u; else window.location.href = u; }
    catch (e) { if (okno) okno.close(); toast(napakaBesedilo(e)); }
  }

  async function dokNovaMapa() {
    if (!sme('dokumenti', 'w')) return;
    var vnos = await vnesiModal({ naslov: 'Nova mapa', oznaka: 'Ime', potrdi: 'Dodaj', preveri: function (v) { v = dokPocistiIme(v); return !v ? imeManjka('') : dokObstaja(v, _dokPot, true) ? 'Mapa s tem imenom že obstaja.' : ''; } });
    if (vnos == null) return;
    var ime = dokPocistiIme(vnos), kam = _dokPot;
    try { if (!await dokMapaJe(kam)) { toast(dokMapeNi(kam)); return; } } catch (e) { toast(napakaBesedilo(e)); return; }
    var ins = await sb.from('documents').insert({ mapa: kam, ime: ime, je_mapa: true, storage_path: '' }).select('id,mapa,ime,je_mapa,storage_path,zaklenjeno,created_at').single();
    if (ins.error) { toast(napakaBesedilo(ins.error)); return; }
    dokVpisi(ins.data); logDodaj('Dokumenti', 'Nova mapa', '»' + dokPotMape(ins.data) + '«');
    dokIzKosa(); dokRisi();
  }

  // ── nalaganje datotek ──
  function dokPripIme(n) { return ((/\.([a-z0-9]+)$/i.exec(n || '') || [])[1] || '').toLowerCase(); }
  function dokTipOk(f) { var e = dokPripIme(f.name); return DOK_DOVOLJENE.indexOf(e) >= 0 && !/svg/i.test(f.type || ''); }
  // Fotografije zmanjša (najv. 2000 px, JPEG 0,82). Majhne slike, PNG z grafiko in GIF ostanejo, kot so.
  async function dokStisniSliko(file) {
    var e = dokPripIme(file.name), heic = e === 'heic' || e === 'heif';
    if (!/^(jpe?g|png|webp|heic|heif)$/.test(e)) return null;
    if (!heic && file.size < 1.5 * 1048576) return null;
    try {
      var bmp = await createImageBitmap(file);
      var s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(bmp, 0, 0, w, h); if (bmp.close) bmp.close();
      var blob = await new Promise(function (ok) { cv.toBlob(ok, 'image/jpeg', 0.82); });
      if (!blob || (!heic && blob.size >= file.size)) return null;
      return { blob: blob, ime: (file.name || 'slika').replace(/\.[a-z0-9]+$/i, '') + '.jpg', mime: 'image/jpeg' };
    } catch (er) { return null; }
  }
  function dokKonfliktModal(ime) {
    return new Promise(function (resolve) {
      var back = document.createElement('div'); back.className = 'sc-modal-back';
      back.innerHTML = '<div class="sc-modal" role="dialog" aria-modal="true"><h4>»' + escape_(ime) + '« že obstaja</h4><div class="sc-modal-acts" style="flex-wrap:wrap;justify-content:flex-end"><button type="button" class="sc-modal-btn ghost" data-x>Preskoči</button><button type="button" class="sc-modal-btn ghost" data-novo>Shrani kot novo</button><button type="button" class="sc-modal-btn primary" data-pos>Zamenjaj</button></div></div>';
      document.body.appendChild(back); _modalA11y(back); requestAnimationFrame(function () { back.classList.add('show'); });
      var done = false;
      function zapri(v) { if (done) return; done = true; back.classList.remove('show'); document.removeEventListener('keydown', onKey, true); setTimeout(function () { back.remove(); }, 180); _modalVrniFokus(back); resolve(v); }
      function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); zapri(null); } }
      back.querySelector('[data-x]').addEventListener('click', function () { zapri(null); });
      back.querySelector('[data-novo]').addEventListener('click', function () { zapri('novo'); });
      back.querySelector('[data-pos]').addEventListener('click', function () { zapri('posodobi'); });
      back.addEventListener('click', function (e) { if (e.target === back) zapri(null); });
      document.addEventListener('keydown', onKey, true);
      setTimeout(function () { modalFokus(back, back.querySelector('[data-pos]')); }, 60);
    });
  }
  function dokGumbStanje(t) {
    var b = $('dokNaloziBtn'); if (!b) return;
    var l = b.querySelector('.tb-lbl'); if (l) l.textContent = t || 'Naloži';
    b.disabled = !!t; b.classList.toggle('nalaga', !!t); b.title = t || 'Naloži datoteke';
  }
  async function dokNalozi(files) {
    if (!files || !files.length || !sme('dokumenti', 'w')) return;
    if (_dokNalagam) { toast('Nalaganje že poteka.'); return; }
    files = Array.prototype.slice.call(files);
    if (_dokVKosu) { dokIzKosa(); dokRisi(); }   // naloženo se pokaže v mapi, ne v košu
    var cilj = _dokPot, zavrnjene = [], napake = [], n = 0, neznano = false;
    files = files.filter(function (f) {
      if (!dokTipOk(f)) { zavrnjene.push(f.name + ' (vrsta)'); return false; }
      if (f.size > DOK_MAX_MB * 1048576) { zavrnjene.push(f.name + ' (večja od ' + DOK_MAX_MB + ' MB)'); return false; }
      return true;
    });
    _dokNalagam = true;
    try {
      if (files.length) try { if (!await dokMapaJe(cilj)) { toast(dokMapeNi(cilj) + ' Datoteke niso naložene.'); return; } } catch (e) { toast(napakaBesedilo(e)); return; }
      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        dokGumbStanje('Nalagam ' + (i + 1) + '/' + files.length);
        var st = await dokStisniSliko(f);
        var blob = st ? st.blob : f, ime = dokPocistiIme(st ? st.ime : f.name) || 'datoteka', mime = st ? st.mime : (f.type || 'application/octet-stream');
        var posodobi = null;
        var obst = (DOKUMENTI || []).filter(function (x) { return !x.je_mapa && (x.mapa || '') === cilj && dokTranslit(dokImeRow(x)).toLowerCase() === dokTranslit(ime).toLowerCase(); })[0];
        if (obst) {
          var izb = await dokKonfliktModal(ime);
          if (izb == null) continue;
          if (izb === 'posodobi') { if (dokZaklenjen(obst)) { napake.push(ime + ' (zaklenjeno)'); continue; } posodobi = obst; }
          else ime = dokUnikatnoImeV(ime, cilj, false);
        }
        var pot = dokStoragePot(cilj, ime);
        try {
          var up = await sb.storage.from('dokumenti').upload(pot, blob, { contentType: mime, cacheControl: '3600', upsert: false });
          if (up.error) throw up.error;
          var stolpci = 'id,mapa,ime,storage_path,mime,velikost,je_mapa,zaklenjeno,created_at', res = { data: null };
          if (posodobi) res = await sb.from('documents').update({ storage_path: pot, mime: mime, velikost: blob.size }).eq('id', posodobi.id).is('deleted_at', null).select(stolpci).maybeSingle();
          if (!res.error && !res.data) {   // nova, ali pa je zamenjano medtem kdo izbrisal
            posodobi = null; res = await sb.from('documents').insert({ mapa: cilj, ime: ime, storage_path: pot, mime: mime, velikost: blob.size, je_mapa: false }).select(stolpci).single();
          }
          if (res.error) { if (jeZavrnjen(res.error)) try { await sb.storage.from('dokumenti').remove([pot]); } catch (e2) {} else neznano = true; throw res.error; }   // brez osirotelih datotek
          if (posodobi) {
            var stara = posodobi.storage_path;
            Object.assign(posodobi, res.data);
            if (stara) { try { await sb.storage.from('dokumenti').remove([stara]); } catch (e3) {} delete DOK_URL[stara]; }
          } else dokVpisi(res.data);
          n++;
          logDodaj('Dokumenti', posodobi ? 'Zamenjano' : 'Naloženo', '»' + (cilj ? cilj + '/' : '') + ime + '« · ' + dokVelikost(blob.size));
        } catch (e) { napake.push(ime + ' (' + napakaBesedilo(e).replace(/\.$/, '').toLowerCase() + ')'); }
        if (cilj === _dokPot && !_dokVKosu) dokRisi();
      }
    } finally { _dokNalagam = false; dokGumbStanje(''); }
    if (neznano) risiDokumenti(); else if (!_dokVKosu) dokRisi();   // brez odgovora: seznam pove, ali je shranjeno
    var tez = zavrnjene.concat(napake);
    if (n && !tez.length) toast(n === 1 ? 'Naloženo' : 'Naloženih ' + n);
    else if (tez.length) toast((n ? 'Naloženih ' + n + ' · ' : '') + 'Ni naloženo: ' + tez.slice(0, 3).join(', ') + (tez.length > 3 ? ' …' : ''));
  }

  // ── skeniranje: strani s kamero → en PDF ──
  var _skenSlike = [];
  async function dokSkenSlika(f) {   // zajeto stran zmanjša takoj (manj pomnilnika na telefonu)
    try {
      var bmp = await createImageBitmap(f);
      var s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(bmp, 0, 0, w, h); if (bmp.close) bmp.close();
      return cv.toDataURL('image/jpeg', 0.85);
    } catch (e) { return null; }
  }
  async function dokSlikeVPdf(urls) {
    await zagotoviPdf();
    var doc = new PDFDoc(), M = 28, W = doc.W, H = doc.H;
    for (var i = 0; i < urls.length; i++) {
      var j = await PDFDoc.imageToJpeg(urls[i], 1600);
      var sc = Math.min((W - 2 * M) / j.w, (H - 2 * M) / j.h); if (sc > 1) sc = 1;
      var dw = j.w * sc, dh = j.h * sc;
      doc.addPage(); doc.image(j.bytes, (W - dw) / 2, (H - dh) / 2, dw, dh, j.w, j.h);
    }
    return doc.build();
  }
  function dokSkenirajOdpri() {
    if (!sme('dokumenti', 'w')) return;
    zagotoviPdf().catch(function () {});
    _skenSlike = [];
    var mape = dokMapeSeznam(), kam = $('dokKamera'), lib = $('dokKameraLib');
    var back = document.createElement('div'); back.className = 'sc-modal-back sken-back';
    back.innerHTML = '<div class="sc-modal sken-modal" role="dialog" aria-modal="true" aria-label="Skeniraj račun"><h4>Skeniraj račun</h4>' +
      '<div class="sken-strani" id="skenStrani"></div>' +
      '<div class="sken-add-row"><button type="button" class="cgrp-btn ghost" id="skenDodaj">' + IKO_KAMERA + 'Slikaj stran</button><button type="button" class="cgrp-btn ghost" id="skenIzDat">' + IKO_NALOZI + 'Iz datotek</button></div>' +
      '<div class="sken-polja"><label class="ur-f"><span>Ime</span><input type="text" class="sc-modal-input" id="skenIme" value="Račun ' + escape_(datum(danes10())) + '"></label>' +
      '<label class="ur-f"><span>Mapa</span><select id="skenMapa">' + mape.map(function (m) { return '<option value="' + escape_(m.pot) + '"' + (m.pot === _dokPot ? ' selected' : '') + '>' + escape_(m.label) + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="sc-modal-acts"><button type="button" class="sc-modal-btn ghost" data-no>Prekliči</button><button type="button" class="sc-modal-btn primary" id="skenShrani" disabled>Shrani PDF</button></div></div>';
    var idDok = novUuid(), poti = [];   // ponovljen Shrani po izgubljenem odgovoru: isti dokument, stara datoteka gre stran
    var zapri = obrazecOkno(back, function () { if (kam) kam.onchange = null; if (lib) lib.onchange = null; _skenSlike = []; });
    back._koncaj = async function () { if (!_skenSlike.length || await potrdiModal({ naslov: 'Zavrzi zajete strani?', potrdi: 'Zavrzi', preklici: 'Nazaj', nevarno: true })) zapri(); };
    async function dodaj(files) {
      var arr = Array.prototype.slice.call(files || []), napak = 0;
      for (var i = 0; i < arr.length; i++) { var u = await dokSkenSlika(arr[i]); if (u) _skenSlike.push(u); else napak++; }
      if (napak) toast('Ni bilo mogoče prebrati: ' + sklonSlik(napak));
      osvezi();
    }
    function osvezi() {
      var wrap = back.querySelector('#skenStrani');
      wrap.innerHTML = _skenSlike.length ? _skenSlike.map(function (s, i) { return '<div class="sken-th"><img src="' + escape_(s) + '" alt="Stran ' + (i + 1) + '"><button type="button" class="sken-th-x" data-i="' + i + '" aria-label="Odstrani stran ' + (i + 1) + '">' + IKO_ZAPRI + '</button><span class="sken-th-n">' + (i + 1) + '</span></div>'; }).join('') : '<button type="button" class="sken-prazno" aria-label="Slikaj stran">' + IKO_KAMERA + '</button>';
      wrap.querySelectorAll('.sken-th-x').forEach(function (b) { b.addEventListener('click', function () { _skenSlike.splice(+b.dataset.i, 1); osvezi(); }); });
      var pr = wrap.querySelector('.sken-prazno'); if (pr) pr.addEventListener('click', function () { if (kam) { kam.value = ''; kam.click(); } });
      back.querySelector('#skenShrani').disabled = !_skenSlike.length;
      back.querySelector('#skenDodaj').hidden = !_skenSlike.length;   // dokler ni strani, slika že veliko polje
    }
    osvezi();
    back.querySelector('#skenDodaj').addEventListener('click', function () { if (kam) { kam.value = ''; kam.click(); } });
    back.querySelector('#skenIzDat').addEventListener('click', function () { if (lib) { lib.value = ''; lib.click(); } });
    if (kam) kam.onchange = function () { dodaj(this.files); this.value = ''; };
    if (lib) lib.onchange = function () { dodaj(this.files); this.value = ''; };
    back.querySelector('#skenShrani').addEventListener('click', async function () {
      var btn = this; if (!_skenSlike.length) return;
      var ime = dokPocistiIme(back.querySelector('#skenIme').value) || 'Račun'; if (!/\.pdf$/i.test(ime)) ime += '.pdf';
      var cilj = back.querySelector('#skenMapa').value || '';
      btn.disabled = true; btn.textContent = 'Shranjujem …';
      try {
        if (!await dokMapaJe(cilj)) throw new Error(dokMapeNi(cilj));
        var bytes = await dokSlikeVPdf(_skenSlike);
        ime = dokUnikatnoImeV(ime, cilj, false, idDok);
        var pot = dokStoragePot(cilj, ime), blob = new Blob([bytes], { type: 'application/pdf' });
        var up = await sb.storage.from('dokumenti').upload(pot, blob, { contentType: 'application/pdf', cacheControl: '3600', upsert: false });
        if (up.error) throw up.error;
        var prejsnje = poti.slice(); poti.push(pot);
        var ins = await sb.from('documents').upsert({ id: idDok, mapa: cilj, ime: ime, storage_path: pot, mime: 'application/pdf', velikost: blob.size, je_mapa: false }, { onConflict: 'id' }).select('id,mapa,ime,storage_path,mime,velikost,je_mapa,zaklenjeno,created_at').single();
        if (ins.error) { if (jeZavrnjen(ins.error)) { poti.pop(); try { await sb.storage.from('dokumenti').remove([pot]); } catch (e2) {} } throw ins.error; }
        if (prejsnje.length) { try { await sb.storage.from('dokumenti').remove(prejsnje); } catch (e3) {} }
        DOKUMENTI = (DOKUMENTI || []).filter(function (x) { return x.id !== idDok; });
        dokVpisi(ins.data); logDodaj('Dokumenti', 'Skenirano', '»' + (cilj ? cilj + '/' : '') + ime + '« · ' + _skenSlike.length + ' str.');
        zapri(); dokPojdi(cilj); toast('Shranjeno: ' + ime);
      } catch (e) { btn.disabled = false; btn.textContent = 'Shrani PDF'; toast(napakaBesedilo(e)); if (poti.length) risiDokumenti(); }
    });
  }

  { var _dkDi = $('dokIsci'); if (_dkDi) _dkDi.addEventListener('input', function () { if (_dokVKosu && _dkDi.value.trim()) dokIzKosa(); if (!_dokVKosu) dokRisi(); }); }
  { var _dkDs = $('dokSort'); if (_dkDs) _dkDs.addEventListener('change', function () { if (!_dokVKosu) dokRisi(); }); }
  { var _dkDp = $('dokPot'); if (_dkDp) _dkDp.addEventListener('click', function (e) { var b = e.target.closest('button.dk-crumb'); if (b) dokPojdi(b.dataset.pot); }); }
  { var _dkNm = $('dokNovaMapa'); if (_dkNm) _dkNm.addEventListener('click', dokNovaMapa); }
  { var _dkNb = $('dokNaloziBtn'), _dkFi = $('dokFile'); if (_dkNb && _dkFi) { _dkNb.addEventListener('click', function () { if (!_dokNalagam) _dkFi.click(); }); _dkFi.addEventListener('change', function () { dokNalozi(this.files); this.value = ''; }); } }
  { var _dkSk = $('dokSkenirajBtn'); if (_dkSk) _dkSk.addEventListener('click', dokSkenirajOdpri); }
  { var _dkKb = $('dokKosBtn'); if (_dkKb) _dkKb.addEventListener('click', dokKos); }
  { var _dkSd = $('sec-dokumenti'), _dkGl = 0; if (_dkSd) {
    var _dkSkrij = function () { _dkGl = 0; var h = $('dokDropHint'); if (h) h.hidden = true; };
    _dkSd.addEventListener('dragenter', function (e) { if (!sme('dokumenti', 'w') || _dokVKosu || !(e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], 'Files') >= 0)) return; e.preventDefault(); _dkGl++; var h = $('dokDropHint'); if (h) h.hidden = false; });
    _dkSd.addEventListener('dragover', function (e) { if (_dkGl) e.preventDefault(); });
    _dkSd.addEventListener('dragleave', function () { if (_dkGl && --_dkGl <= 0) _dkSkrij(); });
    _dkSd.addEventListener('drop', function (e) { if (!_dkGl) return; e.preventDefault(); _dkSkrij(); if (e.dataTransfer && e.dataTransfer.files) dokNalozi(e.dataTransfer.files); });
  } }

  /* ══════════ ČIPI (UHF RFID) — perilo s čipi ══════════
     Kos perila = čip (EPC) pri stranki + artikel te stranke (72_rfid.sql). Čipe označuje in skenira samo
     aplikacija na C72 (rfid/); portal pokaže, kje je perilo, in dovoli dejanja na posameznem kosu. */
  var RF = { org: null, arts: [], kosi: null, gen: 0, poSpremembi: null };   // odprta stranka v Perilu
  try { ['sc-rfid-org', 'sc-rfid-nacin', 'sc-rfid-sken'].forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}   // ostanek skeniranja v portalu (do 5.04)
  var RF_PRALNICA_DNI = 3, RF_NEVIDEN_DNI = 45;   // pogrešan: v pralnici dlje kot 3 delovne dni ali 45 dni brez skeniranja
  var _rfPral = { dan: '', dni: 0 };
  function rfPralnicaDni() {   // 3 delovni dnevi v koledarskih: nedelje in prazniki rok podaljšajo (4. januarja 6)
    if (_rfPral.dan === danes10()) return _rfPral.dni;
    var d = slo(), n = 0, dela = 0; d.setHours(12, 0, 0, 0);
    while (dela < RF_PRALNICA_DNI) { if (d.getDay() !== 0 && !jePraznik(isoLokalno(d))) dela++; d.setDate(d.getDate() - 1); n++; }
    _rfPral = { dan: danes10(), dni: n }; return n;
  }

  function rfKratko(epc) { return '…' + String(epc || '').slice(-8); }
  function rfDatum(ts) { return ts ? datum(isoLokalno(slo(ts))).replace(/ /g, '\u00a0') : ''; }
  function rfPogresan(k) {   // razlog ali ''
    if (k.stanje !== 'aktiven' || !k.zadnjic) return '';
    var dni = (Date.now() - new Date(k.zadnjic).getTime()) / 864e5;
    if (k.zadnji_tip === 'prevzem' && dni > rfPralnicaDni()) return 'v pralnici od ' + rfDatum(k.zadnjic);
    if (dni > RF_NEVIDEN_DNI) return 'nazadnje ' + rfDatum(k.zadnjic);
    return '';
  }
  function rfKje(k, brezDatuma) {
    if (k.stanje === 'izgubljen') return 'izgubljen';
    if (k.stanje === 'odpisan') return 'odpisan';
    return (k.zadnji_tip === 'prevzem' ? 'v pralnici' : 'pri stranki') + (k.zadnjic && !brezDatuma ? ' · ' + rfDatum(k.zadnjic) : '');
  }
  function rfArtIme(k) { var a = RF.arts.filter(function (x) { return x.id === k.article_id; })[0]; return a ? a.name : k.naziv; }
  // kosi stranke in njeni artikli
  async function rfNalozi(org) {
    var gen = ++RF.gen;
    var rez = await Promise.all([
      vseVrstice(function (a, b) { return sb.from('rfid_kosi').select('id,epc,org_id,article_id,naziv,stanje,pranj,zadnji_tip,zadnjic,created_at,madez,ponovno,ponovno_st').eq('org_id', org).order('created_at').order('id').range(a, b); }),
      sb.from('articles').select('id,name,aktiven,sort_order').eq('org_id', org).order('sort_order')
    ]);
    if (gen !== RF.gen) return false;
    if (rez[0].error) throw rez[0].error;
    RF.kosi = rez[0].data || [];
    RF.arts = (rez[1].data || []).filter(function (a) { return a.aktiven !== false && a.name; });
    return true;
  }
  /* ══════════ PERILO (prej »Čipi«, 5.05) ══════════
     Kartice strank s perilom s čipi (Mreža/Seznam po nastavitvi Pogled): število kosov in pogrešani (rfid_pregled).
     Klik odpre okno stranke: kje je perilo (pri stranki · v pralnici · pogrešano), artikli, ki se razprejo v kose,
     klik na kos → zgodovina in dejanja (rfKosOdpri). Iskanje: ime stranke ali del številke čipa.
     Označevanje, oddaja in prevzem so v aplikaciji na C72. Interni ključ razdelka ostaja 'cipi' (pravice vlog, #cipi). */
  var PER = { pregled: null, najdeni: null, isciUra: null, isciGen: 0, odpri: null, org: null, box: null };
  function perRazvrstitev() { try { return localStorage.getItem('sc-per-sort') || 'kosi'; } catch (e) { return 'kosi'; } }
  function pogresanBeseda(n) { var m = n % 100; return m === 1 ? 'pogrešan' : m === 2 ? 'pogrešana' : (m === 3 || m === 4) ? 'pogrešani' : 'pogrešanih'; }
  function sklonPogresanih(n) { return stevilo(n) + '\u00a0' + pogresanBeseda(n); }
  async function perNaloziPregled() {
    var r = await sb.rpc('rfid_pregled', { p_pralnica_dni: rfPralnicaDni(), p_neviden_dni: RF_NEVIDEN_DNI });
    if (r.error) throw r.error;
    var m = {}; (Array.isArray(r.data) ? r.data : []).forEach(function (x) { m[x.org] = x; });
    PER.pregled = m;
    return m;
  }
  async function risiCipe(prednalozi) {
    var box = $('cipiVsebina'); if (!box) return;
    if (!box.dataset.zgr) {
      box.dataset.zgr = '1';
      var isc = $('perIsci'); if (isc) isc.addEventListener('input', perIsciVnos);
      var raz = $('perRazvrsti'); if (raz) { raz.value = perRazvrstitev(); raz.addEventListener('change', function () { try { localStorage.setItem('sc-per-sort', raz.value); } catch (e) {} perRisi(); }); }
    }
    pokaziNalaganje(box);
    try { await perNaloziPregled(); }
    catch (e) { if (!box.dataset.loaded) napakaZnova(box, e, function () { risiCipe(); }); return; }
    perRisi();
  }
  function perRisi() {
    var box = $('cipiVsebina'); if (!box || !PER.pregled) return;
    var q = (($('perIsci') || {}).value || '').trim(), ql = iskBesede(q);
    var vse = ORGSEZNAM.filter(function (o) { var x = PER.pregled[o.id]; return x && (x.aktivnih || x.izgubljenih || x.odpisanih); });
    var vseKos = vse.reduce(function (a, o) { return a + (PER.pregled[o.id].aktivnih || 0); }, 0);
    $('sec-cipi').classList.toggle('brez-podatkov', !vse.length);
    $('cipiPod').textContent = vseKos ? sklonKosov(vseKos) + ' s čipi' : '';
    var list = ql.length ? vse.filter(function (o) { return iskUjema(ql, o.name + ' ' + (o.legal_name || '')); }) : vse.slice();
    var nacin = perRazvrstitev(), P = PER.pregled, ime = function (a, b) { return a.name.localeCompare(b.name, 'sl', { sensitivity: 'base' }); };
    list.sort(nacin === 'abeceda' ? ime : nacin === 'pogresani'
      ? function (a, b) { return (P[b.id].pogresanih || 0) - (P[a.id].pogresanih || 0) || (P[b.id].aktivnih || 0) - (P[a.id].aktivnih || 0) || ime(a, b); }
      : function (a, b) { return (P[b.id].aktivnih || 0) - (P[a.id].aktivnih || 0) || ime(a, b); });
    var html = '';
    var naj = PER.najdeni && PER.najdeni.q === perCipQ(q) ? PER.najdeni.kosi : null;
    if (naj && naj.length) html += '<div class="per-najdeni"><p class="per-najdeni-h">Čipi</p><div class="rf-kosi">' + naj.map(function (k) {
      var p = rfPogresan(k);
      return '<button type="button" class="rf-kos per-najden" data-kos="' + escape_(k.id) + '"><span class="rf-kos-epc">' + escape_(rfKratko(k.epc)) + '</span>' +
        '<span class="rf-kos-kje' + (p ? ' opoz' : '') + '">' + escape_(k.naziv + ' · ' + (ORGIME[k.org_id] || '') + ' · ' + (p || rfKje(k))) + '</span><span class="rf-kos-pr">' + sklonPranj(k.pranj) + '</span></button>';
    }).join('') + '</div></div>';
    if (!vse.length) html += '<div class="rows"><div class="empty"><h3>Še ni perila s čipi</h3></div></div>';
    else if (!list.length) { if (!(naj && naj.length)) html += '<div class="rows"><div class="empty"><h3>Ni zadetkov</h3></div></div>'; }
    else html += '<div class="rows per-stranke">' + list.map(function (o) {
      var x = P[o.id], pog = x.pogresanih || 0;
      return '<div class="lcell"><button class="row" type="button" data-per-org="' + escape_(o.id) + '" style="' + naslovnica(null, o.id) + '" aria-haspopup="dialog">' +
        '<span><span class="row-name"><span class="row-nm">' + escape_(o.name) + '</span></span><br><span class="row-legal' + (pog ? ' per-pog' : '') + '">' + (pog ? sklonPogresanih(pog) : 'Brez pogrešanih') + '</span></span>' +
        '<span class="num">' + sklonKosov(x.aktivnih || 0) + '</span><span class="chev" aria-hidden="true">›</span></button></div>';
    }).join('') + '</div>';
    box.innerHTML = html; box.dataset.loaded = '1';
    box.querySelectorAll('[data-per-org]').forEach(function (b) { b.addEventListener('click', function () { perOdpri(b); }); });
    box.querySelectorAll('.per-najden').forEach(function (b) { b.addEventListener('click', function () { var k = (naj || []).filter(function (x) { return x.id === b.dataset.kos; })[0]; if (k) { RF.poSpremembi = perPoSpremembi; rfKosOdpri(k); } }); });
    oknoPoIzrisu();
    if (PER.odpri) { var org = PER.odpri; PER.odpri = null; var kk = box.querySelector('[data-per-org="' + String(org).replace(/"/g, '\\"') + '"]'); if (kk) perOdpri(kk); }
  }
  // iskanje: del številke čipa (vsaj 4 šestnajstiški znaki, kot ga pokaže C72 ali »…ABCD1234«) → kosi pri vseh strankah
  function perCipQ(q) { var c = String(q || '').replace(/[\s…\.]/g, '').toUpperCase(); return /^[0-9A-F]{4,64}$/.test(c) ? c : ''; }
  function perIsciVnos() {
    clearTimeout(PER.isciUra);
    var c = perCipQ(($('perIsci') || {}).value);
    if (!c) { PER.najdeni = null; perRisi(); return; }
    perRisi();
    PER.isciUra = setTimeout(async function () {
      var g = ++PER.isciGen;
      var r = await sb.from('rfid_kosi').select('id,epc,org_id,article_id,naziv,stanje,pranj,zadnji_tip,zadnjic,created_at,madez,ponovno,ponovno_st').ilike('epc', '%' + c + '%').order('zadnjic', { ascending: false, nullsFirst: false }).limit(20);
      if (g !== PER.isciGen) return;
      PER.najdeni = { q: c, kosi: r.error ? [] : (r.data || []) };
      perRisi();
    }, 280);
  }
  // po spremembi stanja kosa (Izgubljen, Odpiši, Spet v uporabi): okno in kartice ostanejo, osvežijo se
  function perPoSpremembi() {
    if (PER.box && PER.org && _okno) perRisiOkno(PER.box, PER.org);
    if (PER.najdeni) { var c = PER.najdeni.q; PER.najdeni = null; var i = $('perIsci'); if (i && perCipQ(i.value) === c) perIsciVnos(); }
    perNaloziPregled().then(perRisi, function () {});
  }
  function perOdpri(btn) {
    if (_okno || !btn) return;
    var org = btn.dataset.perOrg, box = document.createElement('div'); box.className = 'per-okno';
    PER.box = box; PER.org = org; RF.org = org; RF.kosi = null; RF.poSpremembi = perPoSpremembi;
    box.innerHTML = NALAGANJE;
    oknoOdpri(btn, box, function () { return document.querySelector('#cipiVsebina [data-per-org="' + String(org).replace(/"/g, '\\"') + '"]'); }, {
      ozko: true,
      glava: function () {
        var d = document.createElement('div'), akt = (RF.kosi || []).filter(function (k) { return k.stanje === 'aktiven'; });
        var povp = akt.length ? Math.round(akt.reduce(function (a, k) { return a + (k.pranj || 0); }, 0) / akt.length) : 0;
        d.innerHTML = '<h3 class="sec-h">' + escape_(ORGIME[org] || '') + '</h3><div class="okno-glava-sub">' + sklonKosov(RF.kosi ? akt.length : ((PER.pregled || {})[org] || {}).aktivnih || 0) + (akt.length ? ' · povprečno ' + sklonPranj(povp) : '') + '</div>';
        return d;
      },
      obZaprtju: function () { PER.box = null; PER.org = null; RF.poSpremembi = null; }
    });
    (async function nalozi() {
      try { if (!(await rfNalozi(org)) || PER.box !== box) return; perRisiOkno(box, org); oknoGlava(); }
      catch (e) { if (PER.box === box) napakaZnova(box, e, function () { box.innerHTML = NALAGANJE; nalozi(); }); }
    })();
  }
  function perRisiOkno(box, org) {
    var kosi = RF.kosi || [], akt = kosi.filter(function (k) { return k.stanje === 'aktiven'; });
    var pog = akt.filter(function (k) { return rfPogresan(k); });
    var prl = akt.filter(function (k) { return !rfPogresan(k) && k.zadnji_tip === 'prevzem'; });
    var str = akt.filter(function (k) { return !rfPogresan(k) && k.zadnji_tip !== 'prevzem'; });
    var izg = kosi.filter(function (k) { return k.stanje === 'izgubljen'; }), odp = kosi.filter(function (k) { return k.stanje === 'odpisan'; });
    var odprte = {}; box.querySelectorAll('.per-sk.odprta').forEach(function (x) { odprte[x.dataset.sk] = 1; });
    // kje je perilo: en trak (deli v razmerju), pod njim isti deli z besedo in številom
    var deli = [[str, 'per-b-str', 'pri stranki'], [prl, 'per-b-pr', 'v pralnici'], [pog, 'per-b-pog', pogresanBeseda(pog.length)]].filter(function (d) { return d[0].length; });
    var kje = akt.length ? '<div class="per-kje"><div class="per-bar" role="img" aria-label="' + escape_(deli.map(function (d) { return d[0].length + ' ' + d[2]; }).join(', ')) + '">' +
      deli.map(function (d) { return '<i class="' + d[1] + '" style="flex:' + d[0].length + ' 1 0"></i>'; }).join('') + '</div>' +
      '<p class="per-leg">' + deli.map(function (d) { return '<span class="' + d[1] + '"><b>' + stevilo(d[0].length) + '</b>' + d[2] + '</span>'; }).join('') + '</p></div>' : '';
    var poArt = {}; akt.forEach(function (k) { var a = rfArtIme(k); (poArt[a] = poArt[a] || []).push(k); });
    var arts = Object.keys(poArt).sort(function (a, b) { return poArt[b].length - poArt[a].length || a.localeCompare(b, 'sl'); });
    var skupine = [];
    if (pog.length) skupine.push({ k: 'pog', ime: 'Pogrešani', kosi: pog, meta: '', cls: 'opoz' });
    var pon = akt.filter(function (k) { return k.ponovno; }), mad = akt.filter(function (k) { return k.madez; });
    if (pon.length) skupine.push({ k: 'pon', ime: 'Za ponovno pranje', kosi: pon, meta: '' });
    if (mad.length) skupine.push({ k: 'mad', ime: 'Z madežem', kosi: mad, meta: '' });
    arts.forEach(function (a) {
      var g = poArt[a];
      var povp = Math.round(g.reduce(function (x, k) { return x + (k.pranj || 0); }, 0) / g.length);
      skupine.push({ k: 'a:' + a, ime: a, kosi: g, meta: 'povprečno ' + sklonPranj(povp), opoz: '' });
    });
    if (izg.length) skupine.push({ k: 'izg', ime: 'Izgubljeni', kosi: izg, meta: '', cls: 'tiho' });
    if (odp.length) skupine.push({ k: 'odp', ime: 'Odpisani', kosi: odp, meta: '', cls: 'tiho' });
    PER.skupine = skupine;
    box.innerHTML = kje + (skupine.length ? '<div class="per-skupine">' + skupine.map(function (g, i) {
      var meta = [g.meta ? escape_(g.meta) : '', g.opoz ? '<span class="opoz">' + escape_(g.opoz) + '</span>' : ''].filter(Boolean).join(' · ');
      return '<div class="per-sk' + (g.cls ? ' ' + g.cls : '') + '" data-sk="' + escape_(g.k) + '" data-i="' + i + '">' +
        '<button type="button" class="per-sk-h" aria-expanded="false"><span class="per-sk-ime">' + escape_(g.ime) + '</span>' + (meta ? '<span class="per-sk-meta">' + meta + '</span>' : '') +
        '<b>' + stevilo(g.kosi.length) + '</b><span class="chev" aria-hidden="true">›</span></button><div class="per-kosi rf-kosi" hidden></div></div>';
    }).join('') + '</div>' : '<div class="rows"><div class="empty"><h3>Brez perila s čipi</h3></div></div>');
    if (!box._poslusa) {
      box._poslusa = 1;
      box.addEventListener('click', function (e) {
        var kos = e.target.closest('[data-kos]');
        if (kos) { var k = (RF.kosi || []).filter(function (x) { return x.id === kos.dataset.kos; })[0]; if (k) rfKosOdpri(k); return; }
        var h = e.target.closest('.per-sk-h'); if (!h) return;
        perPreklopi(h.parentNode);
      });
    }
    box.querySelectorAll('.per-sk').forEach(function (el) { if (odprte[el.dataset.sk]) perPreklopi(el); });
  }
  function perPreklopi(el) {
    var g = (PER.skupine || [])[+el.dataset.i]; if (!g) return;
    var odpri = !el.classList.contains('odprta'), lst = el.querySelector('.per-kosi');
    el.classList.toggle('odprta', odpri); el.querySelector('.per-sk-h').setAttribute('aria-expanded', odpri);
    if (odpri && !lst.dataset.zgr) {
      lst.dataset.zgr = '1';
      lst.innerHTML = g.kosi.slice().sort(function (a, b) { return String(b.zadnjic || '').localeCompare(String(a.zadnjic || '')); }).map(function (k) {
        var p = rfPogresan(k);
        return '<button type="button" class="rf-kos" data-kos="' + escape_(k.id) + '"><span class="rf-kos-epc">' + escape_(rfKratko(k.epc)) + '</span>' +
          '<span class="rf-kos-kje' + (p ? ' opoz' : '') + '">' + escape_((/^(pog|pon|mad)$/.test(g.k) ? rfArtIme(k) + ' · ' : '') + (p || rfKje(k))) + '</span><span class="rf-kos-pr">' + sklonPranj(k.pranj) + '</span></button>';
      }).join('');
    }
    lst.hidden = !odpri;
  }



  var RF_TIPI = { oznacevanje: 'Označen', prevzem: 'Prevzem', oddaja: 'Oddaja', oznacen: 'Prestavljen', stanje: 'Stanje', madez: 'Madež', ponovno: 'Ponovno pranje' };
  async function rfKosOdpri(k) {
    var w = sme('cipi', 'w');
    var back = document.createElement('div'); back.className = 'sc-modal-back';
    back.innerHTML = '<div class="sc-modal rf-kos-modal" role="dialog" aria-modal="true"><h4>' + escape_(rfArtIme(k)) + '</h4>' +
      '<dl class="okno-dl"><dt>Čip</dt><dd class="rf-epc">' + escape_(k.epc) + '</dd><dt>Stranka</dt><dd>' + escape_(ORGIME[k.org_id || RF.org] || '') + '</dd>' +
      '<dt>Pranj</dt><dd>' + stevilo(k.pranj || 0) + (k.ponovno_st ? ' · ' + stevilo(k.ponovno_st) + '× ponovno' : '') + '</dd><dt>Kje</dt><dd>' + escape_((rfPogresan(k) || rfKje(k, true)).replace(/^./, function (c) { return c.toUpperCase(); })) + '</dd></dl>' +
      (w && k.stanje === 'aktiven' ? '<div class="rf-ozn">' +
        '<button type="button" class="cgrp-btn' + (k.madez ? ' on' : ' ghost') + '" data-ozn="madez" aria-pressed="' + !!k.madez + '">Madež</button>' +
        '<button type="button" class="cgrp-btn' + (k.ponovno ? ' on' : ' ghost') + '" data-ozn="ponovno" aria-pressed="' + !!k.ponovno + '">Ponovno pranje</button></div>' : '') +
      '<div class="rf-zgod"></div>' +
      '<div class="sc-modal-acts">' + (w ? (k.stanje !== 'aktiven' ? '<button type="button" class="sc-modal-btn ghost" data-st="aktiven">Spet v uporabi</button>' : '<button type="button" class="sc-modal-btn ghost" data-st="izgubljen">Izgubljen</button><button type="button" class="sc-modal-btn ghost" data-st="odpisan">Odpisan</button>') : '') +
      '</div></div>';
    if (!w) back.querySelector('.sc-modal-acts').remove();
    var zapri = obrazecOkno(back);
    // madež / ponovno pranje (rfid_oznaka): gumb ostane v oknu, okno stranke v Perilu se osveži
    back.querySelectorAll('[data-ozn]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var vrsta = b.dataset.ozn, vkl = !k[vrsta]; b.disabled = true;
        var r = await sb.rpc('rfid_oznaka', { p_kos: k.id, p_vrsta: vrsta, p_vkljuci: vkl });
        b.disabled = false;
        if (r.error) { toast(napakaBesedilo(r.error)); return; }
        ['madez', 'ponovno', 'ponovno_st'].forEach(function (x) { if (r.data && x in r.data) k[x] = r.data[x]; });
        b.classList.toggle('on', !!k[vrsta]); b.classList.toggle('ghost', !k[vrsta]); b.setAttribute('aria-pressed', !!k[vrsta]);
        logDodaj('Perilo', vrsta === 'madez' ? 'Madež' : 'Ponovno pranje', (ORGIME[k.org_id || RF.org] || '') + ' · ' + rfArtIme(k) + ' ' + rfKratko(k.epc) + ' · ' + (k[vrsta] ? 'označeno' : 'odstranjeno'));
        if (typeof RF.poSpremembi === 'function') RF.poSpremembi(k);
      });
    });
    back.querySelectorAll('[data-st]').forEach(function (b) {
      b.addEventListener('click', async function () {
        b.disabled = true;
        var r = await sb.rpc('rfid_stanje', { p_kos: k.id, p_stanje: b.dataset.st });
        if (r.error) { toast(napakaBesedilo(r.error)); b.disabled = false; return; }
        logDodaj('Perilo', 'Stanje', (ORGIME[k.org_id || RF.org] || '') + ' · ' + rfArtIme(k) + ' ' + rfKratko(k.epc) + ' · ' + b.dataset.st);
        k.stanje = b.dataset.st; zapri();
        if (typeof RF.poSpremembi === 'function') RF.poSpremembi(k);   // Perilo: okno stranke ostane in se osveži
      });
    });
    // zgodovina: skeniranja, ki vsebujejo kos (z morebitnim spremnim listom) + redki dogodki
    var rez = await Promise.all([
      sb.from('rfid_seje').select('tip,created_at,note_id').contains('kosi', [k.id]).order('created_at', { ascending: false }).limit(40),
      sb.from('rfid_dogodki').select('tip,opis,created_at').eq('kos_id', k.id).order('created_at', { ascending: false }).limit(40)
    ]);
    var host = back.querySelector('.rf-zgod'); if (!host || rez[0].error || rez[1].error) return;
    var vse = (rez[0].data || []).map(function (x) { var l = x.note_id && LISTI.filter(function (q) { return q.id === x.note_id; })[0]; return { tip: x.tip, opis: l ? 'spremni list ' + l.number : '', t: x.created_at }; })
      .concat((rez[1].data || []).map(function (x) { return { tip: x.tip, opis: x.opis || '', t: x.created_at }; }))
      .sort(function (a, b) { return String(b.t).localeCompare(String(a.t)); }).slice(0, 40);
    host.innerHTML = vse.map(function (d) {
      return '<div class="rf-zg"><span>' + escape_(RF_TIPI[d.tip] || d.tip) + (d.opis ? ' · ' + escape_(d.opis) : '') + '</span><span class="u-sub">' + escape_(datumcas(d.t)) + '</span></div>';
    }).join('');
  }

  // ── Stranke: perilo s čipi v oknu stranke ──
  async function rfStrankaBlok(el, orgId) {
    if (!el) return;
    if (!sme('cipi', 'r')) { el.remove(); return; }
    var r = await vseVrstice(function (a, b) { return sb.from('rfid_kosi').select('article_id,naziv,stanje,pranj,zadnji_tip,zadnjic').eq('org_id', orgId).order('id').range(a, b); });
    if (r.error || !(r.data || []).length) { el.remove(); return; }
    var akt = r.data.filter(function (k) { return k.stanje === 'aktiven'; }), po = {}, pog = 0, zdajIme = {};
    (CLANI_VSI || []).forEach(function (a) { if (a.org_id === orgId) zdajIme[a.id] = a.name; });
    akt.forEach(function (k) { var ime = zdajIme[k.article_id] || k.naziv, g = po[ime] || (po[ime] = { n: 0, pr: 0 }); g.n++; g.pr += k.pranj || 0; if (rfPogresan(k)) pog++; });
    var imena = Object.keys(po).sort(function (a, b) { return po[b].n - po[a].n; });
    el.innerHTML = '<div class="str-rfid-h"><span class="sec-h">Perilo s čipi</span><span class="u-sub">' + sklonKosov(akt.length) + (pog ? ' · ' + sklonPogresanih(pog) : '') + '</span></div>' +
      imena.map(function (i) { return '<div class="str-rfid-v"><span>' + escape_(i) + '</span><span class="u-sub">' + stevilo(po[i].n) + ' · povprečno ' + sklonPranj(Math.round(po[i].pr / po[i].n)) + '</span></div>'; }).join('') +
      '<p class="art-cenik-hint"><button type="button" class="art-to-cenik" data-rf-odpri>Odpri v Perilu ›</button></p>';
    el.querySelector('[data-rf-odpri]').addEventListener('click', function (e) {
      e.stopPropagation();
      PER.odpri = orgId;   // Perilo se izriše in odpre okno te stranke
      pojdi('cipi');
    });
  }

  /* ══════════ MOJ RAČUN ══════════ */
  /* ── Moj profil: prikaz avatarja + polj ── */
  // Slika je ozadje kroga; brskalnik je začel nalagati šele, ko se je Moj račun prikazal
  // (skritih ozadij ne nalaga) — krog je bil za trenutek prazen. Zato jo naložimo in
  // dekodiramo že ob prijavi; referenca ostane, da je brskalnik ne zavrže.
  var _avatarSlika = null;
  function prednaloziAvatar(url) {
    if (!url) return;
    try { var im = new Image(); im.decoding = 'async'; im.src = url; if (im.decode) im.decode().catch(function () {}); _avatarSlika = im; } catch (e) {}
  }
  function narisiProfAvatar() {
    var box = $('profAvatar'), del = $('profAvDel');
    if (!box) return;
    var url = MOJPROFIL && MOJPROFIL.avatar_url;
    if (url) {
      box.style.backgroundImage = 'url(' + encodeURI(url).replace(/"/g, '%22') + ')';
      box.classList.add('has-img'); box.classList.remove('av-ini');
      var ini = $('profAvInit'); if (ini) ini.style.display = 'none';
      if (del) del.style.display = '';
    } else {
      box.style.backgroundImage = '';
      box.classList.remove('has-img'); box.classList.add('av-ini');
      var ini2 = $('profAvInit'); if (ini2) { ini2.style.display = ''; ini2.textContent = zacetnice(JAZIME); }
      if (del) del.style.display = 'none';
    }
  }
  function napolniProfil() {
    var mi = $('mojeIme'); if (mi) mi.value = (JAZIME && JAZIME.indexOf('@') < 0) ? JAZIME : '';
    var t = $('mojTel'); if (t) t.value = (MOJPROFIL && MOJPROFIL.phone) || '';
    var k = $('mojKontaktMail'); if (k) k.value = (MOJPROFIL && MOJPROFIL.contact_email) || '';
    narisiProfAvatar();
  }

  function profilSpremenjen() {
    var x = MOJPROFIL || {}, prej = [(JAZIME && JAZIME.indexOf('@') < 0) ? JAZIME : '', x.phone || '', x.contact_email || ''];
    return ['mojeIme', 'mojTel', 'mojKontaktMail'].some(function (id, i) { var p = $(id); return p && imeCisto(p.value) !== imeCisto(prej[i]); });
  }
  { const _if = $('imeForm'); if (_if) _if.addEventListener('submit', e => { e.preventDefault(); profilShrani(); }); }
  async function profilShrani() {
    const m = $('imeMsg'), btn = $('imeBtn');
    const ime = imeCisto($('mojeIme').value);
    const tel = ($('mojTel') ? $('mojTel').value.trim() : '');
    const kmail = ($('mojKontaktMail') ? $('mojKontaktMail').value.trim() : '');
    if (!ime) { napakaObr(m, 'Vpišite ime.', $('mojeIme')); return false; }
    if (kmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(kmail)) { napakaObr(m, 'Kontaktni e-naslov ni veljaven.', $('mojKontaktMail')); return false; }
    napakaObr(m, ''); btn.disabled = true; btn.textContent = 'Shranjujem …';
    const { error } = await sb.from('profiles').update({ full_name: ime, phone: tel || null, contact_email: kmail || null }).eq('id', JAZ);
    btn.disabled = false; btn.textContent = 'Shrani profil';
    if (error) { napakaObr(m, napakaBesedilo(error)); return false; }
    JAZIME = ime;
    MOJPROFIL.full_name = ime; MOJPROFIL.phone = tel || null; MOJPROFIL.contact_email = kmail || null;
    nastaviWho(ime);
    narisiProfAvatar();   // začetnice sledijo imenu
    zapomniProfil({ email: JAZMAIL, name: ime, avatar: MOJPROFIL.avatar_url || '', uid: JAZ });
    if ($('domovNaslov') && !$('sec-domov').classList.contains('hidden')) $('domovNaslov').textContent = OSEBJE ? (pozdrav() + ', ' + prvoIme()) : $('domovNaslov').textContent;
    toast('Profil je shranjen');
    return true;
  }

  /* ── Avatar: naloži / odstrani ── */
  { const _ab = $('profAvBtn'); if (_ab) _ab.addEventListener('click', function () { if ($('profAvFile')) $('profAvFile').click(); }); }
  { const _af = $('profAvFile'); if (_af) _af.addEventListener('change', async function () {
    var m = $('imeMsg');
    var f = this.files && this.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) { m.className = 'msg bad show'; m.textContent = 'Izbrana datoteka ni slika'; this.value = ''; return; }
    if (f.size > 5 * 1024 * 1024) { m.className = 'msg bad show'; m.textContent = 'Slika je prevelika (največ 5 MB)'; this.value = ''; return; }
    m.className = 'msg show'; m.textContent = 'Nalagam sliko …';
    try {
      var blob = await pomanjsajSliko(f, 512).catch(function () { return f; });
      var ct = blob.type || 'image/jpeg';
      var ext = (ct === 'image/png') ? 'png' : 'jpg';
      var pot = JAZ + '/avatar.' + ext;
      var up = await sb.storage.from('avatars').upload(pot, blob, { upsert: true, contentType: ct, cacheControl: '3600' });
      if (up.error) throw up.error;
      var pub = sb.storage.from('avatars').getPublicUrl(pot);
      var url = (pub && pub.data && pub.data.publicUrl) + '?v=' + Date.now();
      var upd = await sb.from('profiles').update({ avatar_url: url }).eq('id', JAZ);
      if (upd.error) throw upd.error;
      MOJPROFIL.avatar_url = url;
      prednaloziAvatar(url);
      narisiProfAvatar();
      zapomniProfil({ email: JAZMAIL, name: JAZIME, avatar: url, uid: JAZ });
      m.className = 'msg show'; m.textContent = 'Slika shranjena';
    } catch (err) {
      m.className = 'msg bad show'; m.textContent = napakaKratko(err);
    }
    this.value = '';
  }); }
  { const _ad = $('profAvDel'); if (_ad) _ad.addEventListener('click', async function () {
    var m = $('imeMsg');
    m.className = 'msg show'; m.textContent = 'Odstranjujem …';
    try {
      try { await sb.storage.from('avatars').remove([JAZ + '/avatar.jpg', JAZ + '/avatar.png']); } catch (e) {}
      var upd = await sb.from('profiles').update({ avatar_url: null }).eq('id', JAZ);
      if (upd.error) throw upd.error;
      MOJPROFIL.avatar_url = null;
      narisiProfAvatar();
      zapomniProfil({ email: JAZMAIL, name: JAZIME, avatar: '', uid: JAZ });
      m.className = 'msg show'; m.textContent = 'Slika odstranjena';
    } catch (err) {
      m.className = 'msg bad show'; m.textContent = napakaKratko(err);
    }
  }); }

  /* Pomanjša in stisne sliko v kvadrat (za manjše datoteke in hitrejši prikaz). */
  function pomanjsajSliko(file, rob) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        try {
          var s = Math.min(img.width, img.height);
          var sx = (img.width - s) / 2, sy = (img.height - s) / 2;
          var c = document.createElement('canvas');
          c.width = c.height = rob;
          var ctx = c.getContext('2d');
          ctx.drawImage(img, sx, sy, s, s, 0, 0, rob, rob);
          URL.revokeObjectURL(url);
          c.toBlob(function (b) { b ? resolve(b) : reject(new Error('canvas')); }, 'image/jpeg', 0.85);
        } catch (e) { reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('slika')); };
      img.src = url;
    });
  }

  $('changePwForm').addEventListener('submit', async e => {
    e.preventDefault();
    const m = $('pwMsg'),
      btn = $('chPwBtn');
    const cur = $('curPw').value,
      p1 = $('chPw1').value,
      p2 = $('chPw2').value;
    const slabo = (t, id) => {
      m.className = 'msg bad show'; m.textContent = brezPike(t);
      ['curPw', 'chPw1', 'chPw2'].forEach(x => $(x).classList.toggle('polje-napaka', x === id)); if (id) $(id).focus();
    };
    slabo('', ''); m.className = 'msg';
    if (!cur) { slabo('Manjka trenutno geslo.', 'curPw'); return; }
    if (gesloNapaka(p1)) { slabo(gesloNapaka(p1), 'chPw1'); return; }
    if (p1 !== p2) { slabo('Novi gesli se ne ujemata.', 'chPw2'); return; }
    if (p1 === cur) { slabo('Novo geslo mora biti drugačno od starega.', 'chPw1'); return; }
    btn.disabled = true;
    btn.textContent = 'Shranjujem …';
    const {
      data: {
        user
      }
    } = await sb.auth.getUser();
    const check = await sb.auth.signInWithPassword({
      email: user.email,
      password: cur
    });
    if (check.error) {
      btn.disabled = false;
      btn.textContent = 'Shrani novo geslo';
      if (jeOmreznaNapaka(check.error)) slabo('Ni povezave z internetom.', ''); else slabo('Trenutno geslo ni pravilno.', 'curPw');
      return;
    }
    const {
      error
    } = await sb.auth.updateUser({
      password: p1
    });
    btn.disabled = false;
    btn.textContent = 'Shrani novo geslo';
    if (error) { slabo(gesloStreznik(error), jeOmreznaNapaka(error) ? '' : 'chPw1'); return; }
    ['curPw', 'chPw1', 'chPw2'].forEach(id => { $(id).value = ''; });
    m.className = 'msg show';
    m.textContent = 'Geslo je spremenjeno';
  });

  /* ══════════ UPORABNIKI (osebje) ══════════ */
  // Koda (PIN) za aplikacijo: PBKDF2-HMAC-SHA256, 100.000 ponovitev, 16 B soli — isti zapis preveri
  // tablica brez povezave (67_app_pini.sql); koda sama nikoli ne zapusti brskalnika.
  async function pinZgosti(pin) {
    var b64 = function (buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
    var sol = crypto.getRandomValues(new Uint8Array(16)), it = 100000;
    var kljuc = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
    var bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sol, iterations: it }, kljuc, 256);
    return 'pbkdf2$sha256$' + it + '$' + b64(sol) + '$' + b64(bits);
  }
  // sporočila dejanj nad uporabniki (prej v skritem obrazcu »Nov uporabnik«, zato nevidna): kratko obvestilo
  function uMsg(txt) {
    toast(new DOMParser().parseFromString(String(txt).replace(/<br\s*\/?>/gi, ' '), 'text/html').body.textContent);
  }
  async function klic(telo) {
    const {
      data,
      error
    } = await sb.functions.invoke('uporabniki', {
      body: telo
    });
    if (!error) return data || { napaka: 'Strežnik ni vrnil odgovora.' };
    try {
      const r = error.context;
      if (r && typeof r.json === 'function') {
        const j = await r.json();
        if (j && j.napaka) return {
          napaka: j.napaka
        };
        return {
          napaka: 'Strežnik je vrnil ' + (r.status || '?') + ': ' + JSON.stringify(j).slice(0, 140)
        };
      }
      if (r && r.status) return {
        napaka: 'Strežnik je vrnil kodo ' + r.status + '.'
      };
    } catch (e) {}
    return {
      napaka: 'Klic ni uspel (' + (error.name || 'napaka') + '): ' + (error.message || 'brez podrobnosti')
    };
  }
  async function loadUsers() {
    pokaziNalaganje($('usersList'));
    { var _no = $('nuOdpri'); if (_no) _no.classList.toggle('hidden', !smeVabiti()); }
    const [rLjudje, {
      data: clanstva
    }, rPini, rPov] = await Promise.all([sb.from('profiles').select('id,email,full_name,created_at,is_staff,super_admin,zaposleni,active,last_login,last_seen,web_dostop,rfid_dostop,dostava_dostop').order('email'), sb.from('memberships').select('user_id,org_id'),
      sb.rpc('app_pini_nastavljeni'),
      smeVabiti() ? sb.from('povabila').select('id,koda,vloga,org_id,rfid_dostop,opomba,ustvarjeno,velja_do,zaposleni_id').is('porabljeno', null).is('preklicano', null).gt('velja_do', new Date(Date.now() - 30 * 864e5).toISOString()).order('ustvarjeno', { ascending: false }) : Promise.resolve({ data: [] })]);
    POVABILA = ((rPov && !rPov.error && rPov.data) || []).sort(function (a, b) { return povPoteklo(a) - povPoteklo(b); });   // potekla (do 30 dni) za čakajočimi
    const sPini = new Set(((rPini && rPini.data) || []).map(x => typeof x === 'string' ? x : (x && (x.app_pini_nastavljeni || x.user_id))));
    const ljudje = rLjudje.error ? null : rLjudje.data;
    if (!ljudje) {
      if (!$('usersList').dataset.loaded) {
        napakaZnova($('usersList'), rLjudje.error, function () { loadUsers(); });
      }
      return;
    }
    const clanPo = {};   // račun → id stranke (po imenu bi se zmotili pri izbrisani in novi stranki z istim imenom)
    (clanstva || []).forEach(c => { clanPo[c.user_id] = c.org_id; });
    const jeLastnik = JE_LASTNIK(), barve = barveOseb(ljudje);
    const mr = mojRang();
    const jeSuperLastnik = function (u) { return (u.email || '').trim().toLowerCase() === 'filip@eflitte.si'; };
    // »super« (Super admin) je samo lastnik — ni ga mogoče dodeliti; dodeljive so admin in nižje.
    const VLOGE = [['admin', roleIme('admin'), 3], ['osebje', roleIme('osebje'), 2], ['zaposleni', roleIme('zaposleni'), 1], ['stranka', roleIme('stranka'), 0]];
    $('usersList').innerHTML = '<div class="rows u-mreza">' + POVABILA.map(povKartica).join('') + (ljudje || []).map((u, ui) => {
      const jaz = u.id === JAZ;
      const jeLastnikU = jeSuperLastnik(u);
      const vlogaVal = jeLastnikU ? 'super' : u.super_admin ? 'admin' : u.is_staff ? 'osebje' : u.zaposleni ? 'zaposleni' : 'stranka';
      const ur = vlogaRang(vlogaVal);
      const lahkoUredi = !jaz && !jeLastnikU && mr > ur;   // nadrejeni ureja podrejene; lastnika nihče
      const pravice = lahkoUredi && JE_SUPER();   // vlogo, dostope in geslo sme spremeniti le skrbnik (enako zahteva baza)
      const naSpletu = !jaz && u.last_seen && (Date.now() - new Date(u.last_seen).getTime()) < 120000;   // pri sebi »ti« (na spletu si vedno)
      const webOn = u.web_dostop !== false;   // privzeto vključen
      const pinSet = sPini.has(u.id);   // ali je PIN nastavljen (koda sama je zgoščena in je portal ne vidi)
      const roleOpts = VLOGE.filter(r => r[2] < mr).sort((a, b) => b[2] - a[2]).map(r => `<option value="${r[0]}"${vlogaVal === r[0] ? ' selected' : ''}>${r[1]}</option>`).join('');
      // Okvirček (Seznam/Mreža po nastavitvi Pogled); klik odpre okno z vlogo, podatki in dejanji.
      // vsak ima značko vloge (vse kartice enako visoke); stranka z imenom podjetja
      const orgRacuna = clanPo[u.id] || '', imeStranke = ORGIME[orgRacuna] || '';
      const vlogaNapis = vlogaVal === 'stranka' && imeStranke ? roleIme('stranka') + ' · ' + imeStranke : roleIme(vlogaVal);
      const znacke = escape_(vlogaNapis) + (jaz ? '<span class="u-vi"> · ti</span>' : '');
      const ime = u.full_name || u.email || '—';
      const prijava = u.last_login ? datumcas(u.last_login) : '';
      const stikalo = (oznaka, act, on) => `<dt>${oznaka}</dt><dd><button type="button" class="stikalo${on ? ' on' : ''}" role="switch" aria-checked="${on}" aria-label="${oznaka}" data-act="${act}" data-id="${u.id}" data-ime="${escape_(ime)}" data-v="${on ? 0 : 1}"></button></dd>`;
      // PIN velja v aplikaciji za spremne liste (osebje) in na čitalcu (tudi zaposleni z vklopljeno aplikacijo RFID)
      const zPinom = ur >= 2 || pinSet || (vlogaVal === 'zaposleni' && !!u.rfid_dostop);
      const gumbi = ((jaz || lahkoUredi) ? `<button data-act="ime" data-id="${u.id}" data-ime="${escape_(u.full_name || '')}">Preimenuj</button>` : '') +
        ((jaz || pravice) ? `<button data-act="pw" data-id="${u.id}" data-m="${escape_(u.full_name || u.email)}">Novo geslo</button>` : '') +
        ((jaz || lahkoUredi) && zPinom ? `<button class="u-pin${pinSet ? ' on' : ''}" data-act="pin" data-id="${u.id}" data-ime="${escape_(u.full_name || '')}">${pinSet ? 'Spremeni PIN' : 'Nastavi PIN'}</button>` : '') +
        ((jeLastnik && !jaz) ? `<button class="danger" data-act="del" data-id="${u.id}" data-m="${escape_(ime)}">Izbriši</button>` : '');
      return `<div class="lcell${u.active ? '' : ' u-off'}"><button class="row has-tag" type="button" data-uid="${u.id}" style="${naslovnica(barve[u.id], u.id)}" aria-haspopup="dialog">
      <span><span class="row-name"><span class="row-nm">${escape_(ime)}</span></span><br><span class="row-legal">${escape_(u.email || '')}</span><span class="u-znacke">${znacke}</span></span>
      <span class="row-pct"></span><span class="num u-prijava${naSpletu ? ' u-on' : ''}">${!u.active ? 'Izklopljen' : naSpletu ? 'Na spletu' : prijava ? 'Zadnja prijava ' + escape_(prijava.split(',')[0]) : ''}</span><span class="chev" aria-hidden="true">›</span></button>
      <div class="arts u-det">
        <dl class="okno-dl">
          <dt>Vloga</dt><dd>${pravice ? `<select class="u-role" data-role="${u.id}" data-cur="${vlogaVal}" data-ime="${escape_(u.full_name || '')}" aria-label="Vloga">${roleOpts}</select>` : escape_(roleIme(vlogaVal))}</dd>
          ${vlogaVal === 'stranka' ? `<dt>Stranka</dt><dd>${lahkoUredi ? `<select class="u-org" data-org="${u.id}" data-cur="${orgRacuna}" data-ime="${escape_(ime)}" aria-label="Stranka">
             <option value="">${orgRacuna ? 'Brez stranke' : 'Izberi stranko'}</option>
             ${strankeOpc(orgRacuna)}
           </select>` : escape_(imeStranke)}</dd>` : ''}
          ${u.email ? `<dt>E-naslov</dt><dd>${escape_(u.email)}</dd>` : ''}
          ${prijava ? `<dt>Zadnja prijava</dt><dd>${escape_(prijava)}</dd>` : ''}
          ${((pravice && ur >= 2) || (jaz && jeLastnik)) ? stikalo('Spletna aplikacija', 'web', webOn) : ''}
          ${(pravice && vlogaVal === 'zaposleni') ? stikalo('Aplikacija RFID', 'rfid', !!u.rfid_dostop) + stikalo('Aplikacija Dostava', 'dostava', !!u.dostava_dostop) : ''}
          ${pravice ? stikalo('Dostop do portala', 'active', !!u.active) : ''}
        </dl>
        ${gumbi ? `<div class="u-acts">${gumbi}</div>` : ''}
      </div></div>`;
    }).join('') + '</div>';
    if (!(ljudje || []).length) $('usersList').innerHTML = '<div class="empty"><h3>Še ni uporabnikov</h3></div>';
    $('usersList').dataset.loaded = '1';
    document.querySelectorAll('#usersList select[data-role]').forEach(sel => {
      sel.addEventListener('change', () => spremeniVlogo(sel));
    });
    document.querySelectorAll('#usersList select[data-org]').forEach(sel => {
      sel.addEventListener('change', () => nastaviStranko(sel));
    });
    document.querySelectorAll('#usersList button[data-act]').forEach(b => {
      b.addEventListener('click', async () => {
        if (b.dataset.act === 'active' && b.dataset.v === '0' && !await potrdiModal({ naslov: 'Izklopi dostop?', sporocilo: b.dataset.ime, potrdi: 'Izklopi', nevarno: true })) return;
        if (b.classList.contains('stikalo')) b.classList.toggle('on'); dejanje(b);
      });   // stikalo se premakne takoj; ob napaki ga nov izris vrne
    });
    document.querySelectorAll('#usersList .u-mreza .row[data-uid]').forEach(b => b.addEventListener('click', () => uporabnikOdpri(b)));
    document.querySelectorAll('#usersList .u-mreza .row[data-pov]').forEach(b => b.addEventListener('click', () => povOdpri(b)));
    oknoPoIzrisu();   // po dejanju (vloga, PIN, izklop …) okno pokaže sveže stanje ali se zapre
    // osveži prisotnost vsakih 30 s, dokler je seznam viden — a ne med odprtim oknom
    // (osvežitev bi zaprla izbirnik vloge sredi urejanja).
    if (loadUsers._t) { clearTimeout(loadUsers._t); loadUsers._t = null; }
    loadUsers._t = setTimeout(function ponovi() {
      const el = $('usersList');
      if (!el || el.offsetParent === null) return;
      if (_okno) { loadUsers._t = setTimeout(ponovi, 30000); return; }
      loadUsers();
    }, 30000);
  }
  function uporabnikNajdi(uid) { return document.querySelector('#usersList .u-mreza .row[data-uid="' + String(uid).replace(/"/g, '\\"') + '"]'); }
  function uporabnikOdpri(btn) {
    if (_okno) return;
    var uid = btn.dataset.uid;
    oknoOdpri(btn, btn.nextElementSibling, function () { return uporabnikNajdi(uid); }, {
      ozko: true,
      osvezi: function (k) { return k.nextElementSibling; }
    });
  }
  async function spremeniVlogo(sel) {
    var uid = sel.dataset.role, stara = sel.dataset.cur, nova = sel.value;
    if (!uid || nova === stara) return;
    var ok = await potrdiModal({ naslov: 'Spremeni vlogo?', sporocilo: (sel.dataset.ime ? sel.dataset.ime + '\n\n' : '') + roleIme(stara) + ' → ' + roleIme(nova), potrdi: 'Spremeni' });
    if (!ok) { loadUsers(); return; }
    var ime = sel.dataset.ime || '';   // ime iz izbirnika (seznam je zdaj v okvirčkih, izbirnik v oknu)
    await nastaviVlogo(uid, nova, ime);
  }
  async function nastaviVlogo(uid, vloga, ime) {
    var staff = (vloga === 'admin' || vloga === 'osebje' || vloga === 'super');
    // aplikaciji RFID in Dostava se zaposlenemu vklopita posebej; ob menjavi vloge ne ostaneta vklopljeni na skrivaj
    var r = await sb.from('profiles').update({ is_staff: staff, super_admin: (vloga === 'admin' || vloga === 'super'), zaposleni: vloga === 'zaposleni', rfid_dostop: false, dostava_dostop: false }).eq('id', uid);
    if (r && r.error) { uMsg(escape_(napakaBesedilo(r.error)), true); loadUsers(); return; }
    if (vloga !== 'stranka') { try { await sb.from('memberships').delete().eq('user_id', uid); } catch (e) {} }
    logDodaj('Uporabniki', 'Vloga', (ime ? ime + ': ' : '') + 'nova vloga ' + roleIme(vloga));
    uMsg('Vloga je spremenjena.');
    loadUsers();
  }
  async function nastaviStranko(sel) {
    const userId = sel.dataset.org, orgId = sel.value, stara = sel.dataset.cur || '';
    if (orgId === stara) return;
    const ok = await potrdiModal({ naslov: 'Spremeni stranko?', sporocilo: sel.dataset.ime + '\n\n' + (stara ? ORGIME[stara] + ' → ' : '') + (orgId ? ORGIME[orgId] : 'brez stranke'), potrdi: 'Spremeni' });
    if (!ok) { loadUsers(); return; }
    if (orgId) {
      const { error } = await sb.from('memberships').insert({ user_id: userId, org_id: orgId, role: 'owner' });
      if (error && !/duplicate|unique/i.test(error.message || '')) { uMsg(escape_(napakaBesedilo(error)), true); loadUsers(); return; }
    }
    let brisi = sb.from('memberships').delete().eq('user_id', userId); if (orgId) brisi = brisi.neq('org_id', orgId);
    const { error: e2 } = await brisi;
    if (e2) { uMsg(escape_(napakaBesedilo(e2)), true); loadUsers(); return; }
    logDodaj('Uporabniki', 'Stranka', sel.dataset.ime + ': ' + (orgId ? ORGIME[orgId] || '' : 'brez stranke'));
    uMsg(orgId ? 'Dostop je dodeljen.' : 'Dostop je odvzet.');
    loadUsers();
  }
  async function dejanje(btn) {
    const id = btn.dataset.id,
      act = btn.dataset.act;
    const stikaloLog = (error, kaj) => { if (!error) logDodaj('Uporabniki', kaj + (btn.dataset.v === '1' ? ' vklopljen' : ' izklopljen') + (kaj === 'Dostop do portala' ? '' : 'a'), btn.dataset.ime || ''); };
    btn.disabled = true;
    if (act === 'ime') {
      const novo = await vnesiModal({ naslov: 'Preimenuj', oznaka: 'Ime in priimek', privzeto: btn.dataset.ime || '', potrdi: 'Shrani', preveri: imeManjka });
      btn.disabled = false;
      if (novo === null) return;
      const ime = imeCisto(novo);
      const { error } = await sb.from('profiles').update({ full_name: ime || null }).eq('id', id);
      if (!error && id === JAZ) { JAZIME = ime || JAZMAIL; nastaviWho(JAZIME); }
      if (!error && ime !== (btn.dataset.ime || '')) logDodaj('Uporabniki', 'Ime', (btn.dataset.ime || 'brez imena') + ' → ' + ime);
      uMsg(error ? escape_(napakaBesedilo(error)) : 'Ime je shranjeno', !!error);
      loadUsers();
      return;
    }
    if (act === 'rfid') {   // aplikacija SmartClean RFID na C72 (74_rfid_aplikacija.sql); osebje in admin jo imajo po vlogi
      const { error } = await sb.from('profiles').update({ rfid_dostop: btn.dataset.v === '1' }).eq('id', id);
      stikaloLog(error, 'Aplikacija RFID');
      uMsg(error ? escape_(napakaBesedilo(error)) : (btn.dataset.v === '1' ? 'Aplikacija RFID je vklopljena.' : 'Aplikacija RFID je izklopljena.'), !!error);
      loadUsers();
      return;
    }
    if (act === 'dostava') {   // voznikova aplikacija dostava.smartclean.si (20261117160000_dostava_voznik.sql); osebje in admin jo imajo po vlogi
      const { error } = await sb.from('profiles').update({ dostava_dostop: btn.dataset.v === '1' }).eq('id', id);
      stikaloLog(error, 'Aplikacija Dostava');
      uMsg(error ? escape_(napakaBesedilo(error)) : (btn.dataset.v === '1' ? 'Aplikacija Dostava je vklopljena.' : 'Aplikacija Dostava je izklopljena.'), !!error);
      loadUsers();
      return;
    }
    if (act === 'web') {
      const { error } = await sb.from('profiles').update({ web_dostop: btn.dataset.v === '1' }).eq('id', id);
      stikaloLog(error, 'Spletna aplikacija');
      uMsg(error ? escape_(napakaBesedilo(error)) : (btn.dataset.v === '1' ? 'Dostop do aplikacije je vklopljen.' : 'Dostop do aplikacije je izklopljen.'), !!error);
      loadUsers();
      return;
    }
    if (act === 'active') {
      const {
        error
      } = await sb.from('profiles').update({
        active: btn.dataset.v === '1'
      }).eq('id', id);
      stikaloLog(error, 'Dostop do portala');
      uMsg(error ? escape_(napakaBesedilo(error)) : btn.dataset.v === '1' ? 'Dostop je vklopljen.' : 'Dostop je izklopljen.', !!error);
      loadUsers();
      return;
    }
    if (act === 'pin') {
      const jeNastavljen = btn.classList.contains('on');
      const novo = await vnesiModal({ naslov: (jeNastavljen ? 'Spremeni PIN' : 'Nastavi PIN'), sporocilo: btn.dataset.ime || '', oznaka: 'PIN', stevke: 4, odstrani: jeNastavljen ? 'Odstrani PIN' : '', potrdi: 'Shrani', preveri: function (v) { return v.length === 4 ? '' : 'PIN ima 4 številke.'; } });
      btn.disabled = false;
      if (novo === null) return;
      const pin = String(novo || '').replace(/\D/g, '').slice(0, 4);
      let error = null;
      try { error = (await sb.rpc('nastavi_app_pin', { p_user: id, p_hash: pin ? await pinZgosti(pin) : null })).error; }
      catch (e) { error = { message: (e && e.message) || 'napaka' }; }
      if (!error) logDodaj('Uporabniki', pin ? 'PIN nastavljen' : 'PIN odstranjen', btn.dataset.ime || '');
      uMsg(error ? escape_(napakaBesedilo(error)) : (pin ? 'PIN je nastavljen' : 'PIN je odstranjen'), !!error);
      if (!error) loadUsers();   // osveži seznam, da se oznaka »PIN nastavljen« takoj posodobi
      return;
    }
    if (act === 'pw') {
      if (!await potrdiModal({ naslov: 'Novo geslo', sporocilo: btn.dataset.m + '\n\nDosedanje geslo ne bo več veljalo.', potrdi: 'Ustvari geslo', preklici: 'Prekliči' })) { btn.disabled = false; return; }
      const r = await klic({
        dejanje: 'geslo',
        id
      });
      btn.disabled = false;
      if (r.napaka) {
        uMsg(escape_(r.napaka), true);
        return;
      }
      logDodaj('Uporabniki', 'Novo geslo', btn.dataset.m || '');
      while (await potrdiModal({ naslov: 'Novo geslo', sporocilo: r.geslo + '\n\nPrikaže se samo zdaj.', potrdi: 'Kopiraj', preklici: 'Zapri' })) {
        try { await navigator.clipboard.writeText(r.geslo); toast('Geslo je kopirano'); break; } catch (e) { toast('Kopiranje ni uspelo, geslo si prepiši'); }
      }
      return;
    }
    if (act === 'del') {
      const _ok = await potrdiModal({ naslov: 'Izbriši uporabnika?', sporocilo: (btn.dataset.m || '') + '\n\nTega ni mogoče razveljaviti.', potrdi: 'Izbriši', nevarno: true });
      if (!_ok) {
        btn.disabled = false;
        return;
      }
      const r = await klic({
        dejanje: 'izbrisi',
        id
      });
      if (r.napaka) {
        btn.disabled = false;
        uMsg(escape_(r.napaka), true);
        return;
      }
      logDodaj('Uporabniki', 'Izbrisano', btn.dataset.m || '');
      uMsg('Račun je izbrisan.');
      loadUsers();
      return;
    }
  }
  /* ══════════ POVABILA ══════════
     Namesto računa z geslom od skrbnika: povabilo z vlogo (in stranko, aplikacijo RFID) → koda, povezava in koda QR.
     Oseba se registrira sama (prijavni zaslon → Imam aktivacijsko kodo). Koda velja 7 dni in samo enkrat.
     Čakajoča povabila so na vrhu seznama uporabnikov; klik odpre kodo QR in deljenje. Poteklo ostane še 30 dni:
     Podaljšaj mu da novih 7 dni, že poslana povezava spet velja. */
  var POVABILA = [];
  function smeVabiti() { return JE_LASTNIK() || !!(MOJPROFIL && MOJPROFIL.super_admin && MOJPROFIL.active !== false); }
  function povStranka(p) { return (p.vloga === 'stranka' && ORGIME[p.org_id]) || ''; }
  function povNaslov(p) { return p.opomba || povStranka(p) || 'Povabilo'; }
  function povVlogaNapis(p, brezNaslova) { var s = povStranka(p); return roleIme(p.vloga) + (s && !(brezNaslova && povNaslov(p) === s) ? ' · ' + s : '') + (p.rfid_dostop ? ' · RFID' : ''); }
  function povPoteklo(p) { return new Date(p.velja_do).getTime() <= Date.now(); }
  function povDan(p) { return datumcas(p.velja_do).split(',')[0]; }
  function povPovezava(k) { return location.origin + location.pathname + '?koda=' + k; }
  function povKartica(p) {
    var mimo = povPoteklo(p), stanje = (mimo ? 'Poteklo ' : 'Povabilo do ') + povDan(p);
    return '<div class="lcell u-pov"><button class="row has-tag" type="button" data-pov="' + escape_(p.id) + '" style="' + naslovnica(null, p.id) + '" aria-haspopup="dialog">' +
      '<span><span class="row-name"><span class="row-nm">' + escape_(povNaslov(p)) + '</span></span><br><span class="row-legal">' + escape_(kodaPrikaz(p.koda)) + '</span>' +
      '<span class="u-znacke">' + escape_(povVlogaNapis(p, true)) + '<span class="u-cak-tel' + (mimo ? ' u-mimo' : '') + '"> · ' + escape_(stanje.charAt(0).toLowerCase() + stanje.slice(1)) + '</span></span></span>' +
      '<span class="row-pct"></span><span class="num u-prijava u-cak' + (mimo ? ' u-mimo' : '') + '">' + escape_(stanje) + '</span><span class="chev" aria-hidden="true">›</span></button><div class="pov-vsebina"></div></div>';
  }
  function povVsebina(p) {
    var deli = !!navigator.share, mimo = povPoteklo(p), meta = '<p class="pov-meta">' + escape_(povVlogaNapis(p, true)) + ' · ' + (mimo ? 'poteklo ' : 'velja do ') + escape_(povDan(p)) + '</p>';
    if (mimo) return '<div class="pov-okno">' + meta + '<div class="u-acts pov-akc"><button type="button" class="ur-save" data-pov-podaljsaj>Podaljšaj</button><button type="button" class="danger" data-pov-preklici>Izbriši povabilo</button></div></div>';
    return '<div class="pov-okno"><div class="pov-qr">' + qrSvg(povPovezava(p.koda)) + '</div>' +
      '<button type="button" class="pov-koda" data-pov-koda title="Kopiraj kodo">' + escape_(kodaPrikaz(p.koda)) + '</button>' + meta +
      '<div class="u-acts pov-akc"><button type="button" class="ur-save" data-pov-deli>' + (deli ? 'Deli' : 'Kopiraj povezavo') + '</button>' +
      (deli ? '<button type="button" data-pov-kopiraj>Kopiraj povezavo</button>' : '') +
      '<button type="button" class="danger" data-pov-preklici>Prekliči povabilo</button></div></div>';
  }
  async function kopiraj(t, sporocilo) { try { await navigator.clipboard.writeText(t); toast(sporocilo); } catch (e) { toast('Kopiranje ni uspelo'); } }
  function povVezi(box, p) {
    var url = povPovezava(p.koda), q = function (s) { return box.querySelector(s); }, mimo = povPoteklo(p);
    if (q('[data-pov-podaljsaj]')) q('[data-pov-podaljsaj]').addEventListener('click', async function () {
      var b = this; b.disabled = true; b.classList.add('nalaga');
      var r = await sb.rpc('povabilo_podaljsaj', { p_id: p.id });
      b.disabled = false; b.classList.remove('nalaga');
      if (r.error) { toast(napakaBesedilo(r.error)); return; }
      p.velja_do = r.data; toast('Povabilo velja do ' + povDan(p)); logDodaj('Uporabniki', 'Povabilo podaljšano', povNaslov(p));
      if (box.isConnected) { box.innerHTML = povVsebina(p); povVezi(box, p); }
      loadUsers();
    });
    if (q('[data-pov-koda]')) q('[data-pov-koda]').addEventListener('click', function () { kopiraj(kodaPrikaz(p.koda), 'Koda kopirana'); });
    if (q('[data-pov-deli]')) q('[data-pov-deli]').addEventListener('click', function () {
      if (!navigator.share) { kopiraj(url, 'Povezava kopirana'); return; }
      navigator.share({ title: 'Povabilo v SmartClean', text: 'Povabilo v portal SmartClean' + (povStranka(p) ? ' · ' + povStranka(p) : '') + '\nKoda: ' + kodaPrikaz(p.koda), url: url }).catch(function () {});
    });
    if (q('[data-pov-kopiraj]')) q('[data-pov-kopiraj]').addEventListener('click', function () { kopiraj(url, 'Povezava kopirana'); });
    q('[data-pov-preklici]').addEventListener('click', async function () {
      var ok = await potrdiModal(mimo ? { naslov: 'Izbriši povabilo?', sporocilo: povNaslov(p), potrdi: 'Izbriši', nevarno: true }
        : { naslov: 'Prekliči povabilo?', sporocilo: 'Koda ' + kodaPrikaz(p.koda) + ' ne bo več veljala.', potrdi: 'Prekliči povabilo', preklici: 'Nazaj', nevarno: true });
      if (!ok) return;
      var r = await sb.rpc('povabilo_preklici', { p_id: p.id });
      if (r.error) { toast(napakaBesedilo(r.error)); return; }
      if (r.data !== false) logDodaj('Uporabniki', mimo ? 'Povabilo izbrisano' : 'Povabilo preklicano', povNaslov(p));
      toast(r.data === false ? 'Povabilo ni več aktivno' : mimo ? 'Povabilo je izbrisano' : 'Povabilo je preklicano'); if (_okno) oknoZapri(); loadUsers();
    });
  }
  function povOdpri(btn) {
    if (_okno) return;
    var p = POVABILA.filter(function (x) { return x.id === btn.dataset.pov; })[0]; if (!p) return;
    var box = btn.nextElementSibling; box.innerHTML = povVsebina(p); povVezi(box, p);
    oknoOdpri(btn, box, function () { return document.querySelector('#usersList .row[data-pov="' + String(p.id).replace(/"/g, '\\"') + '"]'); }, {
      ozko: true,
      glava: function () { var h = document.createElement('h3'); h.className = 'sec-h'; h.textContent = povNaslov(p); return h; },
      osvezi: function (k) { var b = k.nextElementSibling; if (b) { b.innerHTML = povVsebina(p); povVezi(b, p); } return b; },   // seznam se je osvežil: novo kartico napolni (ob osvežitvi drugega razdelka je vsebina še v oknu)
      obZaprtju: function () { document.querySelectorAll('#usersList .pov-vsebina').forEach(function (x) { x.innerHTML = ''; }); }
    });
  }
  // novo povabilo: vloga → (stranka | aplikacija RFID) → za koga → koda QR v istem oknu. Kdor je v evidenci ur,
  // se izbere: ob registraciji se račun poveže z njegovimi urami (92), sicer bi po prijavi videl prazen zaslon.
  async function povNovo(gumb) {
    if (_okno) return;
    var rz = {}; if (!await gumbBeri(gumb, async function () { rz = await sb.from('employees').select('id,ime').eq('active', true).is('profile_id', null).order('ime'); })) return;
    // kdor že ima odprto povabilo, je na seznamu povabil (tam se koda pokaže, podaljša ali prekliče)
    var box = document.createElement('div'), naslov = 'Novo povabilo', zap = (rz.data || []).filter(function (z) { return !POVABILA.some(function (p) { return p.zaposleni_id === z.id && !povPoteklo(p); }); });
    box.className = 'pov-vsebina';
    var vloge = (JE_LASTNIK() ? ['admin'] : []).concat(['osebje', 'zaposleni', 'stranka']);   // admina povabi le lastnik (80_varnost_povabil.sql)
    box.innerHTML = '<div class="ur-form pov-nov">' +
      '<label class="ur-f"><span>Vloga</span><select data-pov-vloga>' + vloge.map(function (v) { return '<option value="' + v + '"' + (v === 'stranka' ? ' selected' : '') + '>' + escape_(roleIme(v)) + '</option>'; }).join('') + '</select></label>' +
      '<label class="ur-f" data-pov-org-polje><span>Stranka</span><select data-pov-org><option value="">Izberi stranko</option>' + ORGSEZNAM.map(function (o) { return '<option value="' + escape_(o.id) + '">' + escape_(o.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="ur-f" data-pov-zap-polje><span>Za koga</span><select data-pov-zap><option value="">Izberi zaposlenega</option>' + zap.map(function (z) { return '<option value="' + escape_(z.id) + '">' + escape_(z.ime) + '</option>'; }).join('') + '<option value="-">Nekdo drug</option></select></label>' +
      '<label class="ur-f" data-pov-opomba-polje><span></span><input type="text" data-pov-opomba maxlength="80" autocomplete="off"></label>' +
      '<div class="ur-f" data-pov-rfid-polje hidden><span id="povRfidNaslov">Aplikacija RFID</span><button type="button" class="stikalo" role="switch" data-pov-rfid aria-checked="false" aria-labelledby="povRfidNaslov"></button></div>' +
      '<div class="u-acts obr-akc"><p class="u-sub ur-msg" data-msg role="status" aria-live="polite"></p><button type="button" data-preklici>Prekliči</button><button type="button" class="ur-save" data-ustvari>Ustvari povabilo</button></div></div>';
    var q = function (s) { return box.querySelector(s); }, zapS = q('[data-pov-zap]');
    var osvezi = function () {
      var v = q('[data-pov-vloga]').value, izbira = v !== 'stranka' && zap.length > 0;
      q('[data-pov-org-polje]').hidden = v !== 'stranka'; q('[data-pov-rfid-polje]').hidden = v !== 'zaposleni';
      q('[data-pov-zap-polje]').hidden = !izbira; q('[data-pov-opomba-polje]').hidden = izbira && zapS.value !== '-';
      q('[data-pov-opomba-polje] span').textContent = izbira ? 'Ime' : 'Za koga';
      napakaObr(q('[data-msg]'), '');   // napaka je veljala za polja prejšnje vloge
    };
    q('[data-pov-vloga]').addEventListener('change', osvezi); zapS.addEventListener('change', osvezi); osvezi();
    q('[data-pov-rfid]').addEventListener('click', function () { var on = this.getAttribute('aria-checked') !== 'true'; this.setAttribute('aria-checked', on); this.classList.toggle('on', on); });
    q('[data-preklici]').addEventListener('click', function () { oknoKoncaj(); });
    q('[data-ustvari]').addEventListener('click', async function () {
      var b = this, v = q('[data-pov-vloga]').value, org = q('[data-pov-org]').value, msg = q('[data-msg]'), izbira = v !== 'stranka' && zap.length > 0;
      if (v === 'stranka' && !org) { napakaObr(msg, 'Izberi stranko.', q('[data-pov-org]')); return; }
      if (izbira && !zapS.value) { napakaObr(msg, 'Izberi, za koga je povabilo.', zapS); return; }
      var oseba = izbira && zapS.value !== '-' ? zapS.value : null, rfid = v === 'zaposleni' && q('[data-pov-rfid]').getAttribute('aria-checked') === 'true';
      b.disabled = true; b.classList.add('nalaga'); napakaObr(msg, '');
      var r = await sb.rpc('povabilo_ustvari', { p_vloga: v, p_org: v === 'stranka' ? org : null, p_rfid: rfid, p_opomba: oseba ? null : q('[data-pov-opomba]').value.trim() || null, p_zaposleni: oseba });
      b.disabled = false; b.classList.remove('nalaga');
      if (r.error) { napakaObr(msg, napakaBesedilo(r.error)); return; }
      var p = { id: r.data.id, koda: r.data.koda, velja_do: r.data.velja_do, vloga: v, org_id: v === 'stranka' ? org : null, rfid_dostop: rfid, opomba: r.data.opomba || null };
      if (_okno && _okno.vsebina === box) _okno.varuj = null;   // ustvarjeno: zapiranje ne sprašuje več
      box.innerHTML = povVsebina(p); povVezi(box, p);
      naslov = povNaslov(p);   // tudi ob ponovnem izrisu glave (seznam se osveži)
      var h = _okno && _okno.glava && _okno.glava.querySelector('.sec-h'); if (h) h.textContent = naslov;
      logDodaj('Uporabniki', 'Povabilo', povVlogaNapis(p) + (p.opomba ? ' · ' + p.opomba : ''));
      loadUsers();
    });
    oknoOdpri(gumb, box, function () { return $('nuOdpri'); }, {
      ozko: true,
      glava: function () { var h = document.createElement('h3'); h.className = 'sec-h'; h.textContent = naslov; return h; },
      varuj: 'Ustvari povabilo?', obZaprtju: function () { box.innerHTML = ''; }
    });
  }
  { var _no = $('nuOdpri'); if (_no) _no.addEventListener('click', function () { povNovo(_no); }); }
  /* ══════════ KODA QR (povabila) ══════════
     Zlog (UTF-8), popravljanje napak M, različice 1–10 (do 213 bajtov), maska z najnižjo kaznijo.
     Po specifikaciji ISO/IEC 18004 (postopek kot v znani odprtokodni izvedbi Nayuki). Vrne matriko (true = temno). */
  function qrMatrika(besedilo) {
    var ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26], BLOKI = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
    var bajti = Array.from(new TextEncoder().encode(String(besedilo)));
    var surovi = function (v) { var r = (16 * v + 128) * v + 64; if (v >= 2) { var na = Math.floor(v / 7) + 2; r -= (25 * na - 10) * na - 55; if (v >= 7) r -= 36; } return r; };
    var podatkovni = function (v) { return Math.floor(surovi(v) / 8) - ECC[v] * BLOKI[v]; };
    var ver = 0;
    for (var v = 1; v <= 10; v++) if (4 + (v < 10 ? 8 : 16) + 8 * bajti.length <= podatkovni(v) * 8) { ver = v; break; }
    if (!ver) throw new Error('Predolgo za kodo QR.');
    // biti: način (zlog), dolžina, podatki, zaključek, polnila
    var bb = [], dodaj = function (val, n) { for (var i = n - 1; i >= 0; i--) bb.push((val >>> i) & 1); };
    dodaj(4, 4); dodaj(bajti.length, ver < 10 ? 8 : 16); bajti.forEach(function (b) { dodaj(b, 8); });
    var kap = podatkovni(ver) * 8;
    dodaj(0, Math.min(4, kap - bb.length)); dodaj(0, (8 - bb.length % 8) % 8);
    for (var p = 0xEC; bb.length < kap; p ^= 0xEC ^ 0x11) dodaj(p, 8);
    var cw = []; for (var i = 0; i < bb.length; i += 8) { var x = 0; for (var j = 0; j < 8; j++) x = (x << 1) | bb[i + j]; cw.push(x); }
    // Reed-Solomon v GF(256), polinom 0x11D
    var mnozi = function (a, b) { var z = 0; for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((b >>> i) & 1) * a; } return z; };
    var delitelj = function (st) { var r = []; for (var i = 0; i < st - 1; i++) r.push(0); r.push(1); var k = 1; for (i = 0; i < st; i++) { for (var j = 0; j < r.length; j++) { r[j] = mnozi(r[j], k); if (j + 1 < r.length) r[j] ^= r[j + 1]; } k = mnozi(k, 0x02); } return r; };
    var ostanek = function (pod, del) { var r = del.map(function () { return 0; }); pod.forEach(function (b) { var f = b ^ r.shift(); r.push(0); del.forEach(function (c, i) { r[i] ^= mnozi(c, f); }); }); return r; };
    var nb = BLOKI[ver], el = ECC[ver], vsi = Math.floor(surovi(ver) / 8), kratki = nb - vsi % nb, kd = Math.floor(vsi / nb), del = delitelj(el), bloki = [];
    for (var b = 0, k = 0; b < nb; b++) { var d = cw.slice(k, k + kd - el + (b < kratki ? 0 : 1)); k += d.length; var e = ostanek(d, del); if (b < kratki) d.push(0); bloki.push(d.concat(e)); }
    var vse = [];
    for (i = 0; i < bloki[0].length; i++) for (b = 0; b < nb; b++) if (i !== kd - el || b >= kratki) vse.push(bloki[b][i]);
    // vzorci
    var n = ver * 4 + 17, m = [], f = [];
    for (i = 0; i < n; i++) { m.push(new Array(n).fill(false)); f.push(new Array(n).fill(false)); }
    var postavi = function (x, y, t) { m[y][x] = t; f[y][x] = true; };
    for (i = 0; i < n; i++) { postavi(6, i, i % 2 === 0); postavi(i, 6, i % 2 === 0); }
    var iskalo = function (x, y) { for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) { var r = Math.max(Math.abs(dx), Math.abs(dy)), xx = x + dx, yy = y + dy; if (xx >= 0 && xx < n && yy >= 0 && yy < n) postavi(xx, yy, r !== 2 && r !== 4); } };
    iskalo(3, 3); iskalo(n - 4, 3); iskalo(3, n - 4);
    var por = []; if (ver > 1) { var na = Math.floor(ver / 7) + 2, korak = Math.ceil((ver * 4 + 4) / (na * 2 - 2)) * 2; por = [6]; for (var q = n - 7; por.length < na; q -= korak) por.splice(1, 0, q); }
    por.forEach(function (ax, ai) { por.forEach(function (ay, aj) { if ((ai === 0 && aj === 0) || (ai === 0 && aj === por.length - 1) || (ai === por.length - 1 && aj === 0)) return; for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) postavi(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }); });
    var oblika = function (maska) {
      var dat = (0 << 3) | maska, r = dat; for (var i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      var bit = ((dat << 10) | r) ^ 0x5412, g = function (i) { return ((bit >>> i) & 1) !== 0; };
      for (i = 0; i <= 5; i++) postavi(8, i, g(i));
      postavi(8, 7, g(6)); postavi(8, 8, g(7)); postavi(7, 8, g(8));
      for (i = 9; i < 15; i++) postavi(14 - i, 8, g(i));
      for (i = 0; i < 8; i++) postavi(n - 1 - i, 8, g(i));
      for (i = 8; i < 15; i++) postavi(8, n - 15 + i, g(i));
      postavi(8, n - 8, true);
    };
    oblika(0);
    if (ver >= 7) { var rv = ver; for (i = 0; i < 12; i++) rv = (rv << 1) ^ ((rv >>> 11) * 0x1F25); var vb = (ver << 12) | rv; for (i = 0; i < 18; i++) { var t = ((vb >>> i) & 1) !== 0, a = n - 11 + i % 3, c = Math.floor(i / 3); postavi(a, c, t); postavi(c, a, t); } }
    // podatki v cikcak (desno levo, gor dol)
    var bi = 0;
    for (var desno = n - 1; desno >= 1; desno -= 2) {
      if (desno === 6) desno = 5;
      for (var vv = 0; vv < n; vv++) for (j = 0; j < 2; j++) {
        var xx = desno - j, gor = ((desno + 1) & 2) === 0, yy = gor ? n - 1 - vv : vv;
        if (!f[yy][xx] && bi < vse.length * 8) { m[yy][xx] = ((vse[bi >>> 3] >>> (7 - (bi & 7))) & 1) !== 0; bi++; }
      }
    }
    var maske = [function (x, y) { return (x + y) % 2 === 0; }, function (x, y) { return y % 2 === 0; }, function (x) { return x % 3 === 0; }, function (x, y) { return (x + y) % 3 === 0; },
      function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; }, function (x, y) { return x * y % 2 + x * y % 3 === 0; },
      function (x, y) { return (x * y % 2 + x * y % 3) % 2 === 0; }, function (x, y) { return ((x + y) % 2 + x * y % 3) % 2 === 0; }];
    var maskiraj = function (k) { for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (!f[y][x] && maske[k](x, y)) m[y][x] = !m[y][x]; };
    var kazen = function () {
      var s = 0, temnih = 0, zgod, vrsta, barva, dolz, x, y;
      var stej = function (z) { var nn = z[1], jedro = nn > 0 && z[2] === nn && z[3] === nn * 3 && z[4] === nn && z[5] === nn; return (jedro && z[0] >= nn * 4 && z[6] >= nn ? 1 : 0) + (jedro && z[6] >= nn * 4 && z[0] >= nn ? 1 : 0); };
      var vpisi = function (d, z) { if (z[0] === 0) d += n; z.pop(); z.unshift(d); };
      var konec = function (b, d, z) { if (b) { vpisi(d, z); d = 0; } d += n; vpisi(d, z); return stej(z); };
      for (var smer = 0; smer < 2; smer++) for (var a = 0; a < n; a++) {
        barva = false; dolz = 0; zgod = [0, 0, 0, 0, 0, 0, 0];
        for (var b2 = 0; b2 < n; b2++) {
          var c = smer ? m[b2][a] : m[a][b2];
          if (c === barva) { dolz++; if (dolz === 5) s += 3; else if (dolz > 5) s++; }
          else { vpisi(dolz, zgod); if (!barva) s += stej(zgod) * 40; barva = c; dolz = 1; }
        }
        s += konec(barva, dolz, zgod) * 40;
      }
      for (y = 0; y < n - 1; y++) for (x = 0; x < n - 1; x++) { var c0 = m[y][x]; if (c0 === m[y][x + 1] && c0 === m[y + 1][x] && c0 === m[y + 1][x + 1]) s += 3; }
      for (y = 0; y < n; y++) for (x = 0; x < n; x++) if (m[y][x]) temnih++;
      var vseh = n * n; s += (Math.ceil(Math.abs(temnih * 20 - vseh * 10) / vseh) - 1) * 10;
      return s;
    };
    var naj = 0, najK = Infinity;
    for (k = 0; k < 8; k++) { maskiraj(k); oblika(k); var kz = kazen(); if (kz < najK) { najK = kz; naj = k; } maskiraj(k); }
    maskiraj(naj); oblika(naj);
    return m;
  }
  // SVG s tihim robom 4 modulov; ena pot (vrstice zaporednih modulov)
  function qrSvg(besedilo) {
    var m = qrMatrika(besedilo), n = m.length, d = '';
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (m[y][x]) { var z = x; while (x + 1 < n && m[y][x + 1]) x++; d += 'M' + (z + 4) + ' ' + (y + 4) + 'h' + (x - z + 1) + 'v1h-' + (x - z + 1) + 'z'; }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (n + 8) + ' ' + (n + 8) + '" shape-rendering="crispEdges" role="img" aria-label="Koda QR"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }

  /* ══════════ ZAPOMNJENI PROFILI (izbirnik prijave) ══════════ */
  function beriProfile() {
    try { var a = JSON.parse(localStorage.getItem('sc-profiles') || '[]'); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function shraniProfile(a) { try { localStorage.setItem('sc-profiles', JSON.stringify(a || [])); } catch (e) {} }
  function zapomniProfil(p) {
    if (!p || !p.email) return;
    var a = beriProfile();
    a = a.filter(function (x) { return (x.email || '').toLowerCase() !== (p.email || '').toLowerCase(); });
    var bio = false; try { bio = !!(p.uid && bioVklopljen(p.uid)); } catch (e) {}
    a.unshift({ email: p.email, name: p.name || p.email, avatar: p.avatar || '', uid: p.uid || '', bio: bio });
    if (a.length > 8) a = a.slice(0, 8);
    shraniProfile(a);
  }
  function pozabiProfil(email) {
    var a = beriProfile().filter(function (x) { return (x.email || '').toLowerCase() !== (email || '').toLowerCase(); });
    shraniProfile(a);
  }
  function ppAvatarHtml(p, cls) {
    if (p && p.avatar) return '<span class="' + cls + '" style="background-image:url(' + encodeURI(p.avatar).replace(/"/g, '%22') + ')"></span>';
    return '<span class="' + cls + ' av-ini" aria-hidden="true">' + escape_(zacetnice(p && (p.name || p.email))) + '</span>';   // privzeta profilna slika
  }
  function narisiIzbirnik() {
    var grid = $('ppGrid'); if (!grid) return;
    var prof = beriProfile();
    // znak biometrije na kartici: obraz (Face ID, Windows Hello) ali prstni odtis
    var BIO_IKONA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      ({ ios: 1, win: 1 }[bioNaprava()]
        ? '<path d="M4 8.5v-2A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2"/><path d="M9 9.5v1.2M15 9.5v1.2"/><path d="M12.2 9.5v3.6h-1"/><path d="M9.3 15.6a4 4 0 0 0 5.4 0"/>'
        : '<path d="M5.6 6.8A9.4 9.4 0 0 1 12 4.3a9.4 9.4 0 0 1 7.3 3.4"/><path d="M4.8 16.5c.3-1 .5-2 .5-3a6.7 6.7 0 0 1 12-4.1"/><path d="M18.7 12c.1.5.1 1 .1 1.5 0 2.2-.3 4.3-.8 6.2"/><path d="M7.5 19.5c.6-1.8 1-3.8 1-6a3.5 3.5 0 0 1 7 0c0 1.3-.1 2.6-.3 3.8"/><path d="M12 13.5c0 2.7-.3 5.2-1 7.5"/>') + '</svg>';
    // kartica z naslovnico kot drugod (siva z zrnom, vzorec po osebi): v njej profilna slika, pod njo ime
    var html = prof.map(function (p) {
      var imaBio = bioPodprt() && p.uid && bioVklopljen(p.uid);
      var badge = imaBio ? '<span class="pp-bio" title="' + bioIme() + '">' + BIO_IKONA + '</span>' : '';
      return '<div class="pp-tile-wrap">' +
        '<button type="button" class="pp-tile" data-email="' + escape_(p.email) + '">' +
        '<span class="pp-cov" style="' + naslovnica(null, p.uid || p.email) + '">' +
        ppAvatarHtml(p, 'pp-av') + badge + '<span class="pp-nm">' + escape_(p.name || p.email) + '</span></span></button>' +
        '<button type="button" class="pp-tile-x" data-forget="' + escape_(p.email) + '" aria-label="Odstrani profil" title="Odstrani profil">' + IKO_ZAPRI + '</button>' +
        '</div>';
    }).join('');
    html += '<button type="button" class="pp-tile pp-add" id="ppAdd"><span class="pp-cov" style="' + naslovnica(null, 'drug-uporabnik') + '">' +
      '<span class="pp-plus">' + IKO_T_PLUS + '</span><span class="pp-nm">Drug uporabnik</span></span></button>';
    grid.innerHTML = html;
    grid.querySelectorAll('.pp-tile[data-email]').forEach(function (b) {
      b.addEventListener('click', function () { izberiProfil(b.dataset.email); });
    });
    grid.querySelectorAll('.pp-tile-x').forEach(function (b) {
      b.addEventListener('click', async function (e) {
        e.stopPropagation();
        var pr = beriProfile().filter(function (x) { return x.email === b.dataset.forget; })[0];
        if (!await potrdiModal({ naslov: 'Odstrani profil?', sporocilo: (pr && pr.name) || b.dataset.forget, potrdi: 'Odstrani', nevarno: true })) return;
        pozabiProfil(b.dataset.forget);
        if (beriProfile().length) narisiIzbirnik(); else pokaziPrijavo('');
      });
    });
    var add = $('ppAdd');
    if (add) add.addEventListener('click', function () { pokaziPrijavo(''); });
    // Stalni gumb pod karticami: »Prijava z geslom« — vedno na voljo (če biometrija ne dela ali je nočeš).
    var pk = $('profilePicker');
    if (pk) {
      var lp = $('ppLoginPass');
      if (!lp) {
        lp = document.createElement('button');
        lp.id = 'ppLoginPass'; lp.type = 'button'; lp.className = 'pp-loginpass';
        lp.textContent = 'Prijava z geslom';
        if (grid.parentNode) grid.parentNode.insertBefore(lp, grid.nextSibling);
        lp.addEventListener('click', function () { var z = beriProfile()[0]; pokaziPrijavo(z ? z.email : ''); });   // zadnji uporabljen profil
      }
      lp.classList.remove('hidden');
    }
  }
  function jeOmreznaNapaka(e) {
    var t = String((e && (e.name + ' ' + e.message)) || e || '');
    return (navigator.onLine === false) || !!(e && e.code === 'TIMEOUT') || /fetch|network|retryable|load failed|timeout|timed out/i.test(t);
  }
  function zagonSporocilo() {
    if (ZAGON_NAPAKA && ZAGON_NAPAKA.izklopljen) return 'Ta račun je izklopljen.';
    if (ZAGON_NAPAKA && ZAGON_NAPAKA.zacasna) return 'Portal se trenutno ne odziva. Poskusite znova čez nekaj minut.';
    if (jeOmreznaNapaka(ZAGON_NAPAKA)) return 'Ni povezave s strežnikom. Preverite, ali ima ta naprava internet (ne samo WiFi tiskalnika), nato se prijavite znova.';
    return 'Prijava na tej napravi je potekla ali je bila preklicana. Prijavite se znova.';
  }
  function pokaziIzbirnik() {
    narisiIzbirnik();
    // Sveže stanje: počisti sporočilo (stari, neuporabljeni gumb skrij, če obstaja v HTML).
    var _pp = $('ppPass'); if (_pp) _pp.classList.add('hidden');
    var _pm = $('ppMsg'); if (_pm) { _pm.className = 'msg'; _pm.textContent = ''; }
    $('profilePicker').classList.remove('hidden');
    $('authBox').classList.add('hidden');
  }
  function pokaziPrijavo(email, sporocilo) {
    if (REG_IMA) regZapomni(false);   // odločitev za prijavo zaključi začeto registracijo
    $('profilePicker').classList.add('hidden');
    $('authBox').classList.remove('hidden');
    showAuthPane('loginForm');
    if ($('email')) $('email').value = email || '';
    var prof = email && beriProfile().filter(function (x) { return (x.email || '').toLowerCase() === email.toLowerCase(); })[0], izb = $('ppIzbran');
    if (izb) { $('authBox').classList.toggle('za-profil', !!prof); izb.innerHTML = prof ? ppAvatarHtml(prof, 'pp-av') + '<span>' + escape_(prof.name || prof.email) + '</span>' : ''; }
    var back = $('backToPickerBtn');
    if (back) back.style.display = beriProfile().length ? '' : 'none';
    authMsg(sporocilo || '');
    setTimeout(function () { try { (email ? $('password') : $('email')).focus(); } catch (e) {} }, 40);
  }
  async function izberiProfil(email) {
    var p = beriProfile().filter(function (x) { return (x.email || '').toLowerCase() === (email || '').toLowerCase(); })[0];
    var seja = null;
    try { var s = await sb.auth.getSession(); seja = s && s.data && s.data.session; } catch (e) {}
    var sejaTaUporabnik = seja && seja.user && (seja.user.email || '').toLowerCase() === (email || '').toLowerCase();
    // 1) Face ID OMOGOČEN za ta profil → VEDNO zahtevaj Face ID; ob neuspehu geslo.
    //    NIKOLI tihega vstopa (varnost). Face ID se sam NE izklopi (ne poteče) —
    //    izklopi se le ročno v Nastavitvah (»Odstrani s te naprave«).
    if (p && p.uid && bioPodprt() && bioVklopljen(p.uid)) {
      // stanje v sami kartici: nič se ne premakne in nič ne pade pod rob zaslona
      var kart = [].filter.call(document.querySelectorAll('#ppGrid .pp-tile[data-email]'), function (b) { return b.dataset.email === email; })[0];
      var nm = kart && kart.querySelector('.pp-nm'), ime = nm ? nm.textContent : '';
      var odklep = function (da) { if (!kart) return; kart.classList.toggle('odklepam', da); if (da) nm.innerHTML = '<span class="bio-pulse"></span>Odkleni ' + bioZ() + ' …'; else nm.textContent = ime; };
      odklep(true);
      try {
        var ok = await bioOdkleni(p.uid, email);
        if (!ok) { odklep(false); pokaziPrijavo(email); return; }
        // Seja JE vzpostavljena (verifyOtp). Če izris aplikacije spodleti (prehodno),
        // NE vračaj na prijavo — seja je veljavna → osveži, obnovitev seje jo pobere.
        try { if (await start() === false) pokaziPrijavo(email, zagonSporocilo()); }
        catch (se) { try { console.warn('[bio] start() po uspešni prijavi ni uspel:', se); } catch (_) {} location.reload(); }
        return;
      } catch (e) {
        try { console.warn('[bio] prijava z biometrijo ni uspela:', (e && (e.name + ': ' + e.message)) || e); } catch (_) {}
        var preklic = /NotAllowed|AbortError|abort|timed|timeout|cancel/i.test(((e && e.name) || '') + ' ' + ((e && e.message) || ''));
        // ključ je bil odstranjen (na drugi napravi ali z računom): ta naprava ga ne ponuja več
        if (/ni znan/i.test((e && e.message) || '')) { bioOznaci(p.uid, false); odklep(false); pokaziPrijavo(email); return; }
        // Preklic → tiho nazaj na izbirnik (spodaj je stalni gumb »Prijava z geslom«).
        // Prava napaka → naravnost na vpis gesla, prijazno.
        odklep(false);
        if (!preklic) pokaziPrijavo(email, 'Poskusite znova ali vpišite geslo.');
        return;
      }
    }
    // 2) Brez Face ID: VEDNO zahtevaj geslo (nič tihega vstopa, tudi če je seja še živa) —
    //    prijavni zaslon je varnostna vrata. (Ko oseba vklopi biometrijo, je to Touch ID.)
    pokaziPrijavo(email);
  }

  /* ══════════ FACE ID / PRSTNI ODTIS (WebAuthn) ══════════ */
  // Ime biometrije, kot ga uporablja naprava (na Androidu ni Face ID, na Macu je Touch ID …)
  function bioNaprava() {
    var ua = navigator.userAgent || '', pl = navigator.platform || '';
    if (/iPhone|iPad|iPod/.test(ua) || (pl === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/.test(ua)) return 'android';
    if (/Mac/.test(pl)) return 'mac';
    if (/Win/.test(pl)) return 'win';
    return '';
  }
  function bioZ() { return { ios: 's Face ID', android: 's prstnim odtisom', mac: 's Touch ID', win: 'z Windows Hello' }[bioNaprava()] || 's prstnim odtisom ali obrazom'; }
  function bioIme() { return { ios: 'Face ID', android: 'Prstni odtis', mac: 'Touch ID', win: 'Windows Hello' }[bioNaprava()] || 'Prstni odtis'; }
  document.querySelectorAll('[data-bio-naslov]').forEach(function (h) { h.textContent = 'Prijava ' + bioZ(); });
  function bioPodprt() {
    try { return !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create); }
    catch (e) { return false; }
  }
  function b64u(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function odB64u(str) {
    str = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    var bin = atob(str), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b.buffer;
  }
  /* Vpis (credId) je LOČEN od žetona. Za vsakega uporabnika hranimo NJEGOV žeton,
     da na skupni napravi z več uporabniki biometrija obnovi PRAVEGA uporabnika. */
  /* ── STREŽNIŠKI WebAuthn (kot velika podjetja) ──────────────────────────
     Javni ključi so v bazi; podpis preveri Edge Function »webauthn«. Odjemalec
     ne hrani žetonov ne referenc — le majhno UI zastavico »bio vklopljen«.   */
  function bioVklopljen(uid) { try { return !!(uid && localStorage.getItem('sc-bioon-' + uid)); } catch (e) { return false; } }
  // vrednost = id ključa te naprave ('1': vklopljeno v starejši različici, id-ja še ne poznamo)
  function bioOznaci(uid, on) { try { if (on) localStorage.setItem('sc-bioon-' + uid, typeof on === 'string' ? on : (bioKljuc(uid) || '1')); else localStorage.removeItem('sc-bioon-' + uid); } catch (e) {} }
  function bioKljuc(uid) { try { var v = localStorage.getItem('sc-bioon-' + uid) || ''; return v === '1' ? '' : v; } catch (e) { return ''; } }
  /* Vse napake pretvori v PRIJAZNO slovensko besedilo — nikoli surovih/tehničnih. */
  function _bioNapaka(e) {
    var n = ((e && e.name) || '') + ' ' + ((e && e.message) || '');
    if (/NotAllowed|AbortError|abort|timed|timeout|cancel/i.test(n)) return 'Preklicano';
    if (/InvalidState|already registered/i.test(n)) return 'Že omogočeno';
    if (/NotSupported|not support|SecurityError/i.test(n)) return 'Ta naprava ne podpira biometrije';
    if (/network|Failed to fetch|fetch|Load failed|omrežj/i.test(n)) return 'Ni povezave z internetom';
    return 'Ni uspelo';
  }
  async function _fnWebauthn(body) {
    var r = await sb.functions.invoke('webauthn', { body: body });
    if (r.error) { var msg = r.error.message || 'Napaka strežnika.'; try { if (r.error.context && r.error.context.json) { var j = await r.error.context.json(); if (j && j.error) msg = j.error; } } catch (e) {} throw new Error(msg); }
    if (r.data && r.data.error) throw new Error(r.data.error);
    return r.data;
  }
  /* WebAuthn kodiranje BREZ zunanje knjižnice (base64url ⇄ ArrayBuffer) — brez CSP težav. */
  function _waReg2native(o) {
    return { publicKey: {
      challenge: odB64u(o.challenge),
      rp: o.rp,
      user: { id: odB64u(o.user.id), name: o.user.name, displayName: o.user.displayName },
      pubKeyCredParams: o.pubKeyCredParams,
      timeout: o.timeout, attestation: o.attestation,
      authenticatorSelection: o.authenticatorSelection,
      excludeCredentials: (o.excludeCredentials || []).map(function (c) { return { id: odB64u(c.id), type: c.type, transports: c.transports }; })
    } };
  }
  function _waAuth2native(o) {
    return { publicKey: {
      challenge: odB64u(o.challenge),
      timeout: o.timeout, rpId: o.rpId, userVerification: o.userVerification,
      allowCredentials: (o.allowCredentials || []).map(function (c) { return { id: odB64u(c.id), type: c.type, transports: c.transports }; })
    } };
  }
  function _waRegJSON(cred) {
    var r = cred.response;
    return { id: cred.id, rawId: b64u(cred.rawId), type: cred.type,
      response: { clientDataJSON: b64u(r.clientDataJSON), attestationObject: b64u(r.attestationObject), transports: (r.getTransports && r.getTransports()) || [] },
      clientExtensionResults: (cred.getClientExtensionResults && cred.getClientExtensionResults()) || {},
      authenticatorAttachment: cred.authenticatorAttachment || undefined };
  }
  function _waAuthJSON(cred) {
    var r = cred.response;
    return { id: cred.id, rawId: b64u(cred.rawId), type: cred.type,
      response: { clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData), signature: b64u(r.signature), userHandle: r.userHandle ? b64u(r.userHandle) : null },
      clientExtensionResults: (cred.getClientExtensionResults && cred.getClientExtensionResults()) || {},
      authenticatorAttachment: cred.authenticatorAttachment || undefined };
  }
  // Omogoči biometrijo: registriraj passkey na STREŽNIKU (oseba je prijavljena z geslom).
  async function bioOmogoci() {
    if (!bioPodprt()) throw new Error('Ta naprava ne podpira prijave ' + bioZ() + '.');
    var sres = await sb.auth.getSession();
    var session = sres && sres.data && sres.data.session;
    if (!session) throw new Error('Seja je potekla.');
    var beg = await _fnWebauthn({ mode: 'reg-begin' });
    var cred;
    try { cred = await navigator.credentials.create(_waReg2native(beg.options)); }
    catch (e) {
      // Passkey za tega uporabnika že obstaja (na tej/sinhronizirani napravi) → biometrija je že vklopljena.
      if (e && (e.name === 'InvalidStateError' || /already registered/i.test(e.message || ''))) {
        var znani = (beg.options && beg.options.excludeCredentials) || [];
        bioOznaci(session.user.id, znani.length === 1 && znani[0].id ? znani[0].id : true);   // en sam ključ računa = ta; »Odstrani s te naprave« potem odstrani samo njega
        zapomniProfil({ email: JAZMAIL, name: JAZIME, avatar: (MOJPROFIL && MOJPROFIL.avatar_url) || '', uid: session.user.id });
        return 'ze';
      }
      throw e;
    }
    var kon = await _fnWebauthn({ mode: 'reg-finish', handle: beg.handle, response: _waRegJSON(cred), label: (navigator.userAgent || '').slice(0, 80) });
    bioOznaci(session.user.id, (kon && kon.id) || cred.id || true);
    zapomniProfil({ email: JAZMAIL, name: JAZIME, avatar: (MOJPROFIL && MOJPROFIL.avatar_url) || '', uid: session.user.id });
    return 'nov';
  }
  // Prijava z biometrijo: strežnik preveri podpis in izda sejo (magiclink token_hash).
  // Vrne true ob uspehu; sejo vzpostavi verifyOtp. Ob prekinitvi/napaki vrže napako.
  async function bioOdkleni(uid, email) {
    var beg = await _fnWebauthn({ mode: 'auth-begin', email: email || '' });
    var cred = await navigator.credentials.get(_waAuth2native(beg.options));
    var fin = await _fnWebauthn({ mode: 'auth-finish', handle: beg.handle, response: _waAuthJSON(cred) });
    if (!fin || !fin.token_hash) throw new Error('Prijava ni uspela.');
    var vo = await sb.auth.verifyOtp({ type: 'magiclink', token_hash: fin.token_hash });
    if (vo.error || !vo.data || !vo.data.session) throw new Error((vo.error && vo.error.message) || 'Seje ni bilo mogoče vzpostaviti.');
    if (cred.id) bioOznaci(vo.data.session.user.id, cred.id);
    return true;
  }
  // Odstrani ključ te naprave (naprava, vklopljena v starejši različici, id-ja ne pozna: vsi ključi računa).
  async function bioOdstrani() {
    await _fnWebauthn({ mode: 'odstrani', id: bioKljuc(JAZ) || undefined });
    bioOznaci(JAZ, false);
  }
  // Panel v »Moj račun«.
  async function napolniBio() {
    var panel = $('bioPanel'); if (!panel) return;
    if (!bioPodprt()) { panel.classList.add('hidden'); return; }
    panel.classList.remove('hidden');
    function prikazi(ima) {
      var on = $('bioOn'), off = $('bioOff');
      if (on) on.classList.toggle('hidden', ima);
      if (off) off.classList.toggle('hidden', !ima);
    }
    prikazi(bioVklopljen(JAZ));                 // takoj (lokalni namig)
    var m = $('bioMsg'); if (m) { m.className = 'msg'; m.textContent = ''; }
    // ključ je bil lahko medtem odstranjen drugje
    if (!bioVklopljen(JAZ)) return;
    try { var st = await _fnWebauthn({ mode: 'stanje', id: bioKljuc(JAZ) || undefined }); if (st && st.ok && !st.ta) { bioOznaci(JAZ, false); prikazi(false); } } catch (e) {}
  }
  { var _bon = $('bioOn'); if (_bon) _bon.addEventListener('click', async function () {
    var m = $('bioMsg'); this.disabled = true; var t = this.textContent; this.innerHTML = '<span class="bio-pulse"></span>Potrjevanje …';
    try { await bioOmogoci(); await napolniBio(); if (m) { m.className = 'msg ok show'; m.textContent = 'Vklopljeno na tej napravi'; } }
    catch (e) { if (m) { m.className = 'msg bad show'; m.textContent = _bioNapaka(e); } }
    this.disabled = false; this.textContent = t;
  }); }
  { var _bof = $('bioOff'); if (_bof) _bof.addEventListener('click', async function () {
    var m = $('bioMsg'); this.disabled = true; var t = this.textContent; this.textContent = 'Odstranjujem …';
    var spr = '', nap = '';
    try { await bioOdstrani(); spr = 'Odstranjeno s te naprave'; } catch (e) { nap = _bioNapaka(e); }
    this.disabled = false; this.textContent = t;
    zapomniProfil({ email: JAZMAIL, name: JAZIME, avatar: (MOJPROFIL && MOJPROFIL.avatar_url) || '', uid: JAZ });
    await napolniBio();
    if (m) { m.className = 'msg show ' + (nap ? 'bad' : 'ok'); m.textContent = nap || spr; }
  }); }

  /* ══════════ ADMIN — vloge in pravice (samo lastnik) ══════════ */
  var _ADMIN_OSNUTEK = null;   // delovna kopija konfiguracije
  function adminOsnutek() {
    if (_ADMIN_OSNUTEK) return _ADMIN_OSNUTEK;
    var o = { imena: {}, perm: {} };
    ADMIN_VLOGE.forEach(function (v) {
      o.imena[v] = roleIme(v);
      o.perm[v] = {};
      ADMIN_RAZDELKI.forEach(function (s) {
        var b = (ROLE_CFG && ROLE_CFG.perm && ROLE_CFG.perm[v] && ROLE_CFG.perm[v][s[0]]) || (ADMIN_PRIVZ[v] && ADMIN_PRIVZ[v][s[0]]) || _perm(0, 0, 0, 0);
        o.perm[v][s[0]] = _perm(b.r, b.w, b.x, b.d);
      });
    });
    _ADMIN_OSNUTEK = o; return o;
  }
  var _adminVloga = 'osebje';
  var _PRAV_DOK = [['r', 'Branje'], ['w', 'Nalaganje'], ['x', 'Brisanje'], ['d', 'Prenos']];
  function adminPanelHtml(o) {
    var v = _adminVloga;
    var jeSuper = (v === 'super');
    var h = '<div class="panel adm-role">' +
      '<label class="ur-f adm-role-h"><span>Ime vloge</span><input type="text" class="adm-ime" value="' + escape_(o.imena[v]) + '" maxlength="40"></label>' +
      '<div class="adm-list">';
    // vsaka pravica je stikalo; pri Dokumentih so pod branjem še tri
    var vr = function (ime, s, p, pod) {
      return '<div class="adm-item' + (pod ? ' adm-pod' : '') + '"><span class="adm-sec">' + escape_(ime) + '</span><label class="adm-chk"><input type="checkbox" role="switch" aria-label="' + escape_((pod ? 'Dokumenti: ' : '') + ime) + '" data-s="' + s + '" data-p="' + p + '"' +
        (o.perm[v][s][p] ? ' checked' : '') + (jeSuper ? ' disabled' : '') + '><span></span></label></div>';
    };
    ADMIN_RAZDELKI.forEach(function (s) {
      if (vlogaMozno(v, s[0])) h += vr(s[1], s[0], 'r') + (s[0] === 'dokumenti' ? _PRAV_DOK.slice(1).map(function (p) { return vr(p[1], 'dokumenti', p[0], true); }).join('') : '');
    });
    return h + '</div></div>';
  }
  function adminRisiPanel() {
    var host = $('adminRolePanel'); if (!host) return;
    var o = adminOsnutek();
    host.innerHTML = adminPanelHtml(o);
    var inp = host.querySelector('.adm-ime'); if (inp) inp.addEventListener('input', function () { adminSpremenjeno(true); o.imena[_adminVloga] = inp.value; var t = document.querySelector('#adminTabs [data-av="' + _adminVloga + '"]'); if (t) t.textContent = inp.value || _adminVloga; });
    host.querySelectorAll('input[type="checkbox"][data-s]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var pr = o.perm[_adminVloga][cb.dataset.s]; pr[cb.dataset.p] = cb.checked;
        // Dokumenti: brez branja ni nalaganja, brisanja in prenosa; vsaka od teh treh vklopi branje
        if (cb.dataset.s === 'dokumenti') { if (cb.dataset.p === 'r' && !cb.checked) pr.w = pr.x = pr.d = false; else if (cb.checked) pr.r = true;
          host.querySelectorAll('input[data-s="dokumenti"]').forEach(function (x) { x.checked = !!pr[x.dataset.p]; }); }
        adminSpremenjeno(true);
      });
    });
  }
  var _adminSpr = false;   // neshranjene spremembe: osnutek preživi odhod v drug razdelek, gumb je vklopljen le, ko je kaj shraniti
  var _adminDela = false;
  function adminSpremenjeno(d) { _adminSpr = d; var b = $('adminShrani'); if (b) b.disabled = !d || _adminDela; }
  function risiAdmin() {
    if (!JE_LASTNIK()) return;
    $('adminList').innerHTML = '<div id="adminBody"></div>';
    adminRisiPravice();
  }
  function adminRisiPravice() {
    var body = $('adminBody'); if (!body) return;
    if (!_adminSpr) _ADMIN_OSNUTEK = null;
    var o = adminOsnutek();
    if (ADMIN_VLOGE.indexOf(_adminVloga) < 0) _adminVloga = 'osebje';
    var tabs = '<div class="pris-tabs adm-tabs" id="adminTabs">' + ADMIN_VLOGE.map(function (v) { return '<button type="button" class="pris-tab' + (v === _adminVloga ? ' on' : '') + '" data-av="' + v + '">' + escape_(o.imena[v]) + '</button>'; }).join('') + '</div>' +
      '<label class="ur-f adm-izb"><span>Vloga</span><select id="adminVloga">' + ADMIN_VLOGE.map(function (v) { return '<option value="' + v + '"' + (v === _adminVloga ? ' selected' : '') + '>' + escape_(o.imena[v]) + '</option>'; }).join('') + '</select></label>';
    body.innerHTML = '' +
      '<div class="adm-top">' + tabs + '</div><div id="adminRolePanel"></div>' +
      '<div class="adm-save"><div class="msg" id="adminMsg" role="status"></div><button type="button" class="btn btn-narrow" id="adminShrani">Shrani pravice</button></div>';
    var menjaj = function (v) { _adminVloga = v; body.querySelectorAll('#adminTabs [data-av]').forEach(function (x) { x.classList.toggle('on', x.dataset.av === v); }); gumbStanje(body); $('adminVloga').value = v; adminRisiPanel(); }; gumbStanje(body);
    body.querySelectorAll('#adminTabs [data-av]').forEach(function (b) { b.addEventListener('click', function () { menjaj(b.dataset.av); }); });
    $('adminVloga').addEventListener('change', function () { if (this.value !== _adminVloga) menjaj(this.value); });
    adminRisiPanel();
    var sb2 = $('adminShrani'); if (sb2) sb2.addEventListener('click', adminShrani); adminSpremenjeno(_adminSpr);
  }
  // Dnevnik sprememb: po dnevih; v vrstici ura, razdelek, kaj se je spremenilo in kdo
  var _ADMIN_LOG = null;
  async function risiDnevnik() {
    var host = $('adminLogList'), il = $('adminLogIsci'); if (!host || !JE_LASTNIK()) return;
    if (!il._vezan) { il._vezan = true; il.addEventListener('input', dnevnikIzpisi); }
    pokaziNalaganje(host);
    var meja = new Date(Date.now() - 183 * 24 * 3600 * 1000).toISOString();
    var r;
    try { r = await vseVrstice(function (a, b) { return sb.from('audit_log').select('id,kdo_ime,razdelek,akcija,opis,created_at').gte('created_at', meja).order('created_at', { ascending: false }).order('id').range(a, b); }); } catch (e) { r = { error: e }; }
    if (r && r.error) { if (!_ADMIN_LOG) napakaZnova(host, r.error, risiDnevnik); return; }
    _ADMIN_LOG = r.data || [];
    dnevnikIzpisi();
  }
  var LOG_KOS = 300, _logKaze = LOG_KOS;
  function dnevnikIzpisi(vec) {
    var host = $('adminLogList'); if (!host || !_ADMIN_LOG) return;
    var q = iskBesede($('adminLogIsci').value), dan = '', sk = '';
    $('sec-dnevnik').classList.toggle('brez-podatkov', !_ADMIN_LOG.length);
    var vrstice = _ADMIN_LOG.filter(function (l) { return !q.length || iskUjema(q, (l.kdo_ime || '') + ' ' + (l.razdelek || '') + ' ' + (l.akcija || '') + ' ' + (l.opis || '')); });
    if (vec !== true) _logKaze = LOG_KOS;
    var ostane = vrstice.length - _logKaze;
    vrstice.slice(0, _logKaze).forEach(function (l) {
      var d = isoLokalno(slo(l.created_at));
      if (d !== dan) { sk += (dan ? '</div>' : '') + '<h3 class="log-dan">' + escape_(danNaslov(d)) + '</h3><div class="log-list">'; dan = d; }
      sk += '<div class="log-row"><span class="log-ura">' + uraMin(l.created_at) + '</span><span class="log-raz">' + escape_(l.razdelek || '') + '</span>' +
        '<span class="log-op">' + (l.akcija ? '<b>' + escape_(l.akcija) + '</b>' + (l.opis ? ' · ' : '') : '') + escape_(vezano(l.opis)) + '</span>' +
        '<span class="log-kdo">' + escape_(l.kdo_ime || 'Osebje') + '</span></div>';
    });
    host.innerHTML = sk ? sk + '</div>' + (ostane > 0 ? '<p class="arh-kos-pov"><button type="button" class="link-btn" data-logvec>Starejši zapisi</button></p>' : '') : '<div class="empty"><h3>' + (q.length ? 'Ni zadetkov' : 'Ni zapisov') + '</h3></div>';
    host.dataset.loaded = '1';
    var lv = host.querySelector('[data-logvec]'); if (lv) lv.addEventListener('click', function () { _logKaze += LOG_KOS; dnevnikIzpisi(true); });
  }
  // Za dnevnik: po ena vrstica na vlogo (»Osebje: + Fakture, − Gorivo«)
  function adminRazlike(o) {
    return ADMIN_VLOGE.map(function (v) {
      var plus = [], minus = [], ime = roleIme(v);
      ADMIN_RAZDELKI.forEach(function (s) {
        [['r', ''], ['w', ' (urejanje)'], ['x', ' (brisanje)'], ['d', ' (prenos)']].forEach(function (k, i) {
          if (i && s[0] !== 'dokumenti') return;
          var prej = !!(v === 'super' || rolePerm(v, s[0], k[0])), zdaj = !!o.perm[v][s[0]][k[0]];
          if (prej !== zdaj) (zdaj ? plus : minus).push(s[1] + k[1]);
        });
      });
      var kaj = (o.imena[v] !== ime ? ['ime »' + o.imena[v] + '«'] : []).concat(plus.map(function (x) { return '+ ' + x; }), minus.map(function (x) { return '− ' + x; }));
      return v !== 'super' && kaj.length ? ime + ': ' + kaj.join(', ') : '';
    }).filter(Boolean);
  }
  async function adminShrani() {
    var btn = $('adminShrani'), m = $('adminMsg');
    var o = adminOsnutek();
    // varovalo: super admin ima vedno polne pravice
    ADMIN_RAZDELKI.forEach(function (s) { if (s[0] !== 'katalog') { o.perm.super[s[0]] = _perm(1, 1, 1, 1); } });
    // Pri razdelkih razen Dokumentov velja samo »vpogled« (r) — ostalo poravnamo z r.
    ADMIN_VLOGE.forEach(function (v) {
      ADMIN_RAZDELKI.forEach(function (s) { if (s[0] !== 'dokumenti') { var r = !!o.perm[v][s[0]].r; o.perm[v][s[0]] = _perm(r, r, r, r); } });
      if (!o.imena[v] || !o.imena[v].trim()) o.imena[v] = ADMIN_IMENA_PRIVZ[v]; else o.imena[v] = o.imena[v].trim();
    });
    var spr = adminRazlike(o);
    var poslano = JSON.stringify(o), t = btn.textContent; _adminDela = btn.disabled = true; btn.textContent = 'Shranjujem …';
    var up = await sb.from('app_config').upsert({ kljuc: 'role_config', vrednost: poslano }, { onConflict: 'kljuc' });
    _adminDela = btn.disabled = false; btn.textContent = t;
    if (up && up.error) { m.className = 'msg bad show'; m.textContent = napakaKratko(up.error); return false; }
    spr.forEach(function (x) { logDodaj('Vloge', 'Pravice', x); });
    ROLE_CFG = JSON.parse(poslano);
    m.className = 'msg'; m.textContent = ''; adminSpremenjeno(JSON.stringify(o) !== poslano); toast('Pravice so shranjene');   // kar je preklopljeno med shranjevanjem, še ni shranjeno
    try { meni(); } catch (e) {}
    return true;
  }

  /* ══════════ OBVESTILA (konzola) ══════════ */
  // prebrano velja za osebo, ne za napravo (skupna tablica, več računov); 'sc-obv-seen' je skupni seznam starejših različic
  function obvVerjeni() { try { var a = JSON.parse(localStorage.getItem('sc-obv-seen-' + JAZ) || localStorage.getItem('sc-obv-seen') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function obvOznaciVerjeno(id) { try { var a = obvVerjeni(); if (a.indexOf(id) < 0) { a.push(id); if (a.length > 200) a = a.slice(-200); localStorage.setItem('sc-obv-seen-' + JAZ, JSON.stringify(a)); } } catch (e) {} }
  function obvZaMene(o) { return o.prejemnik ? o.prejemnik === JAZ : (o.komu === 'stranke') === (!OSEBJE && !JE_ZAPOSLENI()) && !(new Date(o.created_at) < JAZOD - 6048e5); }   // skupno obvestilo, staro že ob odprtju računa (več kot teden), ni zanj
  // Naloži aktualna obvestila zame (za toaste, zvonec in seznam »za nazaj«).
  async function naloziMojaObvestila() {
    if (!sb) return [];
    var r = await sb.from('obvestila').select('id,naslov,sporocilo,created_at,prejemnik,tip,komu').eq('aktivno', true).order('created_at', { ascending: false }).limit(50);
    if (!r || r.error || !r.data) return [];
    return r.data.filter(obvZaMene);
  }
  // Prikaži eno obvestilo v pravi obliki: pojavno okno (modal) ali toast v kotu.
  function obvPrikazi(o) { if (o && o.tip === 'modal') narisiModalObvestilo(o); else narisiToast(o); }
  // Prikaži neprebrana aktivna obvestila (vsem ali meni osebno). Starejša od 14 dni čakajo le v zvoncu: na novi napravi bi se sicer odprla vsa naenkrat.
  async function pokaziObvestila() {
    if (!sb) return;
    var list = await naloziMojaObvestila();
    var vid = obvVerjeni();
    list.filter(function (o) { return vid.indexOf(o.id) < 0 && Date.now() - new Date(o.created_at) < 12096e5; }).reverse().forEach(obvPrikazi);
    osveziNotifZnak(list);
  }
  // Pika na zvoncu, če je kaj neprebranega.
  function osveziNotifZnak(list) {
    var dot = $('notifDot'); if (!dot) return;
    var vid = obvVerjeni();
    var neprebrano = (list || []).some(function (o) { return vid.indexOf(o.id) < 0; });
    dot.hidden = !neprebrano;
  }
  // Zvonec: seznam obvestil »za nazaj«.
  function notifOdprt(da) { $('notifPanel').classList.toggle('hidden', !da); $('notifBtn').setAttribute('aria-expanded', da ? 'true' : 'false'); }
  async function odpriNotif() {
    var panel = $('notifPanel'), lst = $('notifList'); if (!panel || !lst) return;
    if (!panel.classList.contains('hidden')) { notifOdprt(false); return; }
    notifOdprt(true);
    lst.innerHTML = '<div class="notif-empty">Nalagam …</div>';
    var list = await naloziMojaObvestila();
    if (!list.length) { lst.innerHTML = '<div class="notif-empty">Ni obvestil</div>'; }
    else {
      lst.innerHTML = list.map(function (o) {
        var dat = datumcas(o.created_at);
        return '<div class="notif-item">' + (o.naslov ? '<div class="notif-nas">' + escape_(o.naslov) + '</div>' : '') +
          '<div class="notif-txt">' + escape_(o.sporocilo || '') + '</div><div class="notif-dat">' + escape_(dat) + '</div></div>';
      }).join('');
    }
    // ob odprtju označimo vse kot prebrano → pika izgine
    list.forEach(function (o) { obvOznaciVerjeno(o.id); });
    osveziNotifZnak(list);
  }
  { var _notb = $('notifBtn'); if (_notb) _notb.addEventListener('click', function (e) { e.stopPropagation(); odpriNotif(); }); }
  document.addEventListener('click', function (e) {
    var p = $('notifPanel'); if (!p || p.classList.contains('hidden')) return;
    if (!p.contains(e.target) && !(e.target.closest && e.target.closest('#notifBtn'))) notifOdprt(false);
  });
  document.addEventListener('keydown', function (e) {
    var p = $('notifPanel'); if (!p || p.classList.contains('hidden') || (e.key !== 'Escape' && e.key !== 'Tab')) return;
    notifOdprt(false); if (e.key === 'Escape') { e.preventDefault(); $('notifBtn').focus(); }
  });
  function narisiToast(o) {
    var wrap = $('obvWrap'); if (!wrap) return;
    if (wrap.querySelector('[data-obv="' + o.id + '"]')) return;
    var el = document.createElement('div');
    el.className = 'obv-card' + (o.naslov ? '' : ' brez-nasl'); el.setAttribute('data-obv', o.id); el.setAttribute('role', 'status');
    el.innerHTML = '<div class="obv-body">' + (o.naslov ? '<div class="obv-nas">' + escape_(o.naslov) + '</div>' : '') +
      '<div class="obv-txt">' + escape_(o.sporocilo || '') + '</div></div>' +
      '<button type="button" class="obv-x" aria-label="Zapri">' + IKO_ZAPRI + '</button>';
    el.querySelector('.obv-x').addEventListener('click', function () { obvOznaciVerjeno(o.id); el.remove(); });
    wrap.appendChild(el);
  }
  // Pojavno obvestilo na sredini z gumbom »V redu« (v vrsti, eno naenkrat).
  var _obvMq = [], _obvMon = false, _obvCaka = null;
  function narisiModalObvestilo(o) {
    if (!o || obvVerjeni().indexOf(o.id) >= 0) return;
    if (_obvMq.some(function (x) { return x.id === o.id; })) return;
    if (document.querySelector('.sc-modal-back[data-obvm="' + o.id + '"]')) return;
    _obvMq.push(o); obvModalNaprej();
  }
  function obvModalNaprej() {
    if (_obvMon || !_obvMq.length) return;
    if (zaposlenZDelom()) { clearTimeout(_obvCaka); _obvCaka = setTimeout(obvModalNaprej, 2500); return; }   // ne čez odprto vprašanje ali obrazec
    var o = _obvMq.shift(); if (obvVerjeni().indexOf(o.id) >= 0) { obvModalNaprej(); return; }
    _obvMon = true;
    var back = document.createElement('div');
    back.className = 'sc-modal-back'; back.setAttribute('data-obvm', o.id);
    back.innerHTML = '<div class="sc-modal" role="dialog" aria-modal="true"><h4></h4><p></p><div class="sc-modal-acts"><button type="button" class="sc-modal-btn primary" data-ok></button></div></div>';
    back.querySelector('h4').textContent = o.naslov || 'Obvestilo';
    back.querySelector('p').textContent = o.sporocilo || '';
    back.querySelector('[data-ok]').textContent = 'V redu';
    document.body.appendChild(back);
    requestAnimationFrame(function () { back.classList.add('show'); });
    var done = false;
    function zapri() {
      if (done) return; done = true;
      obvOznaciVerjeno(o.id);
      back.classList.remove('show');
      document.removeEventListener('keydown', onKey);
      setTimeout(function () { if (back.parentNode) back.parentNode.removeChild(back); _obvMon = false; obvModalNaprej(); }, 180);
    }
    function onKey(e) { if ((e.key === 'Escape' || e.key === 'Enter') && modalVrhnji(back)) { e.preventDefault(); zapri(); } }
    back.querySelector('[data-ok]').addEventListener('click', function (e) { e.stopPropagation(); zapri(); });
    back.addEventListener('click', function (e) { if (e.target === back) zapri(); });
    document.addEventListener('keydown', onKey);
    modalFokus(back, back.querySelector('[data-ok]'));
  }
  // Živa dostava: realtime (če deluje) + zanesljiva osvežitev vsakih 60 s.
  var _obvKanal = null, _obvTimer = null;
  function narociObvestila() {
    if (!sb) return;
    // Realtime (bonus, za trenutno dostavo). Potrebuje avtorizacijo z žetonom.
    if (!_obvKanal) {
      try {
        sb.auth.getSession().then(function (s) {
          try { var tok = s && s.data && s.data.session && s.data.session.access_token; if (tok && sb.realtime && sb.realtime.setAuth) sb.realtime.setAuth(tok); } catch (e) {}
          _obvKanal = sb.channel('obvestila-live')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'obvestila' }, function (p) {
              var o = p && p.new; if (o && o.aktivno && obvVerjeni().indexOf(o.id) < 0 && obvZaMene(o)) obvPrikazi(o);
            })
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'app_config' }, function (p) {
              var o = p && p.new; if (o && o.kljuc === 'reload' && _reloadVal != null && String(o.vrednost) !== String(_reloadVal)) osveziAplikacijo();
            })
            .subscribe();
        });
      } catch (e) {}
    }
    // Zanesljiva rezerva: preveri nova obvestila + potisnjeno osvežitev vsakih 60 s.
    if (!_obvTimer) {
      _obvTimer = setInterval(function () {
        if (document.hidden) return;
        try { pokaziObvestila(); } catch (e) {}
        try { preveriReload(); } catch (e) {}
      }, 60000);
    }
  }
  /* ── Živo usklajevanje s tablico, telefonom, aplikacijo RFID in drugimi zavihki ──
     Spremni listi in čipi, ki jih spremeni druga naprava, se pokažejo sami (realtime); nov list
     za trenutek zasveti. Rezerva: ob vrnitvi v zavihek in vsaki 2 min, ko živa povezava ne deluje.
     Med urejanjem (odprto okno, vnos) prikaz počaka — podatki se osvežijo, slika šele po urejanju. */
  var _zivKanal = null, _zivZivo = false, _zivBil = false, _zivT = null, _zivRfT = null, _zivOrgT = null, _zivZadnje = Date.now();
  // zaposleni nima živega kanala: svoje ure na Domov prebere ob vrnitvi v aplikacijo in vsako minuto (med delom tečejo); Prisotnost osvežuje prisAuto
  function zapZivo() {
    if (document.hidden || _secZdaj !== 'domov' || POV.stanje === 'ni' || POV.stanje === 'povezujem') return;
    risiPregledZap();
  }
  function narociZivo() {
    if (!sb || _zivKanal) return;
    _zivKanal = true;
    document.addEventListener('visibilitychange', function () { if (!document.hidden) preveriDostop(60000); });
    setInterval(function () { if (!document.hidden) preveriDostop(180000); }, 60000);
    if (JE_ZAPOSLENI()) { document.addEventListener('visibilitychange', zapZivo); setInterval(zapZivo, 60000); return; }
    document.addEventListener('visibilitychange', function () { if (!document.hidden && Date.now() - _zivZadnje > 60000) zivVse(); });
    setInterval(function () { if (!document.hidden && !_zivZivo && Date.now() - _zivZadnje > 120000) zivVse(); }, 30000);
    if (!OSEBJE) return;
    try {
      sb.auth.getSession().then(function (s) {
        try { var tok = s && s.data && s.data.session && s.data.session.access_token; if (tok && sb.realtime && sb.realtime.setAuth) sb.realtime.setAuth(tok); } catch (e) {}
        _zivKanal = sb.channel('portal-zivo')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_notes' }, zivListi)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_note_items' }, zivPostavke)
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rfid_dogodki' }, zivCipi)
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rfid_seje' }, zivCipi)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'dostave' }, zivDostave)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'dostave_voznje' }, zivDostave)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'orgs' }, zivStranke)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'pricelist' }, function () { if (_secZdaj === 'artikli') zivRazdelek(); })
          .subscribe(function (st) { _zivZivo = st === 'SUBSCRIBED'; if (!_zivZivo) return; if (_zivBil) zivVse(); _zivBil = true; });
      });
    } catch (e) {}
  }
  // Po spanju, izpadu povezave ali vrnitvi v zavihek: spremembe vmes niso prišle, zato se vse prebere znova.
  function zivVse() { pozabiPostavke(); zivListi(); if (OSEBJE) { zivCipi(); zivStranke(); zivDostave(); zivRazdelek(); } }
  // Razdelki brez žive povezave: preberejo se kot ob odprtju, prikaz medtem ostane
  var _zivRazT = null;
  function zivRazdelek() {
    clearTimeout(_zivRazT);
    if (_secZdaj === 'artikli') { _zivRazT = setTimeout(zivCenik, 900); return; }
    var beri = { reklamacije: risiReklamacije, gorivo: risiGorivo, dokumenti: risiDokumenti, prisotnost: risiPrisotnost, uporabniki: loadUsers }[_secZdaj];
    if (!beri || (_secZdaj === 'dokumenti' && _dokVKosu)) return;
    if (zaposlenZDelom()) { _zivRazT = setTimeout(zivRazdelek, 3000); return; }
    beri();
  }
  // Cenik na zaslonu se zamenja le, če se razlikuje od baze: lastna sprememba ga med potrjevanjem ne izriše znova
  async function zivCenik() {
    if (_secZdaj !== 'artikli' || !_artPrikaz) return;
    if (artZaseden() || document.querySelector('.sc-modal-back')) { zivRazdelek(); return; }
    try { await Promise.all([cenikSveze(), naloziSkupineImena()]); } catch (e) { return; }
    if (_secZdaj !== 'artikli' || !_artPrikaz || JSON.stringify(artOdtis()) === JSON.stringify(_artPrikaz)) return;
    if (artZaseden() || document.querySelector('.sc-modal-back')) zivRazdelek(); else artRender();
  }
  function zivStranke() {   // stranko doda ali preimenuje kdo drug
    pozabiDeli(); clearTimeout(_zivOrgT);
    _zivOrgT = setTimeout(async function () { var prej = JSON.stringify(ORGVSE); await naloziOrge(); if (JSON.stringify(ORGVSE) !== prej) zivNarisi([]); }, 800);
  }
  // voznik potrdi v dostava.smartclean.si → koledar (če je bil odprt) se osveži sam
  var _zivDostT = null;
  function zivDostave() { _zivZadnje = Date.now(); if (!DOST.mesec) return; clearTimeout(_zivDostT); _zivDostT = setTimeout(dostOsvezi, 600); }
  function zivListi() { pozabiDeli(); clearTimeout(_zivT); _zivT = setTimeout(zivOsveziListe, 800); }
  // postavke je spremenila druga naprava (urejanje, preimenovanje artikla): shranjene postavke tega lista ne veljajo več
  function zivPostavke(p) { var n = p && ((p.new && p.new.note_id) || (p.old && p.old.note_id)); pozabiPostavke(n || null); zivListi(); }   // zivListi pozabi tudi skupne podatke   // več sprememb naenkrat = ena osvežitev
  async function zivOsveziListe() {
    _zivZadnje = Date.now();
    var prej = {}; LISTI.forEach(function (l) { prej[l.id] = 1; });
    try { await naloziListe(); } catch (e) { return; }
    zivNarisi(LISTI.filter(function (l) { return !prej[l.id]; }).map(function (l) { return l.id; }));
  }
  var _zivRisT = null, _zivNovi = [];   // izris čaka na svoji uri: nova sprememba ga ne prekliče
  // Izris počaka, dokler kdo kaj vpisuje. Odprt list, ki se le bere, se osveži skupaj s seznamom; filtri v glavi niso delo.
  function zivCaka() {
    var a = document.activeElement, bere = _okno && !_okno.zapiram && (_secZdaj === 'fakture' || (_okno.vsebina._note && !listSeUreja(_okno)));
    return !!(document.querySelector('.sc-modal-back') || (_okno && !bere) || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'search' && !a.closest('.filtri')));
  }
  function zivNarisi(novi) {
    clearTimeout(_zivRisT);
    var id = _secZdaj;
    if (['arhiv', 'domov', 'fakture', 'stranke'].indexOf(id) < 0 || (id === 'arhiv' && _arhVKosu) || (id === 'stranke' && _strVKosu)) { _zivNovi = []; return; }   // drugi razdelki preberejo sveže liste ob odprtju
    _zivNovi = _zivNovi.concat(novi || []);
    if (zivCaka()) { _zivRisT = setTimeout(zivNarisi, 3000); return; }
    novi = _zivNovi; _zivNovi = [];
    if (id === 'fakture') { nalozifakture(true); return; }
    var sy = window.scrollY;
    if (id === 'arhiv') risiArhiv(); else if (id === 'stranke') render(); else risiPregled(true);
    osveziOdprtList();
    requestAnimationFrame(function () {
      window.scrollTo(0, sy);
      (novi || []).forEach(function (nid) {
        var k = document.querySelector('.a-row[data-id="' + String(nid).replace(/"/g, '\\"') + '"]');
        if (k) { k.classList.add('arh-flash'); setTimeout(function () { k.classList.remove('arh-flash'); }, 1700); }
      });
    });
  }
  // čipi: druga naprava je označila ali skenirala — Kosi se osvežijo, neznani čipi v skeniranju se poiščejo znova
  function zivCipi() {
    pozabiDeli();
    clearTimeout(_zivRfT);
    _zivRfT = setTimeout(function () {
      var sec = $('sec-cipi'); if (!sec || sec.classList.contains('hidden')) { RF.kosi = null; return; }
      if (!_okno && !document.querySelector('.sc-modal-back')) perNaloziPregled().then(perRisi, function () {});   // Perilo: kartice strank
    }, 900);
  }
  /* ── Potisnjena osvežitev vseh (po posodobitvi portala) ── */
  async function preberiReload() {
    try { var r = await sb.from('app_config').select('vrednost').eq('kljuc', 'reload').maybeSingle(); if (r && r.data) _reloadVal = r.data.vrednost; } catch (e) {}
  }
  /* ── Nov dan ── zavihek, odprt čez polnoč: dan, ki je bil »danes«, se premakne na nov danes; samodejna tema sledi uri */
  var _danZdaj = danes10();
  function noviDan() {
    var d = danes10(), prej = _danZdaj;
    if (temaPref() === 'auto') uporabiTemo();
    if (d === prej) return;
    if (zaposlenZDelom()) return;   // poskusi znova čez minuto
    _danZdaj = d;
    if (_prisDan === prej) _prisDan = d;
    if (DOST.dan === prej) { if (DOST.mesec === prej.slice(0, 7)) DOST.mesec = d.slice(0, 7); DOST.dan = d; }
    if (_ucDonutMonth === prej.slice(0, 7)) _ucDonutMonth = d.slice(0, 7);
    if (!JAZ || !$('app').classList.contains('show')) return;
    if (_secZdaj === 'domov') risiPregled(true); else if (_secZdaj === 'prisotnost') prisObdobje(); else if (_secZdaj === 'dostave') risiDostave(); else if (_secZdaj === 'arhiv') risiArhiv();
  }
  setInterval(function () { if (!document.hidden) noviDan(); }, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) noviDan(); });
  // Med urejanjem (odprto okno, potrditev, vnos v polje) osvežitev počaka — prej je takoj
  // osvežila stran in napol vpisan spremni list ali opomba sta se izgubila.
  function zaposlenZDelom() {
    var a = document.activeElement;
    return !!(_okno || ARH_IZB || secNeshranjeno() || document.querySelector('.sc-modal-back') || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'search' && !a.closest('.filtri')));
  }
  // Ponovni zagon poleg tega ne sme prekiniti nalaganja dokumentov ali zapisa v teku niti pozabiti napisanega obvestila in gesla.
  function zagonPocaka() { return !!(zaposlenZDelom() || _dokNalagam || _povPise.length || ['konzNas', 'konzTxt', 'curPw', 'chPw1', 'chPw2'].some(function (id) { return ($(id) || {}).value; })); }
  // Skrbnik med delom izklopi račun ali spremeni vlogo: portal se naloži znova in pove, kaj velja (sicer bi kazal prazne razdelke)
  var _dostopT = Date.now();
  async function preveriDostop(naj) {
    if (!JAZ || Date.now() - _dostopT < naj) return; _dostopT = Date.now();
    var r = null; try { r = await sb.from('profiles').select('is_staff,super_admin,active,zaposleni').eq('id', JAZ).maybeSingle(); } catch (e) { return; }
    var p = r && !r.error && r.data, m = MOJPROFIL; if (!p || !JAZ || !m || m.active === undefined) return;
    if (['is_staff', 'super_admin', 'active', 'zaposleni'].every(function (k) { return !!p[k] === !!m[k]; })) return;
    if (p.active !== false && zagonPocaka()) { _dostopT = Date.now() - 170000; return; }   // nova vloga počaka na konec urejanja
    location.reload();
  }
  var _osveziCaka = null;
  async function osveziAplikacijo() {
    if (zagonPocaka()) {
      if (!_osveziCaka) {
        toast('Nova različica portala se naloži po koncu urejanja');
        _osveziCaka = setInterval(function () { if (!zagonPocaka()) { clearInterval(_osveziCaka); _osveziCaka = null; osveziAplikacijo(); } }, 4000);
      }
      return;
    }
    // samo portal (/): aplikacija za spremne liste (/mobile) ima na isti domeni svoj service worker
    // in predpomnilnik — prej sta bila izbrisana tudi ta in na iPhonu se brez povezave ni odprla
    // Stran (HTML) gre vedno najprej na mrežo (sw.js), nova koda ima novo oznako ?v= → navaden ponovni zagon zadošča.
    // Prej sta se odjavila service worker in izbrisala shramba: naslednje odprtje pri slabi povezavi je bila bela stran.
    try { if ('serviceWorker' in navigator) { var reg = await navigator.serviceWorker.getRegistration('/'); if (reg) await Promise.race([reg.update(), new Promise(function (r) { setTimeout(r, 3000); })]); } } catch (e) {}
    if (zagonPocaka()) { osveziAplikacijo(); return; }   // medtem je kdo začel pisati
    location.reload();
  }
  /* ── Nova različica ── Zavihek je lahko odprt ves teden in bi račune še naprej računal po starem. Ko je objavljena nova,
     se portal naloži znova: ob vrnitvi v zavihek in v ozadju takoj, sicer po dveh minutah brez dotika; med urejanjem počaka.
     Največ 3-krat na različico in vsaj 10 min narazen: omrežje lahko še vrača staro kodo. */
  var _razPregled = Date.now(), _razDotik = Date.now(), _razCaka = null;
  ['pointerdown', 'keydown', 'wheel', 'touchmove'].forEach(function (d) { document.addEventListener(d, function () { _razDotik = Date.now(); }, { capture: true, passive: true }); });
  function razNovejsa(v) { var a = String(v || '').split('.').map(Number), b = String(APP_VERZIJA).split(' ')[0].split('.').map(Number); return a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]); }
  async function preveriRazlicico(vrnitev) {
    if (!JAZ || _razCaka || (location.protocol !== 'https:' && !window.__RAZLICICA)) return;
    var zacetek = _razPregled = Date.now(), v = '', bil = null;
    try { var r = await fetch('spremembe.json?v=' + encodeURIComponent(APP_VERZIJA), { cache: 'no-cache' }); v = r.ok ? String(((await r.json())[0] || {}).v || '') : ''; } catch (e) { return; }
    if (!razNovejsa(v)) return;
    try { bil = JSON.parse(localStorage.getItem('sc-razlicica')); } catch (e) {}
    if (!bil || bil.v !== v) bil = { v: v, n: 0, t: 0 };
    if (bil.n >= 3 || Math.abs(Date.now() - bil.t) < 600000) return;
    var nalozi = function () {   // true: končano
      if (zagonPocaka() || !(document.hidden || (vrnitev && _razDotik < zacetek) || Date.now() - _razDotik > 120000)) return false;
      try { localStorage.setItem('sc-razlicica', JSON.stringify({ v: v, n: bil.n + 1, t: Date.now() })); } catch (e) { return true; }   // brez zapisa bi se lahko nalagal v krogu
      osveziAplikacijo(); return true;
    };
    if (!nalozi()) _razCaka = setInterval(function () { if (nalozi()) { clearInterval(_razCaka); _razCaka = null; } }, 15000);
  }
  setInterval(function () { if (Date.now() - _razPregled > 1800000) preveriRazlicico(); }, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && Date.now() - _razPregled > 300000) preveriRazlicico(true); });
  async function preveriReload() {
    try {
      var r = await sb.from('app_config').select('vrednost').eq('kljuc', 'reload').maybeSingle();
      var v = r && r.data ? r.data.vrednost : null;
      if (v != null && _reloadVal != null && String(v) !== String(_reloadVal)) osveziAplikacijo();
    } catch (e) {}
  }
  { var _prb = $('pushRefreshBtn'); if (_prb) _prb.addEventListener('click', async function () {
    var m = $('pushRefreshMsg');
    var ok = await potrdiModal({ naslov: 'Osveži portal vsem?', sporocilo: 'Vsem prijavljenim se v nekaj sekundah naloži nova različica.', potrdi: 'Osveži vsem', preklici: 'Prekliči' });
    if (!ok) return;
    this.disabled = true; var t = this.textContent; this.textContent = 'Pošiljam …';
    var val = String(Date.now());
    var r = await sb.from('app_config').upsert({ kljuc: 'reload', vrednost: val }, { onConflict: 'kljuc' });
    this.disabled = false; this.textContent = t;
    if (r && r.error) { m.className = 'msg bad show'; m.textContent = napakaKratko(r.error); return; }
    _reloadVal = val; // da se pošiljatelj ne osveži sam
    m.className = 'msg show'; m.textContent = 'Osvežitev je poslana. Portal se vsem osveži v nekaj sekundah.';
  }); }
  // Naloži seznam uporabnikov v izbirnik prejemnika + zgradi zemljevid imen.
  var _konzImena = {};
  async function naloziKonzUporabnike() {
    var r = await sb.from('profiles').select('id,full_name,email,active').order('full_name');
    var d = (r && r.data) ? r.data : [];
    _konzImena = {};
    d.forEach(function (u) { _konzImena[u.id] = u.full_name || u.email; });
    var sel = $('konzKomu');
    if (sel) {
      var cur = sel.value;
      sel.innerHTML = '<option value="">Vsi sodelavci</option><option value="stranke">Vse stranke</option>' + d.map(function (u) {
        return '<option value="' + escape_(u.id) + '">' + escape_(u.full_name || u.email) + (u.active === false ? ' (izklopljen)' : '') + '</option>';
      }).join('');
      sel.value = cur;
    }
  }
  // ── Konzola (samo lastnik): pisanje in pregled obvestil ──
  function obvKomu(k) { return k === 'stranke' ? 'vsem strankam' : 'vsem sodelavcem'; }
  var _konzKaze = 50;
  async function risiKonzola() {
    var list = $('konzList'); if (!list) return;
    try { await naloziKonzUporabnike(); } catch (e) {}
    if (!list.firstChild) list.innerHTML = NALAGANJE;
    var r = await sb.from('obvestila').select('id,naslov,sporocilo,aktivno,created_at,prejemnik,tip,komu').order('created_at', { ascending: false }).limit(_konzKaze + 1);
    if (r.error) { napakaZnova(list, r.error, risiKonzola); return; }
    var vec = r.data.length > _konzKaze; r.data = r.data.slice(0, _konzKaze);
    if (!(r.data || []).length) { list.innerHTML = '<p class="u-sub">Še ni obvestil</p>'; return; }
    list.innerHTML = r.data.map(function (o) {
      var dat = datumcas(o.created_at);
      var komu = o.prejemnik ? ('za: ' + escape_(_konzImena[o.prejemnik] || 'uporabnika')) : obvKomu(o.komu);
      var oblika = (o.tip === 'modal') ? ' · pojavno okno' : '';
      return '<div class="konz-row' + (o.aktivno ? '' : ' off') + '" data-id="' + o.id + '">' +
        '<div class="k-body">' + (o.naslov ? '<div class="konz-nas">' + escape_(o.naslov) + '</div>' : '') +
        '<div class="konz-txt">' + escape_(o.sporocilo || '') + '</div>' +
        '<div class="konz-meta">' + escape_(dat) + ' · ' + komu + oblika + (o.aktivno ? '' : ' · skrito') + '</div></div>' +
        '<div class="konz-acts">' +
        '<button type="button" class="btn-mini k-tog" data-id="' + o.id + '" data-ak="' + (o.aktivno ? '1' : '0') + '">' + (o.aktivno ? 'Skrij' : 'Prikaži') + '</button>' +
        '<button type="button" class="btn-mini danger k-del" data-id="' + o.id + '">Izbriši</button>' +
        '</div></div>';
    }).join('') + (vec ? '<p class="arh-kos-pov"><button type="button" class="link-btn" data-konzvec>Starejša obvestila</button></p>' : '');
    if (vec) list.querySelector('[data-konzvec]').addEventListener('click', function () { _konzKaze += 50; risiKonzola(); });
    list.querySelectorAll('.k-tog').forEach(function (b) { b.addEventListener('click', async function () {
      b.disabled = true;
      var u = await sb.from('obvestila').update({ aktivno: b.dataset.ak !== '1' }).eq('id', b.dataset.id);
      if (u.error) { toast(napakaBesedilo(u.error)); b.disabled = false; return; }
      risiKonzola();
    }); });
    list.querySelectorAll('.k-del').forEach(function (b) { b.addEventListener('click', async function () {
      var o = r.data.filter(function (x) { return x.id === b.dataset.id; })[0]; if (!o) return;
      if (!await potrdiModal({ naslov: 'Izbriši obvestilo?', sporocilo: o.naslov || o.sporocilo, potrdi: 'Izbriši', nevarno: true })) return;
      var u = await sb.from('obvestila').delete().eq('id', o.id);
      if (u.error) { toast(napakaBesedilo(u.error)); return; }
      risiKonzola();
      toast('Obvestilo je izbrisano', { besedilo: 'Razveljavi', ob: async function () {   // isti zapis z istim id: kdor ga je prebral, ga ne dobi znova
        var v = await sb.from('obvestila').insert(o); if (v.error) toast(napakaBesedilo(v.error)); risiKonzola();
      } });
    }); });
  }
  { var _kf = $('konzForm'); if (_kf) _kf.addEventListener('submit', async function (e) {
    e.preventDefault();
    var m = $('konzMsg'), btn = $('konzBtn'), obr = this; obr._id = obr._id || novUuid();   // ponovni poskus pošlje isto obvestilo
    var nas = $('konzNas').value.trim(), txt = $('konzTxt').value.trim();
    var komu = $('konzKomu') ? $('konzKomu').value : '', skupina = !komu || komu === 'stranke';
    var tip = ($('konzTip') && $('konzTip').value === 'modal') ? 'modal' : 'toast';
    if (!txt) { napakaObr(m, 'Vpiši sporočilo.', $('konzTxt')); return; }
    napakaObr(m, '');
    btn.disabled = true; btn.textContent = 'Pošiljam …';
    var r = await sb.from('obvestila').upsert({ id: obr._id, naslov: nas || null, sporocilo: txt, aktivno: true, prejemnik: skupina ? null : komu, komu: komu === 'stranke' ? 'stranke' : 'sodelavci', tip: tip }, { onConflict: 'id' }).select('id,naslov,sporocilo,created_at,prejemnik,tip,komu').single();
    btn.disabled = false; btn.textContent = 'Pošlji';
    if (r.error) { napakaObr(m, napakaBesedilo(r.error)); return; }
    obr._id = null; $('konzNas').value = ''; $('konzTxt').value = ''; $('konzKomu').value = ''; $('konzTip').value = 'toast';
    toast('Obvestilo je poslano ' + (skupina ? obvKomu(komu) : '· ' + (_konzImena[komu] || '')));
    if (obvZaMene(r.data)) obvPrikazi(r.data);   // pošiljatelju le, če je zanj
    risiKonzola();
  }); }

  /* ══════════ POZIV ZA BIOMETRIJO OB PRVI PRIJAVI ══════════ */
  function morebitiPromoBio() {
    if (!bioPodprt() || !JAZ) return;
    if (bioVklopljen(JAZ)) return;
    var kljuc = 'sc-bioask-' + JAZ;
    try { if (localStorage.getItem(kljuc)) return; } catch (e) {}
    // ne čez okno ali polje, v katerem uporabnik že dela
    setTimeout(async function pokazi() {
      if (zaposlenZDelom()) { setTimeout(pokazi, 3000); return; }
      try { localStorage.setItem(kljuc, '1'); } catch (e) {}
      if (!await potrdiModal({ naslov: 'Prijava ' + bioZ(), potrdi: 'Omogoči', preklici: 'Ne zdaj' })) return;
      try { await bioOmogoci(); toast('Prijava ' + bioZ() + ' je vklopljena'); napolniBio(); }
      catch (e) { toast(_bioNapaka(e)); }
    }, 700);
  }

  /* ══════════ RAZKRIJ GESLO (očesce na vseh poljih za geslo) ══════════ */
  var _OKO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  var _OKO_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 10 8 10 8a13.2 13.2 0 0 1-1.67 2.68"/><path d="M6.1 6.1A13.3 13.3 0 0 0 2 12s3 8 10 8a9.3 9.3 0 0 0 5.9-2.1"/><path d="M14.12 14.12A3 3 0 1 1 9.88 9.88"/><path d="m3 3 18 18"/></svg>';
  function opremiGesla(koren) {
    (koren || document).querySelectorAll('input[type="password"]').forEach(function (inp) {
      if (inp._pwEye) return; inp._pwEye = true;
      var wrap = document.createElement('span'); wrap.className = 'pw-wrap';
      if (inp.parentNode) { inp.parentNode.insertBefore(wrap, inp); wrap.appendChild(inp); }
      var b = document.createElement('button'); b.type = 'button'; b.className = 'pw-eye';
      b.setAttribute('aria-label', 'Pokaži geslo'); b.title = 'Pokaži geslo'; b.tabIndex = -1;
      b.innerHTML = _OKO; wrap.appendChild(b);
      b.addEventListener('click', function (e) {
        e.preventDefault();
        var pokazi = inp.type === 'password';
        inp.type = pokazi ? 'text' : 'password';
        b.innerHTML = pokazi ? _OKO_OFF : _OKO;
        b.setAttribute('aria-label', pokazi ? 'Skrij geslo' : 'Pokaži geslo');
        b.title = pokazi ? 'Skrij geslo' : 'Pokaži geslo';
        try { inp.focus(); var n = inp.value.length; inp.setSelectionRange(n, n); } catch (_) {}
      });
    });
  }
  try { opremiGesla(document); } catch (e) {}

  /* ══════════ OBNOVITEV SEJE ══════════ */
  // povezava povabila na napravi, kjer je že kdo prijavljen: ponudi odjavo (sicer bi se koda tiho izgubila)
  async function povabiloPriSeji(k) {
    if ((await regKlic({ dejanje: 'preveri', koda: k })).napaka) return;   // porabljeno (ista povezava še enkrat) ali preteklo: oseba je že v portalu
    var ok = await potrdiModal({ naslov: 'Povabilo', sporocilo: 'Prijavljeni ste kot ' + (JAZMAIL || 'drug uporabnik') + '. Za nov račun s tem povabilom se odjavite.', potrdi: 'Odjava', preklici: 'Ostani' });
    if (!ok) return;
    try { sessionStorage.setItem('sc-povabilo-koda', k); } catch (e) {}   // odjava sama sproži ponovno nalaganje: koda počaka v seji
    try { $('app').classList.remove('show'); await sb.auth.signOut({ scope: 'local' }); } catch (e) {}
    location.href = location.pathname;
  }
  // povezava povabila (?koda=…, tudi iz kode QR): koda iz naslova takoj ven (zgodovina, posnetki zaslona)
  var _urlKoda = '';
  try { var _up = new URLSearchParams(location.search); _urlKoda = (_up.get('koda') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10); if (_up.has('koda')) { _up.delete('koda'); history.replaceState(null, '', location.pathname + (_up.toString() ? '?' + _up : '') + location.hash); } } catch (e) {}
  try { if (!_urlKoda) _urlKoda = (sessionStorage.getItem('sc-povabilo-koda') || '').slice(0, 10); sessionStorage.removeItem('sc-povabilo-koda'); } catch (e) {}   // po odjavi zaradi povabila
  try { if (window.__SC && sb) window.__SC.zaganjam = true; } catch (e) {}   // boot.js in start.js zagonskega zaslona ne umakneta (morda čaka na povezavo)
  (async function () {
    if (!sb) return;
    let recovery = false;
    sb.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        recovery = true;
        $('profilePicker').classList.add('hidden');
        $('authBox').classList.remove('hidden');
        showAuthPane('newPwForm');
      }
      // Seja je bila ukinjena drugje (drug zavihek, potečen žeton): namesto praznih seznamov prijava.
      if (event === 'SIGNED_OUT' && $('app') && $('app').classList.contains('show')) { osnShrani(); _osnVarno = !!(_okno && _okno.vsebina._osn && _osnMoj); setTimeout(function () { location.reload(); }, 50); return; }
      // seja je spet veljavna (osvežitev med izpadom ni uspela): seznami in živi kanal
      if (event === 'TOKEN_REFRESHED' && POV.brezSeje) { POV.brezSeje = false; setTimeout(function () { try { if (OSEBJE) { zivListi(); zivCipi(); } } catch (e) {} }, 0); }
    });
    // Takoj pokaži pravi zaslon (brez utripa napačnega). Če je to obnovitev gesla,
    // spodnji onAuthStateChange to prepiše na obrazec za novo geslo.
    if (!recovery) {
      // Živa seja (osvežitev strani / vrnitev v zavihek) → OSTANI prijavljen,
      // tako kot pri velikih ponudnikih. Odjava (gumb) sejo ukine → spodaj izbirnik.
      var _seja = null;
      // seja je na napravi; če je potekla, jo supabase osveži prek omrežja — ob izpadu počakaj, ne pokaži prijave
      for (;;) {
        var _rs = null;
        try { _rs = await sb.auth.getSession(); } catch (e) { _rs = { error: e }; }
        if (_rs && _rs.error && jeOmreznaNapaka(_rs.error)) { await povPocakaj(1500); continue; }
        _seja = _rs && _rs.data && _rs.data.session; break;
      }
      var _zagonMsg = '';
      if (!recovery && _seja && _seja.user) {
        try { if (await start() !== false) { if (_urlKoda && REG_IMA) povabiloPriSeji(_urlKoda); return; } } catch (e) { ZAGON_NAPAKA = e; }
        _zagonMsg = zagonSporocilo();
        // neveljavna seja (ne le brez povezave) → pozabi jo na tej napravi, da se ne ponavlja
        if (!jeOmreznaNapaka(ZAGON_NAPAKA) && !(ZAGON_NAPAKA && ZAGON_NAPAKA.zacasna)) { try { await sb.auth.signOut({ scope: 'local' }); } catch (e) {} }
      }
      // '' = registracija je odprta; besedilo = povabilo iz povezave ne velja več
      var _odprta = !recovery && REG_IMA ? regOdprta() : null, _vabilo = null;
      if (_odprta && (!_urlKoda || _urlKoda === _odprta.koda)) { regNadaljuj(_odprta); _vabilo = ''; }
      else if (!recovery && _urlKoda && REG_IMA) _vabilo = await regIzPovezave(_urlKoda);
      if (!recovery && _vabilo !== '') {
        if (beriProfile().length) {
          pokaziIzbirnik();
          var _pm = $('ppMsg'), _pt = _zagonMsg || (/že uporabljeno/.test(_vabilo) ? '' : _vabilo);
          if (_pm && _pt) { _pm.className = 'msg bad show'; _pm.textContent = brezPike(_pt); }
        } else pokaziPrijavo('', _vabilo || _zagonMsg);
      }
    }
    // Prijavni zaslon je pripravljen → umakni zagonski zaslon.
    zagonKonec();
  })().catch(function () { zagonKonec(); });

  /* Šele tu vemo, da se je celotna skripta prevedla in izvedla. */
  if (window.__SC) window.__SC.ok = true;
})();
