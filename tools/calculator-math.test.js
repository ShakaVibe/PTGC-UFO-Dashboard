'use strict';
// Unit tests for the calculator math in calculators.html. Offline.
// Run: node tools/calculator-math.test.mjs
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'calculators.html'), 'utf8');
function slice(start, end) {
  const i = html.indexOf(start);
  const j = html.indexOf(end, i + start.length);
  assert(i >= 0 && j > i, 'cannot extract ' + start);
  return html.slice(i, j);
}
const fmtLine = html.split('\n').find(l => l.includes('const fmtDollarCompact='));
assert(fmtLine, 'fmtDollarCompact missing');
const code = fmtLine + '\n' + slice('    const parseWholeInput=', '    /* calc2 (Moon Math)');
const ctx = { Date };
vm.createContext(ctx);
vm.runInContext(code + '\nthis.api={parseWholeInput,rwdHeldTokens,rwdAprText,rwdResolveVolSource,calcFeePayingFromFile,calcPresetDailyVol,calcPresetMeasured,freshResolveVolSource,freshTokensWithImpact,freshParseInput,freshFmtReward,freshPresetMultiple};', ctx);
const api = ctx.api;

let n = 0;
function eq(actual, expected, msg) { n++; assert.strictEqual(actual, expected, msg); }
function near(actual, expected, msg) { n++; assert(Math.abs(actual - expected) < 1e-9, msg + ' got ' + actual); }

eq(api.parseWholeInput('1,500,000.50'), '1500000', 'drops fraction');
eq(api.parseWholeInput('$10,000.00'), '10000', 'strips dollar');
eq(api.parseWholeInput('1.5B'), '1500000000', 'B suffix');
eq(api.parseWholeInput('250M'), '250000000', 'M suffix');
eq(api.parseWholeInput('10K'), '10000', 'K suffix');
eq(api.parseWholeInput('1.15K'), '1150', 'float suffix floors with epsilon');
eq(api.parseWholeInput('.5'), '', 'fraction only');
eq(api.parseWholeInput('abc'), '', 'letters');
eq(api.parseWholeInput(''), '', 'empty');
eq(api.parseWholeInput(null), '', 'null');
eq(api.parseWholeInput('00042'), '42', 'leading zeros');

eq(api.rwdHeldTokens(true, 100, 40), 100, 'PTGC uses larger of bag and staked');
eq(api.rwdHeldTokens(true, 40, 100), 100, 'PTGC staked-only');
eq(api.rwdHeldTokens(false, 40, 100), 40, 'UFO ignores staked');

eq(api.rwdAprText(0), '0%', 'zero apr');
eq(api.rwdAprText(0.004), '<0.01%', 'tiny apr');
eq(api.rwdAprText(1.2), '1.20%', 'apr decimals');

eq(api.rwdResolveVolSource('avg30d', 0, 5, true, false), 'live24h', 'fallback to 24h');
eq(api.rwdResolveVolSource('avg30d', 0, 0, true, false), 'sinceLaunch', 'fallback to launch');
eq(api.rwdResolveVolSource('avg30d', 0, 5, true, true), 'avg30d', 'pending keeps preset');
eq(api.rwdResolveVolSource('avg7d', 0, 5, true, false), 'avg7d', 'other preset unchanged');

const freshFile = {
  generatedAt: new Date().toISOString(),
  tokens: { PTGC: { periods: {
    '24h': { measured: { fees: { complete: true, rate: 0.01, total: { usd: 100 } } } },
    '7d': { measured: { fees: { complete: true, rate: 0.01, total: { usd: 700 } } } },
  } } },
};
const fp = api.calcFeePayingFromFile(freshFile, 'PTGC');
near(fp.fp24h, 100 / 0.01 / 1, '24h fee-paying');
near(fp.fp7d, 700 / 0.01 / 7, '7d fee-paying');
eq(fp.fp30d, null, 'missing window');
const stale = api.calcFeePayingFromFile({ ...freshFile, generatedAt: new Date(Date.now() - 13 * 3600e3).toISOString() }, 'PTGC');
eq(stale.fp24h, null, 'stale file ignored');

near(api.calcPresetDailyVol({ fp30d: 12, vol30d: 900, days30: 30 }, 'avg30d'), 12, 'measured first');
near(api.calcPresetDailyVol({ vol30d: 900, days30: 30 }, 'avg30d'), 30, 'average fallback');
near(api.calcPresetDailyVol({ vol24h: 8 }, 'live24h'), 8, '24h fallback');
eq(api.calcPresetDailyVol({}, 'custom'), 0, 'unknown preset');
eq(api.calcPresetMeasured({ fp7d: 3 }, 'avg7d'), true, 'measured flag');
eq(api.calcPresetMeasured({ vol7d: 3 }, 'avg7d'), false, 'not measured');

eq(api.freshResolveVolSource('avg30d', false, false), 'live24h', 'fresh fallback');
eq(api.freshResolveVolSource('avg30d', true, false), 'avg30d', 'fresh keeps 30d');
eq(api.freshResolveVolSource('avg7d', false, false), 'avg7d', 'fresh other');

near(api.freshTokensWithImpact(100, 0, 50), 100, 'no liquidity keeps spot');
near(api.freshTokensWithImpact(100, 1000, 0), 100, 'no buy keeps spot');
near(api.freshTokensWithImpact(100, 1000, 500), 100 * 500 / (500 + 500), 'impact halves when buy equals reserve');
eq(api.freshTokensWithImpact(0, 1000, 10), 0, 'no spot');

eq(api.freshParseInput('1,234.9'), '1234', 'fresh whole');
eq(api.freshParseInput('2000000000000000'), '1000000000000000', 'fresh cap');

eq(api.freshFmtReward(null), '\u2014', 'missing reward');
eq(api.freshFmtReward(0.001), '<$0.01', 'tiny reward');
eq(api.freshPresetMultiple(200, 100), '~2.0x avg', 'multiple');
eq(api.freshPresetMultiple(0, 100), '', 'no multiple');

console.log('calculator math tests passed:', n);
