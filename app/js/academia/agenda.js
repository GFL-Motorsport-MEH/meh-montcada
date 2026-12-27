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
const normalizarTxt = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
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
export const REP_TXT = { diaria: 'cada día laborable', semanal: 'cada semana', mensual: 'cada mes', anual: 'cada año', fechas: 'en fechas concretas' };
const REP_N = { diaria: ['día laborable', 'días laborables'], semanal: ['semana', 'semanas'], mensual: ['mes', 'meses'], anual: ['año', 'años'] };
// sin = meses (1-12) en los que no toca (p. ej. [7, 8] = ni julio ni agosto)
// cada = cada N días/semanas/meses/años; fechas = fechas a mano (repite 'fechas'): devuelve la siguiente o null si no quedan
export function siguienteRep(f, rep, sin = [], cada = 1, fechas = []) {
  if (rep === 'fechas') return (fechas || []).slice().sort().find((x) => x > f) || null;
  const un1 = (x) => { if (rep === 'semanal') return suma(x, 7); if (rep === 'mensual') return sumaMes(x, 1); if (rep === 'anual') return sumaMes(x, 12); let n = suma(x, 1); while (dsem(n) >= 5) n = suma(n, 1); return n; };
  const un = (x) => { let y = x; for (let k = 0; k < Math.max(1, Number(cada) || 1); k++) y = un1(y); return y; };
  let n = un(f); for (let i = 0; i < 400 && (sin || []).includes(aD(n).getMonth() + 1); i++) n = un(n);
  return n;
}
const sigDe = (t, f) => siguienteRep(f, t.repite, t.repite_sin_meses, t.repite_cada, t.repite_fechas);
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const repTexto = (t) => `${t.repite === 'fechas' ? `en ${(t.repite_fechas || []).length} fechas concretas` : (t.repite_cada || 1) > 1 && REP_N[t.repite] ? `cada ${t.repite_cada} ${REP_N[t.repite][1]}` : REP_TXT[t.repite] || t.repite}${(t.repite_sin_meses || []).length ? ' (excepto ' + t.repite_sin_meses.slice().sort((a, b) => a - b).map((m) => MES3[m - 1]).join(', ') + ')' : ''}`;
const S = { vista: 'mes', ref: null, off: [], nuevoF: null, cargado: false, sel: null, tareaEn: null, ficha: null, fichaEv: null, crear: null, dia: null, q: '', notas: new Set() };
function cargaS() {
  const g = leerV('agenda.S', {}) || {};
  if (['mes', 'semana', 'lista'].includes(g.vista)) S.vista = g.vista; // la vista «Día» ya no existe: el día se abre debajo
  if (Array.isArray(g.off)) S.off = g.off.filter((x) => typeof x === 'string' && !x.startsWith('p:'));
  else S.off = ['hechas'];
  S.verP = Array.isArray(g.verP) ? g.verP.filter((x) => typeof x === 'string') : null;
  if (typeof g.perTab === 'string') S.perTab = g.perTab;
  S.cargado = true;
}
// personas visibles (claves «p:…»): se guardan aparte; por defecto solo la persona que ha entrado
const guardaS = () => guardarV('agenda.S', { vista: S.vista, off: S.off, verP: S.verP, perTab: S.perTab });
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
  const [tareas, usuarios, reuniones, temas, compartir, asignados, grupos, plantilla, marcas, eventos] = await Promise.all([
    api.tareas(), api.usuarios().catch(() => []), api.reuniones().catch(() => []), api.temas().catch(() => []), api.tareasCompartir().catch(() => []), api.eventoAsignados().catch(() => []),
    api.tareasGrupos().catch(() => []), api.reunionPlantilla().catch(() => []),
    curso ? api.calendarioDias(curso.id).catch(() => []) : [], curso ? api.calendarioEventos(curso.id).catch(() => []) : []]);
  const yo = ctx.state.perfil;
  // vista previa de Remesas › Cambios del mes para la tarea «Revisar Cambios del mes» (solo quien ve Pagos)
  const conRevision = tareas.some((t) => t.origen === 'remesa_revision');
  const [cambiosRem, alumnosRem] = conRevision && curso && (yo.rol === 'admin' || ctx.ve('ac_pagos'))
    ? await Promise.all([api.remesaCambios(curso.id).catch(() => null), api.alumnos().catch(() => [])]) : [null, []];
  const pendRem = (cambiosRem || []).filter((c) => !c.hecho_at);
  const editor = ctx.edita('ac_tareas');
  const veTodo = ctx.ve('ac_tareas');
  const puedeFormacion = !!curso && ctx.ve('ac_calendario') && ctx.edita('ac_calendario');
  const puedeReunion = editor && ctx.edita('ac_reuniones'); // admin y Dirección (o quien tenga «ver todo»): ven las tareas de todos
  if (!S.verP) { S.verP = ['p:' + ctx.state.perfil.id]; }
  const misPermisos = compartir.filter((c) => c.usuario_id === ctx.state.perfil.id);
  const editaDe = new Set(misPermisos.filter((c) => c.editar).map((c) => c.de_usuario));
  const veDe = new Set([ctx.state.perfil.id, ...misPermisos.map((c) => c.de_usuario)]);
  // ¿puede cambiar esta tarea? (la base de datos lo comprueba igual)
  // personas asignadas a una tarea (varias desde 0177; asignado_a = la primera)
  const asigs = (t) => (Array.isArray(t.asignados) && t.asignados.length ? t.asignados : t.asignado_a ? [t.asignado_a] : []);
  const puede = (t) => editor && (veTodo || asigs(t).includes(ctx.state.perfil.id) || t.created_by === ctx.state.perfil.id || asigs(t).some((x) => editaDe.has(x)));
  // a quién se asigna una tarea nueva: los perfiles que tienes activos (los que estás viendo); si no hay ninguno, a ti
  const paraActivos = () => { const ids = (S.verP || []).map((k) => k.slice(2)).filter((x) => x && uPor.has(x)); return ids.length ? ids : [yo.id]; };
  const parcheAsig = (ids) => ({ asignados: ids, asignado_a: ids[0] || null, responsable: null });
  const hoy = hoyISO();
  const miNombre = String(yo.nombre || yo.email || '').trim().split(/\s+/)[0];
  const verDinero = yo.rol === 'admin' || ctx.ve('ac_pagos');
  const areasPropias = Object.keys(AREAS).filter((a) => verDinero || !['conta', 'pagos'].includes(a));
  const personas = [...new Map([...usuarios, yo].filter(Boolean).map((u) => [u.id, u])).values()];
  const uPor = new Map(personas.map((u) => [u.id, u]));
  const siglasDe = (u) => (u?.siglas || iniciales(u?.nombre || u?.email || '?')).toUpperCase();
  const quienes = (t) => (asigs(t).length ? asigs(t).map((x) => 'p:' + x) : [t.responsable ? 'p:r:' + t.responsable : 'p:']);
  const quien = (t) => quienes(t)[0];
  const nombreUno = (id) => uPor.get(id)?.nombre || 'Usuario';
  const nombreQuien = (t) => (asigs(t).length ? asigs(t).map(nombreUno).join(', ') : t.responsable || 'Sin asignar');
  const colorQuien = (t) => colorDe(asigs(t).length ? nombreUno(asigs(t)[0]) : t.responsable || 'Sin asignar');
  const sigQuien = (t) => (asigs(t).length ? asigs(t).map((x) => siglasDe(uPor.get(x))).join('·') : t.responsable ? iniciales(t.responsable) : '?');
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
  const visibleT = (t) => quienes(t).some(activo) && activo('a:' + (t.area || 'aca')) && (t.estado !== 'hecha' || activo('hechas'));
  function calcular() {
    porFecha.clear(); marcasDia.clear();
    sinFecha = pendientes().filter((t) => !t.vence && !t.repite && !t.ciclo && visibleT(t));
    periodicas = pendientes().filter((t) => t.repite && !t.ciclo && visibleT(t));
    vencidas = pendientes().filter((t) => t.vence && t.vence < hoy && visibleT(t));
    tareas.filter((t) => t.vence && visibleT(t)).forEach((t) => {
      const venc = t.estado !== 'hecha' && t.vence < hoy;
      poner(t.vence, { k: 'tarea', ord: 4 - (t.prioridad || 0) * 0.1, t, color: colorQuien(t), txt: t.titulo, sig: sigQuien(t), hecha: t.estado === 'hecha', venc,
        tip: `${t.titulo} · ${nombreQuien(t)} · ${AREAS[t.area] || ''}${t.repite ? ' · ' + repTexto(t) : ''}` });
    });
    if (activo('rep')) {
      pendientes().filter((t) => t.repite && t.vence && visibleT(t)).forEach((t) => {
        let f = t.vence; const max = { diaria: 10, semanal: 12, mensual: 4, anual: 1 }[t.repite] || 4;
        for (let i = 0; i < max; i++) {
          f = sigDe(t, f); if (!f) break;
          if (t.repite_hasta && f > t.repite_hasta) break;
          poner(f, { k: 'fantasma', ord: 6, t, color: colorQuien(t), txt: t.titulo, sig: sigQuien(t), tip: `Próxima repetición de «${t.titulo}» (${REP_TXT[t.repite]}). Se crea al marcar la anterior como hecha.` });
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
        const base = t.vence && t.vence > hoy ? t.vence : hoy; const sig = sigDe(t, t.repite === 'fechas' ? (t.vence || hoy) : base);
        if (!sig || (t.repite_hasta && sig > t.repite_hasta)) toast('Hecha. Era la última repetición.');
        else { const n = await api.ins('ac_tareas', { titulo: t.titulo, notas: t.notas, items: (t.items || []).map((i) => ({ ...i, ok: false })), vence: sig, repite_hasta: t.repite_hasta || null, repite_sin_meses: t.repite_sin_meses || [],
          prioridad: t.prioridad, etiqueta: t.etiqueta, asignados: asigs(t), asignado_a: asigs(t)[0] || null, responsable: t.responsable, area: t.area, repite: t.repite, origen: t.origen, repite_cada: t.repite_cada || 1, repite_fechas: t.repite_fechas || [], categoria: t.categoria || null }); tareas.push(n); tarPor.set(n.id, n); toast('Hecha. Se ha creado la siguiente repetición.'); }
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
  const elegir = (sel) => { S.sel = sel; if (sel?.fecha) S.dia = sel.fecha; S.tareaEn = null; pintar(); setTimeout(() => cuerpo.querySelector('.ac-ag-det')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30); };

  // ---- piezas ----
  const av1 = (id) => { const u = uPor.get(id); return h('span', { class: 'ac-ag-av', style: `background:${colorDe(u?.nombre || '?')}`, title: u?.nombre || '' }, u ? siglasDe(u) : '?'); };
  const av = (t) => (asigs(t).length > 1 ? h('span', { class: 'ac-ag-avs', title: nombreQuien(t) }, asigs(t).slice(0, 3).map(av1), asigs(t).length > 3 ? h('span', { class: 'ac-ag-av mas' }, `+${asigs(t).length - 3}`) : null)
    : h('span', { class: 'ac-ag-av', style: `background:${colorQuien(t)}`, title: nombreQuien(t) }, asigs(t).length ? siglasDe(uPor.get(asigs(t)[0])) : t.responsable ? iniciales(t.responsable) : '?'));
  const tarjeta = (it) => {
    const sel = (it.t && S.ficha === it.t.id) || (S.sel && ((it.k === 'reu' && S.sel.k === 'reu' && S.sel.tipo === it.tipo && S.sel.fecha === it.fecha)));
    const el = h('button', { type: 'button', class: `ac-ag-it ${it.k}${it.hecha ? ' hecha' : ''}${it.venc ? ' venc' : ''}${sel ? ' sel' : ''}`, style: `--c:${it.color}`, title: it.tip || it.txt,
      draggable: it.k === 'tarea' && puede(it.t) && !it.hecha ? 'true' : null, onclick: (e) => { e.stopPropagation(); if (it.t) abrirFicha(it.t.id); else if (it.k === 'reu') elegir({ k: 'reu', tipo: it.tipo, fecha: it.fecha, id: it.id }); } },
      it.k === 'reu' ? h('span', { class: 'ac-ag-ico' }, it.ico) : it.k === 'fantasma' || it.t?.repite ? h('span', { class: 'ac-ag-rep' }, '↻') : it.venc ? h('span', { class: 'ac-ag-rep venc' }, '!') : null,
      h('span', { class: 'ac-ag-tx' }, it.txt),
      it.k === 'reu' && it.n ? h('span', { class: 'ac-ag-n2' }, String(it.n)) : null,
      it.t?.origen === 'remesa_revision' && cambiosRem && it.k === 'tarea' && !it.hecha ? h('span', { class: 'ac-ag-n2', style: '--c:#b45309', title: `${pendRem.length} cambios del mes por hacer en Remesas` }, String(pendRem.length)) : null,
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
  const claveP = new Map(); tareas.forEach((t) => quienes(t).forEach((k) => claveP.set(k, k.startsWith('p:r:') ? t.responsable : k === 'p:' ? 'Sin asignar' : nombreUno(k.slice(2)))));
  personas.filter((u) => veTodo || veDe.has(u.id)).forEach((u) => claveP.set('p:' + u.id, u.nombre || u.email));
  const ponerP = (lista) => { S.verP = lista; guardaS(); pintar(); };
  // filtros: 1.ª línea personas, 2.ª línea categorías
  const capas = () => h('div', { class: 'ac-ag-filtros' }, h('div', { class: 'ac-ag-capas' },
    h('span', { class: 'ac-ag-capa-t' }, 'Personas'),
    h('button', { type: 'button', class: 'btn small', title: 'Ver solo mis tareas', onclick: () => ponerP(['p:' + yo.id]) }, '👤 Solo yo'),
    claveP.size > 1 ? h('button', { type: 'button', class: 'btn small', title: 'Ver las tareas de todas las personas que puedo ver', onclick: () => ponerP([...claveP.keys()]) }, '👥 Todos') : null,
    // grupos de trabajo: pulsar uno enseña solo las tareas de sus personas
    grupos.length ? h('span', { class: 'ac-ag-sep' }) : null,
    grupos.slice().sort((a, b) => (a.orden || 0) - (b.orden || 0)).map((g) => { const ks = g.miembros.map((x) => 'p:' + x).filter((k) => claveP.has(k));
      const on = ks.length && ks.length === (S.verP || []).length && ks.every((k) => S.verP.includes(k));
      return h('button', { type: 'button', class: 'ac-ag-capa ac-ag-gcapa' + (on ? ' on' : ''), 'aria-pressed': String(!!on), disabled: !ks.length, title: ks.length ? `Ver solo las tareas de ${g.nombre}: ${g.miembros.map(nombreUno).join(', ')}` : `${g.nombre}: no puedes ver las tareas de sus personas`,
        onclick: () => ponerP(on ? ['p:' + yo.id] : ks) }, h('span', { class: 'ac-ag-ico' }, '👥'), g.nombre); }),
    veTodo && editor ? h('button', { type: 'button', class: 'btn small ghost', title: 'Crear o cambiar grupos de trabajo', onclick: () => nuevo('grupos') }, grupos.length ? '⚙' : '👥 Grupos') : null,
    h('span', { class: 'ac-ag-sep' }),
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
      h('input', { type: 'search', class: 'ac-ag-busca', placeholder: '🔎 Buscar tareas y temas (también hechas)', 'aria-label': 'Buscar tareas y temas', value: S.q,
        oninput: (e) => { const pos = e.target.selectionStart; S.q = e.target.value; pintar(); const n = cuerpo.querySelector('.ac-ag-busca'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch { /* */ } } } }),
      h('span', { class: 'sp' }),
      editor ? h('button', { class: 'btn small primary', type: 'button', onclick: () => nuevo('tarea') }, '＋ Nueva tarea') : null,
      puedeReunion ? h('button', { class: 'btn small', type: 'button', onclick: () => nuevo('reu') }, '🤝 ＋ Reunión') : null,
      puedeFormacion ? h('button', { class: 'btn small', type: 'button', title: 'Se guarda también en el Calendario', onclick: () => formularioEvento({ curso, tipo0: 'formacion', f0: S.dia || hoy, alGuardar: () => { api.invalidar(); refrescar(); } }) }, '🎓 ＋ Formación') : null);
  };
  // ---- altas en el panel lateral ----
  const nuevo = (k, fecha) => { S.crear = { k, fecha: fecha ?? (S.dia || hoy) }; S.ficha = null; S.fichaEv = null; pintar(); };
  const cabLat = (ico, titulo, color) => h('div', { class: 'ac-ag-dh' }, h('div', { style: 'flex:1' }, h('small', { class: 'muted' }, ico), h('div', { class: 'ac-ag-evt' }, titulo)),
    h('button', { class: 'ac-x', type: 'button', title: 'Cerrar (Esc)', 'aria-label': 'Cerrar', onclick: () => { S.crear = null; pintar(); } }, '✕'));
  function crearTarea(c) {
    const campo = (et, el) => h('label', { class: 'ac-ag-fc' }, h('small', {}, et), el);
    const tit = h('textarea', { rows: 2, class: 'ac-ag-dt', placeholder: 'Qué hay que hacer…', 'aria-label': 'Título' });
    let quien = paraActivos();
    const fec = h('input', { type: 'date', value: c.fecha === 'sin' ? '' : c.fecha || '', 'aria-label': 'Fecha (vacía = tarea general)' });
    const are = h('select', { 'aria-label': 'Área' }, areasPropias.map((a) => h('option', { value: a }, `${AREA_ICO[a]} ${AREAS[a]}`)));
    const pri = h('select', { 'aria-label': 'Prioridad' }, [['0', 'Normal'], ['1', 'Importante'], ['2', 'Urgente']].map(([v, l]) => h('option', { value: v }, l)));
    const rep = h('select', { 'aria-label': 'Repetición' }, [['', 'No'], ...Object.entries(REP_TXT).map(([k, l]) => [k, l[0].toUpperCase() + l.slice(1)])].map(([v, l]) => h('option', { value: v }, l)));
    const fin = h('input', { type: 'date', 'aria-label': 'Repetir hasta (opcional)' });
    const cada = h('input', { type: 'number', min: '1', max: '365', value: '1', 'aria-label': 'Cada cuántos', title: 'Cada cuántos días, semanas, meses o años' });
    const cat = h('input', { type: 'text', list: 'ag-cats-n', placeholder: 'Sin categoría', 'aria-label': 'Categoría' });
    const nota = h('textarea', { rows: 3, placeholder: 'Notas (opcional)', 'aria-label': 'Notas' });
    async function crear() {
      if (!tit.value.trim()) { tit.focus(); return; }
      if (!quien.length) { toast('Elige para quién es la tarea.', 'error'); return; }
      try {
        const n = await api.ins('ac_tareas', { titulo: tit.value.trim(), area: are.value, vence: fec.value || null, prioridad: Number(pri.value), repite: rep.value || null, repite_hasta: rep.value && fin.value ? fin.value : null, repite_cada: Math.min(365, Math.max(1, Number(cada.value) || 1)), repite_fechas: rep.value === 'fechas' && fec.value ? [fec.value] : [], categoria: cat.value.trim() || null, ...parcheAsig(quien), notas: nota.value.trim() || null });
        tareas.push(n); tarPor.set(n.id, n); S.crear = null; S.ficha = n.id; toast('Tarea creada'); pintar();
      } catch (ex) { err(ex); }
    }
    tit.setAttribute('enterkeyhint', 'done'); tit.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); crear(); } });
    setTimeout(() => tit.focus(), 0);
    return h('aside', { class: 'ac-ag-ficha', role: 'dialog', 'aria-label': 'Nueva tarea', style: '--c:#3b82f6' }, cabLat('📌 Nueva tarea', 'Nueva tarea'), tit,
      h('div', { class: 'ac-ag-df' },
        campo('Para quién', selPersonas(quien, (ids) => { quien = ids; }, false, 'Para quién')),
        campo('Fecha', fec), campo('Área', are), campo('Prioridad', pri), campo('Se repite', rep), campo('Cada', cada), campo('Hasta', fin), campo('Categoría', h('span', {}, cat, h('datalist', { id: 'ag-cats-n' }, categorias().map((c) => h('option', { value: c })))))),
      h('small', { class: 'muted' }, '«En fechas concretas»: pon aquí la primera y añade las demás en la ficha que se abre al crearla.'),
      nota, h('small', { class: 'muted' }, 'Sin fecha = tarea general (va a «Tareas generales»). Asignar es libre: puedes ponerla a una o varias personas, o a un grupo.'),
      h('div', { class: 'ac-ag-fpie' }, h('button', { class: 'btn', type: 'button', onclick: () => { S.crear = null; pintar(); } }, 'Cancelar'), h('button', { class: 'btn primary', type: 'button', onclick: crear }, 'Crear tarea')));
  }
  // grupos para asignar tareas (los crea Administración / Dirección)
  function panelGrupos() {
    const nuevoG = h('input', { type: 'text', placeholder: 'Nombre del grupo nuevo… (Enter)', 'aria-label': 'Nombre del grupo nuevo' });
    nuevoG.setAttribute('enterkeyhint', 'done'); nuevoG.addEventListener('keydown', async (e) => { if (e.key !== 'Enter' || !nuevoG.value.trim()) return; try { grupos.push(await api.ins('ac_tareas_grupos', { nombre: nuevoG.value.trim(), miembros: [], orden: grupos.length + 1 })); pintar(); } catch (ex) { err(ex); } });
    const guardarG = async (g, parche) => { try { Object.assign(g, await api.upd('ac_tareas_grupos', g.id, parche)); } catch (ex) { err(ex); } pintar(); };
    setTimeout(() => nuevoG.focus(), 0);
    return h('aside', { class: 'ac-ag-ficha', role: 'dialog', 'aria-label': 'Grupos para asignar tareas', style: '--c:#475569' }, cabLat('👥 Grupos', 'Grupos para asignar tareas'),
      h('small', { class: 'muted' }, 'Al asignar una tarea, elegir un grupo pone a todas sus personas. Pulsa en una persona para meterla o sacarla del grupo.'),
      grupos.map((g) => h('div', { class: 'ac-ag-grp' },
        h('div', { class: 'ac-ag-tl' }, h('input', { type: 'text', value: g.nombre, 'aria-label': 'Nombre del grupo', onchange: (e) => { if (e.target.value.trim()) guardarG(g, { nombre: e.target.value.trim() }); } }),
          h('button', { class: 'ac-x', type: 'button', title: 'Borrar grupo', 'aria-label': `Borrar el grupo ${g.nombre}`, onclick: async () => { if (!(await confirmar({ titulo: 'Borrar grupo', texto: `Se borrará el grupo «${g.nombre}». Las tareas ya asignadas no cambian.`, ok: 'Borrar', peligro: true }))) return; try { await api.del('ac_tareas_grupos', g.id); grupos.splice(grupos.indexOf(g), 1); pintar(); } catch (ex) { err(ex); } } }, '✕')),
        h('div', { class: 'ac-ag-gm' }, personas.filter((u) => u.activo !== false).map((u) => { const dentro = g.miembros.includes(u.id);
          return h('button', { type: 'button', class: 'ac-ag-gp' + (dentro ? ' on' : ''), 'aria-pressed': String(dentro), title: u.nombre, onclick: () => guardarG(g, { miembros: dentro ? g.miembros.filter((x) => x !== u.id) : [...g.miembros, u.id] }) }, av1(u.id), ' ', String(u.nombre || u.email).split(' ')[0]); })))),
      nuevoG);
  }
  function crearReu(c) {
    const ti = h('input', { type: 'text', placeholder: 'Reunión con… / de qué es', 'aria-label': 'Título de la reunión' });
    const fe = h('input', { type: 'date', value: c.fecha || hoy, 'aria-label': 'Fecha de la reunión' });
    // temas a tratar en forma de lista: una fila por tema; Enter crea la siguiente
    const tms = h('div', { class: 'ac-ag-tlist' });
    const filaTema = (valor = '') => {
      const i = h('input', { type: 'text', value: valor, placeholder: 'Tema a tratar…', 'aria-label': 'Tema a tratar' });
      const f = h('div', { class: 'ac-ag-tli' }, h('span', { class: 'ac-ag-tbul' }, '•'), i,
        h('button', { class: 'ac-x', type: 'button', title: 'Quitar este tema', 'aria-label': 'Quitar este tema', onclick: () => { f.remove(); if (!tms.children.length) filaTema(); } }, '✕'));
      i.setAttribute('enterkeyhint', 'enter'); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (i.value.trim()) { const sig = f.nextElementSibling?.querySelector('input'); if (sig) sig.focus(); else filaTema().focus(); } } });
      tms.append(f); return i;
    };
    filaTema();
    const crear = async () => {
      if (!ti.value.trim() || !fe.value) { ti.focus(); return; }
      try {
        const r0 = await api.ins('ac_reuniones', { tipo: 'otra', titulo: ti.value.trim(), fecha: fe.value }); reuniones.push(r0);
        const lineas = [...tms.querySelectorAll('input')].map((x) => x.value.trim()).filter(Boolean);
        for (const [i, texto] of lineas.entries()) temas.push(await api.ins('ac_reunion_temas', { reunion_id: r0.id, texto, orden: i + 1 }));
        S.crear = null; S.ref = fe.value; elegir({ k: 'reu', tipo: 'otra', fecha: r0.fecha, id: r0.id });
      } catch (ex) { err(ex); }
    };
    ti.setAttribute('enterkeyhint', 'done'); ti.addEventListener('keydown', (e) => { if (e.key === 'Enter') crear(); });
    setTimeout(() => ti.focus(), 0);
    return h('aside', { class: 'ac-ag-ficha', role: 'dialog', 'aria-label': 'Nueva reunión', style: `--c:${REU.otra.c}` }, cabLat('🤝 Nueva reunión', 'Nueva reunión'),
      h('label', { class: 'ac-ag-fc' }, h('small', {}, 'Título'), ti), h('label', { class: 'ac-ag-fc' }, h('small', {}, 'Fecha'), fe),
      h('div', { class: 'ac-ag-fc' }, h('small', {}, 'Temas a tratar'), tms, h('button', { class: 'btn small ghost', type: 'button', style: 'align-self:flex-start', onclick: () => filaTema().focus() }, '＋ Añadir tema')),
      h('small', { class: 'muted' }, 'Coordinación (lunes) y Profesoras (martes) ya salen solas. Al crearla se abre debajo del calendario para apuntar los temas.'),
      h('div', { class: 'ac-ag-fpie' }, h('button', { class: 'btn', type: 'button', onclick: () => { S.crear = null; pintar(); } }, 'Cancelar'), h('button', { class: 'btn primary', type: 'button', onclick: crear }, 'Crear reunión')));
  }

  // ---- vistas del calendario ----
  const nuevoEn = (f) => (editor ? h('button', { class: 'ac-cum-mas', type: 'button', title: `Añadir una tarea el ${corto(f)}`, 'aria-label': `Añadir una tarea el ${corto(f)}`, onclick: (e) => { e.stopPropagation(); nuevo('tarea', f); } }, '＋') : null);
  // clic en un día: se abre debajo del calendario (igual en mes y en semana)
  // modo pirámide: el día queda abierto y, debajo, la reunión que se pinche (las tareas se abren en el panel lateral)
  const dia = (f) => { S.dia = S.dia === f ? null : f; if (S.sel && S.sel.fecha !== S.dia) S.sel = null; S.tareaEn = null; pintar(); if (S.dia) setTimeout(() => cuerpo.querySelector('.ac-ag-diap')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30); };
  const esDiaSel = (f) => S.dia === f;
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
  function vBuscar() {
    const q = normalizarTxt(S.q); const caja = h('div', { class: 'ac-ag-lista ac-ag-res' });
    const ts = tareas.filter((t) => normalizarTxt(`${t.titulo} ${t.notas || ''} ${t.etiqueta || ''}`).includes(q) && activo('a:' + (t.area || 'aca')))
      .sort((a, b) => (a.estado === 'hecha') - (b.estado === 'hecha') || String(b.vence || b.created_at).localeCompare(String(a.vence || a.created_at)));
    const tms = temas.filter((t) => normalizarTxt(`${t.texto} ${t.notas || ''}`).includes(q));
    caja.append(h('h4', {}, `🔎 «${S.q}»: ${ts.length} tarea${ts.length === 1 ? '' : 's'} y ${tms.length} tema${tms.length === 1 ? '' : 's'} de reunión`, h('button', { class: 'btn small', type: 'button', style: 'margin-left:8px', onclick: () => { S.q = ''; pintar(); } }, 'Quitar búsqueda')));
    ts.slice(0, 200).forEach((t) => caja.append(h('div', { class: 'ac-ag-fila' }, tarjeta({ k: 'tarea', t, color: colorQuien(t), txt: t.titulo, sig: 1, hecha: t.estado === 'hecha', venc: t.estado !== 'hecha' && t.vence && t.vence < hoy }),
      h('span', { class: 'ac-ag-meta' }, `${t.estado === 'hecha' ? '✅ hecha' + (t.hecha_at ? ' el ' + corto(String(t.hecha_at).slice(0, 10)) : '') : t.vence ? '📅 ' + corto(t.vence) : '📥 general'} · ${nombreQuien(t)} · ${AREAS[t.area] || ''}`))));
    if (ts.length > 200) caja.append(h('p', { class: 'small muted' }, `Y ${ts.length - 200} más: afina la búsqueda.`));
    tms.slice(0, 60).forEach((t) => { const r0 = reuniones.find((x) => x.id === t.reunion_id); if (!r0) return;
      caja.append(h('div', { class: 'ac-ag-fila' }, tarjeta({ k: 'reu', color: REU[r0.tipo]?.c || '#888', ico: REU[r0.tipo]?.ico || '🤝', txt: t.texto, tipo: r0.tipo, fecha: r0.fecha, id: r0.tipo === 'otra' ? r0.id : undefined }),
        h('span', { class: 'ac-ag-meta' }, `${r0.tipo === 'otra' ? r0.titulo || 'Reunión' : 'Reunión ' + REU[r0.tipo].n} · ${corto(r0.fecha)}${t.tratado ? ' · tratado' : ''}`))); });
    if (!ts.length && !tms.length) caja.append(h('p', { class: 'muted' }, 'No hay nada con ese texto.'));
    return caja;
  }
  function vLista() {
    const caja = h('div', { class: 'ac-ag-lista' }); let hay = false;
    if (vencidas.length) { hay = true; caja.append(h('h4', { class: 'venc' }, '⚠️ Vencidas'), ...vencidas.slice().sort((a, b) => a.vence.localeCompare(b.vence)).map((t) => h('div', { class: 'ac-ag-fila' }, tarjeta({ k: 'tarea', t, color: colorQuien(t), txt: t.titulo, sig: 1, venc: true }), h('span', { class: 'ac-ag-meta' }, corto(t.vence))))); }
    for (let i = 0; i < 30; i++) {
      const f = suma(hoy, i); const its = itemsDe(f).filter((x) => !x.venc); const ms = marcasDe(f); if (!its.length && !ms.length) continue; hay = true;
      caja.append(h('h4', { class: f === hoy ? 'hoy' : '' }, `${f === hoy ? '📍 Hoy · ' : ''}${largo(f)}`, ms.length ? h('span', { class: 'ac-ag-marcas' }, ms.map(pildora)) : null), ...its.map((x) => h('div', { class: 'ac-ag-fila' }, tarjeta(x))));
    }
    if (!hay) caja.append(h('p', { class: 'muted' }, 'Nada en los próximos 30 días con las capas activas.'));
    if (activo('hechas')) {
      const hechas = tareas.filter((t) => t.estado === 'hecha' && visibleT(t)).sort((a, b) => String(b.hecha_at || '').localeCompare(String(a.hecha_at || ''))).slice(0, 50);
      caja.append(h('h4', {}, `✅ Hechas recientemente (${hechas.length}${hechas.length === 50 ? ', las últimas 50; usa el buscador para las demás' : ''})`),
        ...hechas.map((t) => h('div', { class: 'ac-ag-fila' }, tarjeta({ k: 'tarea', t, color: colorQuien(t), txt: t.titulo, sig: 1, hecha: true }), h('span', { class: 'ac-ag-meta' }, `${t.hecha_at ? corto(String(t.hecha_at).slice(0, 10)) : ''} · ${nombreQuien(t)}`))));
    }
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
  // orden de los listados: el manual (arrastrando) manda; luego prioridad y título
  const ordenLista = (a, b) => ((a.orden ?? 1e12) - (b.orden ?? 1e12)) || (b.prioridad || 0) - (a.prioridad || 0) || a.titulo.localeCompare(b.titulo, 'es');
  async function reordenar(lista, idMovida, idDestino) {
    const l = lista.slice().sort(ordenLista); const m = l.find((x) => x.id === idMovida); const d = l.find((x) => x.id === idDestino);
    if (!m || !d || m === d) return;
    if (!(await confirmar({ titulo: 'Cambiar el orden', texto: `«${m.titulo}» pasará delante de «${d.titulo}».`, ok: 'Mover' }))) return;
    const sinM = l.filter((x) => x !== m); sinM.splice(sinM.indexOf(d), 0, m);
    try { for (const [k, x] of sinM.entries()) { const o = (k + 1) * 10; if (x.orden !== o) Object.assign(x, await api.upd('ac_tareas', x.id, { orden: o })); } } catch (ex) { err(ex); }
    pintar();
  }
  function fila(t, lista, opts = {}) {
    const f = h('div', { class: 'ac-ag-li' + (S.ficha === t.id ? ' sel' : '') + (t.estado === 'hecha' ? ' hecha' : ''), draggable: puede(t) ? 'true' : null, style: `--c:${colorQuien(t)}` },
      opts.ordenar && puede(t) ? h('span', { class: 'ac-ag-asa', title: 'Arrastra para ordenar (o a un día del calendario para darle fecha)' }, '⠿') : null,
      h('input', { type: 'checkbox', class: 'ac-cb', checked: t.estado === 'hecha', disabled: !puede(t), 'aria-label': t.estado === 'hecha' ? 'Volver a pendiente' : 'Marcar como hecha', onchange: (e) => estadoT(t, e.target.checked ? 'hecha' : 'pend') }),
      h('button', { type: 'button', class: 'ac-ag-lt', title: t.titulo, onclick: () => abrirFicha(t.id) }, t.prioridad ? h('b', { class: 'ac-ag-prio' }, t.prioridad > 1 ? '!!' : '!') : null, t.titulo),
      t.repite ? h('small', { class: 'muted ac-ag-rtx' }, `↻ ${repTexto(t)}${t.repite_hasta ? ' hasta ' + corto(t.repite_hasta) : ''}${t.vence ? ' · próxima ' + corto(t.vence) : ''}`) : null,
      catInput(t, !puede(t), true),
      h('small', { class: 'ac-ag-ar', title: AREAS[t.area] }, AREA_ICO[t.area] || ''),
      selPersonas(asigs(t), (ids) => guardarT(t, parcheAsig(ids)), !puede(t), 'Para quién'));
    f.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', 'tarea:' + t.id));
    if (opts.ordenar) {
      f.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); f.classList.add('sobre-li'); });
      f.addEventListener('dragleave', () => f.classList.remove('sobre-li'));
      f.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); f.classList.remove('sobre-li'); const v = e.dataTransfer.getData('text/plain'); if (v.startsWith('tarea:')) reordenar(lista, v.slice(6), t.id); });
    }
    return f;
  }
  function listado(titulo, ico, lista, vacio, pie, opts = {}) {
    return h('section', { class: 'ac-ag-list' }, titulo ? h('h4', {}, `${ico} ${titulo}`, h('span', { class: 'ac-ag-n' }, String(lista.filter((x) => x.estado !== 'hecha').length))) : null,
      lista.length ? lista.slice().sort((a, b) => (a.estado === 'hecha') - (b.estado === 'hecha') || ordenLista(a, b)).map((t) => fila(t, lista, opts)) : h('p', { class: 'small muted' }, vacio), pie);
  }
  // periódicas y listas de cada curso (inicio, prematrículas, final): pestañas
  const CICLOS = [['periodicas', '🔁 Periódicas'], ['inicio', '🎒 Inicio de curso'], ['prematriculas', '📝 Prematrículas'], ['final', '🎓 Final de curso'], ['especiales', '⭐ Fechas especiales']];
  function bloqueCiclos() {
    const tab = CICLOS.some(([k]) => k === S.perTab) ? S.perTab : 'periodicas';
    const lista = tab === 'periodicas' ? periodicas : tareas.filter((t) => t.ciclo === tab && quienes(t).some(activo) && activo('a:' + (t.area || 'aca')));
    const hechas = lista.filter((t) => t.estado === 'hecha').length;
    const reiniciar = async () => {
      if (!(await confirmar({ titulo: 'Empezar de nuevo', texto: `Las ${hechas} tareas hechas de «${CICLOS.find(([k]) => k === tab)[1].replace(/^\S+\s+/, '')}» volverán a pendiente para el curso nuevo.`, ok: 'Empezar de nuevo' }))) return;
      try { for (const t of lista.filter((x) => x.estado === 'hecha')) Object.assign(t, await api.upd('ac_tareas', t.id, { estado: 'pend', comentarios: [...(t.comentarios || []), { sys: true, t: `${miNombre} la reinició para el curso nuevo`, at: ahora() }] })); toast('Lista lista para el curso nuevo'); } catch (ex) { err(ex); }
      pintar();
    };
    return h('section', { class: 'ac-ag-list' },
      h('div', { class: 'ac-ag-ptabs', role: 'tablist' }, CICLOS.map(([k, l]) => { const n = k === 'periodicas' ? periodicas.length : tareas.filter((t) => t.ciclo === k && t.estado !== 'hecha' && quienes(t).some(activo)).length;
        return h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === tab), class: 'ac-ag-ptab' + (k === tab ? ' on' : ''), onclick: () => { S.perTab = k; guardaS(); pintar(); } }, l, n ? h('span', { class: 'ac-ag-n' }, String(n)) : null); })),
      tab === 'periodicas' ? null : h('p', { class: 'small muted ac-ag-ciclo-ayuda' }, 'Lista que se repite cada curso. Márcalas al hacerlas; al empezar el curso siguiente, «Empezar de nuevo» las vuelve a dejar pendientes.',
        hechas && editor ? h('button', { class: 'btn small ghost', type: 'button', style: 'margin-left:6px', onclick: reiniciar }, `↺ Empezar de nuevo (${hechas})`) : null),
      listado(null, '', lista, tab === 'periodicas' ? 'Ninguna.' : 'Todavía no hay tareas en esta lista.', tab === 'periodicas' ? null : rapida(tab), { ordenar: tab !== 'periodicas' }));
  }
  function rapida(ciclo) {
    if (!editor) return null;
    const nombreC = ciclo ? CICLOS.find(([k]) => k === ciclo)[1].replace(/^\S+\s+/, '').toLowerCase() : '';
    const i = h('input', { type: 'text', class: 'ac-tarea-nueva', placeholder: ciclo ? `Nueva tarea de ${nombreC}…` : 'Nueva tarea general…', 'aria-label': ciclo ? `Nueva tarea de ${nombreC}` : 'Nueva tarea general' });
    let enviando = false;
    const anadir = async () => { if (!i.value.trim()) { i.focus(); return; } if (enviando) return; enviando = true; try { const n = await api.ins('ac_tareas', { titulo: i.value.trim(), area: areasPropias[0], ciclo: ciclo || null, orden: 1e9, ...parcheAsig(paraActivos()) }); tareas.push(n); tarPor.set(n.id, n); pintar(); setTimeout(() => cuerpo.querySelector(`input[aria-label="${i.getAttribute('aria-label')}"]`)?.focus(), 0); } catch (ex) { err(ex); } finally { enviando = false; } };
    i.setAttribute('enterkeyhint', 'done'); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); anadir(); } });
    return h('div', { class: 'ac-ag-punto-f' }, i, h('button', { class: 'btn small primary ac-ag-punto-b', type: 'button', title: 'Añadir', 'aria-label': ciclo ? 'Añadir a la lista' : 'Añadir tarea general', onclick: anadir }, '＋'));
  }

  // ---- detalle dentro de la Agenda: tarea o reunión ----
  // selector de VARIAS personas (tareas): grupos arriba, personas con casilla. Siempre al menos una.
  function selPersonas(ids, on, dis, etiqueta, vacio = false) {
    let sel = [...ids];
    const caja = h('span', { class: 'ac-ag-selp' });
    const boton = () => h('button', { type: 'button', class: 'ac-ag-selb', disabled: dis, title: `${etiqueta}: ${sel.map(nombreUno).join(', ') || 'nadie'}`, 'aria-label': `${etiqueta}: ${sel.map(nombreUno).join(', ') || 'nadie'}`, onclick: abrir },
      sel.length ? h('span', { class: 'ac-ag-avs' }, sel.slice(0, 4).map(av1), sel.length > 4 ? h('span', { class: 'ac-ag-av mas' }, `+${sel.length - 4}`) : null) : h('span', { class: 'ac-ag-av', style: 'background:#9aa3ad' }, '?'), h('span', { class: 'ac-ag-car' }, '▾'));
    const repinta = () => { caja.querySelector('.ac-ag-selb').replaceWith(boton()); };
    const cerrar = () => { caja.querySelector('.ac-ag-selm')?.remove(); document.removeEventListener('pointerdown', fuera, true); };
    const fuera = (e) => { if (!caja.contains(e.target)) cerrar(); };
    const poner = (nuevos) => {
      if (!nuevos.length && !vacio) { toast('Una tarea tiene que estar asignada a alguien.', 'error'); return false; }
      sel = nuevos; repinta(); on(sel); return true;
    };
    function menu() {
      const m = h('div', { class: 'ac-ag-selm', role: 'menu' });
      const pinta = () => clear(m,
        grupos.length ? h('small', { class: 'ac-ag-selt' }, 'Grupos') : null,
        grupos.map((g) => { const todos = g.miembros.length && g.miembros.every((x) => sel.includes(x));
          return h('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': String(todos), class: todos ? 'on' : '', title: g.miembros.map(nombreUno).join(', '),
            onclick: () => { if (poner(todos ? sel.filter((x) => !g.miembros.includes(x)) : [...new Set([...sel, ...g.miembros])])) pinta(); } }, h('span', { class: 'ac-ag-gico' }, '👥'), g.nombre, h('small', { class: 'muted' }, ` ${g.miembros.length}`)); }),
        h('small', { class: 'ac-ag-selt' }, 'Personas'),
        personas.filter((u) => u.activo !== false).map((u) => { const on1 = sel.includes(u.id);
          return h('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': String(on1), class: on1 ? 'on' : '',
            onclick: () => { if (poner(on1 ? sel.filter((x) => x !== u.id) : [...sel, u.id])) pinta(); } }, h('span', { class: 'ac-ag-chk' }, on1 ? '☑' : '☐'), av1(u.id), u.nombre || u.email); }),
        veTodo && editor ? h('button', { type: 'button', class: 'ac-ag-selg', onclick: () => { cerrar(); nuevo('grupos'); } }, '⚙ Crear o cambiar grupos…') : null);
      pinta(); return m;
    }
    function abrir(e) { e.stopPropagation(); if (caja.querySelector('.ac-ag-selm')) return cerrar(); caja.append(menu()); document.addEventListener('pointerdown', fuera, true); }
    caja.append(boton());
    return caja;
  }
  const selS = (ops, v, extra, on) => { const s = h('select', extra, ops.map(([k, l]) => h('option', { value: k, selected: k === v }, l))); s.addEventListener('change', () => on(s.value)); return s; };
  // vista previa cortita de los cambios pendientes en Remesas › Cambios del mes
  function vistaRemesas() {
    if (!cambiosRem) return h('p', { class: 'small muted' }, 'Los cambios se ven en Remesas › Cambios del mes.');
    const alPor = new Map((alumnosRem || []).map((a) => [a.id, a]));
    const porTipo = new Map(); pendRem.forEach((c) => porTipo.set(c.cambio, (porTipo.get(c.cambio) || 0) + 1));
    return h('div', { class: 'ac-ag-rem' },
      h('div', { class: 'ac-ag-remh' }, h('b', {}, `💶 Cambios por hacer: ${pendRem.length}`), h('a', { class: 'btn small', href: '#/ac_remesas' }, 'Abrir Remesas ›')),
      pendRem.length ? h('div', { class: 'ac-ag-gm' }, [...porTipo.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => h('span', { class: 'pill' }, `${k} · ${n}`))) : h('p', { class: 'small muted' }, '✅ No hay cambios pendientes.'),
      pendRem.slice(0, 6).map((c) => { const a = alPor.get(c.alumno_id); return h('div', { class: 'small ac-ag-reml' }, h('b', {}, c.cambio), ` · ${a ? `${a.nombre} ${a.apellidos || ''}`.trim() + (a.num ? ` (${a.num})` : '') : 'alumno'}${c.mes ? ' · ' + c.mes : ''}`); }),
      pendRem.length > 6 ? h('small', { class: 'muted' }, `y ${pendRem.length - 6} más…`) : null);
  }
  // categorías libres (además del área): se proponen las que ya existen
  const categorias = () => [...new Set(tareas.map((x) => x.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  function catInput(t, dis, compacto) {
    const id = 'ag-cats';
    const i = h('input', { type: 'text', class: compacto ? 'ac-ag-cat-in' : '', value: t.categoria || '', placeholder: compacto ? 'Categoría…' : 'Sin categoría', list: id, disabled: dis, 'aria-label': 'Categoría',
      onchange: (e) => guardarT(t, { categoria: e.target.value.trim() || null }) });
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); });
    return h('span', { class: 'ac-ag-catw' }, i);
  }
  // repetición en fechas concretas, puestas a mano
  function fechasAMano(t, dis) {
    const lista = (t.repite_fechas || []).slice().sort();
    const guardar = (l) => { const u = [...new Set(l)].sort(); guardarT(t, { repite_fechas: u, vence: t.vence && u.includes(t.vence) ? t.vence : (u.find((x) => x >= hoy) || u.at(-1) || null) }); };
    const nueva = h('input', { type: 'date', disabled: dis, 'aria-label': 'Añadir fecha' });
    nueva.addEventListener('change', () => { if (nueva.value) guardar([...lista, nueva.value]); });
    return h('div', { class: 'ac-ag-fc' }, h('small', {}, 'Fechas en las que toca'),
      h('div', { class: 'ac-ag-gm' }, lista.map((d) => h('span', { class: 'ac-ag-gp on' + (d < hoy ? ' pas' : '') }, corto(d) + ' ' + aD(d).getFullYear(),
        dis ? null : h('button', { class: 'ac-x', type: 'button', title: 'Quitar fecha', 'aria-label': `Quitar ${d}`, onclick: () => guardar(lista.filter((x) => x !== d)) }, '✕'))), nueva),
      h('small', { class: 'muted' }, 'La tarea sale en cada fecha; al marcarla hecha pasa a la siguiente.'));
  }
  function detTarea(t) {
    const dis = !puede(t); const items = Array.isArray(t.items) ? t.items : (t.items = []);
    const com = h('input', { type: 'text', placeholder: 'Añadir un comentario de seguimiento… (Enter)', 'aria-label': 'Comentario', disabled: dis });
    com.setAttribute('enterkeyhint', 'done'); com.addEventListener('keydown', (e) => { if (e.key === 'Enter' && com.value.trim()) guardarT(t, { comentarios: [...(t.comentarios || []), { by: yo.id, n: miNombre, t: com.value.trim(), at: ahora() }] }); });
    const nuevoIt = h('input', { type: 'text', placeholder: '+ Elemento de la lista (Enter)', disabled: dis, 'aria-label': 'Nuevo elemento' });
    nuevoIt.setAttribute('enterkeyhint', 'done'); nuevoIt.addEventListener('keydown', (e) => { if (e.key === 'Enter' && nuevoIt.value.trim()) guardarT(t, { items: [...items, { t: nuevoIt.value.trim(), ok: false }] }); });
    const campo = (et, el) => h('label', { class: 'ac-ag-fc' }, h('small', {}, et), el);
    return h('aside', { class: 'ac-ag-ficha', role: 'dialog', 'aria-label': 'Ficha de la tarea', style: `--c:${colorQuien(t)}` },
      h('div', { class: 'ac-ag-dh' },
        h('textarea', { rows: 2, class: 'ac-ag-dt', disabled: dis, 'aria-label': 'Título', onchange: (e) => { if (e.target.value.trim()) guardarT(t, { titulo: e.target.value.trim() }); else e.target.value = t.titulo; } }, t.titulo),
        h('button', { class: 'ac-x', type: 'button', title: 'Cerrar (Esc)', 'aria-label': 'Cerrar', onclick: () => { S.ficha = null; pintar(); } }, '✕')),
      h('div', { class: 'ac-ag-df' },
        campo('Estado', selS([['pend', 'Pendiente'], ['curso', 'En curso'], ['hecha', 'Hecha']], t.estado, { disabled: dis, 'aria-label': 'Estado' }, (x) => estadoT(t, x))),
        campo('Para quién', h('span', { class: 'ac-ag-fresp' }, selPersonas(asigs(t), (ids) => guardarT(t, parcheAsig(ids)), dis, 'Para quién'), !asigs(t).length && t.responsable ? h('small', { class: 'muted' }, ` ${t.responsable}`) : null)),
        campo('Área', selS(areasPropias.concat(areasPropias.includes(t.area) ? [] : [t.area]).map((a) => [a, `${AREA_ICO[a]} ${AREAS[a]}`]), t.area, { disabled: dis, 'aria-label': 'Área' }, (x) => guardarT(t, { area: x }))),
        campo('Fecha', h('input', { type: 'date', value: t.vence || '', disabled: dis, 'aria-label': 'Fecha', onchange: (e) => guardarT(t, { vence: e.target.value || null }) })),
        campo('Prioridad', selS([['0', 'Normal'], ['1', 'Importante'], ['2', 'Urgente']], String(t.prioridad || 0), { disabled: dis, 'aria-label': 'Prioridad' }, (x) => guardarT(t, { prioridad: Number(x) }))),
        campo('Se repite', selS([['', 'No'], ...Object.entries(REP_TXT).map(([k, l]) => [k, l[0].toUpperCase() + l.slice(1)])], t.repite || '', { disabled: dis, 'aria-label': 'Repetición' }, (x) => guardarT(t, { repite: x || null, ...(x ? {} : { repite_hasta: null }) }))),
        t.repite && t.repite !== 'fechas' ? campo('Cada', h('span', { class: 'ac-ag-cada' }, h('input', { type: 'number', min: '1', max: '365', value: t.repite_cada || 1, disabled: dis, 'aria-label': 'Cada cuántos', onchange: (e) => guardarT(t, { repite_cada: Math.min(365, Math.max(1, Number(e.target.value) || 1)) }) }), ' ', REP_N[t.repite][(t.repite_cada || 1) > 1 ? 1 : 0])) : null,
        t.repite && t.repite !== 'fechas' ? campo('Hasta', h('input', { type: 'date', value: t.repite_hasta || '', disabled: dis, 'aria-label': 'Repetir hasta', onchange: (e) => guardarT(t, { repite_hasta: e.target.value || null }) })) : null,
        campo('Categoría', catInput(t, dis))),
      t.repite === 'fechas' ? fechasAMano(t, dis) : null,
      t.repite && !['anual', 'fechas'].includes(t.repite) ? h('div', { class: 'ac-ag-fc' }, h('small', {}, 'No toca en'), h('div', { class: 'ac-ag-meses' }, MES3.map((m, i) => { const fuera = (t.repite_sin_meses || []).includes(i + 1);
        return h('button', { type: 'button', class: 'ac-ag-mes1' + (fuera ? ' on' : ''), disabled: dis, 'aria-pressed': String(fuera), title: fuera ? `En ${m} no toca: pulsa para que sí` : `Pulsa si en ${m} no toca`,
          onclick: () => guardarT(t, { repite_sin_meses: fuera ? t.repite_sin_meses.filter((x) => x !== i + 1) : [...(t.repite_sin_meses || []), i + 1] }) }, m); }))) : null,
      t.origen === 'remesa_revision' ? vistaRemesas() : null,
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
    const todos = fila ? temasDe(fila.id) : [];
    // estructura del tipo de reunión: apartados (encabezados) y, dentro, los puntos fijos; los demás puntos son de cada reunión
    const ordenP = (a, b) => (a.orden || 0) - (b.orden || 0);
    const plan = plantilla.filter((p) => p.tipo === sel.tipo && p.activo !== false);
    const apartados = plan.filter((p) => p.es_apartado).sort(ordenP);
    const fijosDe = (apId) => plan.filter((p) => !p.es_apartado && (p.padre_id || null) === apId).sort(ordenP);
    const esFijoActivo = (t) => t.plantilla_id && plan.some((p) => p.id === t.plantilla_id && !p.es_apartado);
    const virtualDe = (p) => todos.find((t) => t.plantilla_id === p.id) || { id: 'v:' + p.id, virtual: true, plantilla_id: p.id, apartado_id: p.padre_id || null, texto: p.texto, tratado: false, asignados: [] };
    const apDe = (t) => (t.apartado_id && apartados.some((a) => a.id === t.apartado_id) ? t.apartado_id : null);
    const libresDe = (apId) => todos.filter((t) => apDe(t) === apId && !(esFijoActivo(t) && fijosDe(apId).some((p) => p.id === t.plantilla_id)));
    const puntosDe = (apId) => [...fijosDe(apId).map(virtualDe), ...libresDe(apId)];
    const prevIds = new Set(reuniones.filter((r) => r.tipo === sel.tipo && r.fecha < sel.fecha).map((r) => r.id));
    const atras = sel.tipo === 'otra' ? [] : temas.filter((t) => prevIds.has(t.reunion_id) && !t.tratado && !t.plantilla_id);
    async function guardarTema(t, parche, sinPintar) {
      try {
        if (t.virtual) { const r0 = await asegurarReunion(sel); const n = await api.ins('ac_reunion_temas', { reunion_id: r0.id, texto: t.texto, plantilla_id: t.plantilla_id, apartado_id: t.apartado_id || null, orden: 0, ...parche }); temas.push(n);
          if (S.notas.has(t.id)) S.notas.add(n.id); if (S.tareaEn === t.id) S.tareaEn = n.id; Object.assign(t, n, { virtual: false }); }
        else Object.assign(t, await api.upd('ac_reunion_temas', t.id, parche));
      } catch (ex) { err(ex); }
      if (!sinPintar) pintar();
    }
    // marcar / desmarcar un punto como fijo (dentro de su apartado) para las reuniones de este tipo
    async function fijar(t) {
      try {
        if (esFijoActivo(t)) {
          if (!(await confirmar({ titulo: 'Quitar de los puntos fijos', texto: `«${t.texto}» dejará de salir solo en las próximas reuniones de ${REU[sel.tipo].n}. En esta reunión se queda.`, ok: 'Quitar' }))) return;
          const p = plantilla.find((x) => x.id === t.plantilla_id); if (p) Object.assign(p, await api.upd('ac_reunion_plantilla', p.id, { activo: false }));
          if (!t.virtual) await guardarTema(t, { plantilla_id: null }, true);
        } else {
          const p = await api.ins('ac_reunion_plantilla', { tipo: sel.tipo, texto: t.texto, padre_id: apDe(t), orden: fijosDe(apDe(t)).length + 1 }); plantilla.push(p);
          await guardarTema(t, { plantilla_id: p.id }, true); toast('Será un punto fijo en todas las reuniones de ' + REU[sel.tipo].n);
        }
      } catch (ex) { err(ex); }
      pintar();
    }
    const evR = fila ? eventos.find((e) => e.reunion_id === fila.id) : null;
    async function alCalendario(si, chk) {
      try {
        if (si) { const r0 = await asegurarReunion(sel); eventos.push(await api.ins('ac_calendario_eventos', { curso_id: curso.id, tipo: 'evento', titulo: nombreR, fecha: sel.fecha, audiencia: 'equipo', en_tareas: false, reunion_id: r0.id })); toast('La reunión sale ahora en el Calendario'); }
        else if (evR) { await api.del('ac_calendario_eventos', evR.id); eventos.splice(eventos.indexOf(evR), 1); toast('Quitada del Calendario'); }
      } catch (ex) { chk.checked = !si; err(ex); }
    }
    const nombreR = sel.tipo === 'otra' ? (fila?.titulo || 'Reunión') : `Reunión ${REU[sel.tipo].n}`;
    // campo para añadir un punto a un apartado (o a «Otros temas»)
    const entrada = (ap) => {
      const i = h('input', { type: 'text', class: 'ac-ag-punto', placeholder: ap ? `Punto a tratar en ${ap.texto}…` : 'Añadir un tema a tratar…', disabled: !editor, 'aria-label': ap ? `Nuevo punto en ${ap.texto}` : 'Nuevo tema' });
      // en el móvil el teclado no siempre manda «Enter»: la tecla de acción dice «Hecho» (enterkeyhint) y hay botón ＋
      let enviando = false;
      const anadir = async () => {
        const texto = i.value.trim(); if (!texto) { i.focus(); return; } if (enviando) return; enviando = true;
        try { const r = await asegurarReunion(sel); temas.push(await api.ins('ac_reunion_temas', { reunion_id: r.id, texto, apartado_id: ap ? ap.id : null, orden: todos.length + 1 })); pintar();
          setTimeout(() => cuerpo.querySelector(`input[aria-label="${i.getAttribute('aria-label')}"]`)?.focus(), 0); } catch (ex) { err(ex); } finally { enviando = false; }
      };
      i.setAttribute('enterkeyhint', 'done'); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); anadir(); } });
      return h('div', { class: 'ac-ag-punto-f' }, i, editor ? h('button', { class: 'btn small primary ac-ag-punto-b', type: 'button', title: 'Añadir', 'aria-label': ap ? `Añadir punto en ${ap.texto}` : 'Añadir tema', onclick: anadir }, '＋') : null);
    };
    const asigT = (t) => (Array.isArray(t.asignados) && t.asignados.length ? t.asignados : t.asignado_a ? [t.asignado_a] : []);
    const tema = (t) => {
      const tar = t.tarea_id ? tarPor.get(t.tarea_id) : null;
      const fijo = esFijoActivo(t);
      const form = S.tareaEn === t.id ? (() => {
        const ti = h('input', { type: 'text', value: t.texto, 'aria-label': 'Título de la tarea' });
        let quienT = asigT(t).length ? asigT(t) : paraActivos();
        const q = selPersonas(quienT, (ids) => { quienT = ids; }, false, 'Para quién');
        const a = h('select', { 'aria-label': 'Área' }, areasPropias.map((k) => h('option', { value: k }, AREAS[k])));
        const f = h('input', { type: 'date', 'aria-label': 'Fecha' });
        return h('div', { class: 'ac-ag-tf' }, ti, q, a, f, h('button', { class: 'btn small primary', type: 'button', onclick: async () => {
          if (!ti.value.trim()) return;
          try { const n = await api.ins('ac_tareas', { titulo: ti.value.trim(), notas: t.notas || null, area: a.value, vence: f.value || null, ...parcheAsig(quienT), comentarios: [{ sys: true, t: `Creada desde la ${nombreR.toLowerCase()} del ${corto(sel.fecha)}`, at: ahora() }] });
            tareas.push(n); tarPor.set(n.id, n); await guardarTema(t, { tarea_id: n.id }, true); S.tareaEn = null; toast('Tarea creada y enlazada'); } catch (ex) { err(ex); } pintar(); } }, 'Crear tarea'),
          h('button', { class: 'btn small', type: 'button', onclick: () => { S.tareaEn = null; pintar(); } }, 'Cancelar'));
      })() : null;
      return h('div', { class: 'ac-ag-tema' + (t.tratado ? ' hecho' : '') + (fijo ? ' fijo' : '') },
        h('div', { class: 'ac-ag-tl' },
          h('input', { type: 'checkbox', class: 'ac-cb', checked: t.tratado, disabled: !editor, 'aria-label': 'Tratado', onchange: (e) => guardarTema(t, { tratado: e.target.checked }) }),
          h('input', { type: 'text', value: t.texto, disabled: !editor || !!t.virtual, 'aria-label': 'Tema', onchange: (e) => { if (e.target.value.trim()) guardarTema(t, { texto: e.target.value.trim() }); else e.target.value = t.texto; } }),
          selPersonas(asigT(t), (ids) => guardarTema(t, { asignados: ids, asignado_a: ids[0] || null }), !editor, 'Quién lo lleva', true),
          tar ? h('button', { type: 'button', class: 'ac-ag-lnk', title: 'Abrir la tarea enlazada aquí mismo', onclick: () => abrirFicha(tar.id) }, `${tar.estado === 'hecha' ? '✅' : '📌'} ${tar.titulo.slice(0, 40)}`)
            : editor ? h('button', { class: 'btn small', type: 'button', onclick: () => { S.tareaEn = t.id; pintar(); } }, '＋ Tarea') : null,
          editor && !t.notas && !S.notas.has(t.id) ? h('button', { class: 'btn small', type: 'button', title: 'Añadir seguimiento, notas o lo que se acordó', onclick: () => { S.notas.add(t.id); pintar(); setTimeout(() => cuerpo.querySelector(`textarea[data-tema="${t.id}"]`)?.focus(), 0); } }, '＋ Notas') : null,
          editor && sel.tipo !== 'otra' ? h('button', { class: 'ac-ag-pin' + (fijo ? ' on' : ''), type: 'button', title: fijo ? 'Punto fijo: sale en todas las reuniones. Pulsa para quitarlo.' : 'Marcar como punto fijo (saldrá en todas las reuniones de este tipo)', 'aria-label': fijo ? 'Quitar de puntos fijos' : 'Marcar como punto fijo', onclick: () => fijar(t) }, '📌') : null,
          editor && !t.virtual ? h('button', { class: 'ac-x', type: 'button', title: 'Quitar punto', 'aria-label': 'Quitar tema', onclick: async () => { if (!(await confirmar({ titulo: 'Quitar punto', texto: t.texto, ok: 'Quitar', peligro: true }))) return; try { await api.del('ac_reunion_temas', t.id); temas.splice(temas.indexOf(t), 1); pintar(); } catch (ex) { err(ex); } } }, '✕') : null),
        t.notas || S.notas.has(t.id) ? h('textarea', { rows: 2, class: 'ac-ag-tn', 'data-tema': t.id, placeholder: 'Seguimiento, notas, lo que se acordó…', disabled: !editor, 'aria-label': 'Notas del tema', onchange: (e) => guardarTema(t, { notas: e.target.value.trim() || null }) }, t.notas || '') : null, form);
    };
    const seccion = (ap) => { const ps = puntosDe(ap ? ap.id : null);
      return h('div', { class: 'ac-ag-apart' + (ap ? '' : ' otros') }, ap ? h('div', { class: 'ac-ag-apt' }, ap.texto, ps.length ? h('small', {}, ` ${ps.filter((x) => x.tratado).length}/${ps.length}`) : null) : apartados.length ? h('div', { class: 'ac-ag-apt otros' }, 'Otros temas') : null,
        ps.map(tema), ap || !apartados.length || editor ? entrada(ap) : null); };
    return h('div', { class: 'ac-ag-det', style: `--c:${sel.tipo === 'otra' ? REU.otra.c : REU[sel.tipo].c}` },
      h('div', { class: 'ac-ag-dh' }, h('b', { class: 'ac-ag-dt2' }, `${REU[sel.tipo].ico} ${nombreR} · ${largo(sel.fecha)}`),
        editor && sel.tipo !== 'otra' ? h('button', { class: 'btn small ghost', type: 'button', title: 'Apartados y puntos fijos de estas reuniones', onclick: () => nuevo('estructura', sel.tipo) }, '⚙ Estructura') : null,
        h('button', { class: 'btn small', type: 'button', onclick: () => { S.sel = null; pintar(); } }, 'Cerrar')),
      editor && curso ? h('label', { class: 'check small ac-ag-calg' }, h('input', { type: 'checkbox', checked: !!evR, onchange: (e) => alCalendario(e.target.checked, e.target) }), ' Mostrar esta reunión en el Calendario') : null,
      apartados.map(seccion), seccion(null),
      atras.length ? h('div', { class: 'ac-ag-atras' }, h('b', { class: 'small' }, `Sin tratar de reuniones anteriores (${atras.length})`), atras.map((t) => h('div', { class: 'ac-ag-tl' }, h('span', { class: 'ac-ag-tx' }, `${apartados.find((a) => a.id === t.apartado_id)?.texto ? apartados.find((a) => a.id === t.apartado_id).texto + ' · ' : ''}${t.texto}`),
        editor ? h('button', { class: 'btn small', type: 'button', onclick: async () => { try { const r = await asegurarReunion(sel); await guardarTema(t, { reunion_id: r.id }); } catch (ex) { err(ex); } } }, 'Traer aquí') : null))) : null);
  }
  // estructura de un tipo de reunión (apartados y puntos fijos): se puede cambiar, pero cada cambio pide confirmación
  function panelEstructura(tipo) {
    const ordenP = (a, b) => (a.orden || 0) - (b.orden || 0);
    const plan = plantilla.filter((p) => p.tipo === tipo && p.activo !== false);
    const aps = plan.filter((p) => p.es_apartado).sort(ordenP);
    const fijos = (apId) => plan.filter((p) => !p.es_apartado && (p.padre_id || null) === apId).sort(ordenP);
    const pide = (titulo, texto, ok = 'Cambiar') => confirmar({ titulo, texto: `${texto} Afecta a todas las reuniones de ${REU[tipo].n} a partir de ahora.`, ok });
    const upd = async (p, parche) => { try { Object.assign(p, await api.upd('ac_reunion_plantilla', p.id, parche)); } catch (ex) { err(ex); } pintar(); };
    async function mover(i, d) { const a = aps[i], b = aps[i + d]; if (!a || !b) return; if (!(await pide('Cambiar el orden', `«${a.texto}» pasará ${d < 0 ? 'antes' : 'después'} de «${b.texto}».`))) return;
      try { const oa = a.orden || i + 1, ob = b.orden || i + d + 1; Object.assign(a, await api.upd('ac_reunion_plantilla', a.id, { orden: ob === oa ? ob + d : ob })); Object.assign(b, await api.upd('ac_reunion_plantilla', b.id, { orden: oa })); } catch (ex) { err(ex); } pintar(); }
    const nuevoA = h('input', { type: 'text', placeholder: 'Nombre del apartado nuevo', 'aria-label': 'Apartado nuevo' });
    return h('aside', { class: 'ac-ag-ficha', role: 'dialog', 'aria-label': 'Estructura de la reunión', style: `--c:${REU[tipo].c}` }, cabLat(`${REU[tipo].ico} Reunión ${REU[tipo].n}`, 'Estructura'),
      h('small', { class: 'muted' }, 'Los apartados son los encabezados que salen en cada reunión; dentro van los puntos a tratar. Los puntos fijos (📌) salen siempre. Cada cambio pide confirmación.'),
      aps.map((a, i) => h('div', { class: 'ac-ag-grp' },
        h('div', { class: 'ac-ag-tl' },
          h('input', { type: 'text', value: a.texto, 'aria-label': 'Nombre del apartado', onchange: async (e) => { const v = e.target.value.trim(); if (!v || v === a.texto || !(await pide('Cambiar el nombre del apartado', `«${a.texto}» pasará a llamarse «${v}».`))) { e.target.value = a.texto; return; } upd(a, { texto: v }); } }),
          h('button', { class: 'ac-x', type: 'button', title: 'Subir', 'aria-label': `Subir ${a.texto}`, disabled: i === 0, onclick: () => mover(i, -1) }, '▲'),
          h('button', { class: 'ac-x', type: 'button', title: 'Bajar', 'aria-label': `Bajar ${a.texto}`, disabled: i === aps.length - 1, onclick: () => mover(i, 1) }, '▼'),
          h('button', { class: 'ac-x', type: 'button', title: 'Quitar apartado', 'aria-label': `Quitar ${a.texto}`, onclick: async () => { if (await pide('Quitar apartado', `El apartado «${a.texto}» dejará de salir. Lo ya escrito en reuniones pasadas se conserva.`, 'Quitar')) upd(a, { activo: false }); } }, '✕')),
        fijos(a.id).length ? h('div', { class: 'ac-ag-gm' }, fijos(a.id).map((p) => h('span', { class: 'ac-ag-gp on' }, '📌 ', p.texto, h('button', { class: 'ac-x', type: 'button', title: 'Quitar punto fijo', 'aria-label': `Quitar punto fijo ${p.texto}`, onclick: async () => { if (await pide('Quitar punto fijo', `«${p.texto}» dejará de salir solo.`, 'Quitar')) upd(p, { activo: false }); } }, '✕')))) : h('small', { class: 'muted' }, 'Sin puntos fijos: márcalos con 📌 dentro de la reunión.'))),
      h('div', { class: 'ac-ag-tl' }, nuevoA, h('button', { class: 'btn small', type: 'button', onclick: async () => { const v = nuevoA.value.trim(); if (!v || !(await pide('Añadir apartado', `Se añadirá el apartado «${v}».`, 'Añadir'))) return;
        try { plantilla.push(await api.ins('ac_reunion_plantilla', { tipo, texto: v, es_apartado: true, orden: (aps.at(-1)?.orden || aps.length) + 1 })); } catch (ex) { err(ex); } pintar(); } }, '＋ Añadir apartado')));
  }
  // ficha lateral de una formación o evento: asistencia, notas/aprendizajes y tareas que salen de ella
  function detEvento(ev) {
    const asig = asignados.filter((a) => a.evento_id === ev.id);
    const susTareas = tareas.filter((t) => t.evento_id === ev.id);
    const soyAsig = asig.some((a) => a.profile_id === yo.id);
    const escribe = (veTodo && editor) || puedeFormacion || soyAsig;
    const marcar = async (a, si) => { try { Object.assign(a, await api.upd('ac_evento_asignados', a.id, { asistio: si, marcado_at: si ? ahora() : null })); } catch (ex) { err(ex); } pintar(); };
    const nt = h('input', { type: 'text', placeholder: 'Tarea que sale de la formación… (Enter)', 'aria-label': 'Nueva tarea de la formación', disabled: !editor });
    let quienN = paraActivos();
    nt.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || !nt.value.trim()) return;
      try { const n = await api.ins('ac_tareas', { titulo: nt.value.trim(), area: 'aca', ...parcheAsig(quienN), evento_id: ev.id, comentarios: [{ sys: true, t: `Creada desde la formación «${ev.titulo}» (${corto(ev.fecha)})`, at: ahora() }] });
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
      susTareas.map((t) => h('div', { class: 'ac-ag-li', style: `--c:${colorQuien(t)}` },
        h('input', { type: 'checkbox', class: 'ac-cb', checked: t.estado === 'hecha', disabled: !puede(t), 'aria-label': 'Hecha', onchange: (e) => estadoT(t, e.target.checked ? 'hecha' : 'pend') }),
        h('button', { type: 'button', class: 'ac-ag-lt' + (t.estado === 'hecha' ? ' hecha' : ''), onclick: () => { S.fichaEv = null; abrirFicha(t.id); } }, t.titulo), av(t))),
      editor ? h('div', { class: 'ac-ag-tl' }, nt, selPersonas(quienN, (ids) => { quienN = ids; }, false, 'Para quién')) : null);
  }
  function ficha() {
    if (S.crear) return S.crear.k === 'reu' ? crearReu(S.crear) : S.crear.k === 'grupos' ? panelGrupos() : S.crear.k === 'estructura' ? panelEstructura(S.crear.fecha) : crearTarea(S.crear);
    if (S.fichaEv) { const ev = eventos.find((x) => x.id === S.fichaEv); if (ev) return detEvento(ev); S.fichaEv = null; }
    const t = S.ficha ? tarPor.get(S.ficha) : null; return t ? detTarea(t) : null;
  }
  // el día elegido, debajo del calendario, con el mismo formato que una reunión
  // tarea rápida de un día: escribir y Enter (para ti, sin abrir la ficha)
  function rapidaDia(f) {
    const i = h('input', { type: 'text', class: 'ac-ag-punto', placeholder: '＋ Tarea rápida para este día… (Enter)', 'aria-label': 'Tarea rápida del día', enterkeyhint: 'done' });
    i.addEventListener('keydown', async (e) => { if (e.key !== 'Enter' || !i.value.trim()) return; e.preventDefault();
      try { const n = await api.ins('ac_tareas', { titulo: i.value.trim(), vence: f, area: areasPropias[0], ...parcheAsig(paraActivos()) }); tareas.push(n); tarPor.set(n.id, n); pintar();
        setTimeout(() => cuerpo.querySelector('input[aria-label="Tarea rápida del día"]')?.focus(), 0); } catch (ex) { err(ex); } });
    return i;
  }
  function detDia(f) {
    const its = itemsDe(f); const ms = marcasDe(f);
    const meta = (x) => (x.t ? `${nombreQuien(x.t)} · ${AREAS[x.t.area] || ''}${x.t.prioridad ? (x.t.prioridad > 1 ? ' · 🔴 urgente' : ' · 🟠 importante') : ''}${x.k === 'fantasma' ? ' · próxima repetición' : ''}` : x.k === 'reu' ? 'Reunión · pulsa para ver los temas' : '');
    const caja = h('div', { class: 'ac-ag-det ac-ag-diap', style: '--c:var(--accent, #4f7cff)' },
      h('div', { class: 'ac-ag-dh' }, h('b', { class: 'ac-ag-dt2' }, `📅 ${largo(f)}${f === hoy ? ' · hoy' : ''}`),
        editor ? h('button', { class: 'btn small ghost', type: 'button', title: 'Tarea con todos los detalles (panel lateral)', onclick: () => nuevo('tarea', f) }, '＋ Con detalles') : null,
        h('button', { class: 'btn small', type: 'button', onclick: () => { S.dia = null; S.sel = null; pintar(); } }, 'Cerrar')),
      ms.length ? h('div', { class: 'ac-ag-marcas' }, [...linea1(ms), ...linea2(ms)].map(pildora)) : null,
      its.length ? its.map((x) => h('div', { class: 'ac-ag-fila' }, tarjeta(x), h('span', { class: 'ac-ag-meta' }, meta(x)))) : h('p', { class: 'small muted' }, 'Nada este día con los filtros activos.'),
      editor ? rapidaDia(f) : null);
    soltable(caja, f); return caja;
  }
  function detalle() {
    const reu = S.sel?.k === 'reu' ? detReunion(S.sel) : null;
    if (!S.dia && !reu) return null;
    return h('div', { class: 'ac-ag-piramide' }, S.dia ? detDia(S.dia) : null, reu);
  }

  const cuerpo = h('div', { class: 'ac-ag-cuerpo' });
  function pintar() {
    calcular();
    clear(cuerpo, ficha(), capas(), barra(), S.q.trim() ? vBuscar() : S.vista === 'mes' ? vMes() : S.vista === 'semana' ? vSemana() : vLista(), detalle(),
      h('div', { class: 'ac-ag-abajo' },
        listado('Tareas generales', '📥', sinFecha, 'Nada con estas capas.', rapida(), { ordenar: true }),
        bloqueCiclos()), tira(), h('datalist', { id: 'ag-cats' }, categorias().map((c) => h('option', { value: c }))));
  }
  if (!S.esc) { S.esc = true; document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (S.ficha || S.fichaEv || S.crear) && document.querySelector('.ac-ag-ficha') && !document.querySelector('.dialog, .drawer')) { S.ficha = null; S.fichaEv = null; S.crear = null; S.repintar?.(); } }); }
  S.repintar = pintar;
  clear(view, cabecera('Agenda', `${pendientes().length} tareas pendientes`, conmutador), cuerpo);
  pintar();
}
