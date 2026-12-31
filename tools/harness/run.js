/* Headless harness for index.html (roadmap b8 groundwork — see README.md).
   - serves the repo root over http
   - swaps the CDN <script> tags for the pinned npm builds (SRI attrs stripped by rewriting the HTML)
   - replaces the Tailwind play CDN with a CLI-built stylesheet
   - stubs RPC (eth_*), DexScreener, PulseScan, GitHub raw, fonts
   Usage: node run.js <route> <width> <height> <outPrefix> [actions]   (env: HTML=, RPC_DOWN=1, SLOW_RPC=ms, DS_DOWN=1, DS_VOL_DRIFT=1, SLOW=ms, SLOW_HISTORY=ms, SLOW_UFO=ms, HEAD_BLOCK=n, LOGS_DOWN=1, DECK_LOGS=n, DECK_LOOP=1, REDUCED=1, PS_DOWN=1, PS_COUNTERS_DOWN=1, GT_CANDLES=1|slow:<ms>|flaky, AFFIL_DATA=1, AFFIL_SYNC=iso, AFFIL_BAD=1|<body>, DS_PRICE=n, DS_UFO_PRICE=n, DS_PAIRS=burn, GT_POOLS=miss:<n>, GT_SPARSE=1, PAIRVOL=1|old, CHROME=)
*/
const fs=require('fs'),path=require('path'),http=require('http');
const {chromium}=require('playwright-core');
const REPO=path.resolve(__dirname,'..','..');   // repo root (tools/harness/../..)
const SITE=process.env.SITE_DIR?path.resolve(process.env.SITE_DIR):REPO;   // SITE_DIR: serve precompiled _site/ instead of raw source
const [route='#/',W='375',H='812',out='shot',actions='']=process.argv.slice(2);

const html0=fs.readFileSync(path.join(SITE,process.env.HTML||'index.html'),'utf8');
const html=html0
  .replace(/<script src="https:\/\/cdn\.tailwindcss\.com\/3\.4\.16"><\/script>/,'<link rel="stylesheet" href="/__tw.css">')
  .replace(/<link rel="stylesheet" href="tw\.css\?v=\d+">/,'<link rel="stylesheet" href="/__tw.css">')   // c13: the pages link the committed tw.css; the harness renders with its fresh build
  .replace(/<script (defer )?src="https:\/\/unpkg\.com\/react@18\.3\.1\/umd\/react\.production\.min\.js"[^>]*><\/script>/,'<script $1src="/__react.js"></script>')
  .replace(/<script (defer )?src="https:\/\/unpkg\.com\/react-dom@18\.3\.1\/umd\/react-dom\.production\.min\.js"[^>]*><\/script>/,'<script $1src="/__react-dom.js"></script>')
  .replace(/<script (defer )?src="https:\/\/unpkg\.com\/@babel\/standalone@7\.26\.4\/babel\.min\.js"[^>]*><\/script>/,'<script $1src="/__babel.js"></script>')
  .replace(/<script (defer )?src="https:\/\/cdn\.jsdelivr\.net\/npm\/chart\.js@4\.4\.1\/dist\/chart\.umd\.js"[^>]*><\/script>/,'<script $1src="/__chart.js"></script>')   // Audit IV e18: the pages defer the CDN scripts; keep it
  /* charts.html pins the date-fns adapter too; without it Chart.js throws "Check that a complete
     date adapter is provided" and every time-axis chart on that page stays blank, which is how the
     harness ran from a37 until 2026-09-21 (a59). */
  .replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/chartjs-adapter-date-fns@3\.0\.0\/dist\/chartjs-adapter-date-fns\.bundle\.min\.js"[^>]*><\/script>/,'<script src="/__chart-adapter.js"></script>')
  .replace(/<link href="https:\/\/fonts\.googleapis\.com[^"]*" rel="stylesheet"\/?>/,'<link rel="stylesheet" href="/__fonts.css">');
if(html===html0)console.warn('WARNING: no CDN tags rewritten');

// Real Orbitron / Rajdhani from @fontsource (same faces the Google Fonts link loads), so screenshots
// show the page's actual type instead of a monospace fallback. Missing packages → the old empty-CSS stub.
const FONT_DIR=(f)=>path.join(__dirname,'node_modules/@fontsource',f);
const haveFonts=fs.existsSync(FONT_DIR('orbitron/files'))&&fs.existsSync(FONT_DIR('rajdhani/files'));
const fontCss=haveFonts?[['Orbitron',[400,700,900]],['Rajdhani',[300,400,500,600,700]]].map(([fam,ws])=>ws.map(w=>
  `@font-face{font-family:'${fam}';font-style:normal;font-weight:${w};font-display:swap;src:url(/__font/${fam.toLowerCase()}-latin-${w}-normal.woff2) format('woff2')}`).join('\n')).join('\n'):'';
const files={
  '/__tw.css':['tw.out.css','text/css'],
  '/__react.js':['node_modules/react/umd/react.production.min.js','text/javascript'],
  '/__react-dom.js':['node_modules/react-dom/umd/react-dom.production.min.js','text/javascript'],
  '/__babel.js':['node_modules/@babel/standalone/babel.min.js','text/javascript'],
  '/__chart.js':['node_modules/chart.js/dist/chart.umd.js','text/javascript'],
  '/__chart-adapter.js':['node_modules/chartjs-adapter-date-fns/dist/chartjs-adapter-date-fns.bundle.min.js','text/javascript'],
};
const mime={'.jsx':'text/javascript','.webp':'image/webp','.json':'application/json','.png':'image/png','.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.jpg':'image/jpeg'};
const server=http.createServer((req,res)=>{
  const u=req.url.split('?')[0];
  if(u==='/'||u==='/index.html'){res.writeHead(200,{'content-type':'text/html'});return res.end(html);}
  if(u==='/__fonts.css'){res.writeHead(200,{'content-type':'text/css'});return res.end(fontCss);}
  if(files[u]){const fp=path.join(__dirname,files[u][0]);const alt=(u==='/__tw.css'&&!fs.existsSync(fp))?path.join(SITE,'tw.css'):fp;res.writeHead(200,{'content-type':files[u][1]});return res.end(fs.readFileSync(alt));}
  if(u.startsWith('/__font/')){const f=u.slice(8),fam=f.split('-')[0];const fp=path.join(FONT_DIR(fam+'/files'),f);if(fs.existsSync(fp)){res.writeHead(200,{'content-type':'font/woff2'});return res.end(fs.readFileSync(fp));}}
  const p=path.join(SITE,decodeURIComponent(u));
  if(fs.existsSync(p)&&fs.statSync(p).isFile()){res.writeHead(200,{'content-type':mime[path.extname(p)]||'application/octet-stream'});return res.end(fs.readFileSync(p));}
  res.writeHead(404);res.end('nf');
});

