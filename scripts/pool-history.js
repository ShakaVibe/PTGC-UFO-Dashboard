// AUD-12: full pool coverage for liquidity / LP history. Volume keeps its original pool set.
'use strict';
const fs = require('fs');
const path = require('path');

const TOKENS = {
  PTGC: '0x94534eeee131840b1c0f61847c572228bdfdde93',
  UFO:  '0x49ed499433bee42dd34c169470fef2c8f9fae6e6'
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lower = v => String(v || '').toLowerCase();
const validAddr = a => /^0x(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(lower(a));
const positive = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
const num = v => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : 0; };

function readJson(dir, name) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); }
  catch (e) { return null; }
}
function geckoAddress(p) {
  return lower(p?.attributes?.address || p?.id?.split('_')[1]);
}
function geckoTokens(p) {
  return ['base_token', 'quote_token'].map(k => lower(p?.relationships?.[k]?.data?.id).replace(/^pulsechain_/, ''));
}
function geckoMatches(p, name) {
  const ts = geckoTokens(p);
  if (!ts[0] && !ts[1]) return true;   // registry-checked known pool without relationship data
  return ts.includes(TOKENS[name]);
}
function dexMatches(p, name) {
  return !!p && (!p.chainId || p.chainId === 'pulsechain') &&
    [lower(p.baseToken?.address), lower(p.quoteToken?.address)].includes(TOKENS[name]);
}

function knownPools(dir, name) {
  const out = new Map();
  const add = a => { a = lower(a); if (validAddr(a) && !out.has(a)) out.set(a, null); };
  const sw = readJson(dir, 'swap-volume.json');
  for (const [a, p] of Object.entries(sw?.pools || {})) {
    const ts = [lower(p?.token0), lower(p?.token1)];
    if (validAddr(a) && ((ts[0] || ts[1]) ? ts.includes(TOKENS[name]) : (p?.tokens || []).includes(name))) {
      out.set(lower(a), ts[0] || ts[1] ? ts : null);
    }
  }
  const burn = readJson(dir, 'burn-summary.json');
  for (const n of Object.keys(TOKENS)) {
    const pairs = burn?.[n]?.pairs;
    for (const p of (Array.isArray(pairs) ? pairs : pairs?.pairs || [])) {
      if (dexMatches(p, name) && validAddr(p.pairAddress)) {
        out.set(lower(p.pairAddress), [lower(p.baseToken?.address), lower(p.quoteToken?.address)]);
      }
    }
  }
  const prev = readJson(dir, 'coingecko-data.json');
  for (const a of prev?.[name]?.historyCoverage?.pools || []) add(a);
  return out;
}

async function requestJson(url) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, {
        headers: { accept: 'application/json', 'User-Agent': 'Pool-History/1.0' },
        signal: AbortSignal.timeout(20000)
      });
      if (!r.ok) {
        const e = new Error('HTTP ' + r.status + ' from ' + new URL(url).host);
        e.status = r.status;
        throw e;
      }
      return await r.json();
    } catch (e) {
      last = e;
      if (attempt === 3 || (e.status && e.status !== 429 && e.status < 500)) break;
      await sleep(e.status === 429 ? 10000 * attempt : 1000 * attempt);
    }
  }
  throw last;
}

// Convert a CoinGecko/GeckoTerminal pool to the shape used by the DexScreener totals.
function asDexPair(p, name, registry) {
  const a = geckoAddress(p), at = p?.attributes || {};
  let [base, quote] = geckoTokens(p);
  if ((!base || !quote) && registry?.get(a)) [base, quote] = registry.get(a);
  if (![base, quote].includes(TOKENS[name])) return null;
  const usd = num(at.reserve_in_usd);
  let price = num(at.token_price_usd);
  if (!price) price = num(base === TOKENS[name] ? at.base_token_price_usd : at.quote_token_price_usd);
  // DexScreener indexes neither reserves nor trades for some pools. Half of a pool's USD
  // reserve divided by the token price is the balanced-pool estimate for that token's side.
  const amount = price > 0 ? usd / 2 / price : 0;
  return {
    chainId: 'pulsechain', pairAddress: a, dexId: lower(p?.relationships?.dex?.data?.id) || 'unknown',
    baseToken: { address: base }, quoteToken: { address: quote },
    liquidity: base === TOKENS[name] ? { usd, base: amount } : { usd, quote: amount },
    estimatedTokenAmount: true
  };
}

function tokenAmount(p, name) {
  const a = TOKENS[name];
  if (lower(p?.baseToken?.address) === a) return num(p?.liquidity?.base);
  if (lower(p?.quoteToken?.address) === a) return num(p?.liquidity?.quote);
  return 0;
}

/* Additional DexScreener pairs, 30 addresses per request. Pools DexScreener does not index
   are filled from CoinGecko data (supplied by the CoinGecko job, or public GeckoTerminal). */
