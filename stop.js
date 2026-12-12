// =====================================================================
// ✋ STOP TRAKETERO · multijugador online con árbitro de IA
// ---------------------------------------------------------------------
// IDENTIDAD: igual que Higher or Lower. No hay usuarios nuevos: el jugador es
// el mismo de TKT365 (token del dispositivo -> nombre del Traketímetro) y la
// foto es la de su Carta del Salón de la Fama. Un nombre = un dispositivo.
//
// TIEMPO REAL: Server-Sent Events (como el directo del Traketímetro) + POST.
// No necesita dependencias nuevas y funciona en Render sin tocar app.listen.
//
// SIN TIEMPO: no hay temporizadores de ronda. La ronda acaba cuando alguien
// pulsa STOP (o la mayoría vota cerrarla).
//
// IA: solo se usa cuando han terminado TODAS las rondas. Antes se resuelve lo
// que se pueda sin IA (vacías, letra inicial, caché de veredictos) y el resto
// va por lotes. La IA solo da veredictos; los puntos los calcula el servidor.
//   Variables: ANTHROPIC_API_KEY (recomendada) o GEMINI_API_KEY u OPENAI_API_KEY
//   Opcionales: STOP_IA_PROVEEDOR (anthropic|gemini|openai), STOP_IA_MODELO
//
// Rutas: todas bajo /api/stop (ver más abajo).
// =====================================================================

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

// ---------- Categorías oficiales (no añadir otras) ----------
export const STOP_CATEGORIAS = [
  { id: 'nombre', nombre: 'Nombre', emoji: '🙋' },
  { id: 'apellido', nombre: 'Apellido', emoji: '🪪' },
  { id: 'animal', nombre: 'Animal', emoji: '🐒' },
  { id: 'ciudad', nombre: 'Ciudad', emoji: '🏙️' },
  { id: 'pais', nombre: 'País', emoji: '🌍' },
  { id: 'comida', nombre: 'Comida', emoji: '🍝' },
  { id: 'bebida', nombre: 'Bebida', emoji: '🍹' },
  { id: 'fruta', nombre: 'Fruta o verdura', emoji: '🍎' },
  { id: 'color', nombre: 'Color', emoji: '🎨' },
  { id: 'cosa', nombre: 'Cosa u objeto', emoji: '📦' },
  { id: 'profesion', nombre: 'Profesión', emoji: '👷' },
  { id: 'marca', nombre: 'Marca', emoji: '🏷️' },
  { id: 'equipo', nombre: 'Equipo de fútbol', emoji: '⚽' },
  { id: 'futbolista', nombre: 'Futbolista', emoji: '🥅' },
  { id: 'famoso', nombre: 'Famoso/a', emoji: '⭐' },
  { id: 'peli', nombre: 'Película o serie', emoji: '🎬' },
  { id: 'cantante', nombre: 'Cantante o grupo', emoji: '🎤' },
  { id: 'cancion', nombre: 'Canción', emoji: '🎵' },
  { id: 'deporte', nombre: 'Deporte', emoji: '🏅' },
  { id: 'cuerpo', nombre: 'Parte del cuerpo', emoji: '🦵' },
  { id: 'ropa', nombre: 'Prenda de ropa', emoji: '👕' },
  { id: 'videojuego', nombre: 'Videojuego', emoji: '🎮' },
  { id: 'insulto', nombre: 'Insulto (suave 😅)', emoji: '🤪' },
  { id: 'isla', nombre: 'Algo que te llevarías a una isla desierta', emoji: '🏝️' },
  { id: 'excusa', nombre: 'Excusa para llegar tarde', emoji: '⏰' }
];
const CAT = Object.fromEntries(STOP_CATEGORIAS.map((c) => [c.id, c]));
const CAT_IDS = STOP_CATEGORIAS.map((c) => c.id);
const CATS_FUTBOL = ['equipo', 'futbolista'];
const CATS_FRASE = ['isla', 'excusa'];

// Pistas para el árbitro, por categoría
const CRITERIO_CAT = {
  nombre: 'nombre de pila de persona (cualquier idioma/cultura, también diminutivos conocidos).',
  apellido: 'apellido real existente (de cualquier país).',
  animal: 'animal real (especie, raza o grupo reconocido). Objetos o lugares no valen.',
  ciudad: 'ciudad, pueblo o municipio real de cualquier país.',
  pais: 'país soberano o territorio reconocido habitualmente como país.',
  comida: 'comida, plato, alimento o ingrediente comestible.',
  bebida: 'bebida (con o sin alcohol), también marcas o cócteles conocidos.',
  fruta: 'fruta, verdura, hortaliza o legumbre real.',
  color: 'color o tono de color reconocido.',
  cosa: 'objeto físico o cosa concreta.',
  profesion: 'profesión, oficio u ocupación.',
  marca: 'marca comercial real.',
  equipo: 'club o selección de fútbol real (actual o histórico); valen nombres populares y abreviaturas reconocidas.',
  futbolista: 'futbolista real, actual o retirado; vale nombre, apellido o apodo reconocido.',
  famoso: 'persona famosa real (o personaje famoso muy conocido); vale nombre artístico.',
  peli: 'película o serie real.',
  cantante: 'cantante, rapero, DJ o grupo musical real.',
  cancion: 'canción real existente.',
  deporte: 'deporte o modalidad deportiva reconocida.',
  cuerpo: 'parte del cuerpo humano (también términos coloquiales no ofensivos).',
  ropa: 'prenda de ropa, calzado o complemento de vestir.',
  videojuego: 'videojuego real (o saga reconocida).',
  insulto: 'insulto suave y humorístico (melón, merluzo, zoquete...). Rechaza amenazas, insultos discriminatorios (raza, orientación, discapacidad, etc.) o ataques graves.',
  isla: 'algo que una persona podría llevarse a una isla desierta (objeto, animal, persona, comida...). No tiene que ser práctico pero debe tener sentido. Puede ser de varias palabras.',
  excusa: 'excusa para llegar tarde: puede ser una frase completa de varias palabras; vale si es comprensible y razonable aunque sea graciosa. La primera palabra debe empezar por la letra.'
};

const ABC = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'Ñ', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];
const LETRAS_DIFICILES = ['K', 'Ñ', 'Q', 'W', 'X', 'Y'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_JUGADORES = 30;
const MIN_JUGADORES = 2;
const MAX_RONDAS = 30;
const CRITERIOS_VERSION = 1; // súbelo si cambian las reglas del árbitro: invalida la caché
const LOTE_MAX = 30;          // respuestas por petición a la IA (lotes pequeños = respuestas que no se cortan)
const CONCURRENCIA_IA = Math.max(1, Math.min(12, Number(process.env.STOP_IA_PARALELO) || 6)); // lotes a la vez
const MAX_HISTORIAL = 150;
const MAX_CACHE = 25000;

const DEFAULT_CONFIG = () => ({
  rondas: 5,
  categorias: CAT_IDS.slice(),
  porRonda: 12,
  modoCategorias: 'fijas',          // 'fijas' | 'aleatorias'
  letras: ABC.filter((l) => !LETRAS_DIFICILES.includes(l)),
  puntos: { unico: 20, nuevo: 10, repetida: 5 },
  stopConVacias: false,
  resolucion: { ia: true, votacion: true, anfitrion: true }
});

const PREMIOS = [
  { id: 'diccionario', emoji: '📖', titulo: 'Diccionario humano', desc: 'Más respuestas correctas' },
  { id: 'original', emoji: '🦄', titulo: 'El original', desc: 'Más respuestas únicas' },
  { id: 'reystop', emoji: '✋', titulo: 'Rey del STOP', desc: 'Más rondas cerradas pulsando STOP' },
  { id: 'inventor', emoji: '🧪', titulo: 'Inventor de palabras', desc: 'Más palabras inexistentes' },
  { id: 'futbol', emoji: '⚽', titulo: 'Enciclopedia futbolística', desc: 'Más aciertos de fútbol' },
  { id: 'creativo', emoji: '🎨', titulo: 'El creativo', desc: 'Mejores respuestas creativas' },
  { id: 'despistado', emoji: '🙈', titulo: 'El despistado', desc: 'Más categorías vacías' },
  { id: 'incomprendido', emoji: '⚖️', titulo: 'El incomprendido', desc: 'Más reclamaciones aceptadas' }
];

const LOGROS = [
  { id: 'primer_stop', emoji: '🎉', titulo: 'Primer STOP', desc: 'Terminar tu primera partida', ok: (s) => s.partidas >= 1 },
  { id: 'diccionario', emoji: '📖', titulo: 'Diccionario humano', desc: '100 respuestas correctas', ok: (s) => s.correctas >= 100 },
  { id: 'enciclopedia', emoji: '📚', titulo: 'Enciclopedia andante', desc: '1.000 respuestas correctas', ok: (s) => s.correctas >= 1000 },
  { id: 'rey_stop', emoji: '👑', titulo: 'Rey del STOP', desc: 'Ganar 50 partidas', ok: (s) => s.ganadas >= 50 },
  { id: 'original', emoji: '🦄', titulo: 'El original', desc: '100 respuestas únicas', ok: (s) => s.unicas >= 100 },
  { id: 'inventor', emoji: '🧪', titulo: 'Inventor de palabras', desc: '50 palabras inexistentes', ok: (s) => s.inventadas >= 50 },
  { id: 'galactico', emoji: '🧠', titulo: 'Cerebro galáctico', desc: 'Una ronda entera válida y sin ninguna repetida', ok: (s) => s.rondasPerfectas >= 1 },
  { id: 'imparable', emoji: '🔥', titulo: 'Imparable', desc: 'Ganar 5 partidas seguidas', ok: (s) => s.mejorRacha >= 5 },
  { id: 'futbolero', emoji: '⚽', titulo: 'Experto futbolístico', desc: '100 aciertos de fútbol', ok: (s) => s.futbolOk >= 100 },
  { id: 'abogado', emoji: '⚖️', titulo: 'Abogado de las palabras', desc: '10 reclamaciones aceptadas', ok: (s) => s.reclamacionesAceptadas >= 10 }
];

// ---------- utilidades ----------
const TZ = 'Europe/Madrid';
const diaFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const dia = (ts) => diaFmt.format(new Date(ts));
const limpio = (s, max) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// Normaliza para comparar: minúsculas, sin tildes, PERO la ñ sigue siendo ñ
function slug(s) {
  return String(s ?? '').toLowerCase().replace(/ñ/g, '\u0001').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\u0001/g, 'ñ').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function letraInicial(texto) {
  const t = String(texto || '').trim().replace(/^[^\p{L}\p{N}]+/u, '');
  if (!t) return '';
  const c = t.charAt(0).toUpperCase();
  if (c === 'Ñ') return 'Ñ';
  return c.normalize('NFD').replace(/[̀-ͯ]/g, '');
}
const barajar = (a) => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [r[i], r[j]] = [r[j], r[i]]; } return r; };
const ordenCanonico = (ids) => CAT_IDS.filter((c) => ids.includes(c));
const maxLen = (cat) => (CATS_FRASE.includes(cat) ? 120 : 60);

