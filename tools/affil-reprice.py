#!/usr/bin/env python3
"""Affiliates: re-price buys whose USD figure is off the market (2026-12-19).

The affiliate USD figures come straight from stats.goptgc.com's `usd_amount` (ptgcapi worker,
STEP 3 of the sync: `usdAmount: parseFloat(tx.usd_amount)`). In December two referrers arrived with
typed round numbers per buy ($1, $9,999, $1,000,000), so 457.84M PTGC printed as $4,020,003 and
245.37M PTGC as $14,000,001. The PTGC quantities are right; only the price is wrong.

The page now checks every buy against that UTC day's PTGC close from data/charts-data.json: a USD
figure more than 3x off (or $0) becomes ptgc x close, the reported figure is kept in `usdReported`
and the entry's usdAmount is re-summed. meetsThreshold / commissions stay the worker's.

Run from the repo root:  python3 tools/affil-reprice.py   (idempotent: a second run prints 0 edit(s))
"""
import sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = ROOT / 'index.html'
src = PAGE.read_text(encoding='utf-8')
edits = 0


def rep(old, new, done_marker):
    global src, edits
    if done_marker in src:
        return
    n = src.count(old)
    if n != 1:
        sys.exit(f'anchor found {n} times (want 1): {old[:80]!r}')
    src = src.replace(old, new)
    edits += 1


HELPER = r'''    /* AFFIL REPRICE (2026-12-19, tools/affil-reprice.py) —————————————————————————————————————
       The USD on every affiliate buy is stats.goptgc.com's `usd_amount`, copied as-is by the worker.
       December brought buys with typed round numbers ($1 / $9,999 / $1,000,000 each): 457.84M PTGC
       printed as $4,020,003. The PTGC quantities are right, so each buy is checked against that UTC
       day's PTGC close (data/charts-data.json, 365 daily points): more than AFFIL_PRICE_BAND x off, or
       $0, → usdAmount = ptgc × close (the reported figure kept in usdReported, usdRepriced:true), and
       the entry's usdAmount is re-summed from its buys. meetsThreshold and the commissions are the
       worker's and are NOT touched. No price file, or a day the file does not cover → the buy stays
       as reported. Every surface (bands, podium, leaderboard, registry, log, Socials card) reads the
       fixed copy because both fetches go through here. */
    const AFFIL_PRICE_BAND=3;
    const affilBuyTs=d=>{if(!d)return NaN;const s=String(d).trim().replace(' ','T');return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s)?s:s+'Z');};
    const affilReprice=async json=>{
      let series=null;
      try{const cd=await dataFetch('https://raw.githubusercontent.com/shakavibe/PTGC-UFO-Dashboard/main/data/charts-data.json').then(r=>r.json());series=cd?.tokens?.PTGC?.series;}catch(_){series=null;}
      if(!Array.isArray(series)||!series.length)return json;
      const pts=series.filter(p=>Array.isArray(p)&&p[0]>0&&p[1]>0).sort((a,b)=>a[0]-b[0]);
      if(!pts.length)return json;
      const DAY=86400000,lastTs=pts[pts.length-1][0];
      const closeAt=t=>{   // the last daily point at or before the buy (its UTC day); none before the file, none past it + 3 days
        if(!(t>=pts[0][0])||t>lastTs+3*DAY)return null;
        let lo=0,hi=pts.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(pts[m][0]<=t)lo=m;else hi=m-1;}
        return pts[lo][1];};
      for(const m of Object.values(json.monthlyLogs||{})){
        for(const e of (m&&Array.isArray(m.entries)?m.entries:[])){
          if(!Array.isArray(e.buys)||!e.buys.length)continue;
          let changed=false;
          for(const b of e.buys){
            const ptgc=+b.ptgcAmount||0,usd=+b.usdAmount||0,px=closeAt(affilBuyTs(b.date));
            if(!(ptgc>0)||!(px>0))continue;
            const k=usd/(ptgc*px);
            if(k>=1/AFFIL_PRICE_BAND&&k<=AFFIL_PRICE_BAND)continue;
            b.usdReported=usd;b.usdAmount=ptgc*px;b.usdRepriced=true;changed=true;}
          if(changed){e.usdReported=+e.usdAmount||0;e.usdAmount=e.buys.reduce((s,b)=>s+(+b.usdAmount||0),0);e.usdRepriced=true;}}}
      return json;};
'''

# 1. the helper, at module scope right after the AFFIL2 fragment (outside the splice markers)
rep('''    /* AFFIL2:JSX:END */
    const AffiliatesPage=({onBack})=>{''',
    '''    /* AFFIL2:JSX:END */
''' + HELPER + '''    const AffiliatesPage=({onBack})=>{''',
    'const affilReprice=async json=>')

# 2. the Affiliates page's own fetch
rep('''            setData(json);
            // Set to current UTC month''',
    '''            setData(await affilReprice(json));   // 2026-12-19: buys priced off the market get the day's close
            // Set to current UTC month''',
    'setData(await affilReprice(json));')

# 3. the Socials Affiliates Report card's fetch
rep('''          .then(d=>{if(!d||typeof d!=='object'||!d.referrers||typeof d.referrers!=='object'||!d.monthlyLogs||typeof d.monthlyLogs!=='object')throw new Error('bad payload');setAffiliateShareData(d);setAffiliateShareLoading(false);})''',
    '''          .then(d=>{if(!d||typeof d!=='object'||!d.referrers||typeof d.referrers!=='object'||!d.monthlyLogs||typeof d.monthlyLogs!=='object')throw new Error('bad payload');return affilReprice(d);})
          .then(d=>{setAffiliateShareData(d);setAffiliateShareLoading(false);})   // 2026-12-19: same re-pricing as the page''',
    'return affilReprice(d);})')

if edits:
    PAGE.write_text(src, encoding='utf-8')
print(f'{edits} edit(s)')
