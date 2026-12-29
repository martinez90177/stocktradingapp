/**
 * Mind: Alex's own training page for the part of trading that isn't the chart.
 *
 *   - Trade log: why you got in, then why you got out, kept together as one trade. Each side is
 *     marked planned or on a feeling, and that is the score. P&L is not on it.
 *   - Before you click: pay for the trade up front (risk as a share of the week's tuition),
 *     then a full-screen calm mode with the only three allowed exits, a countdown to the
 *     next 5-minute close, a breathing pace, and an "I want out" button that makes you
 *     wait for that close first.
 *   - Hold drill: a real recorded MNQ morning, a random side, a stop and target already set.
 *     The job is to do nothing. Exit early or move to breakeven and it keeps playing so you
 *     see what holding would have done.
 *   - Your numbers: measured at build time from the recorded MNQ bars. How often a move to
 *     breakeven gets tagged, how often that touch was only a wick on the 5-minute chart, and
 *     how many points of normal noise a stop has to sit outside of.
 *
 * Everything the page keeps (log, drill results, budget) is in localStorage.
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { siteNav } from "./sitenav.ts";
import { CHECKIN_CSS, CHECKIN_HTML, CHECKIN_JS } from "./checkin.ts";

type Bar = number[]; // [t, o, h, l, c, v]

export interface BeRow { t: number; reached: number; back: number; wick: number; backThenTarget: number; straight: number }
export interface StopRow { s: number; hitIn5: number; hitIn15: number }
export interface MindData {
  sym: string;
  days: number;
  from: string;
  to: string;
  m1: number;
  m5: number;
  m5hi: number;
  be: BeRow[];
  stops: StopRow[];
}

const NY_HM = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const NY_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const hmOf = (t: number) => NY_HM.format(new Date(t * 1000));
const dateOf = (t: number) => NY_DATE.format(new Date(t * 1000));
const quantile = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(p * (s.length - 1))] ?? 0;
};

/** Regular-hours morning bars (9:30-11:30 ET) for one recorded day. */
async function morning(file: string, date: string): Promise<Bar[]> {
  let b: Bar[] = [];
  try { b = JSON.parse(await readFile(file, "utf8")).bars ?? []; } catch { return []; }
  return b.filter((x) => {
    const hm = hmOf(x[0]);
    return dateOf(x[0]) === date && hm >= "09:30" && hm < "11:30";
  });
}

export async function loadMindData(root: string, sym = "MNQ"): Promise<MindData | null> {
  const dir = join(root, "futures", sym);
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().slice(-40);
  const r1: number[] = [], r5: number[] = [];
  const be: BeRow[] = [10, 20, 30].map((t) => ({ t, reached: 0, back: 0, wick: 0, backThenTarget: 0, straight: 0 }));
  const stops: StopRow[] = [10, 15, 20, 30, 40].map((s) => ({ s, hitIn5: 0, hitIn15: 0 }));
  let entries = 0, days = 0;
  let from = "", to = "";

  for (const f of files) {
    const date = f.slice(0, 10);
    const b = await morning(join(dir, f), date);
    if (b.length < 90) continue;
    days++;
    if (!from) from = date;
    to = date;
    for (const x of b) r1.push(x[2] - x[3]);
    // 5-minute buckets aligned to the clock (9:30, 9:35, ...): index of the last bar in each bar's bucket
    const lastInBucket: number[] = new Array(b.length);
    for (let i = 0; i < b.length; i++) {
      const bucket = Math.floor(b[i][0] / 300);
      let j = i;
      while (j + 1 < b.length && Math.floor(b[j + 1][0] / 300) === bucket) j++;
      lastInBucket[i] = j;
    }
    for (let i = 0; i + 5 <= b.length; i += 5) {
      const g = b.slice(i, i + 5);
      r5.push(Math.max(...g.map((x) => x[2])) - Math.min(...g.map((x) => x[3])));
    }

    // Every minute of the first 90 as an entry at that bar's close, both directions.
    for (let i = 0; i < Math.min(90, b.length - 1); i++) {
      for (const dir of [1, -1]) {
        entries++;
        const e = b[i][4];
        const fav = (x: Bar) => (dir > 0 ? x[2] - e : e - x[3]);
        const adv = (x: Bar) => (dir > 0 ? e - x[3] : x[2] - e);

        // How soon normal movement reaches a stop of s points
        for (const row of stops) {
          for (let j = i + 1; j <= Math.min(i + 15, b.length - 1); j++) {
            if (adv(b[j]) >= row.s) {
              if (j - i <= 5) row.hitIn5++;
              row.hitIn15++;
              break;
            }
          }
        }

        // Once up T points with the stop moved to entry: tagged first, or 2T first?
        for (const row of be) {
          const T = row.t;
          let k = -1;
          for (let j = i + 1; j <= Math.min(i + 60, b.length - 1); j++) if (fav(b[j]) >= T) { k = j; break; }
          if (k < 0) continue;
          row.reached++;
          let state: "open" | "back" = "open";
          for (let j = k + 1; j <= Math.min(k + 60, b.length - 1); j++) {
            const x = b[j];
            const tagged = dir > 0 ? x[3] <= e : x[2] >= e;
            const hit2T = dir > 0 ? x[2] >= e + 2 * T : x[3] <= e - 2 * T;
            if (state === "open") {
              if (tagged) {
                row.back++;
                state = "back";
                const close5 = b[lastInBucket[j]][4];
                const closedThrough = dir > 0 ? close5 < e : close5 > e;
                if (!closedThrough) row.wick++;
                continue; // the same bar can't also count as reaching 2T afterwards
              }
              if (hit2T) { row.straight++; break; }
            } else if (hit2T) { row.backThenTarget++; break; }
          }
        }
      }
    }
  }
  if (!days) return null;
  for (const row of stops) { row.hitIn5 /= entries; row.hitIn15 /= entries; }
  return { sym, days, from, to, m1: quantile(r1, 0.5), m5: quantile(r5, 0.5), m5hi: quantile(r5, 0.9), be, stops };
}

