#!/usr/bin/env node
/** ha orch — Grok-only autonomy queue (nucleus HA, not Gordito/MC) */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { enqueue, listJobs, loadJob, requeue, HA } from '../orch/store.mjs';
import { HEALTH_PATH } from '../orch/guard.mjs';
import { existsSync, readFileSync } from 'node:fs';

const sub = process.argv[2] || 'help';
const rest = process.argv.slice(3);
const WORKER = join(HA, 'orch', 'worker.mjs');
const WATCHDOG = join(HA, 'orch', 'watchdog.mjs');

function arg(flag, fallback = '') {
  const i = rest.indexOf(flag);
  if (i >= 0 && rest[i + 1]) return rest[i + 1];
  return fallback;
}

function help() {
  console.log(`ha orch — HARD ALLOW Grok autonomy (Claude/Kimi off)

  ha orch add --title t --order "…" [--engine grok|ea|auto] [--cwd path]
  ha orch list [queued|running|done|failed]
  ha orch show <id>
  ha orch once              process one job (grok or ea)
  ha orch retry <id>        requeue a failed job
  ha orch up                pm2 start worker + watchdog
  ha orch down              pm2 stop/delete worker + watchdog
  ha orch sweep             watchdog once (reclaim + kill orphans)
  ha orch status

  engine=grok  (default) headless Grok Build + tools
  engine=ea    ExpressAI enclave (fast / private / ea_agent if needs files)
  engine=auto  short mechanical → ea, else grok
  Claude/Kimi: no.

This is the HA nucleus orch. Not mc.offwks :3002. Not Claude mesh.
Gordito/muchachos = same team alias, optional sidebar.
`);
}

function add() {
  const title = arg('--title');
  const order = arg('--order') || rest.filter((a) => !a.startsWith('--') && a !== title).join(' ').trim();
  const cwd = arg('--cwd') || '';
  const engine = arg('--engine') || 'auto';
  if (!order) {
    console.error('ha orch add --title t --order "do X" [--engine grok|ea|auto]');
    process.exit(1);
  }
  const j = enqueue({ title, order, cwd: cwd || undefined, engine });
  console.log(JSON.stringify({ ok: true, id: j.id, status: j.status, title: j.title, engine: j.engine }, null, 2));
}

function list() {
  const st = rest[0] && !rest[0].startsWith('-') ? rest[0] : '';
  const jobs = listJobs({ status: st || undefined, limit: 40 });
  console.log(
    JSON.stringify(
      jobs.map((j) => ({ id: j.id, status: j.status, title: j.title, engine: j.engine })),
      null,
      2,
    ),
  );
}

function show() {
  const id = rest[0];
  const j = loadJob(id);
  if (!j) {
    console.error('not found');
    process.exit(1);
  }
  console.log(JSON.stringify(j, null, 2));
}

function retry() {
  const id = rest[0];
  if (!id) {
    console.error('ha orch retry <id>');
    process.exit(1);
  }
  const j = requeue(id);
  console.log(JSON.stringify({ ok: true, id: j.id, status: j.status, engine: j.engine }, null, 2));
}

function once() {
  const r = spawnSync(process.execPath, [WORKER, '--once'], { stdio: 'inherit', env: process.env });
  process.exit(r.status ?? 1);
}

function pm2Start(name, script) {
  spawnSync('pm2', ['delete', name], { stdio: 'pipe', env: process.env });
  return spawnSync(
    'pm2',
    ['start', process.execPath, '--name', name, '--max-memory-restart', '250M', '--', script],
    { stdio: 'inherit', env: process.env },
  );
}

function up() {
  const w = pm2Start('ha-orch-grok', WORKER);
  pm2Start('ha-orch-watchdog', WATCHDOG);
  spawnSync('pm2', ['save'], { stdio: 'inherit' });
  process.exit(w.status ?? 1);
}

function down() {
  for (const n of ['ha-orch-grok', 'ha-orch-watchdog']) {
    spawnSync('pm2', ['stop', n], { stdio: 'inherit' });
    spawnSync('pm2', ['delete', n], { stdio: 'inherit' });
  }
  spawnSync('pm2', ['save'], { stdio: 'inherit' });
}

function sweep() {
  const r = spawnSync(process.execPath, [WATCHDOG, '--once'], { stdio: 'inherit', env: process.env });
  process.exit(r.status ?? 1);
}

function eaHealth() {
  const local = spawnSync('curl', ['-sS', '-m', '3', 'http://127.0.0.1:8787/v1/models'], {
    encoding: 'utf8',
    timeout: 5000,
  });
  let proxy = false;
  try {
    const j = JSON.parse(local.stdout || '{}');
    proxy = Array.isArray(j.data) && j.data.length > 0;
  } catch {
    proxy = false;
  }
  const r = spawnSync(
    process.execPath,
    [
      '-e',
      `import { ExpressAI } from '/Users/c/dev/expressai-tui/lib/client.mjs';
import { loadCookie } from '/Users/c/dev/expressai-tui/lib/session.mjs';
const ai = new ExpressAI({ cookie: loadCookie() });
const s = await ai.session().catch(()=>({authenticated:false}));
const c = await ai.credits().catch(()=>({}));
console.log(JSON.stringify({ ok: !!s.authenticated, user: s.user?.displayName || null, credits: c.credits ?? null }));`,
    ],
    { encoding: 'utf8', timeout: 8000 },
  );
  let cloud = { ok: false };
  try {
    cloud = JSON.parse((r.stdout || '').trim());
  } catch {
    cloud = { ok: false, error: (r.stderr || r.stdout || 'ea probe fail').slice(0, 200) };
  }
  return { ok: proxy || !!cloud.ok, proxy, cloud };
}

function status() {
  const by = {};
  for (const j of listJobs({ limit: 200 })) {
    by[j.status] = (by[j.status] || 0) + 1;
  }
  const pm = spawnSync('pm2', ['jlist'], { encoding: 'utf8' });
  let worker = 'unknown';
  let watchdog = 'unknown';
  try {
    const apps = JSON.parse(pm.stdout || '[]');
    worker = apps.find((a) => a.name === 'ha-orch-grok')?.pm2_env?.status || 'not-started';
    watchdog = apps.find((a) => a.name === 'ha-orch-watchdog')?.pm2_env?.status || 'not-started';
  } catch {
    worker = 'pm2-error';
  }
  let health = null;
  try {
    if (existsSync(HEALTH_PATH)) health = JSON.parse(readFileSync(HEALTH_PATH, 'utf8'));
  } catch {
    health = null;
  }
  console.log(
    JSON.stringify(
      {
        ok: true,
        worker,
        watchdog,
        engines: { grok: true, ea: true, claude: false, kimi: false },
        ea: eaHealth(),
        jobs: by,
        health: health
          ? {
              at: health.at,
              spendHint: health.spendHint,
              budget: health.budget,
              nestedGrok: health.procs?.nestedGrok || [],
              running: health.running || [],
            }
          : null,
        queue: join(HA, 'orch/queue/jobs'),
      },
      null,
      2,
    ),
  );
}

const map = { help, add, list, show, once, retry, up, down, sweep, status, '-h': help, '--help': help };
(map[sub] || help)();
