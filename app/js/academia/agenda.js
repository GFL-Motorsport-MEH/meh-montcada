// Agenda de Academia: tareas, reuniones y calendario del centro en un solo calendario (mes, semana, día y lista).
// Las tareas sin fecha o generales van en una bandeja a un lado; las periódicas se ven en cada fecha que toca (la siguiente se crea al marcar la actual como hecha).
// Qué se ve se elige con las «capas» de arriba (se recuerdan en este navegador). Arrastrar una tarea a otro día pide confirmación.
import { h, clear, cargando, toast, confirmar, hoyISO } from '../ui.js';
import { leerV, guardarV } from '../vista.js';
import * as api from './api.js';
import { cabecera, refrescar, colorDe, iniciales } from './kit.js';
import { fechasFijas } from './reuniones.js';
import { diasDeEvento, COLOR_EVENTO, NOMBRE_EVENTO, claveMarca, horaEvento } from './eventos.js';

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
const S = { vista: 'mes', ref: null, off: [], nuevoF: null, cargado: false };
function cargaS() {
  const g = leerV('agenda.S', {}) || {};
  if (['mes', 'semana', 'dia', 'lista'].includes(g.vista)) S.vista = g.vista;
  if (Array.isArray(g.off)) S.off = g.off.filter((x) => typeof x === 'string');
  else S.off = ['hechas'];
  S.cargado = true;
}
const guardaS = () => guardarV('agenda.S', { vista: S.vista, off: S.off });
const activo = (k) => !S.off.includes(k);
const conmuta = (k) => { S.off = activo(k) ? [...S.off, k] : S.off.filter((x) => x !== k); guardaS(); };

