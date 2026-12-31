// AUD-20: GitHub raw is blocked; the chart uses the site's own data copy.
(()=>{const note=document.getElementById('staticDataNote');
  const on=Object.values(TOKENS).filter(t=>t.on);
  const drawn=on.filter(t=>t._data&&t._data.length>=2&&!t._limited).length;
  const local=performance.getEntriesByType('resource').some(e=>e.name.includes(location.origin+'/data/charts-data.json'));
  return JSON.stringify({ok:on.length>0&&drawn===on.length&&!!note&&note.style.display!=='none'&&/saved with this site/.test(note.textContent)&&local,drawn,note:note?note.textContent:'',hasBabel:typeof window.Babel!=='undefined'});})()
