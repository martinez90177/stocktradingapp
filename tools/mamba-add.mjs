// Adds one of Mamba's posts to mamba/calls.json, after checking that it reads like one.
// Used by the daily "mamba-levels" scheduled task, and by hand.
//
//   node tools/mamba-add.mjs status
//   node tools/mamba-add.mjs morning 2026-12-14 09:27 --over 26700,26747.25,26815 --under 26600,26540,26500
//   node tools/mamba-add.mjs evening 2026-12-22 17:57 --title "MNQ levels for tonight:" --levels 27663,27797 --setup 27946.5,28017.75 --note "..."
//   node tools/mamba-add.mjs allhit 2026-12-23 09:42
//
// A night post counts only if it opens with "MNQ levels for tonight"; --title is its first line, word for word.
// Dates are the day he posted, times are Eastern, 24-hour. A post already saved is left
// alone; one saved with different numbers is refused unless --replace is given.
import fs from 'node:fs';

const FILE = new URL('../mamba/calls.json', import.meta.url);
const db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const [cmd, date, time, ...rest] = process.argv.slice(2);
const die = (m) => { console.error('NOT SAVED: ' + m); process.exit(1); };
const flag = (n) => { const i = rest.indexOf('--' + n); return i < 0 ? null : rest[i + 1]; };
const nums = (n) => { const v = flag(n); if (v == null) return null; const a = v.split(',').map(Number); if (a.some((x) => !(x > 0))) die(`--${n} has something that isn't a price: ${v}`); return a; };

if (cmd === 'status') {
  const m = db.days.filter((d) => d.over).map((d) => d.date), e = db.days.filter((d) => d.evening).map((d) => d.date);
  console.log(`last morning post: ${m.at(-1)} (${m.length} saved)\nlast evening post: ${e.at(-1)} (${e.length} saved)`);
  process.exit(0);
}
if (!['morning', 'evening', 'allhit'].includes(cmd)) die('first word must be status, morning, evening or allhit');
if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || Number.isNaN(Date.parse(date))) die('date must be YYYY-MM-DD');
if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '')) die('time must be HH:MM, 24-hour Eastern');
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
if (date > today) die('that date is in the future');
const wd = new Date(date + 'T12:00:00Z').getUTCDay();

/** Every number has to be near where MNQ really traded around then: catches typos and SPY or NQ-adjacent mixups. */
function nearMarket(levels) {
  const dir = new URL('../futures/MNQ/', import.meta.url);
  const f = fs.readdirSync(dir).filter((n) => /^\d{4}/.test(n) && n.slice(0, 10) <= date).sort().at(-1);
  if (!f) return;
  const px = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')).bars.at(-1)[4];
  const bad = levels.filter((p) => Math.abs(p / px - 1) > 0.06);
  if (bad.length) die(`${bad.join(', ')} is more than 6% from MNQ (${px} on ${f.slice(0, 10)}). Read the post again.`);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let d = db.days.find((x) => x.date === date);
const fresh = !d;
if (!d) d = { date, entries: [] };

if (cmd === 'allhit') {
  if (!d.over) die('no morning post saved for that day');
  if (d.allHit) { console.log('already saved'); process.exit(0); }
  d.allHit = time;
} else if (cmd === 'morning') {
  if (wd === 0 || wd === 6) die('that was a weekend');
  if (time < '06:00' || time > '12:00') die('a morning post comes between 6 AM and noon');
  const over = nums('over'), under = nums('under');
  if (over?.length !== 3 || under?.length !== 3) die('needs --over entry,pt1,pt2 and --under entry,pt1,pt2');
  if (!(over[0] < over[1] && over[1] < over[2])) die('Over targets must rise');
  if (!(under[0] > under[1] && under[1] > under[2])) die('Under targets must fall');
  if (over[0] <= under[0]) die('the Over entry must be above the Under entry');
  nearMarket([...over, ...under]);
  if (d.over) {
    if (same([d.over, d.under], [over, under])) { console.log('already saved'); process.exit(0); }
    if (!rest.includes('--replace')) die(`${date} is saved with other numbers: ${JSON.stringify([d.over, d.under])}. Pass --replace if he edited the post.`);
  }
  Object.assign(d, { posted: time, over, under });
} else {
  if (wd === 6 || wd === 5) die('he has no evening session to post for on a Friday or Saturday');
  if (!/^MNQ levels for tonight\s*:?\s*$/i.test((flag('title') || '').trim())) die('a night post must open with "MNQ levels for tonight"; pass its first line as --title. Anything else is not his night levels');
  if (time < '15:00') die('an evening post comes after 3 PM');
  const levels = nums('levels'), setup = nums('setup'), note = flag('note');
  if (!levels || levels.length < 2) die('needs --levels with at least two prices');
  if (setup && setup.length !== 2) die('--setup is two prices: from,to');
  nearMarket([...levels, ...(setup || [])]);
  const ev = { posted: time, levels, ...(setup ? { setup } : {}), ...(note ? { note } : {}) };
  if (d.evening) {
    if (same(d.evening.levels, levels)) { console.log('already saved'); process.exit(0); }
    if (!rest.includes('--replace')) die(`${date} evening is saved with other numbers. Pass --replace if he edited the post.`);
  }
  d.evening = ev;
}
if (fresh) db.days.push(d);
db.days.sort((a, b) => a.date.localeCompare(b.date));
const { days, ...head } = db;
const out = JSON.stringify(head, null, 2).replace(/\n}$/, '') + ',\n  "days": [\n' + days.map((x) => '    ' + JSON.stringify(x)).join(',\n') + '\n  ]\n}\n';
JSON.parse(out);
fs.writeFileSync(FILE, out);
console.log(`saved ${cmd} ${date} ${time}`);