export async function renderAgenda(view, ctx, { conmutador, irTarea, irReunion } = {}) {
  if (!S.cargado) cargaS();
  if (!S.ref) S.ref = hoyISO();
  clear(view, cargando());
  const curso = ctx.cursoActual?.();
  const [tareas, usuarios, reuniones, temas, marcas, eventos] = await Promise.all([
    api.tareas(), api.usuarios().catch(() => []), api.reuniones().catch(() => []), api.temas().catch(() => []),
    curso ? api.calendarioDias(curso.id).catch(() => []) : [], curso ? api.calendarioEventos(curso.id).catch(() => []) : []]);
  const yo = ctx.state.perfil;
  const editor = ctx.edita('ac_tareas');
  const hoy = hoyISO();
  const verDinero = yo.rol === 'admin' || ctx.ve('ac_pagos');
  const areasPropias = Object.keys(AREAS).filter((a) => verDinero || !['conta', 'pagos'].includes(a));
  const personas = [...new Map([...usuarios, yo].filter(Boolean).map((u) => [u.id, u])).values()];
  const uPor = new Map(personas.map((u) => [u.id, u]));
  const siglasDe = (u) => (u?.siglas || iniciales(u?.nombre || u?.email || '?')).toUpperCase();
  const quien = (t) => (t.asignado_a ? 'p:' + t.asignado_a : t.responsable ? 'p:r:' + t.responsable : 'p:');
  const nombreQuien = (t) => (t.asignado_a ? (uPor.get(t.asignado_a)?.nombre || 'Usuario') : t.responsable || 'Sin asignar');
  const sigQuien = (t) => (t.asignado_a ? siglasDe(uPor.get(t.asignado_a)) : t.responsable ? iniciales(t.responsable) : '?');
  const recargar = () => { api.invalidar(); refrescar(); };
  const evFilas = eventos.filter((e) => e.en_tareas !== false && !e.reunion_id);
  const temasPor = new Map();
  temas.forEach((t) => (temasPor.get(t.reunion_id) || temasPor.set(t.reunion_id, []).get(t.reunion_id)).push(t));

  // ---- qué hay cada día ----
  const porFecha = new Map();
  let sinFecha = [], periodicas = [], vencidas = [];
  const poner = (f, it) => (porFecha.get(f) || porFecha.set(f, []).get(f)).push(it);
  const pendientes = tareas.filter((t) => t.estado !== 'hecha');
  const visibleT = (t) => activo(quien(t)) && activo('a:' + (t.area || 'aca')) && (t.estado !== 'hecha' || activo('hechas'));
  function calcular() {
  porFecha.clear();
  sinFecha = pendientes.filter((t) => !t.vence && visibleT(t));
  periodicas = pendientes.filter((t) => t.repite && visibleT(t));
  vencidas = pendientes.filter((t) => t.vence && t.vence < hoy && visibleT(t));
  tareas.filter((t) => t.vence && visibleT(t)).forEach((t) => {
    const venc = t.estado !== 'hecha' && t.vence < hoy;
    poner(t.vence, { k: 'tarea', ord: 4 - (t.prioridad || 0) * 0.1, t, color: colorDe(nombreQuien(t)), ico: t.estado === 'hecha' ? '✅' : venc ? '⚠️' : t.repite ? '🔁' : AREA_ICO[t.area] || '📌',
      txt: t.titulo, sig: sigQuien(t), nombre: nombreQuien(t), hecha: t.estado === 'hecha', venc, tip: `${t.titulo} · ${nombreQuien(t)} · ${AREAS[t.area] || ''}${t.repite ? ' · se repite ' + t.repite : ''}` });
  });
  // próximas repeticiones (solo se ven, se crean al marcar hecha la anterior)
  if (activo('rep')) {
    pendientes.filter((t) => t.repite && t.vence && visibleT(t)).forEach((t) => {
      let f = t.vence; const max = { diaria: 10, semanal: 12, mensual: 4, anual: 1 }[t.repite] || 4;
      for (let i = 0; i < max; i++) {
        f = siguienteRep(f, t.repite);
        if (t.repite_hasta && f > t.repite_hasta) break;
        poner(f, { k: 'fantasma', ord: 6, t, color: colorDe(nombreQuien(t)), ico: '🔁', txt: t.titulo, sig: sigQuien(t), nombre: nombreQuien(t), tip: `Próxima repetición de «${t.titulo}» (${t.repite}). Se crea al marcar la anterior como hecha.` });
      }
    });
  }
  // reuniones fijas y sueltas
  const rangoIni = suma(S.ref.slice(0, 7) + '-01', -40); const rangoFin = suma(S.ref.slice(0, 7) + '-01', 75);
  if (activo('reu')) {
    ['coordinacion', 'profesoras'].forEach((tipo) => {
      [...fechasFijas(tipo, rangoIni), ...fechasFijas(tipo, rangoFin)].filter((f, i, a) => a.indexOf(f) === i && f >= rangoIni && f <= rangoFin).forEach((f) => {
        const fila = reuniones.find((r) => r.tipo === tipo && r.fecha === f); const ts = fila ? temasPor.get(fila.id) || [] : [];
        poner(f, { k: 'reu', ord: 1, color: REU[tipo].c, ico: REU[tipo].ico, txt: `Reunión ${REU[tipo].n}`, hora: REU[tipo].t, sub: ts.length ? `${ts.filter((x) => !x.tratado).length}/${ts.length} temas por tratar` : 'sin temas', tipo, fecha: f });
      });
    });
    reuniones.filter((r) => r.tipo === 'otra').forEach((r) => poner(r.fecha, { k: 'reu', ord: 1, color: REU.otra.c, ico: '🤝', txt: r.titulo || 'Reunión', sub: `${(temasPor.get(r.id) || []).length} temas`, tipo: 'otra', fecha: r.fecha, id: r.id }));
  }
  // calendario del centro
  marcas.forEach((m) => {
    const [ico, color, grupo] = MARCA[m.tipo] || ['📅', '#888', 'act'];
    if (!activo(grupo === 'dias' ? 'cal' : 'act')) return;
    poner(m.fecha, { k: 'marca', ord: grupo === 'dias' ? 0 : 2, color, ico, txt: m.nombre || m.tipo, banda: grupo === 'dias', tip: `Calendario del centro · ${m.nombre || m.tipo}` });
  });
  if (activo('ev')) evFilas.forEach((ev) => diasDeEvento(ev).forEach((f) => poner(f, { k: 'evento', ord: 2, color: COLOR_EVENTO[claveMarca(ev.tipo)] || '#888', ico: EV_ICO[ev.tipo] || '🎉', txt: ev.titulo, hora: ev.hora_inicio?.slice(0, 5), tip: `${NOMBRE_EVENTO[claveMarca(ev.tipo)] || ev.tipo}: ${ev.titulo} ${horaEvento(ev)}` })));
  porFecha.forEach((l) => l.sort((a, b) => a.ord - b.ord || (a.hora || '').localeCompare(b.hora || '') || String(a.txt).localeCompare(String(b.txt), 'es')));
  }
  const itemsDe = (f) => porFecha.get(f) || [];

  // ---- acciones ----
  const abrir = (it) => {
    if (it.t) irTarea?.(it.t.titulo);
    else if (it.k === 'reu') irReunion?.(it.tipo, it.fecha, it.id);
  };
  async function mover(id, f) {
    const t = tareas.find((x) => x.id === id); if (!t || !editor) return;
    if (t.vence === f) return;
    const ok = await confirmar({ titulo: t.vence ? 'Cambiar la fecha de la tarea' : 'Poner fecha a la tarea', texto: `«${t.titulo}» pasará al ${largo(f)}.`, ok: 'Confirmar' });
    if (!ok) return;
    try { await api.upd('ac_tareas', t.id, { vence: f }); recargar(); } catch (ex) { toast(ex.message, 'error'); }
  }
  const soltable = (el, f) => {
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('sobre'); });
    el.addEventListener('dragleave', () => el.classList.remove('sobre'));
    el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('sobre'); const v = e.dataTransfer.getData('text/plain'); if (v.startsWith('tarea:')) mover(v.slice(6), f); });
  };
  const tarjeta = (it, comp) => {
    const el = h(it.k === 'marca' ? 'div' : 'button', { type: it.k === 'marca' ? null : 'button', class: `ac-ag-it ${it.k}${it.hecha ? ' hecha' : ''}${it.venc ? ' venc' : ''}${comp ? ' comp' : ''}${it.banda ? ' banda' : ''}`, style: `--c:${it.color}`, title: it.tip || it.txt,
      draggable: it.k === 'tarea' && editor && it.t.estado !== 'hecha' ? 'true' : null, onclick: (e) => { e.stopPropagation(); if (it.k !== 'marca' && it.k !== 'evento') abrir(it); } },
      h('span', { class: 'ac-ag-ico' }, it.ico),
      it.hora ? h('b', { class: 'ac-ag-h' }, it.hora) : null,
      h('span', { class: 'ac-ag-tx' }, it.txt),
      it.sig ? h('span', { class: 'ac-ag-av', style: `background:${it.color}`, title: it.nombre }, it.sig) : null,
      !comp && it.sub ? h('small', {}, it.sub) : null);
    if (el.draggable) el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', 'tarea:' + it.t.id); });
    return el;
  };

  // ---- cabecera con capas ----
  const ids = (f) => itemsDe(f).filter((i) => i.k === 'tarea' && !i.hecha).length;
  const chip = (k, ico, txt, extra = {}) => h('button', { type: 'button', class: 'ac-ag-capa' + (activo(k) ? ' on' : ''), 'aria-pressed': String(activo(k)), style: extra.color ? `--c:${extra.color}` : null, title: extra.tip || txt,
    onclick: () => { conmuta(k); pintar(); } }, ico ? h('span', { class: 'ac-ag-ico' }, ico) : null, txt);
  const claveP = new Map(); tareas.forEach((t) => claveP.set(quien(t), nombreQuien(t))); personas.forEach((u) => claveP.set('p:' + u.id, u.nombre || u.email));
  const capas = () => h('div', { class: 'ac-ag-capas' },
    h('span', { class: 'ac-ag-capa-t' }, 'Qué se ve'),
    [...claveP.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')).map(([k, n]) => {
      const u = uPor.get(k.slice(2)); const sg = k === 'p:' ? '?' : u ? siglasDe(u) : iniciales(n);
      return chip(k, null, `${sg}`, { color: colorDe(n), tip: n });
    }),
    h('span', { class: 'ac-ag-sep' }),
    chip('reu', '🤝', 'Reuniones'), chip('cal', '🏖️', 'Festivos'), chip('act', '🎈', 'Fun days y camps'), chip('ev', '🎓', 'Formaciones y eventos'), chip('rep', '🔁', 'Repeticiones futuras'), chip('hechas', '✅', 'Hechas'),
    h('span', { class: 'ac-ag-sep' }),
    areasPropias.map((a) => chip('a:' + a, AREA_ICO[a], AREAS[a])));

  const barra = () => {
    const mover1 = (n) => { S.ref = S.vista === 'mes' ? sumaMes(S.ref.slice(0, 7) + '-01', n) : suma(S.ref, S.vista === 'semana' ? 7 * n : n); pintar(); };
    const tit = S.vista === 'mes' ? `${MESES[aD(S.ref).getMonth()]} ${aD(S.ref).getFullYear()}` : S.vista === 'semana' ? `${corto(lunes(S.ref))} – ${corto(suma(lunes(S.ref), 6))} ${aD(suma(lunes(S.ref), 6)).getFullYear()}` : S.vista === 'dia' ? largo(S.ref) : 'Próximos 30 días';
    return h('div', { class: 'ac-cum-barra' },
      h('div', { class: 'ac-cum-nav' },
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Anterior', onclick: () => mover1(-1) }, '‹'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { S.ref = hoy; pintar(); } }, 'Hoy'),
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Siguiente', onclick: () => mover1(1) }, '›'),
        h('h3', {}, tit)),
      h('div', { class: 'segmented', role: 'group', 'aria-label': 'Vista' }, [['mes', '🗓️ Mes'], ['semana', '📆 Semana'], ['dia', '🔎 Día'], ['lista', '☰ Lista']].map(([k, l]) =>
        h('button', { class: 'seg-btn', type: 'button', 'aria-selected': String(S.vista === k), onclick: () => { S.vista = k; guardaS(); pintar(); } }, l))),
      vencidas.length ? h('span', { class: 'ac-ag-venc', title: 'Tareas con la fecha pasada' }, `⚠️ ${vencidas.length} vencida${vencidas.length === 1 ? '' : 's'}`) : h('span', { class: 'ac-cum-total' }, '✅ Nada vencido'),
      h('span', { class: 'sp' }),
      editor ? h('button', { class: 'btn small primary', type: 'button', onclick: () => { S.nuevoF = S.nuevoF || (S.vista === 'dia' ? S.ref : hoy); pintar(); } }, '＋ Nueva') : null);
  };

  // ---- alta rápida ----
  function formNuevo() {
    if (!S.nuevoF) return null;
    const tit = h('input', { type: 'text', placeholder: 'Qué hay que hacer… (Enter para añadir)', 'aria-label': 'Título', class: 'ac-tarea-nueva' });
    const res = h('select', { 'aria-label': 'Responsable' }, [h('option', { value: '' }, 'Sin asignar'), ...personas.map((u) => h('option', { value: u.id, selected: u.id === yo.id }, `${siglasDe(u)} · ${u.nombre || u.email}`))]);
    const fec = h('input', { type: 'date', value: S.nuevoF === 'sin' ? '' : S.nuevoF, 'aria-label': 'Fecha (vacía = tarea general)' });
    const rep = h('select', { 'aria-label': 'Repetición' }, [['', 'No se repite'], ...Object.entries(REP_TXT).map(([k, l]) => [k, '🔁 ' + l[0].toUpperCase() + l.slice(1)])].map(([v, l]) => h('option', { value: v }, l)));
    const fin = h('input', { type: 'date', 'aria-label': 'Repetir hasta (opcional)', title: 'Repetir hasta (opcional)' });
    const are = h('select', { 'aria-label': 'Área' }, areasPropias.map((a) => h('option', { value: a }, `${AREA_ICO[a]} ${AREAS[a]}`)));
    async function crear() {
      if (!tit.value.trim()) return;
      try { await api.ins('ac_tareas', { titulo: tit.value.trim(), area: are.value, vence: fec.value || null, repite: rep.value || null, repite_hasta: rep.value && fin.value ? fin.value : null, asignado_a: res.value || null }); S.nuevoF = null; recargar(); } catch (ex) { toast(ex.message, 'error'); }
    }
    tit.addEventListener('keydown', (e) => { if (e.key === 'Enter') crear(); });
    setTimeout(() => tit.focus(), 0);
    return h('div', { class: 'ac-nueva ac-ag-nueva' }, tit, res, fec, rep, fin, are, h('button', { class: 'btn primary', type: 'button', onclick: crear }, 'Añadir'), h('button', { class: 'btn', type: 'button', onclick: () => { S.nuevoF = null; pintar(); } }, 'Cancelar'),
      h('small', { class: 'muted' }, 'Sin fecha = tarea general (va a la bandeja).'));
  }

  // ---- vistas ----
  const nuevoEn = (f) => (editor ? h('button', { class: 'ac-cum-mas', type: 'button', title: `Añadir una tarea el ${corto(f)}`, 'aria-label': `Añadir una tarea el ${corto(f)}`, onclick: (e) => { e.stopPropagation(); S.nuevoF = f; pintar(); } }, '＋') : null);
  function vMes() {
    const p = aD(S.ref.slice(0, 7) + '-01'); const ini = lunes(fmt(p));
    const celdas = [];
    for (let i = 0; i < 42; i++) {
      const f = suma(ini, i); const its = itemsDe(f); const fuera = aD(f).getMonth() !== p.getMonth();
      const marcas0 = its.filter((x) => x.banda);
      const resto = its.filter((x) => !x.banda);
      const c = h('div', { class: 'ac-ag-dia' + (fuera ? ' fuera' : '') + (f === hoy ? ' hoy' : '') + (dsem(f) >= 5 ? ' finde' : '') + (marcas0.length ? ' cerrado' : ''), onclick: () => { S.ref = f; S.vista = 'dia'; guardaS(); pintar(); } },
        h('div', { class: 'ac-ag-dn' }, h('span', { class: 'ac-ag-num' }, String(aD(f).getDate())), marcas0.length ? h('span', { class: 'ac-ag-cerr', title: marcas0.map((m) => m.txt).join(' · ') }, marcas0[0].ico) : null,
          ids(f) ? h('span', { class: 'ac-ag-cuenta', title: `${ids(f)} tareas pendientes` }, String(ids(f))) : null, nuevoEn(f)),
        marcas0.slice(0, 1).map((m) => tarjeta(m, true)), resto.slice(0, 3).map((x) => tarjeta(x, true)),
        resto.length > 3 ? h('span', { class: 'ac-ag-mas' }, `+${resto.length - 3} más`) : null);
      soltable(c, f); celdas.push(c);
    }
    return h('div', { class: 'ac-ag-mes' }, h('div', { class: 'ac-ag-dow' }, DIAS.map((d) => h('span', {}, d.slice(0, 3)))), h('div', { class: 'ac-ag-grid' }, celdas));
  }
  function vSemana() {
    const l0 = lunes(S.ref);
    return h('div', { class: 'ac-cum-semana' }, DIAS.map((nombre, i) => {
      const f = suma(l0, i); const its = itemsDe(f);
      const col = h('section', { class: 'ac-cum-dia' + (i >= 5 ? ' finde' : '') + (f === hoy ? ' hoy' : ''), 'aria-label': `${nombre} ${corto(f)}` },
        h('header', { class: 'ac-cum-cab' }, h('span', { class: 'ac-cum-dsem' }, nombre.slice(0, 3)), h('span', { class: 'ac-cum-num' }, String(aD(f).getDate())), h('span', { class: 'ac-cum-mes' }, MESES[aD(f).getMonth()].slice(0, 3))),
        its.map((x) => tarjeta(x, false)), !its.length ? h('div', { class: 'ac-cum-vacio' }, '·') : null, nuevoEn(f));
      soltable(col, f); return col;
    }));
  }
  function vDia() {
    const its = itemsDe(S.ref);
    const caja = h('div', { class: 'ac-ag-diav' }, its.length ? its.map((x) => h('div', { class: 'ac-ag-fila' }, tarjeta(x, false), x.t ? h('span', { class: 'ac-ag-meta' }, `${x.nombre} · ${AREAS[x.t.area] || ''}${x.t.prioridad ? (x.t.prioridad > 1 ? ' · 🔴 urgente' : ' · 🟠 importante') : ''}`) : null)) : h('p', { class: 'muted' }, 'Nada este día con las capas activas.'), nuevoEn(S.ref));
    soltable(caja, S.ref); return caja;
  }
  function vLista() {
    const caja = h('div', { class: 'ac-ag-lista' }); let hay = false;
    if (vencidas.length) { hay = true; caja.append(h('h4', { class: 'venc' }, '⚠️ Vencidas'), ...vencidas.sort((a, b) => a.vence.localeCompare(b.vence)).map((t) => h('div', { class: 'ac-ag-fila' }, tarjeta({ k: 'tarea', t, color: colorDe(nombreQuien(t)), ico: '⚠️', txt: t.titulo, sig: sigQuien(t), nombre: nombreQuien(t), venc: true, hora: corto(t.vence) }, false)))); }
    for (let i = 0; i < 30; i++) {
      const f = suma(hoy, i); const its = itemsDe(f).filter((x) => !x.venc); if (!its.length) continue; hay = true;
      caja.append(h('h4', { class: f === hoy ? 'hoy' : '' }, `${f === hoy ? '📍 Hoy · ' : ''}${largo(f)}`), ...its.map((x) => h('div', { class: 'ac-ag-fila' }, tarjeta(x, false))));
    }
    if (!hay) caja.append(h('p', { class: 'muted' }, 'Nada en los próximos 30 días con las capas activas.'));
    return caja;
  }
  // tira de próximas semanas: barra proporcional a las tareas pendientes con fecha
  function tira() {
    const l0 = lunes(hoy); const sems = Array.from({ length: 12 }, (_, i) => suma(l0, i * 7));
    const cuenta = sems.map((l) => Array.from({ length: 7 }, (_, i) => ids(suma(l, i))).reduce((a, b) => a + b, 0)); const max = Math.max(1, ...cuenta);
    return h('div', { class: 'ac-cum-tira' }, h('h4', {}, 'Carga de las próximas semanas (tareas pendientes)'), h('div', { class: 'ac-cum-semanas' }, sems.map((l, i) =>
      h('button', { type: 'button', class: 'ac-cum-sem' + (l === lunes(S.ref) ? ' on' : ''), title: `Semana del ${corto(l)}: ${cuenta[i]} tareas`, onclick: () => { S.ref = l; S.vista = 'semana'; guardaS(); pintar(); } },
        h('span', { class: 'ac-cum-barrita' }, h('i', { style: `height:${Math.round((cuenta[i] / max) * 100)}%;background:#3b82f6` })), h('b', {}, String(cuenta[i])), h('small', {}, corto(l))))));
  }
  function bandeja() {
    const fila = (t, extra) => { const b = tarjeta({ k: 'tarea', t, color: colorDe(nombreQuien(t)), ico: t.repite ? '🔁' : AREA_ICO[t.area] || '📌', txt: t.titulo, sig: sigQuien(t), nombre: nombreQuien(t), tip: `${t.titulo} · ${nombreQuien(t)}` }, false); if (extra) b.append(h('small', {}, extra)); return b; };
    const ordenP = (t) => (t.vence ? `Próxima: ${corto(t.vence)}` : 'sin fecha');
    return h('aside', { class: 'ac-ag-band' },
      h('h4', {}, '📥 Sin fecha o generales', h('span', { class: 'ac-ag-n' }, String(sinFecha.length))),
      sinFecha.length ? sinFecha.sort((a, b) => (b.prioridad || 0) - (a.prioridad || 0)).map((t) => fila(t)) : h('p', { class: 'small muted' }, 'Nada con estas capas.'),
      h('p', { class: 'small muted' }, editor ? 'Arrastra una a un día para darle fecha (te pedirá confirmar).' : ''),
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => { S.nuevoF = 'sin'; pintar(); } }, '＋ Tarea general') : null,
      h('h4', {}, '🔁 Periódicas', h('span', { class: 'ac-ag-n' }, String(periodicas.length))),
      periodicas.length ? periodicas.map((t) => fila(t, `${REP_TXT[t.repite]}${t.repite_hasta ? ' hasta ' + corto(t.repite_hasta) : ''} · ${ordenP(t)}`)) : h('p', { class: 'small muted' }, 'Ninguna.'));
  }

  const cuerpo = h('div', { class: 'ac-ag-cuerpo' });
  function pintar() {
    // las capas y la barra se vuelven a pintar para reflejar el estado; los datos ya están en memoria
    calcular();
    clear(cuerpo, h('div', { class: 'ac-ag-izq' }, barra(), formNuevo(), capas(), S.vista === 'mes' ? vMes() : S.vista === 'semana' ? vSemana() : S.vista === 'dia' ? vDia() : vLista(), tira()), bandeja());
  }
  clear(view, cabecera('Agenda', `${pendientes.length} tareas pendientes`, conmutador), cuerpo);
  pintar();
}
