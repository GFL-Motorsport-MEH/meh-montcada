// Tareas de Academia (sustituye a Google Keep). Todo se ve y se edita en la propia fila, sin ventanas aparte.
// Vistas: lista del día, por persona, semana, persona y fecha, y tablero por estado. Las tareas hechas se conservan (Ver hechas).
// Las áreas «Contabilidad» y «Domiciliaciones y pagos» solo las ven quienes tienen permiso de dinero (se aplica en la base de datos).
import { leerV, guardarV, crearAviso, busqueda } from '../vista.js';
import { h, clear, cargando, toast, confirmar, hoyISO, normalizar } from '../ui.js';
import * as api from './api.js';
import { cabecera, refrescar, colorDe, iniciales } from './kit.js';
import { renderMejoras } from './mejoras.js';
import { renderAgenda, siguienteRep, REP_TXT } from './agenda.js';
import { renderReuniones, abrirReunion, llevarAReunion, nombreReunion, proxima, fechaCorta as fechaReu } from './reuniones.js';

const PRIO = ['Normal', 'Importante', 'Urgente'];
const AREAS = { aca: 'Académica', centro: 'Centro', conta: 'Contabilidad', pagos: 'Domiciliaciones y pagos' };
const AREAS_DINERO = ['conta', 'pagos'];
const ESTADOS = { pend: 'Pendiente', curso: 'En curso', hecha: 'Hecha' };
const GRUPOS = [['venc', 'Vencidas'], ['hoy', 'Hoy'], ['sem', 'Próximos 7 días'], ['des', 'Más adelante'], ['sin', 'Sin fecha'], ['hecha', 'Hechas']];
const S = { seccion: 'agenda', quien: 'mias', area: 'all', vista: 'lista', q: '', hechas: false, spec: null, sem: 0 };
// filtros y vista elegidos: se recuerdan al refrescar la página (se leen una sola vez al abrir)
let cargadoS = false;
// clave v2: desde el 17-dic la vista empieza en «Mías» (la persona que ha entrado)
const guardaS = () => guardarV('tareas.S2', { ...S });
function cargaS() {
  const g = leerV('tareas.S2', null) || { seccion: (leerV('tareas.S', {}) || {}).seccion };
  if (['agenda', 'mejoras'].includes(g.seccion)) S.seccion = g.seccion; // Tareas y Reuniones ya están dentro de la Agenda (18-dic)
  if (typeof g.quien === 'string') S.quien = g.quien;
  if (typeof g.area === 'string') S.area = g.area;
  if (VISTAS.some(([k]) => k === g.vista)) S.vista = g.vista;
  if (typeof g.q === 'string') S.q = g.q;
  if (typeof g.hechas === 'boolean') S.hechas = g.hechas;
  if (['venc', 'hoy', 'sem', 'nadie'].includes(g.spec)) S.spec = g.spec;
  if (Number.isInteger(g.sem)) S.sem = g.sem;
}
const VISTAS = [['lista', 'Lista del día'], ['persona', 'Por persona'], ['semana', 'Semana'], ['matriz', 'Persona y fecha'], ['estado', 'Tablero']];
const COL_AREA = { aca: '#2a5bd7', centro: '#5a6b2a', conta: '#7a3fc0', pagos: '#a65f08' };
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const diaCorto = (iso) => { const d = new Date(iso + 'T00:00'); return `${DIAS[d.getDay()]} ${d.getDate()}`; };
const fechaCorta = (iso) => { const d = new Date(iso + 'T00:00'); return `${d.getDate()} ${MESES[d.getMonth()]}`; };
const lunesDe = (iso) => { const d = new Date(iso + 'T00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return fmtISO(d); };
const ayudaAbierta = () => { try { return localStorage.getItem('ac_tareas_ayuda') !== '0'; } catch { return true; } };
const guardarAyuda = (v) => { try { localStorage.setItem('ac_tareas_ayuda', v ? '1' : '0'); } catch { /* sin almacenamiento */ } };

const fmtISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const sumarDias = (iso, n) => { const d = new Date(iso + 'T00:00'); d.setDate(d.getDate() + n); return fmtISO(d); };
const sumarMes = (iso) => { const d = new Date(iso + 'T00:00'); d.setMonth(d.getMonth() + 1); return fmtISO(d); };
const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const SIGLAS = new Map(); // nombre -> siglas (GF, MG, ML, PA…)
const avatar = (n) => (n ? h('span', { class: 'ac-av', title: n, style: `background:${colorDe(n)}` }, SIGLAS.get(n) || iniciales(n)) : h('span', { class: 'ac-av vacio', title: 'Sin asignar' }, '?'));
const hace = (ts) => { const m = Math.round((Date.now() - new Date(ts)) / 6e4); return m < 2 ? 'ahora' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };

// fecha y hora de registro de una tarea (hora local del navegador)
const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const registroCorto = (ts) => { const d = new Date(ts); return `${d.getDate()} ${MESES[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''} · ${hhmm(d)}`; };
const registroLargo = (ts) => { const d = new Date(ts); return `${['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()} a las ${hhmm(d)}`; };

// orden de las personas en «Por persona» y «Persona y fecha»: primero Gustavo, Paula Alcalá, María López y María Gómez; el resto, por nombre.
// Cada persona puede moverse a gusto; el orden elegido se recuerda en este navegador.
const PRIORI = [{ sig: 'gf', pref: ['gustavo'] }, { sig: 'pa', pref: ['paula alcala'], exacto: ['paula'] }, { sig: 'ml', pref: ['maria lopez'] }, { sig: 'mg', pref: ['maria gomez'] }];
const rangoPersona = (nombre, siglas) => {
  const n = normalizar(nombre).trim(); const sg = String(siglas || '').toLowerCase();
  const i = PRIORI.findIndex((p) => (sg && sg === p.sig) || p.pref.some((x) => n === x || n.startsWith(x + ' ')) || (p.exacto || []).includes(n));
  return i < 0 ? 99 : i;
};
const leerOrden = () => { try { const v = JSON.parse(localStorage.getItem('ac_orden_personas') || 'null'); return Array.isArray(v) ? v : null; } catch { return null; } };
const guardarOrden = (v) => { try { if (v) localStorage.setItem('ac_orden_personas', JSON.stringify(v)); else localStorage.removeItem('ac_orden_personas'); } catch { /* sin almacenamiento */ } };

function grupo(t, hoy) {
  if (t.estado === 'hecha') return 'hecha';
  if (!t.vence) return 'sin';
  if (t.vence < hoy) return 'venc';
  if (t.vence === hoy) return 'hoy';
  return t.vence <= sumarDias(hoy, 7) ? 'sem' : 'des';
}
const orden = (a, b) => (b.prioridad - a.prioridad) || (a.vence || '9999').localeCompare(b.vence || '9999') || b.created_at.localeCompare(a.created_at);
const sel = (opciones, valor, extra = {}) => h('select', extra, opciones.map(([v, l]) => h('option', { value: v, selected: v === valor }, l)));

// Tareas y Reuniones comparten pantalla: un conmutador arriba cambia de una a otra
export async function renderTareas(view, ctx) {
  if (!cargadoS) { cargaS(); cargadoS = true; }
  const ir = (seccion, q) => { S.seccion = seccion; if (q != null) { S.q = q; S.hechas = true; S.quien = 'todas'; S.area = 'all'; S.spec = null; } refrescar(); };
  const conmutador = h('div', { class: 'segmented ac-conm', role: 'group', 'aria-label': 'Sección' }, [['agenda', '📅 Agenda'], ['mejoras', 'Mejoras software']].map(([k, l]) =>
    h('button', { class: 'seg-btn', type: 'button', dataset: { k }, 'aria-selected': String(S.seccion === k), onclick: () => ir(k) }, l)));
  if (S.seccion !== 'mejoras') S.seccion = 'agenda';
  if (S.seccion === 'agenda') return renderAgenda(view, ctx, { conmutador });
  if (S.seccion === 'reuniones') return renderReuniones(view, ctx, { conmutador, verTarea: (titulo) => ir('tareas', titulo) });
  if (S.seccion === 'mejoras') return renderMejoras(view, ctx, { conmutador });
  return renderLista(view, ctx, conmutador);
}

const calMes = {}; // mes que se ve en el calendario de Tareas
async function renderLista(view, ctx, conmutador) {
  clear(view, cargando());
  const [tareas, usuarios, reunionesDb, temasDb] = await Promise.all([api.tareas(), api.usuarios().catch(() => []), api.reuniones().catch(() => []), api.temas().catch(() => [])]);
  const yo = ctx.state.perfil;
  const miNombre = primerNombre(yo.nombre || yo.email);
  SIGLAS.clear();
  [...usuarios, yo].forEach((u) => { if (u?.siglas) SIGLAS.set(u.nombre || u.email, u.siglas.toUpperCase()); });
  const uPor = new Map([...usuarios, yo].filter(Boolean).map((u) => [u.id, u]));
  const editor = ctx.edita('ac_tareas');
  const verDinero = yo.rol === 'admin' || ctx.ve('ac_pagos');
  const areasPropias = Object.keys(AREAS).filter((a) => verDinero || !AREAS_DINERO.includes(a));
  const recargar = () => { api.invalidar(); refrescar(); };
  const hoy = hoyISO();
  const nombreResp = (t) => (t.asignado_a ? (uPor.get(t.asignado_a)?.nombre || uPor.get(t.asignado_a)?.email) : null) || t.responsable || '';
  const claveResp = (t) => (t.asignado_a ? t.asignado_a : t.responsable ? 'r:' + t.responsable : '');
  const cont = h('div', { class: 'ac-tareas-cont' });
  const tiles = h('div', { class: 'ac-tiles' });
  const barraResp = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Persona' });
  const comAbierto = new Set(); const comTodos = new Set(); const abiertas = new Set();
  if (S.area !== 'all' && !areasPropias.includes(S.area)) S.area = 'all';

  // personas conocidas: usuarios + nombres escritos a mano en las tareas (clave = id de usuario o «r:nombre»)
  const personas = new Map();
  usuarios.forEach((u) => personas.set(u.id, u.nombre || u.email));
  personas.set(yo.id, yo.nombre || yo.email);
  tareas.forEach((t) => { const c = claveResp(t); if (c && !personas.has(c)) personas.set(c, nombreResp(t)); });
  const valorDe = (k) => (k === '' || k.startsWith('r:') ? k : 'u:' + k);
  const opcionesResp = (actual) => {
    const o = [['', 'Sin asignar'], ...[...personas.entries()].map(([k, n]) => [valorDe(k), n])];
    if (actual && !o.some(([k]) => k === actual)) o.push([actual, actual]);
    return o;
  };
  const valorResp = (t) => (t.asignado_a ? 'u:' + t.asignado_a : t.responsable ? 'r:' + t.responsable : '');
  const parcheResp = (v, nombre) => (v === '' ? { asignado_a: null, responsable: null } : v.startsWith('u:') ? { asignado_a: v.slice(2), responsable: null } : { asignado_a: null, responsable: nombre ?? v.slice(2) });

  // personas ordenadas (sin «Sin asignar»): orden guardado por la usuaria/el usuario y, para las nuevas, el orden por defecto
  const siglasPorClave = (k) => (uPor.get(k)?.siglas || SIGLAS.get(personas.get(k)) || '');
  const ordenDefecto = (a, b) => (rangoPersona(personas.get(a), siglasPorClave(a)) - rangoPersona(personas.get(b), siglasPorClave(b))) || String(personas.get(a)).localeCompare(String(personas.get(b)));
  const claves = () => {
    const todas = [...personas.keys()]; const guardado = leerOrden();
    if (!guardado) return todas.sort(ordenDefecto);
    const en = guardado.filter((k) => todas.includes(k));
    return [...en, ...todas.filter((k) => !en.includes(k)).sort(ordenDefecto)];
  };
  function moverPersona(k, destino, despues) {
    const o = claves().filter((x) => x !== k); const i = o.indexOf(destino);
    o.splice(i < 0 ? o.length : despues ? i + 1 : i, 0, k);
    guardarOrden(o); pintar();
  }
  const empujar = (k, d) => { const o = claves(); const i = o.indexOf(k); const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; guardarOrden(o); pintar(); };

  async function guardar(t, parche) {
    try { Object.assign(t, await api.upd('ac_tareas', t.id, parche)); } catch (ex) { toast(ex.message, 'error'); }
    pintar();
  }
  async function cambiarEstado(t, estado) {
    if (t.estado === estado) return;
    try {
      const com = [...(t.comentarios || []), { sys: true, t: `${miNombre} pasó la tarea a «${ESTADOS[estado]}»`, at: new Date().toISOString() }];
      Object.assign(t, await api.upd('ac_tareas', t.id, { estado, comentarios: com }));
      if (estado === 'hecha' && String(t.origen || '').startsWith('remesa_cambio:') && /iban|n[uú]mero de cuenta|cuenta bancaria/i.test(`${t.etiqueta || ''} ${t.titulo || ''}`) && !/^IBAN cambiado en la ficha/.test(t.notas || '')) {
        pintar();
        await confirmar({ titulo: 'Cambio de número de cuenta hecho', texto: 'Recuerda cambiar también el IBAN en la ficha del alumno (Alumnos → ficha → responsable), para que coincida con la remesa.', ok: 'Entendido', cancelar: 'Cerrar' });
      }
      if (estado === 'hecha' && t.repite) {
        const base = t.vence && t.vence > hoy ? t.vence : hoy;
        const sig = siguienteRep(base, t.repite);
        if (t.repite_hasta && sig > t.repite_hasta) { toast('Hecha. Era la última repetición.'); recargar(); return; }
        await api.ins('ac_tareas', { titulo: t.titulo, notas: t.notas, items: (t.items || []).map((i) => ({ ...i, ok: false })), vence: sig, repite_hasta: t.repite_hasta || null,
          prioridad: t.prioridad, etiqueta: t.etiqueta, asignado_a: t.asignado_a, responsable: t.responsable, area: t.area, repite: t.repite, origen: t.origen });
        toast('Hecha. Se ha creado la siguiente repetición.'); recargar(); return;
      }
    } catch (ex) { toast(ex.message, 'error'); }
    pintar();
  }
  async function comentar(t, texto) {
    if (!texto.trim()) return;
    try { Object.assign(t, await api.upd('ac_tareas', t.id, { comentarios: [...(t.comentarios || []), { by: yo.id, n: miNombre, t: texto.trim(), at: new Date().toISOString() }] })); comAbierto.delete(t.id); } catch (ex) { toast(ex.message, 'error'); }
    pintar();
  }

  // ---- alta rápida ----
  const nueva = h('input', { type: 'text', placeholder: 'Nueva tarea… (Enter para añadir)', class: 'ac-tarea-nueva', disabled: !editor, 'aria-label': 'Nueva tarea' });
  const nuevaArea = sel(areasPropias.map((a) => [a, AREAS[a]]), S.area !== 'all' ? S.area : 'aca', { 'aria-label': 'Área al crear', disabled: !editor });
  const nuevaResp = sel(opcionesResp(''), 'u:' + yo.id, { 'aria-label': 'Responsable al crear', disabled: !editor });
  const nuevaFecha = h('input', { type: 'date', 'aria-label': 'Fecha al crear', disabled: !editor });
  async function crear() {
    if (!nueva.value.trim()) return;
    try { await api.ins('ac_tareas', { titulo: nueva.value.trim(), area: nuevaArea.value, vence: nuevaFecha.value || null, ...parcheResp(nuevaResp.value, personas.get(nuevaResp.value.replace(/^u:/, ''))) }); nueva.value = ''; recargar(); } catch (ex) { toast(ex.message, 'error'); }
  }
  nueva.setAttribute('enterkeyhint', 'done'); nueva.addEventListener('keydown', (e) => { if (e.key === 'Enter') crear(); });

  // ---- filtros ----
  function filas() {
    const q = normalizar(S.q);
    return tareas.filter((t) => {
      if (S.vista !== 'estado' && !S.hechas && t.estado === 'hecha') return false;
      if (S.area !== 'all' && t.area !== S.area) return false;
      if (S.quien === 'mias' && t.asignado_a !== yo.id) return false;
      if (S.quien === 'nadie' && claveResp(t)) return false;
      if (!['todas', 'mias', 'nadie'].includes(S.quien) && claveResp(t) !== S.quien) return false;
      if (q && !normalizar(`${t.titulo} ${t.notas || ''} ${t.etiqueta || ''} ${nombreResp(t)}`).includes(q)) return false;
      if (S.spec) {
        const g = grupo(t, hoy);
        if (S.spec === 'venc' && g !== 'venc') return false;
        if (S.spec === 'hoy' && g !== 'hoy') return false;
        if (S.spec === 'sem' && !['hoy', 'sem'].includes(g)) return false;
        if (S.spec === 'nadie' && (claveResp(t) || t.estado === 'hecha')) return false;
      }
      return true;
    });
  }

  // ---- una tarea, completa y editable en su sitio ----
  function bloque(t, enTablero) {
    const dis = !editor;
    const g = grupo(t, hoy);
    const items = t.items = Array.isArray(t.items) ? t.items : [];
    const guardarItems = () => guardar(t, { items: items.filter((i) => i.t.trim()) });
    const resp = valorResp(t);
    const selResp = sel(opcionesResp(resp), resp, { disabled: dis, 'aria-label': 'Responsable', class: 'ac-resp' });
    selResp.addEventListener('change', () => guardar(t, parcheResp(selResp.value, selResp.selectedOptions[0]?.textContent)));
    const coms = t.comentarios || [];
    const visibles = comTodos.has(t.id) ? coms : coms.slice(-3);
    const caja = h('input', { type: 'text', placeholder: 'Escribe un comentario y pulsa Intro', 'aria-label': 'Comentario' });
    caja.setAttribute('enterkeyhint', 'done'); caja.addEventListener('keydown', (e) => { if (e.key === 'Enter') comentar(t, caja.value); if (e.key === 'Escape') { comAbierto.delete(t.id); pintar(); } });
    const lineasNotas = Math.min(6, Math.max(1, (t.notas || '').split('\n').length));
    return h('div', { class: `ac-tarea${enTablero ? ' ac-tarjeta' : ' ac-trow'} prio${t.prioridad}${t.estado === 'hecha' ? ' hecha' : ''}`, dataset: { id: t.id } },
      h('div', { class: 'ac-t-l1' },
        enTablero && editor ? h('span', { class: 'ac-asa', draggable: 'true', title: 'Arrastra para mover', ondragstart: (e) => e.dataTransfer.setData('text/plain', t.id) }, '⋮⋮') : null,
        h('input', { type: 'checkbox', class: 'ac-cb', checked: t.estado === 'hecha', disabled: dis, 'aria-label': 'Hecha', onchange: (e) => cambiarEstado(t, e.target.checked ? 'hecha' : 'pend') }),
        h('input', { type: 'text', class: 'ac-t-titulo', value: t.titulo, disabled: dis, 'aria-label': 'Título de la tarea', onchange: (e) => { if (e.target.value.trim()) guardar(t, { titulo: e.target.value.trim() }); else e.target.value = t.titulo; } }),
        avatar(nombreResp(t)), selResp,
        h('button', { class: 'btn small ghost', type: 'button', title: 'Cerrar', onclick: () => { abiertas.delete(t.id); pintar(); } }, 'Cerrar ▴'),
        editor ? h('button', { class: 'ac-x', type: 'button', title: 'Borrar tarea', 'aria-label': 'Borrar tarea', onclick: async () => { if (await confirmar({ titulo: 'Borrar tarea', texto: t.titulo, ok: 'Borrar', peligro: true })) { try { await api.del('ac_tareas', t.id); recargar(); } catch (ex) { toast(ex.message, 'error'); } } } }, '✕') : null),
      h('div', { class: 'ac-t-l2' },
        sel(Object.entries(ESTADOS), t.estado, { disabled: dis, 'aria-label': 'Estado', onchange: (e) => cambiarEstado(t, e.target.value) }),
        sel(areasPropias.concat(areasPropias.includes(t.area) ? [] : [t.area]).map((a) => [a, AREAS[a]]), t.area, { disabled: dis, 'aria-label': 'Área', class: AREAS_DINERO.includes(t.area) ? 'dinero' : '', onchange: (e) => guardar(t, { area: e.target.value }) }),
        h('input', { type: 'date', value: t.vence || '', disabled: dis, 'aria-label': 'Fecha límite', class: g === 'venc' ? 'venc' : g === 'hoy' ? 'hoy' : '', onchange: (e) => guardar(t, { vence: e.target.value || null }) }),
        g === 'venc' ? h('span', { class: 'ac-aviso' }, 'Vencida') : g === 'hoy' ? h('span', { class: 'ac-aviso hoy' }, 'Hoy') : null,
        sel(PRIO.map((p, i) => [String(i), p]), String(t.prioridad), { disabled: dis, 'aria-label': 'Prioridad', onchange: (e) => guardar(t, { prioridad: Number(e.target.value) }) }),
        sel([['', 'No se repite'], ...Object.entries(REP_TXT).map(([k, l]) => [k, l[0].toUpperCase() + l.slice(1)])], t.repite || '', { disabled: dis, 'aria-label': 'Repetición', onchange: (e) => guardar(t, { repite: e.target.value || null, ...(e.target.value ? {} : { repite_hasta: null }) }) }),
        t.repite ? h('input', { type: 'date', value: t.repite_hasta || '', disabled: dis, 'aria-label': 'Repetir hasta', title: 'Repetir hasta (opcional)', onchange: (e) => guardar(t, { repite_hasta: e.target.value || null }) }) : null,
        h('input', { type: 'text', class: 'ac-etq', value: t.etiqueta || '', placeholder: 'Etiqueta', disabled: dis, 'aria-label': 'Etiqueta', onchange: (e) => guardar(t, { etiqueta: e.target.value.trim() || null }) }),
        enReunion(t),
        dis ? null : reunionSel(t),
        t.created_at ? h('span', { class: 'ac-reg muted small', title: 'Fecha y hora en que se registró la tarea' }, `Registrada el ${registroLargo(t.created_at)}${uPor.get(t.created_by) ? ' por ' + primerNombre(uPor.get(t.created_by).nombre || uPor.get(t.created_by).email) : ''}`) : null),
      h('textarea', { class: 'ac-t-notas', rows: lineasNotas, placeholder: 'Notas…', disabled: dis, 'aria-label': 'Notas', onchange: (e) => guardar(t, { notas: e.target.value.trim() || null }) }, t.notas || ''),
      items.length || editor ? h('div', { class: 'ac-t-items' },
        items.map((it, i) => h('div', { class: 'ac-item' + (it.ok ? ' hecho' : '') },
          h('input', { type: 'checkbox', checked: it.ok, disabled: dis, 'aria-label': 'Elemento hecho', onchange: (e) => { it.ok = e.target.checked; guardarItems(); } }),
          h('input', { type: 'text', value: it.t, disabled: dis, 'aria-label': 'Elemento', onchange: (e) => { it.t = e.target.value; guardarItems(); } }),
          editor ? h('button', { class: 'ac-x', type: 'button', 'aria-label': 'Quitar elemento', onclick: () => { items.splice(i, 1); guardarItems(); } }, '✕') : null)),
        editor ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => { items.push({ t: '', ok: false }); pintar(); } }, '+ Elemento') : null) : null,
      h('div', { class: 'ac-t-coms' },
        coms.length > visibles.length ? h('button', { class: 'link-btn small', type: 'button', onclick: () => { comTodos.add(t.id); pintar(); } }, `Ver ${coms.length - visibles.length} anteriores`) : null,
        visibles.map((c) => h('div', { class: 'ac-com' + (c.sys ? ' sys' : '') }, c.sys ? null : h('b', {}, `${c.n || uPor.get(c.by)?.nombre || 'Alguien'}: `), c.t, h('span', { class: 'muted' }, ' · hace ' + hace(c.at)))),
        editor ? (comAbierto.has(t.id) ? h('div', { class: 'ac-com-nuevo' }, caja, h('button', { class: 'btn small primary', type: 'button', onclick: () => comentar(t, caja.value) }, 'Enviar'), h('button', { class: 'btn small ghost', type: 'button', onclick: () => { comAbierto.delete(t.id); pintar(); } }, 'Cancelar'))
          : h('button', { class: 'btn small', type: 'button', onclick: () => { comAbierto.add(t.id); pintar(); } }, 'Comentar')) : null));
  }


  // ---- una tarea cerrada: una sola línea (clic para abrirla) ----
  function fechaRel(t, g) {
    if (t.estado === 'hecha') return t.hecha_at ? `hecha ${fechaCorta(String(t.hecha_at).slice(0, 10))}` : 'hecha';
    if (!t.vence) return '';
    const d = Math.round((new Date(t.vence + 'T00:00') - new Date(hoy + 'T00:00')) / 864e5);
    return d === 0 ? 'hoy' : d === 1 ? 'mañana' : d === -1 ? 'ayer' : d < 0 ? `hace ${-d} d` : d < 7 ? diaCorto(t.vence) : fechaCorta(t.vence);
  }
  function resumen(t, tarjeta, sinPersona) {
    const g = grupo(t, hoy);
    const its = Array.isArray(t.items) ? t.items : [];
    const nCom = (t.comentarios || []).filter((c) => !c.sys).length;
    const fr = fechaRel(t, g);
    const nombre = nombreResp(t);
    return h('div', { class: `ac-tarea ac-trow ac-res${tarjeta ? ' ac-tarjeta' : ''} prio${t.prioridad}${t.estado === 'hecha' ? ' hecha' : ''}`, dataset: { id: t.id } },
      tarjeta && editor ? h('span', { class: 'ac-asa', draggable: 'true', title: 'Arrastra para mover', ondragstart: (e) => e.dataTransfer.setData('text/plain', t.id) }, '⋮⋮') : null,
      h('input', { type: 'checkbox', class: 'ac-cb', checked: t.estado === 'hecha', disabled: !editor, 'aria-label': 'Hecha', onchange: (e) => cambiarEstado(t, e.target.checked ? 'hecha' : 'pend') }),
      h('input', { type: 'text', class: 'ac-res-t', value: t.titulo, disabled: !editor, 'aria-label': 'Título de la tarea', onchange: (e) => { if (e.target.value.trim()) guardar(t, { titulo: e.target.value.trim() }); else e.target.value = t.titulo; } }),
      nCom ? h('button', { type: 'button', class: 'ac-com-ico', title: `${nCom} comentario${nCom > 1 ? 's' : ''} de seguimiento: pulsa para leerlos`, 'aria-label': 'Ver comentarios', onclick: () => { abiertas.add(t.id); pintar(); } }, '💬', nCom > 1 ? h('b', {}, nCom) : null) : null,
      h('button', { type: 'button', class: 'ac-ver', title: 'Ver la tarea completa', 'aria-label': 'Ver la tarea completa', onclick: () => { abiertas.add(t.id); pintar(); } }, 'Ver ▾'),
      h('span', { class: 'ac-res-meta' },
        its.length ? h('span', { class: 'muted', title: 'Lista de comprobación' }, `${its.filter((i) => i.ok).length}/${its.length}`) : null,
        t.repite ? h('span', { class: 'muted', title: 'Se repite' }, '↻ ' + (REP_TXT[t.repite] || t.repite) + (t.repite_hasta ? ' hasta ' + fechaCorta(t.repite_hasta) : '')) : null,
        h('span', { class: 'ac-chip', style: `--c:${COL_AREA[t.area] || '#666'}` }, AREAS[t.area] || t.area),
        fr ? h('span', { class: `ac-fecha${g === 'venc' ? ' venc' : g === 'hoy' ? ' hoy' : ''}` }, fr) : null,
        t.created_at ? h('span', { class: 'ac-reg muted', title: `Registrada el ${registroLargo(t.created_at)}${uPor.get(t.created_by) ? ' por ' + (uPor.get(t.created_by).nombre || uPor.get(t.created_by).email) : ''}` }, '🕓 ' + registroCorto(t.created_at)) : null,
        sinPersona ? null : h('span', { class: 'ac-quien' }, avatar(nombre), h('span', {}, nombre ? primerNombre(nombre) : 'Sin asignar'))));
  }
  const tarea = (t, tarjeta, sinPersona) => (abiertas.has(t.id) ? bloque(t, tarjeta) : resumen(t, tarjeta, sinPersona));

  // enlace con las reuniones: temas que apuntan a esta tarea y botón para llevarla a la próxima reunión
  function enReunion(t) {
    const ls = temasDb.filter((x) => x.tarea_id === t.id).map((x) => ({ x, r: reunionesDb.find((r) => r.id === x.reunion_id) })).filter((e) => e.r);
    return ls.length ? h('span', { class: 'ac-reu-ref muted small', title: 'Reuniones donde se habla de esta tarea' }, '🗓 ' + ls.map((e) => `${nombreReunion(e.r.tipo)} ${fechaReu(e.r.fecha)}`).join(' · ')) : null;
  }
  function reunionSel(t) {
    const opts = [['coordinacion', proxima('coordinacion')], ['profesoras', proxima('profesoras')]].filter(([, f]) => f);
    if (!opts.length) return null;
    const s = sel([['', 'Llevar a reunión…'], ...opts.map(([k, f]) => [k, `${nombreReunion(k)} · ${fechaReu(f)}`])], '', { 'aria-label': 'Llevar a reunión' });
    s.addEventListener('change', async () => {
      if (!s.value) return;
      try { const f = await llevarAReunion(s.value, t); toast(`Apuntada en la reunión de ${nombreReunion(s.value)} del ${fechaReu(f)}`); recargar(); } catch (ex) { toast(ex.message, 'error'); s.value = ''; }
    });
    return s;
  }

  // reord = { clave } hace la columna movible: se arrastra por la cabecera o con ◀ ▶
  function columna(titulo, total, tareasCol, onDrop, extra, sinPersona, clase, reord) {
    const cab = h('div', { class: 'ac-grupo-h' + (reord ? ' mov' : ''), title: reord ? 'Arrastra para cambiar de sitio' : null },
      h('span', { class: 'ac-col-t' }, reord ? h('span', { class: 'ac-asa', 'aria-hidden': 'true' }, '⋮⋮') : null, extra, titulo),
      h('span', { class: 'ac-col-n' }, total, reord ? [
        h('button', { class: 'ac-x', type: 'button', title: 'Mover a la izquierda', 'aria-label': `Mover ${titulo} a la izquierda`, onclick: () => empujar(reord.clave, -1) }, '◀'),
        h('button', { class: 'ac-x', type: 'button', title: 'Mover a la derecha', 'aria-label': `Mover ${titulo} a la derecha`, onclick: () => empujar(reord.clave, 1) }, '▶')] : null));
    if (reord) { cab.draggable = true; cab.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/ac-persona', reord.clave); e.dataTransfer.effectAllowed = 'move'; }); }
    const col = h('div', { class: 'ac-col' + (clase ? ' ' + clase : ''), dataset: reord ? { persona: reord.clave } : {} }, cab, tareasCol.map((t) => tarea(t, true, sinPersona)));
    const esCol = (e) => [...(e.dataTransfer?.types || [])].includes('text/ac-persona');
    col.addEventListener('dragover', (e) => { if (esCol(e) ? reord : editor) { e.preventDefault(); col.classList.add('sobre'); } });
    col.addEventListener('dragleave', () => col.classList.remove('sobre'));
    col.addEventListener('drop', async (e) => {
      e.preventDefault(); col.classList.remove('sobre');
      if (esCol(e)) { const k = e.dataTransfer.getData('text/ac-persona'); if (reord && k !== reord.clave) { const o = claves(); if (await confirmar({ titulo: 'Mover columna', texto: `¿Cambiar de sitio la columna «${k}»?`, ok: 'Mover' })) moverPersona(k, reord.clave, o.indexOf(k) < o.indexOf(reord.clave)); } return; }
      const t = tareas.find((x) => x.id === e.dataTransfer.getData('text/plain')); if (t && editor && await confirmar({ titulo: 'Mover tarea', texto: `¿Mover «${t.titulo}» a «${titulo}»?`, ok: 'Mover' })) onDrop(t);
    });
    return col;
  }
  const restablecer = () => (leerOrden() ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => { guardarOrden(null); pintar(); } }, 'Restablecer orden de personas') : null);

  function pintar() {
    guardaS(); avisoT.actualizar();
    const lista = filas();
    if (S.vista === 'lista') {
      const bloques = GRUPOS.map(([k, titulo]) => {
        const it = lista.filter((t) => grupo(t, hoy) === k).sort(k === 'hecha' ? (a, b) => String(b.hecha_at || '').localeCompare(String(a.hecha_at || '')) : orden);
        return it.length ? h('div', { class: 'card ac-grupo' }, h('div', { class: `ac-grupo-h${k === 'venc' ? ' venc' : ''}` }, h('span', {}, titulo), h('span', {}, it.length)), it.map((t) => tarea(t, false))) : null;
      }).filter(Boolean);
      clear(cont, bloques.length ? bloques : h('div', { class: 'card empty' }, 'No hay tareas con estos filtros.'));
    } else if (S.vista === 'semana') {
      const ini = sumarDias(lunesDe(hoy), 7 * S.sem);
      const dias = [0, 1, 2, 3, 4, 5, 6].map((i) => sumarDias(ini, i));
      const atras = lista.filter((t) => t.estado !== 'hecha' && t.vence && t.vence < hoy).sort(orden);
      const sinF = lista.filter((t) => t.estado !== 'hecha' && !t.vence).sort(orden);
      const nav = h('div', { class: 'ac-sem-nav' },
        h('button', { class: 'btn small', type: 'button', onclick: () => { S.sem--; pintar(); } }, '← Semana anterior'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { S.sem = 0; pintar(); } }, 'Esta semana'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { S.sem++; pintar(); } }, 'Semana siguiente →'),
        h('span', { class: 'muted small' }, `${fechaCorta(dias[0])} – ${fechaCorta(dias[6])}`));
      clear(cont, nav,
        atras.length ? columna('Atrasadas', atras.length, atras, (t) => guardar(t, { vence: hoy }), null, false, 'ac-banda venc') : null,
        h('div', { class: 'ac-semana' }, dias.map((d) => {
          const it = lista.filter((t) => t.vence === d && (d >= hoy || t.estado === 'hecha')).sort(orden);
          return columna(`${DIAS[new Date(d + 'T00:00').getDay()]} ${new Date(d + 'T00:00').getDate()}`, it.length, it, (t) => guardar(t, { vence: d }), null, false, d === hoy ? 'hoy' : '');
        })),
        columna('Sin fecha (arrastra a un día para ponerle fecha)', sinF.length, sinF, (t) => guardar(t, { vence: null }), null, false, 'ac-banda'));
    } else if (S.vista === 'matriz') {
      const colsM = GRUPOS.filter(([k]) => k !== 'hecha' || S.hechas);
      const filasM = [...claves(), ''];
      const cuerpo = [];
      filasM.forEach((k) => {
        const n = k === '' ? 'Sin asignar' : personas.get(k);
        const suyas = lista.filter((t) => claveResp(t) === k);
        if (!suyas.length && S.quien !== 'todas') return;
        const abiertasFila = suyas.filter((t) => abiertas.has(t.id));
        cuerpo.push(h('tr', { class: 'r' }, h('th', { scope: 'row' }, h('span', { class: 'ac-quien' }, avatar(k === '' ? '' : n), h('b', {}, k === yo.id ? `${miNombre} (tú)` : primerNombre(n) || n)), h('div', { class: 'muted small' }, `${suyas.filter((t) => t.estado !== 'hecha').length} abiertas`),
            k === '' ? null : h('div', { class: 'ac-mov' }, h('button', { class: 'ac-x', type: 'button', title: 'Subir', 'aria-label': `Subir a ${n}`, onclick: () => empujar(k, -1) }, '▲'), h('button', { class: 'ac-x', type: 'button', title: 'Bajar', 'aria-label': `Bajar a ${n}`, onclick: () => empujar(k, 1) }, '▼'))),
          colsM.map(([g]) => h('td', {}, suyas.filter((t) => grupo(t, hoy) === g).sort(g === 'hecha' ? (a, b) => String(b.hecha_at || '').localeCompare(String(a.hecha_at || '')) : orden).map((t) =>
            h('button', { type: 'button', class: `ac-chipt prio${t.prioridad}${abiertas.has(t.id) ? ' on' : ''}${t.estado === 'hecha' ? ' hecha' : ''}`, title: t.titulo, onclick: () => { if (abiertas.has(t.id)) abiertas.delete(t.id); else abiertas.add(t.id); pintar(); } },
              h('i', { style: `background:${COL_AREA[t.area] || '#666'}` }), t.titulo))))));
        abiertasFila.forEach((t) => cuerpo.push(h('tr', { class: 'det' }, h('td', { colspan: colsM.length + 1 }, bloque(t, false)))));
      });
      clear(cont, restablecer(), h('div', { class: 'card ac-matriz-w' }, h('table', { class: 'ac-matriz' },
        h('thead', {}, h('tr', {}, h('th', {}), colsM.map(([k, l]) => h('th', { class: k === 'venc' ? 'venc' : '' }, l)))),
        h('tbody', {}, cuerpo))));
    } else if (S.vista === 'estado') {
      clear(cont, h('div', { class: 'ac-tablero' }, Object.entries(ESTADOS).map(([k, titulo]) => {
        const todas = lista.filter((t) => t.estado === k).sort(orden);
        return columna(titulo, todas.length, k === 'hecha' ? todas.sort((a, b) => String(b.hecha_at || '').localeCompare(String(a.hecha_at || ''))).slice(0, 30) : todas, (t) => cambiarEstado(t, k));
      })));
    } else {
      const cols = claves().map((k) => [k, personas.get(k)]).concat([['', 'Sin asignar']]);
      clear(cont, restablecer(), h('div', { class: 'ac-tablero personas' }, cols.map(([k, n]) => {
        const it = lista.filter((t) => claveResp(t) === k).sort(orden);
        if (!it.length && S.quien !== 'todas') return null;
        return columna(k === yo.id ? `${miNombre} (tú)` : n, it.length, it, (t) => guardar(t, parcheResp(valorDe(k), n)), avatar(k === '' ? '' : n), true, '', k === '' ? null : { clave: k });
      }).filter(Boolean)));
    }
    const base = tareas.filter((t) => t.estado !== 'hecha' && (S.area === 'all' || t.area === S.area) && (S.quien === 'todas' || (S.quien === 'mias' ? t.asignado_a === yo.id : S.quien === 'nadie' ? !claveResp(t) : claveResp(t) === S.quien)));
    const n = (f) => base.filter((t) => f(grupo(t, hoy))).length;
    const sinResp = tareas.filter((t) => t.estado !== 'hecha' && !claveResp(t) && (S.area === 'all' || t.area === S.area)).length;
    const tile = (k, num, etiqueta, mal) => h('button', { type: 'button', class: `ac-tile${S.spec === k ? ' on' : ''}${mal && num ? ' mal' : ''}`, onclick: () => { S.spec = S.spec === k ? null : k; pintar(); } }, h('b', {}, num), h('span', {}, etiqueta));
    clear(tiles, tile('venc', n((g) => g === 'venc'), 'Vencidas', true), tile('hoy', n((g) => g === 'hoy'), 'Para hoy'), tile('sem', n((g) => g === 'hoy' || g === 'sem'), 'Próximos 7 días'), tile('nadie', sinResp, 'Sin responsable'));
    const otrasP = claves().filter((k) => k !== yo.id).map((k) => [k, personas.get(k)]);
    clear(barraResp, [['todas', 'Todas'], ['mias', miNombre], ...otrasP, ['nadie', 'Sin asignar']].map(([k, l]) =>
      h('button', { class: 'seg-btn', type: 'button', 'aria-selected': String(S.quien === k), onclick: () => { S.quien = k; pintar(); } }, ['todas', 'mias', 'nadie'].includes(k) ? l : [avatar(l), ' ', primerNombre(l)])));
    document.querySelectorAll('.ac-chip').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.area === S.area)));
    document.querySelectorAll('.ac-vista .seg-btn').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.v === S.vista)));
  }

  const chips = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Área' }, ['all', ...areasPropias].map((a) =>
    h('button', { class: 'seg-btn ac-chip', type: 'button', dataset: { area: a }, onclick: () => { S.area = a; pintar(); } }, a === 'all' ? 'Todas las áreas' : AREAS[a])));
  const vista = h('div', { class: 'segmented ac-vista', role: 'group', 'aria-label': 'Vista' }, VISTAS.map(([k, l]) =>
    h('button', { class: 'seg-btn', type: 'button', dataset: { v: k }, onclick: () => { S.vista = k; pintar(); } }, l)));
  const NOM_SPEC = { venc: 'vencidas', hoy: 'para hoy', sem: 'próximos 7 días', nadie: 'sin responsable' };
  const avisoT = crearAviso({
    obtener: () => [['Responsable', S.quien === 'todas' ? '' : S.quien === 'mias' ? 'mis tareas' : S.quien === 'nadie' ? 'sin asignar' : personas.get(S.quien) || ''], ['Área', S.area !== 'all' ? AREAS[S.area] : ''],
      ['Búsqueda', busqueda(S.q)], ['Resumen', S.spec ? NOM_SPEC[S.spec] : '']],
    limpiar: () => { S.quien = 'todas'; S.area = 'all'; S.q = ''; S.spec = null; const b = view.querySelector('.ac-filtros input[type="search"]'); if (b) b.value = ''; pintar(); },
  });
  const ayuda = leyenda(areasPropias, miNombre);
  ayuda.hidden = !ayudaAbierta();
  const btnAyuda = h('button', { class: 'btn small', type: 'button', 'aria-expanded': String(!ayuda.hidden), onclick: () => { ayuda.hidden = !ayuda.hidden; btnAyuda.setAttribute('aria-expanded', String(!ayuda.hidden)); guardarAyuda(!ayuda.hidden); } }, '? Cómo funciona');

  // calendario global (formaciones, eventos…) y lo asignado a quien ha entrado: se carga aparte para no frenar la lista
  const calCaja = h('div', { class: 'ac-tar-cal' });
  (async () => {
    try {
      const curso = ctx.cursoActual?.(); if (!curso) return;
      const { miniCalendarioGlobal, tarjetaMisEventos } = await import('./eventos.js');
      const evs = await api.calendarioEventos(curso.id).catch(() => []);
      const mis = await tarjetaMisEventos(ctx, curso, () => { api.invalidar(); refrescar(); });
      clear(calCaja, mis, miniCalendarioGlobal(evs, calMes));
    } catch { /* sin calendario no pasa nada */ }
  })();
  clear(view, cabecera('Tareas', `${tareas.filter((t) => t.estado !== 'hecha').length} pendientes`, conmutador, btnAyuda),
    ayuda, tiles, calCaja,
    h('div', { class: 'ac-nueva' }, nueva, nuevaResp, nuevaArea, nuevaFecha, h('button', { class: 'btn primary', type: 'button', disabled: !editor, onclick: crear }, 'Añadir')),
    h('div', { class: 'ac-filtros' }, barraResp, chips, h('input', { type: 'search', placeholder: 'Buscar…', 'aria-label': 'Buscar tareas', value: S.q, oninput: (e) => { S.q = e.target.value; pintar(); } }),
      h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: S.hechas, onchange: (e) => { S.hechas = e.target.checked; pintar(); } }), ` Ver hechas (${tareas.filter((t) => t.estado === 'hecha').length})`), vista),
    avisoT, cont);
  if (!['todas', 'mias', 'nadie'].includes(S.quien) && !claves().includes(S.quien)) S.quien = 'todas';
  pintar();
}

