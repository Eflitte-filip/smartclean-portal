// Leto datuma, vtipkanega brez letnice: velja najbližji tak dan, konec obdobja je prvi tak dan po začetku.
// Zagon:  node test/datum.test.js
process.env.TZ = 'Europe/Ljubljana';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(process.env.PORTAL || path.join(__dirname, '..', 'portal.js'), 'utf8');
function grab(name) {
  const i = src.indexOf('  function ' + name + '(');
  if (i < 0) throw new Error('ni: ' + name);
  let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
}
let DANES = '', OD = '';
const danes10 = () => DANES, document = { querySelector: () => ({ value: OD }) };
eval(src.match(/ {2}var LIST_NAPREJ = .*;/)[0] + src.match(/ {2}var DATUM_PARI = .*;/)[0] + grab('isoLokalno') + grab('vuDanPlus') + grab('datumPar') + grab('datumLeto'));

let pass = 0, fail = 0;
const t = (n, dobljeno, cakam) => { const c = JSON.stringify(dobljeno) === JSON.stringify(cakam); if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + '  -> ' + JSON.stringify(dobljeno) + '  (prav: ' + JSON.stringify(cakam) + ')'); } };
// V polju piše v0, človek vtipka dan in mesec (»31 12«) ali samo mesec (»12«); brskalnik obdrži leto. od = začetek obdobja.
const vpis = (danes, polje, v0, tipke, od, dodatno) => {
  DANES = danes; OD = od || '';
  const [a, b] = tipke.split(' '), p = { type: b ? 'date' : 'month', _odNov: !!(dodatno && dodatno.odNov), _dat: Object.assign({ bil: v0, v0, tip: true }, dodatno), matches: s => s.split(',').some(x => polje.split(',').includes(x)), closest: () => null };
  p.value = v0.slice(0, 4) + '-' + (b ? b + '-' + a : a);
  const x = p.value = datumLeto(p), y = datumLeto(p);
  return x === y ? x : x + ' ≠ ' + y;   // drugi pregled ne sme spremeniti ničesar
};
const LIST = '[data-datum]', URE = '.vu-dan-in', MESEC = '#ucDonutMesec', DAN = '#prisDatum', CENA = '.ae-od', VOZNJA = '[data-zacetek]', KONEC = '[data-konec]', REDNA = '[data-konec],[data-redna]';

