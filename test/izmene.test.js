// Izmene iz vpisov prihod/odhod: pozabljena kartica pokvari le svoj dan, dolge izmene in izmene čez polnoč ostanejo cele.
// Enako pravilo ima funkcija punch.  Zagon:  node test/izmene.test.js
process.env.TZ = 'Europe/Ljubljana';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(process.env.PORTAL || path.join(__dirname, '..', 'portal.js'), 'utf8');
function grab(name) {
  const i = src.indexOf('  function ' + name + '(');
  if (i < 0) throw new Error('ni: ' + name);
  let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
}
eval(src.match(/ {2}var PRIS_NAJ_SEK = .*;/)[0] + grab('isoLokalno') + grab('sloZamik') + grab('slo') + grab('danLocal') + grab('hmLocal') + grab('izmenaMogoca') + grab('sekMed') + grab('izmene') + grab('izmenaTece'));

let pass = 0, fail = 0;
const t = (n, dobljeno, cakam) => { const c = JSON.stringify(dobljeno) === JSON.stringify(cakam); if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + '  -> ' + JSON.stringify(dobljeno)); } };
const V = s => s.split(', ').map((x, i) => { const [type, dan, ura] = x.split(' '); return { id: i, type, ts: new Date('2026-12-' + dan + 'T' + ura + ':00').toISOString() }; });
const kratko = s => izmene(V(s)).map(x => x.dan.slice(8) + ' ' + (x.in ? hmLocal(x.in.ts) : '…') + '–' + (x.out ? hmLocal(x.out.ts) : '…'));

t('običajen dan', kratko('in 08 07:00, out 08 15:02'), ['08 07:00–15:02']);
t('dolg dan 05:30–21:00', kratko('in 08 05:30, out 08 21:00'), ['08 05:30–21:00']);
t('čez polnoč', kratko('in 08 16:00, out 09 01:30, in 09 16:00, out 09 22:00'), ['08 16:00–01:30', '09 16:00–22:00']);
t('odvečen prihod med izmeno', kratko('in 08 07:00, in 08 07:05, out 08 15:00'), ['08 07:00–15:00']);
t('pozabljen odhod', kratko('in 08 07:00, in 09 07:00, out 09 15:00'), ['08 07:00–…', '09 07:00–15:00']);
t('pozabljen jutranji prihod pokvari le svoj dan', kratko('in 08 15:03, in 09 06:58, out 09 15:02, in 10 06:55, out 10 15:00'), ['08 15:03–…', '09 06:58–15:02', '10 06:55–15:00']);
t('ročno vpisan odhod čez polnoč do 16 h', kratko('in 08 09:00, out 09 00:30'), ['08 09:00–00:30']);
t('izmeni, ki se stikata, ob vsakem vrstnem redu zapisov', [[0, 1, 2, 3], [0, 2, 1, 3]].map(r => { const v = V('in 08 06:00, out 08 14:00, in 08 14:00, out 08 22:00'); return izmene(r.map(i => v[i])).map(x => x.sek / 3600); }), [[8, 8], [8, 8]]);
t('sekunde kartice: trajanje je razlika izpisanih minut', izmene([{ type: 'in', ts: '2026-12-08T05:18:50Z' }, { type: 'out', ts: '2026-12-08T13:33:10Z' }]).map(x => [hmLocal(x.in.ts), hmLocal(x.out.ts), x.sek / 60]), [['06:18', '14:33', 495]]);
t('odhod po več kot 16 h nima para', kratko('in 08 07:00, out 09 07:00'), ['08 07:00–…', '09 …–07:00']);
t('odhod brez prihoda ostane viden', kratko('out 08 08:00, in 08 14:25, out 08 14:34'), ['08 …–08:00', '08 14:25–14:34']);
t('isti odhod, zapisan dvakrat, se ne šteje', kratko('in 08 07:00, out 08 15:00, out 08 15:00, out 09 07:01, out 09 07:01'), ['08 07:00–15:00', '09 …–07:01']);
t('odhod brez prihoda nima ur', izmene(V('out 08 08:00')).map(x => x.sek), [0]);
const zdaj = Date.now; const ob = (iso, prihod) => { Date.now = () => +new Date(iso); const s = izmenaTece({ ts: new Date(prihod).toISOString() }); Date.now = zdaj; return Math.round(s / 360) / 10; };
t('teče isti dan po 14 h', ob('2026-12-08T21:00:00', '2026-12-08T07:00:00'), 14);
t('teče čez polnoč po 9 h', ob('2026-12-09T01:00:00', '2026-12-08T16:00:00'), 9);
t('naslednje jutro ne teče več', ob('2026-12-09T06:50:00', '2026-12-08T15:03:00'), 0);
t('prihod v prihodnosti ne teče', ob('2026-12-08T06:50:00', '2026-12-08T15:03:00'), 0);
console.log('\n  ' + pass + ' ok, ' + fail + ' fail'); if (fail) process.exit(1);
