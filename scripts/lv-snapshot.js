// LV (liquidity/volume) snapshot — PTGC and UFO core-pool liquidity + volume from DexScreener,
// appended to data/lv-snapshots.json (+ data/lv-latest.json). Lived inline in
// .github/workflows/lv-snapshot.yml until 2026-09-17 (a29); moved here unchanged so it runs as a
// step of the combined hourly pipeline (every 6 h by file age — see pipeline-gate.mjs).
const fs = require('fs');
const { writeAtomic } = require('./fs-atomic.js');   // Audit VI item 6: tmp + rename, so a killed run never commits a half-written file
const https = require('https');
const PH = require('./pool-history.js');

// Config
// MIGRATION: UFO's address was still the pre-migration contract, so every UFO
// row written to lv-snapshots.json described the dead token's drained pools
// (~$4-5K liquidity against the live token's ~$1.16M). Anything computing an
// L/V ratio for UFO was therefore reading a ratio for a different asset.
//   OLD 0x456548A9B56eFBbD89Ca0309edd17a9E20b04018
//   NEW 0x49eD499433Bee42DD34C169470feF2C8f9fAe6e6  <- matches TOKENS.UFO in index.html / calculators.html
const TOKENS = {
  PTGC: { address: '0x94534EeEe131840b1c0F61847c572228bdfDDE93' },
  UFO:  { address: '0x49eD499433Bee42DD34C169470feF2C8f9fAe6e6' }
};

const RH_CORES = new Set([
  '0xa1077a294dde1b09bb078844df40758a5d0f9a27', // WPLS
  '0x95b303987a60c71504d99aa1b13b4da07b0790ab', // PLSX
  '0x2fa878ab3f87cc1c9737fc071108f904c0b0c95d', // INC
  '0x2b591e99afe9f32eaa6214f7b7629768c40eeb39', // HEX
  '0x57fde0a71132198bbec939b98976993d8d89d225'  // EHEX
]);

const PTGC_ADDR = TOKENS.PTGC.address.toLowerCase();
const UFO_ADDR = TOKENS.UFO.address.toLowerCase();

/* a61 (2026-09-21): the status code was never looked at, so a DexScreener error body
   ({"error": ...}) parsed as JSON, produced `pairs: undefined` -> zero totals, and was appended
   to an append-only history as a real observation. */
function fetch(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'LV-Snapshot/1.0' } }, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`HTTP ${res.statusCode} from ${url} (${data.slice(0, 120)})`));
        }
        try { resolve(JSON.parse(data)); }
        catch (e) { reject(new Error('JSON parse error: ' + e.message)); }
      });
    }).on('error', reject);
  });
}

function isPairCore(pair, tokenAddress) {
  const baseAddr = (pair.baseToken?.address || '').toLowerCase();
  const quoteAddr = (pair.quoteToken?.address || '').toLowerCase();
  const tokenAddr = tokenAddress.toLowerCase();
  const otherAddr = baseAddr === tokenAddr ? quoteAddr : baseAddr;
  // Exclude PTGC/UFO pair from core
  if ((otherAddr === PTGC_ADDR || otherAddr === UFO_ADDR) && otherAddr !== tokenAddr) return false;
  return RH_CORES.has(otherAddr);
}

function getQuoteSymbol(pair, tokenAddress) {
  const baseAddr = (pair.baseToken?.address || '').toLowerCase();
  const tokenAddr = tokenAddress.toLowerCase();
  return baseAddr === tokenAddr ? pair.quoteToken?.symbol : pair.baseToken?.symbol;
}

async function processToken(name) {
  const addr = TOKENS[name].address;
  const url = `https://api.dexscreener.com/latest/dex/tokens/${addr}`;
  const data = await fetch(url);
  const pairs = (data.pairs || []).filter(p => p.chainId === 'pulsechain');

  let coreLiquidity = 0, totalLiquidity = 0, coreVolume = 0, totalVolume = 0;
  const pairDetails = [];

  for (const p of pairs) {
    const liq = parseFloat(p.liquidity?.usd) || 0;
    const vol = parseFloat(p.volume?.h24) || 0;
    const isCore = isPairCore(p, addr);
    const quote = getQuoteSymbol(p, addr);

    totalLiquidity += liq;
    totalVolume += vol;
    if (isCore) { coreLiquidity += liq; coreVolume += vol; }

    pairDetails.push({ quote, isCore, liquidity: liq, volume: vol, dexId: p.dexId || 'unknown' });
  }

  // AUD-12: DexScreener's token list stops at 30 pairs. Add liquidity from every other known
  // pool. Volume deliberately stays on the original list: it matches the published DexScreener figure.
  let pairCount = pairs.length, expansionError = null;
  if (pairs.length && totalLiquidity > 0) {
    try {
      const extras = await PH.extraDexPairs('./data', name, pairs);
      for (const p of extras) {
        const liq = parseFloat(p.liquidity?.usd) || 0;
        totalLiquidity += liq;
        if (isPairCore(p, addr)) coreLiquidity += liq;
      }
      pairCount += extras.length;
      console.log('  ' + name + ': liquidity from ' + pairCount + ' pools (' + extras.length + ' beyond the original ' + pairs.length + '); volume unchanged');
    } catch (e) {
      expansionError = e.message;
    }
  }

  return { coreLiquidity, totalLiquidity, coreVolume, totalVolume, pairCount, pairs: pairDetails, expansionError };
}

