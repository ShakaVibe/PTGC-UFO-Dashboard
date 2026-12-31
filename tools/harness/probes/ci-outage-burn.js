// AUD-07: the primary PTGC burn windows survive a failed secondary UFO burns download.
(()=>{const p=getBurnPeriods('PTGC');
  return JSON.stringify({ok:!!(burnHistoryCache&&p&&p.h24>0&&p.d7>0&&!burnHistoryCache.PTGCbyUFO),periods:p,hasBabel:typeof window.Babel!=='undefined'||!!document.querySelector('script[type="text/babel"]')});})()