function leyenda(areasPropias, miNombre) {
  const p = (t, d) => h('li', {}, h('b', {}, t + ' '), d);
  return h('div', { class: 'card ac-ayuda' },
    h('h3', { class: 'sub-titulo' }, 'Cómo funciona'),
    h('ul', { class: 'small' },
      p('Crear.', 'Escribe el título, elige responsable, área y fecha (opcional) y pulsa Intro o «Añadir».'),
      p('Todo en la propia tarea.', 'Cambia estado, área, fecha, prioridad, repetición, notas y lista de comprobación directamente en su fila; se guarda solo. El botón «Comentar» abre la caja para escribir un comentario.'),
      p('Reuniones.', 'Arriba, «Reuniones» (en morado; «Tareas» va en azul): un calendario marca los días de reunión, cada lunes Coordinación y cada martes Profesoras (del 1 de septiembre al 20 de junio), más reuniones sueltas; el anillo es una reunión sin temas y el círculo relleno, con temas (el número son los que faltan por tratar). Los temas son una lista: márcalos al tratarlos, asígnalos a alguien, pulsa 📝 para escribir notas y, si hace falta, crea una tarea o enlaza una existente. Desde una tarea abierta, «Llevar a reunión…» la apunta en la próxima.'),
      p('Una línea por tarea.', 'Pulsa el título para abrirla y editarlo todo en su sitio; «Cerrar» la vuelve a plegar. El círculo de la izquierda la marca como hecha.'),
      p('Vistas.', 'Lista del día (Vencidas, Hoy, Próximos 7 días…), Por persona (una columna por responsable), Semana (calendario), Persona y fecha (quién y cuándo a la vez) y Tablero (Pendiente → En curso → Hecha). Arrastra con ⋮⋮ para reasignar, cambiar de día o de estado. En Por persona y Persona y fecha van primero Gustavo, Paula Alcalá, María López y María Gómez; puedes mover cada persona arrastrando su cabecera o con ◀ ▶ (▲ ▼ en Persona y fecha), y «Restablecer orden de personas» vuelve al orden de siempre.'),
      p('Fecha y hora de registro.', 'Cada tarea muestra cuándo se registró (día y hora, con 🕓 en la línea cerrada y completa al abrirla). Las importadas de Keep llevan el momento de la importación.'),
      p('Tareas hechas.', 'No se borran: quedan guardadas con su fecha. Marca «Ver hechas» para consultarlas (aparecen en el grupo «Hechas» y en la columna Hecha del tablero).'),
      p('Áreas.', 'Académica (alumnos, grupos, tutorías, eventos), Centro (mantenimiento, material, organización), Contabilidad (royalties, facturas, cobros) y Domiciliaciones y pagos (altas y bajas en domiciliaciones, cambios de cuota o de cuenta, recibos, devoluciones).'),
      p('Quién ve qué.', areasPropias.some((a) => AREAS_DINERO.includes(a)) ? 'Contabilidad y Domiciliaciones y pagos solo las ven las personas con permiso de dinero; quien no lo tiene no las ve ni se le pueden asignar.' : 'Tu usuario no tiene permiso de dinero, por eso no ves las áreas Contabilidad ni Domiciliaciones y pagos.'),
      p('Cambios en domiciliaciones y pagos.', 'Apunta aquí cada cambio antes de generar la remesa (alta, baja, cuota nueva, cuenta nueva, pago por Visa o transferencia) y márcalo como hecho cuando esté aplicado en Pagos/Remesas. No escribas IBAN: están en la ficha del alumno.'),
      p('Fechas y prioridad.', `Fecha en rojo, vencida. Los contadores de arriba filtran al hacer clic. La franja izquierda indica prioridad: ámbar importante, rojo urgente. «${miNombre}» filtra lo tuyo; «Sin asignar», lo que nadie lleva.`),
      p('Se repite.', 'Una tarea puede repetirse cada día laborable, semana, mes o año, con fecha de fin opcional. Al marcarla como hecha se crea sola la siguiente (la Agenda enseña las próximas).'),
      p('Etiqueta «Keep: …».', 'Tareas importadas de Google Keep: la etiqueta indica de qué nota venían.')));
}
