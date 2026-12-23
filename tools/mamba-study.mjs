// Replays each of Mamba's morning MNQ posts against the 1-minute bars and prints
// how price behaved at his levels: where price was when he posted, how each
// entry level was reached, how far it went against you before PT1, and how long
// that took. Also checks his own entries. Usage: node tools/mamba-study.mjs [--json]
import fs from 'node:fs';

const calls = JSON.parse(fs.readFileSync(new URL('../mamba/calls.json', import.meta.url)));
const asJson = process.argv.includes('--json');

const etParts = (t) => {
  const s = new Date(t * 1000).toLocaleString('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
  return s;
};
const loadBars = (date) => {
  const f = new URL(`../futures/MNQ/${date}.json`, import.meta.url);
  if (!fs.existsSync(f)) return null;
  return JSON.parse(fs.readFileSync(f)).bars.map(([t, o, h, l, c]) => ({ t, hm: etParts(t), o, h, l, c }));
};
// bars of the day session (bars run 18:00 previous evening -> 17:00)
const fromTime = (bars, hm) => {
  const i = bars.findIndex((b) => b.hm >= hm && b.hm < '17:00' && b.t > bars[0].t + 6 * 3600);
  return i < 0 ? bars.length : i;
};

// Walk forward from bar i0 for a trade at entry e in direction dir (+1 long, -1 short)
// that is "armed" when price trades through e. Returns what happened.
function walk(bars, i0, e, dir, pt1, pt2, endHm = '16:00') {
  let touch = -1;
  for (let i = i0; i < bars.length && bars[i].hm < endHm; i++) {
    const b = bars[i];
    if (b.l <= e && b.h >= e) { touch = i; break; }
    // gap through the level between bars counts as a touch too
    if (i > i0 && ((bars[i - 1].c < e && b.l > e) || (bars[i - 1].c > e && b.h < e))) { touch = i; break; }
  }
  if (touch < 0) return { touched: false };
  // approach: did price come into the level from the "breakout" side or the "retest" side?
  // For an Over long: coming up from below = breakout; coming down from above = retest.
  const before = bars[Math.max(i0, touch - 1)].c;
  const approach = dir > 0 ? (before < e ? 'from below (breakout)' : 'from above (pullback/retest)')
                           : (before > e ? 'from above (breakdown)' : 'from below (pullback/retest)');
  let mae = 0, hit1 = -1, hit2 = -1, stop10 = -1, stop20 = -1, beStop = -1, maxFav = 0;
  for (let i = touch; i < bars.length && bars[i].hm < endHm; i++) {
    const b = bars[i];
    const adv = dir > 0 ? e - b.l : b.h - e;
    const fav = dir > 0 ? b.h - e : e - b.l;
    if (hit1 < 0) {
      mae = Math.max(mae, adv);
      if (stop10 < 0 && adv >= 10) stop10 = i;
      if (stop20 < 0 && adv >= 20) stop20 = i;
    }
    // his breakeven rule: once 10 pts in profit, stop moves to entry
    if (maxFav >= 10 && beStop < 0 && hit1 < 0 && adv >= 0 && i > touch) beStop = i;
    maxFav = Math.max(maxFav, fav);
    if (hit1 < 0 && (dir > 0 ? b.h >= pt1 : b.l <= pt1)) hit1 = i;
    if (hit2 < 0 && (dir > 0 ? b.h >= pt2 : b.l <= pt2)) { hit2 = i; break; }
  }
  const m = (i) => (i < 0 ? null : i - touch);
  return {
    touched: true, at: bars[touch].hm, approach,
    maeBeforePT1: +mae.toFixed(2),
    pt1: hit1 < 0 ? null : bars[hit1].hm, minsToPT1: m(hit1),
    pt2: hit2 < 0 ? null : bars[hit2].hm,
    stop10First: stop10 >= 0 && (hit1 < 0 || stop10 < hit1),
    stop20First: stop20 >= 0 && (hit1 < 0 || stop20 < hit1),
    breakevenOutBeforePT1: beStop >= 0 && (hit1 < 0 || beStop < hit1),
  };
}

const out = [];
for (const d of calls.days.filter((x) => x.over)) {
  const bars = loadBars(d.date);
  if (!bars) continue;
  const iPost = fromTime(bars, d.posted);
  const iOpen = fromTime(bars, '09:30');
  const atPost = bars[Math.min(iPost, bars.length - 1)].c;
  const day = { date: d.date, posted: d.posted, priceAtPost: atPost,
    gapToOver: +(d.over[0] - atPost).toFixed(2), gapToUnder: +(atPost - d.under[0]).toFixed(2),
    over: walk(bars, iPost, d.over[0], +1, d.over[1], d.over[2]),
    under: walk(bars, iPost, d.under[0], -1, d.under[1], d.under[2]),
    entries: [] };
  // where the 09:30-09:35 range was
  const first5 = bars.slice(iOpen, iOpen + 5);
  day.openRange = [Math.min(...first5.map((b) => b.l)), Math.max(...first5.map((b) => b.h))];
  for (const e of d.entries) {
    const i = fromTime(bars, e.time);
    if (i >= bars.length) { day.entries.push({ ...e, note2: 'no bars' }); continue; }
    const b = bars[i];
    const dir = e.side === 'long' ? 1 : -1;
    // what happened over the next 30 min
    const nxt = bars.slice(i, i + 30);
    const worst = dir > 0 ? e.price - Math.min(...nxt.map((x) => x.l)) : Math.max(...nxt.map((x) => x.h)) - e.price;
    const best = dir > 0 ? Math.max(...nxt.map((x) => x.h)) - e.price : e.price - Math.min(...nxt.map((x) => x.l));
    // how price got there: last 10 minutes high/low
    const prev = bars.slice(Math.max(0, i - 10), i);
    day.entries.push({ ...e, barAtTime: [b.o, b.h, b.l, b.c], prev10: [Math.min(...prev.map((x) => x.l)), Math.max(...prev.map((x) => x.h))], worst30: +worst.toFixed(2), best30: +best.toFixed(2) });
  }
  out.push(day);
}

// ---- entry styles compared --------------------------------------------------
// For each side's entry level, from the post time to 11:30:
//  touch  = buy/sell the first time price touches the level
//  chase  = enter at the close of the first 1-min bar that closes beyond the level
//  retest = after a bar closes beyond the level, enter when price comes back to it
// Each trade: stop S points, target PT1. Bar that hits both counts as a loss.
let lastPts = 0;
function trade(bars, i, entry, dir, stop, pt1, end) {
  lastPts = 0;
  const win = () => { lastPts = Math.abs(pt1 - entry); return 'W'; };
  const loss = () => { lastPts = -stop; return 'L'; };
  // On the fill bar we can't tell what came first, so judge it by its close only.
  const f = bars[i];
  if (f && (dir > 0 ? f.c <= entry - stop : f.c >= entry + stop)) return loss();
  if (f && (dir > 0 ? f.c >= pt1 : f.c <= pt1)) return win();
  for (let k = i + 1; k < end; k++) {
    const b = bars[k];
    const bad = dir > 0 ? b.l <= entry - stop : b.h >= entry + stop;
    const good = dir > 0 ? b.h >= pt1 : b.l <= pt1;
    if (bad) return loss();
    if (good) return win();
  }
  return '-';
}
function styles(bars, iPost, lv, dir, stop, endHm = '11:30') {
  const [e, pt1] = lv;
  let end = bars.findIndex((b, k) => k > iPost && b.hm >= endHm); if (end < 0) end = bars.length;
  const res = {};
  // touch
  let t = -1;
  for (let k = iPost; k < end; k++) if (bars[k].l <= e && bars[k].h >= e) { t = k; break; }
  res.touch = t < 0 ? null : trade(bars, t, e, dir, stop, pt1, end); res.touchPts = lastPts;
  // chase: first close beyond
  let c = -1;
  for (let k = iPost; k < end; k++) if (dir > 0 ? bars[k].c > e : bars[k].c < e) { c = k; break; }
  if (c < 0) { res.chase = res.retest = null; return res; }
  const ce = bars[c].c;
  res.chaseFrom = +(Math.abs(ce - e)).toFixed(2);
  lastPts = 0; res.chase = Math.abs(ce - pt1) < 1 || (dir > 0 ? ce >= pt1 : ce <= pt1) ? 'past PT1' : trade(bars, c + 1, ce, dir, stop, pt1, end); res.chasePts = lastPts;
  // retest: after break, price returns to the level (before PT1 already gone? still allowed)
  let r = -1;
  for (let k = c + 1; k < end; k++) if (dir > 0 ? bars[k].l <= e : bars[k].h >= e) { r = k; break; }
  res.retestAt = r < 0 ? null : bars[r].hm;
  lastPts = 0; res.retest = r < 0 ? 'no retest' : trade(bars, r, e, dir, stop, pt1, end); res.retestPts = lastPts;
  // did PT1 print between the break and the retest (i.e. the move left without you)?
  if (r < 0 || r > c + 1) {
    const upto = r < 0 ? end : r;
    res.ranWithoutRetest = bars.slice(c + 1, upto).some((b) => (dir > 0 ? b.h >= pt1 : b.l <= pt1));
  }
  return res;
}
const tally = {};
const STOPS = [15, 25, 40];
const rows = [];
for (const d of calls.days.filter((x) => x.over)) {
  const bars = loadBars(d.date); if (!bars) continue;
  for (const after of ['post', '09:35']) {
    const iPost = fromTime(bars, after === 'post' ? d.posted : (d.posted > '09:35' ? d.posted : '09:35'));
    for (const [side, lv, dir] of [['over', d.over, 1], ['under', d.under, -1]]) {
      for (const s of STOPS) {
        const r = styles(bars, iPost, lv, dir, s);
        if (s === 25) rows.push({ date: d.date, after, side, ...r });
        for (const st of ['touch', 'chase', 'retest']) {
          const key = `${after} stop${s} ${st}`;
          tally[key] ??= { W: 0, L: 0, other: 0, pts: 0 };
          tally[key].pts += r[st + 'Pts'] || 0;
          const v = r[st];
          if (v === 'W') tally[key].W++; else if (v === 'L') tally[key].L++; else if (v) tally[key].other++;
        }
      }
    }
  }
}

if (asJson) { console.log(JSON.stringify({ days: out, styles: rows, tally }, null, 1)); process.exit(0); }
if (process.argv.includes('--styles')) {
  console.log('\nper day (stop 25):');
  for (const r of rows) console.log(`${r.date} from ${r.after.padEnd(5)} ${r.side.padEnd(5)} touch ${r.touch ?? 'n/a'}  chase ${r.chase ?? 'n/a'} (${r.chaseFrom ?? '-'} pts past)  retest ${r.retest ?? 'n/a'} ${r.retestAt ?? ''}${r.ranWithoutRetest ? '  [PT1 printed before any retest]' : ''}`);
  console.log('\ntotals (W = PT1 before stop, L = stop first, other = no fill/no result/past PT1):');
  for (const [k, v] of Object.entries(tally)) console.log(k.padEnd(28), `W ${v.W}  L ${v.L}  other ${v.other}  net ${v.pts.toFixed(0)} pts (${(v.pts / Math.max(1, v.W + v.L)).toFixed(1)}/trade)`);
  process.exit(0);
}
for (const d of out) {
  console.log(`\n${d.date}  posted ${d.posted}  price ${d.priceAtPost}  (Over is ${d.gapToOver} above, Under is ${d.gapToUnder} below)  open range ${d.openRange.join('-')}`);
  for (const k of ['over', 'under']) {
    const w = d[k];
    if (!w.touched) { console.log(`  ${k}: never reached`); continue; }
    console.log(`  ${k}: reached ${w.at} ${w.approach}; went ${w.maeBeforePT1} against before PT1; PT1 ${w.pt1 ?? 'NO'} (${w.minsToPT1 ?? '-'}m) PT2 ${w.pt2 ?? 'NO'}; 10pt stop out first: ${w.stop10First}; 20pt: ${w.stop20First}; BE-stopped before PT1: ${w.breakevenOutBeforePT1}`);
  }
  for (const e of d.entries) console.log(`  HIS ${e.side} ${e.price} @${e.time}: bar ${e.barAtTime?.join('/')} prev10m ${e.prev10?.join('-')}  next30m worst -${e.worst30} best +${e.best30}  ${e.note ?? ''}`);
}
