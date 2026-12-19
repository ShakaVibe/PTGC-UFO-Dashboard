#!/usr/bin/env python3
"""Affiliates: "Under Maintenance" switch (2026-12-19).

Shaka: "change our page to have the affiliate page show a 'Under Maintenance' badge for now until we can
show the correct data". The goptgc referral API holds typed USD figures and made-up hashes for two referrers
(myself1, ownedzz1), so every dollar figure on the page is wrong until that is sorted.

AFFIL_MAINTENANCE=true:
  - #/affiliates shows the hero (Back, coin, title), an UNDER MAINTENANCE badge and a short note, and the
    referral-link footer. No numbers, no podium, no lists, no Leaderboard / Payment Receipts.
  - Socials -> Affiliates Report opens the same note instead of the card.
Set it to false to bring everything back.
The deploy gate's mount probe (tools/harness/probes/ci-mounted.js) wants > 40 nodes; the maintenance page is
smaller on purpose, so the probe also accepts a root that carries [data-maint] (this script adds that line). Inline styles + the page's own af-* classes only, so tw.css is
untouched (no rebuild, no ?v= bump).

Run from the repo root:  python3 tools/affil-maintenance.py   (idempotent: a second run prints 0 edit(s))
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


BLOCK = r'''    /* AFFILIATES MAINTENANCE (2026-12-19, tools/affil-maintenance.py) ————————————————————————————
       true = the Affiliates page and the Socials Affiliates Report show "Under Maintenance" and no figures.
       The goptgc referral API took buys with typed USD amounts and made-up hashes (two referrers, December
       2026), so the page's dollar figures are wrong until that is cleaned up. false = everything back. */
    const AFFIL_MAINTENANCE=true;
    const AFFIL_MAINT_MSG="Please check back soon.";   // Shaka: no note of why it is down
    const AffilMaintBadge=()=>(
      <span style={{display:'inline-flex',alignItems:'center',gap:8,padding:'8px 18px',borderRadius:999,border:'1px solid rgba(250,204,21,.55)',background:'rgba(250,204,21,.12)',color:'#fde047',fontFamily:"'Orbitron',sans-serif",fontWeight:700,fontSize:14,letterSpacing:'.14em',textTransform:'uppercase',boxShadow:'0 0 26px rgba(234,179,8,.25)'}}>
        <span aria-hidden="true">🛠️</span>Under Maintenance
      </span>);
    const AffilMaintCard=({children})=>(
      <div style={{maxWidth:560,margin:'0 auto',padding:'28px 26px',borderRadius:18,border:'1px solid rgba(250,204,21,.3)',background:'rgba(20,20,20,.88)',boxShadow:'0 0 40px rgba(234,179,8,.15)',textAlign:'center'}}>
        <AffilMaintBadge/>
        <p style={{color:'rgba(255,255,255,.78)',fontSize:16,lineHeight:1.6,margin:'18px 0 0'}}>{AFFIL_MAINT_MSG}</p>
        {children}
      </div>);
    const AffilMaintPage=({onBack})=>(
      <div className="af min-h-screen" data-maint="affiliates">
        <div className="af-art" aria-hidden="true"></div>
        <header className="af-hero">
          <div className="af-sky" aria-hidden="true"></div><div className="af-fade" aria-hidden="true"></div>
          <div className="af-hin">
            <div className="af-top">
              <button type="button" onClick={onBack} className="af-back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M15 19l-7-7 7-7"/></svg>Back to PTGC</button>
            </div>
            <div className="af-coin" aria-hidden="true"><div className="halo"></div><img className="corona" src="logos/header/coin-corona.webp" alt=""/><div className="flare"></div><div className="flare-v"></div><div className="flare-h"></div><img className="logo" src="logos/ptgc/logo-512.webp" alt=""/></div>
            <div className="af-ttl"><h1>PTGC <em>AFFILIATE</em> PROGRAM</h1></div>
          </div>
        </header>
        <div className="af-gap" aria-hidden="true"></div>
        <div className="af-in">
          <div style={{padding:'8px 16px 40px'}}><AffilMaintCard/></div>
        </div>
        <footer className="af-foot">
          <a href="https://goptgc.com/#/ptgc-onboarding" target="_blank" rel="noopener noreferrer" className="af-btn purple"><img src="logos/socials/hub/ptgc-affiliates.png" alt=""/><span className="lb">Setup Your Own Referral Link</span><span className="ch">›</span></a>
          <p>PTGC Affiliate Program • Public Dashboard</p>
        </footer>
      </div>);
    const AffilMaintModal=({onClose})=>(
      <Modal className="z-[9999] flex items-center justify-center p-4" style={{background:'rgba(0,0,0,0.78)',backdropFilter:'blur(4px)'}} onClose={onClose} label="Affiliates report under maintenance">
        <div onClick={e=>e.stopPropagation()} style={{width:'100%',maxWidth:560}}>
          <AffilMaintCard>
            <button type="button" onClick={onClose} style={{marginTop:22,padding:'10px 26px',borderRadius:12,border:'1px solid rgba(250,204,21,.4)',background:'rgba(234,179,8,.18)',color:'#fef08a',fontWeight:600,cursor:'pointer'}}>Got it</button>
          </AffilMaintCard>
        </div>
      </Modal>);

'''

# 1. the switch + the pieces, at module scope just above the AFFIL2 fragment (outside the splice markers,
#    and not between AFFIL2:JSX:END and AffiliatesPage, where tools/affil-reprice.py anchors)
rep('''    /* AFFIL2:JSX:BEGIN */
    /* AFFILIATE PROGRAM v2 (2026-10-22)''',
    BLOCK + '''    /* AFFIL2:JSX:BEGIN */
    /* AFFILIATE PROGRAM v2 (2026-10-22)''',
    'const AFFIL_MAINTENANCE=')

# 2. the page: after every hook, before the loading / error screens
rep('''      if(loading){
        return(
          <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center">
            <div className="text-center">
              <div className="w-16 h-16 border-4 border-[#D4AF37]/30 border-t-[#D4AF37] rounded-full animate-spin mx-auto mb-4"></div>
              <p className="text-[#D4AF37] font-orbitron">Loading Affiliate Data...</p>''',
    '''      if(AFFIL_MAINTENANCE)return <AffilMaintPage onBack={onBack}/>;   // 2026-12-19: no figures until the referral data is clean
      if(loading){
        return(
          <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center">
            <div className="text-center">
              <div className="w-16 h-16 border-4 border-[#D4AF37]/30 border-t-[#D4AF37] rounded-full animate-spin mx-auto mb-4"></div>
              <p className="text-[#D4AF37] font-orbitron">Loading Affiliate Data...</p>''',
    'if(AFFIL_MAINTENANCE)return <AffilMaintPage')

# 3. Socials -> Affiliates Report: the note instead of the card
rep('''{showAffiliateShareModal&&<AffiliateSocialModal ''',
    '''{showAffiliateShareModal&&AFFIL_MAINTENANCE&&<AffilMaintModal onClose={()=>closeModalAndReturn(setShowAffiliateShareModal)}/>}
          {showAffiliateShareModal&&!AFFIL_MAINTENANCE&&<AffiliateSocialModal ''',
    'showAffiliateShareModal&&AFFIL_MAINTENANCE&&')

if edits:
    PAGE.write_text(src, encoding='utf-8')

# 4. the mount probe: a deliberate maintenance page ([data-maint]) counts as rendered with fewer nodes
PROBE = ROOT / 'tools' / 'harness' / 'probes' / 'ci-mounted.js'
ps = PROBE.read_text(encoding='utf-8')
old = "return JSON.stringify({ok:!boot&&nodes>40&&t.length>200,boot,nodes,text:t.length});}"
new = "const maint=!!root.querySelector('[data-maint]');   // 2026-12-19: a deliberate maintenance page (AFFIL_MAINTENANCE) is small on purpose\n    return JSON.stringify({ok:!boot&&(maint||(nodes>40&&t.length>200)),boot,nodes,text:t.length,maint});}"
if 'const maint=' not in ps:
    if ps.count(old) != 1:
        sys.exit('probe anchor not found')
    PROBE.write_text(ps.replace(old, new), encoding='utf-8')
    edits += 1
print(f'{edits} edit(s)')
