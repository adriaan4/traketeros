// =====================================================================
// 🏆 PREMIOS TRAKETEROS · votaciones, ganadores y gala
// ---------------------------------------------------------------------
// · Votar: cualquiera con el enlace, solo con su nombre o apodo. Respuestas libres.
// · Todo lo que se vota y los ganadores son PRIVADOS hasta que el admin publica.
// · Las fotos, vídeos y música se guardan en el disco del servidor y se respaldan en
//   Cloudinary, pero NUNCA se reparte el enlace de Cloudinary: todo sale por
//   /api/premios/media/:id, que solo deja verlo al admin (o a todos si la edición
//   está publicada y ese archivo es de un ganador).
// · El vídeo MP4 de la gala se genera en el navegador del admin (premios-gala.js) y se
//   sube aquí para poder recuperarlo después.
// · Persistencia: data/premios.json + copia en Cloudinary (como el resto de la web).
// =====================================================================

import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

export const PREMIOS_CATEGORIAS = [
  { id: 'borrachera', n: 1, emoji: '🍺', titulo: 'Borrachera del año', desc: 'La mayor demostración de que el cuerpo humano tiene límites.', ej: 'Ej. La borrachera de Adrián en fiestas, cuando tuvieron que llevarlo entre cuatro hasta casa...' },
  { id: 'potada', n: 2, emoji: '🤮', titulo: 'Potada del año', desc: 'La expulsión de contenido estomacal más memorable del año.', ej: 'Ej. Cuando Pablo potó dentro del coche de vuelta a casa y hubo que parar tres veces...' },
  { id: 'payada', n: 3, emoji: '🤡', titulo: 'Payada del año', desc: 'La mayor actuación de circo protagonizada por algún miembro de la peña.', ej: 'Ej. Cuando Marcos se puso a discutir con una farola a las cinco de la mañana...' },
  { id: 'ridiculo', n: 4, emoji: '🫠', titulo: 'Ridículo del año', desc: 'Ese momento en el que todos sentimos vergüenza ajena.', ej: 'Ej. Cuando Juan intentó ligar con una chica y acabó pidiéndole perdón...' },
  { id: 'retraso', n: 5, emoji: '🧠', titulo: 'Retraso del año', desc: 'El momento en el que las neuronas decidieron tomarse el día libre.', ej: 'Ej. Cuando Pedro estuvo buscando el móvil utilizando la linterna del propio móvil...' },
  { id: 'fantasmada', n: 6, emoji: '👻', titulo: 'Fantasmada del año', desc: 'La mayor flipada, vacilada o inventada del año.', ej: 'Ej. Cuando dijo que levantaba 100 kg en banca y tuvieron que quitarle la barra con 60...' },
  { id: 'npc', n: 7, emoji: '🤖', titulo: 'NPC del año', desc: 'El personaje secundario que parece tener los diálogos programados.', ej: 'Ej. Luis, que lleva todo el año diciendo las mismas tres frases y apareciendo en los mismos sitios...' },
  { id: 'soltero', n: 8, emoji: '🥀', titulo: 'Soltero del año', desc: 'La persona con menos posibilidades de abandonar el mercado.', ej: 'Ej. David, que lleva desde 2019 en pretemporada y todavía no ha debutado...' },
  { id: 'calzonazos', n: 9, emoji: '🩲', titulo: 'Calzonazos del año', desc: 'La mayor demostración de pérdida de libertad individual.', ej: 'Ej. Cuando Carlos se fue de la peña a los diez minutos porque le llamó la novia...' },
  { id: 'rata', n: 10, emoji: '🐀', titulo: 'Rata del año', desc: 'El mayor atentado contra la generosidad y la economía colectiva.', ej: 'Ej. Cuando Sergio no quiso pagar los 1,20 € que le correspondían de la cena porque no había comido patatas...' },
  { id: 'revelacion', n: 11, emoji: '🌟', titulo: 'Revelación del año', desc: 'La persona que más ha sorprendido durante este año.', ej: 'Ej. Cuando Álvaro pasó de no salir nunca a cerrar todas las discomóviles de la comarca...' },
  { id: 'decadencia', n: 12, emoji: '📉', titulo: 'Decadencia del año', desc: 'La caída más estrepitosa de alguien que algún día estuvo en su mejor momento.', ej: 'Ej. Miguel, que antes cerraba todas las fiestas y ahora se va a dormir a las doce porque está cansado...' },
  { id: 'picada', n: 13, emoji: '😡', titulo: 'Picada del año', desc: 'El mayor enfado, calentada o pérdida de papeles por una auténtica tontería.', ej: 'Ej. Cuando perdió al FIFA y dejó de hablar por el grupo durante tres días...' }
];
const CAT_IDS = PREMIOS_CATEGORIAS.map((c) => c.id);
const ESTADOS = ['abiertas', 'cerradas', 'preparada', 'publicada'];
const MAX_RESPUESTA = 4000;
const MAX_MEDIA = 100 * 1024 * 1024;       // 100 MB por foto/vídeo/música (límite de Cloudinary gratis)
const MAX_VIDEO_GALA = 1500 * 1024 * 1024; // 1,5 GB el MP4 final