// ---- stubs
const hex=n=>'0x'+BigInt(n).toString(16);
const pad=(n)=>'0x'+BigInt(n).toString(16).padStart(64,'0');
let gtCalls=0;
const HEAD=+process.env.HEAD_BLOCK||24_000_000;   // HEAD_BLOCK=n: raise the stub chain head (e.g. 27100000 so portfolio's UFO log scan, which starts at the launch block 26989200, has a window to walk — a12)
const rpcAnswer=(body)=>{
  const one=(q)=>{
    const m=q.method;let result;
    if(m==='eth_blockNumber')result=hex(HEAD);
    else if(m==='eth_chainId')result='0x171';
    else if(m==='eth_getBalance')result=hex(125_000_000n*10n**18n);   // 125M PLS — the DAO panel's eth_getBalance anchor read (a16)
    else if(m==='eth_getCode')result=(process.env.T1_CONTRACT&&String(q.params[0]).toLowerCase()===process.env.T1_CONTRACT.toLowerCase())?'0x6080604052':'0x';   // TOP 100 audit (2026-10-22): every address is a person unless T1_CONTRACT names it
    else if(m==='eth_getBlockByNumber'){const n=q.params[0]==='latest'?HEAD:parseInt(q.params[0],16);result={number:hex(n),timestamp:hex(Math.floor(Date.now()/1000)-(HEAD-n)*10)};}
    else if(m==='eth_getLogs'&&process.env.LOGS_DOWN){return {jsonrpc:'2.0',id:q.id,error:{code:-32000,message:'query timeout exceeded'}};}   // LOGS_DOWN=1: every eth_getLogs is a JSON-RPC error (calls still work) — portfolio's reflections scan must end "unavailable", never 0 (a12)
    else if(m==='eth_getLogs'){
      /* DECK_LOGS=n: answer a Swap-topic query with n synthetic PulseX Swap events on the stub pair,
         newest at the head block, so the Live Feed has rows to lift (u11). Everything else stays empty.
         DECK_LOOP=1 (2026-10-29): event #2 becomes a SELL of 950 on a SECOND pool (0xacac…, the PRVX pair) in event #1's
         transaction and block — a loop: buy 1,000 in one pool, sell in another, one tx. */
      const f=q.params&&q.params[0]||{};const topics=f.topics||[];const n=+process.env.DECK_LOGS||0;
      const swapTopic='0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822';
      const asks=(Array.isArray(topics[0])?topics[0]:[topics[0]]).includes(swapTopic);
      const to=f.toBlock==='latest'?HEAD:parseInt(f.toBlock,16),from=parseInt(f.fromBlock,16);
      result=[];
      /* PF_LOGS=1 (B8, 2026-10-16): the UFO token's Transfer logs for a wallet — fixed blocks so a cached + incremental read must
         equal a cold read: IN 3 × 1e9 at launch+1000, launch+100500, 27104950 (only those inside the asked range); OUT one
         send of 94e8 to a stranger + its 5e8 fee leg to the contract at launch+50000, and one more pair at 27104900 */
      const xferTopic='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
      if(process.env.PF_LOGS&&f.address&&/49ed499433bee42dd34c169470fef2c8f9fae6e6/i.test(f.address)&&topics[0]===xferTopic){const L=26989200;const toW=topics[2],fromW=topics[1];const fromB=parseInt(f.fromBlock,16),toB=f.toBlock==='latest'?HEAD:parseInt(f.toBlock,16);const mk=(b,t1,t2,amt,i)=>({address:f.address,topics:[xferTopic,t1,t2],data:pad(amt),blockNumber:hex(b),transactionHash:'0x'+(b*10+i).toString(16).padStart(64,'0'),logIndex:hex(i),removed:false});
        const out=[];const inRange=b=>b>=fromB&&b<=toB;const contractT=pad(f.address).toLowerCase().replace(/^0x/,'0x');
        if(toW&&!fromW){[L+1000,L+100500,27104950].forEach((b,i)=>{if(inRange(b))out.push(mk(b,pad(0x55),toW,1_000_000_000n*10n**18n,i));});}
        if(fromW&&!toW){[L+50000,27104900].forEach((b,i)=>{if(inRange(b)){out.push(mk(b,fromW,pad(0x66),94n*10n**8n*10n**18n/1n,i*2));out.push(mk(b,fromW,pad(BigInt(f.address)),5n*10n**8n*10n**18n,i*2+1));}});}
        result=out;}
      if(n&&asks)for(let i=0;i<n;i++){const lp=!!process.env.DECK_LOOP&&i===1;const b=lp?HEAD:HEAD-i*3;if(b<from||b>to)continue;const buy=!lp&&i%3!==2;const amt=pad(lp?950n*10n**18n:(1000n+BigInt(i)*250n)*10n**18n).slice(2);const z=pad(0).slice(2);
        result.push({address:'0x'+(lp?'ac':'ab').repeat(20),topics:[swapTopic,pad(1),pad(2)],data:'0x'+(buy?z+z+z+amt:z+amt+z+z),blockNumber:hex(b),transactionHash:'0x'+(lp?1:i+1).toString(16).padStart(64,'0'),logIndex:hex(i),removed:false});}
    }
    else if(m==='eth_call'){
      const d=(q.params[0].data||'').slice(0,10);
      // balanceOf → 5% of a big supply-ish number; totalSupply; getReserves; token0/1; generic
      /* PF_HIST=1 (2026-10-13, Portfolio v2 value history): balances at PAST blocks grow toward today with a sell ~10 days
         back, so the history chart has a shape (latest stays the canned 16.67B) */
      /* PF_ED=1 (round 20, Earned details): running totals that rise day by day at past blocks — staking claimed +15M/day,
         lock claimed +1.2M/day, PTGC reflections +12–28M/day (via totalReceived), UFO balance +300–500M/day (reflections; no
         transfers in the stub's last 30 days except the PF_TX ones) */
      const edDays=q.params[1]&&q.params[1]!=='latest'?Math.max(0,(HEAD-parseInt(q.params[1],16))*10/86400):0;
      const edW=x=>BigInt(Math.round(x))*10n**18n;
      const edR=dd=>8e9-dd*20e6-Math.sin(dd)*4e6,edU=dd=>16_666_666_666-dd*400e6-Math.cos(dd*1.3)*60e6;
      if(process.env.PF_ED&&d==='0x70a08231'&&/49ed/i.test(q.params[0].to)){result=pad(edW(edU(edDays)));}
      else if(process.env.PF_ED&&d==='0x70a08231')result=pad(16_666_666_666n*10n**18n);
      else if(process.env.PF_ED&&d==='0xc64a041b')result=pad(2_000_000_000n*10n**18n);
      else if(process.env.PF_ED&&d==='0x4df9cfb3')result=pad(edW(16_666_666_666+2e9-edR(edDays)));
      else if(process.env.T1_BAL&&process.env.T1_BY_ADDR&&d==='0x70a08231'){const k=parseInt((q.params[0].data||'').slice(-1),16)||1;result=pad(BigInt(process.env.T1_BAL)*BigInt(k)*10n**18n);}   // 2026-10-24 (combined rank): T1_BY_ADDR=1 → T1_BAL × the wallet address's last hex digit, so wallets differ
      else if(process.env.T1_BAL&&d==='0x70a08231')result=pad(BigInt(process.env.T1_BAL)*10n**18n);   // TOP 100 (2026-10-22): every balanceOf answers this many tokens (the checker's "out of the top 100" state)
      else if(process.env.PF_ED&&d==='0x15612933'){const now=Math.floor(Date.now()/1000);result='0x'+[10_000_000_000n*10n**18n,0n,BigInt(now-86400*400),edW(1e9-edDays*15e6),edW(2e8-edDays*1.2e6),6_000_000_000n*10n**18n,0n].map(v=>v.toString(16).padStart(64,'0')).join('');}
      else if(d==='0x70a08231'&&process.env.PF_HIST&&q.params[1]&&q.params[1]!=='latest'){const n=parseInt(q.params[1],16);const days=(HEAD-n)*10/86400;const f=days<10?1:Math.max(0.15,1.35-days/120);result=pad(BigInt(Math.round(16_666_666_666*f))*10n**18n);}
      else if(d==='0x70a08231')result=pad(16_666_666_666n*10n**18n);
      else if(d==='0x18160ddd')result=pad(333_333_333_333n*10n**18n);
      else if(d==='0x0902f1ac')result=pad(1_000_000n*10n**18n).slice(0,66)+pad(2_000_000n*10n**18n).slice(2)+pad(1_700_000_000).slice(2);
      else if(d==='0x313ce567')result=pad(18);
      /* PF_STAKE=1 (2026-10-13, Portfolio v2 round 3): the PTGC staking contract answers with a staked + locked position and
         three locks (one unlockable, one ~13 h away, one years away), so the rewards + locks panel has something to draw */
      else if(process.env.PF_STAKE&&d==='0x15612933'){const now=Math.floor(Date.now()/1000);result='0x'+[10_000_000_000n*10n**18n,0n,BigInt(now-86400*400),1_000_000_000n*10n**18n,200_000_000n*10n**18n,6_000_000_000n*10n**18n,0n].map(v=>v.toString(16).padStart(64,'0')).join('');}
      else if(process.env.PF_STAKE&&d==='0xdf034586')result=pad(3);
      else if(process.env.PF_STAKE&&d==='0x4df9cfb3')result=pad(10_000_000_000n*10n**18n);   // PTGC totalReceived (round 6 yield test)
      else if(process.env.PF_STAKE&&d==='0xc64a041b')result=pad(2_000_000_000n*10n**18n);    // PTGC totalSend
      else if(process.env.PF_STAKE&&d==='0x1ce33368'){const i=Number(BigInt('0x'+q.params[0].data.slice(-64)));const now=Math.floor(Date.now()/1000);const L=[[1_000_000_000n,now-86400*200,now-3600],[2_000_000_000n,now-86400*30,now+13*3600],[3_000_000_000n,now-86400*100,now+86400*365*8]][i-1]||[0n,0,0];result='0x'+[L[0]*10n**18n,BigInt(L[1]),BigInt(L[2])].map(v=>v.toString(16).padStart(64,'0')).join('');}
      else if(process.env.PF_STAKE&&d==='0xf40f0f52')result=pad(500_000_000n*10n**18n);
      else if(process.env.PF_STAKE&&d==='0xddeecc24')result=pad(50_000_000n*10n**18n);
      else result=pad(0);
    }else result=null;
    return {jsonrpc:'2.0',id:q.id,result};
  };
  return Array.isArray(body)?body.map(one):one(body);
};
/* DS_VOL_DRIFT=1: every successive DexScreener answer reports a bigger 24 h volume, the way a
   busy afternoon does. Without it the stub returns the same number forever and a figure that
   never follows a refresh looks identical to one that does (a52). */
