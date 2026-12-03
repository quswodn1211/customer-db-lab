(() => {
  const app=document.getElementById('app'), status=document.getElementById('status');
  const dialog=document.getElementById('dialog'); let project, current;
  document.getElementById('dismiss').onclick=()=>dialog.close();
  function act(action) {
    if(action.type==='navigate') { const next=project.screens.find(s=>s.id===action.value); if(next) { current=next; render(); } }
    if(action.type==='message') { document.getElementById('message').textContent=action.value; dialog.showModal(); }
    if(action.type==='url') { try { const url=new URL(action.value); if(['http:','https:'].includes(url.protocol)) window.open(url.href,'_blank','noopener,noreferrer'); } catch {} }
  }
  function render() {
    const sx=app.clientWidth/360, sy=app.clientHeight/640, scale=Math.min(sx,sy);
    app.replaceChildren(); app.style.background=current.background; document.title=project.name;
    for(const w of current.widgets) {
      const clickable=w.action.type!=='none'; const el=document.createElement(clickable?'button':'div');
      Object.assign(el.style,{position:'absolute',left:w.x*sx+'px',top:w.y*sy+'px',width:w.width*sx+'px',height:w.height*sy+'px',
        borderRadius:w.radius*scale+'px',background:w.background,color:w.color,fontSize:w.fontSize*scale+'px',overflow:'hidden',
        display:'flex',alignItems:'center',justifyContent:w.type==='text'?'flex-start':'center',padding:'0',fontWeight:w.type==='button'?'700':'500'});
      if(w.type==='image' && w.uri) { const img=document.createElement('img'); img.src=w.uri; img.alt=w.text||''; el.append(img); }
      else if(w.type==='image') el.textContent='▧';
      else if(w.type!=='box') { const label=document.createElement('span'); label.textContent=w.text; label.style.padding='0 '+8*sx+'px'; el.append(label); }
      if(clickable) { el.onclick=()=>act(w.action); if(w.type==='image') el.setAttribute('aria-label',w.text||'이미지 버튼'); }
      app.append(el);
    }
  }
  new ResizeObserver(()=>{if(current)render();}).observe(app);
  fetch('/v1/public/apps/'+encodeURIComponent(location.pathname.split('/').pop()),{cache:'no-store'})
    .then(async response=>{const data=await response.json();if(!response.ok)throw new Error(data.error);return data;})
    .then(data=>{project=data.project;current=project.screens[0];render();status.remove();})
    .catch(error=>{status.textContent=error.message||'앱을 열 수 없습니다.';});
})();