const surovo = v => { DANES = '2027-01-04'; return datumLeto({ type: 'date', value: v, _dat: { bil: '2027-01-04', v0: '2027-01-04', tip: true, rocno: true }, matches: s => s.split(',').includes(LIST), closest: () => null }); };
t('leto z dvema števkama; ena sama ali 12 ni leto', ['0026-12-31', '0002-12-31', '0012-01-31', '2025-12-31'].map(surovo), ['2026-12-31', '0002-12-31', '0012-01-31', '2025-12-31']);
t('list januarja za december', vpis('2027-01-02', LIST, '2027-01-02', '31 12'), '2026-12-31');
t('list januarja za januar', vpis('2027-01-02', LIST, '2027-01-02', '01 01'), '2027-01-01');
t('list decembra za 1. januar', vpis('2026-12-29', LIST, '2026-12-29', '01 01'), '2027-01-01');
t('star list: popravljen le dan', vpis('2026-12-29', LIST, '2025-11-20', '21 11'), '2025-11-21');
t('sredi leta', ['15 06', '30 06', '01 07', '01 01'].map(x => vpis('2026-07-01', LIST, '2026-07-01', x)), ['2026-06-15', '2026-06-30', '2026-07-01', '2026-01-01']);
t('po zavrnjenem datumu v prihodnosti', vpis('2027-01-02', LIST, '2027-12-31', '31 12'), '2026-12-31');
t('leto vpiše človek', vpis('2027-01-02', LIST, '2027-01-02', '31 12', '', { rocno: true }), '2027-12-31');
t('dan iz koledarja', vpis('2027-01-02', LIST, '2027-01-02', '31 12', '', { tip: false }), '2027-12-31');
t('letnica z dvema števkama', vpis('2027-01-02', LIST, '0026', '31 12', '', { v0: '2027-01-02', rocno: true }), '2026-12-31');
t('29. februar', [vpis('2028-03-10', LIST, '2028-03-10', '29 02'), vpis('2028-12-10', LIST, '2028-12-10', '29 02')], ['2028-02-29', '2028-02-29']);
t('ure: december marca, prihodnji dan ostane (in se zavrne)', ['31 12', '28 03', '09 03'].map(x => vpis('2027-03-10', URE, '2027-03-10', x)), ['2026-12-31', '2027-03-28', '2027-03-09']);
t('ure decembra nikoli v prihodnji januar', vpis('2026-12-29', URE, '2026-12-29', '05 01'), '2026-01-05');
t('mesec: zadnji tak mesec', ['12', '04', '03', '02'].map(x => vpis('2027-03-10', MESEC, '2027-03', x)), ['2026-12', '2026-04', '2027-03', '2027-02']);
t('mesec v prisotnosti', vpis('2027-01-02', DAN, '2027-01', '12'), '2026-12');
t('listi za vpis ur za januar', vpis('2026-12-29', '.ur-mesec', '2026-12', '01'), '2027-01');
t('cena velja od', [vpis('2026-12-29', CENA, '2027-01-01', '01 12'), vpis('2026-10-10', CENA, '2026-10-01', '01 01'), vpis('2027-01-05', CENA, '2027-01-01', '01 02')], ['2026-12-01', '2027-01-01', '2027-02-01']);
t('vožnja: začetek', [['2026-12-10', '05 01'], ['2027-01-02', '31 12'], ['2027-01-02', '15 06'], ['2026-12-10', '20 11']].map(x => vpis(x[0], VOZNJA, x[0], x[1])), ['2027-01-05', '2026-12-31', '2027-06-15', '2026-11-20']);
const PRAZNO = { bil: '' }, NOV = { odNov: true };
t('vožnja: konec je prvi tak dan po začetku', [['2026-12-10', '31 03', '2027-01-05'], ['2027-01-02', '31 12', '2027-01-05'], ['2027-01-15', '30 11', '2027-01-19']].map(x => vpis(x[0], KONEC, x[0], x[1], x[2], PRAZNO)), ['2027-03-31', '2027-12-31', '2027-11-30']);
t('nova vožnja: konec je po začetku, tik pred začetkom je napaka', [['2027-01-04', '23 12', '2027-01-12'], ['2026-12-29', '31 12', '2027-01-05'], ['2027-01-01', '31 12', '2027-01-05'], ['2027-01-15', '28 02', '2027-06-01'], ['2027-01-15', '18 01', '2027-01-19']].map(x => vpis(x[0], KONEC, x[0], x[1], x[2], PRAZNO)), ['2027-12-23', '2027-12-31', '2027-12-31', '2028-02-28', '2027-01-18']);
t('redna vožnja: konec tik pred odprtim dnem ne skoči v naslednje leto', [['2027-01-15', '18 01', '2027-01-19'], ['2027-01-15', '10 01', '2027-01-15'], ['2026-12-29', '31 12', '2027-01-05']].map(x => vpis(x[0], REDNA, x[0], x[1], x[2], PRAZNO)), ['2027-01-18', '2027-01-10', '2026-12-31']);
t('popravek izbranega konca: leto ostane', [vpis('2027-01-15', KONEC, '2028-06-30', '15 06', '2027-01-19'), vpis('2027-01-15', KONEC, '2028-06-30', '15 07', '2027-01-19'), vpis('2027-01-15', '#fakDo', '2026-12-31', '30 12', '2025-10-01'), vpis('2027-01-15', '#arhivDo', '2027-01-15', '14 01', '2026-01-01'), vpis('2027-01-15', '#fakDo', '2027-12-31', '30 12', '2026-01-01')], ['2028-06-15', '2028-07-15', '2026-12-30', '2027-01-14', '2027-12-30']);
t('pregled »od lani do danes«: »31 12« in »30 11« sta lanska', [vpis('2027-01-15', '#arhivDo', '2027-01-15', '31 12', '2026-01-01'), vpis('2027-01-15', '#fakDo', '2027-01-31', '30 11', '2026-01-01'), vpis('2027-01-15', '#arhivDo', '2027-01-15', '31 01', '2026-01-01')], ['2026-12-31', '2026-11-30', '2027-01-31']);
t('obdobje: »od« ni nikoli v prihodnosti', ['01 12', '01 03', '01 01'].map(x => vpis('2027-01-02', '#arhivOd', '2027-01-02', x)), ['2026-12-01', '2026-03-01', '2027-01-01']);
t('obdobje: »do« po začetku', [['31 03', '2026-03-01'], ['31 03', '2025-03-01'], ['31 12', '2026-12-01'], ['15 01', '2026-11-15']].map(x => vpis('2027-01-15', '#fakDo', '2027-01-15', x[0], x[1], NOV)), ['2026-03-31', '2025-03-31', '2026-12-31', '2027-01-15']);
t('obdobje: tekoče leto ostane celo', ['2027-01-15', '2026-12-31'].map(x => vpis('2027-01-15', '#fakDo', x, '31 12', '2027-01-01')), ['2027-12-31', '2027-12-31']);
t('obdobje: konec pred začetkom ostane (in se zavrne)', vpis('2026-12-29', '#fakDo', '2026-12-29', '09 12', '2026-12-10'), '2026-12-09');
t('obdobje brez začetka: konec tega meseca', vpis('2027-01-15', '#arhivDo', '2027-01-15', '31 01'), '2027-01-31');

