/**
 * CoinGecko Pro API Data Fetcher — Optimized
 *
 * Fetches volume, liquidity, transaction data, holder counts, and price changes
 * for PTGC and UFO tokens, plus RH Core price changes.
 * Runs every hour via GitHub Actions.
 *
 * NOTE: Does NOT update holder-history.json — managed by fetch-burn-history.js
 *
 * OPTIMIZATIONS vs original:
 *  1. Proactive 1200ms delay before every CoinGecko call → zero rate-limit hits
 *  2. Batch pool-info fetches via /pools/multi (up to 30 at once) → cuts ~50 calls to 2
 *  3. Liquidity, LP and transaction HISTORY cover every discovered pool (paginated list +
 *     on-chain swap-volume pools). Volume, and the current coingecko-data figures, keep the
 *     original first-page pool set, so the published volume does not change.
 *  4. Retries: 3 → 2, rate-limit wait: 60s → 30s
 *  5. Free APIs (PulseScan, DexScreener) use 500ms delay only
 *  6. Delay lives in fetchAPI only — no scattered sleep() calls
 */

const fs   = require('fs');
const path = require('path');
const PH = require('./pool-history.js');

// ─── Configuration ─────────────────────────────────────────────────────────────
const CONFIG = {
  apiKey:        process.env.COINGECKO_API_KEY,
  baseUrl:       'https://pro-api.coingecko.com/api/v3',
  network:       'pulsechain',
  outputDir:     './data',
  cgDelay:       2000,   // ms before every CoinGecko call (proactive rate-limit prevention)
  freeDelay:     500,    // ms before free API calls
  retries:       3,      // max retries on failure
  rateLimitWait: 30000,  // ms to wait if a 429 still occurs

  tokens: {
    PTGC: {
      address:     '0x94534EeEe131840b1c0F61847c572228bdfDDE93',
      mainPool:    '0xf5A89A6487D62df5308CDDA89c566C5B5ef94C11',
      decimals:    18,
      totalSupply: 333333333333
    },
    UFO: {
      // MIGRATION: new UFO contract + new UFO/WPLS main pool (post-2026-07-08).
      address:     '0x49eD499433Bee42DD34C169470feF2C8f9fAe6e6',
      mainPool:    '0xE221e6fC30e5787F0d551f980B4da1055D832A03',
      decimals:    18,
      totalSupply: 999999999051
    }
  },

  rhCores: {
    WPLS: '0xa1077a294dde1b09bb078844df40758a5d0f9a27',
    PLSX: '0x95b303987a60c71504d99aa1b13b4da07b0790ab',
    INC:  '0x2fa878ab3f87cc1c9737fc071108f904c0b0c95d',
    HEX:  '0x2b591e99afe9f32eaa6214f7b7629768c40eeb39',
    EHEX: '0x57fde0a71132198bbec939b98976993d8d89d225'
  }
};

// ─── Helpers ───────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * CoinGecko Pro API call.
 * Waits cgDelay BEFORE every request — prevents rate limiting proactively.
 */
async function fetchAPI(endpoint) {
  const url = `${CONFIG.baseUrl}${endpoint}`;
  await sleep(CONFIG.cgDelay);

  for (let attempt = 1; attempt <= CONFIG.retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'x-cg-pro-api-key': CONFIG.apiKey,
          'Content-Type': 'application/json'
        }
      });

      if (res.status === 429) {
        console.log(`Rate limited — waiting ${CONFIG.rateLimitWait / 1000}s (attempt ${attempt}/${CONFIG.retries})`);
        await sleep(CONFIG.rateLimitWait);
        continue;
      }

      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      return await res.json();

    } catch (err) {
      console.error(`Attempt ${attempt}/${CONFIG.retries} failed [${endpoint.slice(0, 60)}]:`, err.message);
      if (attempt === CONFIG.retries) throw err;
      await sleep(2000 * attempt);
    }
  }
}

// ─── CoinGecko fetchers ────────────────────────────────────────────────────────

