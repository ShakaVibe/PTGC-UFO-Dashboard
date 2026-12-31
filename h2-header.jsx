/* h2-header.jsx — the v2 site header for the pages beside index.html (2026-10-03, go-live prep).
   calculators.html and portfolio.html load it as <script type="text/babel" src="h2-header.jsx"> right
   BEFORE their own text/babel block (Babel runs the two in order; top-level consts here are visible to
   the page's block). charts.html is plain JS and carries a static copy of the same markup. Styles are
   h2.css, shared with index.html.
   index.html keeps its own DashHeaderV2 (it needs InfoTips, the KPI sparklines, the Live Feed deck):
   H2Coin / H2Btns / the tab band here MIRROR the ones there — when the look changes, change both.
   Nothing here renders unless the page's HEADER_DESIGN is 'v2' or this device holds the preview flag
   (h2PreviewOn, the same localStorage flag index.html's HeaderPreviewGate sets). */
const h2PreviewOn=()=>{try{return JSON.parse(localStorage.getItem('grays_hdr_preview_v1'))===1;}catch(e){return false;}};
/* --u is one reference pixel (gotcha 36): desktop = width/2166 (floor .47), phone = width/390 (.9–1.3). */
const h2Scale=(w)=>({hsd:Math.max(.47,Math.min(1,w/2166)),hsp:Math.max(.78,Math.min(1.3,w/390))});
const h2DocW=()=>(document.documentElement&&document.documentElement.clientWidth)||window.innerWidth||1440;
const useH2Scale=()=>{
  const[sc,setSc]=React.useState(()=>h2Scale(h2DocW()));
  React.useLayoutEffect(()=>{
    const m=()=>setSc(s=>{const n=h2Scale(h2DocW());return(n.hsd===s.hsd&&n.hsp===s.hsp)?s:n;});
    m();window.addEventListener('resize',m);
    return()=>window.removeEventListener('resize',m);
  },[]);
  return sc;
};
const H2_ASSETS={band:'logos/header/dash-bg.jpg',head:'logos/header/alien-head.webp',corona:{PTGC:'logos/header/coin-corona.webp',UFO:'logos/header/coin-corona-green.webp'}};
/* uid: the phone banner's copy needs its own gradient ids — a gradient defined inside the hidden desktop SVG does not paint */
const H2Tri=({down=false,uid=''})=>(<svg viewBox="0 0 30 26" aria-hidden="true"><defs><linearGradient id={'h2ua'+uid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6BF7A8"/><stop offset="1" stopColor="#00C865"/></linearGradient><linearGradient id={'h2da'+uid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FF8AA6"/><stop offset="1" stopColor="#E0284F"/></linearGradient></defs><path d="M15 1 L29 25 L1 25 Z" fill={down?`url(#h2da${uid})`:`url(#h2ua${uid})`}/></svg>);
const H2Cal=()=>(<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" style={{color:'var(--a)'}}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>);
const H2Copy=()=>(<svg width="1em" height="1em" viewBox="0 0 24 26" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="5" y="5" width="14" height="18" rx="2"/><path d="M9 3h6v4H9z" fill="currentColor"/><path d="M8 12h8M8 16h8"/></svg>);
const H2Sk=({w,h,className=''})=><span className={'inline-block rounded bg-white/10 animate-pulse '+className} style={{width:w,height:h}}></span>;
const H2Coin=({token,logo})=>(
  <div className="h2-coin">
    <div className="h2-halo" aria-hidden="true"></div>
    <img className="h2-corona" src={H2_ASSETS.corona[token]||H2_ASSETS.corona.PTGC} alt="" aria-hidden="true"/>
    <div className="h2-flare" aria-hidden="true"></div><div className="h2-flare-v" aria-hidden="true"></div><div className="h2-flare-h" aria-hidden="true"></div>
    <img className="h2-logo" src={logo} alt={token}/>
  </div>);
/* BUY / SELL here sends the visitor to the dashboard with the switch.win window already open
   (index.html?token=X&open=swap) — the widget lives only in index.html. */
const H2Btns=({token,logo,otherLogo,onBuy,onSwitch})=>{
  const other=token==='PTGC'?'UFO':'PTGC';
  return(<>
    <button type="button" onClick={onBuy} aria-label={`Buy or sell ${token}`} className="h2-buy">
      <img src={logo} alt=""/>
      <span className="orb h2-bt"><span>BUY</span><span className="h2-hr" aria-hidden="true"></span><span>SELL</span></span>
    </button>
    <button type="button" onClick={()=>onSwitch(other)} aria-label={`Switch to ${other}`} className="h2-sw">
      <img src={otherLogo} alt=""/>
      <span className="orb">SWITCH</span>
    </button>
  </>);
};
const H2Stat=({label,value,loading,skW})=>(
  <div className="h2-stat">
    <div className="h2-statl">{label}</div>
    {loading?<div className="h2-statv"><H2Sk w={skW} h="1em" className="opacity-60"/></div>:<div className="h2-tref2 tn h2-statv h2-sh">{value}</div>}
  </div>);
/* The tabs, in the dashboard's order. Live Feed opens the deck on the dashboard (open=feed). */
const H2_PAGES=[['dashboard','Dashboard'],['kpi','KPI Report'],['social','Socials'],['calculators','Calculators'],['charts','Charts'],['feed','Live Feed'],['portfolio','Portfolio'],['affiliates','Affiliates']];
/* The sticky tab row: a black wrapper around the gold band (h2.css .h2-tabs). `mini` = the token · price
   line, shown when `miniOn` (the dashboard shows it once its banner has scrolled away; same here). */
/* c3 (Audit III, 2026-10-07): the scroll cue for the gold band — MIRRORS index.html's useScrollCue / H2Cues / h2CenterActiveTab. */
const h2UseScrollCue=(ref,deps)=>{
  const[cue,setCue]=React.useState({l:false,r:false});
  React.useEffect(()=>{
    const el=ref.current;if(!el)return;
    const upd=()=>{const l=el.scrollLeft>2,r=el.scrollLeft+el.clientWidth<el.scrollWidth-2;setCue(c=>(c.l===l&&c.r===r)?c:{l,r});};
    upd();el.addEventListener('scroll',upd,{passive:true});window.addEventListener('resize',upd);
    let ro=null;if(window.ResizeObserver){ro=new ResizeObserver(upd);ro.observe(el);}
    const t=setTimeout(upd,300);
    return()=>{el.removeEventListener('scroll',upd);window.removeEventListener('resize',upd);if(ro)ro.disconnect();clearTimeout(t);};
  },deps);
  return cue;
};
const H2Cues=({cue})=>(<>
  <div className="h2-cue h2-cue-l" data-on={cue.l?'1':'0'} aria-hidden="true"><span>{'\u2039'}</span></div>
  <div className="h2-cue h2-cue-r" data-on={cue.r?'1':'0'} aria-hidden="true"><span>{'\u203A'}</span></div>
</>);
const h2CenterActiveTab=(nav)=>{
  if(!nav)return;const el=nav.querySelector('[aria-current="page"]');if(!el)return;
  const vis=el.offsetLeft>=nav.scrollLeft&&el.offsetLeft+el.offsetWidth<=nav.scrollLeft+nav.clientWidth;
  if(vis)return;
  nav.scrollLeft=Math.max(0,el.offsetLeft-(nav.clientWidth-el.offsetWidth)/2);
};
const H2TabBand=({token,vars,active,navTo,mini,miniOn})=>{
  const tabRef=React.useRef(null);
  const cue=h2UseScrollCue(tabRef,[token,active,miniOn]);
  React.useEffect(()=>{h2CenterActiveTab(tabRef.current);},[active,token]);
  return(
  <div className="h2 h2-tabs" data-tok={token} style={vars}>
    {miniOn&&mini&&<div className="lg:hidden">{mini('h2-phone-mini')}</div>}
    <div className="h2-tabband">
      <nav ref={tabRef} aria-label="Site sections" className="h2-tabrow">
        {miniOn&&mini&&<div className="hidden lg:flex">{mini('h2-mini')}</div>}
        {H2_PAGES.map(([key,label,badge])=>(
          <button type="button" key={key} aria-current={active===key?'page':undefined} onClick={active===key?undefined:()=>navTo(key)} className={'h2-tab'+(key==='portfolio'?' h2-pf':key==='affiliates'?' h2-aff':'')}>
            {key==='portfolio'?<span>{label}</span>:label}{badge&&<span className="h2-new">{badge}</span>}
          </button>))}
      </nav>
      <H2Cues cue={cue}/>
    </div>
  </div>);};
/* The one-token page header (calculators.html, charts.html's twin): the dashboard's banner — coin,
   name, address, Day pill, price + 24h change, the three stats, BUY / SELL + SWITCH — then the band.
   Every figure is the page's own (same variables the classic header prints); `renderPrice(p,cls)` is
   the page's Price component so sub-micro prices keep their notation. */
/* AUD-28: when DexScreener gives the page no price, read the same reserves as index.html's priceFromChain:
   the token's WPLS pool, converted with the WPLS/DAI and WPLS/USDC pools. No DexScreener request. */
const H2_CHAIN_PAIRS={
  PTGC:{token:'0x94534eeee131840b1c0f61847c572228bdfdde93',pair:'0xf5a89a6487d62df5308cdda89c566c5b5ef94c11'},
  UFO:{token:'0x49ed499433bee42dd34c169470fef2c8f9fae6e6',pair:'0xe221e6fc30e5787f0d551f980b4da1055d832a03'}
};
const h2ChainRead=async pair=>{
  const call=async data=>{
    const body={jsonrpc:'2.0',method:'eth_call',params:[{to:pair,data},'latest'],id:1};
    if(typeof rpcFetch==='function')return await rpcFetch(body);
    return null;
  };
  const[t0,rs]=await Promise.all([call('0x0dfe1681'),call('0x0902f1ac')]);
  if(!t0?.result||!/^0x[0-9a-fA-F]{64}$/.test(t0.result)||!rs?.result||!/^0x[0-9a-fA-F]{128,}$/.test(rs.result))return null;
  const h=rs.result.slice(2);
  return{token0:('0x'+t0.result.slice(-40)).toLowerCase(),r0:BigInt('0x'+h.slice(0,64)),r1:BigInt('0x'+h.slice(64,128))};
};
const h2ChainQuote=async token=>{
  const cfg=H2_CHAIN_PAIRS[token];if(!cfg)return null;
  try{
    const wpls='0xa1077a294dde1b09bb078844df40758a5d0f9a27';
    const stable=[{pair:'0xe56043671df55de5cdf8459710433c10324de0ae',dec:18},{pair:'0x6753560538eca67617a9ce605178f788be7e524e',dec:6}];
    const[p,...st]=await Promise.all([h2ChainRead(cfg.pair),...stable.map(o=>h2ChainRead(o.pair).catch(()=>null))]);
    if(!p)return null;
    const got=[];
    st.forEach((s,i)=>{
      if(!s)return;
      const is0=s.token0===wpls,[w,u]=is0?[s.r0,s.r1]:[s.r1,s.r0];
      if(w<=0n)return;
      const v=(Number(u)/Math.pow(10,stable[i].dec))/(Number(w)/1e18);
      if(isFinite(v)&&v>0)got.push(v);
    });
    if(!got.length)return null;
    const is0=p.token0===cfg.token,[t,w]=is0?[p.r0,p.r1]:[p.r1,p.r0];
    if(t<=0n)return null;
    const ratio=Number(w)/Number(t),pls=got.reduce((a,b)=>a+b,0)/got.length,price=ratio*pls;
    return isFinite(price)&&price>0?{price,ratio,change:null}:null;
  }catch(e){return null;}
};
const SiteHeaderV2=(p)=>{
  const{token,logo,otherLogo,address,data:pageData,loading,hdrDaysOld,copied,copyAddress,plsRatio:pagePlsRatio,xToATH:pageXToATH,xToPenny:pageXToPenny,athPrice,fmtX,renderPrice,onBack,onSwitch,onBuy,navTo,active}=p;
  const sc=useH2Scale();
  React.useEffect(()=>{document.documentElement.dataset.tok=token;},[token]);   // 2026-10-06: the pages' metallic titles read html[data-tok] (gold on PTGC, green on UFO)
  const[scrolled,setScrolled]=React.useState(false);
  const artRef=React.useRef(null),artRef2=React.useRef(null);
  React.useEffect(()=>{
    const on=()=>{const a=artRef.current,b=artRef2.current;const h=(a&&a.offsetHeight)||(b&&b.offsetHeight)||300;setScrolled(window.scrollY>h-40);};
    on();window.addEventListener('scroll',on,{passive:true});
    return()=>window.removeEventListener('scroll',on);
  },[]);
  const needChain=!loading&&!(pageData?.price>0)&&!!H2_CHAIN_PAIRS[token]&&String(address||'').toLowerCase()===H2_CHAIN_PAIRS[token].token;
  const[chainQuote,setChainQuote]=React.useState(null);
  React.useEffect(()=>{
    if(!needChain){setChainQuote(null);return;}
    let live=true;
    const load=()=>h2ChainQuote(token).then(q=>{if(live&&q)setChainQuote({token,...q});});
    load();
    const id=setInterval(()=>{if(!document.hidden)load();},60000);
    return()=>{live=false;clearInterval(id);};
  },[needChain,token]);
  const fallback=needChain&&chainQuote&&chainQuote.token===token?chainQuote:null;
  const data=fallback?{...(pageData||{}),price:fallback.price,change:null}:pageData;
  const dash='\u2014';
  const plsRatio=fallback?fallback.ratio.toFixed(2):pagePlsRatio;
  const xToATH=fallback?(athPrice>fallback.price?(athPrice/fallback.price).toFixed(1):dash):pageXToATH;
  const xToPenny=fallback?(fallback.price<0.01?(0.01/fallback.price).toFixed(1):dash):pageXToPenny;
  const changeKnown=data?.change!=null&&!isNaN(data.change);
  const priceUp=changeKnown&&data.change>=0;
  const chgCls=changeKnown?(priceUp?'up':'dn'):'na';
  const chgTxt=changeKnown?`${priceUp?'+':'−'}${Math.abs(data.change).toFixed(2)}%`:'—';
  const chgTip=changeKnown?undefined:'24h change unavailable — DexScreener did not answer; the price is read from the pool.';   // c28: the dashboard's tooltip, mirrored
  const addr=`${address.slice(0,6)}...${address.slice(-4)}`;
  const dayPill=hdrDaysOld!=null
    ?<span className="h2-daypill"><H2Cal/><span className="h2-dayl">DAY</span><span className="orb h2-tref2 h2-dayn tn">{hdrDaysOld.toLocaleString('en-US')}</span></span>
    :(loading?<H2Sk w="calc(205*var(--u))" h="calc(45*var(--u))" className="rounded-full opacity-60"/>:null);
  const addrRow=(
    <div className="h2-addr tn">{addr}<button type="button" onClick={copyAddress} aria-label={copied?'Copied':'Copy contract address'} className="-my-2 -mx-1" style={{fontSize:'.85em'}}>{copied?'✓':<H2Copy/>}</button></div>);
  const stats=(<>
    <H2Stat label="PLS Ratio" value={plsRatio} loading={loading} skW="3em"/>
    <H2Stat label="X's to ATH" value={fmtX(xToATH)} loading={loading} skW="3em"/>
    <H2Stat label="X's to a Penny" value={fmtX(xToPenny)} loading={loading} skW="3em"/>
  </>);
  const priceBlock=(cls)=>(loading?<H2Sk w="70%" h="1em" className={cls+' mx-auto opacity-60'}/>:renderPrice(data?.price,`h2-tprice tn h2-sh ${cls}`));
  const chgRow=(inline)=>(
    <div className={`h2-chg tn ${chgCls}`} title={chgTip}>{loading?<H2Sk w="4em" h=".9em" className="opacity-60"/>:<>{changeKnown&&<H2Tri down={!priceUp} uid={inline?'p':''}/>}{chgTxt}{inline&&<span className="h2-chgl">24h</span>}</>}</div>);
  const mini=(cls)=>(
    <div className={cls}>
      <img src={logo} alt=""/><span className="h2-mname h2-tref">{token}</span>
      <span className="h2-mright">{loading?<H2Sk w={72} h={14}/>:<>{renderPrice(data?.price,'h2-mprice h2-tprice tn')}<span className={`h2-mchg tn ${chgCls}`} title={chgTip}>{chgTxt}</span></>}</span>
    </div>);
  const vars={'--hsd':sc.hsd,'--hsp':sc.hsp};
  const btns=<H2Btns token={token} logo={logo} otherLogo={otherLogo} onBuy={onBuy} onSwitch={onSwitch}/>;
  return(<>
    <div className="h2" data-tok={token} style={vars}>
      {/* ---- desktop banner ---- */}
      <div className="h2-desk hidden lg:block" ref={artRef}>
        <div className="h2-art" aria-hidden="true">
          <img className="h2-band" src={H2_ASSETS.band} alt=""/>
          <img className="h2-band2" src={H2_ASSETS.band} alt=""/>
          <img className="h2-head" src={H2_ASSETS.head} alt=""/>
          <div className="h2-shade"></div><div className="h2-shade-r"></div><div className="h2-fade"></div>
        </div>
        <button type="button" onClick={onBack} aria-label="Back to the dashboard" className="h2-back">{'←'}</button>
        <div className="h2-row">
          <H2Coin token={token} logo={logo}/>
          <div className="h2-id">
            <div className="orb h2-tref h2-name">{token}</div>
            {addrRow}
            <div className="h2-day">{dayPill}</div>
          </div>
          <div className="h2-vl" aria-hidden="true"></div>
          <div className="h2-price">
            {priceBlock('h2-pricev')}
            {chgRow(false)}
            <div className="h2-chgl">24h change</div>
          </div>
          <div className="h2-vl" aria-hidden="true"></div>
          <div className="h2-stats">{stats}</div>
          <div className="h2-btns">{btns}</div>
        </div>
      </div>
      {/* ---- phone / tablet banner ---- */}
      <div className="h2-phone lg:hidden" ref={artRef2}>
        <div className="h2-art" aria-hidden="true">
          <img className="h2-band" src={H2_ASSETS.band} alt=""/>
          <img className="h2-head" src={H2_ASSETS.head} alt=""/>
          <div className="h2-shade"></div><div className="h2-shade2"></div>
        </div>
        <button type="button" onClick={onBack} aria-label="Back to the dashboard" className="h2-back">{'←'}</button>
        <div className="h2-top">
          <H2Coin token={token} logo={logo}/>
          <div className="h2-id">
            <div className="orb h2-tref h2-name">{token}</div>
            {addrRow}
            <div className="h2-day">{dayPill}</div>
          </div>
        </div>
        <div className="h2-price">
          {priceBlock('h2-pricev')}
          {chgRow(true)}
        </div>
        <div className="h2-stats">{stats}</div>
        <div className="h2-btns">{btns}</div>
      </div>
    </div>
    {/* the tab row is a SIBLING of the banner wrapper — position:sticky ends with its parent (gotcha 36) */}
    <H2TabBand token={token} vars={vars} active={active} navTo={navTo} mini={mini} miniOn={scrolled}/>
  </>);
};