function statsVacias(name) {
  return {
    name, partidas: 0, ganadas: 0, podios: 0, puntos: 0, record: 0,
    correctas: 0, incorrectas: 0, unicas: 0, repetidas: 0, inventadas: 0, vacias: 0, dudosas: 0,
    stops: 0, futbolOk: 0, rondasPerfectas: 0, reclamacionesAceptadas: 0,
    rachaActual: 0, mejorRacha: 0, porCategoria: {}, logros: {}, ultima: 0
  };
}

export function registerStop({ app, adminAuth, tkt, getFoto = () => null, cloudinary, cloudinaryOk, dataDir }) {
  const FILE = path.join(dataDir, 'stop.json');
  const CLOUD_ID = 'traketeros_data/stop';

  // salas: code -> sala (en curso) · jugadores: id -> stats · cache: clave -> veredicto · historial: partidas terminadas
  const vacio = () => ({ version: 1, salas: {}, jugadores: {}, cache: {}, historial: [] });
  let st = vacio();

  // ---------- Persistencia (disco + Cloudinary, como el resto de la web) ----------
  function normalizar(raw) {
    const s = vacio();
    if (!raw || typeof raw !== 'object') return s;
    for (const k of ['salas', 'jugadores', 'cache']) if (raw[k] && typeof raw[k] === 'object') s[k] = raw[k];
    if (Array.isArray(raw.historial)) s.historial = raw.historial.slice(0, MAX_HISTORIAL);
    return s;
  }
  function saveLocal() {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const tmp = FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(st), 'utf8');
      fs.renameSync(tmp, FILE);
    } catch (e) { console.error('STOP: no se pudo guardar localmente:', e.message || e); }
  }
  let cloudBusy = false, cloudDirty = false, cloudTimer = null, localTimer = null;
  async function saveCloud() {
    if (!cloudinaryOk) return;
    if (cloudBusy) { cloudDirty = true; return; }
    cloudBusy = true;
    try {
      do {
        cloudDirty = false;
        const b64 = Buffer.from(JSON.stringify(st)).toString('base64');
        await cloudinary.uploader.upload(`data:application/json;base64,${b64}`, {
          resource_type: 'raw', public_id: CLOUD_ID, overwrite: true, invalidate: true
        });
      } while (cloudDirty);
    } catch (e) { console.error('STOP: no se pudo respaldar en Cloudinary:', e.message || e); }
    finally { cloudBusy = false; }
  }
  // Guardado diferido (mientras se escribe) e inmediato (cierres de ronda, resultados, podio)
  function guardar(inmediato = false) {
    if (inmediato) {
      clearTimeout(localTimer); localTimer = null; saveLocal();
      clearTimeout(cloudTimer); cloudTimer = null; saveCloud();
      return;
    }
    if (!localTimer) localTimer = setTimeout(() => { localTimer = null; saveLocal(); }, 1500);
    if (!cloudTimer) cloudTimer = setTimeout(() => { cloudTimer = null; saveCloud(); }, 20000);
  }
  const listo = (async () => {
    if (cloudinaryOk) {
      try {
        const info = await cloudinary.api.resource(CLOUD_ID, { resource_type: 'raw' });
        const r = await fetch(info.secure_url, { cache: 'no-store' });
        if (r.ok) { st = normalizar(await r.json()); saveLocal(); return; }
      } catch { /* primera vez o sin conexión: se mira el disco */ }
    }
    try { st = normalizar(JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch { st = vacio(); }
  })().then(() => {
    // Si el servidor se reinició a mitad de una corrección, se retoma sola
    for (const sala of Object.values(st.salas)) {
      if (sala.fase === 'corrigiendo') setTimeout(() => corregir(sala), 3000);
      for (const ev of Object.values(sala.evals || {})) {
        if (ev.reclamacion && ev.reclamacion.estado === 'revisando') setTimeout(() => revisarReclamacion(sala, ev.id), 4000);
      }
    }
  });

  // ---------- IA ----------
  function proveedorIA() {
    const forzado = String(process.env.STOP_IA_PROVEEDOR || '').toLowerCase();
    const tiene = { anthropic: !!process.env.ANTHROPIC_API_KEY, gemini: !!process.env.GEMINI_API_KEY, openai: !!process.env.OPENAI_API_KEY };
    if (forzado && tiene[forzado]) return forzado;
    return ['anthropic', 'gemini', 'openai'].find((p) => tiene[p]) || null;
  }
  const geminiSinPensar = new Set();
  async function llamarIA(system, user, maxTokens = 8000) {
    const prov = proveedorIA();
    if (!prov) throw new Error('No hay ninguna IA configurada (falta ANTHROPIC_API_KEY, GEMINI_API_KEY u OPENAI_API_KEY).');
    const modelo = process.env.STOP_IA_MODELO;
    const signal = AbortSignal.timeout(120000);
    let r, d;
    if (prov === 'anthropic') {
      r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: modelo || 'claude-haiku-5-5', max_tokens: maxTokens, temperature: 0, system, messages: [{ role: 'user', content: user }] })
      });
      d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`IA (${r.status}): ${d?.error?.message || 'error'}`);
      return (d.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    }
    if (prov === 'gemini') {
      const m = modelo || 'gemini-2.5-flash';
      // Menos "pensar" = mucho más rápido. Para corregir un STOP no hace falta pensar a tope.
      // STOP_IA_PENSAR = low (por defecto) | medium | high | no (no tocar lo del modelo)
      const nivel = String(process.env.STOP_IA_PENSAR || 'low').toLowerCase();
      const pedir = (conPensar) => {
        const generationConfig = { temperature: 0, maxOutputTokens: Math.max(32768, maxTokens), responseMimeType: 'application/json' };
        if (conPensar) generationConfig.thinkingConfig = { thinkingLevel: nivel };
        return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: user }] }],
            generationConfig
          })
        });
      };
      const usarPensar = nivel !== 'no' && !geminiSinPensar.has(m);
      r = await pedir(usarPensar);
      d = await r.json().catch(() => ({}));
      // Si el modelo no admite elegir el nivel de pensamiento, se recuerda y se pide sin él
      if (!r.ok && usarPensar && r.status === 400 && /think/i.test(d?.error?.message || '')) {
        geminiSinPensar.add(m);
        r = await pedir(false);
        d = await r.json().catch(() => ({}));
      }
      if (!r.ok) throw new Error(`IA (${r.status}): ${d?.error?.message || 'error'}`);
      // Fuera las partes de "pensamiento": solo interesa el JSON final
      const texto = (d.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
      if (!texto && d.candidates?.[0]?.finishReason) throw new Error(`IA sin respuesta (${d.candidates[0].finishReason})`);
      return texto;
    }
    r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model: modelo || 'gpt-4.1-mini', temperature: 0, max_tokens: maxTokens, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
    });
    d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`IA (${r.status}): ${d?.error?.message || 'error'}`);
    return d.choices?.[0]?.message?.content || '';
  }
  // Lee el JSON de la IA. Si llega cortado o con basura, rescata los veredictos completos
  // (los que falten se vuelven a pedir solos).
  function extraerJSON(texto) {
    const t = String(texto || '').replace(/```json|```/g, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a !== -1 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* se intenta rescatar */ } }
    const inicio = t.indexOf('[', Math.max(0, t.indexOf('resultados')));
    const items = [];
    if (inicio !== -1) {
      let prof = 0, enTexto = false, escape = false, desde = -1;
      for (let i = inicio + 1; i < t.length; i++) {
        const ch = t[i];
        if (enTexto) { if (escape) escape = false; else if (ch === '\\') escape = true; else if (ch === '"') enTexto = false; continue; }
        if (ch === '"') enTexto = true;
        else if (ch === '{') { if (prof === 0) desde = i; prof++; }
        else if (ch === '}') { prof--; if (prof === 0 && desde !== -1) { try { items.push(JSON.parse(t.slice(desde, i + 1))); } catch { /* este no */ } desde = -1; } }
        else if (ch === ']' && prof === 0) break;
      }
    }
    if (!items.length) throw new Error('La IA ha devuelto una respuesta que no se puede leer. Dale a reintentar.');
    return { resultados: items };
  }
  async function conReintentos(fn, intentos = 3) {
    let ultimo;
    for (let i = 0; i < intentos; i++) {
      try { return await fn(); } catch (e) { ultimo = e; await new Promise((r) => setTimeout(r, 1500 * (i + 1) ** 2)); }
    }
    throw ultimo;
  }

  const SISTEMA_ARBITRO = `Eres el árbitro imparcial del juego STOP (también llamado Basta o Tutti Frutti) de una peña de amigos españoles.
Recibes respuestas de jugadores. Cada una tiene: id, categoria, letra y respuesta. Debes decidir si es válida con los MISMOS criterios para todos.

Comprueba:
- Que la palabra/nombre exista de verdad (no inventada). No te limites a un diccionario: valen nombres propios, marcas, personas famosas, títulos, clubes, expresiones.
- Que empiece por la letra indicada (ignora mayúsculas y tildes; la Ñ es distinta de la N). En frases (excusas, isla desierta) cuenta la primera palabra.
- Que pertenezca a la categoría.
- Acepta errores ortográficos leves si la intención es evidente (Murcielago→Murciélago, Mancester City→Manchester City, Mekico→México), pero NO si el error sirve para forzar la letra inicial o cambia el significado.
- Acepta singular/plural, abreviaturas y nombres populares reconocidos (Man United, Barça, Atleti...).
- No rechaces algo solo por ser poco conocido: si existe y lo puedes reconocer, vale. Si de verdad no puedes verificarlo, marca "dudosa" (NO inventes información).
- Respuestas creativas o graciosas valen si encajan razonablemente en la categoría.

Campo "entidad": identificador canónico corto en minúsculas de LO QUE NOMBRA la respuesta (p. ej. "lionel messi", "manchester united", "mono", "me he quedado dormido"). Dos respuestas que se refieren a lo mismo (Messi / Messi, Lionel / Leo Messi; Manchester United / Man United; Mono / Monos) DEBEN llevar exactamente la misma entidad. Cosas distintas, aunque se parezcan, llevan entidades distintas. Si se te dan "entidades ya usadas" para una categoría y ronda, reutiliza esa misma cadena cuando sea lo mismo.

Devuelve SOLO un JSON con esta forma, un elemento por cada id recibido:
{"resultados":[{"id":"...","estado":"correcta|incorrecta|dudosa","entidad":"...","correccion":"","letraOk":true,"inventada":false,"creativa":false,"confianza":0.9,"explicacion":"máx. 10 palabras"}]}
"correccion": cómo se escribe bien SOLO si tenía faltas; si estaba bien, cadena vacía. Sé breve: nada de texto fuera del JSON.
"inventada" = true solo si parece una palabra que no existe. "creativa" = true si es especialmente ingeniosa o graciosa y válida. "confianza" entre 0 y 1.`;

  function criteriosDeLote(items) {
    const cats = [...new Set(items.map((i) => i.categoria))];
    return cats.map((c) => `- ${CAT[c].nombre}: ${CRITERIO_CAT[c]}`).join('\n');
  }

  // Valida y limpia un veredicto de la IA
  function veredicto(raw) {
    const estado = ['correcta', 'incorrecta', 'dudosa'].includes(raw?.estado) ? raw.estado : 'dudosa';
    let conf = Number(raw?.confianza);
    if (!Number.isFinite(conf)) conf = 0.5;
    return {
      estado,
      normalizada: limpio(raw?.normalizada, 120),
      correccion: limpio(raw?.correccion, 120),
      existe: raw?.existe !== false,
      letraOk: raw?.letraOk !== false,
      categoriaOk: raw?.categoriaOk !== false,
      inventada: raw?.inventada === true,
      creativa: raw?.creativa === true,
      entidad: slug(raw?.entidad || '').slice(0, 80),
      confianza: Math.max(0, Math.min(1, conf)),
      explicacion: limpio(raw?.explicacion, 160)
    };
  }

  // ---------- Wikipedia (fuente fiable para dudosas y reclamaciones) ----------
  async function wiki(q) {
    try {
      const u = `https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=3&format=json&utf8=1`;
      const r = await fetch(u, { headers: { 'user-agent': 'TraketerosSTOP/1.0 (juego de la peña)' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) return '';
      const d = await r.json();
      return (d?.query?.search || []).map((x) => `${x.title}: ${String(x.snippet || '').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').slice(0, 160)}`).join(' | ');
    } catch { return ''; }
  }

  // ---------- Salas ----------
  const conexiones = new Map(); // code -> Map(pid -> Set(res))
  const offlineTimers = new Map();

  function nuevoCodigo() {
    for (let i = 0; i < 100; i++) {
      let c = '';
      for (let j = 0; j < 6; j++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
      if (!st.salas[c]) return c;
    }
    throw new Error('No se pudo crear el código');
  }
  const salaDe = (code) => st.salas[String(code || '').trim().toUpperCase()] || null;
  const jugadorDe = (sala, pid) => sala.jugadores.find((j) => j.id === pid) || null;
  const activos = (sala) => sala.jugadores.filter((j) => !j.fuera);
  const online = (sala, pid) => (conexiones.get(sala.code)?.get(pid)?.size || 0) > 0;
  const nombre = (pid) => (tkt.nombreDe(pid) || pid);
  const foto = (pid) => { try { return getFoto(pid) || null; } catch { return null; } };
  const evId = (r, cat, pid) => `${r}|${cat}|${pid}`;

  function quien(req) {
    const token = req.body?.token ?? req.query?.token;
    const id = tkt.duenoDe(token);
    return id ? { id, name: nombre(id) } : null;
  }

  function sanearConfig(c, base) {
    const out = JSON.parse(JSON.stringify(base));
    if (!c || typeof c !== 'object') return out;
    if (c.rondas !== undefined) out.rondas = Math.max(1, Math.min(MAX_RONDAS, Math.floor(Number(c.rondas)) || base.rondas));
    if (Array.isArray(c.categorias)) {
      const cats = ordenCanonico(c.categorias.filter((x) => CAT[x]));
      if (cats.length) out.categorias = cats;
    }
    if (c.porRonda !== undefined) out.porRonda = Math.floor(Number(c.porRonda)) || out.porRonda;
    out.porRonda = Math.max(1, Math.min(out.categorias.length, out.porRonda));
    if (['fijas', 'aleatorias'].includes(c.modoCategorias)) out.modoCategorias = c.modoCategorias;
    if (Array.isArray(c.letras)) {
      const l = ABC.filter((x) => c.letras.includes(x));
      if (l.length) out.letras = l;
    }
    if (c.puntos && typeof c.puntos === 'object') {
      for (const k of ['unico', 'nuevo', 'repetida']) {
        if (c.puntos[k] !== undefined) out.puntos[k] = Math.max(0, Math.min(1000, Math.floor(Number(c.puntos[k])) || 0));
      }
    }
    if (c.stopConVacias !== undefined) out.stopConVacias = !!c.stopConVacias;
    if (c.resolucion && typeof c.resolucion === 'object') {
      for (const k of ['ia', 'votacion', 'anfitrion']) if (c.resolucion[k] !== undefined) out.resolucion[k] = !!c.resolucion[k];
      if (!out.resolucion.ia && !out.resolucion.votacion && !out.resolucion.anfitrion) out.resolucion.votacion = true;
    }
    return out;
  }

  function salaNueva(hostId) {
    const code = nuevoCodigo();
    const sala = {
      code, partidaId: crypto.randomUUID(), creada: Date.now(), actualizada: Date.now(), host: hostId,
      fase: 'sala', jugadores: [], expulsados: [], config: DEFAULT_CONFIG(),
      letrasUsadas: [], categoriasFijas: null, rondas: [],
      correccion: null, evals: {}, resultadosVersion: 0, final: null
    };
    st.salas[code] = sala;
    return sala;
  }

  function quitarDeOtrasSalas(pid, menos) {
    for (const s of Object.values(st.salas)) {
      if (s.code === menos) continue;
      const j = jugadorDe(s, pid);
      if (!j || j.fuera) continue;
      salirDe(s, pid);
    }
  }

  function salirDe(sala, pid) {
    const j = jugadorDe(sala, pid);
    if (!j) return;
    if (sala.fase === 'sala') sala.jugadores = sala.jugadores.filter((x) => x.id !== pid);
    else j.fuera = true; // sus respuestas se conservan
    if (sala.host === pid) transferirHost(sala);
    if (sala.fase === 'jugando') comprobarVotoCierre(sala);
    tocar(sala);
  }

  function transferirHost(sala) {
    const cand = activos(sala).filter((j) => j.id !== sala.host);
    const enLinea = cand.find((j) => online(sala, j.id));
    const nuevo = enLinea || cand[0];
    if (nuevo) { sala.host = nuevo.id; nuevo.listo = true; }
  }

  function tocar(sala, inmediato = false) {
    sala.actualizada = Date.now();
    guardar(inmediato);
    emitir(sala);
  }

  // ---------- Vista personalizada (cada jugador solo ve lo suyo) ----------
  function vista(sala, pid) {
    const ronda = sala.rondas[sala.rondas.length - 1] || null;
    const v = {
      code: sala.code, fase: sala.fase, host: sala.host, yo: pid, esHost: sala.host === pid,
      config: sala.config, minJugadores: MIN_JUGADORES, maxJugadores: MAX_JUGADORES,
      jugadores: sala.jugadores.map((j) => ({ id: j.id, name: j.name, foto: foto(j.id), listo: !!j.listo, fuera: !!j.fuera, online: online(sala, j.id) })),
      rondasJugadas: sala.rondas.filter((r) => r.fin).length,
      totalRondas: sala.config.rondas,
      ia: !!proveedorIA(),
      modoCorreccion: sala.modoCorreccion || null,
      resultadosVersion: sala.resultadosVersion,
      pendientes: pendientes(sala).length
    };
    if (ronda && (sala.fase === 'jugando' || sala.fase === 'pausa')) {
      const progreso = {};
      for (const p of ronda.participantes) {
        const resp = ronda.respuestas[p] || {};
        progreso[p] = ronda.cats.filter((c) => String(resp[c] || '').trim()).length;
      }
      v.ronda = {
        n: ronda.n, letra: ronda.letra, cats: ronda.cats, inicio: ronda.inicio, fin: ronda.fin || null,
        participo: ronda.participantes.includes(pid),
        mias: ronda.respuestas[pid] || {}, progreso,
        stopPor: ronda.stopPor ? { id: ronda.stopPor, name: nombre(ronda.stopPor) } : null,
        porVoto: !!ronda.porVoto,
        votosCerrar: ronda.votosCerrar.length, yoVoto: ronda.votosCerrar.includes(pid),
        votosNecesarios: Math.floor(activos(sala).length / 2) + 1
      };
    }
    if (sala.correccion) {
      const c = sala.correccion;
      v.correccion = { estado: c.estado, total: c.total, hechas: c.hechas, pendientes: Math.max(0, c.total - c.hechas), grupos: c.grupos, gruposHechos: c.gruposHechos, rondasHechas: c.rondasHechas, totalRondas: sala.rondas.length, categoriasHechas: c.categoriasHechas, totalCategorias: c.totalCategorias, error: c.error, paso: c.paso, llamadasIA: c.llamadasIA, deCache: c.deCache };
    }
    if (sala.fase === 'final' && sala.final) v.final = sala.final;
    return v;
  }

  function emitir(sala) {
    const mapa = conexiones.get(sala.code);
    if (!mapa) return;
    for (const [pid, set] of mapa) {
      const msg = `data: ${JSON.stringify(vista(sala, pid))}\n\n`;
      for (const res of set) { try { res.write(msg); } catch { /* desconectado */ } }
    }
  }
  // Durante la corrección se emite como mucho cada 400 ms
  const emitTimers = new Map();
  function emitirPronto(sala) {
    if (emitTimers.has(sala.code)) return;
    emitTimers.set(sala.code, setTimeout(() => { emitTimers.delete(sala.code); emitir(sala); }, 400));
  }

  // ---------- Rondas ----------
  function elegirLetra(sala) {
    let pool = sala.config.letras.filter((l) => !sala.letrasUsadas.includes(l));
    if (!pool.length) {
      // ya han salido todas: se vuelve a empezar (sin repetir la última)
      const ultima = sala.letrasUsadas[sala.letrasUsadas.length - 1];
      sala.letrasUsadas = [];
      pool = sala.config.letras.filter((l) => l !== ultima);
      if (!pool.length) pool = sala.config.letras.slice();
    }
    const l = pool[crypto.randomInt(pool.length)];
    sala.letrasUsadas.push(l);
    return l;
  }
  function elegirCategorias(sala) {
    const cfg = sala.config;
    if (cfg.modoCategorias === 'fijas') {
      if (!sala.categoriasFijas) sala.categoriasFijas = ordenCanonico(barajar(cfg.categorias).slice(0, cfg.porRonda));
      return sala.categoriasFijas.slice();
    }
    const anterior = sala.rondas[sala.rondas.length - 1]?.cats || [];
    let mejor = null;
    for (let i = 0; i < 6; i++) {
      const c = ordenCanonico(barajar(cfg.categorias).slice(0, cfg.porRonda));
      if (!mejor || c.join() !== anterior.join()) { mejor = c; if (c.join() !== anterior.join()) break; }
    }
    return mejor;
  }
  function nuevaRonda(sala) {
    const r = {
      n: sala.rondas.length + 1, letra: elegirLetra(sala), cats: elegirCategorias(sala),
      inicio: Date.now(), fin: null, stopPor: null, porVoto: false,
      participantes: activos(sala).map((j) => j.id), respuestas: {}, votosCerrar: []
    };
    sala.rondas.push(r);
    sala.fase = 'jugando';
  }
  function cerrarRonda(sala, stopPor, porVoto) {
    const r = sala.rondas[sala.rondas.length - 1];
    if (!r || r.fin) return;
    r.fin = Date.now();
    r.stopPor = stopPor || null;
    r.porVoto = !!porVoto;
    if (sala.rondas.length >= sala.config.rondas) {
      // Partida terminada: el anfitrión elige si corrige la IA o los jugadores
      sala.fase = 'eleccion';
      tocar(sala, true);
    } else {
      sala.fase = 'pausa';
      tocar(sala, true);
    }
  }
  function comprobarVotoCierre(sala) {
    const r = sala.rondas[sala.rondas.length - 1];
    if (!r || r.fin) return;
    const act = new Set(activos(sala).map((j) => j.id));
    r.votosCerrar = r.votosCerrar.filter((p) => act.has(p));
    if (act.size && r.votosCerrar.length >= Math.floor(act.size / 2) + 1) cerrarRonda(sala, null, true);
  }
  function guardarRespuestas(sala, r, pid, respuestas) {
    if (!respuestas || typeof respuestas !== 'object') return;
    const mias = r.respuestas[pid] || (r.respuestas[pid] = {});
    for (const c of r.cats) if (respuestas[c] !== undefined) mias[c] = limpio(respuestas[c], maxLen(c));
  }

  // ---------- Corrección ----------
  function prepararCorreccion(sala) {
    const grupos = new Set();
    let total = 0;
    for (const r of sala.rondas) for (const c of r.cats) { grupos.add(`${r.n}|${c}`); total += r.participantes.length; }
    sala.correccion = {
      estado: 'pendiente', total, hechas: 0, grupos: grupos.size, gruposHechos: 0,
      rondasHechas: 0, categoriasHechas: 0, totalCategorias: new Set(sala.rondas.flatMap((r) => r.cats)).size,
      error: null, paso: 'Preparando', llamadasIA: 0, deCache: 0, intento: 0
    };
  }
  const claveCache = (cat, texto) => `${CRITERIOS_VERSION}|${cat}|${slug(texto)}`;

  function aplicarEval(sala, id, datos) {
    const [rn, cat, pid] = id.split('|');
    const anterior = sala.evals[id];
    sala.evals[id] = {
      id, ronda: Number(rn), cat, pid, puntos: 0,
      ...datos,
      reclamacion: anterior?.reclamacion || null,
      cambios: anterior?.cambios || []
    };
  }
  function actualizarProgreso(sala) {
    const c = sala.correccion;
    let hechas = 0;
    const gruposOk = new Set(), rondasOk = new Set(), catsPend = new Set(), catsTodas = new Set();
    for (const r of sala.rondas) {
      let rondaOk = true;
      for (const cat of r.cats) {
        catsTodas.add(cat);
        let ok = true;
        for (const p of r.participantes) { if (sala.evals[evId(r.n, cat, p)]) hechas++; else ok = false; }
        if (ok) gruposOk.add(`${r.n}|${cat}`); else { rondaOk = false; catsPend.add(cat); }
      }
      if (rondaOk) rondasOk.add(r.n);
    }
    c.hechas = hechas; c.gruposHechos = gruposOk.size; c.rondasHechas = rondasOk.size;
    c.categoriasHechas = [...catsTodas].filter((x) => !catsPend.has(x)).length;
  }

  const corrigiendo = new Set();
  async function corregir(sala) {
    if (corrigiendo.has(sala.code) || sala.fase !== 'corrigiendo') return;
    corrigiendo.add(sala.code);
    const c = sala.correccion || (prepararCorreccion(sala), sala.correccion);
    c.estado = 'en_curso'; c.error = null; c.intento += 1; c.paso = 'Reglas básicas y caché';
    emitir(sala);
    try {
      // 1) Sin IA: vacías, letra inicial y caché
      const pend = [];
      const vistos = new Map();
      for (const r of sala.rondas) for (const cat of r.cats) for (const p of r.participantes) {
        const id = evId(r.n, cat, p);
        if (sala.evals[id]) continue;
        const texto = String(r.respuestas[p]?.[cat] || '').trim();
        if (!texto) { aplicarEval(sala, id, { texto: '', estado: 'vacia', fuente: 'reglas', explicacion: 'Sin respuesta.' }); continue; }
        if (letraInicial(texto) !== r.letra) {
          aplicarEval(sala, id, { texto, estado: 'incorrecta', fuente: 'reglas', letraOk: false, explicacion: `No empieza por la ${r.letra}.`, entidad: slug(texto) });
          continue;
        }
        const hit = st.cache[claveCache(cat, texto)];
        if (hit) {
          hit.usos = (hit.usos || 0) + 1;
          aplicarEval(sala, id, { texto, estado: hit.estado, fuente: 'cache', entidad: hit.entidad, normalizada: hit.normalizada, correccion: hit.correccion, explicacion: hit.explicacion, inventada: !!hit.inventada, creativa: !!hit.creativa, confianza: hit.confianza });
          c.deCache++;
          continue;
        }
        // Respuestas iguales en la misma ronda y categoría (Madrid / madrid / Madríd) se preguntan UNA vez
        const igual = `${r.n}|${cat}|${slug(texto)}`;
        if (vistos.has(igual)) { vistos.get(igual).copias.push({ id, texto }); continue; }
        const it = { id, ronda: r.n, categoria: cat, letra: r.letra, respuesta: texto, copias: [] };
        vistos.set(igual, it);
        pend.push(it);
      }
      actualizarProgreso(sala);
      emitir(sala);

      // 2) IA por lotes (sin partir una misma ronda+categoría)
      if (pend.length) {
        c.paso = 'El árbitro IA está revisando';
        const porGrupo = new Map();
        for (const it of pend) {
          const k = `${it.ronda}|${it.categoria}`;
          if (!porGrupo.has(k)) porGrupo.set(k, []);
          porGrupo.get(k).push(it);
        }
        const lotes = [];
        let actual = [];
        for (const g of porGrupo.values()) {
          if (actual.length && actual.length + g.length > LOTE_MAX) { lotes.push(actual); actual = []; }
          actual.push(...g);
        }
        if (actual.length) lotes.push(actual);

        let i = 0;
        let fallo = null;
        const worker = async () => {
          while (i < lotes.length && !fallo) {
            const lote = lotes[i++];
            try { await corregirLote(sala, lote); }
            catch (e) { fallo = e; }
            actualizarProgreso(sala);
            emitirPronto(sala);
            guardar();
          }
        };
        await Promise.all(Array.from({ length: Math.min(CONCURRENCIA_IA, lotes.length) }, worker));
        if (fallo) throw fallo;
      }

      // 3) Segunda pasada para las dudosas, con Wikipedia como fuente
      const dudosas = Object.values(sala.evals).filter((e) => e.estado === 'dudosa' && e.fuente === 'ia');
      if (dudosas.length && dudosas.length <= 40) {
        c.paso = 'Consultando fuentes para las dudosas';
        emitir(sala);
        try { await segundaPasada(sala, dudosas); } catch (e) { console.error('STOP: segunda pasada falló:', e.message || e); }
      }

      // 4) Lo que siga dudoso se vota entre todos
      for (const e of Object.values(sala.evals)) {
        if (e.estado === 'dudosa' && !e.reclamacion) {
          e.reclamacion = { por: null, auto: true, motivo: 'El árbitro no ha podido verificarla.', ts: Date.now(), estado: sala.config.resolucion.votacion ? 'votacion' : 'anfitrion', votos: {} };
        }
      }
      puntuar(sala);
      actualizarProgreso(sala);
      c.estado = 'ok'; c.paso = 'Terminado';
      sala.fase = 'resultados';
      sala.resultadosVersion++;
      tocar(sala, true);
    } catch (e) {
      console.error('STOP: corrección fallida:', e.message || e);
      c.estado = 'error';
      c.error = String(e.message || e).slice(0, 300);
      actualizarProgreso(sala);
      tocar(sala, true);
    } finally {
      corrigiendo.delete(sala.code);
    }
  }

  function entidadesYaUsadas(sala, lote) {
    const grupos = new Map();
    for (const it of lote) grupos.set(`${it.ronda}|${it.categoria}`, true);
    const out = [];
    for (const k of grupos.keys()) {
      const [rn, cat] = k.split('|');
      const ents = new Set();
      for (const e of Object.values(sala.evals)) {
        if (e.ronda === Number(rn) && e.cat === cat && e.estado === 'correcta' && e.entidad) ents.add(e.entidad);
      }
      if (ents.size) out.push({ ronda: Number(rn), categoria: cat, entidades: [...ents] });
    }
    return out;
  }

  async function corregirLote(sala, lote, intentoExtra = true) {
    const mapa = new Map();
    const entrada = lote.map((it, k) => { const sid = 'r' + k; mapa.set(sid, it); return { id: sid, ronda: it.ronda, categoria: CAT[it.categoria].nombre, letra: it.letra, respuesta: it.respuesta }; });
    const ya = entidadesYaUsadas(sala, lote).map((g) => ({ ronda: g.ronda, categoria: CAT[g.categoria].nombre, entidades: g.entidades }));
    const user = `Criterios de las categorías de este lote:\n${criteriosDeLote(lote)}\n\n` +
      (ya.length ? `Entidades ya usadas (reutilízalas si es lo mismo): ${JSON.stringify(ya)}\n\n` : '') +
      `Respuestas a corregir (${entrada.length}):\n${JSON.stringify(entrada)}`;
    sala.correccion.llamadasIA++;
    const json = await conReintentos(async () => extraerJSON(await llamarIA(SISTEMA_ARBITRO, user, Math.min(16000, 400 + entrada.length * 160))));
    const lista = Array.isArray(json?.resultados) ? json.resultados : [];
    const faltan = [];
    const recibidos = new Map(lista.map((x) => [String(x?.id), x]));
    for (const [sid, it] of mapa) {
      const raw = recibidos.get(sid);
      if (!raw) { faltan.push(it); continue; }
      const v = veredicto(raw);
      // Ya se comprobó la letra literal; si la IA detecta que bien escrita NO empieza por la letra (error forzado), no vale
      if (v.letraOk === false && v.estado === 'correcta') { v.estado = 'incorrecta'; v.explicacion = v.explicacion || `Bien escrita no empieza por la ${it.letra}.`; }
      if (!v.entidad) v.entidad = slug(v.normalizada || it.respuesta);
      aplicarEval(sala, it.id, { texto: it.respuesta, fuente: 'ia', ...v });
      for (const c of it.copias || []) aplicarEval(sala, c.id, { texto: c.texto, fuente: 'ia', ...v });
      if (v.estado !== 'dudosa' && v.confianza >= 0.85) guardarCache(it.categoria, it.respuesta, v);
    }
    if (faltan.length) {
      if (intentoExtra) return corregirLote(sala, faltan, false);
      for (const it of faltan) {
        for (const x of [{ id: it.id, texto: it.respuesta }, ...(it.copias || [])]) aplicarEval(sala, x.id, { texto: x.texto, estado: 'dudosa', fuente: 'ia', entidad: slug(it.respuesta), confianza: 0, explicacion: 'El árbitro no devolvió veredicto.' });
      }
    }
  }

  function guardarCache(cat, texto, v) {
    st.cache[claveCache(cat, texto)] = {
      estado: v.estado, entidad: v.entidad, normalizada: v.normalizada, correccion: v.correccion,
      explicacion: v.explicacion, inventada: v.inventada, creativa: v.creativa, confianza: v.confianza, ts: Date.now(), usos: 0
    };
    const claves = Object.keys(st.cache);
    if (claves.length > MAX_CACHE) {
      claves.sort((a, b) => (st.cache[a].ts || 0) - (st.cache[b].ts || 0));
      for (const k of claves.slice(0, claves.length - MAX_CACHE)) delete st.cache[k];
    }
  }

  async function segundaPasada(sala, dudosas) {
    const entrada = [];
    const mapa = new Map();
    await Promise.all(dudosas.map(async (e, k) => {
      const r = sala.rondas.find((x) => x.n === e.ronda);
      const fuente = await wiki(e.texto);
      const sid = 'd' + k;
      mapa.set(sid, e);
      entrada.push({ id: sid, categoria: CAT[e.cat].nombre, letra: r.letra, respuesta: e.texto, wikipedia: fuente || '(sin resultados)' });
    }));
    sala.correccion.llamadasIA++;
    const user = `Segunda revisión de respuestas dudosas. Tienes resultados de búsqueda en Wikipedia en español como fuente (pueden no ser relevantes). Si ahora puedes verificarla con seguridad, decide; si no, deja "dudosa".\nCriterios:\n${criteriosDeLote(dudosas.map((e) => ({ categoria: e.cat })))}\n\n${JSON.stringify(entrada)}`;
    const json = await conReintentos(async () => extraerJSON(await llamarIA(SISTEMA_ARBITRO, user, 400 + entrada.length * 180)), 2);
    for (const raw of json?.resultados || []) {
      const e = mapa.get(String(raw?.id));
      if (!e) continue;
      const v = veredicto(raw);
      if (v.estado === 'dudosa') continue;
      if (!v.entidad) v.entidad = e.entidad;
      aplicarEval(sala, e.id, { texto: e.texto, fuente: 'ia+wikipedia', ...v });
      if (v.confianza >= 0.9) guardarCache(e.cat, e.texto, v);
    }
  }

  // ---------- Corrección entre jugadores (sin IA) ----------
  // Las reglas objetivas se aplican solas (vacías y letra inicial). Todo lo demás vale de
  // entrada; si alguien cree que una respuesta no vale, la reclama y se vota.
  function claveManual(texto) {
    return slug(texto).split(' ').map((w) => (w.length > 4 && w.endsWith('es') ? w.slice(0, -2) : (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))).join(' ');
  }
  function corregirManual(sala) {
    sala.modoCorreccion = 'manual';
    for (const r of sala.rondas) for (const cat of r.cats) for (const p of r.participantes) {
      const id = evId(r.n, cat, p);
      const texto = String(r.respuestas[p]?.[cat] || '').trim();
      if (!texto) aplicarEval(sala, id, { texto: '', estado: 'vacia', fuente: 'reglas', explicacion: 'Sin respuesta.' });
      else if (letraInicial(texto) !== r.letra) aplicarEval(sala, id, { texto, estado: 'incorrecta', fuente: 'reglas', letraOk: false, explicacion: `No empieza por la ${r.letra}.`, entidad: slug(texto) });
      else aplicarEval(sala, id, { texto, estado: 'correcta', fuente: 'manual', entidad: claveManual(texto), explicacion: 'Vale mientras nadie la reclame.' });
    }
    puntuar(sala);
    sala.fase = 'resultados';
    sala.resultadosVersion++;
    tocar(sala, true);
  }

  // ---------- Puntuación (la decide SIEMPRE el servidor) ----------
  function puntuar(sala) {
    const P = sala.config.puntos;
    for (const r of sala.rondas) {
      for (const cat of r.cats) {
        const evs = r.participantes.map((p) => sala.evals[evId(r.n, cat, p)]).filter(Boolean);
        const validas = evs.filter((e) => e.estado === 'correcta');
        const cuenta = new Map();
        for (const e of validas) { const k = e.entidad || slug(e.texto); cuenta.set(k, (cuenta.get(k) || 0) + 1); }
        for (const e of evs) {
          if (e.estado !== 'correcta') { e.puntos = 0; e.tipo = e.estado; continue; }
          const k = e.entidad || slug(e.texto);
          if (validas.length === 1) { e.puntos = P.unico; e.tipo = 'solo'; }
          else if (cuenta.get(k) === 1) { e.puntos = P.nuevo; e.tipo = 'unica'; }
          else { e.puntos = P.repetida; e.tipo = 'repetida'; }
        }
      }
    }
  }

  // ---------- Reclamaciones ----------
  const pendientes = (sala) => Object.values(sala.evals || {}).filter((e) => e.reclamacion && ['revisando', 'votacion', 'anfitrion'].includes(e.reclamacion.estado));

  function votantes(sala, ev) {
    return activos(sala).map((j) => j.id).filter((p) => p !== ev.pid);
  }
  function cambiarEstado(sala, ev, nuevo, por, motivo) {
    if (ev.estado === nuevo) return;
    ev.cambios.push({ de: ev.estado, a: nuevo, por, motivo: limpio(motivo, 160), ts: Date.now() });
    ev.estado = nuevo;
    if (nuevo === 'correcta' && !ev.entidad) ev.entidad = slug(ev.texto);
  }
  function objetivo(ev) {
    // Lo que pide la reclamación: invertir el veredicto (las dudosas se votan como "¿vale?")
    return ev.estado === 'correcta' ? 'incorrecta' : 'correcta';
  }
  function cerrarReclamacion(sala, ev, aceptada, por, motivo) {
    const rec = ev.reclamacion;
    rec.estado = aceptada ? 'aceptada' : 'rechazada';
    rec.resuelta = Date.now();
    rec.resueltaPor = por;
    if (aceptada) cambiarEstado(sala, ev, rec.objetivo || objetivo(ev), por, motivo);
    else if (ev.estado === 'dudosa') cambiarEstado(sala, ev, 'incorrecta', por, motivo);
    puntuar(sala);
    sala.resultadosVersion++;
    tocar(sala, true);
  }
  function comprobarVotacion(sala, ev) {
    const rec = ev.reclamacion;
    if (!rec || rec.estado !== 'votacion') return;
    const vs = votantes(sala, ev);
    const si = vs.filter((p) => rec.votos[p] === true).length;
    const no = vs.filter((p) => rec.votos[p] === false).length;
    const n = vs.length;
    if (n === 0) { if (sala.config.resolucion.anfitrion) { rec.estado = 'anfitrion'; tocar(sala); } else cerrarReclamacion(sala, ev, false, 'votacion', 'Nadie puede votar.'); return; }
    if (si * 2 > n) cerrarReclamacion(sala, ev, true, 'votacion', `Votación ${si}-${no}`);
    else if (no * 2 >= n) cerrarReclamacion(sala, ev, false, 'votacion', `Votación ${si}-${no}`);
  }

  async function revisarReclamacion(sala, id) {
    const ev = sala.evals[id];
    if (!ev?.reclamacion || ev.reclamacion.estado !== 'revisando') return;
    const rec = ev.reclamacion;
    const r = sala.rondas.find((x) => x.n === ev.ronda);
    const pasarAVoto = () => {
      rec.estado = sala.config.resolucion.votacion ? 'votacion' : (sala.config.resolucion.anfitrion ? 'anfitrion' : 'rechazada');
      if (rec.estado === 'rechazada') { cerrarReclamacion(sala, ev, false, 'ia', 'La IA mantiene su veredicto.'); return; }
      sala.resultadosVersion++;
      tocar(sala, true);
    };
    if (sala.modoCorreccion === 'manual' || !sala.config.resolucion.ia || !proveedorIA()) return pasarAVoto();
    try {
      const fuente = await wiki(ev.texto);
      const entrada = [{ id: 'x', categoria: CAT[ev.cat].nombre, letra: r.letra, respuesta: ev.texto, veredictoAnterior: ev.estado, explicacionAnterior: ev.explicacion || '', motivoReclamacion: rec.motivo || '', wikipedia: fuente || '(sin resultados)' }];
      const user = `REVISIÓN DE UNA RECLAMACIÓN. Vuelve a juzgar esta respuesta desde cero, con imparcialidad: no te dejes convencer solo por el motivo del jugador, pero corrige el veredicto anterior si era un error. Puedes usar el resultado de Wikipedia como fuente.\nCriterio: ${CAT[ev.cat].nombre}: ${CRITERIO_CAT[ev.cat]}\n\n${JSON.stringify(entrada)}`;
      const json = await conReintentos(async () => extraerJSON(await llamarIA(SISTEMA_ARBITRO, user, 800)), 2);
      const v = veredicto((json?.resultados || [])[0]);
      rec.ia = { estado: v.estado, explicacion: v.explicacion, confianza: v.confianza };
      if (v.estado !== 'dudosa' && v.estado === rec.objetivo && v.confianza >= 0.7) {
        if (v.entidad) ev.entidad = v.entidad;
        ev.explicacion = v.explicacion || ev.explicacion;
        if (v.confianza >= 0.9) guardarCache(ev.cat, ev.texto, v);
        return cerrarReclamacion(sala, ev, true, 'ia', 'Segunda revisión de la IA');
      }
      pasarAVoto();
    } catch (e) {
      rec.ia = { error: String(e.message || e).slice(0, 160) };
      pasarAVoto();
    }
  }

  // ---------- Final: clasificación, premios, estadísticas, logros ----------
  function finalizar(sala) {
    puntuar(sala);
    const ids = sala.jugadores.map((j) => j.id);
    const por = Object.fromEntries(ids.map((id) => [id, {
      id, name: nombre(id), foto: foto(id), puntos: 0, correctas: 0, incorrectas: 0, unicas: 0, repetidas: 0, solo: 0,
      inventadas: 0, vacias: 0, dudosas: 0, stops: 0, futbolOk: 0, creativas: 0, reclamacionesAceptadas: 0, rondasPerfectas: 0, porCategoria: {}
    }]));
    for (const e of Object.values(sala.evals)) {
      const x = por[e.pid]; if (!x) continue;
      x.puntos += e.puntos || 0;
      const pc = x.porCategoria[e.cat] || (x.porCategoria[e.cat] = { ok: 0, total: 0 });
      pc.total++;
      if (e.estado === 'correcta') {
        x.correctas++; pc.ok++;
        if (e.tipo === 'repetida') x.repetidas++; else x.unicas++;
        if (e.tipo === 'solo') x.solo++;
        if (CATS_FUTBOL.includes(e.cat)) x.futbolOk++;
        if (e.creativa) x.creativas++;
      } else if (e.estado === 'vacia') x.vacias++;
      else if (e.estado === 'dudosa') x.dudosas++;
      else { x.incorrectas++; if (e.inventada) x.inventadas++; }
      if (e.reclamacion?.estado === 'aceptada' && e.reclamacion.por === e.pid) x.reclamacionesAceptadas++;
    }
    for (const r of sala.rondas) {
      if (r.stopPor && por[r.stopPor]) por[r.stopPor].stops++;
      for (const p of r.participantes) {
        if (!por[p]) continue;
        const todas = r.cats.every((c) => { const e = sala.evals[evId(r.n, c, p)]; return e && e.estado === 'correcta' && e.tipo !== 'repetida'; });
        if (todas && r.cats.length) por[p].rondasPerfectas++;
      }
    }
    // Clasificación: puntos; desempate por respuestas válidas únicas; si sigue, se comparte puesto
    const lista = Object.values(por).sort((a, b) => b.puntos - a.puntos || b.unicas - a.unicas || a.name.localeCompare(b.name, 'es'));
    lista.forEach((x, i) => {
      const prev = lista[i - 1];
      x.puesto = prev && prev.puntos === x.puntos && prev.unicas === x.unicas ? prev.puesto : i + 1;
    });
    // Premios especiales (humorísticos, sin puntos)
    const campo = { diccionario: 'correctas', original: 'unicas', reystop: 'stops', inventor: 'inventadas', futbol: 'futbolOk', creativo: 'creativas', despistado: 'vacias', incomprendido: 'reclamacionesAceptadas' };
    const premios = [];
    for (const p of PREMIOS) {
      const k = campo[p.id];
      const max = Math.max(0, ...lista.map((x) => x[k]));
      if (max <= 0) continue;
      premios.push({ ...p, valor: max, ganadores: lista.filter((x) => x[k] === max).map((x) => ({ id: x.id, name: x.name, foto: x.foto })) });
    }
    // Estadísticas y logros (solo una vez por partida)
    const nuevosLogros = {};
    if (!sala.statsAplicadas) {
      sala.statsAplicadas = true;
      for (const x of lista) {
        const s = st.jugadores[x.id] || (st.jugadores[x.id] = statsVacias(x.name));
        s.name = x.name;
        s.partidas++; s.puntos += x.puntos; s.record = Math.max(s.record, x.puntos);
        for (const k of ['correctas', 'incorrectas', 'unicas', 'repetidas', 'inventadas', 'vacias', 'dudosas', 'stops', 'futbolOk', 'rondasPerfectas', 'reclamacionesAceptadas']) s[k] = (s[k] || 0) + x[k];
        for (const [c, v] of Object.entries(x.porCategoria)) {
          const pc = s.porCategoria[c] || (s.porCategoria[c] = { ok: 0, total: 0 });
          pc.ok += v.ok; pc.total += v.total;
        }
        if (x.puesto <= 3) s.podios++;
        if (x.puesto === 1) { s.ganadas++; s.rachaActual++; s.mejorRacha = Math.max(s.mejorRacha, s.rachaActual); } else s.rachaActual = 0;
        s.ultima = Date.now();
        for (const l of LOGROS) {
          if (!s.logros[l.id] && l.ok(s)) {
            s.logros[l.id] = Date.now();
            (nuevosLogros[x.id] || (nuevosLogros[x.id] = [])).push({ id: l.id, emoji: l.emoji, titulo: l.titulo });
          }
        }
      }
      // Historial (para volver a consultar todo)
      st.historial.unshift({
        id: sala.partidaId, code: sala.code, ts: Date.now(), inicio: sala.rondas[0]?.inicio || sala.creada,
        config: { rondas: sala.config.rondas, puntos: sala.config.puntos },
        clasificacion: lista.map((x) => ({ id: x.id, name: x.name, puntos: x.puntos, puesto: x.puesto, correctas: x.correctas, unicas: x.unicas })),
        premios: premios.map((p) => ({ id: p.id, emoji: p.emoji, titulo: p.titulo, ganadores: p.ganadores.map((g) => g.name) })),
        detalle: detalleResultados(sala, true)
      });
      st.historial = st.historial.slice(0, MAX_HISTORIAL);
    }
    sala.final = { clasificacion: lista, premios, nuevosLogros: sala.final?.nuevosLogros || nuevosLogros };
    sala.fase = 'final';
    tocar(sala, true);
  }

  // Resultados ronda a ronda (respuestas de todos: solo se pueden ver al acabar)
  function detalleResultados(sala, compacto = false) {
    return {
      jugadores: sala.jugadores.map((j) => ({ id: j.id, name: j.name, ...(compacto ? {} : { foto: foto(j.id) }) })),
      rondas: sala.rondas.map((r) => ({
        n: r.n, letra: r.letra, cats: r.cats, participantes: r.participantes,
        stopPor: r.stopPor ? nombre(r.stopPor) : null, porVoto: r.porVoto,
        celdas: Object.fromEntries(r.cats.map((c) => [c, Object.fromEntries(r.participantes.map((p) => {
          const e = sala.evals[evId(r.n, c, p)] || { estado: 'vacia', texto: '' };
          const base = { texto: e.texto || '', estado: e.estado, tipo: e.tipo || e.estado, puntos: e.puntos || 0, explicacion: e.explicacion || '', correccion: e.correccion || '' };
          if (compacto) return [p, base];
          return [p, {
            ...base, id: evId(r.n, c, p), fuente: e.fuente, confianza: e.confianza, creativa: !!e.creativa, inventada: !!e.inventada,
            letraFallo: e.fuente === 'reglas' && e.estado === 'incorrecta',
            cambios: e.cambios || [],
            reclamacion: e.reclamacion ? {
              estado: e.reclamacion.estado, auto: !!e.reclamacion.auto, por: e.reclamacion.por ? nombre(e.reclamacion.por) : null, porId: e.reclamacion.por,
              motivo: e.reclamacion.motivo, objetivo: e.reclamacion.objetivo || objetivo(e), ia: e.reclamacion.ia || null,
              si: Object.values(e.reclamacion.votos || {}).filter((x) => x === true).length,
              no: Object.values(e.reclamacion.votos || {}).filter((x) => x === false).length,
              votos: e.reclamacion.votos || {}, votantes: votantes(sala, e).length
            } : null
          }];
        }))]))
      }))
    };
  }

  // ---------- Limpieza de salas viejas ----------
  setInterval(() => {
    const ahora = Date.now();
    let cambio = false;
    for (const s of Object.values(st.salas)) {
      const limite = ['sala', 'final'].includes(s.fase) ? 12 * 3600e3 : 72 * 3600e3;
      if (ahora - (s.actualizada || 0) > limite && !conexiones.get(s.code)?.size) { delete st.salas[s.code]; cambio = true; }
    }
    if (cambio) guardar();
  }, 30 * 60e3).unref();

  // =====================================================================
  // RUTAS
  // =====================================================================
  const base = '/api/stop';
  const handler = (fn) => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { await listo; } catch { /* sigue */ }
    try { await tkt.listo; } catch { /* sigue */ }
    try { await fn(req, res); } catch (e) {
      console.error('STOP:', e);
      if (!res.headersSent) res.status(500).json({ error: 'Error del servidor. Inténtalo de nuevo.' });
    }
  };
  const err = (res, code, msg, extra = {}) => res.status(code).json({ error: msg, ...extra });
  // Acciones dentro de una sala: comprueba identidad, sala y que el jugador esté en ella
  function enSala(req, res) {
    const yo = quien(req);
    if (!yo) { err(res, 403, 'Elige quién eres primero.', { identidad: true }); return null; }
    const sala = salaDe(req.body?.code ?? req.query?.code);
    if (!sala) { err(res, 404, 'Esa sala no existe o ya ha caducado.'); return null; }
    const j = jugadorDe(sala, yo.id);
    if (!j) { err(res, 403, 'No estás en esta sala.'); return null; }
    return { yo, sala, j };
  }

  app.get(`${base}/info`, handler((req, res) => {
    res.json({ ok: true, categorias: STOP_CATEGORIAS, letras: ABC, dificiles: LETRAS_DIFICILES, config: DEFAULT_CONFIG(), premios: PREMIOS, logros: LOGROS.map(({ ok, ...l }) => l), ia: !!proveedorIA(), maxJugadores: MAX_JUGADORES, minJugadores: MIN_JUGADORES });
  }));

  app.get(`${base}/yo`, handler((req, res) => {
    const yo = quien(req);
    const usuarios = tkt.usuarios().filter((u) => !u.taken).map((u) => ({ id: u.id, name: u.name }));
    if (!yo) return res.json({ ok: true, yo: null, usuarios });
    const activa = Object.values(st.salas).filter((s) => { const j = jugadorDe(s, yo.id); return j && !j.fuera && s.fase !== 'final'; })
      .sort((a, b) => b.actualizada - a.actualizada)[0];
    res.json({ ok: true, yo: { ...yo, foto: foto(yo.id) }, salaActiva: activa ? activa.code : null, usuarios });
  }));

  app.post(`${base}/crear`, handler((req, res) => {
    const yo = quien(req);
    if (!yo) return err(res, 403, 'Elige quién eres primero.', { identidad: true });
    quitarDeOtrasSalas(yo.id, null);
    const sala = salaNueva(yo.id);
    sala.jugadores.push({ id: yo.id, name: yo.name, listo: true, unido: Date.now() });
    if (req.body?.config) sala.config = sanearConfig(req.body.config, sala.config);
    tocar(sala, true);
    res.json({ ok: true, code: sala.code });
  }));

  app.post(`${base}/unirse`, handler((req, res) => {
    const yo = quien(req);
    if (!yo) return err(res, 403, 'Elige quién eres primero.', { identidad: true });
    const sala = salaDe(req.body?.code);
    if (!sala) return err(res, 404, 'No hay ninguna sala con ese código.');
    if (sala.expulsados.includes(yo.id)) return err(res, 403, 'Te han echado de esta sala. 🥲');
    const j = jugadorDe(sala, yo.id);
    if (j) {
      // Reconexión (o vuelta tras salir a mitad): no se pierde nada
      if (j.fuera) { j.fuera = false; if (!activos(sala).some((x) => x.id === sala.host)) sala.host = yo.id; }
      quitarDeOtrasSalas(yo.id, sala.code);
      tocar(sala);
      return res.json({ ok: true, code: sala.code });
    }
    if (sala.fase !== 'sala') return err(res, 409, 'Esa partida ya ha empezado.');
    if (sala.jugadores.length >= MAX_JUGADORES) return err(res, 409, `La sala está llena (máximo ${MAX_JUGADORES}).`);
    quitarDeOtrasSalas(yo.id, sala.code);
    sala.jugadores.push({ id: yo.id, name: yo.name, listo: false, unido: Date.now() });
    tocar(sala, true);
    res.json({ ok: true, code: sala.code });
  }));

  app.post(`${base}/salir`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    salirDe(c.sala, c.yo.id);
    if (!activos(c.sala).length && c.sala.fase === 'sala') delete st.salas[c.sala.code];
    guardar(true);
    res.json({ ok: true });
  }));

  app.post(`${base}/expulsar`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    if (sala.host !== yo.id) return err(res, 403, 'Solo el anfitrión puede echar a alguien.');
    if (sala.fase !== 'sala') return err(res, 409, 'Solo se puede echar a alguien antes de empezar.');
    const id = String(req.body?.jugador || '');
    if (id === yo.id) return err(res, 400, 'No te puedes echar a ti mismo.');
    if (!jugadorDe(sala, id)) return err(res, 404, 'Ese jugador no está en la sala.');
    sala.jugadores = sala.jugadores.filter((j) => j.id !== id);
    sala.expulsados.push(id);
    tocar(sala, true);
    const set = conexiones.get(sala.code)?.get(id);
    if (set) for (const r of set) { try { r.write(`event: expulsado\ndata: {}\n\n`); } catch { /* nada */ } }
    res.json({ ok: true });
  }));

  app.post(`${base}/listo`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    if (c.sala.fase !== 'sala') return err(res, 409, 'La partida ya ha empezado.');
    c.j.listo = c.sala.host === c.yo.id ? true : !!req.body?.listo;
    tocar(c.sala);
    res.json({ ok: true });
  }));

  app.post(`${base}/config`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    if (c.sala.host !== c.yo.id) return err(res, 403, 'Solo el anfitrión cambia la configuración.');
    if (c.sala.fase !== 'sala') return err(res, 409, 'La partida ya ha empezado.');
    c.sala.config = sanearConfig(req.body?.config, c.sala.config);
    tocar(c.sala);
    res.json({ ok: true, config: c.sala.config });
  }));

  app.post(`${base}/empezar`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    if (sala.host !== yo.id) return err(res, 403, 'Solo el anfitrión puede empezar.');
    if (sala.fase !== 'sala') return err(res, 409, 'La partida ya ha empezado.');
    const act = activos(sala);
    if (act.length < MIN_JUGADORES) return err(res, 409, `Hacen falta al menos ${MIN_JUGADORES} jugadores.`);
    const noListos = act.filter((j) => !j.listo && j.id !== sala.host);
    if (noListos.length) return err(res, 409, `Faltan por estar preparados: ${noListos.map((j) => j.name).join(', ')}.`);
    sala.config = sanearConfig({}, sala.config);
    nuevaRonda(sala);
    tocar(sala, true);
    res.json({ ok: true });
  }));

  app.post(`${base}/respuestas`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    const r = sala.rondas[sala.rondas.length - 1];
    if (sala.fase !== 'jugando' || !r || r.fin || Number(req.body?.ronda) !== r.n) return err(res, 409, 'La ronda ya está cerrada.', { cerrada: true });
    if (!r.participantes.includes(yo.id)) return err(res, 409, 'Esta ronda la ves desde fuera; juegas la siguiente.');
    guardarRespuestas(sala, r, yo.id, req.body?.respuestas);
    sala.actualizada = Date.now();
    guardar();
    emitirPronto(sala); // solo cambia el contador de categorías rellenadas
    res.json({ ok: true });
  }));

  app.post(`${base}/stop`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    const r = sala.rondas[sala.rondas.length - 1];
    if (sala.fase !== 'jugando' || !r || r.fin || Number(req.body?.ronda) !== r.n) return err(res, 409, 'La ronda ya está cerrada.', { cerrada: true });
    if (!r.participantes.includes(yo.id)) return err(res, 409, 'No juegas esta ronda.');
    guardarRespuestas(sala, r, yo.id, req.body?.respuestas);
    const mias = r.respuestas[yo.id] || {};
    const vacias = r.cats.filter((k) => !String(mias[k] || '').trim());
    if (vacias.length && !sala.config.stopConVacias) return err(res, 409, `Te faltan ${vacias.length} categoría(s) por rellenar.`);
    cerrarRonda(sala, yo.id, false);
    res.json({ ok: true });
  }));

  app.post(`${base}/votar-cierre`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    const r = sala.rondas[sala.rondas.length - 1];
    if (sala.fase !== 'jugando' || !r || r.fin) return err(res, 409, 'La ronda ya está cerrada.');
    const quiere = req.body?.voto !== false;
    r.votosCerrar = r.votosCerrar.filter((p) => p !== yo.id);
    if (quiere) r.votosCerrar.push(yo.id);
    tocar(sala);
    comprobarVotoCierre(sala);
    res.json({ ok: true });
  }));

  app.post(`${base}/siguiente`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    if (sala.fase !== 'pausa') return err(res, 409, 'No toca nueva ronda ahora.');
    const hostOnline = online(sala, sala.host) && activos(sala).some((j) => j.id === sala.host);
    if (sala.host !== yo.id && hostOnline) return err(res, 403, 'La siguiente ronda la lanza el anfitrión.');
    if (sala.host !== yo.id) sala.host = yo.id; // el anfitrión se ha ido: toma el mando quien pulsa
    nuevaRonda(sala);
    tocar(sala, true);
    res.json({ ok: true });
  }));

  // El anfitrión elige quién corrige: 'ia' o 'manual'. Si la IA falla, también se puede pasar a manual.
  app.post(`${base}/modo-correccion`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    const modo = req.body?.modo === 'manual' ? 'manual' : 'ia';
    const errorIA = sala.fase === 'corrigiendo' && sala.correccion?.estado === 'error' && !corrigiendo.has(sala.code);
    if (sala.fase !== 'eleccion' && !(errorIA && modo === 'manual')) return err(res, 409, 'Ahora no se puede elegir cómo corregir.');
    const hostOnline = online(sala, sala.host) && activos(sala).some((j) => j.id === sala.host);
    if (sala.host !== yo.id && hostOnline) return err(res, 403, 'Lo elige el anfitrión.');
    if (sala.host !== yo.id) sala.host = yo.id;
    if (modo === 'manual') {
      sala.evals = {}; // por si la IA dejó algo a medias: se empieza limpio
      corregirManual(sala);
      return res.json({ ok: true });
    }
    if (!proveedorIA()) return err(res, 409, 'La IA no está configurada en el servidor. Corregid vosotros.');
    sala.modoCorreccion = 'ia';
    sala.fase = 'corrigiendo';
    prepararCorreccion(sala);
    tocar(sala, true);
    res.json({ ok: true });
    corregir(sala);
  }));

  app.post(`${base}/reintentar`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala } = c;
    if (sala.fase !== 'corrigiendo') return err(res, 409, 'No hay ninguna corrección que reintentar.');
    if (corrigiendo.has(sala.code)) return err(res, 409, 'La corrección ya está en marcha.');
    corregir(sala);
    res.json({ ok: true });
  }));

  app.get(`${base}/resultados`, handler((req, res) => {
    const yo = quien(req);
    const sala = salaDe(req.query.code);
    if (!yo || !sala || !jugadorDe(sala, yo.id)) return err(res, 403, 'No estás en esa sala.');
    if (!['resultados', 'final'].includes(sala.fase)) return err(res, 409, 'Los resultados salen cuando el árbitro termine de corregir.');
    res.json({ ok: true, version: sala.resultadosVersion, ...detalleResultados(sala), resolucion: sala.config.resolucion, pendientes: pendientes(sala).length, puntos: sala.config.puntos });
  }));

  app.post(`${base}/reclamar`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    if (sala.fase !== 'resultados') return err(res, 409, 'Ahora no se puede reclamar.');
    const ev = sala.evals[String(req.body?.id || '')];
    if (!ev) return err(res, 404, 'Esa respuesta no existe.');
    if (ev.estado === 'vacia') return err(res, 400, 'Una respuesta vacía no se puede reclamar.');
    if (ev.fuente === 'reglas') return err(res, 400, 'No empieza por la letra: eso no se puede reclamar.');
    if (ev.reclamacion && ev.reclamacion.estado !== 'rechazada' && ev.reclamacion.estado !== 'aceptada') return err(res, 409, 'Esa respuesta ya está en revisión.');
    if (ev.reclamacion && (ev.reclamacion.estado === 'aceptada' || ev.reclamacion.estado === 'rechazada') && !ev.reclamacion.auto) return err(res, 409, 'Esa respuesta ya se reclamó una vez.');
    ev.reclamacion = { por: yo.id, motivo: limpio(req.body?.motivo, 200), ts: Date.now(), estado: 'revisando', votos: {}, objetivo: objetivo(ev) };
    sala.resultadosVersion++;
    tocar(sala, true);
    res.json({ ok: true });
    revisarReclamacion(sala, ev.id);
  }));

  app.post(`${base}/votar`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    const ev = sala.evals[String(req.body?.id || '')];
    if (!ev?.reclamacion || ev.reclamacion.estado !== 'votacion') return err(res, 409, 'Esa votación ya está cerrada.');
    if (ev.pid === yo.id) return err(res, 403, 'No puedes votar tu propia respuesta.');
    if (c.j.fuera) return err(res, 403, 'Has salido de la partida.');
    ev.reclamacion.votos[yo.id] = req.body?.voto === true;
    sala.resultadosVersion++;
    tocar(sala);
    comprobarVotacion(sala, ev);
    res.json({ ok: true });
  }));

  app.post(`${base}/resolver`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    if (sala.host !== yo.id) return err(res, 403, 'Solo el anfitrión puede resolver a mano.');
    if (!sala.config.resolucion.anfitrion) return err(res, 403, 'La resolución del anfitrión está desactivada.');
    const ev = sala.evals[String(req.body?.id || '')];
    if (!ev?.reclamacion || !['votacion', 'anfitrion', 'revisando'].includes(ev.reclamacion.estado)) return err(res, 409, 'No hay nada que resolver en esa respuesta.');
    ev.reclamacion.objetivo = ev.reclamacion.objetivo || objetivo(ev);
    const valida = req.body?.valida === true;
    const aceptada = (ev.reclamacion.objetivo === 'correcta') === valida;
    cerrarReclamacion(sala, ev, aceptada, 'anfitrion', `Decisión del anfitrión (${nombre(yo.id)})`);
    res.json({ ok: true });
  }));

  app.post(`${base}/finalizar`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    if (sala.fase !== 'resultados') return err(res, 409, 'Todavía no se puede cerrar la partida.');
    if (sala.host !== yo.id && online(sala, sala.host)) return err(res, 403, 'El podio lo destapa el anfitrión.');
    const p = pendientes(sala).length;
    if (p) return err(res, 409, `Quedan ${p} reclamación(es) por resolver.`);
    finalizar(sala);
    res.json({ ok: true });
  }));

  app.post(`${base}/revancha`, handler((req, res) => {
    const c = enSala(req, res); if (!c) return;
    const { sala, yo } = c;
    if (sala.fase !== 'final') return err(res, 409, 'La partida aún no ha terminado.');
    if (sala.host !== yo.id && online(sala, sala.host)) return err(res, 403, 'La revancha la lanza el anfitrión.');
    Object.assign(sala, {
      partidaId: crypto.randomUUID(), host: yo.id, fase: 'sala', letrasUsadas: [], categoriasFijas: null, rondas: [],
      correccion: null, evals: {}, resultadosVersion: 0, final: null, statsAplicadas: false, modoCorreccion: null
    });
    sala.jugadores = activos(sala).map((j) => ({ ...j, listo: j.id === yo.id }));
    tocar(sala, true);
    res.json({ ok: true });
  }));

  // ---------- Directo (SSE) ----------
  app.get(`${base}/stream`, handler((req, res) => {
    const yo = quien(req);
    const sala = salaDe(req.query.code);
    if (!yo || !sala || !jugadorDe(sala, yo.id)) return err(res, 403, 'No estás en esa sala.');
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    res.write('retry: 2000\n\n');
    if (!conexiones.has(sala.code)) conexiones.set(sala.code, new Map());
    const mapa = conexiones.get(sala.code);
    if (!mapa.has(yo.id)) mapa.set(yo.id, new Set());
    const set = mapa.get(yo.id);
    const eraOffline = set.size === 0;
    set.add(res);
    clearTimeout(offlineTimers.get(`${sala.code}|${yo.id}`));
    if (eraOffline) emitir(sala); else res.write(`data: ${JSON.stringify(vista(sala, yo.id))}\n\n`);
    req.on('close', () => {
      set.delete(res);
      if (set.size) return;
      // Avisamos de la desconexión enseguida; si es el anfitrión y no vuelve, pasa el mando
      emitirPronto(sala);
      const k = `${sala.code}|${yo.id}`;
      offlineTimers.set(k, setTimeout(() => {
        offlineTimers.delete(k);
        if (!st.salas[sala.code] || online(sala, yo.id)) return;
        if (sala.host === yo.id && activos(sala).some((j) => j.id !== yo.id && online(sala, j.id))) { transferirHost(sala); tocar(sala); }
      }, 45000));
    });
  }));
  setInterval(() => {
    for (const mapa of conexiones.values()) for (const set of mapa.values()) for (const r of set) { try { r.write(':ping\n\n'); } catch { /* nada */ } }
  }, 20000).unref();

  // ---------- Clasificación, historial, estadísticas, logros ----------
  function inicioPeriodo(periodo) {
    const hoy = dia(Date.now());
    const [y, m, d] = hoy.split('-').map(Number);
    if (periodo === 'semana') {
      const dt = new Date(Date.UTC(y, m - 1, d));
      const dow = (dt.getUTCDay() + 6) % 7; // lunes = 0
      return new Date(Date.UTC(y, m - 1, d - dow)).toISOString().slice(0, 10);
    }
    if (periodo === 'mes') return `${y}-${String(m).padStart(2, '0')}-01`;
    if (periodo === 'anio') return `${y}-01-01`;
    return null;
  }
  app.get(`${base}/ranking`, handler((req, res) => {
    const periodo = ['semana', 'mes', 'anio', 'total'].includes(req.query.periodo) ? req.query.periodo : 'total';
    const desde = inicioPeriodo(periodo);
    const tabla = new Map();
    const fila = (id, name) => { if (!tabla.has(id)) tabla.set(id, { id, name, foto: foto(id), partidas: 0, ganadas: 0, podios: 0, puntos: 0, record: 0 }); return tabla.get(id); };
    if (!desde) {
      for (const [id, s] of Object.entries(st.jugadores)) Object.assign(fila(id, s.name), { partidas: s.partidas, ganadas: s.ganadas, podios: s.podios, puntos: s.puntos, record: s.record });
    } else {
      for (const h of st.historial) {
        if (dia(h.ts) < desde) continue;
        for (const x of h.clasificacion) {
          const f = fila(x.id, x.name);
          f.partidas++; f.puntos += x.puntos; f.record = Math.max(f.record, x.puntos);
          if (x.puesto === 1) f.ganadas++;
          if (x.puesto <= 3) f.podios++;
        }
      }
    }
    const lista = [...tabla.values()].filter((f) => f.partidas > 0)
      .sort((a, b) => b.ganadas - a.ganadas || b.puntos - a.puntos || a.name.localeCompare(b.name, 'es'));
    res.json({ ok: true, periodo, desde, ranking: lista });
  }));

  app.get(`${base}/historial`, handler((req, res) => {
    res.json({ ok: true, partidas: st.historial.map((h) => ({ id: h.id, ts: h.ts, rondas: h.detalle?.rondas?.length || 0, clasificacion: h.clasificacion, premios: h.premios })) });
  }));
  app.get(`${base}/historial/:id`, handler((req, res) => {
    const h = st.historial.find((x) => x.id === req.params.id);
    if (!h) return err(res, 404, 'Esa partida no está en el historial.');
    res.json({ ok: true, partida: h });
  }));

  app.get(`${base}/perfil`, handler((req, res) => {
    const id = String(req.query.id || tkt.duenoDe(req.query.token) || '').toLowerCase();
    const s = st.jugadores[id];
    const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
    const logros = LOGROS.map(({ ok, ...l }) => ({ ...l, ts: s?.logros?.[l.id] || null }));
    if (!s) return res.json({ ok: true, id, name: nombre(id), foto: foto(id), stats: null, logros });
    let mejor = null, peor = null;
    for (const [c, v] of Object.entries(s.porCategoria || {})) {
      if (v.total < 3) continue;
      const p = v.ok / v.total;
      if (!mejor || p > mejor.p) mejor = { cat: c, p, ok: v.ok, total: v.total };
      if (!peor || p < peor.p) peor = { cat: c, p, ok: v.ok, total: v.total };
    }
    res.json({
      ok: true, id, name: s.name, foto: foto(id), logros,
      stats: { ...s, logros: undefined, porcentajeVictorias: pct(s.ganadas, s.partidas), mejorCategoria: mejor, peorCategoria: peor }
    });
  }));

  app.get(`${base}/jugadores`, handler((req, res) => {
    res.json({ ok: true, jugadores: Object.entries(st.jugadores).map(([id, s]) => ({ id, name: s.name, foto: foto(id), partidas: s.partidas, ganadas: s.ganadas, logros: Object.keys(s.logros || {}).length })).sort((a, b) => b.partidas - a.partidas) });
  }));

  // ---------- Admin ----------
  if (adminAuth) {
    app.get(`${base}/admin/estado`, adminAuth, handler((req, res) => {
      res.json({ ok: true, ia: proveedorIA(), salas: Object.values(st.salas).map((s) => ({ code: s.code, fase: s.fase, jugadores: s.jugadores.length, actualizada: s.actualizada })), cache: Object.keys(st.cache).length, historial: st.historial.length });
    }));
    app.post(`${base}/admin/cache/limpiar`, adminAuth, handler((req, res) => {
      st.cache = {};
      guardar(true);
      res.json({ ok: true });
    }));
  }

  return { listo };
}
