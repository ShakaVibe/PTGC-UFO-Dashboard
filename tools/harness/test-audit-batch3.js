
/* Regression checks for AUD-22, AUD-28 and AUD-30. Offline: node tools/harness/test-audit-batch3.js */
'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),vm=require('vm');
const root=path.resolve(__dirname,'..','..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
function between(a,b){
 const i=html.indexOf(a),j=html.indexOf(b,i+a.length);
 assert(i>=0&&j>i,'cannot extract '+a);
 return html.slice(i,j);
}
const plain=x=>JSON.parse(JSON.stringify(x));
const V1='0x456548A9B56eFBbD89Ca0309edd17a9E20b04018';
const V2='0x49eD499433Bee42DD34C169470feF2C8f9fAe6e6';
const PTGC='0x94534EeEe131840b1c0F61847c572228bdfDDE93';

(async()=>{
 // AUD-28: missing values last in both directions; zero and negative values remain real numbers.
 const sortCode=between('    const pairIsBase =','    const cgVolWindows')+between('      const sorted=useMemo','      // Filter for RH Cores if enabled');
 const pairs=[
  {id:'missing',pairAddress:'m',liq:100,vol:0,_fromChain:true,baseToken:{address:PTGC}},
  {id:'zero',pairAddress:'z',liq:100,vol:0,priceChange:{h24:0},txns:{h24:{buys:0,sells:0}},baseToken:{address:PTGC}},
  {id:'neg',pairAddress:'n',liq:200,vol:10,priceChange:{h24:-5},txns:{h24:{buys:1,sells:1}},baseToken:{address:PTGC}},
  {id:'big',pairAddress:'b',liq:300,vol:90,priceChange:{h24:8},txns:{h24:{buys:4,sells:5}},baseToken:{address:PTGC}}
 ];
 for(const sortBy of ['change','txns','valuegen','volume','ratio','liquidity'])for(const sortDir of ['asc','desc']){
   const ctx={data:{pairs},sortBy,sortDir,cfg:{address:PTGC},lpTokChg:null,
     lpPf:{get:a=>({m:null,z:0,n:2,b:9})[a]},useMemo:f=>f()};
   if(sortBy==='liquidity')ctx.data={pairs:pairs.map(p=>p.id==='missing'?{...p,liq:null}:p)};
   vm.createContext(ctx);
   const out=Array.from(vm.runInContext(sortCode+'\nsorted.map(p=>p.id)',ctx));
   assert.equal(out[out.length-1],'missing',sortBy+' '+sortDir+': '+out);
   if(sortBy==='change')assert.deepEqual(out.slice(0,3),sortDir==='asc'?['neg','zero','big']:['big','zero','neg']);
 }

 // AUD-30: file periods must belong to the displayed contract.
 const ctx={burnHistoryCache:{UFO:{address:V1,periods:{d7:{amount:99}}},PTGC:{address:PTGC.toLowerCase(),periods:{d7:{amount:7}}}},
   TOKENS:{UFO:{address:V2},PTGC:{address:PTGC}},burnHistoryAgeMs:()=>0,BURN_HISTORY_MAX_AGE_MS:1000,console};
 vm.createContext(ctx);
 vm.runInContext(between('    const getBurnPeriods=','    /* On failure return 0,'),ctx);
 assert.equal(vm.runInContext("getBurnPeriods('UFO')",ctx),null);
 assert.equal(vm.runInContext("getBurnPeriods('PTGC').d7",ctx),7);
 ctx.burnHistoryCache.UFO.address=V2.toLowerCase();
 assert.equal(vm.runInContext("getBurnPeriods('UFO').d7",ctx),99);
 delete ctx.burnHistoryCache.UFO.address;
 assert.equal(vm.runInContext("getBurnPeriods('UFO')",ctx),null);

 // On-chain UFO periods ignore v1 events and events before v2 launched.
 const log=(address,b,n)=>({address,blockNumber:'0x'+b.toString(16),data:'0x'+(BigInt(n)*10n**18n).toString(16)});
 const chain={getHeadBlock:async()=>28000000,
   getPeriodBoundaries:async()=>({launch:0,'24h':28000000-10,'7d':27000000,'30d':27000000,'90d':26989000}),
   cacheBucket:()=>1,burnPeriodsCache:{},putBucketed:()=>{},TRANSFER_TOPIC:'t',BURN_TOPIC_PADDED:'b',
   weiToTokens:n=>Number(n/10n**18n),console:{log(){},error(){}},
   getLogsChunked:async()=>[log(V1,26989199,100),log(V1,27999999,100),log(V2,26989199,100),log(V2,26989200,3)]};
 vm.createContext(chain);
 const r=await vm.runInContext(between('    const _fetchBurnPeriodsOnChain=','    const ptgcByUfoCache={};')+"\n_fetchBurnPeriodsOnChain('"+V2+"',18,0)",chain);
 assert(r,'chain periods missing');
 assert.equal(r.d90,3);assert.equal(r.burnTxs,1);

 // A frozen v1 archive needs no RPC calls and retains every pre-cutoff burn.
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'audit-batch3-'));
 const realFetch=global.fetch;
 try{
   global.fetch=async()=>{throw new Error('unexpected network request');};
   const B=require(path.join(root,'scripts/fetch-burn-history.js'));
   const cut=B.UFO_V2_LAUNCH_BLOCK;
   const pre=[{b:cut-1,i:0,t:Date.parse('2026-07-09T14:26:15Z'),a:5,f:'x'}];
   const post=[{b:cut,i:1,t:Date.parse('2026-07-09T14:26:25Z'),a:8,f:'x'}];
   fs.writeFileSync(path.join(dir,'ufo-burns.json'),JSON.stringify({burns:pre,postLaunchBurns:post}));
   const prev={frozen:true,cutoffBlock:cut,scannedTo:cut-1,reconcile:{ok:true},lastReconciledBlock:cut-1};
   const f=await B.freezeUfoV1(dir,pre,null,prev);
   assert.deepEqual(plain(f.burns),pre);
   assert.deepEqual(plain(f.postLaunchBurns),post);
   assert.equal(f.meta.frozen,true);
 }finally{global.fetch=realFetch;fs.rmSync(dir,{recursive:true,force:true});}

 // AUD-22: last good GeckoTerminal data survives in the fallback cache.
 const store=new Map();
 const now=Date.now(),Bms=6*3600000;
 const file={schema:1,generatedAt:new Date(now-40*3600000).toISOString(),binMs:Bms,binStart:Math.floor((now-7*86400000)/Bms)*Bms,
   pools:{'0xabc':{n:'UFO/PLSX',v:Array.from({length:28},(_,i)=>i)}}};
 let primary=true,siteCalls=0;
 const c={LS:{LP_VOL:'lp'},lsGet:k=>store.has(k)?JSON.parse(store.get(k)):null,lsSet:(k,v)=>store.set(k,JSON.stringify(v)),
   setTimeout,clearTimeout,AbortController,Date,Map,Promise,
   dataFetch:async u=>{
     if(u==='data/pair-volume-7d.json'){siteCalls++;return {ok:true,json:async()=>file};}
     if(!primary)throw new Error('offline');
     return {ok:true,json:async()=>file};
   }};
 vm.createContext(c);
 const code="const LP_SERIES_TTL=30*60*1000,LP_GAP_MS=0,LP_MAX_TRIES=3;\n"+between('    const _lpVol=','    /* pairs: the rows on screen');
 vm.runInContext(code,c);
 assert.equal(await vm.runInContext('fetchPairVolFile()',c),null,'stale file is not a normal source');
 const st=await vm.runInContext("pairVolFallback('0xabc')",c);
 assert.equal(st.length,28);assert.equal(st[3].v,3);assert.equal(siteCalls,0);
 vm.runInContext('delete _lpLast["0xabc"]',c);
 const site=await vm.runInContext("Promise.all([pairVolFallback('0xabc'),pairVolFallback('0xabc')])",c);
 assert.equal(site[0].length,28);assert.equal(siteCalls,1);
 assert.equal(await vm.runInContext("pairVolFallback('0xunknown')",c),null);
 console.log('AUD-22, AUD-28, AUD-30 regression checks passed');
})().catch(e=>{console.error(e);process.exit(1);});
