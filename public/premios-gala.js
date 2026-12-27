// 🎬 PREMIOS TRAKETEROS · generador de la gala
// Dibuja la gala fotograma a fotograma en un <canvas> (1920×1080, 30 fps), sintetiza
// la música original y los efectos (murmullo, redoble, aplausos, confeti...) con Web
// Audio, codifica con WebCodecs (H.264 + AAC) y monta un MP4 real (muxer propio, sin
// librerías externas). Lo usa admin-premios.html para previsualizar y para exportar.
(function () {
  'use strict';

  const W = 1920, H = 1080, FPS = 30, SR = 48000;
  const ORO = ['#fff6c8', '#ffe08a', '#f5c542', '#d4a017', '#b8860b'];
  const FUENTE_TIT = '"Cinzel", "Trajan Pro", Georgia, serif';
  const FUENTE_TXT = '"Playfair Display", Georgia, serif';
  const FUENTE_UI = '"Inter", "Segoe UI", Arial, sans-serif';

  // ---------- utilidades ----------
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);
  const easeBack = (t) => { t = clamp(t); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  const fase = (t, a, b) => clamp((t - a) / (b - a)); // 0→1 entre a y b
  function rnd(seed) { // generador determinista (mismo resultado en vista previa y exportación)
    let s = seed >>> 0 || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  const palabras = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;

  // =====================================================================
  // LÍNEA DE TIEMPO
  // =====================================================================
  // datos: { anio, categorias, ganadores{cat:{nombres,titulo,descripcion,frase,foto,fotos[],video,menciones}}, gala{...}, media{id:{url,tipo}}, clips{url:{duracion}} }
  function construir(datos) {
    const g = datos.gala;
    const segs = [];
    let t = 0;
    const intro = { tipo: 'intro', inicio: 0, dur: 25 };
    segs.push(intro); t += intro.dur;
    const cats = g.orden.map((id) => datos.categorias.find((c) => c.id === id)).filter(Boolean);
    cats.forEach((cat, idx) => {
      const gan = datos.ganadores[cat.id] || {};
      const fotosExtra = (gan.fotos || []).filter(Boolean);
      const clip = gan.video ? (datos.clips[gan.video] || { duracion: 0 }) : null;
      const clipDur = clip ? Math.min(20, clip.duracion || 0) : 0;
      const pres = 6;
      const susp = 2 + g.durSuspense;
      const rev = 7;
      const lectura = Math.max(9, (palabras(gan.titulo) + palabras(gan.descripcion) + palabras(gan.frase)) / 2.6 + 3);
      let anec = lectura + fotosExtra.length * 3.5 + clipDur;
      const trans = g.durTransicion;
      const minimo = g.durPremio;
      if (pres + susp + rev + anec + trans < minimo) anec = minimo - (pres + susp + rev + trans);
      const p = { pres: [0, pres], susp: [pres, pres + susp], rev: [pres + susp, pres + susp + rev] };
      p.anec = [p.rev[1], p.rev[1] + anec];
      p.trans = [p.anec[1], p.anec[1] + trans];
      // Dentro de la anécdota: texto, luego fotos extra, luego el vídeo
      const sub = { texto: [p.anec[0], p.anec[0] + lectura], fotos: [], clip: null };
      let k = sub.texto[1];
      for (const f of fotosExtra) { sub.fotos.push({ id: f, a: k, b: k + 3.5 }); k += 3.5; }
      if (clip && clipDur > 0) sub.clip = { id: gan.video, a: k, b: k + clipDur };
      if (k + clipDur < p.anec[1]) sub.texto[1] = p.anec[1] - (fotosExtra.length * 3.5 + clipDur); // lo que sobra, para leer
      segs.push({ tipo: 'premio', inicio: t, dur: p.trans[1], cat, gan, num: idx + 1, total: cats.length, p, sub });
      t += p.trans[1];
    });
    const fin = { tipo: 'final', inicio: t, dur: 3 + 12 + g.finalTextos.length * 3.5 + 6, cats };
    segs.push(fin); t += fin.dur;
    return { segs, duracion: t, datos };
  }
  const segEn = (tl, t) => tl.segs.find((s) => t >= s.inicio && t < s.inicio + s.dur) || tl.segs[tl.segs.length - 1];

  // =====================================================================
  // RECURSOS (fotos, logo, vídeos)
  // =====================================================================
  async function cargarRecursos(datos, onMsg = () => {}) {
    const rec = { img: {}, vid: {}, audioClip: {}, logo: null, curtain: null, musica: null };
    try { await Promise.all([document.fonts.load('900 80px Cinzel'), document.fonts.load('italic 600 40px "Playfair Display"'), document.fonts.load('800 30px Inter')]); } catch { /* fuentes de reserva */ }
    const bitmap = async (url) => {
      const r = await fetch(url, { credentials: 'same-origin' });
      if (!r.ok) throw new Error('No se pudo cargar ' + url);
      return createImageBitmap(await r.blob());
    };
    try { rec.logo = await bitmap('/assets/traketeros.png'); } catch { rec.logo = null; }
    const ids = new Set();
    for (const g of Object.values(datos.ganadores)) { if (g.foto) ids.add(g.foto); (g.fotos || []).forEach((x) => ids.add(x)); }
    let i = 0;
    for (const id of ids) {
      onMsg(`Cargando fotos (${++i}/${ids.size})...`);
      try { rec.img[id] = await bitmap(datos.media[id].url); } catch { /* sin foto: se usa el trofeo */ }
    }
    const vids = [...new Set(Object.values(datos.ganadores).map((g) => g.video).filter(Boolean))];
    i = 0;
    for (const id of vids) {
      onMsg(`Cargando vídeos (${++i}/${vids.length})...`);
      try {
        const r = await fetch(datos.media[id].url, { credentials: 'same-origin' });
        const buf = await r.arrayBuffer();
        const url = URL.createObjectURL(new Blob([buf], { type: 'video/mp4' }));
        const v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
        await new Promise((ok, ko) => { v.onloadeddata = ok; v.onerror = () => ko(new Error('vídeo')); });
        rec.vid[id] = v;
        datos.clips[id] = { duracion: v.duration || 0 };
        try { rec.audioClip[id] = await new OfflineAudioContext(2, SR, SR).decodeAudioData(buf.slice(0)); } catch { /* vídeo sin sonido */ }
      } catch { /* vídeo que no se puede leer: se salta */ }
    }
    if (datos.gala.musica && datos.media[datos.gala.musica]) {
      onMsg('Cargando música...');
      try {
        const r = await fetch(datos.media[datos.gala.musica].url, { credentials: 'same-origin' });
        rec.musica = await new OfflineAudioContext(2, SR, SR).decodeAudioData(await r.arrayBuffer());
      } catch { rec.musica = null; }
    }
    rec.curtain = texturaTelon();
    rec.valance = texturaBambalina();
    rec.fondo = texturaFondo();
    return rec;
  }

  // ---------- Texturas pintadas una sola vez ----------
  function texturaTelon() { // media cortina de terciopelo, con pliegues
    const c = document.createElement('canvas');
    c.width = 1000; c.height = H;
    const x = c.getContext('2d');
    const r = rnd(7);
    const pliegues = [];
    for (let i = 0; i < 14; i++) pliegues.push({ p: 50 + r() * 30, f: r() * 6.28 });
    for (let px = 0; px < c.width; px += 2) {
      let s = 0;
      for (const p of pliegues.slice(0, 3)) s += Math.sin(px / p.p * 3.2 + p.f);
      s = s / 3;
      const luz = clamp(0.5 + 0.5 * s);
      const g = x.createLinearGradient(0, 0, 0, H);
      const k = (a) => `rgb(${Math.round(lerp(55, 205, a * luz))},${Math.round(lerp(0, 22, a * luz))},${Math.round(lerp(8, 34, a * luz))})`;
      g.addColorStop(0, k(0.55)); g.addColorStop(0.25, k(0.9)); g.addColorStop(0.7, k(0.8)); g.addColorStop(1, k(0.35));
      x.fillStyle = g;
      x.fillRect(px, 0, 2, H);
    }
    // brillo de terciopelo
    x.globalCompositeOperation = 'overlay';
    const b = x.createLinearGradient(0, 0, c.width, 0);
    b.addColorStop(0, 'rgba(255,255,255,0)'); b.addColorStop(0.5, 'rgba(255,190,190,0.12)'); b.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = b; x.fillRect(0, 0, c.width, H);
    return c;
  }
  function texturaBambalina() { // la franja de arriba, con festones y flecos dorados
    const c = document.createElement('canvas');
    c.width = W; c.height = 190;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 160);
    g.addColorStop(0, '#3a0006'); g.addColorStop(0.6, '#8d0d1c'); g.addColorStop(1, '#4a0009');
    x.fillStyle = g;
    x.beginPath(); x.moveTo(0, 0); x.lineTo(W, 0); x.lineTo(W, 120);
    const n = 9, an = W / n;
    for (let i = n; i > 0; i--) { const x0 = i * an, x1 = (i - 1) * an; x.quadraticCurveTo((x0 + x1) / 2, 185, x1, 120); }
    x.closePath(); x.fill();
    // ribete dorado
    x.lineWidth = 7; x.strokeStyle = degradadoOro(x, 0, 120, 0, 170);
    x.beginPath(); x.moveTo(W, 120);
    for (let i = n; i > 0; i--) { const x0 = i * an, x1 = (i - 1) * an; x.quadraticCurveTo((x0 + x1) / 2, 180, x1, 120); }
    x.stroke();
    x.fillStyle = degradadoOro(x, 0, 0, 0, 30); x.fillRect(0, 0, W, 16);
    return c;
  }
  function texturaFondo() { // escenario detrás del telón
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(W / 2, H * 0.45, 50, W / 2, H * 0.5, W * 0.7);
    g.addColorStop(0, '#2a1a08'); g.addColorStop(0.5, '#120a03'); g.addColorStop(1, '#030201');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    // arcos dorados del fondo
    x.globalAlpha = 0.25; x.lineWidth = 4; x.strokeStyle = '#d4a017';
    for (let i = 0; i < 4; i++) { x.beginPath(); x.ellipse(W / 2, H * 0.78, 380 + i * 170, 520 + i * 120, 0, Math.PI, 0); x.stroke(); }
    x.globalAlpha = 1;
    // suelo de madera brillante
    const s = x.createLinearGradient(0, H * 0.78, 0, H);
    s.addColorStop(0, '#2b1608'); s.addColorStop(1, '#0b0502');
    x.fillStyle = s; x.fillRect(0, H * 0.78, W, H * 0.22);
    x.strokeStyle = 'rgba(255,200,120,0.07)'; x.lineWidth = 2;
    for (let i = -20; i < 20; i++) { x.beginPath(); x.moveTo(W / 2 + i * 40, H * 0.78); x.lineTo(W / 2 + i * 160, H); x.stroke(); }
    x.fillStyle = 'rgba(212,160,23,0.5)'; x.fillRect(0, H * 0.78 - 3, W, 3);
    return c;
  }
  function degradadoOro(ctx, x0, y0, x1, y1, brillo = 0.5) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, '#8a6110');
    g.addColorStop(clamp(brillo - 0.25), '#d4a017');
    g.addColorStop(clamp(brillo), '#fff6c8');
    g.addColorStop(clamp(brillo + 0.2), '#f5c542');
    g.addColorStop(1, '#7a520c');
    return g;
  }

  // =====================================================================
  // PIEZAS DEL ESCENARIO
  // =====================================================================
  function telon(ctx, rec, abierto, t, luz = 1) { // abierto 0 = cerrado, 1 = recogido a los lados
    const a = clamp(abierto);
    const mitad = W / 2;
    const ancho = lerp(mitad + 30, 230, ease(a));
    const vaiven = Math.sin(t * 1.3) * 6 * (1 - a) + Math.sin(t * 2.1) * 3;
    for (const lado of [-1, 1]) {
      ctx.save();
      const xBorde = lado < 0 ? 0 : W;
      const xInterior = lado < 0 ? ancho + vaiven : W - ancho - vaiven;
      // forma: al abrirse, el bajo se recoge hacia fuera (como atado con un cordón)
      const recoge = ease(a) * 0.55;
      ctx.beginPath();
      ctx.moveTo(xBorde, 0);
      ctx.lineTo(xInterior, 0);
      ctx.bezierCurveTo(xInterior, H * 0.35, lerp(xInterior, xBorde, recoge * 0.8), H * 0.55, lerp(xInterior, xBorde, recoge), H * (0.62 + 0.38 * (1 - recoge)));
      ctx.lineTo(lerp(xInterior, xBorde, recoge), H);
      ctx.lineTo(xBorde, H);
      ctx.closePath();
      ctx.clip();
      const x0 = Math.min(xBorde, xInterior);
      ctx.drawImage(rec.curtain, 0, 0, rec.curtain.width, H, x0, 0, Math.abs(xInterior - xBorde) + 2, H);
      // sombra en el borde interior
      const sg = ctx.createLinearGradient(xInterior, 0, xInterior - lado * -120, 0);
      sg.addColorStop(0, 'rgba(0,0,0,0.55)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
      if (luz < 1) { ctx.fillStyle = `rgba(0,0,0,${1 - luz})`; ctx.fillRect(0, 0, W, H); }
      ctx.restore();
      if (a > 0.2) { // cordón dorado de recogida
        const cx = lerp(xInterior, xBorde, recoge * 0.85), cy = H * 0.6;
        ctx.fillStyle = degradadoOro(ctx, cx - 20, cy - 20, cx + 20, cy + 20);
        ctx.beginPath(); ctx.ellipse(cx, cy, 26 * a, 12, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  function bambalina(ctx, rec, luz = 1) {
    ctx.drawImage(rec.valance, 0, 0);
    if (luz < 1) { ctx.fillStyle = `rgba(0,0,0,${(1 - luz) * 0.8})`; ctx.fillRect(0, 0, W, 190); }
  }
  function focos(ctx, t, intensidad, modo = 'centro') {
    if (intensidad <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lista = modo === 'barrido'
      ? [{ sx: 300, tx: W / 2 + Math.sin(t * 0.9) * 650 }, { sx: W - 300, tx: W / 2 + Math.sin(t * 0.9 + 2.2) * 650 }, { sx: W / 2, tx: W / 2 + Math.sin(t * 1.4 + 1) * 400 }]
      : modo === 'rapido'
        ? [{ sx: 250, tx: W / 2 + Math.sin(t * 4.5) * 700 }, { sx: W - 250, tx: W / 2 + Math.sin(t * 5.2 + 1.5) * 700 }, { sx: W / 2, tx: W / 2 + Math.sin(t * 6.1 + 0.7) * 500 }]
        : modo === 'lados'
          ? [{ sx: 200, tx: 420 }, { sx: W - 200, tx: W - 420 }, { sx: 650, tx: W / 2 - 80 }, { sx: W - 650, tx: W / 2 + 80 }]
          : [{ sx: 520, tx: W / 2 - 40 }, { sx: W - 520, tx: W / 2 + 40 }];
    for (const f of lista) {
      const ty = H * 0.86;
      const r = 300;
      const g = ctx.createLinearGradient(f.sx, -40, f.tx, ty);
      g.addColorStop(0, `rgba(255,236,190,${0.42 * intensidad})`);
      g.addColorStop(1, `rgba(255,220,150,${0.05 * intensidad})`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(f.sx - 18, -40); ctx.lineTo(f.sx + 18, -40); ctx.lineTo(f.tx + r, ty); ctx.lineTo(f.tx - r, ty); ctx.closePath(); ctx.fill();
      const p = ctx.createRadialGradient(f.tx, ty, 10, f.tx, ty, r * 1.1);
      p.addColorStop(0, `rgba(255,240,200,${0.5 * intensidad})`); p.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = p;
      ctx.beginPath(); ctx.ellipse(f.tx, ty, r * 1.1, 70, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function particulas(ctx, t, cantidad, intensidad = 1) {
    if (intensidad <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const r = rnd(99);
    for (let i = 0; i < cantidad; i++) {
      const x0 = r() * W, v = 30 + r() * 70, tam = 1.5 + r() * 3.5, f = r() * 6.28, y0 = r() * H;
      const y = (y0 + v * t) % (H + 40) - 20;
      const x = x0 + Math.sin(t * 0.8 + f) * 25;
      const brillo = (0.45 + 0.55 * Math.sin(t * 3 + f * 3)) * intensidad;
      ctx.fillStyle = `rgba(255,${200 + Math.round(40 * r())},${90 + Math.round(60 * r())},${clamp(brillo)})`;
      ctx.beginPath(); ctx.arc(x, y, tam, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  const COLORES_CONF = ['#ffd700', '#f5c542', '#fff6c8', '#d4a017', '#ffffff', '#ff2a4a', '#b8860b'];
  function confeti(ctx, dt, semilla = 1, cx = W / 2, cy = H * 0.45, n = 260) { // explosión: dt segundos desde el estallido
    if (dt < 0 || dt > 6) return;
    const r = rnd(semilla);
    ctx.save();
    for (let i = 0; i < n; i++) {
      const ang = r() * Math.PI * 2, vel = 400 + r() * 1100, w = 8 + r() * 12, hh = 5 + r() * 8, giro = 2 + r() * 10, col = COLORES_CONF[Math.floor(r() * COLORES_CONF.length)];
      const drag = Math.exp(-1.6 * dt);
      const x = cx + Math.cos(ang) * vel * (1 - drag) / 1.6 + Math.sin(dt * 2 + i) * 20 * dt;
      const y = cy + Math.sin(ang) * vel * (1 - drag) / 1.6 + 220 * dt * dt;
      if (y > H + 30) continue;
      ctx.globalAlpha = clamp(1.4 - dt / 4.5);
      ctx.fillStyle = col;
      ctx.translate(x, y); ctx.rotate(dt * giro + i); ctx.scale(1, Math.cos(dt * giro * 1.7 + i));
      ctx.fillRect(-w / 2, -hh / 2, w, hh);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.restore();
  }
  function lluviaConfeti(ctx, t, n = 160, intensidad = 1) {
    if (intensidad <= 0) return;
    const r = rnd(321);
    ctx.save();
    for (let i = 0; i < n; i++) {
      const x0 = r() * W, v = 120 + r() * 200, f = r() * 6.28, w = 10 + r() * 10, hh = 6 + r() * 6, col = COLORES_CONF[Math.floor(r() * COLORES_CONF.length)], y0 = r() * H;
      const y = (y0 + v * t) % (H + 60) - 30;
      const x = x0 + Math.sin(t * 1.2 + f) * 60;
      ctx.globalAlpha = intensidad;
      ctx.fillStyle = col;
      ctx.translate(x, y); ctx.rotate(t * 3 + f); ctx.scale(1, Math.cos(t * 5 + f));
      ctx.fillRect(-w / 2, -hh / 2, w, hh);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.restore();
  }
  // Letras doradas en relieve (con brillo que pasa por encima)
  function textoOro(ctx, txt, x, y, tam, t, opts = {}) {
    const { alpha = 1, prof = Math.max(3, tam * 0.045), fuente = FUENTE_TIT, peso = 900, maxW = W - 560, escala = 1 } = opts; // 560: lo que tapa el telón recogido
    if (alpha <= 0 || !txt) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha);
    let size = tam;
    ctx.font = `${peso} ${size}px ${fuente}`;
    while (ctx.measureText(txt).width > maxW && size > 20) { size -= 4; ctx.font = `${peso} ${size}px ${fuente}`; }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.translate(x, y); ctx.scale(escala, escala);
    const d = Math.max(2, prof * size / tam);
    for (let i = Math.ceil(d); i > 0; i--) { ctx.fillStyle = i > d * 0.6 ? '#4a3207' : '#8a6110'; ctx.fillText(txt, i * 0.3, i); }
    ctx.shadowColor = 'rgba(255,190,60,0.45)'; ctx.shadowBlur = size * 0.22;
    const w = ctx.measureText(txt).width;
    // oro: claro arriba, más intenso abajo, y una franja de brillo que cruza las letras
    const v = ctx.createLinearGradient(0, -size * 0.5, 0, size * 0.5);
    v.addColorStop(0, '#fff8d6'); v.addColorStop(0.45, '#ffd860'); v.addColorStop(0.55, '#f0b429'); v.addColorStop(1, '#ffe7a0');
    ctx.fillStyle = v;
    ctx.fillText(txt, 0, 0);
    ctx.shadowBlur = 0;
    const b = ((t * 0.35) % 1.8) - 0.4;
    const brillo = ctx.createLinearGradient(-w / 2, -size / 2, w / 2, size / 2);
    brillo.addColorStop(clamp(b - 0.08), 'rgba(255,255,255,0)'); brillo.addColorStop(clamp(b), 'rgba(255,255,255,0.75)'); brillo.addColorStop(clamp(b + 0.08), 'rgba(255,255,255,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = clamp(alpha) * 0.55;
    ctx.fillStyle = brillo; ctx.fillText(txt, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = clamp(alpha);
    ctx.lineWidth = Math.max(1, size / 60); ctx.strokeStyle = 'rgba(110,70,8,0.9)';
    ctx.strokeText(txt, 0, 0);
    ctx.restore();
  }
  function texto(ctx, txt, x, y, tam, color = '#fff', opts = {}) {
    const { alpha = 1, fuente = FUENTE_UI, peso = 700, maxW = W - 200, sombra = true, align = 'center', italic = false } = opts;
    if (alpha <= 0 || !txt) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha);
    let size = tam;
    const f = () => `${italic ? 'italic ' : ''}${peso} ${size}px ${fuente}`;
    ctx.font = f();
    while (ctx.measureText(txt).width > maxW && size > 16) { size -= 2; ctx.font = f(); }
    ctx.textAlign = align; ctx.textBaseline = 'middle';
    if (sombra) { ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 3; }
    ctx.fillStyle = color;
    ctx.fillText(txt, x, y);
    ctx.restore();
  }
  // Bloque de texto que se adapta solo a la caja (nunca se sale de la pantalla)
  function cajaTexto(ctx, txt, x, y, w, h, opts = {}) {
    const { max = 52, min = 22, color = '#fff', fuente = FUENTE_TXT, peso = 500, italic = false, alpha = 1, align = 'center', interlineado = 1.32 } = opts;
    if (!txt || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha);
    let size = max, lineas = [];
    const partir = () => {
      ctx.font = `${italic ? 'italic ' : ''}${peso} ${size}px ${fuente}`;
      lineas = [];
      for (const parrafo of String(txt).split('\n')) {
        let actual = '';
        for (const p of parrafo.split(/\s+/)) {
          const prueba = actual ? actual + ' ' + p : p;
          if (ctx.measureText(prueba).width > w && actual) { lineas.push(actual); actual = p; } else actual = prueba;
        }
        lineas.push(actual);
      }
    };
    partir();
    while (lineas.length * size * interlineado > h && size > min) { size -= 2; partir(); }
    const maxLineas = Math.floor(h / (size * interlineado));
    if (lineas.length > maxLineas) { lineas = lineas.slice(0, maxLineas); lineas[lineas.length - 1] = lineas[lineas.length - 1].replace(/\s*\S*$/, '') + '…'; }
    ctx.textAlign = align; ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2;
    ctx.fillStyle = color;
    const alto = lineas.length * size * interlineado;
    let yy = y + (h - alto) / 2;
    const xx = align === 'center' ? x + w / 2 : x;
    for (const l of lineas) { ctx.fillText(l, xx, yy); yy += size * interlineado; }
    ctx.restore();
  }
  function trofeo(ctx, x, y, esc, t, alpha = 1) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha);
    ctx.translate(x, y);
    const giro = Math.cos(t * 1.4);
    ctx.scale(esc * (0.75 + 0.25 * Math.abs(giro)), esc);
    const brillo = 0.5 + 0.35 * giro;
    ctx.shadowColor = 'rgba(255,200,60,0.6)'; ctx.shadowBlur = 50;
    ctx.fillStyle = degradadoOro(ctx, -120, 0, 120, 0, brillo);
    // copa
    ctx.beginPath(); ctx.moveTo(-110, -230); ctx.lineTo(110, -230); ctx.bezierCurveTo(110, -90, 60, -40, 22, -25); ctx.lineTo(-22, -25); ctx.bezierCurveTo(-60, -40, -110, -90, -110, -230); ctx.fill();
    ctx.shadowBlur = 0;
    // asas
    ctx.lineWidth = 18; ctx.strokeStyle = degradadoOro(ctx, -170, 0, 170, 0, brillo);
    ctx.beginPath(); ctx.arc(-118, -165, 50, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(118, -165, 50, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
    // pie y base
    ctx.fillStyle = degradadoOro(ctx, -60, 0, 60, 0, brillo);
    ctx.fillRect(-18, -28, 36, 70);
    ctx.beginPath(); ctx.ellipse(0, 48, 70, 16, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = degradadoOro(ctx, -100, 60, 100, 60, brillo);
    ctx.fillRect(-95, 58, 190, 60);
    ctx.fillStyle = '#1a1206'; ctx.fillRect(-70, 72, 140, 32);
    ctx.fillStyle = '#d4a017'; ctx.font = `800 20px ${FUENTE_TIT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('TRAKETEROS', 0, 89);
    // reflejo
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.ellipse(-50 * giro, -170, 14, 50, 0.15, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function sobre(ctx, x, y, abre, t, alpha = 1) { // abre: 0 cerrado → 1 abierto con la tarjeta fuera
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha);
    ctx.translate(x, y + Math.sin(t * 2) * 6);
    const w = 620, h = 380;
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 20;
    ctx.fillStyle = degradadoOro(ctx, -w / 2, -h / 2, w / 2, h / 2, 0.45);
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.shadowColor = 'transparent';
    // tarjeta que sale
    const sale = easeOut(fase(abre, 0.45, 1));
    if (sale > 0) {
      ctx.fillStyle = '#fffaf0';
      ctx.fillRect(-w / 2 + 40, -h / 2 - sale * 220, w - 80, h - 40);
      ctx.strokeStyle = '#d4a017'; ctx.lineWidth = 4;
      ctx.strokeRect(-w / 2 + 52, -h / 2 - sale * 220 + 12, w - 104, h - 64);
      ctx.fillStyle = '#7a520c'; ctx.font = `900 34px ${FUENTE_TIT}`; ctx.textAlign = 'center';
      ctx.fillText('★ TRAKETEROS ★', 0, -h / 2 - sale * 220 + 70);
    }
    // frente del sobre
    ctx.fillStyle = degradadoOro(ctx, -w / 2, 0, w / 2, h / 2, 0.6);
    ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2 + 30); ctx.lineTo(0, 40); ctx.lineTo(w / 2, -h / 2 + 30); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,60,10,0.6)'; ctx.lineWidth = 3; ctx.stroke();
    // solapa (gira hacia arriba)
    const giro = Math.cos(easeOut(fase(abre, 0, 0.5)) * Math.PI);
    ctx.save();
    ctx.translate(0, -h / 2);
    ctx.scale(1, giro);
    ctx.fillStyle = giro > 0 ? degradadoOro(ctx, -w / 2, 0, w / 2, 200, 0.35) : '#8a6110';
    ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); ctx.lineTo(0, 230); ctx.closePath(); ctx.fill();
    ctx.restore();
    // sello de lacre
    if (abre < 0.25) {
      ctx.fillStyle = '#9b0d1e'; ctx.beginPath(); ctx.arc(0, -h / 2 + 200, 40, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e0b84a'; ctx.font = `900 40px ${FUENTE_TIT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('T', 0, -h / 2 + 202);
    }
    ctx.restore();
  }
  function marcoFoto(ctx, img, x, y, w, h, alpha = 1, zoom = 1) { // foto sin deformar, con marco dorado
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha);
    let iw = img.videoWidth || img.width, ih = img.videoHeight || img.height;
    const s = Math.min(w / iw, h / ih) * zoom;
    iw *= s; ih *= s;
    const ix = x + (w - iw) / 2, iy = y + (h - ih) / 2;
    ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18;
    ctx.fillStyle = degradadoOro(ctx, ix - 14, iy - 14, ix + iw + 14, iy + ih + 14, 0.4);
    ctx.fillRect(ix - 14, iy - 14, iw + 28, ih + 28);
    ctx.shadowColor = 'transparent';
    ctx.drawImage(img, ix, iy, iw, ih);
    ctx.strokeStyle = 'rgba(60,40,5,0.8)'; ctx.lineWidth = 3; ctx.strokeRect(ix, iy, iw, ih);
    ctx.restore();
  }
  function logo(ctx, rec, x, y, tam, alpha = 1) {
    if (!rec.logo || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha);
    ctx.shadowColor = 'rgba(255,200,80,0.6)'; ctx.shadowBlur = 40;
    const s = tam / Math.max(rec.logo.width, rec.logo.height);
    ctx.drawImage(rec.logo, x - rec.logo.width * s / 2, y - rec.logo.height * s / 2, rec.logo.width * s, rec.logo.height * s);
    ctx.restore();
  }
  function negro(ctx, a) { if (a > 0) { ctx.fillStyle = `rgba(0,0,0,${clamp(a)})`; ctx.fillRect(0, 0, W, H); } }

  // =====================================================================
  // ESCENAS
  // =====================================================================
  function escenaIntro(ctx, rec, tl, s) { // s: segundos dentro de la intro (25 s)
    const g = tl.datos.gala;
    ctx.drawImage(rec.fondo, 0, 0);
    const abierto = ease(fase(s, 10, 15)) * (1 - ease(fase(s, 22.2, 24.6)));
    if (abierto > 0.02) {
      logo(ctx, rec, W / 2, 285, 250, g.logo ? fase(s, 12.5, 14.5) * (1 - fase(s, 22.5, 24)) : 0);
      const ap = fase(s, 13.5, 15.5) * (1 - fase(s, 22.5, 24));
      textoOro(ctx, g.introTitulo, W / 2, g.logo ? 520 : 440, 128, s, { alpha: ap, escala: lerp(0.85, 1, easeBack(fase(s, 13.5, 15.5))) });
      textoOro(ctx, g.introAnio, W / 2, g.logo ? 680 : 610, 150, s + 1, { alpha: fase(s, 14.5, 16.5) * (1 - fase(s, 22.5, 24)) });
      texto(ctx, g.introLema, W / 2, g.logo ? 810 : 760, 46, '#f7e7b0', { fuente: FUENTE_TXT, italic: true, peso: 600, alpha: fase(s, 16, 18) * (1 - fase(s, 22.5, 24)) });
      particulas(ctx, s, 140, fase(s, 13, 15));
    }
    telon(ctx, rec, abierto, s, lerp(0.15, 1, fase(s, 2, 6)));
    bambalina(ctx, rec, lerp(0.1, 1, fase(s, 2, 6)));
    focos(ctx, s, fase(s, 2.5, 6) * (s < 10 ? 1 : 0.8), s >= 6 && s < 13 ? 'barrido' : 'centro');
    negro(ctx, 1 - fase(s, 1.2, 4));
  }
  function escenaPremio(ctx, rec, tl, seg, s) {
    const { p, sub, cat, gan, num, total } = seg;
    const datos = tl.datos;
    ctx.drawImage(rec.fondo, 0, 0);
    const abre = ease(fase(s, p.rev[0], p.rev[0] + 1.3)) * (1 - ease(fase(s, p.trans[0] + 0.6, p.trans[1] - 0.2)));
    const nombres = gan.nombres || gan.titulo || cat.titulo;
    // Detrás del telón: revelación + anécdota
    if (abre > 0.02) {
      focos(ctx, s, 0.9, 'lados');
      const enRev = s < p.anec[0];
      const foto = gan.foto ? rec.img[gan.foto] : null;
      if (enRev) {
        const k = s - p.rev[0];
        if (foto) {
          trofeo(ctx, 330, 690, lerp(0.2, 1.05, easeBack(fase(k, 0.6, 1.6))), s, fase(k, 0.6, 1));
          marcoFoto(ctx, foto, W / 2 - 330, 200, 660, 560, fase(k, 1, 1.8), lerp(0.85, 1, easeOut(fase(k, 1, 2))));
          textoOro(ctx, nombres.toUpperCase(), W / 2, 880, 110, s, { alpha: fase(k, 1.6, 2.3), escala: lerp(1.6, 1, easeOut(fase(k, 1.6, 2.4))), maxW: W - 560 });
        } else {
          trofeo(ctx, W / 2, 600, lerp(0.3, 1.5, easeBack(fase(k, 0.5, 1.6))), s, fase(k, 0.5, 1));
          textoOro(ctx, nombres.toUpperCase(), W / 2, 860, 120, s, { alpha: fase(k, 1.6, 2.3), escala: lerp(1.6, 1, easeOut(fase(k, 1.6, 2.4))), maxW: W - 560 });
        }
        texto(ctx, `${cat.emoji} ${cat.titulo.toUpperCase()}`, W / 2, 965, 38, '#f7e7b0', { alpha: fase(k, 2.4, 3), peso: 800 });
        particulas(ctx, s, 90, 1);
      } else {
        // Anécdota: texto, fotos extra y vídeo
        const k = s;
        if (k < sub.texto[1] || (!sub.fotos.length && !sub.clip)) {
          const a = fase(k, sub.texto[0], sub.texto[0] + 0.8) * (1 - fase(k, sub.texto[1] - 0.5, sub.texto[1]));
          const conFoto = Boolean(foto);
          const xT = conFoto ? 760 : 200, wT = conFoto ? 1000 : W - 400;
          if (conFoto) marcoFoto(ctx, foto, 120, 220, 560, 620, a);
          else trofeo(ctx, W - 180, 860, 0.55, s, a * 0.9);
          texto(ctx, `${cat.emoji} ${cat.titulo.toUpperCase()} · ${nombres}`, conFoto ? xT + wT / 2 : W / 2, 230, 34, '#f7e7b0', { alpha: a, peso: 800, maxW: wT });
          textoOro(ctx, (gan.titulo || '').toUpperCase(), conFoto ? xT + wT / 2 : W / 2, 320, 66, s, { alpha: a * fase(k, sub.texto[0] + 0.3, sub.texto[0] + 1.2), maxW: wT, prof: 3 });
          cajaTexto(ctx, gan.descripcion, xT, 380, wT, gan.frase ? 400 : 520, { max: 58, min: 26, color: '#ffffff', fuente: FUENTE_UI, peso: 600, alpha: a * fase(k, sub.texto[0] + 0.8, sub.texto[0] + 1.8) });
          if (gan.frase) cajaTexto(ctx, `«${gan.frase.replace(/^[«"]|[»"]$/g, '')}»`, xT, 800, wT, 150, { max: 58, min: 28, color: '#ffe08a', italic: true, peso: 600, alpha: a * fase(k, sub.texto[0] + 2.5, sub.texto[0] + 3.5) });
          if (gan.menciones) texto(ctx, `${gan.menciones} ${gan.menciones === 1 ? 'mención' : 'menciones'}`, conFoto ? xT + wT / 2 : W / 2, 985, 26, '#d4a017', { alpha: a, peso: 700 });
        }
        for (const f of sub.fotos) {
          if (k < f.a || k >= f.b) continue;
          const img = rec.img[f.id];
          const a = fase(k, f.a, f.a + 0.5) * (1 - fase(k, f.b - 0.5, f.b));
          if (img) marcoFoto(ctx, img, 260, 150, W - 520, 800, a, lerp(1, 1.06, fase(k, f.a, f.b)));
          texto(ctx, nombres, W / 2, 1010, 32, '#f7e7b0', { alpha: a, peso: 800 });
        }
        if (sub.clip && k >= sub.clip.a && k < sub.clip.b) {
          const v = rec.vid[sub.clip.id];
          const a = fase(k, sub.clip.a, sub.clip.a + 0.4) * (1 - fase(k, sub.clip.b - 0.4, sub.clip.b));
          if (v && v.videoWidth) marcoFoto(ctx, v, 200, 130, W - 400, 820, a);
          texto(ctx, `🎥 ${gan.titulo || nombres}`, W / 2, 1015, 30, '#f7e7b0', { alpha: a, peso: 800 });
        }
      }
      confeti(ctx, s - p.rev[0] - 0.4, num * 17, W / 2, H * 0.42);
      confeti(ctx, s - p.rev[0] - 0.7, num * 31, W * 0.25, H * 0.55, 140);
      confeti(ctx, s - p.rev[0] - 0.7, num * 53, W * 0.75, H * 0.55, 140);
    }
    // Delante: el telón y lo que pasa con él cerrado
    const luzSusp = s >= p.susp[0] && s < p.rev[0] ? lerp(1, 0.45, fase(s, p.susp[0], p.susp[0] + 1)) : 1;
    const luzFin = 1 - 0.7 * fase(s, p.trans[0], p.trans[0] + 1.2) * (1 - fase(s, p.trans[1] - 0.8, p.trans[1]));
    telon(ctx, rec, abre, s, Math.min(luzSusp, abre > 0.5 ? 1 : luzFin));
    bambalina(ctx, rec, luzSusp);
    if (s < p.susp[0]) { // Escena 1: presentación
      focos(ctx, s, fase(s, 0, 1.2), 'centro');
      const a = fase(s, 0.6, 1.4) * (1 - fase(s, p.susp[0] - 0.4, p.susp[0]));
      texto(ctx, `PREMIO Nº ${num}`, W / 2, 300, 44, '#ffe08a', { alpha: a, peso: 800, fuente: FUENTE_TIT });
      texto(ctx, cat.emoji, W / 2, 430, 130, '#fff', { alpha: fase(s, 1, 1.8) * (1 - fase(s, p.susp[0] - 0.4, p.susp[0])), sombra: false });
      textoOro(ctx, cat.titulo.toUpperCase(), W / 2, 590, 118, s, { alpha: fase(s, 1.4, 2.4) * (1 - fase(s, p.susp[0] - 0.4, p.susp[0])), escala: lerp(0.9, 1, easeOut(fase(s, 1.4, 2.6))) });
      cajaTexto(ctx, cat.desc, 360, 680, W - 720, 150, { max: 44, min: 26, color: '#f7e7b0', italic: true, peso: 600, alpha: fase(s, 2.4, 3.4) * (1 - fase(s, p.susp[0] - 0.4, p.susp[0])) });
      texto(ctx, `${num} / ${total}`, W / 2, 900, 26, '#b8860b', { alpha: a, peso: 700 });
    } else if (s < p.rev[0]) { // Escena 2: suspense
      const k = s - p.susp[0];
      focos(ctx, s, 0.75, k > 2 ? 'rapido' : 'centro');
      sobre(ctx, W / 2, 470, fase(k, 0.2, 2), s, fase(k, 0, 0.5));
      textoOro(ctx, 'Y EL PREMIO ES PARA...', W / 2, 870, 92, s, { alpha: fase(k, 1.6, 2.4), escala: 1 + 0.03 * Math.sin(s * 12) * fase(k, 2, 3) });
    } else {
      focos(ctx, s, 0.35 * (1 - fase(s, p.trans[0], p.trans[0] + 1)), 'centro');
    }
  }
  function escenaFinal(ctx, rec, tl, seg, s) {
    const g = tl.datos.gala;
    ctx.drawImage(rec.fondo, 0, 0);
    const nTxt = g.finalTextos.length;
    const tResumen = [3, 15];
    const tTextos = [15, 15 + nTxt * 3.5];
    const tCierre = tTextos[1];
    const abre = ease(fase(s, 0, 2.5)) * (1 - ease(fase(s, tCierre + 0.5, tCierre + 4)));
    if (abre > 0.02) {
      focos(ctx, s, 1, 'lados');
      // Resumen de ganadores (cuadrícula que se adapta al número de premios)
      if (s < tResumen[1] + 0.5) {
        const a = fase(s, tResumen[0], tResumen[0] + 1) * (1 - fase(s, tResumen[1] - 0.5, tResumen[1] + 0.3));
        textoOro(ctx, 'LOS GANADORES', W / 2, 205, 70, s, { alpha: a });
        const cats = seg.cats;
        const cols = cats.length > 8 ? 5 : 4, filas = Math.ceil(cats.length / cols);
        const cw = 320, chh = Math.min(250, 760 / filas);
        cats.forEach((cat, i) => {
          const gan = tl.datos.ganadores[cat.id] || {};
          const fila = Math.floor(i / cols), col = i % cols;
          const enFila = Math.min(cols, cats.length - fila * cols);
          const x = W / 2 - (enFila * cw) / 2 + col * cw;
          const y = 270 + fila * chh;
          const ai = a * fase(s, tResumen[0] + 0.5 + i * 0.25, tResumen[0] + 1.1 + i * 0.25);
          const img = gan.foto ? rec.img[gan.foto] : null;
          if (img) marcoFoto(ctx, img, x + 60, y + 6, cw - 120, chh - 92, ai);
          else trofeo(ctx, x + cw / 2, y + chh - 120, Math.min(0.32, chh / 700), s, ai);
          texto(ctx, `${cat.emoji} ${cat.titulo}`, x + cw / 2, y + chh - 64, 21, '#ffe08a', { alpha: ai, peso: 800, maxW: cw - 16 });
          texto(ctx, gan.nombres || gan.titulo || '—', x + cw / 2, y + chh - 34, 24, '#ffffff', { alpha: ai, peso: 800, maxW: cw - 16 });
        });
      }
      // Mensajes finales
      g.finalTextos.forEach((txt, i) => {
        const a0 = tTextos[0] + i * 3.5;
        const a = fase(s, a0, a0 + 0.7) * (1 - fase(s, a0 + 3, a0 + 3.5));
        const ultimo = i === nTxt - 1;
        if (ultimo && g.logo) logo(ctx, rec, W / 2, 380, 300, fase(s, a0, a0 + 0.8) * (1 - fase(s, tCierre + 1, tCierre + 3)));
        if (ultimo) textoOro(ctx, txt, W / 2, g.logo ? 700 : 540, 140, s, { alpha: fase(s, a0, a0 + 0.8) * (1 - fase(s, tCierre + 1, tCierre + 3)) });
        else if (i === 0 || txt === txt.toUpperCase()) textoOro(ctx, txt, W / 2, 540, 96, s, { alpha: a });
        else cajaTexto(ctx, txt, 260, 460, W - 520, 160, { max: 64, color: '#f7e7b0', italic: true, peso: 600, alpha: a });
      });
      lluviaConfeti(ctx, s, 200, fase(s, 2, 4) * (1 - fase(s, tCierre + 2, tCierre + 4)));
      particulas(ctx, s, 120, 1);
    }
    telon(ctx, rec, abre, s, 1);
    bambalina(ctx, rec, 1);
    focos(ctx, s, 0.6 * (1 - fase(s, tCierre + 3, seg.dur - 1)), 'barrido');
    negro(ctx, fase(s, seg.dur - 2.2, seg.dur - 0.2));
  }

  function dibujar(ctx, rec, tl, t) {
    const seg = segEn(tl, t);
    const s = t - seg.inicio;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    if (seg.tipo === 'intro') escenaIntro(ctx, rec, tl, s);
    else if (seg.tipo === 'premio') escenaPremio(ctx, rec, tl, seg, s);
    else escenaFinal(ctx, rec, tl, seg, s);
    ctx.restore();
  }

  // El vídeo de una anécdota tiene que estar en el fotograma exacto antes de dibujar
  async function prepararFotograma(rec, tl, t) {
    const seg = segEn(tl, t);
    if (seg.tipo !== 'premio' || !seg.sub.clip) return;
    const s = t - seg.inicio, c = seg.sub.clip;
    if (s < c.a || s >= c.b) return;
    const v = rec.vid[c.id];
    if (!v) return;
    const objetivo = Math.min(v.duration - 0.05, s - c.a);
    if (Math.abs(v.currentTime - objetivo) < 0.004) return;
    await new Promise((ok) => {
      const fin = () => { v.removeEventListener('seeked', fin); ok(); };
      v.addEventListener('seeked', fin);
      v.currentTime = objetivo;
      setTimeout(fin, 1500);
    });
  }

  // =====================================================================
  // SONIDO: música original y efectos sintetizados
  // =====================================================================
  const cacheSonidos = new Map();
  function bufferRuido(ctx, seg = 2) {
    const b = ctx.createBuffer(2, Math.floor(SR * seg), SR);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    return b;
  }
  function datosAplausos(seg, densidad) { // aplausos: miles de palmadas sueltas
    const k = `apl${seg}-${densidad}`;
    if (cacheSonidos.has(k)) return cacheSonidos.get(k);
    const n = Math.floor(SR * seg);
    const L = new Float32Array(n), R = new Float32Array(n);
    const r = rnd(4242);
    const palmadas = Math.floor(seg * densidad);
    for (let p = 0; p < palmadas; p++) {
      const ini = Math.floor(r() * n);
      const largo = Math.floor(SR * (0.006 + r() * 0.012));
      const amp = 0.25 + r() * 0.75;
      const pan = r();
      const tono = 0.3 + r() * 0.6; // filtro paso alto barato: diferencia de muestras
      let prev = 0;
      for (let i = 0; i < largo && ini + i < n; i++) {
        const env = Math.exp(-i / (largo * 0.28));
        const ruido = r() * 2 - 1;
        const s = (ruido - prev * tono) * env * amp;
        prev = ruido;
        L[ini + i] += s * (1 - pan * 0.6);
        R[ini + i] += s * (0.4 + pan * 0.6);
      }
    }
    const out = { L, R };
    cacheSonidos.set(k, out);
    return out;
  }
  function datosRedoble(seg) {
    const k = `red${seg}`;
    if (cacheSonidos.has(k)) return cacheSonidos.get(k);
    const n = Math.floor(SR * seg);
    const L = new Float32Array(n), R = new Float32Array(n);
    const r = rnd(77);
    const golpes = Math.floor(seg * 26);
    for (let gI = 0; gI < golpes; gI++) {
      const t0 = gI / 26 + (r() - 0.5) * 0.006;
      const ini = Math.floor(t0 * SR);
      const cres = 0.25 + 0.75 * (gI / golpes);
      const amp = (gI % 2 ? 0.75 : 1) * cres * (0.8 + r() * 0.2);
      const largo = Math.floor(SR * 0.09);
      for (let i = 0; i < largo && ini + i < n; i++) {
        const tt = i / SR;
        const s = ((r() * 2 - 1) * Math.exp(-tt * 38) * 0.8 + Math.sin(2 * Math.PI * 190 * tt) * Math.exp(-tt * 55) * 0.6) * amp;
        L[ini + i] += s * 0.55; R[ini + i] += s * 0.5;
      }
    }
    const out = { L, R };
    cacheSonidos.set(k, out);
    return out;
  }
  function ponerDatos(ctx, dest, datos, cuando, vol) {
    const b = ctx.createBuffer(2, datos.L.length, SR);
    b.copyToChannel(datos.L, 0); b.copyToChannel(datos.R, 1);
    const s = ctx.createBufferSource(); s.buffer = b;
    const g = ctx.createGain(); g.gain.value = vol;
    s.connect(g).connect(dest);
    s.start(Math.max(0, cuando));
    return g;
  }
  function aplausos(ctx, dest, ruido, cuando, dur, vol) {
    if (dur <= 0) return;
    const datos = datosAplausos(8, 420);
    const b = ctx.createBuffer(2, datos.L.length, SR);
    b.copyToChannel(datos.L, 0); b.copyToChannel(datos.R, 1);
    const s = ctx.createBufferSource(); s.buffer = b; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1700; f.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, cuando);
    g.gain.linearRampToValueAtTime(vol, cuando + 0.35);
    g.gain.setValueAtTime(vol, cuando + Math.max(0.4, dur - 1.6));
    g.gain.linearRampToValueAtTime(0, cuando + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(Math.max(0, cuando), (cuando * 1.37) % 7); s.stop(cuando + dur + 0.1);
    // gritos y vítores de fondo
    const v = ctx.createBufferSource(); v.buffer = ruido; v.loop = true;
    const vf = ctx.createBiquadFilter(); vf.type = 'bandpass'; vf.frequency.value = 900; vf.Q.value = 2;
    const vg = ctx.createGain(); vg.gain.setValueAtTime(0, cuando); vg.gain.linearRampToValueAtTime(vol * 0.18, cuando + 0.5); vg.gain.linearRampToValueAtTime(0, cuando + dur);
    v.connect(vf).connect(vg).connect(dest); v.start(Math.max(0, cuando)); v.stop(cuando + dur + 0.1);
  }
  function murmullo(ctx, dest, ruido, cuando, dur, vol) {
    if (dur <= 0) return;
    const r = rnd(Math.floor(cuando * 1000) + 5);
    for (const fr of [420, 780, 1300]) {
      const s = ctx.createBufferSource(); s.buffer = ruido; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = fr; f.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, cuando);
      for (let tt = 0; tt < dur; tt += 0.14) g.gain.linearRampToValueAtTime(vol * (0.25 + 0.75 * r()) * Math.min(1, tt / 1.5, (dur - tt) / 1.5), cuando + tt);
      g.gain.linearRampToValueAtTime(0, cuando + dur);
      s.connect(f).connect(g).connect(dest); s.start(Math.max(0, cuando), r() * 1.5); s.stop(cuando + dur + 0.1);
    }
  }
  function zumbidoTelon(ctx, dest, ruido, cuando, dur, vol) { // "whoosh" del telón
    const s = ctx.createBufferSource(); s.buffer = ruido; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1;
    f.frequency.setValueAtTime(300, cuando); f.frequency.exponentialRampToValueAtTime(2400, cuando + dur * 0.6); f.frequency.exponentialRampToValueAtTime(500, cuando + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, cuando); g.gain.linearRampToValueAtTime(vol, cuando + dur * 0.4); g.gain.linearRampToValueAtTime(0, cuando + dur);
    s.connect(f).connect(g).connect(dest); s.start(Math.max(0, cuando)); s.stop(cuando + dur + 0.1);
  }
  function platillo(ctx, dest, ruido, cuando, vol) {
    const s = ctx.createBufferSource(); s.buffer = ruido; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 4500;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, cuando); g.gain.exponentialRampToValueAtTime(0.001, cuando + 3);
    s.connect(f).connect(g).connect(dest); s.start(Math.max(0, cuando)); s.stop(cuando + 3.1);
    bombo(ctx, dest, cuando, vol * 1.2);
  }
  function bombo(ctx, dest, cuando, vol) { // timbal / bombo
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, cuando); o.frequency.exponentialRampToValueAtTime(42, cuando + 0.5);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, cuando); g.gain.exponentialRampToValueAtTime(0.001, cuando + 1.2);
    o.connect(g).connect(dest); o.start(Math.max(0, cuando)); o.stop(cuando + 1.3);
  }
  function pop(ctx, dest, ruido, cuando, vol) { // estallido del confeti
    const s = ctx.createBufferSource(); s.buffer = ruido;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2500; f.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, cuando); g.gain.exponentialRampToValueAtTime(0.001, cuando + 0.25);
    s.connect(f).connect(g).connect(dest); s.start(Math.max(0, cuando), Math.random()); s.stop(cuando + 0.3);
  }

  // ---- Música original de ceremonia (re mayor, acordes I–V–vi–IV) ----
  const NOTA = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const ACORDES = [[50, 57, 62, 66, 69], [45, 57, 61, 64, 69], [47, 59, 62, 66, 71], [43, 55, 59, 62, 67]]; // D, A, Bm, G
  const MELODIA = [74, 76, 78, 81, 78, 76, 74, 73, 74, 69, 71, 73, 74, 78, 76, 74]; // fanfarria
  function pad(ctx, dest, notas, cuando, dur, vol, brillo = 1400) {
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = brillo; f.Q.value = 0.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, cuando); g.gain.linearRampToValueAtTime(vol, cuando + 0.5);
    g.gain.setValueAtTime(vol, cuando + Math.max(0.6, dur - 0.6)); g.gain.linearRampToValueAtTime(0, cuando + dur + 0.4);
    f.connect(g).connect(dest);
    for (const m of notas) for (const det of [-7, 0, 7]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = NOTA(m); o.detune.value = det;
      const og = ctx.createGain(); og.gain.value = 0.06;
      o.connect(og).connect(f); o.start(Math.max(0, cuando)); o.stop(cuando + dur + 0.5);
    }
  }
  function metal(ctx, dest, m, cuando, dur, vol) { // trompeta sintética
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = NOTA(m);
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = NOTA(m) * 1.002;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(500, cuando); f.frequency.linearRampToValueAtTime(3200, cuando + 0.08); f.frequency.linearRampToValueAtTime(1800, cuando + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, cuando); g.gain.linearRampToValueAtTime(vol, cuando + 0.04); g.gain.setValueAtTime(vol * 0.8, cuando + dur * 0.8); g.gain.linearRampToValueAtTime(0, cuando + dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    o.connect(f); o2.connect(g2).connect(f); f.connect(g).connect(dest);
    o.start(Math.max(0, cuando)); o2.start(Math.max(0, cuando)); o.stop(cuando + dur + 0.05); o2.stop(cuando + dur + 0.05);
  }
  function campana(ctx, dest, m, cuando, vol) {
    for (const [mul, a] of [[1, 1], [2.76, 0.4], [5.4, 0.15]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = NOTA(m) * mul;
      const g = ctx.createGain(); g.gain.setValueAtTime(vol * a, cuando); g.gain.exponentialRampToValueAtTime(0.0005, cuando + 1.6);
      o.connect(g).connect(dest); o.start(Math.max(0, cuando)); o.stop(cuando + 1.7);
    }
  }
  // tipo: 'solemne' (pads), 'fanfarria' (metales + timbales), 'fiesta' (rápida, con campanas), 'tension' (pedal grave)
  function musica(ctx, dest, tipo, desde, hasta, vol) {
    const dur = hasta - desde;
    if (dur <= 0.2 || vol <= 0) return;
    const beat = tipo === 'fiesta' ? 60 / 116 : 60 / 72;
    const compas = beat * 4;
    if (tipo === 'tension') {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = NOTA(38);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, desde); g.gain.linearRampToValueAtTime(vol * 0.5, desde + 1); g.gain.linearRampToValueAtTime(vol * 0.8, hasta - 0.1); g.gain.linearRampToValueAtTime(0, hasta);
      o.connect(f).connect(g).connect(dest); o.start(Math.max(0, desde)); o.stop(hasta + 0.1);
      return;
    }
    let i = 0;
    for (let t = desde; t < hasta - 0.3; t += compas, i++) {
      const ac = ACORDES[i % 4];
      const d = Math.min(compas, hasta - t);
      pad(ctx, dest, ac.slice(1), t, d, vol * (tipo === 'solemne' ? 0.55 : 0.7), tipo === 'solemne' ? 1100 : 2000);
      pad(ctx, dest, [ac[0] - 12], t, d, vol * 0.6, 500);
      if (tipo !== 'solemne') {
        bombo(ctx, dest, t, vol * 0.9);
        if (tipo === 'fiesta') for (let b = 1; b < 4; b++) bombo(ctx, dest, t + b * beat, vol * 0.45);
        for (let n = 0; n < 4 && t + n * beat < hasta; n++) {
          const m = MELODIA[(i * 4 + n) % MELODIA.length];
          metal(ctx, dest, m, t + n * beat, beat * 0.92, vol * 0.33);
          if (tipo === 'fiesta') { campana(ctx, dest, m + 12, t + n * beat, vol * 0.16); campana(ctx, dest, ac[2] + 24, t + (n + 0.5) * beat, vol * 0.1); }
        }
      }
    }
  }
  function musicaPropia(ctx, dest, rec, inicioGlobal, desde, hasta, vol) { // archivo subido por el admin, en bucle
    if (!rec.musica || vol <= 0) return;
    const s = ctx.createBufferSource(); s.buffer = rec.musica; s.loop = true;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, desde); g.gain.linearRampToValueAtTime(vol * 0.7, desde + 0.8);
    g.gain.setValueAtTime(vol * 0.7, Math.max(desde + 0.8, hasta - 0.8)); g.gain.linearRampToValueAtTime(0, hasta);
    s.connect(g).connect(dest);
    s.start(Math.max(0, desde), (inicioGlobal + desde) % rec.musica.duration); s.stop(hasta + 0.05);
  }

  // Audio de UN segmento (intro, un premio o el final): se genera por partes para no gastar memoria
  async function audioSegmento(tl, rec, seg) {
    const g = tl.datos.gala;
    const n = Math.ceil(seg.dur * SR);
    const ctx = new OfflineAudioContext(2, n, SR);
    const master = ctx.createDynamicsCompressor();
    master.threshold.value = -10; master.ratio.value = 4;
    master.connect(ctx.destination);
    const mus = ctx.createGain(); mus.gain.value = g.volMusica; mus.connect(master);
    const fx = ctx.createGain(); fx.gain.value = g.volEfectos; fx.connect(master);
    const ruido = bufferRuido(ctx, 2);
    const ap = g.aplausos;
    const M = (tipo, a, b, v = 1) => (rec.musica ? musicaPropia(ctx, mus, rec, seg.inicio, a, b, v) : musica(ctx, mus, tipo, a, b, v));
    if (seg.tipo === 'intro') {
      murmullo(ctx, fx, ruido, 0, 11, 0.5);
      M('solemne', 3, 13, 0.8);
      zumbidoTelon(ctx, fx, ruido, 10, 4.5, 0.45);
      M('fanfarria', 13, 22.5, 1);
      platillo(ctx, fx, ruido, 13.4, 0.35);
      if (ap) aplausos(ctx, fx, ruido, 20, 5, 0.9);
      zumbidoTelon(ctx, fx, ruido, 22.2, 2.6, 0.35);
    } else if (seg.tipo === 'premio') {
      const p = seg.p;
      M('solemne', 0, p.susp[0] + 0.5, 0.75);
      bombo(ctx, fx, 1.4, 0.5);
      murmullo(ctx, fx, ruido, 0, p.susp[0], 0.18);
      // suspense: papel del sobre + redoble + pedal grave
      pop(ctx, fx, ruido, p.susp[0] + 0.3, 0.15);
      if (!rec.musica) musica(ctx, mus, 'tension', p.susp[0], p.rev[0], 0.8);
      const red = p.rev[0] - (p.susp[0] + 2);
      ponerDatos(ctx, fx, datosRedoble(Math.max(1, red)), p.susp[0] + 2, 0.9);
      // revelación: platillo, telón, confeti, aplausos y fanfarria
      platillo(ctx, fx, ruido, p.rev[0], 0.5);
      zumbidoTelon(ctx, fx, ruido, p.rev[0], 1.4, 0.5);
      pop(ctx, fx, ruido, p.rev[0] + 0.4, 0.6); pop(ctx, fx, ruido, p.rev[0] + 0.7, 0.45); pop(ctx, fx, ruido, p.rev[0] + 0.75, 0.45);
      if (ap) aplausos(ctx, fx, ruido, p.rev[0] + 0.3, 6.5, 1);
      M('fanfarria', p.rev[0], p.anec[0] + 1, 1);
      M('solemne', p.anec[0] + 0.5, p.trans[0] + 0.5, 0.45);
      // audio del vídeo de la anécdota
      if (seg.sub.clip && rec.audioClip[seg.sub.clip.id]) {
        const s = ctx.createBufferSource(); s.buffer = rec.audioClip[seg.sub.clip.id];
        const cg = ctx.createGain(); cg.gain.value = 1;
        s.connect(cg).connect(master);
        s.start(seg.sub.clip.a, 0, seg.sub.clip.b - seg.sub.clip.a);
      }
      if (ap) aplausos(ctx, fx, ruido, p.trans[0], seg.dur - p.trans[0], 0.8);
      zumbidoTelon(ctx, fx, ruido, p.trans[0] + 0.5, 2, 0.35);
    } else {
      zumbidoTelon(ctx, fx, ruido, 0, 2.5, 0.45);
      if (ap) aplausos(ctx, fx, ruido, 0.5, 4, 0.9);
      M('fiesta', 0.5, seg.dur - 3, 1);
      pop(ctx, fx, ruido, 2, 0.4);
      const cierre = 15 + g.finalTextos.length * 3.5;
      if (ap) aplausos(ctx, fx, ruido, cierre, seg.dur - cierre - 0.5, 1);
      zumbidoTelon(ctx, fx, ruido, cierre + 0.5, 3.5, 0.4);
    }
    return ctx.startRendering();
  }

  // =====================================================================
  // MP4 (muxer propio: ftyp + moov + mdat, H.264 y AAC/Opus)
  // =====================================================================
  const enc = new TextEncoder();
  function u32(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
  function u16(n) { return [(n >>> 8) & 255, n & 255]; }
  function u64(n) { const hi = Math.floor(n / 4294967296), lo = n >>> 0; return [...u32(hi), ...u32(lo)]; }
  function caja(tipo, ...partes) {
    const cuerpo = [];
    for (const p of partes) { if (p instanceof Uint8Array) cuerpo.push(...p); else cuerpo.push(...p); }
    return new Uint8Array([...u32(8 + cuerpo.length), ...enc.encode(tipo), ...cuerpo]);
  }
  function cajaCompleta(tipo, version, flags, ...partes) { return caja(tipo, [version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...partes); }
  const MATRIZ = [...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)];
  function concat(lista) { let n = 0; for (const a of lista) n += a.length; const out = new Uint8Array(n); let o = 0; for (const a of lista) { out.set(a, o); o += a.length; } return out; }

  function crearMuxer({ ancho, alto, audio }) {
    const vid = { muestras: [], desc: null };
    const aud = { muestras: [], desc: null };
    return {
      video(chunk, meta) {
        if (meta?.decoderConfig?.description && !vid.desc) vid.desc = new Uint8Array(meta.decoderConfig.description instanceof ArrayBuffer ? meta.decoderConfig.description : meta.decoderConfig.description.buffer.slice(meta.decoderConfig.description.byteOffset, meta.decoderConfig.description.byteOffset + meta.decoderConfig.description.byteLength));
        const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
        vid.muestras.push({ d, key: chunk.type === 'key', pts: chunk.timestamp, dur: chunk.duration || 1e6 / FPS });
      },
      audio(chunk, meta) {
        if (meta?.decoderConfig?.description && !aud.desc) { const x = meta.decoderConfig.description; aud.desc = new Uint8Array(x instanceof ArrayBuffer ? x : x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength)); }
        const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
        aud.muestras.push({ d, pts: chunk.timestamp, dur: chunk.duration || (1024 / SR) * 1e6 });
      },
      terminar() {
        if (!vid.desc) throw new Error('El codificador de vídeo no ha dado su configuración (avcC).');
        const VTS = 90000;
        const vDur = Math.round(vid.muestras.reduce((s, m) => s + m.dur, 0) * VTS / 1e6);
        const aDurS = aud.muestras.reduce((s, m) => s + Math.round(m.dur * SR / 1e6), 0);
        const durMs = Math.max(Math.round(vDur / VTS * 1000), Math.round(aDurS / SR * 1000));
        const ftyp = caja('ftyp', enc.encode('isom'), u32(512), enc.encode('isomiso2avc1mp41'));
        const tablaTiempos = (lista, escala) => { // runs de (cuenta, delta)
          const runs = [];
          for (const m of lista) { const d = Math.round(m.dur * escala / 1e6); const u = runs[runs.length - 1]; if (u && u[1] === d) u[0]++; else runs.push([1, d]); }
          return cajaCompleta('stts', 0, 0, u32(runs.length), ...runs.map(([c, d]) => [...u32(c), ...u32(d)]));
        };
        const construirMoov = (offsets) => {
          // ---- pista de vídeo ----
          const dtsVid = []; let acc = 0;
          for (const m of vid.muestras) { dtsVid.push(acc); acc += m.dur; }
          const baseP = vid.muestras.length ? Math.min(...vid.muestras.map((m) => m.pts)) : 0;
          const offsetsCts = vid.muestras.map((m, i) => Math.round((m.pts - baseP - dtsVid[i]) * VTS / 1e6));
          const hayCtts = offsetsCts.some((x) => x !== 0);
          const avc1 = caja('avc1', [0, 0, 0, 0, 0, 0], u16(1), u16(0), u16(0), u32(0), u32(0), u32(0), u16(ancho), u16(alto), u32(0x00480000), u32(0x00480000), u32(0), u16(1), new Uint8Array(32), u16(0x0018), u16(0xffff), caja('avcC', vid.desc));
          const stblV = caja('stbl',
            cajaCompleta('stsd', 0, 0, u32(1), avc1),
            tablaTiempos(vid.muestras, VTS),
            ...(hayCtts ? [cajaCompleta('ctts', 1, 0, u32(offsetsCts.length), ...offsetsCts.map((o) => [...u32(1), ...u32(o >>> 0)]))] : []),
            cajaCompleta('stss', 0, 0, u32(vid.muestras.filter((m) => m.key).length), ...vid.muestras.map((m, i) => (m.key ? u32(i + 1) : [])).filter((x) => x.length)),
            cajaCompleta('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1)),
            cajaCompleta('stsz', 0, 0, u32(0), u32(vid.muestras.length), ...vid.muestras.map((m) => u32(m.d.length))),
            cajaCompleta('co64', 0, 0, u32(vid.muestras.length), ...offsets.v.map((o) => u64(o)))
          );
          const trakV = caja('trak',
            cajaCompleta('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(durMs), u32(0), u32(0), u16(0), u16(0), u16(0), u16(0), MATRIZ, u32(ancho << 16), u32(alto << 16)),
            caja('mdia',
              cajaCompleta('mdhd', 0, 0, u32(0), u32(0), u32(VTS), u32(vDur), u16(0x55c4), u16(0)),
              cajaCompleta('hdlr', 0, 0, u32(0), enc.encode('vide'), u32(0), u32(0), u32(0), enc.encode('VideoHandler\0')),
              caja('minf', cajaCompleta('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0)), caja('dinf', cajaCompleta('dref', 0, 0, u32(1), cajaCompleta('url ', 0, 1))), stblV)));
          // ---- pista de audio ----
          let trakA = new Uint8Array(0);
          if (aud.muestras.length) {
            let entrada;
            if (audio.codec === 'aac') {
              const asc = aud.desc && aud.desc.length ? aud.desc : new Uint8Array([0x11, 0x90]); // AAC-LC, 48 kHz, estéreo
              const dsi = [0x05, asc.length, ...asc];
              const dcd = [0x04, 13 + dsi.length, 0x40, 0x15, 0, 0, 0, ...u32(audio.bitrate), ...u32(audio.bitrate), ...dsi];
              const esd = [0x03, 3 + dcd.length + 3, ...u16(2), 0, ...dcd, 0x06, 1, 0x02];
              entrada = caja('mp4a', [0, 0, 0, 0, 0, 0], u16(1), u32(0), u32(0), u16(2), u16(16), u16(0), u16(0), u32(SR << 16 >>> 0), cajaCompleta('esds', 0, 0, esd));
            } else { // Opus (reserva si el navegador no sabe AAC)
              const dOps = caja('dOps', [0, 2], u16(312), u32(SR), u16(0), [0]);
              entrada = caja('Opus', [0, 0, 0, 0, 0, 0], u16(1), u32(0), u32(0), u16(2), u16(16), u16(0), u16(0), u32(SR << 16 >>> 0), dOps);
            }
            const stblA = caja('stbl',
              cajaCompleta('stsd', 0, 0, u32(1), entrada),
              tablaTiempos(aud.muestras, SR),
              cajaCompleta('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1)),
              cajaCompleta('stsz', 0, 0, u32(0), u32(aud.muestras.length), ...aud.muestras.map((m) => u32(m.d.length))),
              cajaCompleta('co64', 0, 0, u32(aud.muestras.length), ...offsets.a.map((o) => u64(o)))
            );
            trakA = caja('trak',
              cajaCompleta('tkhd', 0, 3, u32(0), u32(0), u32(2), u32(0), u32(durMs), u32(0), u32(0), u16(0), u16(1), u16(0x0100), u16(0), MATRIZ, u32(0), u32(0)),
              caja('mdia',
                cajaCompleta('mdhd', 0, 0, u32(0), u32(0), u32(SR), u32(aDurS), u16(0x55c4), u16(0)),
                cajaCompleta('hdlr', 0, 0, u32(0), enc.encode('soun'), u32(0), u32(0), u32(0), enc.encode('SoundHandler\0')),
                caja('minf', cajaCompleta('smhd', 0, 0, u16(0), u16(0)), caja('dinf', cajaCompleta('dref', 0, 0, u32(1), cajaCompleta('url ', 0, 1))), stblA)));
          }
          const mvhd = cajaCompleta('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(durMs), u32(0x00010000), u16(0x0100), u16(0), u32(0), u32(0), MATRIZ, new Uint8Array(24), u32(3));
          return caja('moov', mvhd, trakV, trakA);
        };
        // Orden en mdat: vídeo y audio intercalados por tiempo (mejor para reproductores de TV)
        const todas = [
          ...vid.muestras.map((m, i) => ({ m, tipo: 'v', i, t: m.pts })),
          ...aud.muestras.map((m, i) => ({ m, tipo: 'a', i, t: m.pts }))
        ].sort((a, b) => a.t - b.t || (a.tipo === 'v' ? -1 : 1));
        const tamMdat = todas.reduce((s, x) => s + x.m.d.length, 0);
        const cabMdat = tamMdat + 8 > 0xffffffff ? 16 : 8;
        const ceros = { v: vid.muestras.map(() => 0), a: aud.muestras.map(() => 0) };
        const tamMoov = construirMoov(ceros).length;
        let pos = ftyp.length + tamMoov + cabMdat;
        const offs = { v: [], a: [] };
        for (const x of todas) { offs[x.tipo][x.i] = pos; pos += x.m.d.length; }
        const moov = construirMoov(offs);
        const cab = cabMdat === 8 ? new Uint8Array([...u32(tamMdat + 8), ...enc.encode('mdat')]) : new Uint8Array([...u32(1), ...enc.encode('mdat'), ...u64(tamMdat + 16)]);
        return new Blob([ftyp, moov, cab, ...todas.map((x) => x.m.d)], { type: 'video/mp4' });
      }
    };
  }

  // =====================================================================
  // EXPORTAR A MP4
  // =====================================================================
  async function soporte() {
    if (!('VideoEncoder' in window) || !('AudioEncoder' in window)) return { ok: false, motivo: 'Este navegador no puede generar vídeo. Usa Google Chrome o Microsoft Edge actualizados en un ordenador.' };
    const v = await VideoEncoder.isConfigSupported(configVideo()).catch(() => ({ supported: false }));
    if (!v.supported) return { ok: false, motivo: 'Este navegador no sabe codificar H.264. Usa Google Chrome o Microsoft Edge en un ordenador.' };
    const aac = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 }).catch(() => ({ supported: false }));
    if (aac.supported) return { ok: true, audio: 'aac' };
    const opus = await AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: SR, numberOfChannels: 2, bitrate: 160000 }).catch(() => ({ supported: false }));
    return opus.supported ? { ok: true, audio: 'opus', aviso: 'Este navegador no codifica AAC: el sonido irá en Opus (algunas teles no lo leen). En Chrome/Edge de Windows sale en AAC.' } : { ok: false, motivo: 'Este navegador no puede codificar el sonido.' };
  }
  function configVideo() {
    return { codec: 'avc1.640028', width: W, height: H, bitrate: 6_000_000, framerate: FPS, avc: { format: 'avc' }, latencyMode: 'quality', hardwareAcceleration: 'no-preference' };
  }

  // segs: lista de segmentos a exportar (todos = gala completa, uno = premio individual)
  async function exportar(tl, rec, { segs = tl.segs, onProgreso = () => {}, cancelado = () => false } = {}) {
    const sop = await soporte();
    if (!sop.ok) throw new Error(sop.motivo);
    const desde = segs[0].inicio;
    const hasta = segs[segs.length - 1].inicio + segs[segs.length - 1].dur;
    const total = Math.round((hasta - desde) * FPS);
    const muxer = crearMuxer({ ancho: W, alto: H, audio: { codec: sop.audio, bitrate: 192000 } });
    let fallo = null;

    // 1) Sonido (por segmentos)
    onProgreso({ fase: 'Añadiendo efectos de sonido...', p: 0.01 });
    const aEnc = new AudioEncoder({ output: (c, m) => muxer.audio(c, m), error: (e) => { fallo = e; } });
    aEnc.configure(sop.audio === 'aac' ? { codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 } : { codec: 'opus', sampleRate: SR, numberOfChannels: 2, bitrate: 160000 });
    let muestraGlobal = 0;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      onProgreso({ fase: s.tipo === 'intro' ? 'Componiendo la música de la introducción...' : s.tipo === 'final' ? 'Componiendo la música final...' : `Añadiendo efectos de sonido (premio ${s.num} de ${s.total})...`, p: 0.01 + 0.07 * (i / segs.length) });
      const buf = await audioSegmento(tl, rec, s);
      const L = buf.getChannelData(0), R = buf.getChannelData(1);
      const paso = 4800;
      for (let o = 0; o < L.length; o += paso) {
        const n = Math.min(paso, L.length - o);
        const plano = new Float32Array(n * 2);
        plano.set(L.subarray(o, o + n), 0); plano.set(R.subarray(o, o + n), n);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(muestraGlobal / SR * 1e6), data: plano });
        aEnc.encode(ad); ad.close();
        muestraGlobal += n;
      }
      if (cancelado()) throw new Error('Cancelado');
    }
    await aEnc.flush();
    if (fallo) throw fallo;

    // 2) Imagen, fotograma a fotograma
    const lienzo = document.createElement('canvas');
    lienzo.width = W; lienzo.height = H;
    const ctx = lienzo.getContext('2d', { alpha: false, willReadFrequently: false });
    const vEnc = new VideoEncoder({ output: (c, m) => muxer.video(c, m), error: (e) => { fallo = e; } });
    vEnc.configure(configVideo());
    let ultimoMsg = 0;
    const t0 = performance.now();
    for (let i = 0; i < total; i++) {
      if (fallo) throw fallo;
      if (cancelado()) { vEnc.close(); throw new Error('Cancelado'); }
      const t = desde + i / FPS;
      await prepararFotograma(rec, tl, t);
      dibujar(ctx, rec, tl, t);
      const vf = new VideoFrame(lienzo, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      vEnc.encode(vf, { keyFrame: i % (FPS * 2) === 0 });
      vf.close();
      while (vEnc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
      if (i - ultimoMsg >= 15 || i === total - 1) {
        ultimoMsg = i;
        const seg = segEn(tl, t);
        const pasado = (performance.now() - t0) / 1000;
        const quedan = pasado / (i + 1) * (total - i - 1);
        const fase2 = seg.tipo === 'intro' ? (t - seg.inicio < 10 ? 'Preparando el escenario...' : t - seg.inicio < 15 ? 'Abriendo el telón...' : 'Generando la introducción...')
          : seg.tipo === 'premio' ? `Renderizando premio ${seg.num} de ${seg.total}...` : 'Generando los créditos finales...';
        onProgreso({ fase: fase2, p: 0.08 + 0.88 * (i / total), quedan, fotograma: i + 1, total });
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await vEnc.flush();
    vEnc.close();
    if (fallo) throw fallo;
    onProgreso({ fase: 'Exportando vídeo MP4...', p: 0.97 });
    const blob = muxer.terminar();
    onProgreso({ fase: '¡Vídeo preparado!', p: 1 });
    return { blob, duracion: hasta - desde, audio: sop.audio, aviso: sop.aviso || null };
  }

  // =====================================================================
  // VISTA PREVIA (en tiempo real, con sonido)
  // =====================================================================
  function crearReproductor(lienzo, tl, rec) {
    const ctx = lienzo.getContext('2d');
    let actx = null, inicioCtx = 0, inicioT = 0, rango = [0, tl.duracion], reproduciendo = false, raf = 0, fuentes = [];
    const buffers = new Map();
    const estado = { t: 0, onTiempo: () => {}, onFin: () => {} };
    async function prepararAudio(segs, onMsg) {
      for (let i = 0; i < segs.length; i++) {
        if (buffers.has(segs[i])) continue;
        onMsg && onMsg(`Preparando sonido ${i + 1}/${segs.length}...`);
        buffers.set(segs[i], await audioSegmento(tl, rec, segs[i]));
      }
    }
    function pararFuentes() { for (const f of fuentes) { try { f.stop(); } catch { /* ya parada */ } } fuentes = []; Object.values(rec.vid).forEach((v) => v.pause()); }
    function frame() {
      if (!reproduciendo) return;
      const t = inicioT + (actx.currentTime - inicioCtx);
      if (t >= rango[1]) { pausar(); estado.t = rango[1]; estado.onFin(); return; }
      estado.t = t;
      sincronizarVideos(t);
      dibujar(ctx, rec, tl, t);
      estado.onTiempo(t);
      raf = requestAnimationFrame(frame);
    }
    function sincronizarVideos(t) {
      const seg = segEn(tl, t);
      for (const [id, v] of Object.entries(rec.vid)) {
        const activo = seg.tipo === 'premio' && seg.sub.clip && seg.sub.clip.id === id && t - seg.inicio >= seg.sub.clip.a && t - seg.inicio < seg.sub.clip.b;
        if (!activo) { if (!v.paused) v.pause(); continue; }
        const obj = t - seg.inicio - seg.sub.clip.a;
        if (Math.abs(v.currentTime - obj) > 0.3) v.currentTime = obj;
        if (v.paused) v.play().catch(() => {});
      }
    }
    async function reproducir(desde, hasta, onMsg) {
      pausar();
      rango = [desde, hasta];
      const segs = tl.segs.filter((s) => s.inicio + s.dur > desde && s.inicio < hasta);
      await prepararAudio(segs, onMsg);
      actx = actx || new AudioContext({ sampleRate: SR });
      await actx.resume();
      inicioCtx = actx.currentTime + 0.1; inicioT = desde;
      for (const s of segs) {
        const src = actx.createBufferSource(); src.buffer = buffers.get(s); src.connect(actx.destination);
        const cuando = inicioCtx + Math.max(0, s.inicio - desde);
        src.start(cuando, Math.max(0, desde - s.inicio));
        fuentes.push(src);
      }
      reproduciendo = true;
      raf = requestAnimationFrame(frame);
    }
    function pausar() { reproduciendo = false; cancelAnimationFrame(raf); pararFuentes(); }
    function ver(t) { estado.t = t; dibujar(ctx, rec, tl, t); estado.onTiempo(t); }
    return { reproducir, pausar, ver, estado, get reproduciendo() { return reproduciendo; } };
  }

  window.PremiosGala = { W, H, FPS, construir, cargarRecursos, dibujar, exportar, soporte, crearReproductor, audioSegmento, segEn };
})();
