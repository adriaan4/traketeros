// 🏆 PREMIOS TRAKETEROS · página pública (votar y Salón de la Fama)
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* nada */ } }
  };
  const uid = () => [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('');
  let dispositivo = store.get('premios-dispositivo');
  if (!dispositivo) { dispositivo = uid(); store.set('premios-dispositivo', dispositivo); }

  let estado = null;
  const claveBorrador = () => `premios-borrador-${estado.anio}`;
  // Copia de lo ya enviado: si vuelve, ve sus respuestas y puede añadir o cambiar (el servidor sustituye su voto, no lo duplica)
  const claveEnviado = () => `premios-enviado-${estado.anio}`;
  const yaEnviado = () => { try { return JSON.parse(store.get(claveEnviado()) || 'null'); } catch { return null; } };

  // ---------- telón de entrada ----------
  requestAnimationFrame(() => setTimeout(() => {
    $('telon').classList.add('abierto', 'fuera');
    setTimeout(() => { $('telon').style.display = 'none'; }, 3400);
  }, 350));

  // ---------- partículas doradas ----------
  (function particulas() {
    const c = $('particulas'), x = c.getContext('2d');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ps = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: 0.02 + Math.random() * 0.05, r: 0.6 + Math.random() * 2, f: Math.random() * 6 }));
    let ult = performance.now();
    const paso = (t) => {
      const dt = Math.min(0.05, (t - ult) / 1000); ult = t;
      c.width = innerWidth; c.height = innerHeight;
      x.globalCompositeOperation = 'lighter';
      for (const p of ps) {
        p.y += p.v * dt; if (p.y > 1.02) { p.y = -0.02; p.x = Math.random(); }
        const a = 0.35 + 0.45 * Math.sin(t / 600 + p.f * 3);
        x.fillStyle = `rgba(255,214,110,${Math.max(0, a)})`;
        x.beginPath(); x.arc((p.x + Math.sin(t / 2000 + p.f) * 0.01) * c.width, p.y * c.height, p.r, 0, 7); x.fill();
      }
      requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  })();

  function confeti() {
    const c = $('confeti'), x = c.getContext('2d');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    c.width = innerWidth; c.height = innerHeight;
    const cols = ['#ffd700', '#f5c542', '#fff6c8', '#d4a017', '#ffffff', '#b8860b'];
    const ps = Array.from({ length: 220 }, () => ({ x: c.width / 2, y: c.height * 0.4, vx: (Math.random() - 0.5) * 18, vy: -6 - Math.random() * 14, g: 0.32, s: 6 + Math.random() * 8, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: cols[Math.floor(Math.random() * cols.length)] }));
    const fin = performance.now() + 5000;
    const paso = (t) => {
      x.clearRect(0, 0, c.width, c.height);
      for (const p of ps) {
        p.vx *= 0.99; p.vy += p.g; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.scale(1, Math.cos(p.r * 2)); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore();
      }
      if (t < fin) requestAnimationFrame(paso); else x.clearRect(0, 0, c.width, c.height);
    };
    requestAnimationFrame(paso);
  }

  // ---------- vistas ----------
  function ver(cual) {
    for (const [id, v] of [['vistaPortada', 'portada'], ['vistaVotar', 'votar'], ['vistaOk', 'ok'], ['vistaSalon', 'salon']]) $(id).hidden = v !== cual;
    document.querySelectorAll('.pr-nav').forEach((b) => b.classList.toggle('on', b.dataset.ver === cual));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (cual === 'salon') cargarSalon();
  }
  document.querySelectorAll('.pr-nav').forEach((b) => b.addEventListener('click', () => ver(b.dataset.ver)));

  function pintarPortada() {
    $('anioTitulo').textContent = estado.anio;
    $('anioOk').textContent = estado.anio;
    $('navSalon').hidden = !estado.publicadas.length;
    const caja = $('portadaAccion');
    if (!estado.visible) { caja.innerHTML = '<p class="pr-aviso">Los Premios Traketeros no están disponibles ahora mismo. 🎭</p>'; return; }
    const e = estado.estado;
    if (e === 'abiertas') {
      const limite = estado.fechaLimite ? `<p class="pr-lema" style="font-size:16px">Las votaciones se cierran el ${new Date(estado.fechaLimite).toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.</p>` : '';
      const env = yaEnviado();
      caja.innerHTML = env
        ? `<p class="pr-ya-enviado">✅ Ya enviaste tus votaciones como <b>${esc(env.nombre)}</b>. Puedes volver a entrar para añadir más: se suma a lo que ya mandaste, no se borra nada.</p><button class="pr-boton-oro" id="btnParticipar" type="button">AÑADIR MÁS VOTACIONES</button>${limite}`
        : `<button class="pr-boton-oro" id="btnParticipar" type="button">PARTICIPAR EN LAS VOTACIONES</button>${limite}`;
      $('btnParticipar').addEventListener('click', () => { pintarFormulario(); ver('votar'); });
    } else if (e === 'cerradas') {
      caja.innerHTML = '<p class="pr-aviso">Las votaciones han finalizado. El jurado está deliberando.</p>';
    } else if (e === 'preparada') {
      caja.innerHTML = '<p class="pr-aviso">Los premios ya tienen dueño. Pronto se descubrirán los responsables.</p>';
    } else {
      caja.innerHTML = '<button class="pr-boton-oro" id="btnSalon" type="button">VER LOS GANADORES</button>';
      $('btnSalon').addEventListener('click', () => ver('salon'));
    }
  }

  // ---------- formulario ----------
  let pintado = false;
  function leerBorrador() {
    try { const b = JSON.parse(store.get(claveBorrador()) || 'null'); if (b) return b; } catch { /* nada */ }
    const env = yaEnviado();
    return env ? { nombre: env.nombre, respuestas: env.respuestas, envio: null } : {};
  }
  function pintarFormulario() {
    if (pintado) return;
    pintado = true;
    const b = leerBorrador();
    $('nombre').value = b.nombre || store.get('trake-name') || '';
    const env = yaEnviado();
    $('avisoEditar').hidden = !env;
    $('enviar').textContent = env ? 'ENVIAR LO NUEVO' : 'ENVIAR MIS VOTACIONES';
    $('tarjetas').innerHTML = estado.categorias.map((c) => `
      <article class="pr-tarjeta" data-cat="${c.id}">
        <header><span class="emo">${c.emoji}</span><h3><small>${String(c.n).padStart(2, '0')}.</small>${esc(c.titulo)}</h3><p>${esc(c.desc)}</p></header>
        <textarea data-cat="${c.id}" maxlength="4000" rows="4" placeholder="${esc(c.ej)}" aria-label="${esc(c.titulo)}">${esc((b.respuestas || {})[c.id] || '')}</textarea>
      </article>`).join('');
    $('formVotos').addEventListener('input', guardarBorrador);
    progreso();
  }
  function recoger() {
    const respuestas = {};
    document.querySelectorAll('#tarjetas textarea').forEach((t) => { if (t.value.trim()) respuestas[t.dataset.cat] = t.value; });
    return { nombre: $('nombre').value.trim(), respuestas };
  }
  let tGuardado = null;
  function guardarBorrador() {
    const r = recoger();
    const prev = leerBorrador();
    store.set(claveBorrador(), JSON.stringify({ ...r, envio: prev.envio || null }));
    progreso();
    $('guardadoTxt').textContent = '✏️ Guardando borrador…';
    clearTimeout(tGuardado);
    tGuardado = setTimeout(() => { $('guardadoTxt').textContent = '💾 Borrador guardado en este móvil'; }, 500);
  }
  function progreso() {
    const n = Object.keys(recoger().respuestas).length;
    $('barra').style.width = `${(n / estado.categorias.length) * 100}%`;
    $('progresoTxt').textContent = `${n} de ${estado.categorias.length} categorías`;
    document.querySelectorAll('.pr-tarjeta').forEach((t) => t.classList.toggle('ok', Boolean(t.querySelector('textarea').value.trim())));
  }
  let enviando = false;
  $('formVotos').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (enviando) return; // nada de dobles envíos
    const r = recoger();
    const err = $('errorVotos');
    err.textContent = '';
    if (r.nombre.length < 2) { err.textContent = 'Escribe tu nombre o apodo arriba del todo.'; $('nombre').focus(); return; }
    if (!Object.keys(r.respuestas).length) { err.textContent = 'Escribe al menos una categoría.'; return; }
    // El identificador del envío se guarda ANTES de mandarlo: si se reintenta, el servidor no lo duplica
    const b = leerBorrador();
    const envio = b.envio || uid();
    store.set(claveBorrador(), JSON.stringify({ ...r, envio }));
    enviando = true;
    const btn = $('enviar');
    btn.disabled = true; btn.textContent = 'ENVIANDO…';
    try {
      const res = await fetch('/api/premios/votar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...r, envio, dispositivo }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se han podido enviar. Inténtalo otra vez.');
      // Lo que guarda el servidor (lo de antes + lo nuevo), para que al volver vea todo
      store.set(claveEnviado(), JSON.stringify({ nombre: r.nombre, respuestas: d.respuestas || r.respuestas, ts: Date.now() }));
      if (d.respuestas) document.querySelectorAll('#tarjetas textarea').forEach((t) => { t.value = d.respuestas[t.dataset.cat] || ''; });
      store.del(claveBorrador());
      $('avisoEditar').hidden = false;
      pintarPortada();
      store.set('trake-name', r.nombre);
      ver('ok');
      confeti();
    } catch (e) {
      err.textContent = e.message.includes('fetch') ? 'Sin conexión. Tus respuestas siguen guardadas: inténtalo otra vez.' : e.message;
    } finally {
      enviando = false;
      btn.disabled = false; btn.textContent = yaEnviado() ? 'ENVIAR LO NUEVO' : 'ENVIAR MIS VOTACIONES';
    }
  });

  $('btnEditarOk').addEventListener('click', () => { pintarFormulario(); ver('votar'); });

  // ---------- Salón de la Fama ----------
  async function cargarSalon(anio) {
    const sel = $('selEdicion');
    if (!sel.options.length) {
      sel.innerHTML = estado.publicadas.map((a) => `<option value="${a}">Premios Traketeros ${a}</option>`).join('');
      sel.addEventListener('change', () => cargarSalon(sel.value));
    }
    const a = anio || sel.value || estado.publicadas[0];
    if (!a) { $('salon').innerHTML = '<p class="pr-aviso">Todavía no se ha publicado ninguna edición.</p>'; return; }
    $('salon').innerHTML = '<p class="pr-lema">Abriendo el telón…</p>';
    try {
      const res = await fetch(`/api/premios/salon?anio=${encodeURIComponent(a)}`, { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'No disponible.');
      $('salonVideo').innerHTML = d.video ? `<h3 class="pr-h2" style="font-size:26px">🎬 La gala completa</h3><video controls preload="metadata" src="${esc(d.video)}"></video>` : '';
      $('salon').innerHTML = d.orden.map((id) => {
        const c = d.categorias.find((x) => x.id === id);
        const g = d.ganadores[id];
        if (!c || !g) return '';
        return `<article class="pr-premio">
          <div>${g.foto ? `<img class="foto" src="${esc(g.foto)}" alt="${esc(g.nombres)}" loading="lazy">` : '<div class="sinfoto">🏆</div>'}</div>
          <div>
            <small class="cat">${c.emoji} PREMIO Nº ${c.n} · ${esc(c.titulo.toUpperCase())}</small>
            <h3>${esc(g.nombres || g.titulo || '—')}</h3>
            ${g.titulo && g.nombres ? `<h4>${esc(g.titulo)}</h4>` : ''}
            ${g.descripcion ? `<p>${esc(g.descripcion)}</p>` : ''}
            ${g.frase ? `<blockquote>«${esc(g.frase.replace(/^[«"]|[»"]$/g, ''))}»</blockquote>` : ''}
            ${g.menciones ? `<small class="cat">${g.menciones} menciones</small>` : ''}
            ${g.fotos.length ? `<div class="pr-galeria">${g.fotos.map((f) => `<a href="${esc(f)}" target="_blank" rel="noopener"><img src="${esc(f)}" alt="" loading="lazy"></a>`).join('')}</div>` : ''}
            ${g.video ? `<video controls preload="metadata" src="${esc(g.video)}"></video>` : ''}
          </div>
        </article>`;
      }).join('') || '<p class="pr-aviso">Esta edición no tiene ganadores.</p>';
    } catch (e) { $('salon').innerHTML = `<p class="pr-aviso">${esc(e.message)}</p>`; }
  }

  // ---------- arranque ----------
  (async () => {
    try {
      const res = await fetch('/api/premios/estado', { cache: 'no-store' });
      estado = await res.json();
      if (!res.ok) throw new Error(estado.error || 'Error');
      pintarPortada();
      if (location.hash === '#salon' && estado.publicadas.length) ver('salon');
      else if (location.hash === '#votar' && estado.estado === 'abiertas' && estado.visible) { pintarFormulario(); ver('votar'); }
    } catch {
      $('portadaAccion').innerHTML = '<p class="pr-aviso">No se ha podido cargar la gala. Recarga la página.</p>';
    }
  })();
})();