/* 90-day change from the repo's own daily series (data/charts-data.json, built by
   build-charts-data.js). CoinGecko's contract endpoint has 7d/30d/60d/200d/1y but NO 90d;
   until 2026-09-16 d90 was filled with the 200-day figure and the dashboard printed it as
   "90D" (roadmap a3). Same arithmetic as index.html's _chgAt fallback: the last point vs the
   newest point at or before now-90d; null when the series is missing or too short. */
function changeFromDailySeries(symbol, days) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'charts-data.json'), 'utf8'));
    const s = j?.tokens?.[symbol]?.series;
    if (!Array.isArray(s) || s.length < 2) return null;
    const target = Date.now() - days * 86400000;
    if (s[0][0] > target) return null;                 // series younger than the window — no honest figure
    let base = s[0];
    for (const p of s) { if (p[0] <= target) base = p; else break; }
    const p0 = base[1], now = s[s.length - 1][1];
    return (p0 > 0 && now > 0) ? ((now - p0) / p0) * 100 : null;
  } catch (e) { return null; }
}

/* c22 (Audit III): CoinGecko's all-time high per token, from the same /coins call the price changes use. Published for PTGC
   only — UFO's ATH is the ORIGINAL contract's on purpose (index.html gotcha 0) and must not be overridden by the new listing. */
const ATH_SEEN = {};
async function fetchPriceChanges(address, name) {
  console.log(`  Price changes: ${name} (${address.slice(0, 10)}...)`);
  try {
    const data = await fetchAPI(`/coins/pulsechain/contract/${address}`);
    if (!data?.market_data) return null;
    const md = data.market_data;
    const ath = Number(md.ath && md.ath.usd);
    if (ath > 0) ATH_SEEN[name] = ath;
    const pc = {
      h24:  md.price_change_percentage_24h  || null,
      d7:   md.price_change_percentage_7d   || null,
      d30:  md.price_change_percentage_30d  || null,
      d60:  md.price_change_percentage_60d  || null,
      d90:  changeFromDailySeries(name, 90),        // CoinGecko has no 90d field — see above
      d200: md.price_change_percentage_200d || null,
      d1y:  md.price_change_percentage_1y   || null
    };
    console.log(`    7d=${pc.d7?.toFixed(2)}%  30d=${pc.d30?.toFixed(2)}%`);
    return pc;
  } catch (e) {
    console.error(`  Price change error [${name}]:`, e.message);
    return null;
  }
}

async function fetchTokenPools(address) {
  console.log(`  Fetching pool list for ${address.slice(0, 10)}...`);
  try {
    const data = await fetchAPI(`/onchain/networks/${CONFIG.network}/tokens/${address}/pools?page=1`);
    return data?.data || [];
  } catch (e) {
    console.error('  Pool list error:', e.message);
    return [];
  }
}

/**
 * KEY OPTIMIZATION: Batch fetch pool info for up to 30 pools per request.
 * Replaces N individual fetchPoolInfo calls with ceil(N/30) calls.
 * For 30 pools: 30 calls → 1 call. For 50 pools: 50 calls → 2 calls.
 * Returns map: { poolAddress (lowercase) → attributes }
 */
/* a61 (2026-09-21): these three fetchers used to swallow every error and hand back an empty
   answer, so a rate-limited run produced a total that was simply missing a pool and looked exactly
   like a quiet day. They now return null / report the chunk, and fetchTokenData records what did
   not load so main() can keep the previous figures instead of publishing a partial one as fresh. */
async function fetchPoolsBatch(poolAddresses, errors) {
  if (!poolAddresses.length) return {};
  const result = {};
  // Split into chunks of 30 (CoinGecko multi endpoint limit)
  for (let i = 0; i < poolAddresses.length; i += 30) {
    const chunk = poolAddresses.slice(i, i + 30);
    console.log(`  Batch pool info: chunk ${Math.floor(i/30)+1} (${chunk.length} pools)`);
    try {
      const data = await fetchAPI(
        `/onchain/networks/${CONFIG.network}/pools/multi/${chunk.join(',')}`
      );
      for (const item of (data?.data || [])) {
        const addr = (item.id?.split('_')[1] || '').toLowerCase();
        if (addr) result[addr] = item.attributes;
      }
    } catch (e) {
      console.error('  Batch pool error:', e.message);
      if (errors) errors.push({ kind: 'liquidity', chunk: Math.floor(i / 30) + 1, error: e.message });
    }
  }
  return result;
}

