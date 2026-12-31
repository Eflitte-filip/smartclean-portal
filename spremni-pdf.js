/* ════════════════════════════════════════════════════════════════════
   spremni-pdf.js — izris dokumentov SmartClean v PDF (nad pdfgen.js).
   ENA koda za portal (fakture, listi za ure, evidenca kg, spremni listi) in
   aplikacijo za spremne liste (mobile/) — PDF je povsod enak, tudi logotip.
   Mere iz CSS dokumenta (1 px = 0,75 pt). Naloži se šele ob prvi uporabi.
   ════════════════════════════════════════════════════════════════════ */
(function () {
  var SP = { BIZ: ['BSMART d.o.o.', 'Škalska cesta 6, 3210 Slovenske Konjice', '+386 41 209 676', '+386 68 693 988', 'blanka.kovacic1@gmail.com'] };
  // ── PDF v istem slogu: mere iz CSS zgoraj (1 px = 0,75 pt) ──
  var PT = 0.75;
  var DPDF = { M: 34.02, SP: 39.69, INK: [10 / 255, 10 / 255, 10 / 255], SIVA: [102 / 255, 102 / 255, 102 / 255], SIVA2: [107 / 255, 114 / 255, 128 / 255],
    CRTA: [236 / 255, 236 / 255, 236 / 255], OKVIR: [220 / 255, 220 / 255, 220 / 255], OKVIR2: [221 / 255, 221 / 255, 221 / 255],
    POZOR: [138 / 255, 90 / 255, 0] };
  // Osnovna črta prve vrstice v okvirju: vrh + (višina vrstice − višina pisave)/2 + vzpon (Archivo ≈ 0,878 em, vsa ≈ 1,088 em).
  function dpdfOsnova(vrh, pisavaPt, vrsticaPt) { return vrh + (vrsticaPt - 1.088 * pisavaPt) / 2 + 0.878 * pisavaPt; }
  function dpdfGlava(doc) {
    var M = DPDF.M, R = doc.W - M, lh = 9 * 1.6 * PT, h = SP.BIZ.length * lh;
    SP.BIZ.forEach(function (t, i) { doc.text(R, dpdfOsnova(M + i * lh, 9 * PT, lh), t, { size: 9 * PT, align: 'right', color: DPDF.SIVA }); });
    var dno = M + h;
    // .sc-wm: 32 px, line-height .9, poravnan na dno glave (align-items:flex-end)
    doc.logo(M, dno - 1.3, 32 * PT);
    var yl = dno + 14 * PT;
    doc.line(M, yl + 0.56, R, yl + 0.56, { width: 1.5 * PT, color: DPDF.INK });
    return yl + 1.5 * PT + 18 * PT;
  }
  function dpdfOkvir(doc, y, h) { doc.rrect(DPDF.M, y, doc.W - 2 * DPDF.M, h, 9 * PT, { stroke: DPDF.OKVIR, width: 1 * PT }); }
  // Prelom besedila na širino (po besedah; predolge besede ostanejo cele).
  function dpdfVrstice(doc, str, size, maxW, o) {
    var out = [];
    String(str == null ? '' : str).split(/\n/).forEach(function (odst) {
      var vr = '';
      odst.split(/\s+/).forEach(function (b) {
        if (!b) return;
        var t = vr ? vr + ' ' + b : b;
        if (vr && doc.width(t, size, o) > maxW) { out.push(vr); vr = b; } else vr = t;
      });
      out.push(vr);
    });
    return out;
  }
  // Glava tabele (.sc-table th): stolpci [{t, x, align, v (px, privzeto 10)}] ; vrne y pod črto.
  function dpdfTabGlava(doc, y, stolpci) {
    stolpci.forEach(function (c) { var fs = (c.v || 10) * PT; doc.text(c.x, dpdfOsnova(y, fs, 12 * PT), String(c.t), { size: fs, bold: true, align: c.align || 'left', color: DPDF.INK }); });
    var yl = y + 12 * PT + 7 * PT;
    doc.line(DPDF.M, yl + 0.56, doc.W - DPDF.M, yl + 0.56, { width: 1.5 * PT, color: DPDF.INK });
    return yl + 1.5 * PT;
  }
  var DPDF_VRSTA = 26 * PT;   // td: 15 px + 2 × 5 px + 1 px črta
  function dpdfTabVrsta(doc, y, celice) {   // c.v = velikost pisave v px (privzeto 10)
    var slog = function (c) { return { size: (c.v || 10) * PT, weight: c.w || 400, bold: c.w === 700, align: c.align || 'left', color: DPDF.INK }; };
    celice.forEach(function (c, i) {
      var o = slog(c), t = c.t, n = celice[i + 1];
      if (o.align === 'left' && n && n.align === 'right') {   // predolgo ime ne sme v naslednji stolpec
        var sir = n.x - doc.width(n.t, slog(n).size, slog(n)) - 8 * PT - c.x;
        if (doc.width(t, o.size, o) > sir) { do t = t.slice(0, -1); while (t && doc.width(t + '…', o.size, o) > sir); t = t.trim() + '…'; }
      }
      doc.text(c.x, dpdfOsnova(y + 5 * PT, o.size, 15 * PT), t, o);
    });
    var yl = y + 25 * PT;
    doc.line(DPDF.M, yl + 0.37, doc.W - DPDF.M, yl + 0.37, { width: 1 * PT, color: DPDF.CRTA });
    return yl + 1 * PT;
  }
  // Vrstice tabele s preloma strani: zadnji dve vrstici gresta vedno skupaj z blokom pod
  // tabelo (seštevki), da ta nikoli ne ostane sam na novi strani. Na nadaljevanju se
  // ponovi glava tabele, pred njo pa (neobvezno) oznaka »… — nadaljevanje«.
  function dpdfTabela(doc, y, st, vrstice, blokPod, nadaljevanje) {
    var n = vrstice.length;
    for (var i = 0; i < n; i++) {
      var ostane = n - i, rezerva = ostane <= 2 ? ostane * DPDF_VRSTA + (blokPod || 0) : DPDF_VRSTA;
      if (i > 0 && !dpdfProstor(doc, y, rezerva)) {
        y = dpdfNovaStran(doc);
        if (nadaljevanje) y = dpdfNadaljevanje(doc, y, nadaljevanje);
        y = dpdfTabGlava(doc, y, st);
      }
      y = dpdfTabVrsta(doc, y, vrstice[i]);
    }
    return y;
  }
  function dpdfNadaljevanje(doc, y, besedilo) {
    doc.text(DPDF.M, dpdfOsnova(y, 11 * PT, 11 * 1.2 * PT), besedilo + ' — nadaljevanje', { size: 11 * PT, weight: 600, color: DPDF.SIVA });
    return y + 11 * 1.2 * PT + 10 * PT;
  }
  // Nova stran brez glave (logotip je le na prvi strani); vrne začetni y.
  function dpdfNovaStran(doc) { doc.addPage(); return DPDF.M; }
  function dpdfProstor(doc, y, potrebno) { return y + potrebno <= doc.H - DPDF.SP; }

  // Okvir naročnika (.sc-box.sc-client): siva oznaka, krepko ime, pod njim podatki (predolge vrstice se prelomijo);
  // desno (neobvezno) prostor za podpis 72 × 24 mm. vrstice: [{ t, razmik }], oznaka privzeto »Naročnik storitve«.
  var MM = 72 / 25.4, PODPIS_S = 72 * MM, PODPIS_V = 24 * MM;
  function dpdfNarocnik(doc, y, naziv, nazivSek, vrstice, podpis, oznaka) {
    var M = DPDF.M, R = doc.W - M, x = M + 14 * PT, sir = R - 14 * PT - x - (podpis ? PODPIS_S + 14 * PT : 0);
    var deli = [{ v: [oznaka || 'Naročnik storitve'], fs: 10, lh: 12, r: 0 }, { v: dpdfVrstice(doc, naziv, 13 * PT, sir, { bold: true }), fs: 13, lh: 16, r: 3 * PT, k: true }];
    (nazivSek ? [{ t: nazivSek, razmik: 3 * PT }] : []).concat(vrstice || []).forEach(function (v) { deli.push({ v: dpdfVrstice(doc, v.t, 11 * PT, sir), fs: 11, lh: 14, r: v.razmik }); });
    var h = 20 * PT; deli.forEach(function (d) { h += d.r + d.v.length * d.lh * PT; });
    if (podpis && h < PODPIS_V) h = PODPIS_V;
    dpdfOkvir(doc, y, h);
    var yy = y + 10 * PT;
    deli.forEach(function (d) {
      yy += d.r;
      d.v.forEach(function (t) { doc.text(x, dpdfOsnova(yy, d.fs * PT, d.lh * PT), t, d.k ? { size: d.fs * PT, bold: true, color: DPDF.INK } : { size: d.fs * PT, color: DPDF.SIVA }); yy += d.lh * PT; });
    });
    if (podpis) {
      var xs = R - 14 * PT - PODPIS_S;
      doc.line(xs, y + 10 * PT, xs, y + h - 10 * PT, { width: 1 * PT, color: DPDF.OKVIR });
      doc.text(xs + 14 * PT, dpdfOsnova(y + 10 * PT, 10 * PT, 12 * PT), 'Podpis', { size: 10 * PT, color: DPDF.SIVA });
    }
    return y + h + 10 * PT;
  }

  // En spremni list na trenutni strani. p (že oblikovano besedilo — portal, tablica in C72 imajo
  // vsak svoja polja): { stevilka, naziv, nazivSek, naslov, oddaja, postavke: [{ naziv, kosov }],
  // skupaj (vsota kosov ali ''), kg (besedilo ali ''), opomba ('' = brez) }
  function stran(doc, p) {
    var items = p.postavke || [];
    var M = DPDF.M, R = doc.W - M;
    var y = dpdfGlava(doc);
    // Št. spremnega lista (vse krepko, kot .sc-num)
    var h = 10 * PT * 2 + 13 * 1.2 * PT; dpdfOkvir(doc, y, h);
    var osn = dpdfOsnova(y + 10 * PT, 13 * PT, 13 * 1.2 * PT);
    var w0 = doc.text(M + 14 * PT, osn, 'Št. spremnega lista: ', { size: 13 * PT, bold: true, color: DPDF.INK });
    doc.text(M + 14 * PT + w0, osn, p.stevilka || '—', { size: 13 * PT, bold: true, spacing: 0.01, color: DPDF.INK });
    y += h + 10 * PT;
    y = dpdfNarocnik(doc, y, p.naziv || '—', p.nazivSek || '', (p.naslov ? [{ t: p.naslov, razmik: 3 * PT }] : []).concat([{ t: p.oddaja, razmik: 8 * PT }]), true);
    var xL = M + 8 * PT, xD = R - 8 * PT, sk = [];
    if (p.skupaj) sk.push(['Skupaj', p.skupaj]);
    if (p.kg) sk.push(['Teža perila', p.kg]);
    var st = [{ t: 'Naziv artikla', x: xL, v: 11 }, { t: 'Kosov', x: xD, align: 'right', v: 11 }];
    y += 8 * PT; y = dpdfTabGlava(doc, y, st);
    y = dpdfTabela(doc, y, st, items.length ? items.map(function (x) {
      return [{ t: x.naziv, x: xL, w: 600, v: 12 }, { t: x.kosov, x: xD, align: 'right', w: 700, v: 12 }];
    }) : [[{ t: 'Ni postavk', x: xL, v: 12 }]], sk.length ? (8 + sk.length * 22) * PT : 0, 'Spremni list ' + (p.stevilka || ''));
    if (sk.length) {   // vsota (tr.sk) in teža (tr.sk2)
      doc.line(M, y - 0.4, R, y - 0.4, { width: 1.5 * PT, color: DPDF.INK });
      y += 3 * PT;
      sk.forEach(function (v) {
        var os = dpdfOsnova(y + 5 * PT, 12 * PT, 15 * PT);
        doc.text(xL, os, v[0], { size: 12 * PT, bold: true, color: DPDF.INK });
        doc.text(xD, os, v[1], { size: 12 * PT, bold: true, align: 'right', color: DPDF.INK });
        y += 22 * PT;
      });
    }
    // Tiska se SAMO opomba za stranko (interna ostane v portalu).
    if (p.opomba) {
      y += 10 * PT;
      var fs = 12 * PT, sirina = R - M - 2 * 12 * PT;
      var vrs = dpdfVrstice(doc, 'Opomba: ' + p.opomba, fs, sirina);
      var hh = 8 * PT * 2 + vrs.length * fs * 1.25;
      if (!dpdfProstor(doc, y, hh)) y = dpdfNovaStran(doc);
      doc.rrect(M, y, R - M, hh, 8 * PT, { stroke: DPDF.OKVIR2, width: 1 * PT });
      vrs.forEach(function (vr, i) {
        var ob = dpdfOsnova(y + 8 * PT + i * fs * 1.25, fs, fs * 1.25), xx = M + 12 * PT;
        if (i === 0 && vr.indexOf('Opomba:') === 0) { var wo = doc.text(xx, ob, 'Opomba:', { size: fs, bold: true, color: DPDF.INK }); doc.text(xx + wo, ob, vr.slice(7), { size: fs, color: DPDF.INK }); }
        else doc.text(xx, ob, vr, { size: fs, color: DPDF.INK });
      });
      y += hh;
    }
  }

  SP.PT = PT; SP.DPDF = DPDF; SP.DPDF_VRSTA = DPDF_VRSTA;
  SP.dpdfOsnova = dpdfOsnova; SP.dpdfGlava = dpdfGlava; SP.dpdfOkvir = dpdfOkvir; SP.dpdfVrstice = dpdfVrstice;
  SP.dpdfTabGlava = dpdfTabGlava; SP.dpdfTabVrsta = dpdfTabVrsta; SP.dpdfTabela = dpdfTabela; SP.dpdfNadaljevanje = dpdfNadaljevanje;
  SP.dpdfNovaStran = dpdfNovaStran; SP.dpdfProstor = dpdfProstor; SP.dpdfNarocnik = dpdfNarocnik; SP.stran = stran;
  window.SpremniPdf = SP;
})();
