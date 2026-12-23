// Puts the finished days of mamba/calls.json on the live site: one commit holding that file
// and nothing else, then a push. Today's posts are always left out; they go up the next run.
// Used by the daily "mamba-levels" scheduled task. Other changed or staged files are not touched.
//
//   node tools/mamba-publish.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..'), FILE = 'mamba/calls.json';
// commits already waiting to go up are fine if they are only recorded data (push-data.cmd) or this file
const DATA = /^(futures|options|sessions|volatility)\/|^mamba\/calls\.json$/;
const git = (args, opt = {}) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...opt, env: { ...process.env, ...opt.env } }).trim();
const stop = (m) => { console.error('NOT PUBLISHED: ' + m); process.exit(1); };

try {
  if (git(['rev-parse', '--abbrev-ref', 'HEAD']) !== 'main') stop('the project is not on the main branch');
  git(['fetch', '-q', 'origin', 'main']);
  if (+git(['rev-list', '--count', 'HEAD..origin/main'])) stop('GitHub has newer changes than this computer; the data recorder picks those up, then the next run can publish');
  const waiting = git(['diff', '--name-only', 'origin/main...HEAD']).split('\n').filter(Boolean);
  const other = waiting.filter((f) => !DATA.test(f));
  if (other.length) stop('there are unpushed code changes that would go up too: ' + other.join(', '));

  const db = JSON.parse(fs.readFileSync(path.join(ROOT, FILE), 'utf8'));
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const { days, ...head } = db, done = days.filter((d) => d.date < today);
  const live = JSON.parse(git(['show', 'HEAD:' + FILE])).days;
  const gone = live.filter((l) => !done.some((d) => d.date === l.date));
  if (gone.length) stop('days already online are missing from the file here: ' + gone.map((d) => d.date).join(', '));

  if (JSON.stringify(live) !== JSON.stringify(done)) {
    const text = JSON.stringify(head, null, 2).replace(/\n}$/, '') + ',\n  "days": [\n' + done.map((x) => '    ' + JSON.stringify(x)).join(',\n') + '\n  ]\n}\n';
    const blob = git(['hash-object', '-w', '--stdin'], { input: text }), entry = `100644,${blob},${FILE}`;
    const tmp = path.join(os.tmpdir(), `mamba-index-${process.pid}`), env = { GIT_INDEX_FILE: tmp };
    try {
      git(['read-tree', 'HEAD'], { env });
      git(['update-index', '--add', '--cacheinfo', entry], { env });
      const tree = git(['write-tree'], { env }), was = git(['rev-parse', 'HEAD']);
      const commit = git(['commit-tree', tree, '-p', was, '-m', `Mamba levels through ${done.at(-1).date} (automatic)`]);
      git(['update-ref', 'refs/heads/main', commit, was]);
    } finally { fs.rmSync(tmp, { force: true }); }
    git(['update-index', '--add', '--cacheinfo', entry]);
  } else if (!waiting.length) {
    console.log(`nothing new to publish (online through ${done.at(-1).date})`);
    process.exit(0);
  }
  git(['push', '-q', 'origin', 'main']);
  console.log(`published: online through ${done.at(-1).date}`);
} catch (e) { stop(String(e.stderr || e.message).trim()); }