const limpio = (s, max) => String(s ?? '').replace(/\u0000/g, '').replace(/\r\n/g, '\n').trim().slice(0, max);
const linea = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const anioDe = (v) => { const n = Math.floor(Number(v)); return n >= 2020 && n <= 2100 ? n : null; };

function galaPorDefecto(anio) {
  return {
    orden: CAT_IDS.slice(),
    durPremio: 30,        // segundos base de cada premio (se alarga solo con textos largos, fotos y vídeos)
    durSuspense: 5,       // redoble de tambores
    durTransicion: 3,
    introTitulo: 'PREMIOS TRAKETEROS',
    introAnio: String(anio),
    introLema: 'Una noche para recordar. Un año para olvidar.',
    finalTextos: ['GRACIAS POR OTRO AÑO DE PAYADAS', 'Lo que pasa en la peña se queda en la peña.', `NOS VEMOS EN ${anio + 1}`, 'TRAKETEROS'],
    musica: null,         // id de media (audio) o null = música original generada
    volMusica: 0.6,
    volEfectos: 0.9,
    aplausos: true,
    logo: true
  };
}
function edicionNueva(anio) {
  return {
    anio, estado: 'abiertas', visible: true, fechaLimite: null, creada: Date.now(),
    votos: [], grupos: {}, favoritos: {}, ganadores: {},
    gala: galaPorDefecto(anio), video: null, publicarVideo: false
  };
}

