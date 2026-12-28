// 🏆 PREMIOS TRAKETEROS · panel de administración
// Todo pasa por /api/premios/admin/* (usuario y clave de admin del servidor).
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fechaHora = (ts) => new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const mb = (b) => `${(b / 1048576).toFixed(1)} MB`;

  let D = null;          // respuesta de /api/premios/admin
  let anio = null;
  let catResp = 'borrachera';
  const seleccion = new Set();

  async function api(ruta, opts = {}) {
    const r = await fetch(ruta, { credentials: 'same-origin', cache: 'no-store', ...opts });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || (r.status === 401 ? 'Hace falta el usuario y la clave de admin.' : 'Ha fallado la petición.'));
    return d;
  }
  const post = (ruta, body) => api(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ anio, ...body }) });
  function msg(id, t, err = false) { const el = $(id); if (!el) return; el.textContent = t || ''; el.className = 'ad-msg' + (err ? ' err' : ''); }
  // Subida con progreso (fotos, vídeos, música y el MP4 final)
  function subir(ruta, archivo, nombre, onProg) {
    return new Promise((ok, ko) => {
      const x = new XMLHttpRequest();
      x.open('POST', ruta);
      x.withCredentials = true;
      x.setRequestHeader('Content-Type', archivo.type || 'application/octet-stream');
      x.setRequestHeader('x-nombre-archivo', encodeURIComponent(nombre || archivo.name || 'archivo'));
      x.upload.onprogress = (e) => e.lengthComputable && onProg && onProg(e.loaded / e.total);
      x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch { /* nada */ } if (x.status >= 200 && x.status < 300) ok(d); else ko(new Error(d.error || `Error ${x.status}`)); };
      x.onerror = () => ko(new Error('Sin conexión con el servidor.'));
      x.send(archivo);
    });
  }

  // ---------- pestañas ----------
  document.querySelectorAll('.ad-tab').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.ad-tab').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('.ad-panel').forEach((p) => { p.hidden = p.id !== 'panel-' + b.dataset.tab; });
  }));
  const irTab = (t) => document.querySelector(`.ad-tab[data-tab="${t}"]`).click();

  async function cargar(a) {
    D = await api('/api/premios/admin' + (a ? `?anio=${a}` : ''));
    anio = D.edicion.anio;
    pintarTodo();
    msg('msgGlobal', '');
  }
  function aplicar(d) { D = d; anio = D.edicion.anio; pintarTodo(); }
  function pintarTodo() {
    $('selAnio').innerHTML = D.ediciones.map((x) => `<option value="${x}" ${x === anio ? 'selected' : ''}>${x}${x === D.actual ? ' (actual)' : ''}</option>`).join('');
    pintarControl(); pintarRespuestas(); pintarGanadores(); pintarGala();
  }
  $('selAnio').addEventListener('change', () => cargar($('selAnio').value).catch((e) => msg('msgGlobal', e.message, true)));
  $('btnNuevaEdicion').addEventListener('click', async () => {
    const a = prompt('¿De qué año es la nueva edición?', String(new Date().getFullYear() + (new Date().getMonth() >= 9 ? 1 : 0)));
    if (!a) return;
    try { aplicar(await post('/api/premios/admin/edicion', { anio: Number(a) })); } catch (e) { msg('msgGlobal', e.message, true); }
  });

  // =====================================================================
  // CONTROL
  // =====================================================================
  const ESTADOS = [
    ['abiertas', '🟢 Votaciones abiertas', 'Todo el mundo puede participar y enviar sus propuestas.'],
    ['cerradas', '🔴 Votaciones cerradas', '«Las votaciones han finalizado. El jurado está deliberando.»'],
    ['preparada', '🟡 Gala preparada', '«Los premios ya tienen dueño. Pronto se descubrirán los responsables.»'],
    ['publicada', '🟣 Resultados publicados', 'Se ven los ganadores y el Salón de la Fama de la edición.']
  ];
  let estadoElegido = null;
  function pintarControl() {
    const e = D.edicion;
    estadoElegido = estadoElegido && estadoElegido.anio === anio ? estadoElegido : { anio, v: e.estado };
    $('estados').innerHTML = ESTADOS.map(([k, t, d]) => `<button type="button" class="ad-estado ${estadoElegido.v === k ? 'on' : ''}" data-e="${k}"><b>${t}</b>${d}</button>`).join('')
      + (e.estado === 'abiertas' && e.estadoEfectivo === 'cerradas' ? '<p class="ad-msg">⏰ La fecha límite ya ha pasado: ahora mismo nadie puede votar.</p>' : '');
    $('estados').querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', () => { estadoElegido.v = b.dataset.e; pintarControl(); }));
    if (document.activeElement !== $('fechaLimite')) {
      if (e.fechaLimite) { const d = new Date(e.fechaLimite); $('fechaLimite').value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); } else $('fechaLimite').value = '';
    }
    $('visible').checked = e.visible;
    $('publicarVideo').checked = e.publicarVideo;
    $('numParticipantes').textContent = e.votos.length;
    $('btnCsv').href = `/api/premios/admin/csv?anio=${anio}`;
    $('tablaParticipantes').innerHTML = e.votos.slice().sort((a, b) => b.ts - a.ts).map((v) => `<tr>
      <td><b>${esc(v.nombre)}</b>${v.nEnvios > 1 ? ` <small>(${v.nEnvios} envíos, todo sumado)</small>` : ''}</td><td>${fechaHora(v.ts)}</td><td>${Object.keys(v.respuestas).length}/13</td>
      <td><button class="b rojo" data-borrar="${v.id}" type="button">🗑️ Eliminar</button></td></tr>`).join('') || '<tr><td colspan="4">Todavía no ha votado nadie.</td></tr>';
    $('tablaParticipantes').querySelectorAll('[data-borrar]').forEach((b) => b.addEventListener('click', async () => {
      const v = e.votos.find((x) => x.id === b.dataset.borrar);
      if (!confirm(`¿Eliminar las votaciones de ${v.nombre}? No se puede deshacer.`)) return;
      try { aplicar(await api(`/api/premios/admin/voto/${v.id}?anio=${anio}`, { method: 'DELETE' })); } catch (x) { msg('msgEstado', x.message, true); }
    }));
  }
  $('btnGuardarEstado').addEventListener('click', async () => {
    try {
      const f = $('fechaLimite').value;
      aplicar(await post('/api/premios/admin/estado', { estado: estadoElegido.v, visible: $('visible').checked, publicarVideo: $('publicarVideo').checked, fechaLimite: f ? new Date(f).toISOString() : null, actual: true }));
      msg('msgEstado', 'Guardado ✅');
    } catch (e) { msg('msgEstado', e.message, true); }
  });

  // =====================================================================
  // RESPUESTAS
  // =====================================================================
  const resaltar = (txt, q) => { const t = esc(txt); if (!q) return t; const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); return t.replace(re, (m) => `<mark>${m}</mark>`); };
  function grupoDe(cat, voto) { return (D.edicion.grupos[cat] || []).find((g) => g.miembros.includes(voto)); }
  function pintarRespuestas() {
    const e = D.edicion;
    const q = $('buscar').value.trim().toLowerCase();
    $('catsResp').innerHTML = D.categorias.map((c) => {
      const n = e.votos.filter((v) => v.respuestas[c.id]).length;
      const m = q ? e.votos.filter((v) => (v.respuestas[c.id] || '').toLowerCase().includes(q) || v.nombre.toLowerCase().includes(q)).length : null;
      return `<button type="button" class="ad-cat ${c.id === catResp ? 'on' : ''}" data-c="${c.id}">${c.emoji} ${esc(c.titulo)} — ${n}${m !== null ? ` (🔎${m})` : ''}</button>`;
    }).join('');
    $('catsResp').querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => { catResp = b.dataset.c; seleccion.clear(); pintarRespuestas(); }));
    const cat = D.categorias.find((c) => c.id === catResp);
    const todas = e.votos.filter((v) => v.respuestas[catResp]);
    $('tituloCatResp').textContent = `${cat.emoji} ${cat.titulo.toUpperCase()} — ${todas.length} respuestas`;
    // grupos por menciones
    const grupos = (e.grupos[catResp] || []).slice().sort((a, b) => b.miembros.length - a.miembros.length);
    $('grupos').innerHTML = grupos.map((g) => `<details class="ad-grupo"><summary><b>${g.miembros.length} ${g.miembros.length === 1 ? 'mención' : 'menciones'}</b> · ${esc(g.titulo)}</summary>
      <div class="ad-fila" style="margin:8px 0">
        <button class="b" data-g-renombrar="${g.id}" type="button">✏️ Renombrar</button>
        <button class="b" data-g-anadir="${g.id}" type="button">➕ Añadir las seleccionadas</button>
        <button class="b oro" data-g-ganador="${g.id}" type="button">👑 Usar para el ganador</button>
        <button class="b rojo" data-g-borrar="${g.id}" type="button">Deshacer grupo</button>
      </div>
      ${g.miembros.map((id) => { const v = e.votos.find((x) => x.id === id); return v ? `<div class="ad-resp" style="grid-template-columns:1fr auto"><div><span class="quien">${esc(v.nombre)}</span><div class="txt">${esc(v.respuestas[catResp] || '')}</div></div><button class="b" data-g-quitar="${g.id}|${id}" type="button">Quitar</button></div>` : ''; }).join('')}
    </details>`).join('') || '<p class="ad-msg">Todavía no has agrupado ninguna anécdota. Marca las respuestas que hablan de lo mismo y pulsa «Agrupar».</p>';
    // respuestas originales
    let lista = todas;
    if (q) lista = lista.filter((v) => v.respuestas[catResp].toLowerCase().includes(q) || v.nombre.toLowerCase().includes(q));
    if ($('soloFav').checked) lista = lista.filter((v) => e.favoritos[`${v.id}|${catResp}`]);
    if ($('ocultarAgrupadas').checked) lista = lista.filter((v) => !grupoDe(catResp, v.id));
    $('respuestas').innerHTML = lista.map((v) => {
      const g = grupoDe(catResp, v.id);
      const fav = e.favoritos[`${v.id}|${catResp}`];
      return `<div class="ad-resp">
        <input type="checkbox" data-sel="${v.id}" ${seleccion.has(v.id) ? 'checked' : ''} aria-label="Seleccionar">
        <button type="button" class="ad-estrella ${fav ? 'on' : ''}" data-fav="${v.id}" aria-label="Favorita">⭐</button>
        <div><span class="quien">${resaltar(v.nombre, q)} · <small>${fechaHora(v.ts)}</small></span><div class="txt">${resaltar(v.respuestas[catResp], q)}</div>${g ? `<span class="grp">🔗 ${esc(g.titulo)} (${g.miembros.length})</span>` : ''}</div>
        <span></span>
      </div>`;
    }).join('') || '<p class="ad-msg">No hay respuestas que mostrar.</p>';
    $('respuestas').querySelectorAll('[data-sel]').forEach((c) => c.addEventListener('change', () => { if (c.checked) seleccion.add(c.dataset.sel); else seleccion.delete(c.dataset.sel); }));
    $('respuestas').querySelectorAll('[data-fav]').forEach((b) => b.addEventListener('click', async () => {
      const k = `${b.dataset.fav}|${catResp}`;
      const fav = !D.edicion.favoritos[k];
      try { const r = await post('/api/premios/admin/favorito', { voto: b.dataset.fav, cat: catResp, fav }); D.edicion.favoritos = r.favoritos; pintarRespuestas(); } catch (x) { msg('msgGrupos', x.message, true); }
    }));
    const guardarGrupos = async (nuevos) => {
      try { const r = await post('/api/premios/admin/grupos', { cat: catResp, grupos: nuevos }); D.edicion.grupos = r.grupos; seleccion.clear(); pintarRespuestas(); msg('msgGrupos', 'Guardado ✅'); } catch (x) { msg('msgGrupos', x.message, true); }
    };
    const actuales = () => JSON.parse(JSON.stringify(D.edicion.grupos[catResp] || []));
    $('grupos').querySelectorAll('[data-g-renombrar]').forEach((b) => b.addEventListener('click', () => { const gs = actuales(); const g = gs.find((x) => x.id === b.dataset.gRenombrar); const t = prompt('Título de la anécdota:', g.titulo); if (t) { g.titulo = t; guardarGrupos(gs); } }));
    $('grupos').querySelectorAll('[data-g-borrar]').forEach((b) => b.addEventListener('click', () => { if (confirm('¿Deshacer este grupo? Las respuestas no se borran.')) guardarGrupos(actuales().filter((x) => x.id !== b.dataset.gBorrar)); }));
    $('grupos').querySelectorAll('[data-g-quitar]').forEach((b) => b.addEventListener('click', () => { const [gid, vid] = b.dataset.gQuitar.split('|'); const gs = actuales(); const g = gs.find((x) => x.id === gid); g.miembros = g.miembros.filter((m) => m !== vid); guardarGrupos(gs); }));
    $('grupos').querySelectorAll('[data-g-anadir]').forEach((b) => b.addEventListener('click', () => {
      if (!seleccion.size) return msg('msgGrupos', 'Primero marca respuestas abajo.', true);
      const gs = actuales().map((g) => ({ ...g, miembros: g.miembros.filter((m) => !seleccion.has(m)) }));
      gs.find((x) => x.id === b.dataset.gAnadir).miembros.push(...seleccion);
      guardarGrupos(gs);
    }));
    $('grupos').querySelectorAll('[data-g-ganador]').forEach((b) => b.addEventListener('click', () => {
      const g = (D.edicion.grupos[catResp] || []).find((x) => x.id === b.dataset.gGanador);
      irTab('ganadores');
      const card = document.querySelector(`.ad-ganador[data-cat="${catResp}"]`);
      card.open = true;
      const f = card.querySelector('form');
      if (!f.titulo.value) f.titulo.value = g.titulo;
      f.menciones.value = g.miembros.length;
      card.scrollIntoView({ behavior: 'smooth' });
    }));
  }
  $('buscar').addEventListener('input', pintarRespuestas);
  $('soloFav').addEventListener('change', pintarRespuestas);
  $('ocultarAgrupadas').addEventListener('change', pintarRespuestas);
  $('btnAgrupar').addEventListener('click', async () => {
    if (seleccion.size === 0) return msg('msgGrupos', 'Marca las respuestas que hablan del mismo acontecimiento.', true);
    const primera = D.edicion.votos.find((v) => seleccion.has(v.id));
    const sugerido = (primera?.respuestas[catResp] || '').slice(0, 60);
    const titulo = prompt('Ponle un título a la anécdota:', sugerido);
    if (!titulo) return;
    const gs = JSON.parse(JSON.stringify(D.edicion.grupos[catResp] || [])).map((g) => ({ ...g, miembros: g.miembros.filter((m) => !seleccion.has(m)) }));
    gs.push({ id: Math.random().toString(16).slice(2, 10), titulo, miembros: [...seleccion] });
    try { const r = await post('/api/premios/admin/grupos', { cat: catResp, grupos: gs }); D.edicion.grupos = r.grupos; seleccion.clear(); pintarRespuestas(); msg('msgGrupos', 'Agrupadas ✅'); } catch (x) { msg('msgGrupos', x.message, true); }
  });

  // =====================================================================
  // GANADORES
  // =====================================================================
  const listo = (g) => Boolean(g && (g.nombres || g.titulo));
  function pintarGanadores() {
    const e = D.edicion;
    const n = D.categorias.filter((c) => listo(e.ganadores[c.id])).length;
    $('barraGanadores').style.width = `${(n / D.categorias.length) * 100}%`;
    $('progresoGanadores').textContent = `${n} de ${D.categorias.length} premios preparados`;
    const abiertos = new Set([...document.querySelectorAll('.ad-ganador[open]')].map((d) => d.dataset.cat));
    $('listaGanadores').innerHTML = D.categorias.map((c) => {
      const g = e.ganadores[c.id] || {};
      const pieza = (id) => { const m = D.media[id]; if (!m) return ''; return `<span class="pieza">${m.tipo === 'video' ? `<video src="${esc(m.url)}" muted preload="metadata"></video>` : `<img src="${esc(m.url)}" alt="">`}<button type="button" class="x" data-quitar="${id}" aria-label="Quitar">×</button></span>`; };
      return `<details class="ad-card ad-ganador" data-cat="${c.id}" ${abiertos.has(c.id) ? 'open' : ''}>
        <summary>${c.emoji} ${String(c.n).padStart(2, '0')}. ${esc(c.titulo)} ${listo(g) ? `<span class="ok">✅ ${esc(g.nombres || g.titulo)}</span>` : '<span class="no">Sin configurar</span>'}</summary>
        <form data-cat="${c.id}" autocomplete="off">
          <div class="ad-grid" style="margin-top:10px">
            <label>Ganador o ganadores<input type="text" name="nombres" maxlength="160" value="${esc(g.nombres || '')}" placeholder="Ej. Sergio (o «Sergio y Pablo», o vacío)"></label>
            <label>Título de la anécdota<input type="text" name="titulo" maxlength="160" value="${esc(g.titulo || '')}" placeholder="Ej. Los 1,20 € de la cena"></label>
            <label>Menciones recibidas (opcional)<input type="number" name="menciones" min="0" value="${g.menciones ?? ''}"></label>
          </div>
          <label style="margin-top:10px">Descripción completa de lo que pasó<textarea name="descripcion" maxlength="2000">${esc(g.descripcion || '')}</textarea></label>
          <label style="margin-top:10px">Frase graciosa o comentario<input type="text" name="frase" maxlength="300" value="${esc(g.frase || '')}" placeholder="Ej. El dinero no da la felicidad, pero tampoco lo suelta."></label>
          <h3>📸 Foto principal</h3>
          <div class="ad-media" data-zona="foto">${g.foto ? pieza(g.foto) : '<small class="nota">Sin foto: en la gala saldrá un trofeo dorado con el texto del premio.</small>'}</div>
          <label class="b" style="display:inline-block">Subir foto principal<input type="file" data-subir="foto" accept="image/*" hidden></label>
          <h3>🖼️ Fotos adicionales</h3>
          <div class="ad-media" data-zona="fotos">${(g.fotos || []).map(pieza).join('')}</div>
          <label class="b" style="display:inline-block">Añadir fotos<input type="file" data-subir="fotos" accept="image/*" multiple hidden></label>
          <h3>🎥 Vídeo del momento (opcional, en la gala se usan hasta 20 s)</h3>
          <div class="ad-media" data-zona="video">${g.video ? pieza(g.video) : ''}</div>
          <label class="b" style="display:inline-block">Subir vídeo<input type="file" data-subir="video" accept="video/*" hidden></label>
          <p class="ad-msg" data-msg></p>
          <div class="ad-fila"><button class="b oro" type="submit">💾 Guardar</button><button class="b" type="button" data-prev>🎬 Previsualizar en la gala</button></div>
        </form>
      </details>`;
    }).join('');
    document.querySelectorAll('.ad-ganador form').forEach((f) => {
      const cat = f.dataset.cat;
      const borrador = () => { const g = D.edicion.ganadores[cat] || {}; return { foto: g.foto || null, fotos: [...(g.fotos || [])], video: g.video || null }; };
      f._media = borrador();
      const m = f.querySelector('[data-msg]');
      const guardar = async () => {
        const body = { cat, nombres: f.nombres.value, titulo: f.titulo.value, descripcion: f.descripcion.value, frase: f.frase.value, menciones: f.menciones.value, ...f._media };
        aplicar(await post('/api/premios/admin/ganador', body));
      };
      f.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await guardar(); const nf = document.querySelector(`.ad-ganador form[data-cat="${cat}"] [data-msg]`); if (nf) nf.textContent = 'Guardado ✅'; } catch (x) { m.textContent = x.message; } });
      f.querySelectorAll('[data-quitar]').forEach((b) => b.addEventListener('click', async () => {
        const id = b.dataset.quitar;
        if (f._media.foto === id) f._media.foto = null;
        if (f._media.video === id) f._media.video = null;
        f._media.fotos = f._media.fotos.filter((x) => x !== id);
        try { await guardar(); } catch (x) { m.textContent = x.message; }
      }));
      f.querySelectorAll('[data-subir]').forEach((inp) => inp.addEventListener('change', async () => {
        const tipo = inp.dataset.subir;
        const archivos = [...inp.files];
        try {
          for (let i = 0; i < archivos.length; i++) {
            const a = archivos[i];
            const r = await subir('/api/premios/admin/media', a, a.name, (p) => { m.textContent = `Subiendo ${a.name}… ${Math.round(p * 100)}%`; });
            if (tipo === 'foto') f._media.foto = r.media.id;
            else if (tipo === 'video') f._media.video = r.media.id;
            else f._media.fotos.push(r.media.id);
          }
          m.textContent = 'Subido. Guardando…';
          await guardar();
        } catch (x) { m.textContent = x.message; }
      }));
      f.querySelector('[data-prev]').addEventListener('click', async () => {
        try { await guardar(); } catch (x) { m.textContent = x.message; return; }
        irTab('gala');
        $('selPremio').value = cat;
        previsualizar(cat);
      });
    });
  }

  // =====================================================================
  // GALA: configuración, vista previa y vídeo
  // =====================================================================
  let ordenTmp = [];
  function pintarGala() {
    const g = D.edicion.gala;
    const set = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
    set('gDurPremio', g.durPremio); set('gDurSuspense', g.durSuspense); set('gDurTrans', g.durTransicion);
    set('gVolMusica', g.volMusica); set('gVolEfectos', g.volEfectos);
    $('gAplausos').checked = g.aplausos; $('gLogo').checked = g.logo;
    set('gIntroTitulo', g.introTitulo); set('gIntroAnio', g.introAnio); set('gIntroLema', g.introLema);
    set('gFinal', g.finalTextos.join('\n'));
    const mus = g.musica && D.media[g.musica];
    $('musicaActual').innerHTML = mus ? `🎵 <b>${esc(mus.nombre)}</b> <audio controls src="${esc(mus.url)}" preload="none"></audio>` : '🎼 Música original de ceremonia (generada por la web)';
    ordenTmp = g.orden.slice();
    pintarOrden();
    $('selPremio').innerHTML = g.orden.map((id) => { const c = D.categorias.find((x) => x.id === id); return `<option value="${id}">${c.emoji} ${esc(c.titulo)}</option>`; }).join('');
    const v = D.video;
    $('estadoVideo').innerHTML = v
      ? `✅ Vídeo generado el ${fechaHora(v.ts)} · ${mb(v.size)}${v.duracion ? ` · ${mmss(v.duracion)}` : ''} · copia en Cloudinary: ${esc(v.respaldo || '—')}. Si cambias algo, pulsa otra vez el botón para regenerarlo.`
      : 'Todavía no se ha generado el vídeo.';
    $('btnDescargarVideo').hidden = !v;
    $('btnDescargarVideo').href = v ? `${v.url}?descargar=1` : '#';
    $('btnGenerar').textContent = v ? '🔄 REGENERAR VÍDEO DE LOS PREMIOS TRAKETEROS' : '🎥 GENERAR VÍDEO DE LOS PREMIOS TRAKETEROS';
  }
  function pintarOrden() {
    $('orden').innerHTML = ordenTmp.map((id, i) => { const c = D.categorias.find((x) => x.id === id); return `<li><b>${i + 1}.</b><span>${c.emoji} ${esc(c.titulo)}</span><button class="b" type="button" data-sube="${i}" ${i === 0 ? 'disabled' : ''}>↑</button><button class="b" type="button" data-baja="${i}" ${i === ordenTmp.length - 1 ? 'disabled' : ''}>↓</button></li>`; }).join('');
    $('orden').querySelectorAll('[data-sube]').forEach((b) => b.addEventListener('click', () => { const i = Number(b.dataset.sube); [ordenTmp[i - 1], ordenTmp[i]] = [ordenTmp[i], ordenTmp[i - 1]]; pintarOrden(); }));
    $('orden').querySelectorAll('[data-baja]').forEach((b) => b.addEventListener('click', () => { const i = Number(b.dataset.baja); [ordenTmp[i + 1], ordenTmp[i]] = [ordenTmp[i], ordenTmp[i + 1]]; pintarOrden(); }));
  }
  function leerGala(extra = {}) {
    return {
      orden: ordenTmp, durPremio: Number($('gDurPremio').value), durSuspense: Number($('gDurSuspense').value), durTransicion: Number($('gDurTrans').value),
      volMusica: Number($('gVolMusica').value), volEfectos: Number($('gVolEfectos').value), aplausos: $('gAplausos').checked, logo: $('gLogo').checked,
      introTitulo: $('gIntroTitulo').value, introAnio: $('gIntroAnio').value, introLema: $('gIntroLema').value,
      finalTextos: $('gFinal').value.split('\n').map((x) => x.trim()).filter(Boolean), ...extra
    };
  }
  async function guardarGala(extra) { aplicar(await post('/api/premios/admin/gala', { gala: leerGala(extra) })); }
  $('btnGuardarGala').addEventListener('click', async () => { try { await guardarGala(); msg('msgGala', 'Guardado ✅'); } catch (e) { msg('msgGala', e.message, true); } });
  $('subirMusica').addEventListener('change', async () => {
    const a = $('subirMusica').files[0];
    if (!a) return;
    try {
      const r = await subir('/api/premios/admin/media', a, a.name, (p) => msg('msgGala', `Subiendo música… ${Math.round(p * 100)}%`));
      await guardarGala({ musica: r.media.id });
      msg('msgGala', 'Música guardada ✅');
    } catch (e) { msg('msgGala', e.message, true); }
  });
  $('quitarMusica').addEventListener('click', async () => { try { await guardarGala({ musica: null }); msg('msgGala', 'Se usará la música original ✅'); } catch (e) { msg('msgGala', e.message, true); } });

  // ---- Recursos y línea de tiempo (se recargan si cambian ganadores o configuración) ----
  let cacheRec = { firma: '', rec: null, datos: null };
  async function preparar(onMsg) {
    const e = D.edicion;
    const datos = {
      anio, categorias: D.categorias, ganadores: e.ganadores, gala: e.gala,
      media: Object.fromEntries(Object.entries(D.media).map(([id, m]) => [id, { url: m.url, tipo: m.tipo }])), clips: {}
    };
    const firma = JSON.stringify([e.ganadores, e.gala]);
    if (cacheRec.firma !== firma) {
      cacheRec = { firma, rec: await PremiosGala.cargarRecursos(datos, onMsg), datos };
    }
    const tl = PremiosGala.construir(cacheRec.datos);
    return { tl, rec: cacheRec.rec };
  }
  // ---- Vista previa ----
  let rep = null, tlPrev = null, rangoPrev = [0, 0];
  async function previsualizar(cat) {
    try {
      msg('msgPrev', 'Preparando el escenario…');
      if (rep) rep.pausar();
      const { tl, rec } = await preparar((t) => msg('msgPrev', t));
      tlPrev = tl;
      rep = PremiosGala.crearReproductor($('lienzo'), tl, rec);
      const seg = cat ? tl.segs.find((s) => s.cat && s.cat.id === cat) : null;
      rangoPrev = seg ? [seg.inicio, seg.inicio + seg.dur] : [0, tl.duracion];
      $('tiempo').min = rangoPrev[0]; $('tiempo').max = rangoPrev[1]; $('tiempo').value = rangoPrev[0];
      rep.estado.onTiempo = (t) => { $('tiempo').value = t; $('reloj').textContent = `${mmss(t - rangoPrev[0])} / ${mmss(rangoPrev[1] - rangoPrev[0])}`; };
      rep.estado.onFin = () => { $('btnPlay').textContent = '▶'; };
      await rep.reproducir(rangoPrev[0], rangoPrev[1], (t) => msg('msgPrev', t));
      $('btnPlay').textContent = '⏸';
      msg('msgPrev', cat ? 'Vista previa del premio (con sonido).' : `Vista previa de la gala completa: ${mmss(tl.duracion)} (con sonido).`);
    } catch (e) { msg('msgPrev', e.message, true); }
  }
  $('btnPrevGala').addEventListener('click', () => previsualizar(null));
  $('btnPrevPremio').addEventListener('click', () => previsualizar($('selPremio').value));
  $('btnPlay').addEventListener('click', async () => {
    if (!rep) return previsualizar(null);
    if (rep.reproduciendo) { rep.pausar(); $('btnPlay').textContent = '▶'; }
    else { await rep.reproducir(Number($('tiempo').value) >= rangoPrev[1] - 0.1 ? rangoPrev[0] : Number($('tiempo').value), rangoPrev[1], (t) => msg('msgPrev', t)); $('btnPlay').textContent = '⏸'; }
  });
  $('tiempo').addEventListener('input', () => { if (!rep) return; if (rep.reproduciendo) { rep.pausar(); $('btnPlay').textContent = '▶'; } rep.ver(Number($('tiempo').value)); });

  // ---- Generar el MP4 ----
  let cancelar = false;
  function descargar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function generar(cat) {
    const sop = await PremiosGala.soporte();
    if (!sop.ok) { alert(sop.motivo); return; }
    if (!cat && D.video && !confirm('Ya hay un vídeo generado. ¿Generarlo otra vez con los datos actuales?')) return;
    if (rep) rep.pausar();
    cancelar = false;
    $('progresoGen').hidden = false;
    $('btnGenerar').disabled = true; $('btnBajarPremio').disabled = true;
    const fase = (t, p, det = '') => { $('faseGen').textContent = t; $('barraGen').style.width = `${Math.round(p * 100)}%`; $('detalleGen').textContent = det; };
    let wakeLock = null;
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* opcional */ }
    try {
      fase('Preparando el escenario...', 0);
      const { tl, rec } = await preparar((t) => fase('Preparando el escenario...', 0, t));
      const segs = cat ? [tl.segs.find((s) => s.cat && s.cat.id === cat)] : tl.segs;
      const r = await PremiosGala.exportar(tl, rec, {
        segs,
        cancelado: () => cancelar,
        onProgreso: (p) => fase(p.fase, p.p, p.total ? `Fotograma ${p.fotograma} de ${p.total} · quedan unos ${mmss(p.quedan || 0)}` : '')
      });
      const nombre = cat ? `Premios Traketeros ${anio} - ${D.categorias.find((c) => c.id === cat).titulo}.mp4` : `Premios Traketeros ${anio}.mp4`;
      descargar(r.blob, nombre);
      if (r.aviso) alert(r.aviso);
      if (!cat) {
        fase('Guardando el vídeo en el servidor...', 0, mb(r.blob.size));
        const d = await subir(`/api/premios/admin/video?anio=${anio}&duracion=${Math.round(r.duracion)}`, r.blob, 'gala.mp4', (p) => fase('Guardando el vídeo en el servidor...', p, `${mb(r.blob.size * p)} de ${mb(r.blob.size)}`));
        aplicar(d);
        fase('¡Vídeo preparado! 🎉', 1, `${mb(r.blob.size)} · ${mmss(r.duracion)} · descargado y guardado en el servidor.`);
      } else fase('¡Premio descargado! 🎉', 1, `${mb(r.blob.size)} · ${mmss(r.duracion)}`);
    } catch (e) {
      fase(e.message === 'Cancelado' ? 'Cancelado.' : 'No se ha podido generar el vídeo', 0, e.message);
    } finally {
      $('btnGenerar').disabled = false; $('btnBajarPremio').disabled = false;
      try { wakeLock && wakeLock.release(); } catch { /* nada */ }
    }
  }
  $('btnGenerar').addEventListener('click', () => generar(null));
  $('btnBajarPremio').addEventListener('click', () => generar($('selPremio').value));
  $('btnCancelar').addEventListener('click', () => { cancelar = true; });
  window.addEventListener('beforeunload', (e) => { if ($('btnGenerar').disabled) { e.preventDefault(); e.returnValue = ''; } });

  cargar().catch((e) => msg('msgGlobal', e.message + ' Recarga la página para volver a intentarlo.', true));
})();
