// ✋ STOP TRAKETERO · cliente
// Identidad: la misma de TKT365 (token del dispositivo "tkt-token" y /api/tkt365/claim).
// Tiempo real: EventSource (/api/stop/stream). Todo lo importante lo decide el servidor.
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const app = $('app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('es-ES');
  const num = (n) => nf.format(Math.round(Number(n) || 0));
  const fecha = (ts) => new Date(ts).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  const store = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* nada */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* nada */ } }
  };
  function tokenDispositivo() {
    let t = store.get('tkt-token');
    if (!/^[a-f0-9]{32}$/.test(t)) {
      const b = new Uint8Array(16);
      crypto.getRandomValues(b);
      t = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
      store.set('tkt-token', t);
    }
    return t;
  }
  const TOKEN = tokenDispositivo();

  const S = {
    info: null, yo: null, usuarios: [], salaActiva: null,
    code: null, sala: null, es: null, conectado: false,
    vista: 'menu', vistaArg: null,
    renderKey: '', borrador: {}, saveTimer: null, guardando: false,
    ruletaVista: {}, resultados: null, resVersion: -1, resTab: 0, cargandoRes: false,
    configVista: '', confetiHecho: {}
  };

  // ---------- API ----------
  async function api(url, opts = {}) {
    let res;
    try { res = await fetch(url, { cache: 'no-store', ...opts }); }
    catch { throw new Error('Sin conexión. Revisa tu Internet.'); }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(d.error || 'Algo ha fallado.'); e.data = d; e.status = res.status; throw e; }
    return d;
  }
  const post = (url, body = {}) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN, ...body }) });
  const postSala = (accion, body = {}) => post(`/api/stop/${accion}`, { code: S.code, ...body });

  function toast(msg, tipo = '') {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'stp-toast ' + tipo;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 3200);
  }
  async function accion(fn, okMsg) {
    try { const r = await fn(); if (okMsg) toast(okMsg, 'ok'); return r; }
    catch (e) { toast(e.message, 'err'); if (e.data && e.data.identidad) cargarYo().then(render); return null; }
  }

  // ---------- Helpers visuales ----------
  const catInfo = (id) => (S.info.categorias.find((c) => c.id === id) || { id, nombre: id, emoji: '❓' });
  function avatar(j, size = 44) {
    const nombre = j?.name || '?';
    let h = 0;
    for (const ch of nombre) h = (h * 31 + ch.charCodeAt(0)) % 360;
    if (j?.foto) return `<span class="stp-av" style="--s:${size}px"><img src="${esc(j.foto)}" alt="" loading="lazy"></span>`;
    return `<span class="stp-av" style="--s:${size}px;--h:${h}"><b>${esc(nombre.charAt(0).toUpperCase())}</b></span>`;
  }
  const jugador = (id) => (S.sala?.jugadores || []).find((j) => j.id === id) || { id, name: id };
  const ESTADO = {
    solo: { cls: 'oro', txt: 'Única válida' }, unica: { cls: 'verde', txt: 'Correcta y única' },
    repetida: { cls: 'azul', txt: 'Correcta y repetida' }, incorrecta: { cls: 'rojo', txt: 'Incorrecta' },
    dudosa: { cls: 'amarillo', txt: 'Dudosa' }, vacia: { cls: 'gris', txt: 'Vacía' }
  };
  const claseCelda = (c) => (ESTADO[c.estado === 'correcta' ? c.tipo : c.estado] || ESTADO.vacia).cls;
  const textoEstado = (c) => (ESTADO[c.estado === 'correcta' ? c.tipo : c.estado] || ESTADO.vacia).txt;
  function leyenda() {
    return `<div class="stp-leyenda">${['solo', 'unica', 'repetida', 'incorrecta', 'dudosa', 'vacia'].map((k) => `<span class="stp-chip-color ${ESTADO[k].cls}">${ESTADO[k].txt}</span>`).join('')}</div>`;
  }
  function cabecera(extra = '') {
    const yo = S.yo;
    return `<div class="stp-top">
      <button class="stp-logo" type="button" data-ir="menu" aria-label="Menú del STOP"><span>STOP</span> TRAKETERO</button>
      ${yo ? `<span class="stp-yo">${avatar(yo, 32)}<b>${esc(yo.name)}</b></span>` : ''}
      ${extra}
    </div>`;
  }
  function enlazarIr(root = app) {
    root.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => {
      if (S.code && b.dataset.ir === 'menu' && S.sala && S.sala.fase !== 'final') {
        // Desde una partida el logo no te saca: solo cambia de pantalla si sales
        return toast('Estás en una partida. Usa "Salir" si te quieres ir.', '');
      }
      if (b.dataset.ir === 'menu' && S.code) desconectar();
      irA(b.dataset.ir, b.dataset.arg);
    }));
  }
  function irA(vista, arg) {
    S.vista = vista; S.vistaArg = arg ?? null; S.renderKey = '';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- Identidad ----------
  async function cargarYo() {
    const d = await api(`/api/stop/yo?token=${TOKEN}`);
    S.yo = d.yo; S.usuarios = d.usuarios || []; S.salaActiva = d.salaActiva;
    return d;
  }
  function vistaIdentidad() {
    app.innerHTML = cabecera() + `<section class="stp-card stp-centro">
      <h2 class="stp-h">¿Quién eres?</h2>
      <p class="hint">Juegas con tu nombre del <b>Traketímetro</b> (el mismo de TKT365). Solo se elige una vez en este dispositivo y nadie más puede usarlo.</p>
      ${S.usuarios.length ? `<select id="selYo" class="stp-input"><option value="">Elige tu nombre…</option>${S.usuarios.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select>
      <button class="btn submit" id="btnSoy" type="button">Soy yo ✅</button>` : '<p class="stp-vacio">No queda ningún nombre libre.</p>'}
      <p class="hint">¿No sales? Apúntate en <a href="tkt365.html">TKT365</a> y vuelve.</p>
    </section>`;
    enlazarIr();
    const b = $('btnSoy');
    if (b) b.addEventListener('click', async () => {
      const id = $('selYo').value;
      if (!id) return toast('Elige tu nombre en la lista.', 'err');
      b.disabled = true;
      const r = await accion(() => post('/api/tkt365/claim', { user: id }));
      if (r) { store.set('trake-name', r.name); await cargarYo(); await arrancar(); } else b.disabled = false;
    });
  }

  // ---------- Menú ----------
  function vistaMenu() {
    app.innerHTML = cabecera() + `
    <section class="stp-hero">
      <h1 class="stp-titulo"><span>STOP</span><br>TRAKETERO</h1>
      <p class="stp-sub">El STOP de toda la vida, online y con <b>árbitro de IA</b>. Sin tiempo: la ronda acaba cuando alguien grita ✋ STOP.</p>
      ${S.info && !S.info.ia ? '<p class="stp-aviso">⚠️ El árbitro IA no está configurado en el servidor: se puede jugar, pero la corrección final no arrancará hasta que el admin ponga la clave.</p>' : ''}
    </section>
    ${S.salaActiva ? `<button class="stp-volver" id="btnVolver" type="button">🔄 Volver a tu partida <b>${esc(S.salaActiva)}</b></button>` : ''}
    <section class="stp-menu">
      <button class="stp-gordo rosa" id="btnCrear" type="button">➕ Crear partida</button>
      <form class="stp-unirse" id="formUnirse">
        <input id="inCodigo" class="stp-input stp-codigo-in" maxlength="6" placeholder="CÓDIGO" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Código de sala">
        <button class="stp-gordo azul" type="submit">🚪 Unirse</button>
      </form>
      <div class="stp-menu-grid">
        <button class="stp-tile" data-ir="ranking" type="button">🏆<span>Clasificación</span></button>
        <button class="stp-tile" data-ir="historial" type="button">📜<span>Historial</span></button>
        <button class="stp-tile" data-ir="stats" type="button">📊<span>Estadísticas</span></button>
        <button class="stp-tile" data-ir="logros" type="button">🏅<span>Logros</span></button>
        <button class="stp-tile" data-ir="reglas" type="button">📖<span>Reglas</span></button>
      </div>
    </section>`;
    enlazarIr();
    $('btnCrear').addEventListener('click', async (ev) => {
      ev.currentTarget.disabled = true;
      const r = await accion(() => post('/api/stop/crear'));
      if (r) conectar(r.code); else ev.currentTarget.disabled = false;
    });
    $('formUnirse').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const code = $('inCodigo').value.trim().toUpperCase();
      if (code.length !== 6) return toast('El código tiene 6 caracteres.', 'err');
      const r = await accion(() => post('/api/stop/unirse', { code }));
      if (r) conectar(r.code);
    });
    $('inCodigo').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    const v = $('btnVolver');
    if (v) v.addEventListener('click', async () => { const r = await accion(() => post('/api/stop/unirse', { code: S.salaActiva })); if (r) conectar(r.code); });
  }

  // ---------- Conexión en directo ----------
  function conectar(code) {
    desconectar();
    S.code = code; S.sala = null; S.renderKey = ''; S.resVersion = -1; S.resultados = null;
    const url = new URL(location.href);
    url.searchParams.set('sala', code);
    history.replaceState(null, '', url);
    const es = new EventSource(`/api/stop/stream?code=${encodeURIComponent(code)}&token=${TOKEN}`);
    S.es = es;
    es.onopen = () => { S.conectado = true; pintarConexion(); };
    es.onmessage = (e) => {
      try { S.sala = JSON.parse(e.data); } catch { return; }
      S.conectado = true;
      render();
    };
    es.addEventListener('expulsado', () => {
      desconectar();
      toast('El anfitrión te ha sacado de la sala.', 'err');
      irA('menu');
    });
    es.onerror = () => {
      S.conectado = false;
      pintarConexion();
      if (es.readyState === EventSource.CLOSED) {
        // La sala ya no existe o ya no estás en ella
        setTimeout(async () => {
          if (S.es !== es) return;
          try {
            await cargarYo();
            if (S.salaActiva === code) conectar(code);
            else { desconectar(); toast('La sala se ha cerrado.', 'err'); irA('menu'); }
          } catch { setTimeout(() => S.es === es && conectar(code), 3000); }
        }, 1500);
      }
    };
  }
  function desconectar() {
    if (S.es) { S.es.close(); S.es = null; }
    S.code = null; S.sala = null; S.conectado = false;
    const url = new URL(location.href);
    if (url.searchParams.has('sala')) { url.searchParams.delete('sala'); history.replaceState(null, '', url); }
  }
  function pintarConexion() {
    const b = $('estadoConexion');
    if (b) { b.className = 'stp-conexion ' + (S.conectado ? 'on' : 'off'); b.textContent = S.conectado ? '● En directo' : '● Reconectando…'; }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.code && S.es && S.es.readyState === EventSource.CLOSED) conectar(S.code);
  });

  // ---------- Render principal ----------
  function render() {
    if (!S.info) return;
    if (!S.yo) return vistaIdentidad();
    if (S.code) {
      if (!S.sala) { app.innerHTML = cabecera() + '<p class="stp-cargando">Entrando en la sala…</p>'; enlazarIr(); return; }
      const f = S.sala.fase;
      if (f === 'sala') return vistaSala();
      if (f === 'jugando') return vistaJuego();
      if (f === 'pausa') return vistaPausa();
      if (f === 'eleccion') return vistaEleccion();
      if (f === 'corrigiendo') return vistaCorrigiendo();
      if (f === 'resultados') return vistaResultados();
      if (f === 'final') return S.vista === 'verRespuestas' ? vistaResultados(true) : vistaFinal();
    }
    const v = S.vista;
    if (v === 'ranking') return vistaRanking();
    if (v === 'historial') return vistaHistorial();
    if (v === 'partida') return vistaPartidaHistorial(S.vistaArg);
    if (v === 'stats') return vistaStats(S.vistaArg);
    if (v === 'logros') return vistaLogros(S.vistaArg);
    if (v === 'reglas') return vistaReglas();
    return vistaMenu();
  }
  const barraSala = () => `<span class="stp-conexion ${S.conectado ? 'on' : 'off'}" id="estadoConexion">${S.conectado ? '● En directo' : '● Reconectando…'}</span>`;

  // ---------- SALA DE ESPERA ----------
  function vistaSala() {
    const s = S.sala;
    const key = 'sala|' + s.code;
    if (S.renderKey !== key) {
      S.renderKey = key; S.configVista = '';
      const link = `${location.origin}/stop.html?sala=${s.code}`;
      app.innerHTML = cabecera(barraSala()) + `
      <section class="stp-sala">
        <div class="stp-card stp-codigo-card">
          <small>CÓDIGO DE LA SALA</small>
          <div class="stp-codigo">${esc(s.code)}</div>
          <div class="stp-qr" id="qr" aria-label="Código QR para unirse"></div>
          <div class="stp-fila">
            <button class="btn" id="btnCopiar" type="button">🔗 Copiar enlace</button>
            ${navigator.share ? '<button class="btn" id="btnCompartir" type="button">📤 Invitar</button>' : ''}
          </div>
          <small class="stp-link">${esc(link)}</small>
        </div>
        <div class="stp-card">
          <h2 class="stp-h">Jugadores <span id="cuentaJug"></span></h2>
          <ul class="stp-jugadores" id="listaJug"></ul>
        </div>
        <div class="stp-card" id="cajaConfig"></div>
        <div class="stp-acciones" id="accionesSala"></div>
      </section>`;
      enlazarIr();
      pintarQR(link);
      $('btnCopiar').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(link); toast('Enlace copiado 📋', 'ok'); } catch { prompt('Copia el enlace:', link); }
      });
      const c = $('btnCompartir');
      if (c) c.addEventListener('click', () => navigator.share({ title: 'STOP Traketero', text: `¡Únete a mi STOP! Código ${s.code}`, url: link }).catch(() => {}));
    }
    pintarJugadoresSala();
    pintarConfig();
    pintarAccionesSala();
  }
  function pintarQR(link) {
    const box = $('qr');
    const intento = (n) => {
      if (window.qrcode) {
        const q = window.qrcode(0, 'M');
        q.addData(link); q.make();
        box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      } else if (n < 20) setTimeout(() => intento(n + 1), 250);
      else box.innerHTML = '<small>(QR no disponible: usa el enlace)</small>';
    };
    intento(0);
  }
  function pintarJugadoresSala() {
    const s = S.sala;
    $('cuentaJug').textContent = `(${s.jugadores.length}/${s.maxJugadores})`;
    $('listaJug').innerHTML = s.jugadores.map((j) => `<li class="${j.online ? '' : 'offline'}">
      ${avatar(j)}<span class="stp-jn"><b>${esc(j.name)}</b>${j.id === s.host ? ' 👑' : ''}<small>${j.online ? '🟢 conectado' : '⚪ desconectado'}</small></span>
      <span class="stp-listo ${j.listo || j.id === s.host ? 'si' : ''}">${j.id === s.host ? 'Anfitrión' : (j.listo ? '✅ Listo' : '⏳ Esperando')}</span>
      ${s.esHost && j.id !== s.yo ? `<button class="stp-mini rojo" data-echar="${esc(j.id)}" type="button" aria-label="Echar a ${esc(j.name)}">✕</button>` : ''}
    </li>`).join('');
    $('listaJug').querySelectorAll('[data-echar]').forEach((b) => b.addEventListener('click', () => {
      const j = jugador(b.dataset.echar);
      if (confirm(`¿Echar a ${j.name} de la sala?`)) accion(() => postSala('expulsar', { jugador: b.dataset.echar }));
    }));
  }
  function pintarAccionesSala() {
    const s = S.sala;
    const yo = s.jugadores.find((j) => j.id === s.yo);
    const act = s.jugadores.filter((j) => !j.fuera);
    const faltan = act.filter((j) => !j.listo && j.id !== s.host);
    const puede = act.length >= s.minJugadores && !faltan.length;
    $('accionesSala').innerHTML = (s.esHost
      ? `<button class="stp-gordo rosa" id="btnEmpezar" type="button" ${puede ? '' : 'disabled'}>🚀 ¡Empezar partida!</button>
         <small class="stp-nota">${act.length < s.minJugadores ? `Hacen falta al menos ${s.minJugadores} jugadores.` : faltan.length ? `Esperando a: ${faltan.map((j) => esc(j.name)).join(', ')}` : '¡Todo el mundo listo!'}</small>`
      : `<button class="stp-gordo ${yo?.listo ? 'gris' : 'verde'}" id="btnListo" type="button">${yo?.listo ? '⏸️ No estoy listo' : '✅ ¡Estoy listo!'}</button>
         <small class="stp-nota">La partida la empieza el anfitrión 👑 cuando estéis todos listos.</small>`) +
      `<button class="btn ghost" id="btnSalir" type="button">🚪 Salir de la sala</button>`;
    const e = $('btnEmpezar');
    if (e) e.addEventListener('click', () => accion(() => postSala('empezar')));
    const l = $('btnListo');
    if (l) l.addEventListener('click', () => accion(() => postSala('listo', { listo: !yo?.listo })));
    $('btnSalir').addEventListener('click', salirSala);
  }
  async function salirSala() {
    const enJuego = S.sala && S.sala.fase !== 'sala' && S.sala.fase !== 'final';
    if (!confirm(enJuego ? '¿Seguro que te vas de la partida? Tus respuestas se quedan guardadas y puedes volver con el código.' : '¿Salir de la sala?')) return;
    await accion(() => postSala('salir'));
    desconectar();
    await cargarYo().catch(() => {});
    irA('menu');
  }

  // ---- Configuración (el anfitrión la cambia, el resto la ve) ----
  function pintarConfig() {
    const s = S.sala;
    const caja = $('cajaConfig');
    const firma = JSON.stringify(s.config) + s.esHost;
    if (S.configVista === firma) return;
    if (s.esHost && caja.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'number') return; // no pisar lo que escribe
    S.configVista = firma;
    const c = s.config;
    const I = S.info;
    const dis = s.esHost ? '' : 'disabled';
    caja.innerHTML = `<h2 class="stp-h">⚙️ Configuración ${s.esHost ? '' : '<small>(la elige el anfitrión)</small>'}</h2>
      <div class="stp-cfg">
        <div class="stp-cfg-bloque"><h3>Rondas</h3>
          <div class="stp-chips">${[3, 5, 10, 15, 20].map((n) => `<button type="button" class="stp-chip ${c.rondas === n ? 'on' : ''}" data-rondas="${n}" ${dis}>${n}</button>`).join('')}
          <label class="stp-num">Otro: <input type="number" min="1" max="30" id="cfgRondas" value="${c.rondas}" ${dis} inputmode="numeric"></label></div>
        </div>
        <div class="stp-cfg-bloque"><h3>Categorías <small>${c.categorias.length} elegidas · ${c.porRonda} por ronda</small></h3>
          ${s.esHost ? `<div class="stp-fila">
            <button type="button" class="stp-mini" id="catTodas">Todas</button>
            <button type="button" class="stp-mini" id="catAzar">🎲 Al azar</button>
            <button type="button" class="stp-mini" id="catNinguna">Quitar todas</button></div>` : ''}
          <div class="stp-cats">${I.categorias.map((k) => `<button type="button" class="stp-cat ${c.categorias.includes(k.id) ? 'on' : ''}" data-cat="${k.id}" ${dis}>${k.emoji} ${esc(k.nombre)}</button>`).join('')}</div>
          <label class="stp-rango">Categorías por ronda: <b id="porRondaVal">${c.porRonda}</b>
            <input type="range" min="1" max="${c.categorias.length}" value="${c.porRonda}" id="cfgPorRonda" ${dis}></label>
          <div class="stp-chips">
            <button type="button" class="stp-chip ${c.modoCategorias === 'fijas' ? 'on' : ''}" data-modo="fijas" ${dis}>📌 Las mismas toda la partida</button>
            <button type="button" class="stp-chip ${c.modoCategorias === 'aleatorias' ? 'on' : ''}" data-modo="aleatorias" ${dis}>🔀 Cambian cada ronda</button>
          </div>
        </div>
        <div class="stp-cfg-bloque"><h3>Letras <small>${c.letras.length} posibles</small></h3>
          ${s.esHost ? `<div class="stp-fila">
            <button type="button" class="stp-mini" id="letTodas">Todas</button>
            <button type="button" class="stp-mini" id="letFaciles">Quitar difíciles (${I.dificiles.join(' ')})</button>
            <button type="button" class="stp-mini" id="letEnie">${c.letras.includes('Ñ') ? 'Quitar la Ñ' : 'Poner la Ñ'}</button></div>` : ''}
          <div class="stp-letras">${I.letras.map((l) => `<button type="button" class="stp-letra ${c.letras.includes(l) ? 'on' : ''}" data-letra="${l}" ${dis}>${l}</button>`).join('')}</div>
        </div>
        <div class="stp-cfg-bloque"><h3>Puntuación</h3>
          <div class="stp-puntos">
            <label><span class="stp-chip-color oro">Única válida</span><input type="number" min="0" max="1000" data-pts="unico" value="${c.puntos.unico}" ${dis}></label>
            <label><span class="stp-chip-color verde">Nadie más la tiene</span><input type="number" min="0" max="1000" data-pts="nuevo" value="${c.puntos.nuevo}" ${dis}></label>
            <label><span class="stp-chip-color azul">Repetida</span><input type="number" min="0" max="1000" data-pts="repetida" value="${c.puntos.repetida}" ${dis}></label>
          </div>
          <small class="stp-nota">Incorrecta, inventada, vacía o con otra letra: 0 puntos. Pulsar STOP no da puntos.</small>
        </div>
        <div class="stp-cfg-bloque"><h3>Reglas</h3>
          <label class="stp-switch"><input type="checkbox" id="cfgVacias" ${c.stopConVacias ? 'checked' : ''} ${dis}><span></span>Permitir pulsar STOP con categorías vacías</label>
          <p class="stp-nota">Reclamaciones: se resuelven con…</p>
          <label class="stp-switch"><input type="checkbox" data-res="ia" ${c.resolucion.ia ? 'checked' : ''} ${dis}><span></span>🤖 Segunda revisión de la IA (+ Wikipedia)</label>
          <label class="stp-switch"><input type="checkbox" data-res="votacion" ${c.resolucion.votacion ? 'checked' : ''} ${dis}><span></span>🗳️ Votación entre los jugadores</label>
          <label class="stp-switch"><input type="checkbox" data-res="anfitrion" ${c.resolucion.anfitrion ? 'checked' : ''} ${dis}><span></span>👑 El anfitrión puede decidir a mano</label>
        </div>
      </div>`;
    if (!s.esHost) return;
    const enviar = (cambio) => {
      Object.assign(S.sala.config, cambio);
      clearTimeout(pintarConfig.t);
      pintarConfig.t = setTimeout(() => accion(() => postSala('config', { config: S.sala.config })), 250);
    };
    caja.querySelectorAll('[data-rondas]').forEach((b) => b.addEventListener('click', () => enviar({ rondas: Number(b.dataset.rondas) })));
    $('cfgRondas').addEventListener('change', (e) => enviar({ rondas: Math.max(1, Math.min(30, Number(e.target.value) || 1)) }));
    caja.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
      const set = new Set(c.categorias);
      if (set.has(b.dataset.cat)) { if (set.size === 1) return toast('Tiene que haber al menos una categoría.', 'err'); set.delete(b.dataset.cat); } else set.add(b.dataset.cat);
      const cats = I.categorias.map((k) => k.id).filter((k) => set.has(k));
      enviar({ categorias: cats, porRonda: Math.min(c.porRonda, cats.length) || 1 });
    }));
    $('catTodas').addEventListener('click', () => enviar({ categorias: I.categorias.map((k) => k.id) }));
    $('catNinguna').addEventListener('click', () => enviar({ categorias: [I.categorias[0].id], porRonda: 1 }));
    $('catAzar').addEventListener('click', () => {
      const n = Number(prompt('¿Cuántas categorías al azar?', String(Math.min(12, I.categorias.length))));
      if (!n) return;
      const az = I.categorias.map((k) => k.id).sort(() => Math.random() - 0.5).slice(0, Math.max(1, Math.min(25, n)));
      enviar({ categorias: I.categorias.map((k) => k.id).filter((k) => az.includes(k)), porRonda: az.length });
    });
    const pr = $('cfgPorRonda');
    pr.addEventListener('input', () => { $('porRondaVal').textContent = pr.value; });
    pr.addEventListener('change', () => enviar({ porRonda: Number(pr.value) }));
    caja.querySelectorAll('[data-modo]').forEach((b) => b.addEventListener('click', () => enviar({ modoCategorias: b.dataset.modo })));
    caja.querySelectorAll('[data-letra]').forEach((b) => b.addEventListener('click', () => {
      const set = new Set(c.letras);
      if (set.has(b.dataset.letra)) { if (set.size === 1) return toast('Deja al menos una letra.', 'err'); set.delete(b.dataset.letra); } else set.add(b.dataset.letra);
      enviar({ letras: I.letras.filter((l) => set.has(l)) });
    }));
    $('letTodas').addEventListener('click', () => enviar({ letras: I.letras.slice() }));
    $('letFaciles').addEventListener('click', () => enviar({ letras: c.letras.filter((l) => !I.dificiles.includes(l)).length ? c.letras.filter((l) => !I.dificiles.includes(l)) : I.letras.filter((l) => !I.dificiles.includes(l)) }));
    $('letEnie').addEventListener('click', () => enviar({ letras: c.letras.includes('Ñ') ? c.letras.filter((l) => l !== 'Ñ') : I.letras.filter((l) => l === 'Ñ' || c.letras.includes(l)) }));
    caja.querySelectorAll('[data-pts]').forEach((inp) => inp.addEventListener('change', () => enviar({ puntos: { ...c.puntos, [inp.dataset.pts]: Math.max(0, Number(inp.value) || 0) } })));
    $('cfgVacias').addEventListener('change', (e) => enviar({ stopConVacias: e.target.checked }));
    caja.querySelectorAll('[data-res]').forEach((inp) => inp.addEventListener('change', () => enviar({ resolucion: { ...c.resolucion, [inp.dataset.res]: inp.checked } })));
  }

  // ---------- JUEGO ----------
  const draftKey = (n) => `stop-borrador-${S.code}-${n}`;
  function vistaJuego() {
    const s = S.sala, r = s.ronda;
    const key = `juego|${s.code}|${r.n}`;
    if (S.renderKey !== key) {
      S.renderKey = key;
      // Borrador: lo del servidor + lo local (por si se recargó a mitad de escribir)
      let local = {};
      try { local = JSON.parse(store.get(draftKey(r.n)) || '{}'); } catch { /* nada */ }
      S.borrador = { ...r.mias };
      for (const [k, v] of Object.entries(local)) if (v && !S.borrador[k]) S.borrador[k] = v;
      const leer = !r.participo;
      app.innerHTML = cabecera(barraSala()) + `
      <section class="stp-juego">
        <div class="stp-juego-top">
          <div class="stp-letra-grande" id="letraGrande" aria-label="Letra ${esc(r.letra)}">${esc(r.letra)}</div>
          <div class="stp-ronda-info"><b>Ronda ${r.n} de ${s.totalRondas}</b>
            <span id="guardado" class="stp-guardado">${leer ? '👀 Mirando' : '💾 Guardado automático'}</span></div>
        </div>
        <div class="stp-progreso-jug" id="progJug"></div>
        ${leer ? '<p class="stp-aviso">Has entrado con la ronda empezada: esta la ves desde fuera, juegas la siguiente.</p>' : ''}
        <form class="stp-form" id="formResp" autocomplete="off" onsubmit="return false">
          ${r.cats.map((c, i) => { const k = catInfo(c); return `<label class="stp-campo">
            <span>${k.emoji} ${esc(k.nombre)}</span>
            <input type="text" data-cat="${c}" value="${esc(S.borrador[c] || '')}" maxlength="${['isla', 'excusa'].includes(c) ? 120 : 60}"
              autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="${i === r.cats.length - 1 ? 'done' : 'next'}"
              inputmode="text" data-lpignore="true" data-1p-ignore placeholder="${esc(r.letra)}…" ${leer ? 'disabled' : ''}>
          </label>`; }).join('')}
        </form>
        <div class="stp-votar" id="cajaVotar"></div>
        <div class="stp-stop-dock" id="stopDock">
          <button class="stp-stop" id="btnStop" type="button" ${leer ? 'disabled' : ''}>✋ STOP</button>
          <small id="stopNota"></small>
        </div>
      </section>`;
      enlazarIr();
      const inputs = [...app.querySelectorAll('#formResp input')];
      inputs.forEach((inp, i) => {
        inp.addEventListener('input', () => { S.borrador[inp.dataset.cat] = inp.value; store.set(draftKey(r.n), JSON.stringify(S.borrador)); programarGuardado(); pintarStop(); });
        inp.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const sig = inputs[i + 1];
          if (sig) { sig.focus(); sig.scrollIntoView({ block: 'center', behavior: 'smooth' }); } else inp.blur();
        });
      });
      $('btnStop').addEventListener('click', pulsarStop);
      // Ruleta: solo la primera vez que ves esta ronda (y si acaba de empezar)
      const rk = `${s.code}|${r.n}`;
      if (!S.ruletaVista[rk] && Date.now() - r.inicio < 25000) { S.ruletaVista[rk] = true; ruleta(r.letra, inputs); }
      else S.ruletaVista[rk] = true;
    }
    pintarProgresoJugadores();
    pintarStop();
    pintarVotar();
  }
  function ruleta(letra, inputs) {
    const ov = document.createElement('div');
    ov.className = 'stp-ruleta';
    ov.innerHTML = '<div class="stp-ruleta-caja"><small>LA LETRA ES…</small><div class="stp-ruleta-letra" id="rl">?</div></div>';
    document.body.appendChild(ov);
    inputs.forEach((i) => { i.dataset.prev = i.disabled ? '1' : ''; i.disabled = true; });
    const letras = S.info.letras;
    let paso = 0;
    const total = 26;
    const tick = () => {
      const el = ov.querySelector('#rl');
      paso++;
      if (paso >= total) {
        el.textContent = letra;
        el.classList.add('final');
        if (navigator.vibrate) navigator.vibrate(80);
        setTimeout(() => {
          ov.classList.add('fuera');
          setTimeout(() => ov.remove(), 350);
          inputs.forEach((i) => { if (!i.dataset.prev) i.disabled = false; });
          if (inputs[0] && !inputs[0].disabled && matchMedia('(pointer:fine)').matches) inputs[0].focus();
        }, 900);
        return;
      }
      el.textContent = letras[Math.floor(Math.random() * letras.length)];
      setTimeout(tick, 40 + paso * paso * 0.45);
    };
    tick();
  }
  function programarGuardado() {
    const g = $('guardado');
    if (g) { g.textContent = '✏️ Guardando…'; g.className = 'stp-guardado pend'; }
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(guardarYa, 400);
  }
  async function guardarYa() {
    const s = S.sala;
    if (!s || s.fase !== 'jugando') return;
    const n = s.ronda.n;
    try {
      await postSala('respuestas', { ronda: n, respuestas: S.borrador });
      const g = $('guardado');
      if (g && S.sala?.ronda?.n === n) { g.textContent = '✅ Guardado'; g.className = 'stp-guardado ok'; }
    } catch (e) {
      const g = $('guardado');
      if (g && !(e.data && e.data.cerrada)) { g.textContent = '⚠️ Sin guardar (reintentando)'; g.className = 'stp-guardado err'; clearTimeout(S.saveTimer); S.saveTimer = setTimeout(guardarYa, 2000); }
    }
  }
  function rellenas() { return S.sala.ronda.cats.filter((c) => String(S.borrador[c] || '').trim()).length; }
  function pintarStop() {
    const s = S.sala, r = s.ronda, b = $('btnStop');
    if (!b || !r.participo) return;
    const n = rellenas(), tot = r.cats.length;
    const ok = n === tot || s.config.stopConVacias;
    b.disabled = !ok;
    $('stopNota').textContent = n === tot ? '¡Todo relleno! Dale cuando quieras.' : (s.config.stopConVacias ? `${n}/${tot} rellenas (se permite STOP con vacías)` : `${n}/${tot} · rellena todas para poder pulsar STOP`);
  }
  async function pulsarStop() {
    const b = $('btnStop');
    b.disabled = true;
    clearTimeout(S.saveTimer);
    const r = await accion(() => postSala('stop', { ronda: S.sala.ronda.n, respuestas: S.borrador }));
    if (!r) pintarStop(); else store.del(draftKey(S.sala?.ronda?.n));
  }
  function pintarProgresoJugadores() {
    const s = S.sala, r = s.ronda;
    $('progJug').innerHTML = s.jugadores.filter((j) => r.progreso[j.id] !== undefined).map((j) => {
      const p = j.id === s.yo ? rellenas() : r.progreso[j.id];
      const pct = Math.round((p / r.cats.length) * 100);
      return `<div class="stp-pj ${j.online ? '' : 'offline'} ${j.fuera ? 'fuera' : ''}" title="${esc(j.name)}">
        ${avatar(j, 36)}<span>${esc(j.name)}${j.id === s.host ? ' 👑' : ''}</span>
        <i style="--p:${pct}%"></i><b>${p}/${r.cats.length}</b></div>`;
    }).join('');
  }
  function pintarVotar() {
    const s = S.sala, r = s.ronda;
    $('cajaVotar').innerHTML = `<button class="stp-mini ${r.yoVoto ? 'on' : ''}" id="btnVotar" type="button">🗳️ ${r.yoVoto ? 'Quitar mi voto' : '¿Atascados? Votar cerrar la ronda'}</button>
      <small>${r.votosCerrar}/${r.votosNecesarios} votos para cerrarla</small>`;
    $('btnVotar').addEventListener('click', () => accion(() => postSala('votar-cierre', { voto: !r.yoVoto })));
  }

  // ---------- PAUSA ENTRE RONDAS ----------
  function vistaPausa() {
    const s = S.sala, r = s.ronda;
    store.del(draftKey(r.n));
    S.renderKey = 'pausa|' + r.n;
    const hostOn = s.jugadores.find((j) => j.id === s.host)?.online;
    app.innerHTML = cabecera(barraSala()) + `
    <section class="stp-card stp-centro stp-pausa">
      <div class="stp-stop-sello">✋ STOP</div>
      <h2 class="stp-h">${r.porVoto ? 'Ronda cerrada por votación 🗳️' : `¡STOP de <b>${esc(r.stopPor?.name || '¿?')}</b>!`}</h2>
      <p class="hint">Respuestas bloqueadas y guardadas. Nadie sabe todavía quién va ganando… 🤫</p>
      <div class="stp-progreso-partida">${Array.from({ length: s.totalRondas }, (_, i) => `<span class="${i < s.rondasJugadas ? 'hecha' : ''}">${i < s.rondasJugadas ? '✔' : i + 1}</span>`).join('')}</div>
      <p><b>${s.rondasJugadas} de ${s.totalRondas}</b> rondas jugadas</p>
      ${s.esHost || !hostOn ? '<button class="stp-gordo rosa" id="btnSig" type="button">🎰 ¡Siguiente ronda!</button>' : '<p class="stp-nota">Esperando a que el anfitrión 👑 lance la siguiente ronda…</p>'}
      <button class="btn ghost" id="btnSalir" type="button">🚪 Salir</button>
    </section>`;
    enlazarIr();
    const b = $('btnSig');
    if (b) b.addEventListener('click', () => { b.disabled = true; accion(() => postSala('siguiente')).then((x) => { if (!x) b.disabled = false; }); });
    $('btnSalir').addEventListener('click', salirSala);
  }

  // ---------- ¿QUIÉN CORRIGE? ----------
  function vistaEleccion() {
    const s = S.sala;
    S.renderKey = 'eleccion';
    const manda = s.esHost || !s.jugadores.find((j) => j.id === s.host)?.online;
    app.innerHTML = cabecera(barraSala()) + `
    <section class="stp-card stp-centro stp-eleccion">
      <div class="stp-stop-sello">🏁 FIN</div>
      <h2 class="stp-h">¡Partida terminada! ¿Quién corrige?</h2>
      <p class="hint">${s.totalRondas} rondas jugadas. Las respuestas siguen ocultas hasta que se corrija.</p>
      <div class="stp-opciones">
        <div class="stp-opcion">
          <span>🤖</span><b>Que corrija la IA</b>
          <small>El árbitro revisa todo: si existe, si es de la categoría, faltas leves, inventadas y repetidas. Luego podéis reclamar.</small>
          ${manda ? `<button class="stp-gordo rosa" data-modo="ia" type="button" ${s.ia ? '' : 'disabled'}>🤖 Corrige la IA</button>` : ''}
          ${s.ia ? '' : '<small class="stp-nota">La IA no está configurada en el servidor.</small>'}
        </div>
        <div class="stp-opcion">
          <span>🙋</span><b>Corregimos nosotros</b>
          <small>Al instante. Las vacías y las que no empiezan por la letra se quitan solas. Lo demás vale salvo que alguien lo reclame y la mayoría vote que no.</small>
          ${manda ? '<button class="stp-gordo azul" data-modo="manual" type="button">🙋 Corregimos nosotros</button>' : ''}
        </div>
      </div>
      ${manda ? '' : '<p class="stp-nota">El anfitrión 👑 está eligiendo…</p>'}
    </section>`;
    enlazarIr();
    app.querySelectorAll('[data-modo]').forEach((b) => b.addEventListener('click', () => {
      app.querySelectorAll('[data-modo]').forEach((x) => { x.disabled = true; });
      accion(() => postSala('modo-correccion', { modo: b.dataset.modo })).then((r) => { if (!r) render(); });
    }));
  }

  // ---------- CORRECCIÓN ----------
  function vistaCorrigiendo() {
    const s = S.sala, c = s.correccion || { total: 0, hechas: 0 };
    const pct = c.total ? Math.round((c.hechas / c.total) * 100) : 0;
    if (S.renderKey !== 'corr') {
      S.renderKey = 'corr';
      app.innerHTML = cabecera(barraSala()) + `<section class="stp-card stp-centro stp-corr">
        <div class="stp-arbitro" aria-hidden="true">🧑‍⚖️<span>🔍</span></div>
        <h2 class="stp-corr-t">EL ÁRBITRO IA ESTÁ CORRIGIENDO VUESTRAS RESPUESTAS</h2>
        <div id="corrCuerpo"></div>
      </section>`;
      enlazarIr();
    }
    $('corrCuerpo').innerHTML = `
      <div class="stp-barra"><i style="width:${pct}%"></i><b>${pct}%</b></div>
      <p class="stp-paso">${esc(c.paso || '')}</p>
      <div class="stp-corr-stats">
        <div><b>${num(c.hechas)}</b><small>palabras analizadas</small></div>
        <div><b>${num(c.pendientes)}</b><small>pendientes</small></div>
        <div><b>${c.categoriasHechas || 0}/${c.totalCategorias || 0}</b><small>categorías</small></div>
        <div><b>${c.rondasHechas || 0}/${c.totalRondas || 0}</b><small>rondas</small></div>
      </div>
      <small class="stp-nota">♻️ ${num(c.deCache)} ya conocidas · 🤖 ${num(c.llamadasIA)} consultas a la IA</small>
      ${c.estado === 'error' ? `<div class="stp-error"><b>El árbitro se ha atascado 😵</b><p>${esc(c.error || '')}</p><p>No se ha perdido nada: las respuestas y lo ya corregido siguen guardados.</p>
        <button class="stp-gordo rosa" id="btnReintentar" type="button">🔁 Reintentar corrección</button>
        ${s.esHost || !s.jugadores.find((j) => j.id === s.host)?.online ? '<button class="stp-gordo azul" id="btnManual" type="button">🙋 Mejor corregimos nosotros</button>' : ''}</div>` : ''}`;
    const b = $('btnReintentar');
    if (b) b.addEventListener('click', () => { b.disabled = true; accion(() => postSala('reintentar')); });
    const m = $('btnManual');
    if (m) m.addEventListener('click', () => { if (confirm('¿Corregís vosotros? Se descarta lo que haya hecho la IA.')) { m.disabled = true; accion(() => postSala('modo-correccion', { modo: 'manual' })); } });
  }

  // ---------- RESULTADOS + RECLAMACIONES ----------
  async function cargarResultados() {
    if (S.cargandoRes) return;
    S.cargandoRes = true;
    try {
      const d = await api(`/api/stop/resultados?code=${S.code}&token=${TOKEN}`);
      S.resultados = d; S.resVersion = d.version;
    } catch (e) { toast(e.message, 'err'); }
    finally { S.cargandoRes = false; }
    render();
  }
  function vistaResultados(soloLectura = false) {
    const s = S.sala;
    if (S.resVersion !== s.resultadosVersion || !S.resultados) {
      if (!S.resultados) { app.innerHTML = cabecera(barraSala()) + '<p class="stp-cargando">Destapando respuestas…</p>'; enlazarIr(); }
      cargarResultados();
      if (!S.resultados) return;
    }
    const R = S.resultados;
    const scrollY = window.scrollY;
    S.renderKey = 'res';
    const pend = [];
    for (const r of R.rondas) for (const c of r.cats) for (const p of r.participantes) {
      const x = r.celdas[c][p];
      if (x.reclamacion && ['revisando', 'votacion', 'anfitrion'].includes(x.reclamacion.estado)) pend.push({ r, c, p, x });
    }
    app.innerHTML = cabecera(barraSala()) + `
    <section class="stp-res">
      <h2 class="section-title">Resultados <span>ronda a ronda</span></h2>
      <p class="hint">${soloLectura ? 'Partida cerrada.' : (s.modoCorreccion === 'manual'
        ? '🙋 <b>Corregís vosotros:</b> todo vale salvo las vacías y las que no empiezan por la letra. ¿Alguna no debería valer? Tócala y pide que se vote. El ganador se desvela cuando no quede nada pendiente.'
        : 'El ganador se desvela cuando no quede ninguna reclamación pendiente. Toca una respuesta para ver la explicación o reclamar.')}</p>
      ${leyenda()}
      ${pend.length ? `<div class="stp-card stp-pend"><h3>⚖️ Pendientes (${pend.length})</h3>${pend.map(pendienteHTML).join('')}</div>` : ''}
      <div class="stp-tabs" role="tablist">${R.rondas.map((r, i) => `<button type="button" class="tab ${i === S.resTab ? 'active' : ''}" data-tab="${i}">R${r.n} · <b>${esc(r.letra)}</b></button>`).join('')}</div>
      <div id="tablaRes">${tablaRonda(R, R.rondas[S.resTab] || R.rondas[0], true)}</div>
      <div class="stp-acciones">
        ${soloLectura ? '<button class="stp-gordo rosa" id="btnVolverPodio" type="button">🏆 Volver al podio</button>'
          : (s.esHost || !s.jugadores.find((j) => j.id === s.host)?.online
            ? `<button class="stp-gordo rosa" id="btnFinal" type="button" ${pend.length ? 'disabled' : ''}>🏆 Destapar el podio</button>
               <small class="stp-nota">${pend.length ? 'Primero hay que resolver las reclamaciones.' : '¿Todo el mundo conforme? ¡Al podio!'}</small>`
            : '<p class="stp-nota">Cuando no queden reclamaciones, el anfitrión 👑 destapará el podio.</p>')}
      </div>
    </section>`;
    enlazarIr();
    window.scrollTo(0, scrollY);
    app.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { S.resTab = Number(b.dataset.tab); render(); }));
    enlazarCeldas(R, soloLectura);
    app.querySelectorAll('[data-votar]').forEach((b) => b.addEventListener('click', () => accion(() => postSala('votar', { id: b.dataset.votar, voto: b.dataset.v === '1' }))));
    app.querySelectorAll('[data-resolver]').forEach((b) => b.addEventListener('click', () => accion(() => postSala('resolver', { id: b.dataset.resolver, valida: b.dataset.v === '1' }))));
    const f = $('btnFinal');
    if (f) f.addEventListener('click', () => { f.disabled = true; accion(() => postSala('finalizar')).then((x) => { if (!x) f.disabled = false; }); });
    const vp = $('btnVolverPodio');
    if (vp) vp.addEventListener('click', () => { S.vista = 'menu'; render(); });
  }
  function pendienteHTML({ r, c, p, x }) {
    const s = S.sala, rec = x.reclamacion;
    const j = jugador(p);
    const quiere = rec.objetivo === 'correcta' ? 'que valga' : 'que NO valga';
    let cuerpo = '';
    if (rec.estado === 'revisando') cuerpo = '<span class="stp-nota">🤖 La IA lo está revisando otra vez…</span>';
    else if (rec.estado === 'votacion') {
      const yoVoto = rec.votos[s.yo];
      cuerpo = p === s.yo ? `<span class="stp-nota">Votan los demás (${rec.si} sí · ${rec.no} no de ${rec.votantes})</span>`
        : `<span class="stp-nota">¿${rec.objetivo === 'correcta' ? 'Vale' : 'Debe valer'}? ${rec.si} sí · ${rec.no} no de ${rec.votantes}</span>
           <button class="stp-mini verde ${yoVoto === true ? 'on' : ''}" data-votar="${esc(x.id)}" data-v="1" type="button">✅ ${rec.objetivo === 'correcta' ? 'Vale' : 'Sí, quitársela'}</button>
           <button class="stp-mini rojo ${yoVoto === false ? 'on' : ''}" data-votar="${esc(x.id)}" data-v="0" type="button">❌ ${rec.objetivo === 'correcta' ? 'No vale' : 'No, que se quede'}</button>`;
    } else cuerpo = '<span class="stp-nota">👑 Decide el anfitrión</span>';
    if (s.esHost && R_res().resolucion?.anfitrion) cuerpo += ` <button class="stp-mini" data-resolver="${esc(x.id)}" data-v="1" type="button">👑 Vale</button><button class="stp-mini" data-resolver="${esc(x.id)}" data-v="0" type="button">👑 No vale</button>`;
    return `<div class="stp-pend-item">
      ${avatar(j, 30)}<div><b>${esc(x.texto)}</b> <small>· ${catInfo(c).emoji} ${esc(catInfo(c).nombre)} · R${r.n} (${esc(r.letra)}) · ${esc(j.name)}</small>
      <p class="stp-nota">${rec.auto ? '🟡 El árbitro no ha podido verificarla.' : `${esc(rec.por || '')} pide ${quiere}${rec.motivo ? `: «${esc(rec.motivo)}»` : ''}`}${rec.ia?.explicacion ? ` · IA: ${esc(rec.ia.explicacion)}` : ''}</p>
      <div class="stp-fila">${cuerpo}</div></div></div>`;
  }
  const R_res = () => S.resultados || {};
  // Tabla de una ronda: en ordenador columnas por jugador; en móvil, tarjetas por categoría
  function tablaRonda(R, r, clic) {
    if (!r) return '<p class="stp-vacio">Sin rondas.</p>';
    const jug = r.participantes.map((p) => R.jugadores.find((j) => j.id === p) || { id: p, name: p });
    const celda = (c, p) => {
      const x = r.celdas[c][p];
      const rec = x.reclamacion && ['revisando', 'votacion', 'anfitrion'].includes(x.reclamacion.estado) ? ' ⚖️' : '';
      return `<button type="button" class="stp-celda ${claseCelda(x)}" ${clic && x.id ? `data-celda="${esc(x.id)}"` : 'disabled'} title="${esc(x.explicacion)}">
        <span>${x.texto ? esc(x.texto) : '—'}${rec}</span><b>${x.puntos}</b></button>`;
    };
    return `<p class="stp-nota">${r.porVoto ? '🗳️ Cerrada por votación' : `✋ STOP de ${esc(r.stopPor || '¿?')}`}</p>
    <div class="stp-tabla-wrap"><table class="stp-tabla">
      <thead><tr><th>Categoría</th>${jug.map((j) => `<th>${avatar(j, 28)}<span>${esc(j.name)}</span></th>`).join('')}</tr></thead>
      <tbody>${r.cats.map((c) => `<tr><th>${catInfo(c).emoji} ${esc(catInfo(c).nombre)}</th>${jug.map((j) => `<td>${celda(c, j.id)}</td>`).join('')}</tr>`).join('')}
</tbody>
    </table></div>
    <div class="stp-tarjetas">${r.cats.map((c) => `<div class="stp-tarjeta"><h4>${catInfo(c).emoji} ${esc(catInfo(c).nombre)}</h4>
      ${jug.map((j) => `<div class="stp-tarjeta-fila">${avatar(j, 26)}<small>${esc(j.name)}</small>${celda(c, j.id)}</div>`).join('')}</div>`).join('')}</div>`;
  }
  function enlazarCeldas(R, soloLectura) {
    app.querySelectorAll('[data-celda]').forEach((b) => b.addEventListener('click', () => abrirCelda(R, b.dataset.celda, soloLectura)));
  }
  function abrirCelda(R, id, soloLectura) {
    const [rn, c, p] = id.split('|');
    const r = R.rondas.find((x) => x.n === Number(rn));
    const x = r.celdas[c][p];
    const j = R.jugadores.find((y) => y.id === p) || { name: p };
    const rec = x.reclamacion;
    const recAbierta = rec && ['revisando', 'votacion', 'anfitrion'].includes(rec.estado);
    const puede = !soloLectura && S.sala.fase === 'resultados' && x.estado !== 'vacia' && !x.letraFallo && !recAbierta && !(rec && !rec.auto && ['aceptada', 'rechazada'].includes(rec.estado));
    const FUENTE = { manual: 'Corrección entre jugadores', reglas: 'Reglas del juego', cache: 'Árbitro IA (veredicto ya conocido)', ia: 'Árbitro IA', 'ia+wikipedia': 'Árbitro IA + Wikipedia' };
    abrirModal(`<h3 id="modalTitulo" class="stp-h">${catInfo(c).emoji} ${esc(catInfo(c).nombre)} · <span class="stp-letra-mini">${esc(r.letra)}</span></h3>
      <div class="stp-detalle ${claseCelda(x)}"><b>${x.texto ? esc(x.texto) : '— vacía —'}</b><span>${x.puntos} pts</span></div>
      <p><b>${esc(j.name)}</b> · ${textoEstado(x)}</p>
      ${x.explicacion ? `<p>🧑‍⚖️ <i>${esc(x.explicacion)}</i></p>` : ''}
      ${x.correccion && x.correccion !== x.texto ? `<p>✏️ Bien escrita: <b>${esc(x.correccion)}</b></p>` : ''}
      <p class="stp-nota">${x.fuente ? `Fuente: ${esc(FUENTE[x.fuente] || x.fuente)}` : ''}${x.confianza ? ` · confianza ${Math.round(x.confianza * 100)}%` : ''}${x.creativa ? ' · 🎨 creativa' : ''}${x.inventada ? ' · 🧪 parece inventada' : ''}</p>
      ${x.cambios && x.cambios.length ? `<div class="stp-cambios"><b>Cambios:</b>${x.cambios.map((k) => `<p>${esc(k.de)} → <b>${esc(k.a)}</b> · ${esc(k.motivo || k.por)}</p>`).join('')}</div>` : ''}
      ${rec ? `<p class="stp-nota">⚖️ Reclamación: <b>${esc(rec.estado)}</b>${rec.motivo ? ` · «${esc(rec.motivo)}»` : ''}</p>` : ''}
      ${puede ? `<label class="stp-campo"><span>¿Por qué está mal corregida? (opcional)</span><input id="motivoRec" type="text" maxlength="200" autocomplete="off" placeholder="Ej.: Mapache es un animal 🦝"></label>
        <button class="stp-gordo amarillo" id="btnReclamar" type="button">${S.sala.modoCorreccion === 'manual' ? `🗳️ Votar que ${x.estado === 'correcta' ? 'NO valga' : 'valga'}` : `⚖️ Pedir revisión (${x.estado === 'correcta' ? 'que NO valga' : 'que valga'})`}</button>` : ''}`);
    const b = $('btnReclamar');
    if (b) b.addEventListener('click', async () => {
      b.disabled = true;
      const ok = await accion(() => postSala('reclamar', { id, motivo: $('motivoRec').value }), 'Reclamación enviada ⚖️');
      if (ok) cerrarModal(); else b.disabled = false;
    });
  }
  function abrirModal(html) { $('modalCuerpo').innerHTML = html; $('modal').hidden = false; document.body.classList.add('stp-sin-scroll'); }
  function cerrarModal() { $('modal').hidden = true; document.body.classList.remove('stp-sin-scroll'); }
  $('modalCerrar').addEventListener('click', cerrarModal);
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) cerrarModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarModal(); });

  // ---------- PODIO ----------
  function vistaFinal() {
    const s = S.sala, F = s.final;
    if (!F) return;
    S.renderKey = 'final';
    const L = F.clasificacion;
    const top = [L.find((x) => x.puesto === 2) || L[1], L.find((x) => x.puesto === 1) || L[0], L.find((x) => x.puesto === 3) || L[2]];
    const alturas = ['plata', 'oro', 'bronce'];
    const misLogros = F.nuevosLogros?.[s.yo] || [];
    app.innerHTML = cabecera(barraSala()) + `
    <section class="stp-final">
      <h2 class="stp-titulo-podio">🏆 PODIO 🏆</h2>
      <div class="stp-podio">${top.map((x, i) => x ? `<div class="stp-podio-col ${alturas[i]}">
        <div class="stp-podio-av">${avatar(x, i === 1 ? 96 : 72)}${i === 1 ? '<span class="stp-corona">👑</span>' : ''}</div>
        <b>${esc(x.name)}</b><span>${num(x.puntos)} pts</span>
        <div class="stp-podio-caja">${x.puesto}º</div></div>` : '<div class="stp-podio-col vacio"></div>').join('')}</div>
      ${misLogros.length ? `<div class="stp-card stp-logros-nuevos"><h3>🔓 ¡Logros desbloqueados!</h3>${misLogros.map((l) => `<span class="stp-logro-chip">${l.emoji} ${esc(l.titulo)}</span>`).join('')}</div>` : ''}
      <div class="stp-card"><h3 class="stp-h">Clasificación</h3>
        <ol class="stp-clasif">${L.map((x) => `<li class="${x.id === s.yo ? 'yo' : ''}"><span class="stp-puesto">${x.puesto}º</span>${avatar(x, 34)}<b>${esc(x.name)}</b>
          <small>✅ ${x.correctas} · 🦄 ${x.unicas} · ❌ ${x.incorrectas} · ⬜ ${x.vacias}</small><span class="stp-pts">${num(x.puntos)}</span></li>`).join('')}</ol>
      </div>
      ${F.premios.length ? `<div class="stp-card"><h3 class="stp-h">🎖️ Premios especiales</h3><div class="stp-premios">${F.premios.map((p) => `<div class="stp-premio"><span>${p.emoji}</span><b>${esc(p.titulo)}</b><small>${esc(p.desc)} (${p.valor})</small><em>${p.ganadores.map((g) => esc(g.name)).join(', ')}</em></div>`).join('')}</div></div>` : ''}
      <div class="stp-acciones">
        <button class="btn" id="btnVerResp" type="button">🔍 Ver todas las respuestas</button>
        ${s.esHost || !s.jugadores.find((j) => j.id === s.host)?.online ? '<button class="stp-gordo rosa" id="btnRevancha" type="button">🔁 ¡Revancha!</button>' : '<p class="stp-nota">Si el anfitrión 👑 pide revancha, os quedáis en la misma sala.</p>'}
        <button class="btn ghost" id="btnSalirFinal" type="button">🏠 Volver al menú</button>
      </div>
    </section>`;
    enlazarIr();
    if (!S.confetiHecho[s.code + s.final.clasificacion.map((x) => x.puntos).join()]) { S.confetiHecho[s.code + s.final.clasificacion.map((x) => x.puntos).join()] = true; confeti(); }
    $('btnVerResp').addEventListener('click', () => { S.vista = 'verRespuestas'; S.resultados = null; S.resVersion = -1; render(); });
    const rv = $('btnRevancha');
    if (rv) rv.addEventListener('click', () => accion(() => postSala('revancha')));
    $('btnSalirFinal').addEventListener('click', async () => { await accion(() => postSala('salir')); desconectar(); await cargarYo().catch(() => {}); irA('menu'); });
  }
  function confeti() {
    const cv = $('confeti'), ctx = cv.getContext('2d');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    cv.width = innerWidth; cv.height = innerHeight; cv.style.display = 'block';
    const cols = ['#ff2596', '#00a8e6', '#ffd400', '#20c060', '#ffffff'];
    const ps = Array.from({ length: 160 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4, r: Math.random() * 6, c: cols[Math.floor(Math.random() * cols.length)], a: Math.random() * 6 }));
    const fin = performance.now() + 4500;
    const frame = (t) => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (const p of ps) {
        p.x += p.vx; p.y += p.vy; p.a += 0.1;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-4, -2, 8 + p.r, 4); ctx.restore();
      }
      if (t < fin) requestAnimationFrame(frame); else { ctx.clearRect(0, 0, cv.width, cv.height); cv.style.display = 'none'; }
    };
    requestAnimationFrame(frame);
  }

  // ---------- CLASIFICACIÓN GLOBAL ----------
  async function vistaRanking() {
    const periodo = S.vistaArg || 'semana';
    app.innerHTML = cabecera() + `<section><h2 class="section-title">Clasificación <span>global</span></h2>
      <div class="stp-tabs">${[['semana', 'Semana'], ['mes', 'Mes'], ['anio', 'Año'], ['total', 'Histórica']].map(([k, t]) => `<button class="tab ${k === periodo ? 'active' : ''}" data-p="${k}" type="button">${t}</button>`).join('')}</div>
      <div class="stp-card" id="rk"><p class="stp-cargando">Cargando…</p></div>
      <button class="btn ghost" data-ir="menu" type="button">← Volver</button></section>`;
    enlazarIr();
    app.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => irA('ranking', b.dataset.p)));
    try {
      const d = await api(`/api/stop/ranking?periodo=${periodo}`);
      if (S.vista !== 'ranking') return;
      $('rk').innerHTML = d.ranking.length ? `<ol class="stp-clasif">${d.ranking.map((x, i) => `<li class="${x.id === S.yo?.id ? 'yo' : ''}">
        <span class="stp-puesto">${i + 1}º</span>${avatar(x, 34)}<button class="stp-link-btn" data-perfil="${esc(x.id)}" type="button">${esc(x.name)}</button>
        <small>🏆 ${x.ganadas} · 🥉 ${x.podios} · 🎮 ${x.partidas} · récord ${num(x.record)}</small><span class="stp-pts">${num(x.puntos)}</span></li>`).join('')}</ol>` : '<p class="stp-vacio">Todavía no hay partidas en este periodo.</p>';
      $('rk').querySelectorAll('[data-perfil]').forEach((b) => b.addEventListener('click', () => irA('stats', b.dataset.perfil)));
    } catch (e) { $('rk').innerHTML = `<p class="stp-vacio">${esc(e.message)}</p>`; }
  }

  // ---------- HISTORIAL ----------
  async function vistaHistorial() {
    app.innerHTML = cabecera() + `<section><h2 class="section-title">Historial <span>de partidas</span></h2>
      <div id="hist"><p class="stp-cargando">Cargando…</p></div><button class="btn ghost" data-ir="menu" type="button">← Volver</button></section>`;
    enlazarIr();
    try {
      const d = await api('/api/stop/historial');
      if (S.vista !== 'historial') return;
      $('hist').innerHTML = d.partidas.length ? d.partidas.map((h) => `<button class="stp-card stp-hist" data-partida="${esc(h.id)}" type="button">
        <small>${fecha(h.ts)} · ${h.rondas} rondas · ${h.clasificacion.length} jugadores</small>
        <b>🏆 ${h.clasificacion.filter((x) => x.puesto === 1).map((x) => esc(x.name)).join(' y ')} <span>${num(h.clasificacion[0]?.puntos)} pts</span></b>
        <span class="stp-hist-jug">${h.clasificacion.slice(0, 8).map((x) => `${x.puesto}º ${esc(x.name)}`).join(' · ')}</span></button>`).join('') : '<p class="stp-vacio">Aún no se ha terminado ninguna partida.</p>';
      $('hist').querySelectorAll('[data-partida]').forEach((b) => b.addEventListener('click', () => irA('partida', b.dataset.partida)));
    } catch (e) { $('hist').innerHTML = `<p class="stp-vacio">${esc(e.message)}</p>`; }
  }
  async function vistaPartidaHistorial(id) {
    if (S.histPartida?.id !== id) {
      app.innerHTML = cabecera() + '<p class="stp-cargando">Cargando partida…</p>';
      enlazarIr();
      try { S.histPartida = (await api(`/api/stop/historial/${encodeURIComponent(id)}`)).partida; S.histTab = 0; }
      catch (e) { toast(e.message, 'err'); return irA('historial'); }
      if (S.vista !== 'partida') return;
    }
    const h = S.histPartida, D = h.detalle;
    app.innerHTML = cabecera() + `<section class="stp-res">
      <h2 class="section-title">Partida del <span>${fecha(h.ts)}</span></h2>
      <div class="stp-card"><ol class="stp-clasif">${h.clasificacion.map((x) => `<li><span class="stp-puesto">${x.puesto}º</span><b>${esc(x.name)}</b><small>✅ ${x.correctas} · 🦄 ${x.unicas}</small><span class="stp-pts">${num(x.puntos)}</span></li>`).join('')}</ol>
      ${h.premios?.length ? `<p class="stp-nota">${h.premios.map((p) => `${p.emoji} ${esc(p.titulo)}: ${esc(p.ganadores.join(', '))}`).join(' · ')}</p>` : ''}</div>
      ${leyenda()}
      <div class="stp-tabs">${D.rondas.map((r, i) => `<button type="button" class="tab ${i === S.histTab ? 'active' : ''}" data-tab="${i}">R${r.n} · <b>${esc(r.letra)}</b></button>`).join('')}</div>
      ${tablaRonda(D, D.rondas[S.histTab], false)}
      <button class="btn ghost" data-ir="historial" type="button">← Volver al historial</button></section>`;
    enlazarIr();
    app.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { S.histTab = Number(b.dataset.tab); render(); }));
  }

  // ---------- ESTADÍSTICAS Y LOGROS ----------
  async function cargarPerfil(id) {
    return api(`/api/stop/perfil?${id ? 'id=' + encodeURIComponent(id) : 'token=' + TOKEN}`);
  }
  async function selectorJugador(vista, actual) {
    try {
      const d = await api('/api/stop/jugadores');
      const box = $('selJug');
      if (!box || S.vista !== vista) return;
      const ids = new Set(d.jugadores.map((j) => j.id));
      if (S.yo && !ids.has(S.yo.id)) d.jugadores.unshift({ id: S.yo.id, name: S.yo.name });
      box.innerHTML = `<select class="stp-input" id="selPerfil">${d.jugadores.map((j) => `<option value="${esc(j.id)}" ${j.id === actual ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}</select>`;
      $('selPerfil').addEventListener('change', (e) => irA(vista, e.target.value));
    } catch { /* sin selector */ }
  }
  async function vistaStats(id) {
    id = id || S.yo.id;
    app.innerHTML = cabecera() + `<section><h2 class="section-title">Estadísticas <span>STOP</span></h2>
      <div id="selJug"></div><div id="st"><p class="stp-cargando">Cargando…</p></div>
      <button class="btn ghost" data-ir="menu" type="button">← Volver</button></section>`;
    enlazarIr();
    selectorJugador('stats', id);
    try {
      const p = await cargarPerfil(id);
      if (S.vista !== 'stats') return;
      const s = p.stats;
      if (!s) { $('st').innerHTML = `<div class="stp-card stp-centro">${avatar(p, 80)}<h3>${esc(p.name)}</h3><p class="stp-vacio">Todavía no ha jugado ninguna partida.</p></div>`; return; }
      const cat = (x) => x ? `${catInfo(x.cat).emoji} ${esc(catInfo(x.cat).nombre)} (${x.ok}/${x.total})` : '—';
      const filas = [
        ['🎮 Partidas jugadas', s.partidas], ['🏆 Partidas ganadas', s.ganadas], ['🥉 Podios', s.podios], ['📈 % victorias', s.porcentajeVictorias + '%'],
        ['⭐ Puntos totales', num(s.puntos)], ['🚀 Récord en una partida', num(s.record)], ['✅ Correctas', s.correctas], ['❌ Incorrectas', s.incorrectas],
        ['🦄 Únicas', s.unicas], ['👯 Repetidas', s.repetidas], ['🧪 Inventadas', s.inventadas], ['⬜ Vacías', s.vacias], ['✋ STOPs pulsados', s.stops],
        ['🔥 Racha de victorias', `${s.rachaActual} (mejor: ${s.mejorRacha})`], ['💪 Categoría top', cat(s.mejorCategoria)], ['😅 Categoría floja', cat(s.peorCategoria)]
      ];
      $('st').innerHTML = `<div class="stp-card"><div class="stp-perfil-top">${avatar(p, 80)}<h3>${esc(p.name)}</h3></div>
        <div class="stp-stats">${filas.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('')}</div></div>
        <button class="btn" type="button" data-ir="logros" data-arg="${esc(id)}">🏅 Ver sus logros</button>`;
      enlazarIr($('st'));
    } catch (e) { $('st').innerHTML = `<p class="stp-vacio">${esc(e.message)}</p>`; }
  }
  async function vistaLogros(id) {
    id = id || S.yo.id;
    app.innerHTML = cabecera() + `<section><h2 class="section-title">Logros <span>STOP</span></h2>
      <div id="selJug"></div><div id="lg"><p class="stp-cargando">Cargando…</p></div>
      <button class="btn ghost" data-ir="menu" type="button">← Volver</button></section>`;
    enlazarIr();
    selectorJugador('logros', id);
    try {
      const p = await cargarPerfil(id);
      if (S.vista !== 'logros') return;
      const n = p.logros.filter((l) => l.ts).length;
      $('lg').innerHTML = `<p class="hint"><b>${esc(p.name)}</b> lleva ${n} de ${p.logros.length}.</p><div class="stp-logros">${p.logros.map((l) => `<div class="stp-logro ${l.ts ? 'on' : ''}">
        <span>${l.ts ? l.emoji : '🔒'}</span><b>${esc(l.titulo)}</b><small>${esc(l.desc)}</small>${l.ts ? `<em>${fecha(l.ts)}</em>` : ''}</div>`).join('')}</div>`;
    } catch (e) { $('lg').innerHTML = `<p class="stp-vacio">${esc(e.message)}</p>`; }
  }

  // ---------- REGLAS ----------
  function vistaReglas() {
    const P = S.info.config.puntos;
    app.innerHTML = cabecera() + `<section class="stp-card stp-reglas">
      <h2 class="stp-h">📖 Reglas del STOP Traketero</h2>
      <ol>
        <li>El anfitrión crea la sala, elige rondas, categorías y letras, y comparte el código, el enlace o el QR.</li>
        <li>En cada ronda la ruleta saca una letra (la misma para todos, sin repetir mientras queden).</li>
        <li>Escribe una palabra que empiece por esa letra en cada categoría. <b>No hay tiempo</b>: tarda lo que quieras.</li>
        <li>Cuando alguien lo tiene todo relleno, pulsa <b>✋ STOP</b> y la ronda se cierra para todos. Si estáis atascados, votad cerrarla.</li>
        <li>Durante la partida nadie ve las respuestas de los demás ni los puntos. 🤫</li>
        <li>Al acabar la última ronda, el <b>árbitro IA</b> corrige todo de golpe: si existe, si empieza por la letra, si es de la categoría, faltas leves, inventadas y repetidas (Messi = Messi, Lionel).</li>
        <li>¿No estás de acuerdo? Reclama: la IA lo revisa otra vez (con Wikipedia) y si no, votáis.</li>
      </ol>
      <h3>Puntos (por defecto)</h3>
      <ul class="stp-reglas-pts">
        <li><span class="stp-chip-color oro">${P.unico}</span> eres el único con una respuesta válida en esa categoría</li>
        <li><span class="stp-chip-color verde">${P.nuevo}</span> válida y nadie más ha puesto lo mismo</li>
        <li><span class="stp-chip-color azul">${P.repetida}</span> válida pero repetida</li>
        <li><span class="stp-chip-color rojo">0</span> incorrecta, inventada, con otra letra o fuera de categoría · <span class="stp-chip-color gris">0</span> vacía</li>
      </ul>
      <p class="stp-nota">Pulsar STOP primero no da puntos: solo cuenta la calidad de las respuestas. Empate: gana quien tenga más respuestas válidas únicas; si sigue, se comparte puesto.</p>
      <button class="btn ghost" data-ir="menu" type="button">← Volver</button></section>`;
    enlazarIr();
  }

  // ---------- Teclado móvil: el botón STOP se queda encima del teclado ----------
  if (window.visualViewport) {
    const ajustar = () => {
      const vv = window.visualViewport;
      const tapado = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty('--teclado', tapado + 'px');
    };
    visualViewport.addEventListener('resize', ajustar);
    visualViewport.addEventListener('scroll', ajustar);
  }

  // ---------- Arranque ----------
  async function arrancar() {
    const code = new URL(location.href).searchParams.get('sala');
    if (!S.yo) return render();
    if (code) {
      const r = await accion(() => post('/api/stop/unirse', { code: code.toUpperCase() }));
      if (r) return conectar(r.code);
      desconectar();
    } else if (S.salaActiva) {
      const r = await accion(() => post('/api/stop/unirse', { code: S.salaActiva }));
      if (r) return conectar(r.code);
    }
    render();
  }
  (async () => {
    try {
      const [info] = await Promise.all([api('/api/stop/info'), cargarYo()]);
      S.info = info;
      await arrancar();
    } catch (e) {
      app.innerHTML = `<p class="stp-vacio">No se ha podido cargar el STOP: ${esc(e.message)}</p>`;
    }
  })();
})();
