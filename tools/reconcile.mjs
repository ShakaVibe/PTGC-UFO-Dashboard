#!/usr/bin/env node
// tools/reconcile.mjs — AUD-57. Compare published supply, burns and liquidity with on-chain reads.
// Report-only: always exits 0, including RPC failures and drift. Does not write published data.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const rpcPool = require('../scripts/rpc-pool.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const BURN = '0x0000000000000000000000000000000000000369';
const PTGC = '0x94534EeEe131840b1c0F61847c572228bdfDDE93';
const UFO_V1 = '0x456548A9B56eFBbD89Ca0309edd17a9E20b04018';
const UFO_V2 = '0x49eD499433Bee42DD34C169470feF2C8f9fAe6e6';
const FACTORY = '0x29eA7545DEf87022BAdc76323F373EA1e707C523';
const CORES = [
  '0xA1077a294dDE1B09bB078844df40758a5D0f9a27',
  '0x95B303987A60C71504D99Aa1b13B4DA07b0790ab',
  '0x2fa878ab3f87cc1c9737fc071108f904c0b0c95d',
  '0x2b591e99afe9f32eaa6214f7b7629768c40eeb39',
  '0x57fde0a71132198bbec939b98976993d8d89d225',
  '0xF6f8Db0aBa00007681F8fAF16A0FDa1c9B030b11',
  '0x02DcdD04e3F455D838cd1249292C58f3B79e3C3C',
];
const SUPPLY = { PTGC: 333333333333, UFO: 999999999051 };
const TOL = { burns: 100, lpTokensPct: 2, liquidityPct: 5, supply: 0 };

const pad = a => a.replace(/^0x/, '').toLowerCase().padStart(64, '0');
const readJson = rel => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