export function renderMind(data: MindData | null, reportHref = "index.html"): string {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#131722">
<title>Mind &middot; Market Prep</title>
<style>${CSS}${CHECKIN_CSS}</style>
</head><body>
${siteNav("mind", { prep: reportHref })}
<main class="wrap">
  <header class="top">
    <h1>Mind</h1>
    <p>Check in before you trade and after you're done. The score is whether you stuck to the plan. Profit and loss don't count here.</p>
  </header>

  ${CHECKIN_HTML}

  <section class="card" aria-labelledby="hLog">
    <h2 id="hLog">Trade log</h2>
    <p class="hint top0">Write down why you got in and why you got out.</p>
    <form id="inForm" autocomplete="off">
      <h3 class="step"><i>1</i>Getting in</h3>
      <div class="seg side2" id="inSide" role="group" aria-label="Long or short"><button type="button" data-v="long" aria-pressed="false">Long</button><button type="button" data-v="short" aria-pressed="false">Short</button></div>
      <label class="field">I got in because
        <input id="inWhy" type="text" maxlength="300" placeholder="e.g. break of 27,938 and a close above it"></label>
      <div class="chips" data-for="inWhy"><button type="button">Break of level</button><button type="button">Retest held</button><button type="button">Bounce off level</button><button type="button">Mamba's level</button><button type="button">Chased it</button></div>
      <div class="row2 log">
        <button type="button" class="okbtn" id="inPlan">Planned entry</button>
        <button type="button" class="badbtn" id="inFeel">Entered on a feeling</button>
      </div>
    </form>
    <form id="outForm" autocomplete="off" hidden>
      <div class="openT"><span class="tag" id="openHow"></span><b id="openHead"></b><p id="openWhy"></p></div>
      <h3 class="step"><i>2</i>Getting out</h3>
      <label class="field">I got out because
        <input id="outWhy" type="text" maxlength="300" placeholder="e.g. target hit at 28,000"></label>
      <div class="chips" data-for="outWhy"><button type="button">Target hit</button><button type="button">Stop hit</button><button type="button">5-min close past my line</button><button type="button">Got nervous</button><button type="button">Took profit early</button></div>
      <div class="row2 log">
        <button type="button" class="okbtn" id="outPlan">Exited by plan</button>
        <button type="button" class="badbtn" id="outFeel">Exited on a feeling</button>
      </div>
      <button type="button" class="ghost wide" id="holdIt">Still in it? Open calm mode</button>
    </form>
    <p class="msg" id="logMsg" role="status" hidden></p>
    <button type="button" class="link" id="undo" hidden>Undo last</button>
    <div class="scoreline">
      <div class="big"><b id="rateIn">&ndash;</b><span>planned entries, last 20</span></div>
      <div class="big"><b id="rate">&ndash;</b><span>planned exits, last 20</span></div>
    </div>
    <p class="hint"><b id="streak">0</b> planned exits in a row. Goal: 10. A loss that followed the plan counts as a win here. A winner you bailed out of early is a miss.</p>
    <div id="hist"></div>
  </section>

  <section class="card" aria-labelledby="hPay">
    <h2 id="hPay">Before you click: pay for the ticket</h2>
    <p class="hint top0">Every trade costs your stop. Pay it now, while you're calm. Once it's paid, it isn't money you can lose any more. It's already spent.</p>
    <label class="field">This week's trading tuition, money you've already decided can go
      <div class="seg" id="budgetSeg">
        <button type="button" data-v="100">$100</button><button type="button" data-v="200">$200</button><button type="button" data-v="300">$300</button><button type="button" data-v="500">$500</button>
      </div>
    </label>
    <div class="row2 two">
      <label class="field">Risk on this trade ($)<input id="risk" type="text" inputmode="decimal" placeholder="60" autocomplete="off"></label>
      <label class="field">Reward if right ($)<input id="reward" type="text" inputmode="decimal" placeholder="75" autocomplete="off"></label>
    </div>
    <label class="field">My idea is wrong if a 5-minute candle closes past
      <input id="line" type="text" placeholder="e.g. 21,480 or the 9:45 low" autocomplete="off"></label>
    <p class="msg" id="payMsg" hidden></p>
    <button type="button" class="primary" id="payGo">Pay it and start calm mode</button>
  </section>

  <section class="card" aria-labelledby="hDrill">
    <h2 id="hDrill">Hold drill</h2>
    <p class="hint top0">A real recorded ${data ? data.sym : "MNQ"} morning, a random side, a stop and target already set. Your only job is to do nothing. Shown in R: 1R is what the stop costs.</p>
    <div class="drillhead">
      <div><span id="dSide" class="side">&ndash;</span> <span id="dWhen" class="dim"></span></div>
      <div class="rbig" id="dR">0.00R</div>
    </div>
    <canvas id="cv" class="idle" height="300" aria-label="Replay chart"></canvas>
    <p class="drillmsg" id="dMsg">Press Start. Price will move against you sometimes. That's normal and it's already paid for.</p>
    <div class="row2 drillbtns">
      <button type="button" class="primary" id="dStart">Start</button>
      <button type="button" class="ghost" id="dBe" disabled>Stop to breakeven</button>
      <button type="button" class="badbtn" id="dOut" disabled>Get me out</button>
    </div>
    <div class="toggles">
      <label><input type="checkbox" id="dFast"> Faster</label>
      <label><input type="checkbox" id="dDollars"> Show dollars too (1 MNQ)</label>
    </div>
    <div class="dstats" id="dStats"></div>
  </section>

  <h2 class="sec">Your numbers</h2>
  <section class="card" id="numbers"></section>

  <h2 class="sec">Straight talk</h2>
  <section class="card talk" id="talk"></section>
</main>

<div class="calm" id="calm" hidden role="dialog" aria-modal="true" aria-labelledby="calmH">
  <div class="calmin">
    <p class="paid" id="calmH">Paid.</p>
    <p class="paidsub" id="calmSub"></p>
    <p class="calmin2" id="calmIn" hidden></p>
    <div class="breath" id="breath"><span id="breathTxt">breathe in</span></div>
    <div class="cd"><span>Next 5-minute close</span><b id="cd">-:--</b></div>
    <ol class="exits">
      <li>Your stop gets hit. The platform does it, not you.</li>
      <li>Your target gets hit.</li>
      <li>A 5-minute candle <b>closes</b> past <b id="calmLine">your line</b>.</li>
    </ol>
    <p class="redok">Red in the middle of a candle is not one of these. It's the price of the ticket you already paid.</p>
    <div class="urge" id="urge" hidden></div>
    <button type="button" class="ghost wide" id="wantOut">I want out</button>
    <label class="field calmwhy">I got out because
      <input id="calmWhy" type="text" maxlength="300" placeholder="a few words, or tap one" autocomplete="off"></label>
    <div class="chips" data-for="calmWhy"><button type="button">Target hit</button><button type="button">Stop hit</button><button type="button">5-min close past my line</button><button type="button">Got nervous</button></div>
    <div class="row2">
      <button type="button" class="okbtn" id="calmPlan">Done: exited by plan</button>
      <button type="button" class="badbtn" id="calmFeel">Done: exited on a feeling</button>
    </div>
    <button type="button" class="link" id="calmClose">Close without logging</button>
  </div>
</div>

<script>const DATA=${json};</script>
<script>${CHECKIN_JS}</script>
<script>${JS}</script>
</body></html>`;
}

const CSS = `
:root{--bg:#131722;--panel:#1e222d;--line:#2a2e39;--line2:#363a45;--text:#d1d4dc;--hi:#f0f3fa;--dim:#9598a1;--dim2:#787b86;
  --up:#22ab94;--down:#f7525f;--warn:#ff9800;--accent:#2962ff;
  --sans:-apple-system,BlinkMacSystemFont,"Trebuchet MS",Roboto,Ubuntu,sans-serif;color-scheme:dark}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 var(--sans);-webkit-font-smoothing:antialiased;
  font-variant-numeric:tabular-nums;padding-bottom:calc(32px + env(safe-area-inset-bottom,0px));overflow-x:hidden}
