// Agenda de Academia: tareas, reuniones y calendario del centro en un solo calendario (mes, semana, día y lista).
// Las tareas sin fecha o generales van en una bandeja a un lado; las periódicas se ven en cada fecha que toca (la siguiente se crea al marcar la actual como hecha).
// Qué se ve se elige con las «capas» de arriba (se recuerdan en este navegador). Arrastrar una tarea a otro día pide confirmación.
import { h, clear, cargando, toast, confirmar, hoyISO } from '../ui.js';
import { leerV, guardarV } from '../vista.js';
import * as api from './api.js';
import { cabecera, refrescar, colorDe, iniciales } from './kit.js';
import { fechasFijas } from './reuniones.js';
import { diasDeEvento, COLOR_EVENTO, NOMBRE_EVENTO, claveMarca, horaEvento, formularioEvento } from './eventos.js';

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const AREAS = { aca: 'Académica', centro: 'Centro', conta: 'Contabilidad', pagos: 'Domiciliaciones y pagos' };
const AREA_ICO = { aca: '🎓', centro: '🏫', conta: '🧾', pagos: '💶' };
const REU = { coordinacion: { n: 'Coordinación', ico: '🧭', c: '#7a3fc0', t: '10:00' }, profesoras: { n: 'Profesoras', ico: '👩‍🏫', c: '#0f8b8d', t: '15:00' }, otra: { n: 'Reunión', ico: '🤝', c: '#c26d1a', t: '' } };
// iconos del calendario del centro (marcas de ac_calendario_marcas)
const MARCA = {
  festivo: ['🏖️', '#c0392b', 'dias'], vacaciones: ['🌴', '#c0392b', 'dias'], sin_clase: ['🚫', '#7f8c8d', 'dias'], sinclase: ['🚫', '#7f8c8d', 'dias'],
  inicio_clases: ['🔔', '#2a5bd7', 'act'], fun_day: ['🎈', '#e08a3c', 'act'], storytime: ['📖', '#8c6bc8', 'act'], camp: ['⛺', '#2f9e44', 'act'], tematica: ['🎨', '#d76f9a', 'act'], evento: ['⭐', '#d9a21b', 'act'],
};
const EV_ICO = { formacion: '🎓' };
const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const aD = (s) => new Date(`${s}T00:00`);
const suma = (s, n) => { const d = aD(s); d.setDate(d.getDate() + n); return fmt(d); };
const sumaMes = (s, n) => { const d = aD(s); d.setMonth(d.getMonth() + n); return fmt(d); };
const dsem = (s) => (aD(s).getDay() + 6) % 7; // 0 = lunes
const lunes = (s) => suma(s, -dsem(s));
const corto = (s) => `${aD(s).getDate()} ${MESES[aD(s).getMonth()].slice(0, 3)}`;
const largo = (s) => `${DIAS[dsem(s)]} ${aD(s).getDate()} de ${MESES[aD(s).getMonth()]}`;

// siguiente fecha de una tarea periódica: diaria = siguiente día laborable
export const REP_TXT = { diaria: 'cada día laborable', semanal: 'cada semana', mensual: 'cada mes', anual: 'cada año' };
export function siguienteRep(f, rep) {
  if (rep === 'semanal') return suma(f, 7);
  if (rep === 'mensual') return sumaMes(f, 1);
  if (rep === 'anual') return sumaMes(f, 12);
  let n = suma(f, 1); while (dsem(n) >= 5) n = suma(n, 1);
  return n;
}
const S = { vista: 'mes', ref: null, off: [], nuevoF: null, cargado: false, sel: null, tareaEn: null, ficha: null, fichaEv: null, crear: null, notas: new Set() };
function cargaS() {
  const g = leerV('agenda.S', {}) || {};
  if (['mes', 'semana', 'lista'].includes(g.vista)) S.vista = g.vista; // la vista «Día» ya no existe: el día se abre debajo
  if (Array.isArray(g.off)) S.off = g.off.filter((x) => typeof x === 'string' && !x.startsWith('p:'));
  else S.off = ['hechas'];
  S.verP = Array.isArray(g.verP) ? g.verP.filter((x) => typeof x === 'string') : null;
  S.cargado = true;
}
// personas visibles (claves «p:…»): se guardan aparte; por defecto solo la persona que ha entrado
const guardaS = () => guardarV('agenda.S', { vista: S.vista, off: S.off, verP: S.verP });
const activo = (k) => (k.startsWith('p:') ? (S.verP || []).includes(k) : !S.off.includes(k));
const conmuta = (k) => {
  if (k.startsWith('p:')) S.verP = activo(k) ? S.verP.filter((x) => x !== k) : [...(S.verP || []), k];
  else S.off = activo(k) ? [...S.off, k] : S.off.filter((x) => x !== k);
  guardaS();
};