async function main() {
  console.log('Capturing LV snapshot...');

  const [ptgc, ufo] = await Promise.all([processToken('PTGC'), processToken('UFO')]);

  /* a61: lv-snapshots.json is append-only and its readers average per day, so one bad row is
     permanent — four snapshots a day means an empty answer knocks ~25 % off that day's average
     liquidity in the L/V Analyser and the Growth Projection percentiles, for good. A token with
     no pairs, or pairs that add up to no liquidity, is an unanswered question, not an
     observation: write nothing and go red so the run is visible. (The 20 zero-UFO rows already
     in the file are from 7–12 Jul 2026, when this script still pointed at the pre-migration
     contract whose pools were drained — left alone; they are history, not a failed fetch.) */
  const checks = [['PTGC', ptgc], ['UFO', ufo]]
    .filter(([, t]) => !(t.pairCount > 0) || !(t.totalLiquidity > 0))
    .map(([name, t]) => `${name} (pairs ${t.pairCount}, total liquidity $${t.totalLiquidity})`);
  if (checks.length) {
    console.error('Refusing to append a snapshot \u2014 ' + checks.join('; ') + '.');
    console.error('DexScreener answered but the figures are not usable; the history file is unchanged.');
    process.exit(1);
  }

  const expanded = [['PTGC', ptgc], ['UFO', ufo]].filter(([, t]) => t.expansionError);
  if (expanded.length) {
    for (const [name, t] of expanded) console.error(name + ': additional pools unavailable — ' + t.expansionError);
    console.error('Refusing to append a partial liquidity snapshot; the history file is unchanged.');
    process.exit(1);
  }

  const snapshot = {
    timestamp: new Date().toISOString(),
    coverage: 'all-pools',
    PTGC: {
      coreLiquidity: ptgc.coreLiquidity,
      totalLiquidity: ptgc.totalLiquidity,
      coreVolume: ptgc.coreVolume,
      totalVolume: ptgc.totalVolume,
      pairCount: ptgc.pairCount
    },
    UFO: {
      coreLiquidity: ufo.coreLiquidity,
      totalLiquidity: ufo.totalLiquidity,
      coreVolume: ufo.coreVolume,
      totalVolume: ufo.totalVolume,
      pairCount: ufo.pairCount
    }
  };

  // Ensure data directory exists
  const dryDir = PH.dryRunDir();
  const outDir = dryDir || 'data';
  if (!dryDir && !fs.existsSync('data')) fs.mkdirSync('data');

  // Append to snapshots file
  let snapshotsPath = 'data/lv-snapshots.json';
  if (dryDir && fs.existsSync(dryDir + '/lv-snapshots.json')) snapshotsPath = dryDir + '/lv-snapshots.json';
  let snapshots = [];
  if (fs.existsSync(snapshotsPath)) {
    try { snapshots = JSON.parse(fs.readFileSync(snapshotsPath, 'utf8')); }
    catch (e) { console.error(`lv-snapshots.json exists but cannot be read (${e.message}) — refusing to replace the only copy with a one-row file`); process.exit(1); }   // Audit IV e23
  }
  // A sudden >50% loss of liquidity is held back until the next run confirms it.
  const latestPath = outDir + '/lv-latest.json';
  let previousLatest = null;
  try { previousLatest = JSON.parse(fs.readFileSync(fs.existsSync(latestPath) ? latestPath : 'data/lv-latest.json', 'utf8')); } catch (e) {}
  const pending = {};
  let rejected = false;
  for (const name of ['PTGC', 'UFO']) {
    const check = { snapshots: snapshots.map(s => ({ timestamp: s.timestamp, [name]: s[name]?.totalLiquidity })) };
    if (previousLatest?.pendingDrops?.[name]) check.pendingDrops = { [name]: previousLatest.pendingDrops[name] };
    if (!PH.checkWrite(check, 'lv-snapshots', name, snapshot[name].totalLiquidity, snapshot.timestamp)) rejected = true;
    if (check.pendingDrops?.[name]) pending[name] = check.pendingDrops[name];
  }
  if (rejected) {
    // Preserve the last accepted values and remember the rejected reading for confirmation.
    if (previousLatest) writeAtomic(latestPath, JSON.stringify({ ...previousLatest, pendingDrops: pending }, null, 2));
    console.error('Refusing to append an unconfirmed liquidity drop; lv-snapshots.json is unchanged.');
    process.exit(1);
  }

  snapshots.push(snapshot);
  writeAtomic(outDir + '/lv-snapshots.json', JSON.stringify(snapshots, null, 2));

  // Write latest snapshot
  writeAtomic(outDir + '/lv-latest.json', JSON.stringify(snapshot, null, 2));

  console.log('Snapshot captured:');
  console.log(`  PTGC - Core Liq: $${ptgc.coreLiquidity.toFixed(0)} | Core Vol: $${ptgc.coreVolume.toFixed(0)} | Pairs: ${ptgc.pairCount}`);
  console.log(`  UFO  - Core Liq: $${ufo.coreLiquidity.toFixed(0)} | Core Vol: $${ufo.coreVolume.toFixed(0)} | Pairs: ${ufo.pairCount}`);
}

main().catch(e => { console.error('Failed:', e); process.exit(1); });