// Vsak dan štirih let: kar človek misli, polje tudi zapiše (razen 29. februarja, ki ga v navadnem letu ni mogoče vtipkati)
const dni = [], napake = { list: [], ure: [], mesec: [], od: [], do: [] };
for (let d = '2025-07-01'; d < '2029-07-01'; d = vuDanPlus(d, 1)) dni.push(d);
const tipke = d => d.slice(8) + ' ' + d.slice(5, 7), prestopni = (d, leto) => /02-29$/.test(d) && d.slice(0, 4) !== leto;
dni.forEach((danes, i) => {
  const leto = danes.slice(0, 4);
  for (let n = -120; n <= 7; n++) {
    const d = vuDanPlus(danes, n); if (prestopni(d, leto)) continue;
    if (vpis(danes, LIST, danes, tipke(d)) !== d) napake.list.push(danes + ' ' + d);
    if (n < 1 && vpis(danes, URE, danes, tipke(d)) !== d) napake.ure.push(danes + ' ' + d);
  }
  for (let n = 0; n < 12; n++) { const m = isoLokalno(new Date(+leto, +danes.slice(5, 7) - 1 - n, 1)).slice(0, 7); if (vpis(danes, MESEC, danes.slice(0, 7), m.slice(5)) !== m) napake.mesec.push(danes + ' ' + m); }
  if (i % 5) return;
  for (let n = -330; n <= 0; n += 7) {
    const od = vuDanPlus(danes, n); if (prestopni(od, leto)) continue;
    if (vpis(danes, '#fakOd', danes, tipke(od)) !== od) napake.od.push(danes + ' ' + od);
    for (let k = n; k <= 0; k += 9) { const doo = vuDanPlus(danes, k); if (!prestopni(doo, leto) && vpis(danes, '#fakDo', danes, tipke(doo), od, NOV) !== doo) napake.do.push(danes + ' ' + od + ' ' + doo); }
  }
});
Object.keys(napake).forEach(k => t('vsak dan štirih let: ' + k, [napake[k].length].concat(napake[k].slice(0, 3)), [0]));
console.log('\n  ' + pass + ' ok, ' + fail + ' fail'); if (fail) process.exit(1);