let dsCalls=0;
const volDrift=v=>process.env.DS_VOL_DRIFT?Math.round(v*(1+0.5*dsCalls)):v;
const dsPair=(base,quote,price,liq,vol0)=>({chainId:'pulsechain',dexId:'pulsex',url:'https://dexscreener.com/pulsechain/x',pairAddress:'0x'+'ab'.repeat(20),
  baseToken:{address:base,name:base==='PTGC'?'The Grays Currency':'UFO',symbol:base},quoteToken:{address:'0x'+'cd'.repeat(20),name:quote,symbol:quote},
  priceNative:'0.5',priceUsd:String(price),txns:{h24:{buys:120,sells:80},h6:{buys:30,sells:20},h1:{buys:5,sells:3},m5:{buys:1,sells:0}},
  volume:(v=>({h24:v,h6:v/4,h1:v/24,m5:v/288}))(volDrift(vol0)),priceChange:{h24:3.21,h6:1,h1:0.2,m5:0},liquidity:{usd:liq,base:1e9,quote:1e9},fdv:price*3e11,marketCap:price*3e11,pairCreatedAt:Date.now()-1062*86400000,
  info:{imageUrl:''}});
const UFO_ADDR=/49eD499433Bee42DD34C169470feF2C8f9fAe6e6|E221e6fC30e5787F0d551f980B4da1055D832A03/i;   // TOKENS.UFO.address | TOKENS.UFO.mainPair
/* DS_PAIRS=burn (2026-10-01): the PTGC /tokens/ answer is the REAL pair list captured in data/burn-summary.json
   (30 pairs, as DexScreener sent them) — the four synthetic pairs are too few to judge the LP Pairs table. */