async function fetchOHLCV(poolAddress, days = 90) {
  try {
    const data = await fetchAPI(
      `/onchain/networks/${CONFIG.network}/pools/${poolAddress}/ohlcv/day?aggregate=1&limit=${days}`
    );
    return data?.data?.attributes?.ohlcv_list || [];
  } catch (e) {
    console.error(`  OHLCV error [${poolAddress.slice(0, 10)}]:`, e.message);
    return null;   // a61: null = we do not know this pool's volume; [] would read as "no trades"
  }
}

async function fetchTrades(poolAddress) {
  try {
    const data = await fetchAPI(
      `/onchain/networks/${CONFIG.network}/pools/${poolAddress}/trades`
    );
    return data?.data || [];
  } catch (e) {
    console.error(`  Trades error [${poolAddress.slice(0, 10)}]:`, e.message);
    return null;   // a61: null = unknown, not "no trades in 24 h"
  }
}

// ─── Free API fetchers ─────────────────────────────────────────────────────────
const DEX_BASE_PAIRS = {};

async function fetchHolderCount(address) {
  try {
    await sleep(CONFIG.freeDelay);
    const res = await fetch(`https://api.scan.pulsechain.com/api/v2/tokens/${address}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const holders = data.holders ? parseInt(data.holders) : null;
    console.log(`  Holders: ${holders}`);
    return holders;
  } catch (e) {
    console.error(`  PulseScan error [${address.slice(0, 10)}]:`, e.message);
    return null;
  }
}

async function fetchTokensInLP(address) {
  try {
    await sleep(CONFIG.freeDelay);
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${address}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    DEX_BASE_PAIRS[address.toLowerCase()] = data.pairs || [];
    if (!data.pairs?.length) return 0;
    let total = 0;
    for (const pair of data.pairs) {
      const isBase = pair.baseToken?.address?.toLowerCase() === address.toLowerCase();
      if (isBase && pair.liquidity?.base)       total += pair.liquidity.base;
      else if (!isBase && pair.liquidity?.quote) total += pair.liquidity.quote;
    }
    console.log(`  Tokens in LP: ${total.toLocaleString()}`);
    return total;
  } catch (e) {
    console.error(`  DexScreener error [${address.slice(0, 10)}]:`, e.message);
    return null;
  }
}

// ─── Data processors ───────────────────────────────────────────────────────────

function processVolume(ohlcvList) {
  if (!ohlcvList?.length) return { vol7d: 0, vol30d: 0, vol90d: 0 };
  let vol7d = 0, vol30d = 0, vol90d = 0;
  ohlcvList.forEach((c, i) => {
    const v = c[5] || 0;
    if (i < 7)  vol7d  += v;
    if (i < 30) vol30d += v;
    if (i < 90) vol90d += v;
  });
  return { vol7d, vol30d, vol90d };
}

function processTrades(trades) {
  if (!trades?.length) return { buys: 0, sells: 0, total: 0, buyVolume: 0, sellVolume: 0 };
  let buys = 0, sells = 0, buyVolume = 0, sellVolume = 0;
  const h24 = Date.now() - 86400000;
  for (const t of trades) {
    const a = t.attributes;
    if (!a) continue;
    if (new Date(a.block_timestamp).getTime() < h24) continue;
    const usd = parseFloat(a.volume_in_usd) || 0;
    if (a.kind === 'buy') { buys++;  buyVolume  += usd; }
    else                  { sells++; sellVolume += usd; }
  }
  return { buys, sells, total: buys + sells, buyVolume, sellVolume };
}

// ─── File helpers ──────────────────────────────────────────────────────────────
const DRY_DIR = PH.dryRunDir();

function loadHistory(filename) {
  let fp = path.join(CONFIG.outputDir, filename);
  if (DRY_DIR && fs.existsSync(path.join(DRY_DIR, filename))) fp = path.join(DRY_DIR, filename);
  try {
    if (fs.existsSync(fp)) return JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch (e) { console.error(`Error loading ${filename}:`, e.message); }
  return { snapshots: [] };
}

function saveData(filename, data) {
  const dir = DRY_DIR || CONFIG.outputDir;
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const fp = path.join(dir, filename);
  fs.writeFileSync(fp + '.tmp', JSON.stringify(data, null, 2));   // c22: tmp + rename — a job timeout never stages a half-written file
  fs.renameSync(fp + '.tmp', fp);
  console.log(`Saved: ${fp}`);
}

/* AUD-12: discover every pool for the history files. The first page remains the set used
   for volume and the current snapshot. Additional pools need no per-pool OHLCV or trade
   calls: the listing and /pools/multi already carry reserves and 24 h transaction counts. */
async function expandedHistory(tokenName, tokenConfig, firstPage, firstInfo, result) {
  const registry = PH.knownPools('./data', tokenName);
  const found = new Map();
  const add = p => {
    const a = PH.geckoAddress(p);
    if (PH.validAddr(a) && PH.geckoMatches(p, tokenName) && !found.has(a)) found.set(a, p);
  };
  firstPage.forEach(add);
  const first = new Set(firstPage.map(p => PH.lower(p.id?.split('_')[1])).filter(Boolean));

  const out = { ok: false, liquidity: null, transactions: null, tokensInLP: null, pools: [] };
  try {
    if (!firstPage.length) throw new Error('first pool page unavailable');
    // This CoinGecko endpoint serves pages 1 through 10; the registry supplies any remainder.
    let page = 1, last = firstPage;
    while (last.length >= 20 && page < 10) {
      page++;
      const data = await fetchAPI('/onchain/networks/' + CONFIG.network + '/tokens/' + tokenConfig.address + '/pools?page=' + page);
      if (!Array.isArray(data?.data)) throw new Error('pool list page ' + page + ' unavailable');
      const before = found.size;
      data.data.forEach(add);
      last = data.data;
      if (found.size === before && last.length) break;
    }

    const info = new Map();
    for (const [a, p] of found) if (!first.has(a) && p.attributes) info.set(a, p.attributes);

    const missing = [...registry.keys()].filter(a => !first.has(a) && !found.has(a));
    for (let i = 0; i < missing.length; i += 30) {
      const chunk = missing.slice(i, i + 30);
      const data = await fetchAPI('/onchain/networks/' + CONFIG.network + '/pools/multi/' + chunk.join(','));
      if (!Array.isArray(data?.data)) throw new Error('additional pool batch unavailable');
      const asked = new Set(chunk);
      for (const p of data.data) {
        const a = PH.geckoAddress(p);
        if (!asked.has(a) || !PH.geckoMatches(p, tokenName)) continue;
        add(p);
        if (p.attributes) info.set(a, p.attributes);
      }
    }

    out.liquidity = result.liquidity;
    const tx = { ...result.transactions };
    let txComplete = true;
    const all = new Set([...first, ...found.keys()]);
    let active = 0;
    for (const a of all) {
      const at = first.has(a) ? firstInfo[a] : info.get(a);
      if (PH.num(at?.reserve_in_usd) > 0) active++;
      if (first.has(a) || !at) continue;
      out.liquidity += parseFloat(at.reserve_in_usd) || 0;
      const h = at.transactions?.h24;
      if (h && Number.isFinite(Number(h.buys)) && Number.isFinite(Number(h.sells))) {
        const buys = Number(h.buys) || 0, sells = Number(h.sells) || 0;
        tx.buys += buys; tx.sells += sells; tx.total += buys + sells;
      } else txComplete = false;
    }
    // buyVolume / sellVolume stay the original traded USD figures; only counts are expanded.
    out.transactions = txComplete ? tx : null;
    out.pools = [...all].filter(a => first.has(a) || PH.num(info.get(a)?.reserve_in_usd) > 0 ||
      PH.num(info.get(a)?.transactions?.h24?.buys) + PH.num(info.get(a)?.transactions?.h24?.sells) > 0);
    out.poolCount = all.size;
    out.activePools = active;
    out.ok = true;
    console.log('  History coverage: ' + all.size + ' pools (' + first.size + ' on page 1), liquidity $' + out.liquidity.toFixed(0));
  } catch (e) {
    console.warn('::warning::' + tokenName + ' expanded pool history unavailable: ' + e.message + ' — no liquidity/transaction history point for this token.');
    out.ok = false;
    return out;
  }

  try {
    const base = DEX_BASE_PAIRS[tokenConfig.address.toLowerCase()];
    if (result.tokensInLP > 0 && base?.length) {
      const extras = await PH.extraDexPairs('./data', tokenName, base, found);
      out.tokensInLP = result.tokensInLP;
      for (const p of extras) out.tokensInLP += PH.tokenAmount(p, tokenName);
      console.log('  LP history coverage: ' + (base.length + extras.length) + ' pools, ' + extras.filter(p => p.estimatedTokenAmount).length + ' from CoinGecko where DexScreener has none');
    }
  } catch (e) {
    console.warn('::warning::' + tokenName + ' expanded LP history unavailable: ' + e.message + ' — no LP history point for this token.');
    out.tokensInLP = null;
  }
  return out;
}

// ─── Main token fetcher ────────────────────────────────────────────────────────

async function fetchTokenData(tokenName, tokenConfig) {
  console.log(`\n${'='.repeat(10)} Fetching ${tokenName} ${'='.repeat(10)}`);

  const result = {
    liquidity:    0,
    volume:       { vol7d: 0, vol30d: 0, vol90d: 0 },
    transactions: { buys: 0, sells: 0, total: 0, buyVolume: 0, sellVolume: 0 },
    holders:      null,
    tokensInLP:   null,
    poolCount:    0,
    priceChanges: null,
    errors:       []
  };

  try {
    // 1. Price changes (1 CoinGecko call)
    result.priceChanges = await fetchPriceChanges(tokenConfig.address, tokenName);

    // 2. Free APIs — holders + tokensInLP (no CoinGecko quota used)
    result.holders    = await fetchHolderCount(tokenConfig.address);
    result.tokensInLP = await fetchTokensInLP(tokenConfig.address);

    // 3. Get ALL pools (1 CoinGecko call)
    const pools = await fetchTokenPools(tokenConfig.address);
    result.poolCount = pools.length;
    console.log(`  Found ${pools.length} pools — processing ALL`);

    const poolAddresses = pools.map(p => p.id?.split('_')[1]).filter(Boolean);

    // 4. BATCH pool info — 30 pools per call instead of 1 per call (huge saving!)
    const poolInfoMap = await fetchPoolsBatch(poolAddresses, result.errors);
    result._pools = pools; result._poolInfo = poolInfoMap;
    for (const attrs of Object.values(poolInfoMap)) {
      result.liquidity += parseFloat(attrs?.reserve_in_usd) || 0;
    }
    console.log(`  Total liquidity: $${result.liquidity.toLocaleString()}`);

    // 5. OHLCV + Trades per pool (2 calls each — unavoidable but fast with proactive delay)
    for (let idx = 0; idx < poolAddresses.length; idx++) {
      const poolAddr = poolAddresses[idx];
      const poolName = pools[idx]?.attributes?.name || 'Unknown';
      console.log(`  [${idx + 1}/${poolAddresses.length}] ${poolName}`);

      try {
        const ohlcv = await fetchOHLCV(poolAddr, 90);
        if (ohlcv === null) {
          result.errors.push({ kind: 'volume', pool: poolAddr, error: 'ohlcv unavailable' });
          console.error(`    7D Vol: unknown (ohlcv failed) — this token's volume totals are incomplete`);
        } else {
          const vol = processVolume(ohlcv);
          result.volume.vol7d  += vol.vol7d;
          result.volume.vol30d += vol.vol30d;
          result.volume.vol90d += vol.vol90d;
          console.log(`    7D Vol: $${vol.vol7d.toLocaleString()}`);
        }

        const trades = await fetchTrades(poolAddr);
        if (trades === null) {
          result.errors.push({ kind: 'transactions', pool: poolAddr, error: 'trades unavailable' });
          console.error(`    24H Txns: unknown (trades failed) — this token's txn totals are incomplete`);
        } else {
          const txns = processTrades(trades);
          result.transactions.buys       += txns.buys;
          result.transactions.sells      += txns.sells;
          result.transactions.total      += txns.total;
          result.transactions.buyVolume  += txns.buyVolume;
          result.transactions.sellVolume += txns.sellVolume;
          console.log(`    24H Txns: ${txns.total} (${txns.buys}B / ${txns.sells}S)`);
        }

      } catch (e) {
        console.error(`    Error [${poolAddr.slice(0, 10)}]:`, e.message);
        result.errors.push({ kind: 'pool', pool: poolAddr, error: e.message });
      }
    }

  } catch (e) {
    console.error(`Fatal error for ${tokenName}:`, e.message);
    result.errors.push({ kind: 'fatal', type: 'fatal', error: e.message });
  }

  /* a61: which of this token's figures are whole. A partial total is worse than an old one:
     the reader's gates (fresh < 24 h, positive, monotonic) all pass for a 7D volume that is
     simply missing its biggest pool, and the dashboard then prints that as "7D volume",
     "vs 7D avg" and PTGC Value Generated. */
  const bad = k => result.errors.some(e => e.kind === k || e.kind === 'fatal' || e.kind === 'pool');
  result.complete = {
    volume:       !bad('volume'),
    transactions: !bad('transactions'),
    liquidity:    !bad('liquidity')
  };
  result.history = await expandedHistory(tokenName, tokenConfig, result._pools || [], result._poolInfo || {}, result);
  delete result._pools; delete result._poolInfo;

  const missing = Object.entries(result.complete).filter(([, ok]) => !ok).map(([k]) => k);
  if (missing.length) console.warn(`  \u26a0 ${tokenName}: incomplete this run \u2014 ${missing.join(', ')} (${result.errors.length} error(s))`);

  console.log(`\n${tokenName} TOTALS:`);
  console.log(`  Pools     : ${result.poolCount}`);
  console.log(`  Holders   : ${result.holders ?? 'N/A'}`);
  console.log(`  In LP     : ${result.tokensInLP?.toLocaleString() ?? 'N/A'}`);
  console.log(`  Liquidity : $${result.liquidity.toLocaleString()}`);
  console.log(`  Vol 7D    : $${result.volume.vol7d.toLocaleString()}`);
  console.log(`  Vol 30D   : $${result.volume.vol30d.toLocaleString()}`);
  console.log(`  Txns      : ${result.transactions.total}`);

  return result;
}