async function rpc(method, params) {
  const body = { jsonrpc: '2.0', id: 1, method, params };
  const r = await rpcPool.poolFetch({ attemptMs: 20000, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!j || j.error || typeof j.result !== 'string') throw new Error(method + ' failed: ' + JSON.stringify(j && j.error || j).slice(0, 180));
  return j.result;
}
async function call(to, data, block = 'latest') {
  return rpc('eth_call', [{ to, data }, block]);
}
const toTokens = hex => Number(BigInt(hex === '0x' ? '0x0' : hex)) / 1e18;
async function balanceOf(token, holder, block = 'latest') {
  return toTokens(await call(token, '0x70a08231' + pad(holder), block));
}
async function totalSupply(token) {
  return toTokens(await call(token, '0x18160ddd'));
}
async function getPair(a, b) {
  const r = await call(FACTORY, '0xe6a43905' + pad(a) + pad(b));
  const p = '0x' + r.slice(-40);
  return /^0x0{40}$/.test(p) ? null : p.toLowerCase();
}

function row(name, published, onchain, tolerance, kind, note) {
  if (onchain == null || !Number.isFinite(onchain) || published == null || !Number.isFinite(Number(published))) {
    return { name, published, onchain, status: 'unavailable', note: note || 'missing value' };
  }
  const pub = Number(published);
  const diff = onchain - pub;
  let ok;
  if (kind === 'abs') ok = Math.abs(diff) <= tolerance;
  else {
    const base = Math.max(Math.abs(pub), 1e-9);
    ok = Math.abs(diff) / base * 100 <= tolerance;
  }
  return {
    name, published: pub, onchain, diff,
    diffPct: pub === 0 ? null : diff / pub * 100,
    tolerance: kind === 'abs' ? tolerance + ' tokens' : tolerance + '%',
    status: ok ? 'ok' : 'drift',
    note: note || undefined,
  };
}

async function sumBalances(token, holders, block = 'latest') {
  let sum = 0;
  const failed = [];
  for (const h of holders) {
    try { sum += await balanceOf(token, h, block); }
    catch (e) { failed.push(h); }
  }
  return { sum, failed };
}

async function main() {
  const report = { generatedAt: new Date().toISOString(), reportOnly: true, checks: [], notes: [] };
  let burn, alloc, swap;
  try { burn = readJson('data/burn-summary.json'); } catch (e) { report.notes.push('burn-summary.json unreadable: ' + e.message); }
  try { alloc = readJson('data/token-allocation.json'); } catch (e) { report.notes.push('token-allocation.json unreadable: ' + e.message); }
  try { swap = readJson('data/swap-volume.json'); } catch (e) { report.notes.push('swap-volume.json unreadable: ' + e.message); }

  try {
    const ptgcSupply = await totalSupply(PTGC);
    const ufoSupply = await totalSupply(UFO_V2);
    report.checks.push(row('PTGC totalSupply vs published starting supply', SUPPLY.PTGC, ptgcSupply, TOL.supply, 'abs', 'exact match expected'));
    report.checks.push(row('UFO v2 totalSupply vs published starting supply', SUPPLY.UFO, ufoSupply, TOL.supply, 'abs', 'exact match expected'));
  } catch (e) {
    report.checks.push({ name: 'totalSupply', status: 'unavailable', note: e.message });
  }

  try {
    const ptgcBurn = await balanceOf(PTGC, BURN);
    if (burn) report.checks.push(row('PTGC burn-summary totalBurned vs burn-wallet balance', burn.PTGC.totalBurned, ptgcBurn, TOL.burns, 'abs'));
    if (alloc) report.checks.push(row('PTGC allocation burned vs burn-wallet balance', alloc.tokens.PTGC.allocation.burned.amount, ptgcBurn, TOL.burns, 'abs'));
  } catch (e) {
    report.checks.push({ name: 'PTGC burns', status: 'unavailable', note: e.message });
  }

  try {
    const v2Burn = await balanceOf(UFO_V2, BURN);
    if (alloc) report.checks.push(row('UFO allocation burned vs UFO v2 burn-wallet balance', alloc.tokens.UFO.allocation.burned.amount, v2Burn, TOL.burns, 'abs', 'allocation reads the live UFO v2 contract'));
  } catch (e) {
    report.checks.push({ name: 'UFO v2 burns', status: 'unavailable', note: e.message });
  }

  try {
    const frozen = burn && burn.UFO && burn.UFO.archive && burn.UFO.archive.frozen;
    const cutoff = burn && burn.UFO && burn.UFO.archive && burn.UFO.archive.cutoffBlock;
    const latest = await balanceOf(UFO_V1, BURN);
    if (burn && frozen && cutoff) {
      const atCutoff = await balanceOf(UFO_V1, BURN, '0x' + Number(cutoff).toString(16));
      report.checks.push(row('UFO v1 burn-summary totalBurned vs burn-wallet balance at cutoff block ' + cutoff, burn.UFO.totalBurned, atCutoff, TOL.burns, 'abs', 'frozen archive'));
      const info = row('UFO v1 burn-wallet balance now vs frozen published total', burn.UFO.totalBurned, latest, TOL.burns, 'abs', 'informational: the published figure is frozen at the cutoff, so later residual burns can move the live balance');
      if (info.status === 'drift') info.status = 'info';
      report.checks.push(info);
    } else if (burn) {
      report.checks.push(row('UFO v1 burn-summary totalBurned vs burn-wallet balance', burn.UFO.totalBurned, latest, TOL.burns, 'abs'));
    }
  } catch (e) {
    report.checks.push({ name: 'UFO v1 burns', status: 'unavailable', note: e.message });
  }

  async function listedLp(sym, token, pairs) {
    const addrs = [...new Set(pairs.map(p => String(p.pairAddress || '').toLowerCase()).filter(a => /^0x[0-9a-f]{40}$/.test(a)))];
    const { sum, failed } = await sumBalances(token, addrs);
    return { sum, failed, n: addrs.length };
  }

  if (burn) {
    for (const [sym, token] of [['PTGC', PTGC], ['UFO', UFO_V2]]) {
      try {
        const pairs = burn[sym].pairs.pairs || [];
        const got = await listedLp(sym, token, pairs);
        const note = got.failed.length ? got.failed.length + ' pair reads failed' : got.n + ' listed pairs';
        report.checks.push(row(sym + ' burn-summary tokensInLP vs on-chain balances of listed pairs', burn[sym].tokensInLP, got.sum, TOL.lpTokensPct, 'pct', note));
        // USD liquidity: compare published pair liquidity.usd only as a sum check against totalLiquidity (file consistency),
        // and compare on-chain token reserves to published liquidity.base/quote where the token is base or quote.
        let pubUsd = 0, chainToken = 0, pubToken = 0, compared = 0;
        for (const p of pairs) {
          pubUsd += Number(p.liquidity && p.liquidity.usd) || 0;
          const addr = String(p.pairAddress || '').toLowerCase();
          if (!/^0x[0-9a-f]{40}$/.test(addr)) continue;
          const base = String(p.baseToken && p.baseToken.address || '').toLowerCase();
          const quote = String(p.quoteToken && p.quoteToken.address || '').toLowerCase();
          const side = base === token.toLowerCase() ? 'base' : quote === token.toLowerCase() ? 'quote' : null;
          if (!side || !p.liquidity || p.liquidity[side] == null) continue;
          try {
            const bal = await balanceOf(token, addr);
            chainToken += bal;
            pubToken += Number(p.liquidity[side]) || 0;
            compared++;
          } catch {}
        }
        report.checks.push(row(sym + ' published pair token reserves vs on-chain pair balances', pubToken, chainToken, TOL.lpTokensPct, 'pct', compared + ' pairs with a published token-side reserve'));
        report.checks.push({
          name: sym + ' published totalLiquidity USD',
          published: burn[sym].pairs.totalLiquidity,
          pairUsdSum: pubUsd,
          status: 'info',
          note: 'USD liquidity is a DexScreener figure. On-chain check uses token balances in the pools (LP tokens, 2%), not a USD reprice.',
        });
      } catch (e) {
        report.checks.push({ name: sym + ' LP', status: 'unavailable', note: e.message });
      }
    }
  }

  if (alloc) {
    for (const [sym, token, other] of [['PTGC', PTGC, UFO_V2], ['UFO', UFO_V2, PTGC]]) {
      try {
        const pools = new Set();
        for (const o of [...CORES, other]) {
          const p = await getPair(token, o);
          if (p) pools.add(p);
        }
        const vsPools = Object.entries((swap && swap.pools) || {});
        for (const [a, pl] of vsPools) if ((pl.tokens || []).includes(sym)) pools.add(a.toLowerCase());
        const got = await sumBalances(token, [...pools]);
        report.checks.push(row(sym + ' allocation inLP vs on-chain balances of allocation pools', alloc.tokens[sym].allocation.inLP.amount, got.sum, TOL.lpTokensPct, 'pct', pools.size + ' pools (factory cores + swap-volume pools)' + (got.failed.length ? '; ' + got.failed.length + ' failed' : '')));
      } catch (e) {
        report.checks.push({ name: sym + ' allocation inLP', status: 'unavailable', note: e.message });
      }
    }
  }

  const drift = report.checks.filter(c => c.status === 'drift');
  const unavailable = report.checks.filter(c => c.status === 'unavailable');
  report.summary = { checks: report.checks.length, drift: drift.length, unavailable: unavailable.length, ok: report.checks.filter(c => c.status === 'ok').length };
  const out = process.env.RECONCILE_OUT || path.join(root, 'reconcile-report.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  console.log('AUD-57 reconcile (report-only)');
  for (const c of report.checks) {
    const bits = [c.status.toUpperCase(), c.name];
    if (c.published != null) bits.push('published=' + c.published);
    if (c.onchain != null) bits.push('onchain=' + c.onchain);
    if (c.diff != null) bits.push('diff=' + c.diff);
    if (c.diffPct != null) bits.push('diffPct=' + Number(c.diffPct).toFixed(4));
    if (c.tolerance) bits.push('tol=' + c.tolerance);
    if (c.note) bits.push(c.note);
    console.log(bits.join(' | '));
  }
  console.log('summary', JSON.stringify(report.summary));
  console.log('wrote', out);
}

main().catch(e => {
  console.log('AUD-57 reconcile could not finish: ' + (e && e.message || e));
  process.exitCode = 0;
}).then(() => { process.exitCode = 0; });