async function extraDexPairs(dir, name, basePairs, geckoPools = null) {
  const registry = knownPools(dir, name);
  const seen = new Set(basePairs.map(p => lower(p.pairAddress)).filter(Boolean));
  if (geckoPools) for (const [a, p] of geckoPools) {
    if (!registry.has(a) || !registry.get(a)) {
      const ts = geckoTokens(p);
      registry.set(a, ts[0] && ts[1] ? ts : registry.get(a) || null);
    }
  }
  // Registry entries without relationships (pair-volume only) still need checking.
  const missing = [...registry.keys()].filter(a => !seen.has(a));
  const extra = [];
  for (let i = 0; i < missing.length; i += 30) {
    await sleep(500);
    const chunk = missing.slice(i, i + 30);
    const j = await requestJson('https://api.dexscreener.com/latest/dex/pairs/pulsechain/' + chunk.join(','));
    if (!j || typeof j !== 'object' || j.error || (!Array.isArray(j.pairs) && j.pairs !== null && j.pairs !== undefined))
      throw new Error('unexpected DexScreener pairs response');
    if (!('pairs' in j) && !j.schemaVersion) throw new Error('unexpected DexScreener pairs response');
    const asked = new Set(chunk);
    for (const p of j.pairs || []) {
      const a = lower(p?.pairAddress);
      if (!asked.has(a) || seen.has(a) || !dexMatches(p, name)) continue;
      seen.add(a);
      // A pool with no liquidity object may still be priced by GeckoTerminal.
      if (p.liquidity && (num(p.liquidity.usd) > 0 || tokenAmount(p, name) > 0)) extra.push(p);
      else seen.delete(a);
    }
  }

  const have = new Set(basePairs.map(p => lower(p.pairAddress)));
  for (const p of extra) have.add(lower(p.pairAddress));
  let fallback = missing.filter(a => !have.has(a));

  let g = geckoPools;
  if (!g && fallback.length) {
    g = new Map();
    for (let i = 0; i < fallback.length; i += 30) {
      await sleep(2100);
      const chunk = fallback.slice(i, i + 30);
      const j = await requestJson('https://api.geckoterminal.com/api/v2/networks/pulsechain/pools/multi/' + chunk.join(','));
      if (!Array.isArray(j?.data)) throw new Error('unexpected GeckoTerminal pools response');
      for (const p of j.data) g.set(geckoAddress(p), p);
    }
  }
  for (const a of fallback) {
    const p = g && g.get(a);
    if (!p) continue;
    const converted = asDexPair(p, name, registry);
    if (converted) { extra.push(converted); have.add(a); }
  }
  return extra;
}

/* Write-time guard. A >50% drop is held back once; the next run accepts it only if it
   independently confirms a similar level. Zero and non-finite values are never written. */
function checkWrite(history, label, name, value, timestamp) {
  if (!positive(value)) {
    console.warn('::warning::' + label + ' ' + name + ': invalid history value (' + value + ') — not written.');
    return false;
  }
  let prev = null;
  const rows = history.snapshots || [];
  for (let i = rows.length - 1; i >= 0; i--) {
    if (positive(rows[i]?.[name])) { prev = rows[i]; break; }
  }
  const clear = () => {
    if (history.pendingDrops) {
      delete history.pendingDrops[name];
      if (!Object.keys(history.pendingDrops).length) delete history.pendingDrops;
    }
  };
  const now = Date.parse(timestamp);
  if (prev && now - Date.parse(prev.timestamp) <= 48 * 3600000 && value < prev[name] * 0.5) {
    const pending = history.pendingDrops?.[name];
    const confirmed = pending && positive(pending.value) &&
      now - Date.parse(pending.timestamp) > 0 && now - Date.parse(pending.timestamp) <= 48 * 3600000 &&
      Math.abs(value - pending.value) <= pending.value * 0.2;
    if (!confirmed) {
      history.pendingDrops = history.pendingDrops || {};
      history.pendingDrops[name] = { timestamp, value };
      console.warn('::warning::' + label + ' ' + name + ': drop of more than 50% (' + prev[name] + ' → ' + value + ') — waiting for the next run to confirm.');
      return false;
    }
  }
  clear();
  return true;
}

/* --dry-run: all reads of the original data remain possible, every output goes elsewhere. */
function dryRunDir() {
  if (!process.argv.includes('--dry-run')) return null;
  const arg = process.argv.find(a => a.startsWith('--dry-run-dir='));
  const target = arg ? path.resolve(arg.slice('--dry-run-dir='.length)) : fs.mkdtempSync(path.join(require('os').tmpdir(), 'pool-history-dry-run-'));
  const source = fs.realpathSync('./data');
  fs.mkdirSync(target, { recursive: true });
  const real = fs.realpathSync(target);
  if (real === source || real.startsWith(source + path.sep)) throw new Error('dry-run output must be outside the data directory');
  console.log('DRY RUN: reading live data and writing only to ' + real);
  return real;
}

module.exports = { TOKENS, lower, validAddr, positive, num, knownPools, geckoAddress, geckoTokens,
  geckoMatches, dexMatches, extraDexPairs, tokenAmount, checkWrite, dryRunDir, sleep };