export function registerPremios({ app, adminAuth, cloudinary, cloudinaryOk, dataDir }) {
  const DIR = path.join(dataDir, 'premios');
  const MEDIA_DIR = path.join(DIR, 'media');
  const FILE = path.join(DIR, 'premios.json');
  const CLOUD_ID = 'traketeros_data/premios';
  fs.mkdirSync(MEDIA_DIR, { recursive: true });

  const vacio = () => ({ version: 1, actual: 2026, ediciones: { 2026: edicionNueva(2026) }, media: {} });
  let st = vacio();

  function normalizar(raw) {
    const s = vacio();
    if (!raw || typeof raw !== 'object') return s;
    if (raw.ediciones && typeof raw.ediciones === 'object') {
      s.ediciones = {};
      for (const [k, e] of Object.entries(raw.ediciones)) {
        const anio = anioDe(k);
        if (!anio || !e) continue;
        const base = edicionNueva(anio);
        s.ediciones[anio] = { ...base, ...e, anio, gala: { ...base.gala, ...(e.gala || {}) } };
      }
      if (!Object.keys(s.ediciones).length) s.ediciones = { 2026: edicionNueva(2026) };
    }
    s.actual = anioDe(raw.actual) && s.ediciones[raw.actual] ? anioDe(raw.actual) : Number(Object.keys(s.ediciones).sort().pop());
    if (raw.media && typeof raw.media === 'object') s.media = raw.media;
    return s;
  }

  // ---------- Persistencia ----------
  function saveLocal() {
    try {
      const tmp = FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(st), 'utf8');
      fs.renameSync(tmp, FILE);
    } catch (e) { console.error('PREMIOS: no se pudo guardar:', e.message || e); }
  }
  let cloudBusy = false, cloudDirty = false, cloudTimer = null;
  async function saveCloud() {
    if (!cloudinaryOk) return;
    if (cloudBusy) { cloudDirty = true; return; }
    cloudBusy = true;
    try {
      do {
        cloudDirty = false;
        const b64 = Buffer.from(JSON.stringify(st)).toString('base64');
        await cloudinary.uploader.upload(`data:application/json;base64,${b64}`, { resource_type: 'raw', public_id: CLOUD_ID, overwrite: true, invalidate: true });
      } while (cloudDirty);
    } catch (e) { console.error('PREMIOS: no se pudo respaldar en Cloudinary:', e.message || e); }
    finally { cloudBusy = false; }
  }
  function guardar() {
    saveLocal();
    clearTimeout(cloudTimer);
    cloudTimer = setTimeout(saveCloud, 4000);
  }
  const listo = (async () => {
    if (cloudinaryOk) {
      try {
        const info = await cloudinary.api.resource(CLOUD_ID, { resource_type: 'raw' });
        const r = await fetch(info.secure_url, { cache: 'no-store' });
        if (r.ok) { st = normalizar(await r.json()); saveLocal(); return; }
      } catch { /* primera vez: se mira el disco */ }
    }
    try { st = normalizar(JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch { st = vacio(); }
  })();

  const ed = (anio) => st.ediciones[anioDe(anio) || st.actual] || null;
  function estadoEfectivo(e) {
    if (e.estado === 'abiertas' && e.fechaLimite && Date.now() > e.fechaLimite) return 'cerradas';
    return e.estado;
  }

  // ¿La petición trae usuario y clave de admin válidos? (sin pedirlos)
  function esAdmin(req) {
    return new Promise((resolve) => {
      if (!String(req.headers.authorization || '').startsWith('Basic ')) return resolve(false);
      const falso = { set() { return falso; }, status() { return falso; }, send() { resolve(false); }, json() { resolve(false); }, end() { resolve(false); } };
      try { adminAuth(req, falso, () => resolve(true)); } catch { resolve(false); }
    });
  }

  // ---------- Multimedia ----------
  const EXT_OK = {
    imagen: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
    video: ['mp4', 'webm', 'mov', 'm4v'],
    audio: ['mp3', 'wav', 'ogg', 'm4a', 'aac']
  };
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac' };
  const archivoMedia = (m) => path.join(MEDIA_DIR, `${m.id}.${m.ext}`);

  async function subirACloudinary(m) {
    if (!cloudinaryOk) return;
    try {
      const resource_type = m.tipo === 'imagen' ? 'image' : 'video'; // el audio también va como "video" en Cloudinary
      const opts = { resource_type, folder: 'traketeros_premios_privado', public_id: crypto.randomBytes(16).toString('hex'), overwrite: false };
      const r = m.size > 20 * 1024 * 1024
        ? await new Promise((ok, ko) => cloudinary.uploader.upload_large(archivoMedia(m), { ...opts, chunk_size: 20 * 1024 * 1024 }, (err, res) => (err ? ko(err) : ok(res))))
        : await cloudinary.uploader.upload(archivoMedia(m), opts);
      m.cloud = { url: r.secure_url, public_id: r.public_id, resource_type };
      guardar();
    } catch (e) { console.error('PREMIOS: no se pudo respaldar el archivo en Cloudinary:', e.message || e); }
  }
  // Si el disco del servidor se ha vaciado (reinicio), se recupera de Cloudinary
  async function asegurarLocal(m) {
    const f = archivoMedia(m);
    if (fs.existsSync(f)) return f;
    if (!m.cloud?.url) return null;
    const r = await fetch(m.cloud.url);
    if (!r.ok) return null;
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    return f;
  }
  function servirArchivo(req, res, file, mime) {
    const stat = fs.statSync(file);
    const total = stat.size;
    res.setHeader('Content-Type', mime || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, no-store');
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      let start = m[1] ? Number(m[1]) : 0;
      let end = m[2] ? Number(m[2]) : total - 1;
      if (!m[1] && m[2]) { start = Math.max(0, total - Number(m[2])); end = total - 1; }
      if (start >= total || end < start) { res.statusCode = 416; res.setHeader('Content-Range', `bytes */${total}`); return res.end(); }
      end = Math.min(end, total - 1);
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', end - start + 1);
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.setHeader('Content-Length', total);
    fs.createReadStream(file).pipe(res);
  }
  // Archivos que se pueden ver sin ser admin: los de ganadores de ediciones publicadas
  function mediaPublica(id) {
    for (const e of Object.values(st.ediciones)) {
      if (e.estado !== 'publicada') continue;
      for (const g of Object.values(e.ganadores || {})) {
        if (g.foto === id || g.video === id || (g.fotos || []).includes(id)) return true;
      }
    }
    return false;
  }

  // Lee una subida multipart sencilla a un archivo temporal (sin cargarla entera en memoria)
  function recibirArchivo(req, maxBytes) {
    return new Promise((resolve, reject) => {
      const ct = String(req.headers['content-type'] || '');
      const nombre = decodeURIComponent(String(req.headers['x-nombre-archivo'] || 'archivo'));
      if (!/application\/octet-stream|^image\/|^video\/|^audio\//.test(ct)) return reject(new Error('Sube el archivo tal cual (sin formulario).'));
      const tmp = path.join(os.tmpdir(), `premios-${crypto.randomBytes(8).toString('hex')}`);
      const out = fs.createWriteStream(tmp);
      let bytes = 0, roto = false;
      req.on('data', (c) => {
        bytes += c.length;
        if (bytes > maxBytes && !roto) { roto = true; out.destroy(); fs.rm(tmp, () => {}); reject(new Error(`El archivo es demasiado grande (máximo ${Math.round(maxBytes / 1048576)} MB).`)); req.destroy(); }
      });
      req.pipe(out);
      out.on('finish', () => { if (!roto) resolve({ tmp, bytes, nombre, ct }); });
      out.on('error', (e) => { if (!roto) reject(e); });
      req.on('error', (e) => { if (!roto) reject(e); });
    });
  }

  // =====================================================================
  // RUTAS PÚBLICAS
  // =====================================================================
  const base = '/api/premios';
  const h = (fn) => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { await listo; } catch { /* sigue */ }
    try { await fn(req, res); } catch (e) {
      console.error('PREMIOS:', e);
      if (!res.headersSent) res.status(500).json({ error: 'Error del servidor. Inténtalo otra vez.' });
    }
  };
  const err = (res, c, msg) => res.status(c).json({ error: msg });

  app.get(`${base}/estado`, h((req, res) => {
    const e = ed(req.query.anio);
    const publicadas = Object.values(st.ediciones).filter((x) => x.estado === 'publicada').map((x) => x.anio).sort((a, b) => b - a);
    res.json({
      ok: true, anio: e.anio, actual: st.actual, estado: estadoEfectivo(e), visible: e.visible,
      fechaLimite: e.fechaLimite, categorias: PREMIOS_CATEGORIAS, publicadas
    });
  }));

  const ipVotos = new Map();
  app.post(`${base}/votar`, h((req, res) => {
    const e = ed(st.actual);
    if (!e.visible) return err(res, 403, 'Los Premios Traketeros no están abiertos ahora mismo.');
    if (estadoEfectivo(e) !== 'abiertas') return err(res, 409, 'Las votaciones han finalizado. El jurado está deliberando.');
    const nombre = linea(req.body?.nombre, 40);
    if (nombre.length < 2) return err(res, 400, 'Escribe tu nombre o apodo.');
    const respuestas = {};
    let algo = 0;
    for (const c of CAT_IDS) {
      const t = limpio(req.body?.respuestas?.[c], MAX_RESPUESTA);
      if (t) { respuestas[c] = t; algo++; }
    }
    if (!algo) return err(res, 400, 'Escribe al menos una categoría.');
    const envio = linea(req.body?.envio, 64);
    const dispositivo = linea(req.body?.dispositivo, 64);
    // Doble clic o reintento: el mismo envío no se guarda dos veces
    if (envio && e.votos.some((v) => v.envio === envio)) return res.json({ ok: true, repetido: true });
    // Límite suave por conexión (para que nadie inunde las votaciones)
    const ip = crypto.createHash('sha256').update(String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '')).digest('hex').slice(0, 16);
    const ahora = Date.now();
    const lista = (ipVotos.get(ip) || []).filter((t) => ahora - t < 3600e3);
    if (lista.length >= 20) return err(res, 429, 'Demasiados envíos seguidos. Espera un rato.');
    lista.push(ahora); ipVotos.set(ip, lista);
    // El mismo móvil que vuelve a enviar: se SUMA a lo que ya tenía, nunca se borra nada.
    // Por categoría: si lo nuevo ya incluye lo anterior (lo amplió), se queda lo nuevo;
    // si es otra cosa distinta, se guardan las dos. Cada envío queda además en «envios».
    const previo = dispositivo ? e.votos.find((v) => v.dispositivo === dispositivo) : null;
    if (previo) {
      const norm = (t) => t.replace(/\s+/g, ' ').trim().toLowerCase();
      const juntas = { ...previo.respuestas };
      for (const [c, nuevo] of Object.entries(respuestas)) {
        const viejo = juntas[c];
        if (!viejo || norm(nuevo).includes(norm(viejo))) juntas[c] = nuevo;
        else if (!norm(viejo).includes(norm(nuevo))) juntas[c] = limpio(`${viejo}\n\n➕ ${nuevo}`, MAX_RESPUESTA * 3);
      }
      if (!Array.isArray(previo.envios)) previo.envios = [{ ts: previo.ts, nombre: previo.nombre, respuestas: previo.respuestas }];
      previo.envios.push({ ts: ahora, nombre, respuestas });
      Object.assign(previo, { nombre, respuestas: juntas, envio, ts: ahora, editado: true });
      guardar();
      return res.json({ ok: true, actualizado: true, respuestas: juntas });
    }
    e.votos.push({ id: crypto.randomBytes(6).toString('hex'), nombre, respuestas, envio, dispositivo, ip, ts: ahora, envios: [{ ts: ahora, nombre, respuestas }] });
    guardar();
    res.json({ ok: true });
  }));

  // Salón de la Fama Traketeros: SOLO ediciones publicadas
  app.get(`${base}/salon`, h((req, res) => {
    const e = ed(req.query.anio);
    if (!e || e.estado !== 'publicada') return err(res, 404, 'Esa edición todavía no está publicada.');
    res.json({ ok: true, anio: e.anio, categorias: PREMIOS_CATEGORIAS, ganadores: ganadoresPublicos(e), orden: e.gala.orden, video: e.publicarVideo && e.video ? `${base}/video/${e.anio}.mp4` : null });
  }));
  function ganadoresPublicos(e) {
    const out = {};
    for (const c of CAT_IDS) {
      const g = e.ganadores[c];
      if (!g) continue;
      out[c] = {
        nombres: g.nombres || '', titulo: g.titulo || '', descripcion: g.descripcion || '', frase: g.frase || '',
        menciones: g.menciones ?? null,
        foto: g.foto ? `${base}/media/${g.foto}` : null,
        fotos: (g.fotos || []).map((id) => `${base}/media/${id}`),
        video: g.video ? `${base}/media/${g.video}` : null
      };
    }
    return out;
  }

  app.get(`${base}/media/:id`, h(async (req, res) => {
    const m = st.media[String(req.params.id).replace(/[^a-f0-9]/g, '')];
    if (!m) return res.status(404).end();
    if (!mediaPublica(m.id) && !(await esAdmin(req))) return res.status(404).end(); // ni se confirma que existe
    const f = await asegurarLocal(m);
    if (!f) return res.status(404).end();
    servirArchivo(req, res, f, m.mime);
  }));

  app.get(`${base}/video/:archivo`, h(async (req, res) => {
    const anio = anioDe(String(req.params.archivo).replace(/\.mp4$/, ''));
    const e = anio && st.ediciones[anio];
    if (!e?.video) return res.status(404).end();
    const publico = e.estado === 'publicada' && e.publicarVideo;
    if (!publico && !(await esAdmin(req))) return res.status(404).end();
    let f = path.join(DIR, `gala-${anio}.mp4`);
    if (!fs.existsSync(f) && e.video.cloud?.url) {
      const r = await fetch(e.video.cloud.url);
      if (r.ok) fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    }
    if (!fs.existsSync(f)) return res.status(404).end();
    if (req.query.descargar) res.setHeader('Content-Disposition', `attachment; filename="Premios Traketeros ${anio}.mp4"`);
    servirArchivo(req, res, f, 'video/mp4');
  }));

  // =====================================================================
  // RUTAS DE ADMIN (usuario y clave)
  // =====================================================================
  const A = `${base}/admin`;
  function vistaAdmin(e) {
    const usados = new Set();
    for (const g of Object.values(e.ganadores)) { if (g.foto) usados.add(g.foto); if (g.video) usados.add(g.video); (g.fotos || []).forEach((x) => usados.add(x)); }
    if (e.gala.musica) usados.add(e.gala.musica);
    const media = {};
    for (const id of usados) if (st.media[id]) { const m = st.media[id]; media[id] = { id, tipo: m.tipo, nombre: m.nombre, size: m.size, url: `${base}/media/${id}`, respaldo: Boolean(m.cloud) }; }
    return {
      ok: true, categorias: PREMIOS_CATEGORIAS, ediciones: Object.keys(st.ediciones).map(Number).sort(), actual: st.actual,
      edicion: { ...e, estadoEfectivo: estadoEfectivo(e), votos: e.votos.map(({ ip, dispositivo, envios, ...v }) => ({ ...v, nEnvios: Array.isArray(envios) ? envios.length : 1 })) },
      media,
      video: e.video ? { ...e.video, url: `${base}/video/${e.anio}.mp4` } : null
    };
  }

  app.get(A, adminAuth, h((req, res) => {
    const e = ed(req.query.anio);
    if (!e) return err(res, 404, 'Esa edición no existe.');
    res.json(vistaAdmin(e));
  }));

  app.post(`${A}/estado`, adminAuth, h((req, res) => {
    const e = ed(req.body?.anio);
    if (!e) return err(res, 404, 'Esa edición no existe.');
    if (req.body?.estado !== undefined) {
      if (!ESTADOS.includes(req.body.estado)) return err(res, 400, 'Estado no válido.');
      e.estado = req.body.estado;
    }
    if (req.body?.visible !== undefined) e.visible = Boolean(req.body.visible);
    if (req.body?.fechaLimite !== undefined) {
      const t = req.body.fechaLimite ? Date.parse(req.body.fechaLimite) : null;
      if (req.body.fechaLimite && !Number.isFinite(t)) return err(res, 400, 'Fecha no válida.');
      e.fechaLimite = t;
    }
    if (req.body?.publicarVideo !== undefined) e.publicarVideo = Boolean(req.body.publicarVideo);
    if (req.body?.actual) st.actual = e.anio;
    guardar();
    res.json(vistaAdmin(e));
  }));

  app.post(`${A}/edicion`, adminAuth, h((req, res) => {
    const anio = anioDe(req.body?.anio);
    if (!anio) return err(res, 400, 'Año no válido.');
    if (!st.ediciones[anio]) st.ediciones[anio] = edicionNueva(anio);
    st.actual = anio;
    guardar();
    res.json(vistaAdmin(st.ediciones[anio]));
  }));

  app.delete(`${A}/voto/:id`, adminAuth, h((req, res) => {
    const e = ed(req.query.anio);
    const i = e.votos.findIndex((v) => v.id === req.params.id);
    if (i === -1) return err(res, 404, 'Esa respuesta ya no existe.');
    const id = e.votos[i].id;
    e.votos.splice(i, 1);
    for (const lista of Object.values(e.grupos)) for (const g of lista) g.miembros = g.miembros.filter((m) => m !== id);
    for (const k of Object.keys(e.favoritos)) if (k.startsWith(id + '|')) delete e.favoritos[k];
    guardar();
    res.json(vistaAdmin(e));
  }));

  app.post(`${A}/favorito`, adminAuth, h((req, res) => {
    const e = ed(req.body?.anio);
    const k = `${linea(req.body?.voto, 20)}|${linea(req.body?.cat, 20)}`;
    if (req.body?.fav) e.favoritos[k] = true; else delete e.favoritos[k];
    guardar();
    res.json({ ok: true, favoritos: e.favoritos });
  }));

  // Agrupaciones de una categoría: [{ id, titulo, miembros: [idVoto] }]
  app.post(`${A}/grupos`, adminAuth, h((req, res) => {
    const e = ed(req.body?.anio);
    const cat = String(req.body?.cat || '');
    if (!CAT_IDS.includes(cat)) return err(res, 400, 'Categoría no válida.');
    const ids = new Set(e.votos.map((v) => v.id));
    const grupos = (Array.isArray(req.body?.grupos) ? req.body.grupos : []).slice(0, 200).map((g) => ({
      id: linea(g?.id, 20) || crypto.randomBytes(4).toString('hex'),
      titulo: linea(g?.titulo, 120) || 'Sin título',
      miembros: [...new Set((g?.miembros || []).map(String))].filter((m) => ids.has(m))
    })).filter((g) => g.miembros.length);
    e.grupos[cat] = grupos;
    guardar();
    res.json({ ok: true, grupos: e.grupos });
  }));

  app.post(`${A}/ganador`, adminAuth, h((req, res) => {
    const e = ed(req.body?.anio);
    const cat = String(req.body?.cat || '');
    if (!CAT_IDS.includes(cat)) return err(res, 400, 'Categoría no válida.');
    const b = req.body || {};
    const media = (id, tipo) => (id && st.media[id] && st.media[id].tipo === tipo ? id : null);
    const menc = b.menciones === '' || b.menciones == null ? null : Math.max(0, Math.min(9999, Math.floor(Number(b.menciones)) || 0));
    e.ganadores[cat] = {
      nombres: linea(b.nombres, 160), titulo: linea(b.titulo, 160), descripcion: limpio(b.descripcion, 2000), frase: limpio(b.frase, 300),
      foto: media(b.foto, 'imagen'),
      fotos: (Array.isArray(b.fotos) ? b.fotos : []).map((x) => media(x, 'imagen')).filter(Boolean).slice(0, 8),
      video: media(b.video, 'video'),
      menciones: menc, ts: Date.now()
    };
    guardar();
    res.json(vistaAdmin(e));
  }));

  app.post(`${A}/gala`, adminAuth, h((req, res) => {
    const e = ed(req.body?.anio);
    const c = req.body?.gala || {};
    const g = e.gala;
    const num = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
    if (Array.isArray(c.orden)) { const o = c.orden.filter((x) => CAT_IDS.includes(x)); g.orden = [...new Set([...o, ...CAT_IDS])]; }
    g.durPremio = num(c.durPremio, 15, 120, g.durPremio);
    g.durSuspense = num(c.durSuspense, 2, 15, g.durSuspense);
    g.durTransicion = num(c.durTransicion, 1, 8, g.durTransicion);
    for (const k of ['introTitulo', 'introAnio', 'introLema']) if (c[k] !== undefined) g[k] = linea(c[k], 120);
    if (Array.isArray(c.finalTextos)) g.finalTextos = c.finalTextos.map((t) => linea(t, 120)).filter(Boolean).slice(0, 6);
    if (c.musica !== undefined) g.musica = c.musica && st.media[c.musica]?.tipo === 'audio' ? c.musica : null;
    g.volMusica = num(c.volMusica, 0, 1, g.volMusica);
    g.volEfectos = num(c.volEfectos, 0, 1, g.volEfectos);
    if (c.aplausos !== undefined) g.aplausos = Boolean(c.aplausos);
    if (c.logo !== undefined) g.logo = Boolean(c.logo);
    guardar();
    res.json(vistaAdmin(e));
  }));

  // Subir foto / vídeo / música: el cuerpo es el archivo tal cual (cabecera x-nombre-archivo)
  app.post(`${A}/media`, adminAuth, h(async (req, res) => {
    let r;
    try { r = await recibirArchivo(req, MAX_MEDIA); } catch (e) { return err(res, 400, e.message); }
    const ext = (path.extname(r.nombre).slice(1) || '').toLowerCase();
    const tipo = Object.keys(EXT_OK).find((t) => EXT_OK[t].includes(ext));
    if (!tipo) { fs.rm(r.tmp, () => {}); return err(res, 400, 'Formato no admitido. Fotos: jpg, png, webp. Vídeos: mp4, webm, mov. Música: mp3, wav, ogg, m4a.'); }
    const id = crypto.randomBytes(12).toString('hex');
    const m = { id, tipo, ext, mime: MIME[ext], size: r.bytes, nombre: linea(r.nombre, 120), ts: Date.now(), cloud: null };
    fs.copyFileSync(r.tmp, archivoMedia(m));
    fs.rm(r.tmp, () => {});
    st.media[id] = m;
    guardar();
    res.json({ ok: true, media: { id, tipo, nombre: m.nombre, size: m.size, url: `${base}/media/${id}` } });
    subirACloudinary(m); // respaldo en segundo plano
  }));

  // El MP4 final de la gala (lo genera el navegador del admin y lo sube aquí)
  app.post(`${A}/video`, adminAuth, h(async (req, res) => {
    const e = ed(req.query.anio);
    let r;
    try { r = await recibirArchivo(req, MAX_VIDEO_GALA); } catch (x) { return err(res, 400, x.message); }
    const destino = path.join(DIR, `gala-${e.anio}.mp4`);
    fs.copyFileSync(r.tmp, destino);
    fs.rm(r.tmp, () => {});
    e.video = { size: r.bytes, ts: Date.now(), duracion: Number(req.query.duracion) || null, cloud: null, respaldo: cloudinaryOk ? 'subiendo' : 'sin Cloudinary' };
    guardar();
    res.json(vistaAdmin(e));
    if (cloudinaryOk) {
      cloudinary.uploader.upload_large(destino, { resource_type: 'video', folder: 'traketeros_premios_privado', public_id: `gala-${e.anio}-${crypto.randomBytes(8).toString('hex')}`, chunk_size: 20 * 1024 * 1024 }, (x, out) => {
        if (x || !out?.secure_url) { e.video.respaldo = 'no se pudo (' + String(x?.message || 'error').slice(0, 80) + ')'; }
        else { e.video.cloud = { url: out.secure_url, public_id: out.public_id }; e.video.respaldo = 'ok'; }
        guardar();
      });
    }
  }));

  app.get(`${A}/csv`, adminAuth, h((req, res) => {
    const e = ed(req.query.anio);
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const filas = [['Fecha', 'Participante', ...PREMIOS_CATEGORIAS.map((c) => c.titulo)].map(q).join(';')];
    for (const v of e.votos) {
      const fecha = new Date(v.ts).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' });
      filas.push([fecha, v.nombre, ...CAT_IDS.map((c) => v.respuestas[c] || '')].map(q).join(';'));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="votaciones-premios-${e.anio}.csv"`);
    res.send('\ufeff' + filas.join('\r\n'));
  }));

  app.get(`${A}/backup`, adminAuth, h((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="premios-traketeros-copia-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(st, null, 2));
  }));

  return { listo };
}