const burnPairs=(tk='PTGC')=>{try{const j=JSON.parse(fs.readFileSync(path.join(REPO,'data/burn-summary.json'),'utf8'));return j[tk]&&j[tk].pairs&&j[tk].pairs.pairs||null;}catch(e){return null;}};
const dsAnswer=(url)=>{
  if(process.env.DS_VOL_DRIFT&&/tokens\//.test(url))dsCalls++;
  if(process.env.DS_PAIRS==='burn'&&/tokens\/0x94534EeEe131840b1c0F61847c572228bdfDDE93/i.test(url)){const bp=burnPairs();if(bp)return {schemaVersion:'1.0.0',pairs:bp};}
  if(process.env.DS_PAIRS==='burn'&&/tokens\//i.test(url)&&UFO_ADDR.test(url)){const bp=burnPairs('UFO');if(bp)return {schemaVersion:'1.0.0',pairs:bp};}   // Audit V v24: UFO's real pair list too
  const isUFO=UFO_ADDR.test(url);   // the UFO token or its main pair in the URL
  const P=isUFO&&process.env.DS_UFO_PRICE?+process.env.DS_UFO_PRICE:(+process.env.DS_PRICE||0.000142);   // DS_PRICE=4.5e-5: a sub-micro price, to exercise the $0.0₄… notation (a48); DS_UFO_PRICE=n: a DIFFERENT price for UFO calls, so a token-switch race is visible (a7)
  const B=isUFO&&process.env.DS_UFO_PRICE?'UFO':'PTGC';
  const pairs=[dsPair(B,'WPLS',P,850000,42000),dsPair(B,'PRVX',P*0.993,120000,4000),dsPair(B,'PLSX',P*1.007,90000,2000),dsPair(B,'HEX',P,50000,1500)];
  if(process.env.DECK_LOOP)pairs[1].pairAddress='0x'+'ac'.repeat(20);   // DECK_LOOP=1: a second pool address for the loop's SELL leg
  /* UFO's pairs are born at the migration (2026-09-26): index.html learns ufoLaunchMs from the youngest pairCreatedAt,
     and a 1062-day-old UFO pair let the OLD contract's holder-history rows into every UFO 90D figure in here (6,597 "then"). */
  if(isUFO)pairs.forEach(pr=>{pr.pairCreatedAt=Date.parse('2026-07-08T00:00:00Z');});
  /* 2026-09-29: the base token is the token the URL asks about (a main-pair URL → that token), so index.html's
     dsPricePair (base side only) finds a pair here. It used to be the symbol ('PTGC'), which no address matches. */
  const ids=url.match(/0x[0-9a-fA-F]{40}/g)||[];
  const MAIN={'0xf5a89a6487d62df5308cdda89c566c5b5ef94c11':'0x94534EeEe131840b1c0F61847c572228bdfDDE93','0xe221e6fc30e5787f0d551f980b4da1055d832a03':'0x49eD499433Bee42DD34C169470feF2C8f9fAe6e6'};
  const tok=ids.length?(MAIN[ids[ids.length-1].toLowerCase()]||ids[ids.length-1]):B;
  pairs.forEach(pr=>{pr.baseToken.address=tok;});
  return {schemaVersion:'1.0.0',pairs};
};

(async()=>{
  await new Promise(r=>server.listen(0,r));
  const port=server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--no-sandbox','--headless=new'],ignoreDefaultArgs:['--headless=old','--headless']});
  const ctx=await browser.newContext({viewport:{width:+W,height:+H},deviceScaleFactor:1,isMobile:+W<640,hasTouch:+W<640});
  if(!process.env.NO_ACCEPT)await ctx.addInitScript(()=>{try{localStorage.setItem('grays_disclaimer_v1','1');}catch(e){}});   // NO_ACCEPT=1: leave the disclaimer un-accepted
  const page=await ctx.newPage();
  if(process.env.REDUCED)await page.emulateMedia({reducedMotion:'reduce'});   // REDUCED=1: prefers-reduced-motion for the whole run
  const errors=[],warns=[];
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300));});
  page.on('pageerror',e=>errors.push('PAGEERROR '+String(e).slice(0,300)));
  const rpcCount={n:0};
  const slow=+process.env.SLOW||0,slowHist=+process.env.SLOW_HISTORY||0,slowUfo=+process.env.SLOW_UFO||0;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  await page.route('**/*',async r=>{
    const u=r.request().url();
    if(process.env.OUTAGE==='ufo-burns'&&/raw\.githubusercontent\.com\/.*\/data\/ufo-ptgc-burns\.json/.test(u))return r.abort('failed');
    if(process.env.OUTAGE==='github-raw'&&/raw\.githubusercontent\.com/.test(u))return r.abort('failed');
    if(slow&&/rpc\.pulsechain|g4mm4|publicnode|api\.dexscreener\.com|api\.scan\.pulsechain/.test(u))await sleep(slow);
    if(slowUfo&&UFO_ADDR.test(u))await sleep(slowUfo);
    if(process.env.SLOW_SCAN&&/api\.scan\.pulsechain/.test(u))await sleep(+process.env.SLOW_SCAN);   // SLOW_SCAN=ms (round 30): only the PulseScan reads wait → the chart's trades loader stays up   // SLOW_UFO=ms: only the UFO token's DexScreener calls wait → the UFO load always lands AFTER a PTGC load started later (a7)
    if(slow&&process.env.SLOW_DATA&&/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/data\//.test(u))await sleep(slow);   // SLOW_DATA=1: the repo's data/*.json wait too (a35: sibling pages that only read those)
    if(slowHist&&/data\/[a-z-]*history[a-z-]*\.json/.test(u))await sleep(slowHist);
    if(process.env.LOCAL_DATA){const m=u.match(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/(data\/[\w./-]+\.json)/);const fp=m&&path.join(REPO,m[1]);if(fp&&fs.existsSync(fp))return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(fp)});}   // LOCAL_DATA=1: this checkout's data/*.json   // SLOW_HISTORY=ms: delay the data/*history*.json files only (u13)
    if(u.startsWith(`http://localhost:${port}`)||u.startsWith(`http://127.0.0.1:${port}`))return r.continue();
    /* SLOW_RPC=ms: the chain answers, but slowly — the case RPC_DOWN cannot reproduce (a 503
       comes back instantly). This is what delays first paint when the primary endpoint hangs:
       rpcFetch's own per-endpoint timeout is 8 s, longer than the 5 s bootReady race (a62). */
    if(/rpc\.pulsechain|g4mm4|publicnode/.test(u)){rpcCount.n++;if(process.env.RPC_DOWN)return r.fulfill({status:503,body:'down'});if(process.env.SLOW_RPC)await new Promise(res=>setTimeout(res,+process.env.SLOW_RPC));let body={};try{body=JSON.parse(r.request().postData()||'{}');}catch(e){}return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(rpcAnswer(body))});}
    /* PF_TX=1 (2026-10-13, Portfolio v2 Recent Transactions): PulseScan's token-transfer list — a buy (swap), a UFO sell with its
       fee leg (one tx), a lock claim from the staking contract, a move between two of the saved wallets, a plain receive */
    if(/api\.scan\.pulsechain\.com\/api\/v2\/addresses\/0x[0-9a-fA-F]{40}\/token-transfers/.test(u)&&process.env.PF_TX){
      const w=u.match(/addresses\/(0x[0-9a-fA-F]{40})/)[1].toLowerCase(),isU=/token=0x49eD/i.test(u),tok=isU?'0x49eD499433Bee42DD34C169470feF2C8f9fAe6e6':'0x94534EeEe131840b1c0F61847c572228bdfDDE93';
      const P='0x'+'ab'.repeat(20),S='0xC71f597a2AC39E47F07102E849d18489C96f39EF',O='0x2222222222222222222222222222222222222222';
      const ago=h=>new Date(Date.now()-(h+(+process.env.PF_TX_SHIFT||0))*3600e3).toISOString(),isC=a=>[P,S,tok].includes(a),it=(h,f,t,m,v,hx)=>({tx_hash:'0x'+hx.repeat(64).slice(0,64),timestamp:ago(h),from:{hash:f,is_contract:isC(f)},to:{hash:t,is_contract:isC(t)},method:m,total:{decimals:'18',value:(BigInt(Math.round(v))*10n**18n).toString()}});
      const items=w!=='0x1111111111111111111111111111111111111111'?[]:isU?[it(3,w,P,'swapExactTokensForETH',9_500_000,'a1'),it(3,w,tok,'swapExactTokensForETH',500_000,'a1'),it(30,P,w,'swapExactETHForTokens',40_000_000,'a2')]
        :[it(1,S,w,'withdrawRewardLock',539_104,'b1'),it(5,P,w,'swapExactETHForTokens',12_456_789,'b2'),it(20,w,O,'transfer',100_000_000,'b3'),it(50,'0x9999999999999999999999999999999999999999',w,'transfer',2_345_678,'b4'),it(60,w,P,'0xe25d4a18',8_500_000,'b5'),it(60,w,tok,'0xe25d4a18',250_000,'b5'),it(60,w,S,'0xe25d4a18',100_000,'b5'),it(60,w,'0x0000000000000000000000000000000000000000','0xe25d4a18',50_000,'b5'),
          /* round 14: an unstake (reward in + fee out, principal only in the call data), a helper-made LP add (looks like a sell) */
          it(80,S,w,'withdraw',20_000,'b7'),it(80,w,S,'withdraw',2_000,'b7'),it(90,w,P,'0xe25d4a18',3_000_000,'b8')];
      /* PF_TX_BUSY=1 (round 23): a bot-like wallet — 3 PTGC trades a day for 30 days (one of them dust) */
      if(process.env.PF_TX_BUSY&&!/block_number=/.test(u)&&w==='0x1111111111111111111111111111111111111111'&&!isU){const L=[];for(let dd=0;dd<30;dd++){for(let k=0;k<3;k++){const h=dd*24+k*5+1,hx=(dd*3+k+100).toString(16).padStart(2,'0');const buy=(dd+k)%2===0,amt=k===2?10:5_000_000+dd*100_000;
          if(buy)L.push(it(h,P,w,'0xe25d4a18',amt,hx));else{L.push(it(h,w,P,'0xe25d4a18',amt,hx),it(h,w,tok,'0xe25d4a18',amt/38,hx),it(h,w,S,'0xe25d4a18',amt/95,hx));}}}
        return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({items:L.slice(0,50),next_page_params:L.length>50?{block_number:1,index:1,token:tok}:null})});}
      if(process.env.PF_TX_BUSY&&/block_number=/.test(u)&&w==='0x1111111111111111111111111111111111111111'&&!isU){const L=[];for(let dd=0;dd<30;dd++){for(let k=0;k<3;k++){const h=dd*24+k*5+1,hx=(dd*3+k+100).toString(16).padStart(2,'0');const buy=(dd+k)%2===0,amt=k===2?10:5_000_000+dd*100_000;
          if(buy)L.push(it(h,P,w,'0xe25d4a18',amt,hx));else{L.push(it(h,w,P,'0xe25d4a18',amt,hx),it(h,w,tok,'0xe25d4a18',amt/38,hx),it(h,w,S,'0xe25d4a18',amt/95,hx));}}}
        const pg=+(u.match(/index=(\d+)/)||[0,1])[1];const start=pg*50;return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({items:L.slice(start,start+50),next_page_params:L.length>start+50?{block_number:1,index:pg+1,token:tok}:null})});}
      /* PF_TX_PAGES=1 (round 18): wallet 0x1111…'s PTGC list has a 2nd page (older sells, 4–6 days back) behind next_page_params */
      if(process.env.PF_TX_PAGES&&w==='0x1111111111111111111111111111111111111111'&&!isU){
        if(/block_number=/.test(u))return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({items:[it(100,w,P,'0xe25d4a18',7_000_000,'c1'),it(100,w,S,'0xe25d4a18',70_000,'c1'),it(130,w,P,'0xe25d4a18',6_000_000,'c2'),it(130,w,S,'0xe25d4a18',60_000,'c2')],next_page_params:null})});
        return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({items,next_page_params:{block_number:1,index:1,token:tok}})});
      }
      return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({items})});
    }
    /* round 14: PulseScan's per-tx detail (raw_input for the unstake principal, the tx's other transfers for the LP-mint tell) */
    if(/api\.scan\.pulsechain\.com\/api\/v2\/transactions\/0x[0-9a-f]{64}/.test(u)&&process.env.PF_TX){
      const h=u.match(/transactions\/(0x[0-9a-f]{64})/)[1],w='0x1111111111111111111111111111111111111111';
      /* round 23: every stub swap also moves WPLS (the A13 'another token moved' check); the LP add (b8) mints PLP; the unstake (b7) moves nothing else */
      const body=/token-transfers/.test(u)?{items:h.startsWith('0xb8')?[{from:{hash:'0x0000000000000000000000000000000000000000'},to:{hash:w},token:{symbol:'PLP',name:'PulseX LP',address:'0x'+'ee'.repeat(20)}}]:h.startsWith('0xb7')?[]:[{from:{hash:w},to:{hash:'0x'+'ab'.repeat(20)},token:{symbol:'WPLS',name:'Wrapped Pulse',address:'0xA1077a294dDE1B09bB078844df40758a5D0f9a27'}}]}
        :{hash:h,raw_input:h.startsWith('0xb7')?'0x2e1a7d4d'+(5_000_000n*10n**18n).toString(16).padStart(64,'0'):'0x'};
      return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
    }
    if(/api\.dexscreener\.com/.test(u)&&process.env.DS_DOWN)return r.fulfill({status:503,body:'down'});
    if(/api\.dexscreener\.com/.test(u))return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(dsAnswer(u))});
    if(/dd\.dexscreener\.com|dexscreener\.com/.test(u))return r.fulfill({status:200,contentType:'image/png',body:fs.readFileSync(path.join(REPO,'07_Ufo_transparent.png'))});
    if(/api\.scan\.pulsechain\.com/.test(u)&&process.env.PS_DOWN)return r.fulfill({status:503,body:'down'});   // PS_DOWN=1: PulseScan returns 503 (holders → null)
    /* PS_COUNTERS_DOWN=1: only /counters 500s while the holder PAGES keep answering — PulseScan's
       documented intermittent failure, and the one that used to make "Squid & Below" a cached 0
       for a token with thousands of holders (a53). */
    if(/api\.scan\.pulsechain\.com.*counters/.test(u)&&process.env.PS_COUNTERS_DOWN)return r.fulfill({status:500,body:'counters down'});
    if(/api\.scan\.pulsechain\.com.*counters/.test(u))return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({token_holders_count:'4321',transfers_count:'100000'})});
    /* TIER_HOLDERS=1 (Audit IV e13): two holder pages for the live tier scan — the burn address, the DAO treasury, a contract
       (a pool of another DEX), three people, and PulseScan's page-boundary repeat (page 1's last row is page 2's first).
       People only → PTGC tiers 0 / 1 / 1 / 1 (before e13: 1 / 3 / 1 / 1 with the repeat counted twice). */
    if(/api\.scan\.pulsechain\.com.*holders/.test(u)&&process.env.TIER_HOLDERS){
      const E=n=>(BigInt(Math.round(n*1e6))*10n**12n).toString();
      const h=(a,v,c)=>({address:{hash:a,is_contract:!!c},value:E(v)});
      const P1=[h('0x0000000000000000000000000000000000000369',40e9),h('0xeeac1da7f930078ab757ad8a64cf7c5e17b931e1',5e9),h('0x1111111111111111111111111111111111110001',4.2e9,1),h('0x2222222222222222222222222222222222220001',4e9),h('0x2222222222222222222222222222222222220002',0.5e9)];
      const P2=[P1[4],h('0x2222222222222222222222222222222222220003',0.04e9),h('0x2222222222222222222222222222222222220004',1e6)];
      const two=/address_hash=/.test(u);
      return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({items:two?P2:P1,next_page_params:two?null:{address_hash:P1[4].address.hash,items_count:50,value:Number(P1[4].value)}})});
    }
    if(/api\.scan\.pulsechain\.com.*holders/.test(u))return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({items:[],next_page_params:null})});
    /* PAIRVOL=1 (2026-09-30 night): serve a synthetic data/pair-volume-7d.json — the pipeline file the LP Pairs curves
       read first — built from the DS_PAIRS=burn pair list with the same seeded bins the GT stub uses (every third
       pool null = "not listed", every seventh left out = the browser must read it live). PAIRVOL=old: the same file
       stamped 40 h ago, which the page must ignore (PAIR_VOL_MAX_AGE 36 h) and read every pool live. */
    if(process.env.PAIRVOL&&/main\/data\/pair-volume-7d\.json/.test(u)){
      const bp=burnPairs()||[],B=6*3600000,now=Date.now(),binStart=Math.floor((now-7*86400000)/B)*B,pools={};
      bp.forEach((p,i)=>{const k=String(p.pairAddress).toLowerCase();if(i%7===6)return;if(i%3===2){pools[k]=null;return;}let sd=0;for(const ch of k)sd=(sd*31+ch.charCodeAt(0))>>>0;const up=sd%2===0;let x=sd||1,v=500+(sd%1000);const arr=[];for(let j=0;j<28;j++){x=(x*9301+49297)%233280;v=Math.max(0,v*(1+(x/233280-0.5)*0.5+(up?0.02:-0.02)));arr.push(Math.round(v));}pools[k]={n:`${p.baseToken.symbol}/${p.quoteToken.symbol}`,v:arr};});
      const gen=process.env.PAIRVOL==='old'?now-40*3600000:now;
      return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({schema:1,generatedAt:new Date(gen).toISOString(),binMs:B,bins:28,binStart,pools})});
    }
    /* PF_V1=1 (round 15): the old-UFO-contract reflections shards — wallet 0x1111… earned 5B there; PF_V1=down: every shard 404s */
    if(process.env.PF_V1&&/data\/ufo-v1-earned\/([0-9a-f])\.json/.test(u)){if(process.env.PF_V1==='down')return r.fulfill({status:404,body:'nope'});const c=u.match(/ufo-v1-earned\/([0-9a-f])\.json/)[1];
      return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(c==='1'?{'1111111111111111111111111111111111111111':5000000000}:{})});}
    if(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/(data\/.*)/.test(u)){const f=u.match(/main\/(data\/[^?]*)/)[1];const p=path.join(REPO,f);if(fs.existsSync(p))return r.fulfill({status:200,contentType:'application/json',body:fs.readFileSync(p)});return r.fulfill({status:404,body:''});}
    /* AFFIL_DATA=1 serves a shaped /public/commissions body (one referrer, one buy, one
       receipt) instead of the empty default, so the affiliates page renders with data — the
       freshness badge, the leaderboard and the receipts modal have something to show.
       AFFIL_SYNC=<iso> sets monthlyLogs[<current month>].lastSyncDate, which is what the badge
       reads; default is 90 minutes ago. The empty default is unchanged for every other run. */
    if(/ptgcapi/.test(u)){
      /* AFFIL_BAD=1 serves well-formed JSON that is NOT the worker's payload - the 2026-09-22
         case, where a blocker / filtering DNS / VPN / corporate proxy answers that one request
         with 200 and `{}`. The page must show its error screen, never a dashboard of zeros.
         AFFIL_BAD=<body> sends that body verbatim (try '[]' or '{"entries":[]}').
         The DEFAULT is now a valid EMPTY PROGRAM instead of {"entries":[]}: the shape guard
         rejects the latter - correctly, it is not what getPublicCommissions builds - while an
         empty program still renders the same zero state every non-affiliates run has always
         screenshotted. Keep those two cases apart; collapsing them is the whole bug. */
      if(process.env.AFFIL_BAD)return r.fulfill({status:200,contentType:'application/json',body:process.env.AFFIL_BAD==='1'?'{}':process.env.AFFIL_BAD});
      if(!process.env.AFFIL_DATA)return r.fulfill({status:200,contentType:'application/json',body:'{"referrers":{},"monthlyLogs":{},"receipts":[]}'});
      const month=new Date().toISOString().slice(0,7);
      const sync=process.env.AFFIL_SYNC||new Date(Date.now()-90*60000).toISOString();
      /* AFFIL_DATA=real (2026-09-29, the phone/tablet layout pass): the live September 2026
         program in miniature — the twelve real usernames (the long ones are the point:
         "tommyjane056@gmail", "@ptgcofficialonboard", "getrichdiefinessing"), real month totals,
         two buys each, one BELOW MIN entry, a paid previous month and three receipts. For judging
         layout, not numbers. AFFIL_DATA=1 stays the a54 fixture. */
      if(process.env.AFFIL_DATA==='real'){
        const prev=(()=>{const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7);})();
        const W=(s)=>('0x'+s.replace(/[^a-f0-9]/gi,'').padEnd(40,'a')).slice(0,42);
        const H=(s,i)=>('0x'+(s+i).replace(/[^a-f0-9]/gi,'').padEnd(64,'b')).slice(0,66);
        const mk=(m,u,buys,usd,ptgc,meets,paid,rate)=>{const per=Math.max(1,buys-1);const b=[0,1].slice(0,Math.min(2,buys)).map(i=>({date:`${m}-${String(2+i*9).padStart(2,'0')} 0${4+i}:1${i}:25`,buyerWallet:W('c'+u+i),usdAmount:+(usd/per).toFixed(2),ptgcAmount:ptgc/per,txHash:H('a'+u,i),paid,paidTxHash:paid?H('p'+u,0):null,paidDate:paid?`${m}-28T16:26:29.137Z`:null}));
          return {id:`${m}-${u}`,username:u,wallet:W('e'+u),buysCount:buys,usdAmount:usd,ptgcAmount:ptgc,commissionRate:rate||2,commissionUsd:0,commissionPtgc:meets?ptgc*((rate||2)/100):0,meetsThreshold:meets,status:paid?'paid':'unpaid',paidTxHash:paid?H('p'+u,0):null,paidDate:paid?`${m}-28T16:26:29.137Z`:null,buys:b,addedDate:sync,lastSyncDate:sync};};
        const sep=[['tommyjane056@gmail',8,1647.39,39431553],['@ptgcofficialonboard',18,67937.54,1418924089],['DomDoos',79,9341.02,196948231],['getrichdiefinessing',12,5451.79,126141305],['DeFiMission',14,2783.97,70411618],['@Subtle_Craft',10,532.00,11751357],['McCloud',15,1817.62,41030494],['PLTGC',4,327.18,7712784],['PTGC',1,617.93,13778209],['lakers',5,828.65,15096657],['Baba',4,592.44,14749020],['PrairieBanana',1,56.87,1236182]];
        const aug=[['PLTGC',6,933.57,12058323,true],['@ptgcofficialonboard',23,1514.54,18754278,true],['DomDoos',20,2574.20,34219807,true],['Rico',7,1647.56,20399278,true],['TPB',1,9.93,140073,false],['@moonbag',2,1949.30,27063614,true]];
        const referrers={};[...sep,...aug].forEach(([u])=>{referrers[u]={wallet:W('e'+u),addedDate:'2026-02-11T08:00:33.672Z'};});
        ['StakerSlade','GraysCrypto','@GRAYZLEGION369','paulegon369','CryptoV1','@CryptoSeven','noRAGRETS','LevelUpOnCrypto','VibraFinance','AlienMan'].forEach(u=>{referrers[u]={wallet:W('e'+u),addedDate:'2026-03-01T08:00:45.888Z'};});
        const settings={commissionRate:2,tokenThreshold:0,threshold:250};
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
          referrers,
          monthlyLogs:{
            [month]:{settings,lastSyncDate:sync,entries:sep.map(([u,b,usd,p])=>mk(month,u,b,usd,p,usd>=250,false))},
            [prev]:{settings,lastSyncDate:prev+'-31T08:00:14.807Z',entries:aug.map(([u,b,usd,p,paid])=>mk(prev,u,b,usd,p,usd>=250,paid))}
          },
          receipts:[
            {id:'r-rico',date:`${month}-04T21:41:50.183Z`,username:'Rico',wallet:W('eRico'),amount:429458.49,rate:2,txCount:7,txHash:H('pRico',0),month:prev,ptgcPrice:0.00004887,usdValue:20.99,feeCovered:true},
            {id:'r-c7',date:`${month}-09T18:09:30.398Z`,username:'@CryptoSeven',wallet:W('e@CryptoSeven'),amount:129880.99,rate:2,txCount:1,txHash:H('pc7',0),month:prev,ptgcPrice:0.00005158,usdValue:6.70,feeCovered:true},
            {id:'r-dom',date:`${prev}-01T15:27:00.037Z`,username:'DomDoos',wallet:W('eDomDoos'),amount:8981935.07,rate:2,txCount:18,txHash:H('pdom',0),month:'2026-02',ptgcPrice:0.0000954,usdValue:856.88,feeCovered:true}
          ]
        })});
      }
      /* Three referrers on purpose (a54): alice clears the minimum on the month's total, bob does
         not (meetsThreshold:false, commissionPtgc:0 — the case the "Commissions" tile used to bill
         for anyway), carol has her own commissionRate. thresholdType is deliberately "USD" in the
         wrong case, which used to flip the whole page from dollars to PTGC. */
      const buy=(n,usd,ptgc,paid)=>({date:month+'-1'+n+'T12:00:00.000Z',buyerWallet:'0x'+String(n).repeat(40),usdAmount:usd,ptgcAmount:ptgc,txHash:'0x'+String(n).repeat(64),paid:!!paid});
      const entry=(u,usd,ptgc,meets,comm,rate,buys)=>({id:month+'-'+u,username:u,wallet:'0x'+u.charCodeAt(0).toString(16).repeat(20),
        buysCount:buys.length,usdAmount:usd,ptgcAmount:ptgc,commissionRate:rate,commissionPtgc:comm,meetsThreshold:meets,
        status:'unpaid',paidTxHash:null,paidDate:null,buys,addedDate:sync,lastSyncDate:sync});
      return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
        referrers:{alice:{wallet:'0xa'.padEnd(42,'1'),addedDate:sync},bob:{wallet:'0xb'.padEnd(42,'2'),addedDate:sync},carol:{wallet:'0xc'.padEnd(42,'3'),addedDate:sync}},
        monthlyLogs:{[month]:{settings:{commissionRate:2,threshold:100,thresholdType:'USD',coverFee:true},
          lastSyncDate:sync,
          entries:[
            entry('alice',500,1000000,true,20000,undefined,[buy(1,300,600000),buy(2,200,400000)]),
            entry('bob',40,80000,false,0,undefined,[buy(3,40,80000)]),
            entry('carol',200,400000,true,20000,5,[buy(4,200,400000)])
          ]}},
        receipts:[{id:'r1',date:month+'-30T23:30:00.000Z',username:'alice',wallet:'0xa'.padEnd(42,'1'),amount:9000,rate:2,txCount:1,txHash:'0x'+'cd'.repeat(32),month,ptgcPrice:0.000142,usdValue:1.28,feeCovered:true}]
      })});
    }
    /* GeckoTerminal (the cosmic Home cards' 24 h chart, 2026-09-25). Default: 404, so the card
       must fall back to its five-point sparkline. GT_CANDLES=1 serves 96 synthetic 15-minute
       closes around the stub price (PTGC drifting up, UFO down); GT_CANDLES=slow:<ms> does the
       same after a wait. */
    if(/api\.geckoterminal\.com/.test(u)){
      const gc=process.env.GT_CANDLES;if(!gc)return r.fulfill({status:404,body:''});
      if(/^slow:/.test(gc))await sleep(+gc.slice(5));
      if(gc==='flaky'){gtCalls++;if(gtCalls<=2)return r.fulfill({status:429,body:''});}   // GT_CANDLES=flaky: the first two answers are 429s, then normal — the dashboard's sparkline retry must recover
      const rf=gc.match(/^refuse(?::(\d+))?$/);if(rf){gtCalls++;if(!rf[1]||gtCalls<=+rf[1])return r.fulfill({status:429,body:''});}   // GT_CANDLES=refuse: EVERY GT answer is a 429 (charts.html 2026-10-05: the daily-file fallback must draw 7D / 14D); refuse:<n>: the first n, then normal (the global back-off must recover)
      /* per-pool hourly candles (the LP Pairs table's 7-day volume curves, 2026-10-01): 168 hourly rows with a
         volume (column 5) seeded from the pool address — half the pools trend up, half down; GT_POOLS=miss:<n>
         404s every n-th pool so the dashed "unavailable" line shows too */
      /* the KPI tiles' 30-day price history (useH2Series, 2026-09-30) is ALSO an /ohlcv/hour call — the one with &token= and
         limit=720: 720 hourly closes drifting around the stub price, so Market Cap / Liq-MCap draw (before 2026-10-03 it fell
         into the per-pool branch below, whose close is a flat 1e-4 — 30 % off the price, so the sanity check dashed it) */
      if(/\/ohlcv\/hour\b/.test(u)&&/[?&]token=/.test(u)){
        const isUfo=UFO_ADDR.test(u),now=Math.floor(Date.now()/3600000)*3600,base=isUfo?1.47e-4:1.36e-4;let p=base,s=isUfo?7:3;const list=[];
        for(let i=719;i>=0;i--){s=(s*9301+49297)%233280;p=p*(1+(s/233280-0.5)*0.02+(isUfo?-0.00004:0.00005));list.push([now-i*3600,p,p,p,p,1000]);}
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:{attributes:{ohlcv_list:list.reverse()}}})});
      }
      if(/\/ohlcv\/hour\b/.test(u)){
        const pool=(u.match(/pools\/(0x[0-9a-fA-F]{40})/)||[])[1]||'';let seed=0;for(const ch of pool)seed=(seed*31+ch.charCodeAt(0))>>>0;
        const miss=(process.env.GT_POOLS||'').match(/^miss:(\d+)$/);if(miss&&seed%+miss[1]===0)return r.fulfill({status:404,body:''});
        const now=Math.floor(Date.now()/3600000)*3600,up=seed%2===0,list=[];let s=seed||1,v=500+(seed%1000);   // `now` in seconds, on the hour
        /* GT_SPARSE=1: GeckoTerminal only returns hours that traded — a quiet pool answers a handful of candles
           spread over weeks (live 2026-09-30: pTGC/UFO = 39 candles over 3 weeks). Keep every (seed%9+2)-th hour
           and reach 500 hours back, so most pools have < 12 candles inside the week and some have none. */
        const sparse=process.env.GT_SPARSE?(seed%9+2):1,span=process.env.GT_SPARSE?500:168;
        for(let i=0;i<span;i++){s=(s*9301+49297)%233280;v=Math.max(0,v*(1+(s/233280-0.5)*0.5+(up?-0.004:0.004)));if(i%sparse)continue;list.push([now-i*3600,1e-4,1e-4,1e-4,1e-4,Math.round(v)]);if(list.length>=168)break;}   // newest first, as GeckoTerminal sends them
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:{attributes:{ohlcv_list:list.reverse()}}})});
      }
      const isUfo=UFO_ADDR.test(u),now=Math.floor(Date.now()/1000),base=isUfo?1.47e-4:1.36e-4;let p=base,s=isUfo?7:3;const list=[];
      for(let i=95;i>=0;i--){s=(s*9301+49297)%233280;p=p*(1+(s/233280-0.5)*0.02+(isUfo?-0.0004:0.0005));list.push([now-i*900,p,p,p,p,1000]);}
      return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data:{attributes:{ohlcv_list:list.reverse()}}})});
    }
    if(/fonts\.g/.test(u))return r.fulfill({status:200,contentType:'text/css',body:''});
    if(/cdn\.jsdelivr\.net\/npm\/chart\.js@4\.4\.1\/dist\/chart\.umd\.js/.test(u))return r.fulfill({status:200,contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync(path.join(__dirname,'node_modules/chart.js/dist/chart.umd.js'),'utf8')});   // Audit IV P-5: index loads Chart.js on demand
    if(/cdnjs.*html2canvas/.test(u))return r.fulfill({status:200,contentType:'text/javascript',body:process.env.H2C?fs.readFileSync(path.join(__dirname,'node_modules/html2canvas/dist/html2canvas.min.js'),'utf8'):'window.html2canvas=null;'});
    return r.fulfill({status:404,body:''});
  });
  const t0=Date.now();
  await page.goto(`http://localhost:${port}/${route}`,{waitUntil:'load'});
  // wait for React to mount + dashboard to leave the spinner
  await page.waitForFunction(()=>{const r=document.querySelector('#root');return r?(r.children.length>0&&!r.querySelector('[data-boot]')):true;},{timeout:30000});   // charts.html has no #root (plain JS page) — don't wait for one
  await page.waitForTimeout(2500);
  for(const a of actions.split(';').filter(Boolean)){
    const i=a.indexOf('=');const kind=a.slice(0,i),arg=a.slice(i+1);
    if(kind==='click'){const loc=page.locator(arg).first();await loc.scrollIntoViewIfNeeded().catch(()=>{});await loc.click({timeout:5000}).catch(e=>errors.push('CLICKFAIL '+arg+' '+e.message.split('\n')[0]));await page.waitForTimeout(600);}
    if(kind==='wait')await page.waitForTimeout(+arg);
    if(kind==='reload'){await page.reload({waitUntil:'load'});await page.waitForFunction(()=>{const r=document.querySelector('#root');return r?(r.children.length>0&&!r.querySelector('[data-boot]')):true;},{timeout:30000});await page.waitForTimeout(+arg||2500);}   // reload=<ms>: reload in place (localStorage survives) and wait. Same #root rule as the first load — charts.html has none, and `reload` used to time out there (a59)
    if(kind==='key'){await page.keyboard.press(arg);await page.waitForTimeout(300);}
    if(kind==='back'){await page.goBack({waitUntil:'commit',timeout:5000}).catch(()=>{});await page.waitForTimeout(+arg||600);}   // Audit IV e44: the browser Back button
    if(kind==='scroll'){await page.evaluate(y=>window.scrollTo(0,y),+arg);await page.waitForTimeout(400);}
    if(kind==='scrollnav'){await page.evaluate(()=>{const el=document.querySelector('.no-scrollbar');if(el)el.scrollLeft=9999;});await page.waitForTimeout(400);}
    if(kind==='evalfile'){const v=await page.evaluate(fs.readFileSync(arg,'utf8'));console.log('EVAL',arg,'=>',JSON.stringify(v,null,1));}
    if(kind==='eval'){const v=await page.evaluate(arg);console.log('EVAL',arg,'=>',JSON.stringify(v));}
    if(kind==='shot'){await page.screenshot({path:`${out}-${arg}.png`,fullPage:false});}
    if(kind==='hoverfile'){const pt=await page.evaluate(fs.readFileSync(arg,'utf8'));if(pt&&pt.x!=null){await page.mouse.move(pt.x,pt.y);await page.waitForTimeout(500);}else errors.push('HOVERFAIL '+arg+' returned '+JSON.stringify(pt));}   // hoverfile=<js file returning {x,y} in viewport px> → move the mouse there (tooltips)
  }
  await page.screenshot({path:`${out}.png`,fullPage:true});
  const txt=await page.evaluate(()=>document.body.innerText.slice(0,400).replace(/\n+/g,' | '));
  console.log('route',route,'size',W+'x'+H,'load',Date.now()-t0,'ms','rpc',rpcCount.n);
  console.log('text:',txt);
  console.log('errors:',errors.length?errors.slice(0,8):'none');
  console.log('ERRORS_JSON',JSON.stringify(errors));   // Audit IV e20: one parseable line for ci-mount.js
  await browser.close();server.close();
})().catch(e=>{console.error('HARNESS FAIL',e);process.exit(1);});