export async function renderAgenda(view, ctx, { conmutador } = {}) {
  if (!S.cargado) cargaS();
  if (!S.ref) S.ref = hoyISO();
  clear(view, cargando());
  const curso = ctx.cursoActual?.();
  const [tareas, usuarios, reuniones, temas, compartir, asignados, marcas, eventos] = await Promise.all([
    api.tareas(), api.usuarios().catch(() => []), api.reuniones().catch(() => []), api.temas().catch(() => []), api.tareasCompartir().catch(() => []), api.eventoAsignados().catch(() => []),
    curso ? api.calendarioDias(curso.id).catch(() => []) : [], curso ? api.calendarioEventos(curso.id).catch(() => []) : []]);
  const yo = ctx.state.perfil;
  const editor = ctx.edita('ac_tareas');
  const veTodo = ctx.ve('ac_tareas');
  const puedeFormacion = !!curso && ctx.ve('ac_calendario') && ctx.edita('ac_calendario');
  const puedeReunion = editor && ctx.edita('ac_reuniones'); // admin y Dirección (o quien tenga «ver todo»): ven las tareas de todos
  if (!S.verP) { S.verP = ['p:' + ctx.state.perfil.id]; }
  const misPermisos = compartir.filter((c) => c.usuario_id === ctx.state.perfil.id);
  const editaDe = new Set(misPermisos.filter((c) => c.editar).map((c) => c.de_usuario));
  const veDe = new Set([ctx.state.perfil.id, ...misPermisos.map((c) => c.de_usuario)]);
  // ¿puede cambiar esta tarea? (la base de datos lo comprueba igual)
  const puede = (t) => editor && (veTodo || t.asignado_a === ctx.state.perfil.id || t.created_by === ctx.state.perfil.id || editaDe.has(t.asignado_a));
  const hoy = hoyISO();
  const miNombre = String(yo.nombre || yo.email || '').trim().split(/\s+/)[0];
  const verDinero = yo.rol === 'admin' || ctx.ve('ac_pagos');
  const areasPropias = Object.keys(AREAS).filter((a) => verDinero || !['conta', 'pagos'].includes(a));
  const personas = [...new Map([...usuarios, yo].filter(Boolean).map((u) => [u.id, u])).values()];
  const uPor = new Map(personas.map((u) => [u.id, u]));
  const siglasDe = (u) => (u?.siglas || iniciales(u?.nombre || u?.email || '?')).toUpperCase();
  const quien = (t) => (t.asignado_a ? 'p:' + t.asignado_a : t.responsable ? 'p:r:' + t.responsable : 'p:');
  const nombreQuien = (t) => (t.asignado_a ? (uPor.get(t.asignado_a)?.nombre || 'Usuario') : t.responsable || 'Sin asignar');
  const sigQuien = (t) => (t.asignado_a ? siglasDe(uPor.get(t.asignado_a)) : t.responsable ? iniciales(t.responsable) : '?');
  const evFilas = eventos.filter((e) => e.en_tareas !== false && !e.reunion_id);
  const tarPor = new Map(tareas.map((t) => [t.id, t]));
  const temasDe = (rid) => temas.filter((t) => t.reunion_id === rid).sort((a, b) => (a.orden || 0) - (b.orden || 0) || String(a.created_at).localeCompare(String(b.created_at)));
  const ahora = () => new Date().toISOString();

  // ---- qué hay cada día ----
  const porFecha = new Map(); const marcasDia = new Map();
  let sinFecha = [], periodicas = [], vencidas = [];
  const poner = (f, it) => (porFecha.get(f) || porFecha.set(f, []).get(f)).push(it);
  const ponerMarca = (f, m) => (marcasDia.get(f) || marcasDia.set(f, []).get(f)).push(m);
  const pendientes = () => tareas.filter((t) => t.estado !== 'hecha');
  const visibleT = (t) => activo(quien(t)) && activo('a:' + (t.area || 'aca')) && (t.estado !== 'hecha' || activo('hechas'));
  function calcular() {
    porFecha.clear(); marcasDia.clear();
    sinFecha = pendientes().filter((t) => !t.vence && !t.repite && visibleT(t));
    periodicas = pendientes().filter((t) => t.repite && visibleT(t));
    vencidas = pendientes().filter((t) => t.vence && t.vence < hoy && visibleT(t));
    tareas.filter((t) => t.vence && visibleT(t)).forEach((t) => {
      const venc = t.estado !== 'hecha' && t.vence < hoy;
      poner(t.vence, { k: 'tarea', ord: 4 - (t.prioridad || 0) * 0.1, t, color: colorDe(nombreQuien(t)), txt: t.titulo, sig: sigQuien(t), hecha: t.estado === 'hecha', venc,
        tip: `${t.titulo} · ${nombreQuien(t)} · ${AREAS[t.area] || ''}${t.repite ? ' · ' + REP_TXT[t.repite] : ''}` });
    });
    if (activo('rep')) {
      pendientes().filter((t) => t.repite && t.vence && visibleT(t)).forEach((t) => {
        let f = t.vence; const max = { diaria: 10, semanal: 12, mensual: 4, anual: 1 }[t.repite] || 4;
        for (let i = 0; i < max; i++) {
          f = siguienteRep(f, t.repite);
          if (t.repite_hasta && f > t.repite_hasta) break;
          poner(f, { k: 'fantasma', ord: 6, t, color: colorDe(nombreQuien(t)), txt: t.titulo, sig: sigQuien(t), tip: `Próxima repetición de «${t.titulo}» (${REP_TXT[t.repite]}). Se crea al marcar la anterior como hecha.` });
        }
      });
    }
    if (activo('reu')) {
      const ini = suma(S.ref.slice(0, 7) + '-01', -40); const fin = suma(S.ref.slice(0, 7) + '-01', 75);
      (ctx.veAlgo('ac_reuniones') ? ['coordinacion', 'profesoras'] : ['profesoras']).forEach((tipo) => {
        [...fechasFijas(tipo, ini), ...fechasFijas(tipo, fin)].filter((f, i, a) => a.indexOf(f) === i && f >= ini && f <= fin).forEach((f) => {
          const fila = reuniones.find((r) => r.tipo === tipo && r.fecha === f); const ts = fila ? temasDe(fila.id) : [];
          poner(f, { k: 'reu', ord: 1, color: REU[tipo].c, ico: REU[tipo].ico, txt: tipo === 'coordinacion' ? 'Coordinación' : 'Profesoras', n: ts.filter((x) => !x.tratado).length, tipo, fecha: f, tip: `Reunión ${REU[tipo].n}: ${ts.length ? ts.filter((x) => !x.tratado).length + ' de ' + ts.length + ' temas por tratar' : 'sin temas'}` });
        });
      });
      reuniones.filter((r) => r.tipo === 'otra').forEach((r) => poner(r.fecha, { k: 'reu', ord: 1, color: REU.otra.c, ico: '🤝', txt: r.titulo || 'Reunión', n: temasDe(r.id).filter((x) => !x.tratado).length, tipo: 'otra', fecha: r.fecha, id: r.id }));
    }
    // festivos, camps, fun days y eventos: van junto a la fecha, no entre las tareas
    marcas.forEach((m) => {
      const [ico, color, grupo] = MARCA[m.tipo] || ['📅', '#888', 'act'];
      if (activo(grupo === 'dias' ? 'cal' : 'act')) ponerMarca(m.fecha, { ico, color, txt: m.nombre || m.tipo, cierra: grupo === 'dias' });
    });
    if (activo('ev')) evFilas.forEach((ev) => diasDeEvento(ev).forEach((f) => ponerMarca(f, { ico: EV_ICO[ev.tipo] || '🎉', color: COLOR_EVENTO[claveMarca(ev.tipo)] || '#888', txt: `${ev.titulo}${horaEvento(ev) ? ' ' + horaEvento(ev) : ''}`, cierra: false, ev })));
    porFecha.forEach((l) => l.sort((a, b) => a.ord - b.ord || String(a.txt).localeCompare(String(b.txt), 'es')));
  }
  const itemsDe = (f) => porFecha.get(f) || [];
  const marcasDe = (f) => marcasDia.get(f) || [];
  const pend = (f) => itemsDe(f).filter((i) => i.k === 'tarea' && !i.hecha).length;

  // ---- acciones sobre los datos (todo se queda en la Agenda: se actualizan los datos en memoria y se repinta) ----
  const err = (ex) => toast(ex.message, 'error');
  async function guardarT(t, parche) { try { Object.assign(t, await api.upd('ac_tareas', t.id, parche)); } catch (ex) { err(ex); } pintar(); }
  async function estadoT(t, estado) {
    if (t.estado === estado) return;
    try {
      const com = [...(t.comentarios || []), { sys: true, t: `${miNombre} pasó la tarea a «${{ pend: 'Pendiente', curso: 'En curso', hecha: 'Hecha' }[estado]}»`, at: ahora() }];
      Object.assign(t, await api.upd('ac_tareas', t.id, { estado, comentarios: com }));
      if (estado === 'hecha' && t.repite) {
        const base = t.vence && t.vence > hoy ? t.vence : hoy; const sig = siguienteRep(base, t.repite);
        if (t.repite_hasta && sig > t.repite_hasta) toast('Hecha. Era la última repetición.');
        else { const n = await api.ins('ac_tareas', { titulo: t.titulo, notas: t.notas, items: (t.items || []).map((i) => ({ ...i, ok: false })), vence: sig, repite_hasta: t.repite_hasta || null,
          prioridad: t.prioridad, etiqueta: t.etiqueta, asignado_a: t.asignado_a, responsable: t.responsable, area: t.area, repite: t.repite, origen: t.origen }); tareas.push(n); tarPor.set(n.id, n); toast('Hecha. Se ha creado la siguiente repetición.'); }
      }
    } catch (ex) { err(ex); }
    pintar();
  }
  async function mover(id, f) {
    const t = tarPor.get(id); if (!t || !puede(t) || t.vence === f) return;
    if (!(await confirmar({ titulo: t.vence ? 'Cambiar la fecha de la tarea' : 'Poner fecha a la tarea', texto: `«${t.titulo}» pasará al ${largo(f)}.`, ok: 'Confirmar' }))) return;
    guardarT(t, { vence: f });
  }
  const soltable = (el, f) => {
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('sobre'); });
    el.addEventListener('dragleave', () => el.classList.remove('sobre'));
    el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('sobre'); const v = e.dataTransfer.getData('text/plain'); if (v.startsWith('tarea:')) mover(v.slice(6), f); });
  };
  const abrirFicha = (id) => { S.ficha = id; S.fichaEv = null; pintar(); };
  const elegir = (sel) => { S.sel = sel; S.tareaEn = null; pintar(); setTimeout(() => cuerpo.querySelector('.ac-ag-det')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30); };

  // ---- piezas ----
  const av = (t) => h('span', { class: 'ac-ag-av', style: `background:${colorDe(nombreQuien(t))}`, title: nombreQuien(t) }, sigQuien(t));
  const tarjeta = (it) => {
    const sel = (it.t && S.ficha === it.t.id) || (S.sel && ((it.k === 'reu' && S.sel.k === 'reu' && S.sel.tipo === it.tipo && S.sel.fecha === it.fecha)));
    const el = h('button', { type: 'button', class: `ac-ag-it ${it.k}${it.hecha ? ' hecha' : ''}${it.venc ? ' venc' : ''}${sel ? ' sel' : ''}`, style: `--c:${it.color}`, title: it.tip || it.txt,
      draggable: it.k === 'tarea' && puede(it.t) && !it.hecha ? 'true' : null, onclick: (e) => { e.stopPropagation(); if (it.t) abrirFicha(it.t.id); else if (it.k === 'reu') elegir({ k: 'reu', tipo: it.tipo, fecha: it.fecha, id: it.id }); } },
      it.k === 'reu' ? h('span', { class: 'ac-ag-ico' }, it.ico) : it.k === 'fantasma' || it.t?.repite ? h('span', { class: 'ac-ag-rep' }, '↻') : it.venc ? h('span', { class: 'ac-ag-rep venc' }, '!') : null,
      h('span', { class: 'ac-ag-tx' }, it.txt),
      it.k === 'reu' && it.n ? h('span', { class: 'ac-ag-n2' }, String(it.n)) : null,
      it.sig ? av(it.t) : null);
    if (el.draggable) el.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', 'tarea:' + it.t.id));
    return el;
  };
  // píldora de calendario; las formaciones y eventos se abren en su ficha lateral
  const abrirEv = (e, ev) => { e.stopPropagation(); S.fichaEv = ev.id; S.ficha = null; pintar(); };
  const pildora = (m) => h(m.ev ? 'button' : 'span', { type: m.ev ? 'button' : null, class: 'ac-ag-pil' + (m.cierra ? ' cierra' : '') + (m.ev ? ' ev' : '') + (m.ev && S.fichaEv === m.ev.id ? ' sel' : ''), style: `--c:${m.color}`, title: m.txt, onclick: m.ev ? (e) => abrirEv(e, m.ev) : null }, h('span', {}, m.ico), h('span', { class: 'ac-ag-pt' }, m.txt));
  // primera línea: temáticas, camps, fun days…; segunda: festivos y formaciones/eventos
  const linea1 = (ms) => ms.filter((m) => !m.cierra && !m.ev); const linea2 = (ms) => ms.filter((m) => m.cierra || m.ev);
  const chip = (k, ico, txt, extra = {}) => h('button', { type: 'button', class: 'ac-ag-capa' + (activo(k) ? ' on' : ''), 'aria-pressed': String(activo(k)), style: extra.color ? `--c:${extra.color}` : null, title: extra.tip || txt,
    onclick: () => { conmuta(k); pintar(); } }, ico ? h('span', { class: 'ac-ag-ico' }, ico) : null, txt);
  const claveP = new Map(); tareas.forEach((t) => claveP.set(quien(t), nombreQuien(t)));
  personas.filter((u) => veTodo || veDe.has(u.id)).forEach((u) => claveP.set('p:' + u.id, u.nombre || u.email));
  const ponerP = (lista) => { S.verP = lista; guardaS(); pintar(); };
  // filtros: 1.ª línea personas, 2.ª línea categorías
  const capas = () => h('div', { class: 'ac-ag-filtros' }, h('div', { class: 'ac-ag-capas' },
    h('span', { class: 'ac-ag-capa-t' }, 'Personas'),
    h('button', { type: 'button', class: 'btn small', title: 'Ver solo mis tareas', onclick: () => ponerP(['p:' + yo.id]) }, '👤 Solo yo'),
    claveP.size > 1 ? h('button', { type: 'button', class: 'btn small', title: 'Ver las tareas de todas las personas que puedo ver', onclick: () => ponerP([...claveP.keys()]) }, '👥 Todos') : null,
    [...claveP.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')).map(([k, n]) => { const u = uPor.get(k.slice(2)); return chip(k, null, k === 'p:' ? '?' : u ? siglasDe(u) : iniciales(n), { color: colorDe(n), tip: n }); }),
  ), h('div', { class: 'ac-ag-capas' },
    h('span', { class: 'ac-ag-capa-t' }, 'Mostrar'),
    chip('reu', '🤝', 'Reuniones'), chip('cal', '🏖️', 'Festivos'), chip('act', '🎈', 'Fun days y camps'), chip('ev', '🎓', 'Formaciones'), chip('rep', '🔁', 'Repeticiones'), chip('hechas', '✅', 'Hechas'),
    h('span', { class: 'ac-ag-sep' }), areasPropias.map((a) => chip('a:' + a, AREA_ICO[a], a === 'pagos' ? 'Domiciliaciones' : AREAS[a], { tip: AREAS[a] }))));
  const barra = () => {
    const mover1 = (n) => { S.ref = S.vista === 'mes' ? sumaMes(S.ref.slice(0, 7) + '-01', n) : suma(S.ref, S.vista === 'semana' ? 7 * n : n); pintar(); };
    const tit = S.vista === 'mes' ? `${MESES[aD(S.ref).getMonth()]} ${aD(S.ref).getFullYear()}` : S.vista === 'semana' ? `${corto(lunes(S.ref))} – ${corto(suma(lunes(S.ref), 6))} ${aD(suma(lunes(S.ref), 6)).getFullYear()}`  : 'Próximos 30 días';
    return h('div', { class: 'ac-cum-barra' },
      h('div', { class: 'ac-cum-nav' },
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Anterior', onclick: () => mover1(-1) }, '‹'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { S.ref = hoy; pintar(); } }, 'Hoy'),
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Siguiente', onclick: () => mover1(1) }, '›'),
        h('h3', {}, tit)),
      h('div', { class: 'segmented', role: 'group', 'aria-label': 'Vista' }, [['mes', '🗓️ Mes'], ['semana', '📆 Semana'], ['lista', '☰ Lista']].map(([k, l]) =>
        h('button', { class: 'seg-btn', type: 'button', 'aria-selected': String(S.vista === k), onclick: () => { S.vista = k; guardaS(); pintar(); } }, l))),
      vencidas.length ? h('span', { class: 'ac-ag-venc' }, `⚠️ ${vencidas.length} vencida${vencidas.length === 1 ? '' : 's'}`) : h('span', { class: 'ac-cum-total' }, '✅ Nada vencido'),
      h('span', { class: 'sp' }),
      editor ? h('button', { class: 'btn small primary', type: 'button', onclick: () => nuevo('tarea') }, '＋ Nueva tarea') : null,
      puedeReunion ? h('button', { class: 'btn small', type: 'button', onclick: () => nuevo('reu') }, '🤝 ＋ Reunión') : null,
      puedeFormacion ? h('button', { class: 'btn small', type: 'button', title: 'Se guarda también en el Calendario', onclick: () => formularioEvento({ curso, tipo0: 'formacion', f0: S.sel?.k === 'dia' ? S.sel.fecha : hoy, alGuardar: () => { api.invalidar(); refrescar(); } }) }, '🎓 ＋ Formación') : null);
  };
  // ---- altas en el panel lateral ----
  const nuevo = (k, fecha) => { S.crear = { k, fecha: fecha ?? (S.sel?.k === 'dia' ? S.sel.fecha : hoy) }; S.ficha = null; S.fichaEv = null; pintar(); };
  const cabLat = (ico, titulo, color) => h('div', { class: 'ac-ag-dh' }, h('div', { style: 'flex:1' }, h('small', { class: 'muted' }, ico), h('div', { class: 'ac-ag-evt' }, titulo)),
    h('button', { class: 'ac-x', type: 'button', title: 'Cerrar (Esc)', 'aria-label': 'Cerrar', onclick: () => { S.crear = null; pintar(); } }, '✕'));
  function crearTarea(c) {
    const campo = (et, el) => h('label', { class: 'ac-ag-fc' }, h('small', {}, et), el);
    const tit = h('textarea', { rows: 2, class: 'ac-ag-dt', placeholder: 'Qué hay que hacer…', 'aria-label': 'Título' });
    let quien = yo.id;
    const fec = h('input', { type: 'date', value: c.fecha === 'sin' ? '' : c.fecha || '', 'aria-label': 'Fecha (vacía = tarea general)' });
    const are = h('select', { 'aria-label': 'Área' }, areasPropias.map((a) => h('option', { value: a }, `${AREA_ICO[a]} ${AREAS[a]}`)));
    const pri = h('select', { 'aria-label': 'Prioridad' }, [['0', 'Normal'], ['1', 'Importante'], ['2', 'Urgente']].map(([v, l]) => h('option', { value: v }, l)));
    const rep = h('select', { 'aria-label': 'Repetición' }, [['', 'No'], ...Object.entries(REP_TXT).map(([k, l]) => [k, l[0].toUpperCase() + l.slice(1)])].map(([v, l]) => h('option', { value: v }, l)));
    const fin = h('input', { type: 'date', 'aria-label': 'Repetir hasta (opcional)' });
    const nota = h('textarea', { rows: 3, placeholder: 'Notas (opcional)', 'aria-label': 'Notas' });
    async function crear() {
      if (!tit.value.trim()) { tit.focus(); return; }
      try {
        const n = await api.ins('ac_tareas', { titulo: tit.value.trim(), area: are.value, vence: fec.value || null, prioridad: Number(pri.value), repite: rep.value || null, repite_hasta: rep.value && fin.value ? fin.value : null, asignado_a: quien || null, notas: nota.value.trim() || null });
        tareas.push(n); tarPor.set(n.id, n); S.crear = null; S.ficha = n.id; toast('Tarea creada'); pintar();
      } catch (ex) { err(ex); }
    }
    tit.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); crear(); } });
    setTimeout(() => tit.focus(), 0);
    return h('aside', { class: 'ac-ag-ficha', role: 'dialog', 'aria-label': 'Nueva tarea', style: '--c:#3b82f6' }, cabLat('📌 Nueva tarea', 'Nueva tarea'), tit,
      h('div', { class: 'ac-ag-df' },
        campo('Para quién', selPersona(quien, (x) => { quien = x; S.crear = { ...c, fecha: fec.value || 'sin' }; const b = tit.closest('aside').querySelector('.ac-ag-selb .ac-ag-av'); const u = uPor.get(x); if (b) { b.textContent = u ? siglasDe(u) : '?'; b.style.background = u ? colorDe(u.nombre) : '#9aa3ad'; } }, false, 'Para quién')),
        campo('Fecha', fec), campo('Área', are), campo('Prioridad', pri), campo('Se repite', rep), campo('Hasta', fin)),
      nota, h('small', { class: 'muted' }, 'Sin fecha = tarea general (va a «Tareas generales»). Asignar es libre: puedes poner la tarea a cualquier persona.'),
      h('div', { class: 'ac-ag-fpie' }, h('button', { class: 'btn', type: 'button', onclick: () => { S.crear = null; pintar(); } }, 'Cancelar'), h('button', { class: 'btn primary', type: 'button', onclick: crear }, 'Crear tarea')));
  }
  function crearReu(c) {
    const ti = h('input', { type: 'text', placeholder: 'Reunión con… / de qué es', 'aria-label': 'Título de la reunión' });
    const fe = h('input', { type: 'date', value: c.fecha || hoy, 'aria-label': 'Fecha de la reunión' });
    const crear = async () => {
      if (!ti.value.trim() || !fe.value) { ti.focus(); return; }
      try { const r0 = await api.ins('ac_reuniones', { tipo: 'otra', titulo: ti.value.trim(), fecha: fe.value }); reuniones.push(r0); S.crear = null; S.ref = fe.value; elegir({ k: 'reu', tipo: 'otra', fecha: r0.fecha, id: r0.id }); } catch (ex) { err(ex); }
    };
    ti.addEventListener('keydown', (e) => { if (e.key === 'Enter') crear(); });
    setTimeout(() => ti.focus(), 0);
    return h('aside', { class: 'ac-ag-ficha', role: 'dialog', 'aria-label': 'Nueva reunión', style: `--c:${REU.otra.c}` }, cabLat('🤝 Nueva reunión', 'Nueva reunión'),
      h('label', { class: 'ac-ag-fc' }, h('small', {}, 'Título'), ti), h('label', { class: 'ac-ag-fc' }, h('small', {}, 'Fecha'), fe),
      h('small', { class: 'muted' }, 'Coordinación (lunes) y Profesoras (martes) ya salen solas. Al crearla se abre debajo del calendario para apuntar los temas.'),
      h('div', { class: 'ac-ag-fpie' }, h('button', { class: 'btn', type: 'button', onclick: () => { S.crear = null; pintar(); } }, 'Cancelar'), h('button', { class: 'btn primary', type: 'button', onclick: crear }, 'Crear reunión')));
  }

  // ---- vistas del calendario ----
  const nuevoEn = (f) => (editor ? h('button', { class: 'ac-cum-mas', type: 'button', title: `Añadir una tarea el ${corto(f)}`, 'aria-label': `Añadir una tarea el ${corto(f)}`, onclick: (e) => { e.stopPropagation(); nuevo('tarea', f); } }, '＋') : null);
  // clic en un día: se abre debajo del calendario (igual en mes y en semana)
  const dia = (f) => { S.sel = S.sel?.k === 'dia' && S.sel.fecha === f ? null : { k: 'dia', fecha: f }; S.tareaEn = null; pintar(); if (S.sel) setTimeout(() => cuerpo.querySelector('.ac-ag-det')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30); };
  const esDiaSel = (f) => S.sel?.k === 'dia' && S.sel.fecha === f;
  function vMes() {
    const p = aD(S.ref.slice(0, 7) + '-01'); const ini = lunes(fmt(p)); const celdas = [];
    for (let i = 0; i < 42; i++) {
      const f = suma(ini, i); const its = itemsDe(f); const ms = marcasDe(f); const fuera = aD(f).getMonth() !== p.getMonth();
      const c = h('div', { class: 'ac-ag-dia' + (fuera ? ' fuera' : '') + (f === hoy ? ' hoy' : '') + (dsem(f) >= 5 ? ' finde' : '') + (ms.some((m) => m.cierra) ? ' cerrado' : '') + (esDiaSel(f) ? ' elegido' : ''), onclick: () => dia(f) },
        h('div', { class: 'ac-ag-dn' }, h('span', { class: 'ac-ag-num' }, String(aD(f).getDate())),
          linea1(ms).length ? h('span', { class: 'ac-ag-marcas' }, linea1(ms).length === 1 ? pildora(linea1(ms)[0]) : linea1(ms).map((m) => h('span', { class: 'ac-ag-mi', style: `--c:${m.color}`, title: m.txt }, m.ico))) : null,
          pend(f) ? h('span', { class: 'ac-ag-cuenta', title: `${pend(f)} tareas pendientes` }, String(pend(f))) : null, nuevoEn(f)),
        linea2(ms).length ? h('div', { class: 'ac-ag-m2' }, linea2(ms).map(pildora)) : null,
        its.slice(0, 6).map(tarjeta), its.length > 6 ? h('span', { class: 'ac-ag-mas' }, `+${its.length - 6} más`) : null);
      soltable(c, f); celdas.push(c);
    }
    return h('div', { class: 'ac-ag-mes' }, h('div', { class: 'ac-ag-dow' }, DIAS.map((d) => h('span', {}, d.slice(0, 3)))), h('div', { class: 'ac-ag-grid' }, celdas));
  }
  function vSemana() {
    const l0 = lunes(S.ref);
    return h('div', { class: 'ac-cum-semana ac-ag-sem' }, DIAS.map((nombre, i) => {
      const f = suma(l0, i); const its = itemsDe(f);
      const col = h('section', { class: 'ac-cum-dia' + (i >= 5 ? ' finde' : '') + (f === hoy ? ' hoy' : '') + (esDiaSel(f) ? ' elegido' : ''), 'aria-label': `${nombre} ${corto(f)}`, onclick: () => dia(f) },
        h('header', { class: 'ac-cum-cab ac-ag-cab', onclick: () => dia(f) },
          // primera línea: fecha + camps, fun days y eventos; segunda línea: solo los festivos
          h('div', { class: 'ac-ag-l1' }, h('span', { class: 'ac-cum-dsem' }, nombre.slice(0, 3)), h('span', { class: 'ac-cum-num' }, String(aD(f).getDate())), h('span', { class: 'ac-cum-mes' }, MESES[aD(f).getMonth()].slice(0, 3)),
            linea1(marcasDe(f)).map(pildora)),
          linea2(marcasDe(f)).length ? h('div', { class: 'ac-ag-l2' }, linea2(marcasDe(f)).map(pildora)) : null),
        its.map(tarjeta), !its.length ? h('div', { class: 'ac-cum-vacio' }, '·') : null, nuevoEn(f));
      soltable(col, f); return col;
    }));
  }
  function vLista() {
    const caja = h('div', { class: 'ac-ag-lista' }); let hay = false;
    if (vencidas.length) { hay = true; caja.append(h('h4', { class: 'venc' }, '⚠️ Vencidas'), ...vencidas.slice().sort((a, b) => a.vence.localeCompare(b.vence)).map((t) => h('div', { class: 'ac-ag-fila' }, tarjeta({ k: 'tarea', t, color: colorDe(nombreQuien(t)), txt: t.titulo, sig: 1, venc: true }), h('span', { class: 'ac-ag-meta' }, corto(t.vence))))); }
    for (let i = 0; i < 30; i++) {
      const f = suma(hoy, i); const its = itemsDe(f).filter((x) => !x.venc); const ms = marcasDe(f); if (!its.length && !ms.length) continue; hay = true;
      caja.append(h('h4', { class: f === hoy ? 'hoy' : '' }, `${f === hoy ? '📍 Hoy · ' : ''}${largo(f)}`, ms.length ? h('span', { class: 'ac-ag-marcas' }, ms.map(pildora)) : null), ...its.map((x) => h('div', { class: 'ac-ag-fila' }, tarjeta(x))));
    }
    if (!hay) caja.append(h('p', { class: 'muted' }, 'Nada en los próximos 30 días con las capas activas.'));
    return caja;
  }
  function tira() {
    const l0 = lunes(hoy); const sems = Array.from({ length: 12 }, (_, i) => suma(l0, i * 7));
    const cuenta = sems.map((l) => Array.from({ length: 7 }, (_, i) => pend(suma(l, i))).reduce((a, b) => a + b, 0)); const max = Math.max(1, ...cuenta);
    return h('div', { class: 'ac-cum-tira' }, h('h4', {}, 'Carga de las próximas semanas (tareas pendientes)'), h('div', { class: 'ac-cum-semanas' }, sems.map((l, i) =>
      h('button', { type: 'button', class: 'ac-cum-sem' + (l === lunes(S.ref) ? ' on' : ''), title: `Semana del ${corto(l)}: ${cuenta[i]} tareas`, onclick: () => { S.ref = l; S.vista = 'semana'; guardaS(); pintar(); } },
        h('span', { class: 'ac-cum-barrita' }, h('i', { style: `height:${Math.round((cuenta[i] / max) * 100)}%;background:#3b82f6` })), h('b', {}, String(cuenta[i])), h('small', {}, corto(l))))));
  }

  // ---- listados de debajo: tareas sin fecha o generales, y periódicas ----
  function listado(titulo, ico, lista, vacio, pie) {
    return h('section', { class: 'ac-ag-list' }, h('h4', {}, `${ico} ${titulo}`, h('span', { class: 'ac-ag-n' }, String(lista.length))),
      lista.length ? lista.slice().sort((a, b) => (b.prioridad || 0) - (a.prioridad || 0) || a.titulo.localeCompare(b.titulo, 'es')).map((t) => {
        const f = h('div', { class: 'ac-ag-li' + (S.ficha === t.id ? ' sel' : ''), draggable: puede(t) ? 'true' : null, style: `--c:${colorDe(nombreQuien(t))}` },
          h('input', { type: 'checkbox', class: 'ac-cb', disabled: !puede(t), 'aria-label': 'Marcar como hecha', onchange: () => estadoT(t, 'hecha') }),
          h('button', { type: 'button', class: 'ac-ag-lt', title: t.titulo, onclick: () => abrirFicha(t.id) }, t.prioridad ? h('b', { class: 'ac-ag-prio' }, t.prioridad > 1 ? '!!' : '!') : null, t.titulo),
          t.repite ? h('small', { class: 'muted' }, `↻ ${REP_TXT[t.repite]}${t.repite_hasta ? ' hasta ' + corto(t.repite_hasta) : ''}${t.vence ? ' · próxima ' + corto(t.vence) : ''}`) : null,
          h('small', { class: 'ac-ag-ar', title: AREAS[t.area] }, AREA_ICO[t.area] || ''), av(t));
        f.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', 'tarea:' + t.id));
        return f;
      }) : h('p', { class: 'small muted' }, vacio), pie);
  }
  function rapida() {
    if (!editor) return null;
    const i = h('input', { type: 'text', class: 'ac-tarea-nueva', placeholder: 'Nueva tarea general… (Enter)', 'aria-label': 'Nueva tarea general' });
    i.addEventListener('keydown', async (e) => { if (e.key !== 'Enter' || !i.value.trim()) return; try { const n = await api.ins('ac_tareas', { titulo: i.value.trim(), area: areasPropias[0], asignado_a: yo.id }); tareas.push(n); tarPor.set(n.id, n); pintar(); } catch (ex) { err(ex); } });
    return i;
  }

  // ---- detalle dentro de la Agenda: tarea o reunión ----
  // desplegable pequeño de persona: círculo con siglas y color; al pulsar, lista con el avatar de cada una
  function selPersona(actual, on, dis, etiqueta) {
    const u = actual ? uPor.get(actual) : null;
    const caja = h('span', { class: 'ac-ag-selp' });
    const cerrar = () => { caja.querySelector('.ac-ag-selm')?.remove(); document.removeEventListener('pointerdown', fuera, true); };
    const fuera = (e) => { if (!caja.contains(e.target)) cerrar(); };
    const ficha = (x) => h('span', { class: 'ac-ag-av', style: `background:${x ? colorDe(x.nombre || x.email) : '#9aa3ad'}` }, x ? siglasDe(x) : '?');
    caja.append(h('button', { type: 'button', class: 'ac-ag-selb', disabled: dis, title: `${etiqueta}: ${u ? u.nombre : 'sin asignar'}`, 'aria-label': `${etiqueta}: ${u ? u.nombre : 'sin asignar'}`,
      onclick: (e) => { e.stopPropagation(); if (caja.querySelector('.ac-ag-selm')) return cerrar();
        caja.append(h('div', { class: 'ac-ag-selm', role: 'menu' }, [null, ...personas].map((x) => h('button', { type: 'button', role: 'menuitem', class: (x?.id || null) === (actual || null) ? 'on' : '',
          onclick: () => { cerrar(); on(x ? x.id : null); } }, ficha(x), x ? (x.nombre || x.email) : 'Sin asignar'))));
        document.addEventListener('pointerdown', fuera, true); } }, ficha(u), h('span', { class: 'ac-ag-car' }, '▾')));
    return caja;
  }
  const selS = (ops, v, extra, on) => { const s = h('select', extra, ops.map(([k, l]) => h('option', { value: k, selected: k === v }, l))); s.addEventListener('change', () => on(s.value)); return s; };
  const respOps = (actual) => { const o = [['', 'Sin asignar'], ...personas.map((u) => ['u:' + u.id, u.nombre || u.email])]; const v = actual.asignado_a ? 'u:' + actual.asignado_a : actual.responsable ? 'r:' + actual.responsable : ''; if (v.startsWith('r:')) o.push([v, actual.responsable]); return [o, v]; };
  function detTarea(t) {
    const dis = !puede(t); const items = Array.isArray(t.items) ? t.items : (t.items = []);
    const [ops, v] = respOps(t);
    const com = h('input', { type: 'text', placeholder: 'Añadir un comentario de seguimiento… (Enter)', 'aria-label': 'Comentario', disabled: dis });
    com.addEventListener('keydown', (e) => { if (e.key === 'Enter' && com.value.trim()) guardarT(t, { comentarios: [...(t.comentarios || []), { by: yo.id, n: miNombre, t: com.value.trim(), at: ahora() }] }); });
    const nuevoIt = h('input', { type: 'text', placeholder: '+ Elemento de la lista (Enter)', disabled: dis, 'aria-label': 'Nuevo elemento' });
    nuevoIt.addEventListener('keydown', (e) => { if (e.key === 'Enter' && nuevoIt.value.trim()) guardarT(t, { items: [...items, { t: nuevoIt.value.trim(), ok: false }] }); });
    const campo = (et, el) => h('label', { class: 'ac-ag-fc' }, h('small', {}, et), el);
    return h('aside', { class: 'ac-ag-ficha', role: 'dialog', 'aria-label': 'Ficha de la tarea', style: `--c:${colorDe(nombreQuien(t))}` },
      h('div', { class: 'ac-ag-dh' },
        h('textarea', { rows: 2, class: 'ac-ag-dt', disabled: dis, 'aria-label': 'Título', onchange: (e) => { if (e.target.value.trim()) guardarT(t, { titulo: e.target.value.trim() }); else e.target.value = t.titulo; } }, t.titulo),
        h('button', { class: 'ac-x', type: 'button', title: 'Cerrar (Esc)', 'aria-label': 'Cerrar', onclick: () => { S.ficha = null; pintar(); } }, '✕')),
      h('div', { class: 'ac-ag-df' },
        campo('Estado', selS([['pend', 'Pendiente'], ['curso', 'En curso'], ['hecha', 'Hecha']], t.estado, { disabled: dis, 'aria-label': 'Estado' }, (x) => estadoT(t, x))),
        campo('Responsable', selS(ops, v, { disabled: dis, 'aria-label': 'Responsable' }, (x) => guardarT(t, x === '' ? { asignado_a: null, responsable: null } : x.startsWith('u:') ? { asignado_a: x.slice(2), responsable: null } : { asignado_a: null, responsable: x.slice(2) }))),
        campo('Área', selS(areasPropias.concat(areasPropias.includes(t.area) ? [] : [t.area]).map((a) => [a, `${AREA_ICO[a]} ${AREAS[a]}`]), t.area, { disabled: dis, 'aria-label': 'Área' }, (x) => guardarT(t, { area: x }))),
        campo('Fecha', h('input', { type: 'date', value: t.vence || '', disabled: dis, 'aria-label': 'Fecha', onchange: (e) => guardarT(t, { vence: e.target.value || null }) })),
        campo('Prioridad', selS([['0', 'Normal'], ['1', 'Importante'], ['2', 'Urgente']], String(t.prioridad || 0), { disabled: dis, 'aria-label': 'Prioridad' }, (x) => guardarT(t, { prioridad: Number(x) }))),
        campo('Se repite', selS([['', 'No'], ...Object.entries(REP_TXT).map(([k, l]) => [k, l[0].toUpperCase() + l.slice(1)])], t.repite || '', { disabled: dis, 'aria-label': 'Repetición' }, (x) => guardarT(t, { repite: x || null, ...(x ? {} : { repite_hasta: null }) }))),
        t.repite ? campo('Hasta', h('input', { type: 'date', value: t.repite_hasta || '', disabled: dis, 'aria-label': 'Repetir hasta', onchange: (e) => guardarT(t, { repite_hasta: e.target.value || null }) })) : null),
      h('div', { class: 'ac-ag-fpie' },
        (veTodo && editor) || (editor && t.created_by === yo.id) ? h('button', { class: 'btn small ac-ag-borrar', type: 'button', title: 'Borrar tarea', 'aria-label': 'Borrar tarea', onclick: async () => { if (await confirmar({ titulo: 'Borrar tarea', texto: t.titulo, ok: 'Borrar', peligro: true })) { try { await api.del('ac_tareas', t.id); tareas.splice(tareas.indexOf(t), 1); tarPor.delete(t.id); S.ficha = null; pintar(); } catch (ex) { err(ex); } } } }, '🗑 Borrar tarea') : null),
      h('textarea', { rows: 3, placeholder: 'Notas…', disabled: dis, 'aria-label': 'Notas', onchange: (e) => guardarT(t, { notas: e.target.value.trim() || null }) }, t.notas || ''),
      items.length || editor ? h('div', { class: 'ac-ag-items' }, items.map((it, i) => h('label', { class: 'ac-ag-item' + (it.ok ? ' ok' : '') }, h('input', { type: 'checkbox', checked: !!it.ok, disabled: dis, onchange: (e) => { items[i] = { ...it, ok: e.target.checked }; guardarT(t, { items: [...items] }); } }), ' ', it.t)), nuevoIt) : null,
      h('div', { class: 'ac-ag-com' }, (t.comentarios || []).slice(-6).map((c) => h('div', { class: 'ac-ag-c' + (c.sys ? ' sys' : '') }, c.sys ? '' : h('b', {}, `${c.n || ''} `), c.t, h('small', { class: 'muted' }, ` · ${corto(String(c.at).slice(0, 10))}`))), com),
      h('small', { class: 'muted' }, `${nombreQuien(t)} · registrada el ${corto(String(t.created_at).slice(0, 10))}${t.etiqueta ? ' · ' + t.etiqueta : ''}`));
  }
  async function asegurarReunion(sel) {
    let r = reuniones.find((x) => (sel.id ? x.id === sel.id : x.tipo === sel.tipo && x.fecha === sel.fecha));
    if (!r) { r = await api.ins('ac_reuniones', { tipo: sel.tipo, fecha: sel.fecha }); reuniones.push(r); }
    return r;
  }
  function detReunion(sel) {
    const fila = reuniones.find((x) => (sel.id ? x.id === sel.id : x.tipo === sel.tipo && x.fecha === sel.fecha));
    const lista = fila ? temasDe(fila.id) : [];
    const prevIds = new Set(reuniones.filter((r) => r.tipo === sel.tipo && r.fecha < sel.fecha).map((r) => r.id));
    const atras = sel.tipo === 'otra' ? [] : temas.filter((t) => prevIds.has(t.reunion_id) && !t.tratado);
    const guardarTema = async (t, parche) => { try { Object.assign(t, await api.upd('ac_reunion_temas', t.id, parche)); } catch (ex) { err(ex); } pintar(); };
    const nombreR = sel.tipo === 'otra' ? (fila?.titulo || 'Reunión') : `Reunión ${REU[sel.tipo].n}`;
    const nuevo = h('input', { type: 'text', placeholder: 'Añadir un tema a tratar… (Enter)', disabled: !editor, 'aria-label': 'Nuevo tema' });
    nuevo.addEventListener('keydown', async (e) => { if (e.key !== 'Enter' || !nuevo.value.trim()) return; try { const r = await asegurarReunion(sel); const t = await api.ins('ac_reunion_temas', { reunion_id: r.id, texto: nuevo.value.trim(), orden: lista.length }); temas.push(t); pintar(); } catch (ex) { err(ex); } });
    const tema = (t) => {
      const tar = t.tarea_id ? tarPor.get(t.tarea_id) : null;
      const form = S.tareaEn === t.id ? (() => {
        const ti = h('input', { type: 'text', value: t.texto, 'aria-label': 'Título de la tarea' });
        const q = h('select', { 'aria-label': 'Responsable' }, [h('option', { value: '' }, 'Sin asignar'), ...personas.map((u) => h('option', { value: u.id, selected: u.id === t.asignado_a }, u.nombre || u.email))]);
        const a = h('select', { 'aria-label': 'Área' }, areasPropias.map((k) => h('option', { value: k }, AREAS[k])));
        const f = h('input', { type: 'date', 'aria-label': 'Fecha' });
        return h('div', { class: 'ac-ag-tf' }, ti, q, a, f, h('button', { class: 'btn small primary', type: 'button', onclick: async () => {
          if (!ti.value.trim()) return;
          try { const n = await api.ins('ac_tareas', { titulo: ti.value.trim(), notas: t.notas || null, area: a.value, vence: f.value || null, asignado_a: q.value || null, comentarios: [{ sys: true, t: `Creada desde la ${nombreR.toLowerCase()} del ${corto(sel.fecha)}`, at: ahora() }] });
            tareas.push(n); tarPor.set(n.id, n); Object.assign(t, await api.upd('ac_reunion_temas', t.id, { tarea_id: n.id })); S.tareaEn = null; toast('Tarea creada y enlazada'); } catch (ex) { err(ex); } pintar(); } }, 'Crear tarea'),
          h('button', { class: 'btn small', type: 'button', onclick: () => { S.tareaEn = null; pintar(); } }, 'Cancelar'));
      })() : null;
      return h('div', { class: 'ac-ag-tema' + (t.tratado ? ' hecho' : '') },
        h('div', { class: 'ac-ag-tl' },
          h('input', { type: 'checkbox', class: 'ac-cb', checked: t.tratado, disabled: !editor, 'aria-label': 'Tratado', onchange: (e) => guardarTema(t, { tratado: e.target.checked }) }),
          h('input', { type: 'text', value: t.texto, disabled: !editor, 'aria-label': 'Tema', onchange: (e) => { if (e.target.value.trim()) guardarTema(t, { texto: e.target.value.trim() }); else e.target.value = t.texto; } }),
          selPersona(t.asignado_a, (x) => guardarTema(t, { asignado_a: x }), !editor, 'Responsable del tema'),
          tar ? h('button', { type: 'button', class: 'ac-ag-lnk', title: 'Abrir la tarea enlazada aquí mismo', onclick: () => abrirFicha(tar.id) }, `${tar.estado === 'hecha' ? '✅' : '📌'} ${tar.titulo.slice(0, 40)}`)
            : editor ? h('button', { class: 'btn small', type: 'button', onclick: () => { S.tareaEn = t.id; pintar(); } }, '＋ Tarea') : null,
          editor && !t.notas && !S.notas.has(t.id) ? h('button', { class: 'btn small', type: 'button', title: 'Añadir seguimiento, notas o lo que se acordó', onclick: () => { S.notas.add(t.id); pintar(); setTimeout(() => cuerpo.querySelector(`textarea[data-tema="${t.id}"]`)?.focus(), 0); } }, '＋ Notas') : null,
          editor ? h('button', { class: 'ac-x', type: 'button', title: 'Quitar tema', 'aria-label': 'Quitar tema', onclick: async () => { if (!(await confirmar({ titulo: 'Quitar tema', texto: t.texto, ok: 'Quitar', peligro: true }))) return; try { await api.del('ac_reunion_temas', t.id); temas.splice(temas.indexOf(t), 1); pintar(); } catch (ex) { err(ex); } } }, '✕') : null),
        t.notas || S.notas.has(t.id) ? h('textarea', { rows: 2, class: 'ac-ag-tn', 'data-tema': t.id, placeholder: 'Seguimiento, notas, lo que se acordó…', disabled: !editor, 'aria-label': 'Notas del tema', onchange: (e) => guardarTema(t, { notas: e.target.value.trim() || null }) }, t.notas || '') : null, form);
    };
    return h('div', { class: 'ac-ag-det', style: `--c:${sel.tipo === 'otra' ? REU.otra.c : REU[sel.tipo].c}` },
      h('div', { class: 'ac-ag-dh' }, h('b', { class: 'ac-ag-dt2' }, `${REU[sel.tipo].ico} ${nombreR} · ${largo(sel.fecha)}`), h('button', { class: 'btn small', type: 'button', onclick: () => { S.sel = null; pintar(); } }, 'Cerrar')),
      lista.length ? lista.map(tema) : h('p', { class: 'small muted' }, 'Todavía no hay temas. Añade lo que hay que hablar.'), nuevo,
      atras.length ? h('div', { class: 'ac-ag-atras' }, h('b', { class: 'small' }, `Sin tratar de reuniones anteriores (${atras.length})`), atras.map((t) => h('div', { class: 'ac-ag-tl' }, h('span', { class: 'ac-ag-tx' }, t.texto),
        editor ? h('button', { class: 'btn small', type: 'button', onclick: async () => { try { const r = await asegurarReunion(sel); await guardarTema(t, { reunion_id: r.id }); } catch (ex) { err(ex); } } }, 'Traer aquí') : null))) : null);
  }
  // ficha lateral de una formación o evento: asistencia, notas/aprendizajes y tareas que salen de ella
  function detEvento(ev) {
    const asig = asignados.filter((a) => a.evento_id === ev.id);
    const susTareas = tareas.filter((t) => t.evento_id === ev.id);
    const soyAsig = asig.some((a) => a.profile_id === yo.id);
    const escribe = (veTodo && editor) || puedeFormacion || soyAsig;
    const marcar = async (a, si) => { try { Object.assign(a, await api.upd('ac_evento_asignados', a.id, { asistio: si, marcado_at: si ? ahora() : null })); } catch (ex) { err(ex); } pintar(); };
    const nt = h('input', { type: 'text', placeholder: 'Tarea que sale de la formación… (Enter)', 'aria-label': 'Nueva tarea de la formación', disabled: !editor });
    let quienN = yo.id;
    nt.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || !nt.value.trim()) return;
      try { const n = await api.ins('ac_tareas', { titulo: nt.value.trim(), area: 'aca', asignado_a: quienN, evento_id: ev.id, comentarios: [{ sys: true, t: `Creada desde la formación «${ev.titulo}» (${corto(ev.fecha)})`, at: ahora() }] });
        tareas.push(n); tarPor.set(n.id, n); toast('Tarea creada'); } catch (ex) { err(ex); }
      pintar();
    });
    const nombreTipo = NOMBRE_EVENTO[claveMarca(ev.tipo)] || ev.tipo;
    return h('aside', { class: 'ac-ag-ficha', role: 'dialog', 'aria-label': `Ficha: ${ev.titulo}`, style: `--c:${COLOR_EVENTO[claveMarca(ev.tipo)] || '#0f766e'}` },
      h('div', { class: 'ac-ag-dh' }, h('div', { style: 'flex:1' }, h('small', { class: 'muted' }, `${EV_ICO[ev.tipo] || '🎉'} ${nombreTipo}`), h('div', { class: 'ac-ag-evt' }, ev.titulo)),
        h('button', { class: 'ac-x', type: 'button', title: 'Cerrar (Esc)', 'aria-label': 'Cerrar', onclick: () => { S.fichaEv = null; pintar(); } }, '✕')),
      h('div', { class: 'small' }, `📅 ${largo(ev.fecha)}${ev.fecha_fin ? ' – ' + largo(ev.fecha_fin) : ''}${horaEvento(ev) ? ' · ' + horaEvento(ev) : ''}${ev.lugar ? ' · 📍 ' + ev.lugar : ''}`),
      ev.descripcion ? h('p', { class: 'small muted', style: 'margin:0' }, ev.descripcion) : null,
      puedeFormacion ? h('div', {}, h('button', { class: 'btn small', type: 'button', onclick: () => formularioEvento({ curso, ev, alGuardar: () => { api.invalidar(); refrescar(); } }) }, '✏️ Editar en el Calendario')) : null,
      h('h4', { class: 'ac-ag-fh' }, `✅ Asistencia${ev.pide_asistencia ? '' : ' (no se pide confirmar)'}`),
      asig.length ? h('div', { class: 'ac-ag-asis' }, asig.map((a) => { const u = uPor.get(a.profile_id); const puedeM = a.profile_id === yo.id || puedeFormacion;
        return h('label', { class: 'ac-ag-asl' + (a.asistio ? ' ok' : '') }, h('input', { type: 'checkbox', checked: !!a.asistio, disabled: !puedeM, onchange: (e) => marcar(a, e.target.checked) }),
          h('span', { class: 'ac-ag-av', style: `background:${colorDe(u?.nombre || '?')}` }, u ? siglasDe(u) : '?'), u?.nombre || 'Persona', a.asistio ? h('small', { class: 'muted' }, ' asistió') : null); }))
        : h('p', { class: 'small muted' }, puedeFormacion ? 'Nadie asignado. Asígnalo con «Editar en el Calendario».' : 'Nadie asignado.'),
      h('h4', { class: 'ac-ag-fh' }, '📝 Notas y aprendizajes'),
      h('textarea', { rows: 5, placeholder: 'Qué se aprendió, ideas para aplicar, materiales…', disabled: !escribe, 'aria-label': 'Notas y aprendizajes',
        onchange: async (e) => { try { await api.rpc('evento_aprendizajes', { p_id: ev.id, p_texto: e.target.value }); ev.aprendizajes = e.target.value.trim() || null; toast('Guardado'); } catch (ex) { err(ex); } } }, ev.aprendizajes || ''),
      h('h4', { class: 'ac-ag-fh' }, `📌 Tareas de esta formación (${susTareas.length})`),
      susTareas.map((t) => h('div', { class: 'ac-ag-li', style: `--c:${colorDe(nombreQuien(t))}` },
        h('input', { type: 'checkbox', class: 'ac-cb', checked: t.estado === 'hecha', disabled: !puede(t), 'aria-label': 'Hecha', onchange: (e) => estadoT(t, e.target.checked ? 'hecha' : 'pend') }),
        h('button', { type: 'button', class: 'ac-ag-lt' + (t.estado === 'hecha' ? ' hecha' : ''), onclick: () => { S.fichaEv = null; abrirFicha(t.id); } }, t.titulo), av(t))),
      editor ? h('div', { class: 'ac-ag-tl' }, nt, selPersona(quienN, (x) => { quienN = x; const b = nt.parentNode.querySelector('.ac-ag-selb .ac-ag-av'); const u = uPor.get(x); if (b) { b.textContent = u ? siglasDe(u) : '?'; b.style.background = u ? colorDe(u.nombre) : '#9aa3ad'; } }, false, 'Para quién')) : null);
  }
  function ficha() {
    if (S.crear) return S.crear.k === 'reu' ? crearReu(S.crear) : crearTarea(S.crear);
    if (S.fichaEv) { const ev = eventos.find((x) => x.id === S.fichaEv); if (ev) return detEvento(ev); S.fichaEv = null; }
    const t = S.ficha ? tarPor.get(S.ficha) : null; return t ? detTarea(t) : null;
  }
  // el día elegido, debajo del calendario, con el mismo formato que una reunión
  function detDia(f) {
    const its = itemsDe(f); const ms = marcasDe(f);
    const meta = (x) => (x.t ? `${nombreQuien(x.t)} · ${AREAS[x.t.area] || ''}${x.t.prioridad ? (x.t.prioridad > 1 ? ' · 🔴 urgente' : ' · 🟠 importante') : ''}${x.k === 'fantasma' ? ' · próxima repetición' : ''}` : x.k === 'reu' ? 'Reunión · pulsa para ver los temas' : '');
    const caja = h('div', { class: 'ac-ag-det ac-ag-diap', style: '--c:var(--accent, #4f7cff)' },
      h('div', { class: 'ac-ag-dh' }, h('b', { class: 'ac-ag-dt2' }, `📅 ${largo(f)}${f === hoy ? ' · hoy' : ''}`),
        editor ? h('button', { class: 'btn small', type: 'button', onclick: () => nuevo('tarea', f) }, '＋ Tarea este día') : null,
        h('button', { class: 'btn small', type: 'button', onclick: () => { S.sel = null; pintar(); } }, 'Cerrar')),
      ms.length ? h('div', { class: 'ac-ag-marcas' }, [...linea1(ms), ...linea2(ms)].map(pildora)) : null,
      its.length ? its.map((x) => h('div', { class: 'ac-ag-fila' }, tarjeta(x), h('span', { class: 'ac-ag-meta' }, meta(x)))) : h('p', { class: 'small muted' }, 'Nada este día con los filtros activos.'));
    soltable(caja, f); return caja;
  }
  function detalle() {
    if (!S.sel) return null;
    if (S.sel.k === 'dia') return detDia(S.sel.fecha);
    return detReunion(S.sel);
  }

  const cuerpo = h('div', { class: 'ac-ag-cuerpo' });
  function pintar() {
    calcular();
    clear(cuerpo, ficha(), capas(), barra(), S.vista === 'mes' ? vMes() : S.vista === 'semana' ? vSemana() : vLista(), detalle(),
      h('div', { class: 'ac-ag-abajo' },
        listado('Tareas generales', '📥', sinFecha, 'Nada con estas capas.', rapida()),
        listado('Periódicas', '🔁', periodicas, 'Ninguna.', null)), tira());
  }
  if (!S.esc) { S.esc = true; document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (S.ficha || S.fichaEv || S.crear) && document.querySelector('.ac-ag-ficha') && !document.querySelector('.dialog, .drawer')) { S.ficha = null; S.fichaEv = null; S.crear = null; S.repintar?.(); } }); }
  S.repintar = pintar;
  clear(view, cabecera('Agenda', `${pendientes().length} tareas pendientes`, conmutador), cuerpo);
  pintar();
}
