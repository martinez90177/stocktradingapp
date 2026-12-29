// Mamba posts for SPY; this puts the same levels on MES. No fixed formula: the gap between the two moves every
// day (and jumps when the contract rolls), so each post is placed by the candles themselves. The SPY and MES
// candles that closed at the same minute in the hour before the post are lined up, and the middle of those
// matches says where a SPY price sits on MES right then.
//
// The gap also drifts a little through the day, so after the open it is measured again every 5 minutes from the
// last 20 candles that had closed by then, and the levels move only when they are at least 0.4 points off. Nothing
// later than the replay's clock is ever used: the page takes each new fit when its minute comes.
//
// Checked 2026-12-29 on 48 days, 229 first touches of a level: nine in ten within 0.6 points, 2 more than 1 point off
// (morning placement alone: 0.7 and 9). The worst, 2.45 on 2026-10-20 at 9:50, was a one-minute SPY spike MES never
// made; the line itself was about 0.25 off. A plain "times ten" is off by about 45.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const et = (t) => { const p = Object.fromEntries(FMT.formatToParts(t * 1000).map((x) => [x.type, x.value])); return [`${p.year}-${p.month}-${p.day}`, +p.hour * 60 + +p.minute]; };
const min = (s) => +s.slice(0, 2) * 60 + +s.slice(3);
const mid = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
const tick = (p) => Math.round(p * 4) / 4;

/** Same-minute closes of the two, as [minute the candle ended, MES / SPY]. SPY's pre-market comes in 5-minute candles. */
function matches(date, spy, mes) {
  const at = new Map(), out = [];
  for (const b of mes.bars) { const [d, m] = et(b[0]); if (d === date) at.set(m, b[4]); }
  const add = (m, c) => { if (at.has(m) && c > 0) out.push([m + 1, at.get(m) / c]); };
  for (const b of spy.ext?.pre ?? []) add(240 + b[0] + 4, b[4]);
  spy.bars.forEach((b, i) => add(570 + i, b[3]));
  return out;
}

/** Where SPY sits on MES at a clock time, or null when the candles are too few or don't agree. */
function placeAt(pairs, time) {
  const t = min(time), upTo = pairs.filter(([m]) => m <= t && m > t - 120), hour = upTo.filter(([m]) => m > t - 60);
  const r = (hour.length < 8 ? upTo.slice(-12) : hour).map((p) => p[1]);      // a morning with a gap in it reaches back a little further
  if (r.length < 8) return null;
  const m = mid(r), spread = mid(r.map((x) => Math.abs(x - m))) * 700;      // in MES points, near enough
  return spread > 2 ? null : m;
}

/** The placement through the day: [[time, MES / SPY], ...], the first from the post, the rest only when it moved enough to matter. */
function fits(pairs, posted, first, level) {
  const out = [[posted, first]], open = pairs.filter(([m]) => m > 570);
  let r = first;
  for (let t = 575; t <= 955; t += 5) {
    if (t <= min(posted)) continue;
    const a = open.filter(([m]) => m <= t && m > t - 20).map((p) => p[1]).sort((x, y) => x - y);
    if (a.length < 5) continue;
    const n = a.length >> 2, core = a.slice(n, a.length - n), q = core.reduce((x, y) => x + y, 0) / core.length;
    if (Math.abs(q - r) * level < 0.4) continue;
    r = q;
    out.push([`${String((t / 60) | 0).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`, +q.toFixed(6)]);
  }
  return out;
}

/** Adds `mes` to every day whose SPY levels can be placed. Changes and returns the object from calls.json. */
export async function addMes(mamba, root) {
  const load = (...p) => readFile(join(root, ...p), 'utf8').then(JSON.parse, () => null);
  await Promise.all(mamba.days.map(async (d) => {
    if (!d.spy) return;
    const [spy, mes] = await Promise.all([load('sessions', 'SPY', d.date + '.json'), load('futures', 'MES', d.date + '.json')]);
    if (!spy || !mes) return;
    const pairs = matches(d.date, spy, mes), r = placeAt(pairs, d.spy.posted);
    if (!r) return;
    const fit = fits(pairs, d.spy.posted, +r.toFixed(6), d.spy.over[0]), pivots = [];
    for (const p of d.pivots ?? []) {
      if (p.sym !== 'SPY' || !p.to) continue;
      const q = fit.filter(([t]) => t <= p.time).pop()?.[1];
      if (q) pivots.push({ time: p.time, sym: 'MES', from: tick(p.from * q), to: tick(p.to * q), spy: [p.from, p.to] });
    }
    d.mes = { posted: d.spy.posted, over: d.spy.over.map((p) => tick(p * r)), under: d.spy.under.map((p) => tick(p * r)), fit, ...(pivots.length ? { pivots } : {}) };
  }));
  return mamba;
}