.wrap{max-width:760px;margin:0 auto;padding:0 max(14px,env(safe-area-inset-left,0px)) 0 max(14px,env(safe-area-inset-right,0px))}
header.top{padding:20px 0 6px}
header.top h1{margin:0;font-size:26px;line-height:1.15;color:var(--hi);letter-spacing:-.5px}
header.top p{margin:6px 0 0;color:var(--dim);font-size:14px}
h2{margin:0 0 12px;font-size:16px;color:var(--hi);font-weight:650}
h2.sec{font-size:12px;text-transform:uppercase;letter-spacing:1.1px;color:var(--dim2);margin:22px 0 10px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:16px;margin-top:14px}
.field{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--dim);margin-top:12px}
.hint{font-size:13px;color:var(--dim2);margin:8px 0 0;line-height:1.5}
.hint.top0{margin-top:0}
.dim{color:var(--dim2);font-size:13px}
input[type=text]{font:16px/1.3 var(--sans);color:var(--hi);background:var(--bg);border:1px solid var(--line2);border-radius:6px;
  padding:11px 12px;width:100%;min-height:46px;-webkit-appearance:none;appearance:none}
input:focus{outline:2px solid var(--accent);outline-offset:1px;border-color:transparent}
button{font:600 15px var(--sans);border-radius:6px;cursor:pointer;min-height:46px;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
button:disabled{opacity:.4;cursor:default}
button.primary{width:100%;background:var(--accent);color:#fff;border:0;padding:12px 16px;margin-top:14px}
button.ghost{background:transparent;color:var(--dim);border:1px solid var(--line2);padding:10px 14px}
button.okbtn{background:rgba(34,171,148,.16);color:#4fd1b8;border:1px solid rgba(34,171,148,.45);padding:10px 12px}
button.badbtn{background:rgba(247,82,95,.14);color:#ff8a93;border:1px solid rgba(247,82,95,.45);padding:10px 12px}
button.link{background:none;border:0;color:var(--dim2);min-height:36px;padding:4px 0;text-decoration:underline;font-weight:400;font-size:13px}
.row2{display:flex;gap:10px;align-items:stretch}
.row2>*{flex:1;min-width:0}
.row2.log{margin-top:14px}
.seg{display:flex;background:var(--bg);border:1px solid var(--line2);border-radius:8px;padding:3px;gap:3px}
.seg button{flex:1;background:transparent;border:0;color:var(--dim);min-height:42px;border-radius:5px;font-size:15px}
.seg button[aria-pressed=true]{background:var(--accent);color:#fff}
.msg{margin:12px 0 0;padding:10px 12px;border-radius:6px;background:rgba(255,152,0,.12);color:#ffb74d;font-size:14px}
.scoreline{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.big{background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:12px;display:flex;flex-direction:column;gap:4px}
.big b{font-size:30px;line-height:1;color:var(--hi)}
.big span{font-size:12px;color:var(--dim2)}
[hidden]{display:none!important}
.step{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-size:15px;color:var(--hi);font-weight:600}
.step i{width:22px;height:22px;border-radius:50%;background:var(--accent);color:#fff;font:600 13px/22px var(--sans);text-align:center}
.seg.side2 button[aria-pressed=true][data-v=long]{background:rgba(34,171,148,.28);color:#4fd1b8}
.seg.side2 button[aria-pressed=true][data-v=short]{background:rgba(247,82,95,.26);color:#ff8a93}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.chips button{min-height:40px;padding:6px 12px;border-radius:20px;background:transparent;border:1px solid var(--line2);color:var(--dim);font-weight:500;font-size:14px}
.openT{background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:12px;margin-bottom:16px}
.openT b{color:var(--hi)}.openT p{margin:4px 0 0;overflow-wrap:anywhere}
.tag{float:right;font-size:12px;padding:2px 8px;border-radius:10px;background:rgba(34,171,148,.16);color:#4fd1b8}
.tag.bad{background:rgba(247,82,95,.14);color:#ff8a93}
#outForm .ghost{margin-top:10px}
.card .scoreline{margin-top:16px}
.hint b{color:var(--hi)}
#hist h3{margin:18px 0 0;font-size:14px;color:var(--hi);font-weight:600}
.tr{padding:12px 0;border-bottom:1px solid var(--line);font-size:14px}
.tr .when{display:flex;justify-content:space-between;align-items:center;font-size:13px;color:var(--dim)}
.tr .when button{min-height:36px;padding:0 4px;background:none;border:0;color:var(--dim2);font-weight:400;font-size:13px}
.tr .io{display:grid;grid-template-columns:30px 1fr auto;gap:8px;align-items:start;margin-top:4px}
.tr .io>span:first-child{color:var(--dim2)}
.tr .io p{margin:0;overflow-wrap:anywhere;color:var(--text)}
.histbtns{display:flex;gap:18px}
.calmwhy{margin-top:0}
.calmin2{margin:0;padding:12px 14px;border-radius:8px;background:var(--panel);border:1px solid var(--line);color:var(--hi);font-size:15px;overflow-wrap:anywhere}
.drillhead{display:flex;justify-content:space-between;align-items:flex-end;gap:10px;margin-bottom:8px}
.side{font-weight:700;padding:3px 10px;border-radius:999px;background:var(--line);color:var(--hi);font-size:13px}
.side.long{background:rgba(34,171,148,.18);color:#4fd1b8}.side.short{background:rgba(247,82,95,.16);color:#ff8a93}
.rbig{font-size:28px;font-weight:700;color:var(--hi);line-height:1}
.rbig small{display:block;font-size:13px;color:var(--dim2);font-weight:400;text-align:right;margin-top:2px}
canvas.idle{display:none!important}   /* an empty 300px box before the first drill was a screen of nothing on a phone */
canvas{width:100%;height:300px;display:block;background:var(--bg);border:1px solid var(--line);border-radius:6px}
.drillmsg{margin:10px 0 0;font-size:14px;color:var(--text);min-height:42px}
.drillmsg b{color:var(--hi)}
.drillbtns button.primary{margin-top:0}
.drillbtns{margin-top:10px}
.toggles{display:flex;gap:18px;flex-wrap:wrap;margin-top:10px;font-size:13px;color:var(--dim)}
.toggles label{display:flex;align-items:center;gap:6px;min-height:32px}
.dstats{margin-top:12px;font-size:14px}
.dstats p{margin:6px 0}
table{width:100%;border-collapse:collapse;font-size:14px;margin-top:8px}
th,td{text-align:left;padding:7px 6px;border-bottom:1px solid var(--line)}
th{color:var(--dim2);font-weight:500;font-size:12px}
td b{color:var(--hi)}
.callout{margin-top:12px;padding:12px 14px;border-radius:6px;background:rgba(41,98,255,.12);border:1px solid rgba(41,98,255,.4);color:#c5d4ff;font-size:14px}
.talk h3{margin:18px 0 6px;font-size:15px;color:var(--hi)}
.talk h3:first-child{margin-top:0}
.talk p{margin:0 0 8px;font-size:14px}
.talk .rule{display:block;margin-top:6px;padding:8px 12px;border-left:3px solid var(--up);background:var(--bg);color:var(--hi);border-radius:0 6px 6px 0}
.calm{position:fixed;inset:0;z-index:100;background:#0d1017;overflow:auto;padding:calc(20px + env(safe-area-inset-top,0px)) 16px calc(20px + env(safe-area-inset-bottom,0px))}
.calmin{max-width:520px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
.paid{margin:0;font-size:30px;font-weight:700;color:var(--hi);text-align:center}
.paidsub{margin:0;text-align:center;color:var(--dim);font-size:15px}
.breath{width:150px;height:150px;margin:6px auto;border-radius:50%;display:grid;place-content:center;
  background:radial-gradient(circle,rgba(41,98,255,.35),rgba(41,98,255,.08));border:1px solid rgba(41,98,255,.5);
  transform:scale(.7);transition:transform 4s ease-in-out;color:#c5d4ff;font-size:14px}
.breath.in{transform:scale(1)}
.cd{display:flex;justify-content:space-between;align-items:baseline;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:12px 14px}
.cd span{color:var(--dim);font-size:14px}.cd b{font-size:26px;color:var(--hi)}
.exits{margin:0;padding:12px 14px 12px 34px;background:var(--panel);border:1px solid var(--line);border-radius:8px;font-size:15px}
.exits li{margin:4px 0}
.redok{margin:0;font-size:14px;color:#ffb74d;text-align:center}
.urge{padding:12px 14px;border-radius:8px;background:rgba(255,152,0,.12);border:1px solid rgba(255,152,0,.45);color:#ffcc80;font-size:15px;text-align:center}
.urge b{font-size:22px;color:var(--hi)}
button.wide{width:100%}
@media (max-width:520px){
  .row2.two,.row2.log,.calm .row2{flex-direction:column}
  .drillbtns{flex-wrap:wrap}.drillbtns .primary{flex-basis:100%}
}
`;

const JS = String.raw`
(function(){
const $=id=>document.getElementById(id);
const store={get(k,d){try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch{return d}},
  set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const pct=x=>Math.round(x*100)+'%';
const money=x=>'$'+(Math.round(x*100)/100).toLocaleString();

/* ---------- trade log ----------
   mind.log: finished trades, {t,how,why,in:{t,how,why,side}}. Exits logged before entries existed have only t and how.
   mind.open: the entry you haven't logged an exit for yet. */
const esc=x=>String(x==null?'':x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const WHEN=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const sideName=x=>x==='long'?'Long':x==='short'?'Short':'Trade';
const tagOf=how=>'<span class="tag'+(how==='plan'?'':' bad')+'">'+(how==='plan'?'planned':'feeling')+'</span>';
let side='',showAll=false,thenCalm=false;      // thenCalm: the pay card sent you here for the reason first
function drawLog(){
  const log=store.get('mind.log',[]),open=store.get('mind.open',null);
  $('inForm').hidden=!!open;$('outForm').hidden=!open;
  if(open){
    $('openHead').textContent=sideName(open.side)+', in since '+WHEN.format(open.t);
    $('openWhy').textContent=open.why;
    $('openHow').textContent=open.how==='plan'?'planned':'feeling';$('openHow').classList.toggle('bad',open.how!=='plan');
  }
  for(const b of $('inSide').children)b.setAttribute('aria-pressed',String(b.dataset.v===side));
  const ins=log.filter(x=>x.in).map(x=>x.in).concat(open?[open]:[]).slice(-20),outs=log.slice(-20);
  const rate=a=>a.length?pct(a.filter(x=>x.how==='plan').length/a.length):'–';
  $('rateIn').textContent=rate(ins);$('rate').textContent=rate(outs);
  let s=0;for(let i=log.length-1;i>=0&&log[i].how==='plan';i--)s++;
  $('streak').textContent=s;
  $('undo').hidden=!(log.length||open);
  const rows=log.map((x,i)=>[x,i]).reverse(),shown=showAll?rows:rows.slice(0,5);
  $('hist').innerHTML=rows.length?'<h3>Past trades</h3>'+shown.map(([x,i])=>'<div class="tr"><div class="when"><span>'+(x.in&&x.in.side?sideName(x.in.side)+' · ':'')+esc(WHEN.format(x.in?x.in.t:x.t))+'</span><button type="button" data-del="'+i+'">Delete</button></div>'
    +(x.in?'<div class="io"><span>In</span><p>'+esc(x.in.why)+'</p>'+tagOf(x.in.how)+'</div>':'')
    +'<div class="io"><span>Out</span><p>'+(x.why?esc(x.why):'<span class="dim">no reason written</span>')+'</p>'+tagOf(x.how)+'</div></div>').join('')
    +'<div class="histbtns">'+(rows.length>5?'<button type="button" class="link" id="histAll">'+(showAll?'Show fewer':'Show all '+rows.length)+'</button>':'')+'<button type="button" class="link" id="histCopy">Copy all as text</button></div><p class="hint">Saved in this browser only, so your phone and computer each keep their own log.</p>':'';
}
function say(m){$('logMsg').textContent=m||'';$('logMsg').hidden=!m}
function logIn(how){
  const why=$('inWhy').value.trim();
  if(!side){say('Tap Long or Short first.');return}
  if(!why){say('Write why you got in, or tap one of the reasons.');$('inWhy').focus();return}
  store.set('mind.open',{t:Date.now(),how,why,side});$('inWhy').value='';side='';say('');drawLog();if(thenCalm){thenCalm=false;openCalm()}
}
function logExit(how,why){
  const log=store.get('mind.log',[]),open=store.get('mind.open',null),x={t:Date.now(),how};
  if(why)x.why=why;if(open)x.in=open;
  log.push(x);store.set('mind.log',log);store.set('mind.open',null);$('outWhy').value='';say('');drawLog();
}
function logOut(how){
  const why=$('outWhy').value.trim();
  if(!why){say('Write why you got out, or tap one of the reasons.');$('outWhy').focus();return}
  logExit(how,why);
}
$('inSide').onclick=e=>{const b=e.target.closest('button');if(!b)return;side=b.dataset.v;say('');drawLog()};
$('inPlan').onclick=()=>logIn('plan');$('inFeel').onclick=()=>logIn('feeling');
$('outPlan').onclick=()=>logOut('plan');$('outFeel').onclick=()=>logOut('feeling');
$('holdIt').onclick=()=>openCalm();
for(const id of ['inForm','outForm'])$(id).onsubmit=e=>e.preventDefault();      // Enter must not reload the page
for(const c of document.querySelectorAll('.chips'))c.onclick=e=>{const b=e.target.closest('button');if(!b)return;const i=$(c.dataset.for),v=i.value.trim(),w=b.textContent;
  if(!v)i.value=w;else if(!v.toLowerCase().includes(w.toLowerCase()))i.value=v+', '+(w.startsWith('Mamba')?w:w.charAt(0).toLowerCase()+w.slice(1));say('')};
// takes back one step: an entry, or an exit (which puts its trade back to open)
$('undo').onclick=()=>{
  const open=store.get('mind.open',null);
  if(open){store.set('mind.open',null);side=open.side;$('inWhy').value=open.why}
  else{const log=store.get('mind.log',[]),x=log.pop();store.set('mind.log',log);if(x&&x.in){store.set('mind.open',x.in);$('outWhy').value=x.why||''}}
  say('');drawLog();
};
$('hist').onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.id==='histAll'){showAll=!showAll;drawLog();return}
  const log=store.get('mind.log',[]);
  if(b.id==='histCopy'){
    const text=log.map(x=>[(x.in&&x.in.side?sideName(x.in.side)+', ':'')+WHEN.format(x.in?x.in.t:x.t),x.in?'In ('+(x.in.how==='plan'?'planned':'feeling')+'): '+x.in.why:'','Out ('+(x.how==='plan'?'planned':'feeling')+'): '+(x.why||'no reason written')].filter(Boolean).join('\n')).join('\n\n');
    (navigator.clipboard?navigator.clipboard.writeText(text):Promise.reject()).then(()=>{b.textContent='Copied'},()=>{b.textContent='Copy was blocked by the browser'});return}
  if(b.dataset.del!=null&&confirm('Delete this trade from the log?')){log.splice(+b.dataset.del,1);store.set('mind.log',log);drawLog()}
};
drawLog();

/* ---------- pay for the ticket ---------- */
let budget=store.get('mind.budget',200);
function drawBudget(){for(const b of $('budgetSeg').children)b.setAttribute('aria-pressed',String(+b.dataset.v===budget))}
$('budgetSeg').onclick=e=>{const b=e.target.closest('button');if(!b)return;budget=+b.dataset.v;store.set('mind.budget',budget);drawBudget();payCheck()};
drawBudget();
for(const id of ['risk','reward','line']){$(id).value=store.get('mind.'+id,'');$(id).oninput=()=>{store.set('mind.'+id,$(id).value);payCheck()}}
const num=v=>{const n=parseFloat(String(v).replace(/[$,\s]/g,''));return isFinite(n)?n:NaN};
function payCheck(){
  const r=num($('risk').value),w=num($('reward').value),m=$('payMsg');
  const bits=[];
  if(r>0){
    bits.push('This ticket is '+pct(r/budget)+' of this week\'s '+money(budget)+'.');
    if(r/budget>0.34)bits.push('That\'s more than a third of the week on one trade. Size down until this number doesn\'t scare you.');
    if(w>0){const be=r/(r+w);bits.push('Reward '+(w/r).toFixed(2)+'x the risk. You need to be right '+pct(be)+' of the time to break even, so losing '+pct(1-be)+' of these is part of the plan.')}
  }
  m.hidden=!bits.length;m.textContent=bits.join(' ');
}
payCheck();

/* ---------- calm mode ---------- */
let breathT=0,cdT=0,urgeT=0;
function openCalm(){
  const r=num($('risk').value),line=$('line').value.trim();
  $('calmH').textContent=r>0?money(r)+' paid.':'Paid.';
  $('calmSub').textContent=r>0?'That money is already spent. It went when you clicked. Nothing on the screen can take more than that from you.':'Your stop is already paid for. Nothing on the screen can take more than that from you.';
  $('calmLine').textContent=line||'your line';
  const open=store.get('mind.open',null);$('calmIn').hidden=!open;if(open)$('calmIn').textContent='You got in because: '+open.why;
  $('calmWhy').value='';
  $('urge').hidden=true;$('wantOut').hidden=false;
  $('calm').hidden=false;document.body.style.overflow='hidden';
  let inhale=true;const b=$('breath');
  const step=()=>{b.classList.toggle('in',inhale);$('breathTxt').textContent=inhale?'breathe in':'breathe out';b.style.transitionDuration=inhale?'4s':'6s';const d=inhale?4000:6000;inhale=!inhale;breathT=setTimeout(step,d)};
  step();
  const tick=()=>{$('cd').textContent=fmt(toClose())};tick();cdT=setInterval(tick,250);
}
function toClose(){const s=Date.now()/1000;return 300-(s%300)}
function fmt(s){s=Math.ceil(s);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
function closeCalm(how){
  clearTimeout(breathT);clearInterval(cdT);clearInterval(urgeT);
  $('calm').hidden=true;document.body.style.overflow='';
  if(how)logExit(how,$('calmWhy').value.trim());
}
$('payGo').onclick=()=>{
  if(store.get('mind.open',null)){openCalm();return}
  thenCalm=true;say('Paid. Now write why you\'re getting in, and calm mode opens.');
  $('hLog').scrollIntoView({block:'start'});window.scrollBy(0,-70);
};
$('wantOut').onclick=()=>{
  $('wantOut').hidden=true;const u=$('urge');u.hidden=false;
  const draw=()=>{const s=toClose();
    if(s>299||s<0.3){u.innerHTML='The candle closed. Look at it: did it <b>close</b> past '+($('line').value.trim()||'your line')+'? If yes, that\'s a plan exit. If no, you\'re still in the trade you planned.';clearInterval(urgeT);setTimeout(()=>{$('wantOut').hidden=false},4000);return}
    u.innerHTML='Wait for the close: <b>'+fmt(s)+'</b><br>If your stop gets hit first, the platform handles it. You don\'t have to.'};
  draw();clearInterval(urgeT);urgeT=setInterval(draw,250);
};
$('calmPlan').onclick=()=>closeCalm('plan');
$('calmFeel').onclick=()=>closeCalm('feeling');
$('calmClose').onclick=()=>closeCalm(null);

/* ---------- hold drill ---------- */
const cv=$('cv'),ctx=cv.getContext('2d');
const ET=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const ETD=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const PT=2; // dollars per point, 1 MNQ
let D=null; // the running drill
let manifest=null;
async function getJson(u){const r=await fetch(u,{cache:'no-cache'});if(!r.ok)throw new Error(u+' '+r.status);return r.json()}
const q4=x=>Math.round(x*4)/4;
async function newDrill(){
  if(!manifest)manifest=await getJson('futures/manifest.json');
  const dates=(manifest.symbols.MNQ||{}).dates||[];
  for(let tries=0;tries<8;tries++){
    const d=dates[Math.floor(Math.random()*dates.length)].date;
    const all=(await getJson('futures/MNQ/'+d+'.json')).bars||[];
    const bars=all.filter(b=>{const t=new Date(b[0]*1000);const hm=ET.format(t);return ETD.format(t)===d&&hm>='09:30'&&hm<'12:00'});
    if(bars.length<120)continue;
    const i=30+Math.floor(Math.random()*60);
    const dir=Math.random()<.5?1:-1;
    const m5=(DATA&&DATA.m5)||25;
    const stopPts=Math.max(12,q4(m5*1.2));
    const tgtPts=q4(stopPts*1.25);
    const e=bars[i][4];
    return {date:d,bars,i,j:i,tick:0,dir,e,stopPts,tgtPts,stop:e-dir*stopPts,origStop:e-dir*stopPts,tgt:e+dir*tgtPts,
      price:e,cur:null,state:'ready',be:false,you:null,held:null,maxAdv:0};
  }
  throw new Error('no usable day');
}
function R(p){return (p-D.e)*D.dir/D.stopPts}
function drawR(){
  if(!D){$('dR').innerHTML='0.00R';return}
  const r=D.you!=null&&D.state!=='live'?D.you:R(D.price);
  const dollars=$('dDollars').checked?'<small>'+(r>=0?'+':'−')+money(Math.abs(r*D.stopPts*PT))+'</small>':'';
  $('dR').innerHTML=(r>=0?'+':'')+r.toFixed(2)+'R'+dollars;
  $('dR').style.color=r>=0?'#4fd1b8':'#ff8a93';
}
function draw(){
  const w=cv.clientWidth,h=cv.clientHeight,dpr=window.devicePixelRatio||1;
  if(cv.width!==w*dpr){cv.width=w*dpr;cv.height=h*dpr}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  if(!D)return;
  const vis=[];const start=Math.max(0,D.j-59);
  for(let k=start;k<D.j;k++)vis.push(D.bars[k]);
  if(D.cur)vis.push(D.cur);else vis.push(D.bars[D.j]);
  let lo=Math.min(D.origStop,D.tgt),hi=Math.max(D.origStop,D.tgt);
  for(const b of vis){lo=Math.min(lo,b[3]);hi=Math.max(hi,b[2])}
  const pad=(hi-lo)*.06;lo-=pad;hi+=pad;
  const y=p=>8+(hi-p)/(hi-lo)*(h-16);
  const cw=(w-60)/60;
  const line=(p,c,label,dash)=>{ctx.strokeStyle=c;ctx.setLineDash(dash?[5,4]:[]);ctx.beginPath();ctx.moveTo(0,y(p));ctx.lineTo(w-58,y(p));ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle=c;ctx.font='11px sans-serif';ctx.fillText(label,w-55,y(p)+4)};
  line(D.tgt,'#22ab94','target');
  line(D.origStop,'#f7525f','stop');
  line(D.e,'#5b8cff','entry',true);
  vis.forEach((b,n)=>{const x=n*cw+cw/2;const up=b[4]>=b[1];ctx.strokeStyle=ctx.fillStyle=up?'#22ab94':'#f7525f';
    ctx.beginPath();ctx.moveTo(x,y(b[2]));ctx.lineTo(x,y(b[3]));ctx.stroke();
    const t=y(Math.max(b[1],b[4])),bt=y(Math.min(b[1],b[4]));ctx.fillRect(x-cw*.35,t,cw*.7,Math.max(1,bt-t))});
  const entryN=D.i-start;if(entryN>=0){ctx.fillStyle='#5b8cff';ctx.beginPath();ctx.arc(entryN*cw+cw/2,y(D.e),4,0,7);ctx.fill()}
}
function setMsg(h){$('dMsg').innerHTML=h}
function ticksOf(b){return b[4]>=b[1]?[b[1],b[3],b[2],b[4]]:[b[1],b[2],b[3],b[4]]}
let timer=0;
function speed(){return $('dFast').checked?45:110}
function step(){
  if(!D)return;
  const b=D.bars[D.j];
  if(!b){finish(D.price,'time');return}
  const ts=ticksOf(b);
  const p=ts[D.tick];
  D.cur=D.cur||[b[0],b[1],b[1],b[1],b[1]];
  D.cur[2]=Math.max(D.cur[2],p);D.cur[3]=Math.min(D.cur[3],p);D.cur[4]=p;D.price=p;
  if(D.state==='live')D.maxAdv=Math.min(D.maxAdv,R(p));
  // checks: the live trade, or the ghost of it after you left
  const hitT=D.dir>0?p>=D.tgt:p<=D.tgt;
  const stopNow=D.state==='live'?D.stop:D.origStop;
  const hitS=D.dir>0?p<=stopNow:p>=stopNow;
  if(hitS||hitT){
    const outR=hitT?R(D.tgt):R(stopNow);
    if(D.state==='live'){finishLive(outR,hitT?'target':(D.be?'be':'stop'));if(D.state==='done')return}
    else{D.held=hitT?R(D.tgt):-1;return result()}
  }
  D.tick++;
  if(D.tick>=4){D.tick=0;D.cur=null;D.j++;if(D.j-D.i>90){const r=R(D.price);if(D.state==='live')finishLive(r,'time');else{D.held=r;return result()}}}
  drawR();draw();
  timer=setTimeout(step,D.state==='live'?speed():25);
}
function finishLive(r,how){
  D.you=r;D.how=how;
  if(how==='target'||how==='stop'||how==='time'){D.held=r;D.state='done';return result()}
  // a breakeven stop or a bail-out: keep playing the original plan as a ghost
  D.state='ghost';
  setMsg(how==='be'?'Breakeven stop hit at 0R. Watch what the original plan does…':'You\'re out at '+(r>=0?'+':'')+r.toFixed(2)+'R. Watch what the original plan does…');
  $('dBe').disabled=$('dOut').disabled=true;
}
function result(){
  clearTimeout(timer);D.state='done';drawR();draw();
  const you=D.you,held=D.held,how=D.how;
  const f=x=>(x>=0?'+':'')+x.toFixed(2)+'R';
  let m='';
  if(how==='target')m='<b>Target. '+f(you)+'.</b> You sat still and the plan paid.'+(D.maxAdv<-0.2?' On the way it went as far as <b>'+f(D.maxAdv)+'</b> against you. That\'s what a winner looks like from the inside.':'');
  else if(how==='stop')m='<b>Stopped out, '+f(you)+'.</b> And you let it happen. That\'s the skill. A loss you planned is a plan exit.';
  else if(how==='time')m='<b>90 minutes up, closed at '+f(you)+'.</b> No panic. That counts.';
  else{
    const left=how==='be'?'Breakeven stop: 0R.':'You left at '+f(you)+'.';
    m='<b>'+left+'</b> Holding the plan would have been <b>'+f(held)+'</b>. '+(held>you?'The exit cost you '+(held-you).toFixed(2)+'R.':'This time leaving saved '+(you-held).toFixed(2)+'R. Over many trades that\'s the rarer outcome. Check the tally below.');
  }
  setMsg(m);
  const all=store.get('mind.drills',[]);all.push({t:Date.now(),how,you,held});store.set('mind.drills',all.slice(-300));
  $('dStart').textContent='Next drill';$('dStart').disabled=false;$('dBe').disabled=$('dOut').disabled=true;
  drawStats();
}
function drawStats(){
  const all=store.get('mind.drills',[]);
  if(!all.length){$('dStats').innerHTML='';return}
  const sum=a=>a.reduce((s,x)=>s+x,0);
  const held=all.filter(x=>x.how==='target'||x.how==='stop'||x.how==='time');
  const bail=all.filter(x=>x.how==='out');
  const be=all.filter(x=>x.how==='be');
  const f=x=>(x>=0?'+':'')+x.toFixed(2)+'R';
  let h='<p><b>'+all.length+'</b> drills. Held to the plan <b>'+held.length+'</b> times, total '+f(sum(held.map(x=>x.you)))+'.</p>';
  if(bail.length)h+='<p>Got out early <b>'+bail.length+'</b> times: you made '+f(sum(bail.map(x=>x.you)))+'. Holding would have made '+f(sum(bail.map(x=>x.held)))+'.</p>';
  if(be.length)h+='<p>Moved to breakeven <b>'+be.length+'</b> times and got tagged: 0R. The plan would have made '+f(sum(be.map(x=>x.held)))+' on those.</p>';
  $('dStats').innerHTML=h+'<button type="button" class="link" id="dReset">Reset drill stats</button>';
  $('dReset').onclick=()=>{if(confirm('Clear all drill results?')){store.set('mind.drills',[]);drawStats()}};
}
$('dStart').onclick=async()=>{
  clearTimeout(timer);$('dStart').disabled=true;setMsg('Loading a recorded morning…');
  try{D=await newDrill()}catch(err){setMsg('Couldn\'t load recorded futures bars ('+err.message+'). Open the site through the server or GitHub Pages, not straight from disk.');$('dStart').disabled=false;return}
  const side=$('dSide');side.textContent=D.dir>0?'LONG':'SHORT';side.className='side '+(D.dir>0?'long':'short');
  $('dWhen').textContent=D.date+' '+ET.format(new Date(D.bars[D.i][0]*1000))+' ET';
  cv.classList.remove('idle');
  D.state='live';D.j=D.i+1;
  setMsg('You\'re <b>'+(D.dir>0?'long':'short')+'</b> at '+D.e.toLocaleString()+'. Stop '+D.stopPts+' pts away (−1R), target '+D.tgtPts+' pts (+1.25R). It\'s paid for. Sit still.');
  $('dBe').disabled=$('dOut').disabled=false;
  drawR();draw();timer=setTimeout(step,600);
};
$('dBe').onclick=()=>{if(!D||D.state!=='live')return;D.be=true;D.stop=D.e;$('dBe').disabled=true;setMsg('Stop moved to your entry. Watch what happens.')};
$('dOut').onclick=()=>{if(!D||D.state!=='live')return;finishLive(R(D.price),'out')};
$('dDollars').onchange=drawR;
addEventListener('resize',draw);
drawStats();draw();

/* ---------- your numbers ---------- */
const N=$('numbers');
if(!DATA){N.innerHTML='<p class="hint top0">No recorded futures bars yet, so there\'s nothing to measure.</p>'}
else{
  const be20=DATA.be.find(r=>r.t===20)||DATA.be[0];
  const rows=DATA.be.map(r=>'<tr><td>Up <b>'+r.t+' pts</b></td><td><b>'+pct(r.back/r.reached)+'</b></td><td>'+pct(r.wick/Math.max(1,r.back))+'</td><td>'+pct(r.backThenTarget/Math.max(1,r.back))+'</td></tr>').join('');
  const srows=DATA.stops.map(r=>'<tr><td><b>'+r.s+' pts</b> ($'+r.s*PT+')</td><td><b>'+pct(r.hitIn5)+'</b></td><td>'+pct(r.hitIn15)+'</td></tr>').join('');
  N.innerHTML=
   '<h2>Breakeven stops on '+DATA.sym+'</h2>'+
   '<p class="hint top0">Measured on every minute from 9:30 to 11:00 as an entry, long and short, over '+DATA.days+' recorded mornings ('+DATA.from+' to '+DATA.to+'). These are random entries, not your setups, but they show how this market moves.</p>'+
   '<table><tr><th>Once you\'re…</th><th>Comes back to entry before 2×</th><th>…and only as a wick (5-min closed on your side)</th><th>…then goes on to 2× anyway</th></tr>'+rows+'</table>'+
   '<div class="callout">After being up 20 points with your stop at entry, price came back and tagged it <b>'+pct(be20.back/be20.reached)+'</b> of the time before reaching +40. Of those tags, <b>'+pct(be20.wick/Math.max(1,be20.back))+'</b> were just a wick: the 5-minute candle closed back on your side. What happened to you on MNQ today is the normal case, not bad luck.</div>'+
   '<h2 style="margin-top:20px">How much room the stop needs</h2>'+
   '<p class="hint top0">A normal 1-minute candle in the morning is <b>'+DATA.m1.toFixed(1)+' pts</b> tall. A normal 5-minute candle is <b>'+DATA.m5.toFixed(1)+' pts</b>, and 1 in 10 is over <b>'+DATA.m5hi.toFixed(1)+'</b>. A stop smaller than a normal 5-minute candle is a stop that normal movement will reach.</p>'+
   '<table><tr><th>Stop</th><th>Reached by normal movement within 5 min</th><th>within 15 min</th></tr>'+srows+'</table>';
}

/* ---------- straight talk ---------- */
const be20=DATA&&(DATA.be.find(r=>r.t===20)||DATA.be[0]);
const beTxt=be20?pct(be20.back/be20.reached):'about half';
const s30=DATA&&DATA.stops.find(r=>r.s===30);
$('talk').innerHTML=
 '<h3>"Too risky or too safe, it bites me either way."</h3>'+
 '<p>It was the same mistake both times. In both trades the exit was decided by how the P&amp;L felt at that moment, not by a line you picked before you clicked. Too risky and too safe are two faces of one problem: deciding exits while you\'re scared. Fix that and both go away.</p>'+
 '<span class="rule">Exits are picked before entry. During the trade you only check whether one of them happened.</span>'+
 '<h3>The MNQ breakeven wick</h3>'+
 '<p>You were up 20, moved the stop to entry, and a fast wick took you out before it ran. On your own recorded data that happens about <b>'+beTxt+'</b> of the time. A breakeven stop isn\'t safety, it\'s a stop placed inside normal noise. It feels smart because it can\'t lose money, but it keeps cutting off the winners that are supposed to pay for your losers.</p>'+
 '<span class="rule">Don\'t move the stop to entry. Once you\'re up 1R, trail it behind the last completed 5-minute swing, a level the market actually made, not your entry price.</span>'+
 (s30?'<h3>The stop you can afford vs. the stop MNQ needs</h3>'+
 '<p>Your $60 risk on 1 MNQ is a 30-point stop. On these mornings, normal movement reaches a 30-point stop within 5 minutes <b>'+pct(s30.hitIn5)+'</b> of the time, and a normal 5-minute candle is <b>'+DATA.m5.toFixed(0)+' points</b> tall. So you weren\'t too scared or too greedy. The stop was sitting where the market goes every few minutes anyway, and that feeds the panic: you watch it get close to your stop over and over.</p>'+
 '<span class="rule">Pick the stop from the chart first, then check the dollars. If the stop the market needs costs more than you can shrug at, skip the trade or wait for a calmer time of day. Don\'t shrink the stop to fit your wallet.</span>':'')+
 '<h3>The NVDA put</h3>'+
 '<p>It went from +15% to −5% fast, you left on a −$7 move before the 5-minute candle closed, and then it ran 100%+. The trade wasn\'t wrong. The feeling was loud. And if −$7 sets off a panic, the position is too big for your nerves right now. That isn\'t a weakness, it\'s information.</p>'+
 '<span class="rule">No exits mid-candle. Your hard stop, your target, or a 5-minute <b>close</b> past your line. If you\'re out and it sets up again, re-entering is allowed.</span>'+
 '<h3>"$150 is a full day of work."</h3>'+
 '<p>That math is real, and it\'s why your body treats every red tick like losing hours of your life. So do that math once, before the trade, with the ticket above. Pick the amount, decide it\'s already gone, then watch your lines, not the dollar number. If your platform can hide open P&amp;L or show it in ticks, turn that on. And if a ticket costs more than you can treat as already spent, size down until it doesn\'t.</p>'+
 '<span class="rule">Size so the stop costs an amount you can shrug at. Grow it only after 10 plan exits in a row.</span>'+
 '<h3>The Discord</h3>'+
 '<p>You see their wins. You don\'t see their stop-outs, their blown accounts or their first two years. The only person to compare yourself with is last week\'s Alex, on one number: plan exits. Get that number up and the money comes after it. Chasing the money first is what keeps the number down.</p>'+
 '<span class="rule">One job per trade: follow the plan. Log it. That\'s the whole game for now.</span>';
})();
`;
