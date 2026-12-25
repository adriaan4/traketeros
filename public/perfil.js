const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={cervezas:'🍺 Cervezas',jarras:'🍻 Jarras',cubatas:'🍹 Cubatas',chupitos:'🥃 Chupitos',porros:'🌿 Porros'};
const params=new URLSearchParams(location.search);
function pintarFrase(t){$('frase').textContent=t||'';$('frase').hidden=!t;}
// Solo el dueño del perfil (mismo dispositivo/nombre que en TKT365) ve el cuadro para cambiar su frase
async function habilitarFrase(p){
  let token='';try{token=localStorage.getItem('tkt-token')||'';}catch{}
  if(!token)return;
  try{
    const q=await (await fetch('/api/community/quien-soy?token='+encodeURIComponent(token))).json();
    if(!q.id||q.id!==p.name.toLocaleLowerCase('es'))return;
    $('fraseInput').value=$('frase').textContent;
    $('fraseForm').hidden=false;
    // Foto de la carta: solo la ve y la puede cambiar el dueño del perfil
    $('fotoForm').hidden=false;setTimeout(()=>{if(window.precargarQuitarFondo)window.precargarQuitarFondo();},1500);
    $('fotoInput').addEventListener('change',()=>{$('fotoNombre').textContent=$('fotoInput').files[0]?.name||'';});
    let barra=null;
    $('fotoForm').addEventListener('submit',async e=>{
      e.preventDefault();
      let foto=$('fotoInput').files[0];
      if(!foto){$('fotoMsg').textContent='Elige una foto primero.';return;}
      const boton=$('fotoForm').querySelector('button[type=submit]')||$('fotoForm').querySelector('button');boton.disabled=true;
      const msg=$('fotoMsg');
      if(!barra)barra=window.barraSubida(msg);
      barra.quitar();
      const tipoDe=f=>{const t=(f.type||'').toLowerCase();if(t)return t;const e=(f.name||'').split('.').pop().toLowerCase();return e==='gif'?'image/gif':/^(mp4|mov|m4v|webm|3gp|avi|mkv)$/.test(e)?'video/'+e:'image/'+e;};
      // La barra va de 0 a 100: si hay que preparar la foto (GIF o quitar fondo) ocupa la primera mitad y la subida la segunda
      let desde=0;
      if(/^video\//i.test(tipoDe(foto))){
        // Vídeo -> GIF animado, conservando el fondo
        desde=50;barra.set(0,'Creando el GIF… 0%');
        try{
          foto=await window.videoAGif(foto,barra.tramo(0,50,'Creando el GIF…'));
        }catch(err){barra.quitar();msg.textContent=err.message||'No se pudo convertir el vídeo.';boton.disabled=false;return;}
      }else if(!/^image\/gif$/i.test(tipoDe(foto))){
        desde=50;barra.set(0,'Quitando el fondo… 0% (la primera vez tarda un poco)');
        try{
          foto=await window.quitarFondo(foto,barra.tramo(0,50,'Quitando el fondo…'));
        }catch{
          msg.textContent='No se pudo quitar el fondo: se sube la foto tal cual…';
        }
      }
      const fd=new FormData();fd.set('name',p.name);fd.set('token',token);fd.set('foto',foto,foto.name);
      barra.set(desde,'Subiendo… '+desde+'%');
      try{
        await window.subirConProgreso('/api/community/card-photo',fd,{
          onProgreso:pct=>barra.set(desde+(100-desde)*Math.min(pct,99)/100,'Subiendo… '+Math.round(pct)+'%'),
          onEnviado:()=>barra.esperando('Guardando tu foto…')
        });
        barra.fin('¡Foto guardada!');location.reload();
      }catch(err){barra.quitar();msg.textContent=err.name==='AbortError'?'Tardó demasiado en subir. Prueba con una foto más ligera.':(err.message==='Failed to fetch'?'Sin conexión con el servidor. Inténtalo de nuevo.':err.message);boton.disabled=false;}
    });
    $('fraseForm').addEventListener('submit',async e=>{
      e.preventDefault();$('fraseMsg').textContent='Guardando…';
      try{
        const r=await fetch('/api/community/frase',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:p.name,token,texto:$('fraseInput').value})});
        const d=await r.json();if(!r.ok)throw Error(d.error||'No se pudo guardar.');
        pintarFrase(d.frase);$('fraseInput').value=d.frase;$('fraseMsg').textContent=d.frase?'¡Guardada!':'Frase quitada.';
      }catch(err){$('fraseMsg').textContent=err.message;}
    });
  }catch{}
}
const requested=params.get('name')||'';
const fmt=ts=>ts?new Date(ts).toLocaleString('es-ES'):'Fecha desconocida';
function cartaInner(p,meta,activas){
  const cant=n=>{n=Number(n)||0;return n>=1000?(n/1000).toFixed(1).replace('.0','')+'k':n;};
  const huecos=Array.from({length:Math.max(5,activas.length)},(_,i)=>activas[i]);
  return `<div class="tc-inner"><div class="tc-media">${p.media||0}<small>#${p.puesto}</small></div><div class="tc-escudo"><img src="assets/carta-logo-oso.png" alt="Traketeros"></div><div class="tc-foto-wrap${p.foto&&p.foto.sinFondo?' recorte':''}">${p.foto?`<img src="${esc(p.foto.url)}" alt="">`:'<span class="tc-foto-vacia">👤</span>'}</div><div class="tc-nombre">${esc(p.name)}</div><div class="tc-stats">${huecos.map(k=>k?`<div class="tc-stat" title="${esc(meta[k].label)}: ${p[k]||0} en total"><i>${esc(meta[k].emoji)}</i><b>${cant(p[k])}</b></div>`:'<div class="tc-stat"></div>').join('')}</div></div>`;
}
function pintarCarta(p,meta,activas){
  $('carta').hidden=false;
  $('carta').innerHTML=cartaInner(p,meta,activas);
}
if(!requested){
  $('name').textContent='Perfil no seleccionado';
  $('msg').textContent='Abre un perfil desde el ranking del Traketímetro o el Dashboard.';
}else fetch('/api/community/profile?name='+encodeURIComponent(requested)).then(async r=>{
  const d=await r.json();
  if(!r.ok)throw Error(d.error||'No se pudo cargar el perfil');
  return d;
}).then(async d=>{
  const p=d.person;
  // Botellas de mezcla (Pilar): salen si están activadas o si la persona tiene alguna
  if((d.config&&d.config.botellas&&d.config.botellas.activo)||(p.botellas||0)>0||(d.recent&&d.recent.botellas||0)>0)labels.botellas='🍾 Botellas de mezcla';
  if(d.config&&d.config.cigarros&&d.config.cigarros.activo)labels.cigarros='🚬 Cigarros';
  $('name').textContent=p.name;
  pintarFrase(d.frase);
  document.title='Traketeros · '+p.name;
  $('totals').innerHTML=Object.entries(labels).map(([k,v])=>`<div class="community-stat"><span>${v}</span><b>${p[k]||0}</b></div>`).join('')+`<div class="community-stat"><span>⭐ Puntos</span><b>${Number(p.puntos||0).toLocaleString('es-ES')}</b></div><div class="community-stat"><span>📝 Registros</span><b>${p.apuntes||0}</b></div>`;
  $('recent').innerHTML=Object.entries(labels).map(([k,v])=>`<div class="community-stat"><span>${v}</span><b>${d.recent[k]||0}</b></div>`).join('');
  $('activity').innerHTML=(d.activity||[]).map(a=>`<li><div class="community-row"><b>${labels[a.tipo]||({vino:'🍷 Copas de vino',champan:'🥂 Copas de champán',botellas:'🍾 Botellas de mezcla',cigarros:'🚬 Cigarros'})[a.tipo]||esc(a.tipo)} × ${Number(a.cantidad)||1}</b><small>${fmt(a.ts)}</small></div>${a.foto?.url?`<a href="${esc(a.foto.url)}" target="_blank" rel="noopener">Ver foto del registro ↗</a>`:''}</li>`).join('')||'<li class="community-empty">No hay actividad detallada guardada para este perfil.</li>';
  const meta=(d.config&&d.config.cardStatMeta)||{};
  const activas=((d.config&&d.config.cardStats)||[]).filter(k=>meta[k]);
  pintarCarta(p,meta,activas);
  habilitarFrase(p);
}).catch(e=>{
  $('name').textContent='Perfil no encontrado';
  $('msg').textContent=e.message;
});
