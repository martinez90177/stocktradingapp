// Adds one of Mamba's posts to mamba/calls.json, after checking that it reads like one.
// Used by the daily "mamba-levels" scheduled task, and by hand.
//
//   node tools/mamba-add.mjs status
//   node tools/mamba-add.mjs morning 2026-12-14 09:27 --over 26700,26747.25,26815 --under 26600,26540,26500
//   node tools/mamba-add.mjs evening 2026-12-22 17:57 --title "MNQ levels for tonight:" --levels 27663,27797 --setup 27946.5,28017.75 --note "..."
//   node tools/mamba-add.mjs allhit 2026-12-23 09:42
//   node tools/mamba-add.mjs spy 2026-12-28 09:25 --over 738,739,739.68 --under 735.49,735,734.44
//   node tools/mamba-add.mjs pivot 2026-12-18 10:37 --sym SPY --from 720 --to 718.48      (no target given: --dir up or down)
//   node tools/mamba-add.mjs play 2026-12-28 13:31 --sym SPY --contract 739c --price 0.2  (--exp 1dte or week, --add)
//
// pivot and play take one ticker a call, and only tickers the practice pages have. NQ is saved as MNQ.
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
  const last = (k) => { const a = db.days.flatMap((d) => [].concat(d[k] || []).map((x) => d.date + ' ' + (x.time || x.posted))).sort(); return `${a.at(-1)} (${a.length} saved)`; };
  console.log(`last SPY levels: ${last('spy')}\nlast pivot: ${last('pivots')}\nlast option buy: ${last('plays')}`);
  console.log(`last morning post: ${m.at(-1)} (${m.length} saved)\nlast evening post: ${e.at(-1)} (${e.length} saved)`);
  process.exit(0);
}
if (!['morning', 'evening', 'allhit', 'spy', 'pivot', 'play'].includes(cmd)) die('first word must be status, morning, evening, allhit, spy, pivot or play');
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
/** The same check for a stock, against its latest recorded day. `far` is how much room to leave, as a share of the price. */
function nearStock(sym, levels, far) {
  const dir = new URL(`../sessions/${sym}/`, import.meta.url);
  const f = fs.readdirSync(dir).filter((n) => /^\d{4}/.test(n) && n.slice(0, 10) <= date).sort().at(-1);
  if (!f) return;
  const px = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')).bars.at(-1)[3];
  const bad = levels.filter((p) => Math.abs(p / px - 1) > far);
  if (bad.length) die(`${bad.join(', ')} is too far from ${sym} (${px} on ${f.slice(0, 10)}). Read the post again.`);
}
/** The ticker, if a practice page has it. One it doesn't have is skipped, not an error. */
function ticker() {
  const t = (flag('sym') || '').toUpperCase(), sym = t === 'NQ' ? 'MNQ' : t;
  if (!/^[A-Z]{1,5}$/.test(sym)) die('needs --sym');
  if (sym !== 'MNQ' && !fs.existsSync(new URL(`../sessions/${sym}/`, import.meta.url))) { console.log(`skipped: ${sym} is not on the practice pages`); process.exit(0); }
  return sym;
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
} else if (cmd === 'spy') {
  if (wd === 0 || wd === 6) die('that was a weekend');
  if (time < '06:00' || time > '12:00') die('SPY levels come between 6 AM and noon');
  const over = nums('over'), under = nums('under');
  if (over?.length !== 3 || under?.length !== 3) die('needs --over entry,pt1,pt2 and --under entry,pt1,pt2');
  if (!(over[0] < over[1] && over[1] < over[2])) die('Over targets must rise');
  if (!(under[0] > under[1] && under[1] > under[2])) die('Under targets must fall');
  if (over[0] <= under[0]) die('the Over entry must be above the Under entry');
  nearStock('SPY', [...over, ...under], 0.05);
  if (d.spy) {
    if (same([d.spy.over, d.spy.under], [over, under])) { console.log('already saved'); process.exit(0); }
    if (!rest.includes('--replace')) die(`${date} SPY levels are saved with other numbers. Pass --replace if he edited the post.`);
  }
  d.spy = { posted: time, over, under };
} else if (cmd === 'pivot') {
  if (wd === 0 || wd === 6) die('that was a weekend');
  if (time < '09:00' || time > '16:00') die('a pivot counts only during the trading day, 9 AM to 4 PM');
  const sym = ticker(), from = nums('from'), to = nums('to'), dir = flag('dir');
  if (from?.length !== 1 || (to && to.length !== 1)) die('needs one --from and one --to');
  if (!to && !['up', 'down'].includes(dir)) die('with no --to, needs --dir up or down');
  if (to && to[0] === from[0]) die('--from and --to are the same');
  const both = [...from, ...(to || [])];
  if (to && Math.abs(to[0] / from[0] - 1) > 0.04) die('the target is more than 4% away: that is a swing setup or a typo, not a pivot');
  if (sym === 'MNQ') nearMarket(both); else nearStock(sym, both, sym === 'SPY' || sym === 'QQQ' ? 0.06 : 0.15);
  if (sym === 'MNQ' && !d.over) {      // no morning list that day: the futures page shows it as a callout
    if (!to) die('an MNQ pivot needs --to on a day with no morning list');
    const list = (d.callouts ??= []);
    if (list.some((c) => c.time === time && c.from === from[0] && c.to === to[0])) { console.log('already saved'); process.exit(0); }
    list.push({ time, from: from[0], to: to[0], src: 'setups-pivots' });
    list.sort((a, b) => a.time.localeCompare(b.time));
  } else {
    const list = (d.pivots ??= []), p = { time, sym, from: from[0], ...(to ? { to: to[0] } : { dir }) };
    const i = list.findIndex((x) => x.time === time && x.sym === sym && x.from === p.from);
    if (i >= 0) {
      if (same(list[i], p)) { console.log('already saved'); process.exit(0); }
      if (!rest.includes('--replace')) die('that pivot is saved with another target. Pass --replace if he edited the post.');
      list[i] = p;
    } else list.push(p);
    list.sort((a, b) => a.time.localeCompare(b.time));
  }
} else if (cmd === 'play') {
  if (wd === 0 || wd === 6) die('that was a weekend');
  if (time < '09:30' || time > '16:15') die('an option buy happens while the market is open');
  const sym = ticker(), c = /^(\d+(?:\.\d+)?)([cp])$/i.exec(flag('contract') || ''), price = nums('price'), exp = flag('exp');
  if (sym === 'MNQ') die('this is for options, not futures');
  if (!c) die('--contract looks like 739c or 335.5p');
  if (price?.length !== 1) die('needs one --price, what he paid');
  if (exp && !['1dte', 'week'].includes(exp)) die('--exp is 1dte or week; leave it out for same-day');
  const strike = +c[1];
  nearStock(sym, [strike], 0.15);
  if (price[0] > strike * 0.15) die('that price is too high for an option. Read the post again.');
  const p = { time, sym, strike, type: c[2].toLowerCase() === 'c' ? 'call' : 'put', price: price[0], ...(rest.includes('--add') ? { add: 1 } : {}), ...(exp ? { exp } : {}) };
  const list = (d.plays ??= []);
  if (list.some((x) => x.time === time && x.sym === sym && x.strike === strike && x.type === p.type && x.price === p.price)) { console.log('already saved'); process.exit(0); }
  list.push(p);
  list.sort((a, b) => a.time.localeCompare(b.time));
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
