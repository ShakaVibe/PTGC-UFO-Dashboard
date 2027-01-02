// AUD-17: internal generator caches travel between hourly runs in GitHub Actions cache.
// The files remain tracked in git. Git receives a durable checkpoint about once a day,
// and immediately if the Actions cache could not be saved.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fsAtomic from './fs-atomic.js';

const { writeAtomic } = fsAtomic;
export const FILES = {
  'data/swap-volume-cache.json': d => [d.cursor?.block ?? 0, d.feeCursor?.block ?? 0],
  'data/ufo-ptgc-burns-cache.json': d => [d.scannedTo?.v1 ?? 0, d.scannedTo?.v2 ?? 0, Date.parse(d.lastUpdated || '') || 0],
  'data/top-stakers-cache.json': d => [d.lastBlock ?? 0],
};
export const CHECKPOINT_MS = (24 * 60 - 15) * 60 * 1000;

export function blob(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  return crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + b.length), Buffer.from([0]), b])).digest('hex');
}

function head(root, f) {
  try {
    return execFileSync('git', ['show', 'HEAD:' + f], { cwd: root, maxBuffer: 128 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return null; }
}
function readJson(p, fallback = null) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
function parse(buf) {
  const d = JSON.parse(buf.toString());
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('cache is not an object');
  return d;
}
const paths = tmp => {
  if (!tmp) throw new Error('RUNNER_TEMP is required');
  const dir = path.join(tmp, 'pipeline-cache');
  return { dir, manifest: path.join(dir, 'manifest.json'), state: path.join(tmp, 'pipeline-cache-state.json'), plan: path.join(tmp, 'pipeline-cache-plan.json') };
};
const cachedPath = (p, f) => path.join(p.dir, path.basename(f));

export function restore(root, tmp, log = console.log) {
  const p = paths(tmp);
  const manifest = readJson(p.manifest, {});
  const state = { files: {} };
  for (const [f, progress] of Object.entries(FILES)) {
    try {
      const m = manifest?.files?.[f];
      if (!m) { log(f + ': no Actions cache; using git'); continue; }
      const current = head(root, f);
      if (!current) throw new Error('no git checkpoint');
      const currentHash = blob(current);
      if (!Array.isArray(m.allowed) || !m.allowed.includes(currentHash)) throw new Error('git checkpoint changed outside the cached pipeline; using git');
      const cached = fs.readFileSync(cachedPath(p, f));
      if (blob(cached) !== m.cacheHash) throw new Error('Actions cache checksum mismatch');
      const a = parse(cached), b = parse(current);
      if ((a.schema || 1) < (b.schema || 1)) throw new Error('Actions cache has an older schema');
      const pa = progress(a), pb = progress(b);
      if (pa.some((v, i) => !Number.isFinite(v) || v < pb[i])) throw new Error('Actions cache is behind git');
      const checkpointAt = currentHash === m.plannedHash ? m.plannedCheckpointAt : m.previousCheckpointAt;
      if (!Number.isFinite(checkpointAt)) throw new Error('unknown checkpoint time');
      writeAtomic(path.join(root, f), cached);
      state.files[f] = { checkpointAt };
      log(f + ': restored latest Actions cache');
    } catch (e) {
      log(f + ': ' + e.message + '; keeping git checkpoint');
    }
  }
  fs.mkdirSync(tmp, { recursive: true });
  writeAtomic(p.state, JSON.stringify(state));
  return state;
}

export function prepare(root, tmp, now = Date.now(), log = console.log) {
  const p = paths(tmp);
  const state = readJson(p.state, { files: {} }) || { files: {} };
  const manifest = { version: 1, files: {} };
  const defer = [];
  fs.mkdirSync(p.dir, { recursive: true });
  for (const f of Object.keys(FILES)) {
    try {
      const current = head(root, f);
      const data = fs.readFileSync(path.join(root, f));
      parse(data);
      if (!current) throw new Error('not tracked in git');
      const currentHash = blob(current), cacheHash = blob(data);
      const previous = state.files?.[f]?.checkpointAt;
      const known = Number.isFinite(previous) && previous <= now;
      let checkpoint = !known || now - previous >= CHECKPOINT_MS;
      // An unknown cache history always checkpoints. If the working file equals git, git is already current.
      if (known && currentHash === cacheHash && checkpoint) checkpoint = true;
      writeAtomic(cachedPath(p, f), data);
      manifest.files[f] = {
        cacheHash,
        allowed: [...new Set([currentHash, ...(checkpoint ? [cacheHash] : [])])],
        previousCheckpointAt: known ? previous : null,
        plannedHash: checkpoint ? cacheHash : null,
        plannedCheckpointAt: checkpoint ? now : null,
      };
      // If the current git copy and a planned checkpoint are identical, the planned timestamp applies.
      if (!checkpoint) defer.push(f);
      log(f + ': ' + (checkpoint ? 'git checkpoint this run' : 'Actions cache only; next git checkpoint later'));
    } catch (e) {
      // Commit the working file as before if this file cannot be prepared for Actions cache.
      log('::warning::' + f + ': ' + e.message + '; committing to git');
    }
  }
  writeAtomic(p.manifest, JSON.stringify(manifest));
  writeAtomic(p.plan, JSON.stringify({ defer }));
  return defer;
}

export function deferred(tmp, saved) {
  if (!saved) return [];
  const plan = readJson(paths(tmp).plan, { defer: [] });
  return Array.isArray(plan?.defer) ? plan.defer.filter(f => Object.hasOwn(FILES, f)) : [];
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname;
if (isMain) {
  const [cmd, file] = process.argv.slice(2);
  const root = process.cwd(), tmp = process.env.RUNNER_TEMP;
  if (cmd === 'restore') restore(root, tmp);
  else if (cmd === 'prepare') {
    prepare(root, tmp);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'prepared=true' + String.fromCharCode(10));
  } else if (cmd === 'defer') {
    process.exit(deferred(tmp, process.env.CACHE_SAVED === 'success').includes(file) ? 0 : 1);
  } else {
    console.error('Usage: node scripts/pipeline-cache.mjs restore|prepare|defer [file]');
    process.exit(2);
  }
}
