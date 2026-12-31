// Testi Evidence kg na Statistiki: obdobje se ravna po glavi strani, razvrščanje
// po vseh treh stolpcih v obe smeri.  Zagon:  node test/ucEvidenca.test.js
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(process.env.PORTAL || path.join(__dirname, '..', 'portal.js'), 'utf8');
function grab(name) {
  const i = src.indexOf('  function ' + name + '(');
  if (i < 0) throw new Error('ni: ' + name);
  let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
}

let _ucDonutRange = '3m', _ucDonutMonth = null, _ucSort = 'kg_desc';
let _ucPr = { kljuc: null, fak: {}, naKg: null }, UCEN_LISTI = [];
const ORGIME = { a: 'Zlata Ladjica', b: 'Češka Koča', c: 'Perk', d: 'Ana' };
const danes10 = () => '2026-09-23';
const datum = d => d.split('-').reverse().map(Number).join('. ');
const ucMesecIme = mk => ['januar','februar','marec','april','maj','junij','julij','avgust','september','oktober','november','december'][+mk.slice(5,7)-1] + ' ' + mk.slice(0,4);
Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super('2026-09-23T10:00:00'); } };
eval(grab('sloZamik') + grab('slo') + grab('obdobje') + grab('ucPrometIma') + grab('ucDonutObdobje') + grab('ucListiMed') + grab('ucKgObseg') + grab('ucObdobjeLbl') + grab('ucEvidencaData'));

let pass = 0, fail = 0;
const t = (n, c, got) => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (got !== undefined ? '  -> ' + JSON.stringify(got) : '')); } };
const imena = d => d.arr.map(x => x.ime);

// ── obdobje se ravna po glavi strani ────────────────────────────────────────
UCEN_LISTI = [
  { org_id: 'a', doc_date: '2026-08-10', weight_kg: 1860 },
  { org_id: 'b', doc_date: '2026-08-12', weight_kg: 300 },
  { org_id: 'c', doc_date: '2026-09-02', weight_kg: 35 },
];
const PREJ = [{ org_id: 'a', doc_date: '2025-12-30', weight_kg: 3140 }, { org_id: 'd', doc_date: '2026-01-08', weight_kg: 12 }];   // pred zadnjimi tremi meseci

_ucDonutRange = 'mesec'; _ucDonutMonth = '2026-08';
let d = ucEvidencaData();
t('mesec: samo stranke tistega meseca', imena(d).join(',') === 'Zlata Ladjica,Češka Koča', imena(d));
t('mesec: napis obdobja', d.obLabel === 'avgust 2026', d.obLabel);
t('mesec: ključ za izvoz', d.obKratko === '2026-08', d.obKratko);

_ucDonutRange = 'vse';
UCEN_LISTI = UCEN_LISTI.concat(PREJ, { org_id: 'b', doc_date: '2026-10-01', weight_kg: 900 });
d = ucEvidencaData();
t('vse: vse stranke, list s prihodnjim datumom ne šteje', d.arr.length === 4, imena(d));
t('vse: skupna kilaža', d.kgSkup === 5347, d.kgSkup);
t('vse: napis obdobja', d.obLabel === 'do 23. 9. 2026', d.obLabel);

_ucDonutRange = '3m';
d = ucEvidencaData();
t('3m: zadnji trije meseci (jul–sep 2026)', d.arr.length === 3, imena(d));
t('3m: napis obdobja s polnima datumoma (gre na dokument)', d.obLabel === '1. 7. 2026 – 23. 9. 2026', d.obLabel);

// ── €/kg pride iz istega izračuna kot lestvica »Promet po strankah« ─────────
_ucDonutRange = 'mesec'; _ucDonutMonth = '2026-08';
_ucPr = { kljuc: 'M|2026-08', fak: { a: { kg: 1860, neto: 5803.2 }, b: { kg: 300, neto: 900 } }, naKg: 2.53 };
d = ucEvidencaData();
t('€/kg = neto/kg', Math.abs(d.arr[0].eur - 3.12) < 0.001, d.arr[0].eur);
t('€/kg pripravljen', d.eurReady === true);
t('skupni €/kg iz glave strani', d.eurTot === 2.53, d.eurTot);

_ucPr.kljuc = 'M|2026-07';   // prihodek za DRUGO obdobje
d = ucEvidencaData();
t('tuj ključ → €/kg se ne pokaže', d.eurReady === false && d.arr[0].eur === null, [d.eurReady, d.arr[0].eur]);
t('tuj ključ → skupni €/kg prazen', d.eurTot === null, d.eurTot);

// ── razvrščanje: trije stolpci, obe smeri ───────────────────────────────────
_ucDonutRange = 'vse';
_ucPr = { kljuc: 'V|2026-09-23', fak: { a: { kg: 100, neto: 100 }, b: { kg: 100, neto: 300 }, c: { kg: 100, neto: 200 } }, naKg: 1.5 };  // d nima prihodka

_ucSort = 'kg_desc'; t('kg padajoče', imena(ucEvidencaData()).join(',') === 'Zlata Ladjica,Češka Koča,Perk,Ana', imena(ucEvidencaData()));
_ucSort = 'kg_asc';  t('kg naraščajoče', imena(ucEvidencaData()).join(',') === 'Ana,Perk,Češka Koča,Zlata Ladjica', imena(ucEvidencaData()));
_ucSort = 'eur_desc'; t('€/kg padajoče', imena(ucEvidencaData()).slice(0, 3).join(',') === 'Češka Koča,Perk,Zlata Ladjica', imena(ucEvidencaData()));
_ucSort = 'eur_desc'; t('brez €/kg gre na konec (padajoče)', imena(ucEvidencaData())[3] === 'Ana', imena(ucEvidencaData()));
_ucSort = 'eur_asc'; t('brez €/kg gre na konec tudi naraščajoče', imena(ucEvidencaData())[3] === 'Ana', imena(ucEvidencaData()));
_ucSort = 'eur_asc'; t('€/kg naraščajoče', imena(ucEvidencaData()).slice(0, 3).join(',') === 'Zlata Ladjica,Perk,Češka Koča', imena(ucEvidencaData()));
_ucSort = 'ime_az'; t('stranka A–Ž (šumniki po slovensko)', imena(ucEvidencaData()).join(',') === 'Ana,Češka Koča,Perk,Zlata Ladjica', imena(ucEvidencaData()));
_ucSort = 'ime_za'; t('stranka Ž–A', imena(ucEvidencaData()).join(',') === 'Zlata Ladjica,Perk,Češka Koča,Ana', imena(ucEvidencaData()));

// stranke brez kilaže se ne prikažejo
UCEN_LISTI = [{ org_id: 'a', doc_date: '2026-08-10', weight_kg: 0 }, { org_id: 'b', doc_date: '2026-08-12', weight_kg: 300 }];
_ucSort = 'kg_desc';
t('stranka z 0 kg se izpusti', imena(ucEvidencaData()).join(',') === 'Češka Koča', imena(ucEvidencaData()));

console.log('\n  ' + pass + ' ok, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