// ─── RH Core price changes ─────────────────────────────────────────────────────

async function fetchRHCorePriceChanges() {
  console.log('\n========== Fetching RH Core Price Changes ==========');
  const coreData = {};
  for (const [name, address] of Object.entries(CONFIG.rhCores)) {
    coreData[name] = { address, priceChanges: await fetchPriceChanges(address, name) };
  }
  return coreData;
}

// ─── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const startTime = Date.now();
  console.log('='.repeat(60));
  console.log('CoinGecko Data Fetch — Optimized');
  console.log(`Time     : ${new Date().toISOString()}`);
  console.log(`CG delay : ${CONFIG.cgDelay}ms | Retries: ${CONFIG.retries} | Pool cap: NONE`);
  console.log('='.repeat(60));

  if (!CONFIG.apiKey) {
    console.error('ERROR: COINGECKO_API_KEY not set!');
    process.exit(1);
  }

  const timestamp = new Date().toISOString();

  const previous           = loadHistory('coingecko-data.json');   // a61: what is published now
  const liquidityHistory   = loadHistory('liquidity-history.json');
  const transactionHistory = loadHistory('transaction-history.json');
  const tokensInLPHistory  = loadHistory('tokensinlp-history.json');

  // Fetch all token data
  const tokenData = {};
  for (const [name, cfg] of Object.entries(CONFIG.tokens)) {
    tokenData[name] = await fetchTokenData(name, cfg);
  }

  // Fetch RH Core price changes
  const rhCoreData = await fetchRHCorePriceChanges();

  // ─── SAFETY VALIDATION ────────────────────────────────────────────────────
  // If either token came back with 0 pools and $0 liquidity, the CoinGecko
  // calls failed (likely rate limited). Do NOT save corrupted data — exit
  // cleanly so existing history files stay untouched.
  const ptgcValid = tokenData.PTGC.poolCount > 0 || tokenData.PTGC.liquidity > 0;
  const ufoValid  = tokenData.UFO.poolCount  > 0 || tokenData.UFO.liquidity  > 0;

  if (!ptgcValid && !ufoValid) {
    console.error('\n⛔ VALIDATION FAILED: Both PTGC and UFO returned 0 pools and $0 liquidity.');
    console.error('   This indicates CoinGecko API calls failed (rate limited or quota exhausted).');
    console.error('   Skipping all file saves to protect existing data. Will retry next run.');
    process.exit(1);
  }

  if (!ptgcValid) {
    console.warn('\n::warning::coingecko PTGC returned 0 pools / $0 liquidity — skipping PTGC data, keeping previous.');
  }
  if (!ufoValid) {
    console.warn('\n::warning::coingecko UFO returned 0 pools / $0 liquidity — skipping UFO data, keeping previous.');
  }
  // ─────────────────────────────────────────────────────────────────────────

  /* a61 (2026-09-21): the history files are append-only and averaged by their readers, so ONE
     understated point is permanent. A token contributes a point only when the figure behind it
     came back whole this run — a run that lost a pool's OHLCV or trades writes no point for
     that token rather than a low one. (Same defect the LV snapshot had with zeroed rows.) */
  const valid = { PTGC: ptgcValid, UFO: ufoValid };
  const whole = (name, figure) => valid[name] && tokenData[name].complete[figure];

  // AUD-12: history points use every discovered pool. The current snapshot below keeps its original figures.
  const hist = name => tokenData[name].history || {};
  const liqPoint = { timestamp, coverage: 'all-pools' };
  const txnPoint = { timestamp, coverage: 'all-pools' };
  const lpPoint  = { timestamp, coverage: 'all-pools' };
  for (const name of ['PTGC', 'UFO']) {
    const h = hist(name);
    if (whole(name, 'liquidity') && h.ok && PH.checkWrite(liquidityHistory, 'liquidity-history', name, h.liquidity, timestamp))
      liqPoint[name] = h.liquidity;
    if (whole(name, 'transactions') && h.ok && h.transactions) {
      // A quiet day can have no trades; negative or non-finite counts are never a measurement.
      const t = h.transactions;
      if ([t.buys, t.sells, t.total].every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)) txnPoint[name] = t;
    }
    if (valid[name] && h.tokensInLP != null && PH.checkWrite(tokensInLPHistory, 'tokensinlp-history', name, h.tokensInLP, timestamp))
      lpPoint[name] = h.tokensInLP;
  }
  for (const [label, history, point] of [
    ['liquidity-history', liquidityHistory, liqPoint],
    ['transaction-history', transactionHistory, txnPoint],
    ['tokensinlp-history', tokensInLPHistory, lpPoint]
  ]) {
    if (point.PTGC !== undefined || point.UFO !== undefined) history.snapshots.push(point);
    else console.warn('\u26a0 ' + label + ': no complete figure this run \u2014 no point appended.');
  }

  // c4 (Audit III, 2026-10-07): retention by TIME, not count. "Last 500 snapshots" was written for 4–5 runs a day (~100 days);
  // at the hourly beat it was 21 days and the dashboard's 30-day sparklines (H2_DAYS) would have lost their window around Oct 20.
  // Keep everything newer than 100 days; thin older-than-7-days points to one per hour so the files stay ~100–300 KB.
  const KEEP_MS = 100 * 86400000, THIN_AFTER_MS = 7 * 86400000, cutoff = Date.now() - KEEP_MS;
  for (const h of [liquidityHistory, transactionHistory, tokensInLPHistory]) {
    const kept = [];
    let lastHour = null;
    for (const s of h.snapshots) {
      const t = Date.parse(s.timestamp);
      if (!isFinite(t) || t < cutoff) continue;
      if (Date.now() - t > THIN_AFTER_MS) {
        const hour = Math.floor(t / 3600000);
        if (hour === lastHour) {
          // Keep the latest point of each hour, without losing a token that only the earlier point measured.
          const earlier = kept[kept.length - 1];
          let merged = s;
          for (const name of ['PTGC', 'UFO']) {
            if (s[name] == null && earlier[name] != null && earlier.coverage === s.coverage) {
              if (merged === s) merged = { ...s };
              merged[name] = earlier[name];
            }
          }
          kept[kept.length - 1] = merged; continue;
        }
        lastHour = hour;
      }
      kept.push(s);
    }
    h.snapshots = kept;
  }

  // Save histories
  liquidityHistory.lastUpdated   = timestamp;
  transactionHistory.lastUpdated = timestamp;
  tokensInLPHistory.lastUpdated  = timestamp;

  saveData('liquidity-history.json',   liquidityHistory);
  saveData('transaction-history.json', transactionHistory);
  saveData('tokensinlp-history.json',  tokensInLPHistory);

  /* a61: a figure that did not come back whole is published as the PREVIOUS run's figure, with
     the stamp it was actually measured at, instead of this run's partial total. The reader's
     freshness gate (< 24 h on lastUpdated) could never see the difference before — a 7D volume
     missing its biggest pool is positive, monotonic and "fresh". carriedFrom says which figures
     are older than lastUpdated; `complete` says what this run managed. */
  const section = (name) => {
    const t = tokenData[name];
    const p = (previous && previous[name]) || null;
    const out = {
      volume:       t.volume,
      liquidity:    t.liquidity,
      transactions: t.transactions,
      holders:      t.holders,
      tokensInLP:   t.tokensInLP,
      poolCount:    t.poolCount,
      priceChanges: t.priceChanges,
      complete:     { ...t.complete }
    };
    if (name === 'PTGC') {   // c22: the file's ATH never goes down (a CoinGecko hiccup must not lower "X's to ATH"); UFO is never written
      const ath = Math.max(ATH_SEEN.PTGC || 0, (p && p.ath) || 0);
      if (ath > 0) out.ath = ath;
    }
    const carriedFrom = {};
    const carry = (figure, key) => {
      if (t.complete[figure] && valid[name]) return;
      if (!p || p[key] == null) {           // nothing to fall back to: keep what we have and say so
        console.warn(`\u26a0 ${name} ${figure} incomplete and no previous value to keep \u2014 publishing the partial figure.`);
        return;
      }
      out[key] = p[key];
      carriedFrom[figure] = (p.carriedFrom && p.carriedFrom[figure]) || (previous && previous.lastUpdated) || null;
      out.complete[figure] = false;
      console.warn(`::warning::coingecko ${name} ${figure}: kept the previous value (measured ${carriedFrom[figure] || 'unknown'}).`);
    };
    carry('volume', 'volume');
    carry('transactions', 'transactions');
    carry('liquidity', 'liquidity');
    if (Object.keys(carriedFrom).length) out.carriedFrom = carriedFrom;
    // Remember newly discovered pools for later runs and for lv-snapshot; keep the previous list if discovery failed.
    if (t.history?.ok) {
      // Only persist pools the on-chain index does not already list, so this published file stays small.
      let tracked = {};
      try { tracked = JSON.parse(fs.readFileSync('./data/swap-volume.json', 'utf8')).pools || {}; } catch (e) {}
      const indexed = new Set(Object.keys(tracked).filter(a => (tracked[a]?.tokens || []).includes(name)).map(a => a.toLowerCase()));
      out.historyCoverage = {
        poolCount: t.history.poolCount,
        liquidity: t.history.liquidity,
        tokensInLP: t.history.tokensInLP,
        pools: t.history.pools.filter(a => !indexed.has(a))
      };
    } else if (p?.historyCoverage) out.historyCoverage = p.historyCoverage;
    return out;
  };

  // Save current snapshot
  saveData('coingecko-data.json', {
    lastUpdated: new Date().toISOString(),   // c22: stamped at the SAVE, not the start of a ~3.5-min run (the histories keep `timestamp` for their hour bucket)
    PTGC: section('PTGC'),
    UFO:  section('UFO'),
    rhCores: rhCoreData
  });

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log('\n' + '='.repeat(60));
  console.log(`Fetch Complete! Total time: ${elapsed}s`);
  console.log('NOTE: holder-history.json managed by fetch-burn-history.js');
  console.log('='.repeat(60));
}

/* a61: `main().catch(console.error)` printed the stack and exited 0, so a throw anywhere outside
   fetchTokenData was a green run with nothing written and no alert. The pipeline's "Report step
   failures" step turns a non-zero exit into a red run. */
main().catch(e => { console.error(e); process.exit(1); });
