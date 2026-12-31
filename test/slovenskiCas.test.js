// Ure in dnevi v portalu so slovenski ne glede na časovni pas naprave: slo() za prikaz, izSlo() za vpisano uro.
// Zagon: node --test test/slovenskiCas.test.js   (PORTAL=… za drugo kopijo portal.js)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(process.env.PORTAL || path.join(__dirname, '..', 'portal.js'), 'utf8');
function grab(ime) {
  const i = src.indexOf('\n  function ' + ime + '('); assert.ok(i >= 0, ime);
  let g = 0, j = src.indexOf('{', i); for (; j < src.length; j++) { if (src[j] === '{') g++; else if (src[j] === '}' && !--g) break; }
  return src.slice(i, j + 1);
}
eval(['isoLokalno', 'sloZamik', 'slo', 'izSlo', 'danLocal', 'hmLocal', 'vuDanPlus'].map(grab).join('\n'));
const LJ = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Ljubljana', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const PASOVI = ['Europe/Ljubljana', 'UTC', 'Europe/London', 'Europe/Istanbul', 'Asia/Dubai', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney', 'Pacific/Auckland', 'Pacific/Honolulu', 'Asia/Kolkata'];
for (const pas of PASOVI) test(pas, () => {
  process.env.TZ = pas;
  let razlik = 0;
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 11, 31); t += 67 * 6e4) {
    const prav = LJ.format(t);                       // 2026-12-29 06:00
    const d = slo(t), kaze = danLocal(t) + ' ' + hmLocal(t);
    if (kaze !== prav) { razlik++; if (pas === 'Europe/Ljubljana') assert.fail(prav + ' / ' + kaze); }   // drugje sme odstopati le ura, ki je v pasu naprave ob premiku ure ni
    const nazaj = +izSlo(prav.replace(' ', 'T') + ':00'), min = t - t % 6e4;
    if (nazaj !== min) assert.ok(Math.abs(nazaj - min) === 36e5 && / 02:/.test(prav) && /-10-/.test(prav), pas + ' ' + prav);   // dvakratna ura ob koncu poletnega časa
  }
  assert.ok(razlik <= 4, pas + ': ' + razlik);
  assert.strictEqual(vuDanPlus('2026-12-31', 1), '2027-01-01'); assert.strictEqual(vuDanPlus('2026-03-29', -1), '2026-03-28');
  assert.strictEqual(izSlo('2026-12-29T00:00:00').toISOString(), '2026-12-28T23:00:00.000Z'); assert.strictEqual(izSlo('2026-07-01T06:00:00').toISOString(), '2026-07-01T04:00:00.000Z');
  assert.strictEqual(izSlo('2026-03-29T02:30:00').toISOString(), '2026-03-29T01:30:00.000Z');   // ura, ki je ni: kot v brskalniku v Sloveniji
});
