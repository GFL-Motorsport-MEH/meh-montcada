// Stocks › Welcome Packs (28-dic-2026): control de los packs de material y de los libros de cada nivel.
// Talleres: Día 1 = lunes y martes (y la extraescolar de Elvira); Día 2 = miércoles, jueves y viernes (y Fedac). Un mismo pack de
// materiales sirve a un alumno de Día 1 y a otro de Día 2 (al segundo solo se le dan libros, L+M); quien viene los 2 días tiene su pack.
// Lo de cada alumno sale de sus grupos de este curso (matrícula real); lo guardado es el pack que tiene asignado (ac_wp_alumnos).
// Stock por nivel (ac_wp_movimientos): completos (materiales + libros), packs de materiales sueltos y libros (L+M).
// Comentarios y registro de cambios en ac_wp_registro (los cambios los apunta la base de datos sola).
import { h, clear, cargando, toast, confirmar, fmtFecha, hoyISO, normalizar } from '../ui.js';
import * as api from './api.js';
import { supabase } from '../db.js';
import { campo, txt, fecha, sel, drawer, cabecera, pill, guardarBoton, refrescar } from './kit.js';
import { leerV, guardarV } from '../vista.js';

const KIDS = ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5'];
const DIA_TXT = { dos: '2 días', d1: 'Día 1', d2: 'Día 2' };
const ART_TXT = { completo: 'Completo (materiales + libros)', materiales: 'Pack de materiales (sin libros)', libros: 'Libros (L+M)' };
const ART_CORTO = { completo: 'completos', materiales: 'materiales', libros: 'L+M' };
const TIPO_TXT = { stock_anterior: 'Stock anterior', pedido: 'Pedido a la franquicia', ajuste: 'Ajuste / recuento', devolucion: 'Devolución' };
// Día de taller de las extraescolares (Excel de WP: Elvira = Día 1, Fedac = Día 2; Mas Rampinyó como una clase normal).
// Si en Talleres › «🗓 Días de taller» se ha guardado otra cosa para este curso, manda eso.
const EXTRA_DEF = [{ nombre: 'Elvira', dia: '1' }, { nombre: 'Fedac', dia: '2' }, { nombre: 'Mas Rampinyó', dia: 'normal' }];
const nombreDe = (a) => (a ? `${a.nombre} ${a.apellidos || ''}`.trim() : '—');
const esKids = (n) => KIDS.includes(n);

// ---------- matrícula real: nivel y días de taller de cada alumno ----------
function matricula({ grupos, alumnos, diasCfg }) {
  const hoy = hoyISO();
  const alu = new Map(alumnos.map((a) => [a.id, a]));
  const viernes = Number(diasCfg.viernes) === 1 ? 'd1' : 'd2';
  const diaSemana = (d) => (d <= 2 ? 'd1' : d <= 4 ? 'd2' : viernes);
  const extra = (colegio) => (diasCfg.extra || []).find((e) => e.nombre && normalizar(colegio || '').includes(normalizar(e.nombre).split(' ')[0]));
  const out = new Map(); // clave `${nivel}|${alumno}` → { alumno, nivel, dias:Set, grupos:[] }
  for (const g of grupos) {
    if (g.activo === false) continue;
    let nivel = null;
    if (/^(Kids|Extraescolar)$/i.test(g.modalidad || '') && /^Level [1-5]$/.test(g.nivel || '')) nivel = g.nivel;
    else if (/^Teens$/i.test(g.modalidad || '') && g.nivel) nivel = `Teens ${g.nivel}`;
    else if (/^Adult/i.test(g.modalidad || '') && g.nivel) nivel = `Adults ${g.nivel}`;
    if (!nivel) continue;
    const diasG = [...new Set((g.sesiones || []).map((s) => Number(s.dia)))];
    const ex = /^Extraescolar$/i.test(g.modalidad || '') ? extra(g.colegio) : null;
    for (const m of g.miembros || []) {
      if ((m.fecha_alta && m.fecha_alta > hoy) || (m.fecha_baja && m.fecha_baja <= hoy)) continue;
      const a = alu.get(m.alumno_id); if (!a || a.estado === 'baja') continue;
      const k = `${nivel}|${a.id}`;
      const x = out.get(k) || out.set(k, { alumno: a, nivel, dias: new Set(), grupos: [] }).get(k);
      x.grupos.push(g.nombre);
      if (ex && ex.dia !== 'normal') x.dias.add(ex.dia === '1' ? 'd1' : 'd2');
      else for (const d of (m.dias && m.dias.length ? m.dias : diasG)) x.dias.add(diaSemana(Number(d)));
    }
  }
  for (const x of out.values()) x.cat = x.dias.size >= 2 ? 'dos' : x.dias.has('d1') ? 'd1' : x.dias.has('d2') ? 'd2' : null;
  return out;
}
const mismoNivel = (wp, real) => wp === real || wp.replace(/\+$/, '') === real;

// ---------- cálculo por nivel ----------
export function calcularNivel(nivel, { mat, asig, movs }) {
  // «Adults B2+» va en grupos de B2: son suyos los de B2 apuntados a B2+ (y no cuentan en B2)
  const base = nivel.replace(/\+$/, ''); const plus = base !== nivel;
  const enPlus = new Set(asig.filter((w) => w.nivel === `${base}+`).map((w) => w.alumno_id));
  const reales = [...mat.values()].filter((x) => x.nivel === base && (plus ? enPlus.has(x.alumno.id) : !enPlus.has(x.alumno.id)));
  const realDe = new Map(reales.map((x) => [x.alumno.id, x]));
  const filas = asig.filter((w) => w.nivel === nivel);
  const asignados = new Set(filas.map((w) => w.alumno_id));
  const stock = { completo: 0, materiales: 0, libros: 0 };
  for (const m of movs.filter((x) => x.nivel === nivel)) stock[m.articulo] += m.cantidad;
  const dispMat = stock.completo + stock.materiales; const dispLib = stock.completo + stock.libros;
  const n = { dos: 0, d1: 0, d2: 0, sin: 0 }; for (const x of reales) n[x.cat || 'sin']++;
  const total = reales.length;
  const kids = esKids(nivel);
  const necMat = kids ? n.dos + Math.max(n.d1, n.d2) + n.sin : 0; // lo mínimo con la matrícula de hoy (emparejando todo lo posible)
  const necLib = total;
  // packs tal como están asignados
  const packs = new Map();
  for (const w of filas) if (w.pack) (packs.get(w.pack) || packs.set(w.pack, []).get(w.pack)).push(w);
  const avisos = [];
  const estado = new Map(); // alumno_id → { tipo, texto }
  for (const w of filas) {
    const r = realDe.get(w.alumno_id);
    if (!r) { estado.set(w.alumno_id, { tipo: 'fuera', texto: 'Ya no está en este nivel (baja o cambio)' }); continue; }
    if (kids && r.cat && w.dia && r.cat !== w.dia) estado.set(w.alumno_id, { tipo: 'dia', texto: `Ahora va ${DIA_TXT[r.cat]} (asignado como ${DIA_TXT[w.dia]})` });
    else if (kids && !w.pack) estado.set(w.alumno_id, { tipo: 'sinpack', texto: 'Sin pack asignado' });
  }
  const sinAsignar = reales.filter((x) => !asignados.has(x.alumno.id));
  // conflictos de pack: con los días reales
  const conflictos = [];
  const libres = { vacios: [], d1: [], d2: [] }; // packs sin nadie (con alumnos que ya no están) y packs con un hueco para Día 1 / Día 2
  for (const [p, ws] of [...packs].sort((a, b) => a[0] - b[0])) {
    const vivos = ws.filter((w) => realDe.has(w.alumno_id));
    const cats = vivos.map((w) => realDe.get(w.alumno_id).cat || w.dia);
    if (!vivos.length) { libres.vacios.push(p); continue; }
    if (cats.includes('dos') && vivos.length > 1) conflictos.push({ pack: p, texto: 'un alumno de 2 días comparte pack' });
    else if (cats.filter((c) => c === 'd1').length > 1) conflictos.push({ pack: p, texto: 'dos alumnos de Día 1 en el mismo pack' });
    else if (cats.filter((c) => c === 'd2').length > 1) conflictos.push({ pack: p, texto: 'dos alumnos de Día 2 en el mismo pack' });
    else if (vivos.length === 1 && cats[0] === 'd1') libres.d2.push(p);
    else if (vivos.length === 1 && cats[0] === 'd2') libres.d1.push(p);
  }
  const usados = [...packs.values()].filter((ws) => ws.some((w) => realDe.has(w.alumno_id))).length;
  if (kids) {
    const fuera = filas.filter((w) => estado.get(w.alumno_id)?.tipo === 'fuera').length;
    if (sinAsignar.length) avisos.push(`${sinAsignar.length} matriculado${sinAsignar.length === 1 ? '' : 's'} sin pack`);
    if (fuera) avisos.push(`${fuera} con pack que ya no está${fuera === 1 ? '' : 'n'}`);
    const cd = [...estado.values()].filter((e) => e.tipo === 'dia').length;
    if (cd) avisos.push(`${cd} cambio${cd === 1 ? '' : 's'} de día`);
    if (conflictos.length) avisos.push(`${conflictos.length} pack${conflictos.length === 1 ? '' : 's'} con choque`);
  } else {
    const fuera = filas.filter((w) => !realDe.has(w.alumno_id)).length;
    if (sinAsignar.length) avisos.push(`${sinAsignar.length} sin libro apuntado`);
    if (fuera) avisos.push(`${fuera} apuntado${fuera === 1 ? '' : 's'} que ya no está${fuera === 1 ? '' : 'n'}`);
  }
  return { nivel, kids, reales, realDe, filas, estado, sinAsignar, packs, conflictos, libres, usados, n, total, stock, dispMat, dispLib, necMat, necLib,
    sobraMat: dispMat - necMat, sobraLib: dispLib - necLib, avisos };
}

// propuesta de emparejamientos para los que no tienen pack: primero los huecos libres de packs ya usados, luego packs vacíos y nuevos
export function proponer(c) {
  if (!c.kids) return [];
  const libres = { d1: [...c.libres.d1], d2: [...c.libres.d2] };
  const vacios = [...c.libres.vacios];
  let siguiente = Math.max(0, ...c.packs.keys()) + 1;
  const nuevoPack = () => (vacios.length ? vacios.shift() : siguiente++);
  const out = [];
  const pend = { dos: [], d1: [], d2: [] };
  for (const x of c.sinAsignar) if (x.cat) pend[x.cat].push(x);
  for (const x of pend.dos) out.push({ x, pack: nuevoPack(), dia: 'dos' });
  for (const k of ['d1', 'd2']) while (pend[k].length && libres[k].length) out.push({ x: pend[k].shift(), pack: libres[k].shift(), dia: k });
  while (pend.d1.length || pend.d2.length) {
    const p = nuevoPack();
    if (pend.d1.length) out.push({ x: pend.d1.shift(), pack: p, dia: 'd1' });
    if (pend.d2.length) out.push({ x: pend.d2.shift(), pack: p, dia: 'd2' });
  }
  return out;
}

const signo = (v) => (v > 0 ? `+${v}` : String(v));
const pillSobra = (v, que) => { const q = Math.abs(v) === 1 ? que.replace(/s$/, '') : que; return v === 0 ? pill('justo', 'ok') : v > 0 ? pill(`sobra${v === 1 ? '' : 'n'} ${v} ${q}`, 'warn') : pill(`falta${v === -1 ? '' : 'n'} ${-v} ${q}`, 'bad'); };

export async function renderWelcomePacks(zona, ctx) {
  clear(zona, cargando());
  const curso = ctx.cursoActual(); const editor = ctx.edita('ac_biblioteca');
  const [grupos, alumnos, asig, movs, registro, conf] = await Promise.all([api.grupos(curso.id), api.alumnos(), api.wpAlumnos(curso.id), api.wpMovimientos(curso.id), api.wpRegistro(curso.id),
    supabase.from('ac_talleres_config').select('config').eq('curso_id', curso.id).maybeSingle().then((r) => r.data).catch(() => null)]);
  const diasCfg = { viernes: 2, extra: EXTRA_DEF, ...(conf?.config?.dias || {}) };
  const mat = matricula({ grupos, alumnos, diasCfg });
  const alu = new Map(alumnos.map((a) => [a.id, a]));
  const niveles = [...new Set([...KIDS, ...asig.map((w) => w.nivel), ...movs.map((m) => m.nivel), ...[...mat.values()].map((x) => x.nivel)])]
    .filter((n) => esKids(n) || asig.some((w) => w.nivel === n) || movs.some((m) => m.nivel === n) || [...mat.values()].some((x) => mismoNivel(n, x.nivel)))
    .sort((a, b) => (esKids(b) - esKids(a)) || a.localeCompare(b, 'es'));
  // un nivel real que ya cubre otro guardado (Adults B2 ↔ B2+) no se duplica si no tiene nada propio
  const calc = new Map(niveles.map((n) => [n, calcularNivel(n, { mat, asig, movs })]));
  let actual = leerV('wp.nivel', 'resumen'); if (actual !== 'resumen' && !calc.has(actual)) actual = 'resumen';
  const recargar = () => { api.invalidar(); refrescar(); };
  const ir = (n) => { actual = n; guardarV('wp.nivel', n); pintar(); };

  const cuerpo = h('div');
  const barra = h('div', { class: 'wp-niveles' });
  function pintarBarra() {
    clear(barra, h('button', { type: 'button', class: 'btn small' + (actual === 'resumen' ? ' primary' : ''), onclick: () => ir('resumen') }, '📊 Resumen'),
      niveles.map((n) => { const c = calc.get(n); const malo = c.sobraMat < 0 || c.sobraLib < 0 || c.conflictos.length;
        return h('button', { type: 'button', class: 'btn small' + (actual === n ? ' primary' : ''), 'data-nivel': n, onclick: () => ir(n) }, n, c.avisos.length || malo ? h('span', { class: 'wp-punto' + (malo ? ' bad' : '') }, '●') : null); }),
      h('button', { type: 'button', class: 'btn small' + (actual === 'registro' ? ' primary' : ''), onclick: () => ir('registro') }, `💬 Comentarios y cambios (${registro.length})`));
  }

  // ---------- resumen de todos los niveles: qué sobra y de qué ----------
  function vistaResumen() {
    const filas = niveles.map((n) => calc.get(n));
    const tot = (f) => filas.reduce((s, c) => s + f(c), 0);
    const sobran = filas.flatMap((c) => [c.kids && c.sobraMat > 0 ? `${c.sobraMat} pack${c.sobraMat === 1 ? '' : 's'} de materiales de ${c.nivel}` : null, c.sobraLib > 0 ? `${c.sobraLib} libro${c.sobraLib === 1 ? '' : 's'} de ${c.nivel}` : null]).filter(Boolean);
    const faltan = filas.flatMap((c) => [c.kids && c.sobraMat < 0 ? `${-c.sobraMat} pack${c.sobraMat === -1 ? '' : 's'} de materiales de ${c.nivel}` : null, c.sobraLib < 0 ? `${-c.sobraLib} libro${c.sobraLib === -1 ? '' : 's'} de ${c.nivel}` : null]).filter(Boolean);
    const revisar = movs.filter((m) => m.revisar).length;
    return h('div', {},
      h('p', { class: 'small muted' }, 'Con la matrícula de hoy (los grupos de este curso). Packs de materiales necesarios = alumnos de 2 días + el mayor de Día 1 y Día 2 (cada pack lo comparten uno de Día 1 y uno de Día 2). Libros = uno por alumno. Disponible = stock anterior + pedidos ± ajustes.'),
      revisar ? h('div', { class: 'wp-aviso' }, `⚠ ${revisar} apunte${revisar === 1 ? '' : 's'} de stock vienen del Excel y están por revisar: haced un recuento y corregidlos en cada nivel (pestaña del nivel › Stock).`) : null,
      h('div', { class: 'wp-sobra-falta' },
        h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, '🟠 Sobra'), sobran.length ? h('ul', {}, sobran.map((s) => h('li', {}, s))) : h('div', { class: 'muted small' }, 'Nada.')),
        h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, '🔴 Falta'), faltan.length ? h('ul', {}, faltan.map((s) => h('li', {}, s))) : h('div', { class: 'muted small' }, 'Nada.'))),
      h('div', { class: 'card', style: 'overflow:auto' }, h('table', { class: 'wp-tabla' },
        h('thead', {}, h('tr', {}, ['Nivel', 'Alumnos', '2 días', 'Día 1', 'Día 2', 'Packs necesarios', 'Materiales disponibles', '', 'Libros necesarios', 'Libros disponibles', '', 'Avisos'].map((t) => h('th', {}, t)))),
        h('tbody', {}, filas.map((c) => h('tr', { class: 'wp-fila', onclick: () => ir(c.nivel) },
          h('td', {}, h('strong', {}, c.nivel)), h('td', { class: 'num' }, c.total),
          h('td', { class: 'num' }, c.kids ? c.n.dos : ''), h('td', { class: 'num' }, c.kids ? c.n.d1 : ''), h('td', { class: 'num' }, c.kids ? c.n.d2 : ''),
          h('td', { class: 'num' }, c.kids ? c.necMat : ''), h('td', { class: 'num' }, c.kids ? c.dispMat : ''), h('td', {}, c.kids ? pillSobra(c.sobraMat, 'packs') : ''),
          h('td', { class: 'num' }, c.necLib), h('td', { class: 'num' }, c.dispLib), h('td', {}, pillSobra(c.sobraLib, 'libros')),
          h('td', { class: 'small' }, c.avisos.join(' · '))))),
        h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', { class: 'num' }, tot((c) => c.total)), h('td', {}), h('td', {}), h('td', {}),
          h('td', { class: 'num' }, tot((c) => c.necMat)), h('td', { class: 'num' }, tot((c) => (c.kids ? c.dispMat : 0))), h('td', {}),
          h('td', { class: 'num' }, tot((c) => c.necLib)), h('td', { class: 'num' }, tot((c) => c.dispLib)), h('td', {}), h('td', {}))))));
  }

  // ---------- un nivel ----------
  async function asignar(lista, texto) {
    if (!lista.length) return;
    if (!(await confirmar({ titulo: 'Asignar packs', texto, ok: 'Asignar' }))) return;
    try {
      for (const { x, pack, dia } of lista) {
        const ya = asig.find((w) => w.alumno_id === x.alumno.id && w.nivel === (x.nivelWp || x.nivel));
        if (ya) await api.upd('ac_wp_alumnos', ya.id, { pack, dia }); else await api.ins('ac_wp_alumnos', { curso_id: curso.id, alumno_id: x.alumno.id, nivel: x.nivelWp || x.nivel, pack, dia });
      }
      toast('Packs asignados'); recargar();
    } catch (ex) { toast(ex.message, 'error'); }
  }
  async function quitar(ws, texto) {
    if (!(await confirmar({ titulo: 'Quitar del pack', texto, ok: 'Quitar', peligro: true }))) return;
    try { for (const w of ws) await api.del('ac_wp_alumnos', w.id); toast('Quitado'); recargar(); } catch (ex) { toast(ex.message, 'error'); }
  }
  async function cambiarFila(w, parche) { try { await api.upd('ac_wp_alumnos', w.id, parche); recargar(); } catch (ex) { toast(ex.message, 'error'); } }

  function chipAlumno(c, w) {
    const a = alu.get(w.alumno_id); const e = c.estado.get(w.alumno_id); const r = c.realDe.get(w.alumno_id);
    return h('span', { class: 'wp-al' + (e ? ` ${e.tipo}` : ''), title: [e?.texto, r ? r.grupos.join(' · ') : '', w.nota].filter(Boolean).join('\n') },
      editor ? h('input', { type: 'checkbox', checked: w.entregado, title: 'Entregado', 'aria-label': 'Entregado', onchange: (ev) => cambiarFila(w, { entregado: ev.target.checked, fecha_entrega: ev.target.checked ? hoyISO() : null }) }) : (w.entregado ? '✓ ' : ''),
      h('span', {}, nombreDe(a)), e ? h('span', { class: 'wp-al-aviso' }, e.tipo === 'fuera' ? '✕ ya no está' : e.tipo === 'dia' ? `→ ${DIA_TXT[r.cat]}` : '') : null,
      editor && e?.tipo === 'dia' ? h('button', { class: 'btn tiny', type: 'button', title: 'Apuntar el día de ahora', onclick: () => cambiarFila(w, { dia: r.cat }) }, '↻') : null,
      editor ? h('button', { class: 'ac-x', type: 'button', title: 'Quitar del pack', 'aria-label': 'Quitar', onclick: () => quitar([w], `${nombreDe(a)} deja el pack ${w.pack || ''} de ${w.nivel}.`) }, '×') : null);
  }
  function hueco(c, pack, dia) {
    if (!editor) return h('span', { class: 'wp-hueco muted' }, 'libre');
    const cand = c.sinAsignar.filter((x) => x.cat === dia);
    if (!cand.length) return h('span', { class: 'wp-hueco muted' }, 'libre');
    const s = sel(cand.map((x) => [x.alumno.id, nombreDe(x.alumno)]), '', { vacio: `＋ ${DIA_TXT[dia]} libre…`, 'aria-label': `Añadir alumno de ${DIA_TXT[dia]} al pack ${pack}` });
    s.addEventListener('change', () => { const x = cand.find((y) => y.alumno.id === s.value); if (x) asignar([{ x: { ...x, nivelWp: c.nivel }, pack, dia }], `${nombreDe(x.alumno)} (${DIA_TXT[dia]}) usará el pack ${pack} de ${c.nivel}. Solo necesita libros.`); else s.value = ''; });
    return s;
  }
  function vistaNivel(c) {
    const hechos = c.filas.filter((w) => w.entregado).length;
    const prop = proponer(c);
    const tarjetas = h('div', { class: 'wp-cards' },
      h('div', { class: 'card wp-kpi' }, h('div', { class: 'muted small' }, 'Alumnos ahora'), h('div', { class: 'wp-num' }, c.total),
        c.kids ? h('div', { class: 'small' }, `${c.n.dos} de 2 días · ${c.n.d1} Día 1 · ${c.n.d2} Día 2${c.n.sin ? ` · ${c.n.sin} sin día` : ''}`) : null),
      c.kids ? h('div', { class: 'card wp-kpi' }, h('div', { class: 'muted small' }, 'Packs de materiales'), h('div', { class: 'wp-num' }, `${c.dispMat} / ${c.necMat}`), h('div', { class: 'small' }, 'disponibles / necesarios'), pillSobra(c.sobraMat, 'packs')) : null,
      h('div', { class: 'card wp-kpi' }, h('div', { class: 'muted small' }, 'Libros (L+M)'), h('div', { class: 'wp-num' }, `${c.dispLib} / ${c.necLib}`), h('div', { class: 'small' }, 'disponibles / necesarios'), pillSobra(c.sobraLib, 'libros')),
      h('div', { class: 'card wp-kpi' }, h('div', { class: 'muted small' }, 'Entregados'), h('div', { class: 'wp-num' }, `${hechos} / ${c.filas.length}`), c.kids ? h('div', { class: 'small' }, `${c.usados} packs en uso`) : null));
    const avisos = c.avisos.length || c.conflictos.length ? h('div', { class: 'wp-aviso' }, '⚠ ', c.avisos.join(' · '),
      c.conflictos.length ? h('div', { class: 'small' }, c.conflictos.map((k) => `Pack ${k.pack}: ${k.texto}`).join(' · ')) : null) : null;
    const acciones = editor ? h('div', { class: 'ac-fila' },
      c.kids && prop.length ? h('button', { class: 'btn small primary', type: 'button', onclick: () => asignar(prop, `Propuesta para ${c.nivel}:\n` + prop.map((p) => `· ${nombreDe(p.x.alumno)} (${DIA_TXT[p.dia]}) → pack ${p.pack}`).join('\n')) }, `✨ Proponer packs para los ${prop.length} sin pack`) : null,
      !c.kids && c.sinAsignar.length ? h('button', { class: 'btn small primary', type: 'button', onclick: () => asignar(c.sinAsignar.map((x) => ({ x: { ...x, nivelWp: c.nivel }, pack: null, dia: null })), `Apuntar ${c.sinAsignar.length} alumno${c.sinAsignar.length === 1 ? '' : 's'} a los libros de ${c.nivel}.`) }, `＋ Apuntar a los ${c.sinAsignar.length} que faltan`) : null,
      c.filas.some((w) => !c.realDe.has(w.alumno_id)) ? h('button', { class: 'btn small', type: 'button', onclick: () => { const ws = c.filas.filter((w) => !c.realDe.has(w.alumno_id)); quitar(ws, `Quitar a ${ws.length} que ya no están en ${c.nivel}:\n` + ws.map((w) => '· ' + nombreDe(alu.get(w.alumno_id))).join('\n') + (c.kids ? '\nSus packs quedan libres para otros.' : '')); } }, '🧹 Quitar a los que ya no están') : null) : null;
    // packs
    let zonaPacks;
    if (c.kids) {
      const filasP = [...c.packs.keys()].sort((a, b) => a - b).map((p) => {
        const ws = c.packs.get(p);
        const de = (d) => ws.filter((w) => (c.realDe.get(w.alumno_id)?.cat || w.dia) === d || (!c.realDe.has(w.alumno_id) && w.dia === d));
        const dos = de('dos'); const d1 = de('d1').filter((w) => !dos.includes(w)); const d2 = de('d2').filter((w) => !dos.includes(w) && !d1.includes(w));
        const resto = ws.filter((w) => !dos.includes(w) && !d1.includes(w) && !d2.includes(w));
        const choque = c.conflictos.find((k) => k.pack === p);
        const vivos = ws.filter((w) => c.realDe.has(w.alumno_id)).length;
        return h('tr', { class: choque ? 'choque' : !vivos ? 'vacio' : '' },
          h('td', { class: 'num' }, h('strong', {}, p)),
          dos.length ? h('td', { colspan: 2 }, h('span', { class: 'wp-tag dos' }, '2 días'), dos.map((w) => chipAlumno(c, w)), [...d1, ...d2, ...resto].map((w) => chipAlumno(c, w)))
            : [h('td', {}, d1.length ? d1.map((w) => chipAlumno(c, w)) : hueco(c, p, 'd1')), h('td', {}, d2.length ? d2.map((w) => chipAlumno(c, w)) : hueco(c, p, 'd2'), resto.map((w) => chipAlumno(c, w)))],
          h('td', { class: 'small muted' }, choque ? `⚠ ${choque.texto}` : !vivos ? 'Pack libre' : ''));
      });
      zonaPacks = h('div', { class: 'card', style: 'overflow:auto' }, h('h3', { class: 'sub-titulo' }, `📦 Packs de ${c.nivel}`),
        h('table', { class: 'wp-tabla wp-packs' }, h('thead', {}, h('tr', {}, h('th', {}, 'Pack'), h('th', {}, 'Día 1 (L-M · Elvira)'), h('th', {}, 'Día 2 (X-J-V · Fedac)'), h('th', {}, ''))), h('tbody', {}, filasP)),
        c.sinAsignar.length ? h('div', { class: 'wp-sin' }, h('strong', {}, `Matriculados sin pack (${c.sinAsignar.length}): `),
          c.sinAsignar.map((x) => h('span', { class: 'wp-al sinpack', title: x.grupos.join(' · ') }, nombreDe(x.alumno), ' ', h('span', { class: 'wp-tag' }, x.cat ? DIA_TXT[x.cat] : 'sin día')))) : null);
    } else {
      zonaPacks = h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, `📚 Alumnos de ${c.nivel}`),
        h('div', { class: 'wp-lista' }, c.filas.map((w) => chipAlumno(c, w))),
        c.sinAsignar.length ? h('div', { class: 'wp-sin' }, h('strong', {}, `En ${c.nivel} y sin apuntar (${c.sinAsignar.length}): `), c.sinAsignar.map((x) => h('span', { class: 'wp-al sinpack' }, nombreDe(x.alumno)))) : null);
    }
    return h('div', {}, tarjetas, avisos, acciones, zonaPacks, vistaStock(c), vistaRegistro(c.nivel));
  }

  // ---------- stock: apuntes por nivel (enlazables a la factura de la franquicia) ----------
  let gastosCache = null;
  const gastosFranquicia = async () => gastosCache || (gastosCache = (await supabase.from('gastos').select('id,fecha_factura,empresa,factura_nr,concepto,cantidad').eq('curso_id', curso.id).ilike('empresa', '%english house%').order('fecha_factura', { ascending: false })).data || []);
  function vistaStock(c) {
    const lista = movs.filter((m) => m.nivel === c.nivel).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const caja = h('div', { class: 'card' }, h('div', { class: 'ac-fila', style: 'justify-content:space-between' }, h('h3', { class: 'sub-titulo' }, `🗃 Stock de ${c.nivel}`),
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => abrirMov(c.nivel, null) }, '＋ Apunte (pedido, stock, ajuste)') : null),
      h('div', { class: 'small muted' }, `Completos ${c.stock.completo} · materiales sueltos ${c.stock.materiales} · L+M ${c.stock.libros}`),
      lista.length ? h('table', { class: 'wp-tabla' }, h('tbody', {}, lista.map((m) => h('tr', { class: 'wp-fila' + (m.revisar ? ' revisar' : ''), onclick: editor ? () => abrirMov(c.nivel, m) : null },
        h('td', {}, fmtFecha(m.fecha)), h('td', {}, TIPO_TXT[m.tipo]), h('td', { class: 'num' }, h('strong', {}, signo(m.cantidad))), h('td', {}, ART_CORTO[m.articulo]),
        h('td', { class: 'small' }, m.nota || ''), h('td', { class: 'small' }, m.gasto_id ? '🧾 factura' : ''), h('td', {}, m.revisar ? pill('revisar', 'warn') : ''))))) : h('div', { class: 'muted small' }, 'Sin apuntes todavía.'));
    return caja;
  }
  async function abrirMov(nivel, m) {
    const d = drawer({ titulo: m ? `Apunte de stock · ${nivel}` : `Nuevo apunte de stock · ${nivel}`, ancho: 560 });
    const F = { fecha: fecha(m?.fecha || hoyISO()), tipo: sel(Object.entries(TIPO_TXT), m?.tipo || 'pedido'), articulo: sel(Object.entries(ART_TXT), m?.articulo || (esKids(nivel) ? 'completo' : 'libros')),
      cantidad: h('input', { type: 'number', step: 1, value: m?.cantidad ?? '', placeholder: 'Ej.: 3 (o −1 para restar)' }), nota: txt(m?.nota || '', { placeholder: 'Ej.: pedido de enero, recuento del armario…' }),
      gasto: sel([], ''), revisar: h('input', { type: 'checkbox', checked: !!m?.revisar }) };
    const gs = await gastosFranquicia().catch(() => []);
    clear(F.gasto, h('option', { value: '' }, '— sin factura —'), gs.map((g) => h('option', { value: g.id, selected: g.id === m?.gasto_id }, `${fmtFecha(g.fecha_factura)} · ${g.factura_nr || ''} · ${g.concepto || ''} · ${g.cantidad} €`)));
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Fecha', F.fecha), campo('Tipo', F.tipo), campo('Qué', F.articulo), campo('Cantidad', F.cantidad),
      campo('Factura de la franquicia (Gastos)', F.gasto, { full: true }), campo('Nota', F.nota, { full: true }), h('label', { class: 'check full' }, F.revisar, ' Por revisar'),
      h('p', { class: 'small muted full' }, 'Completo = pack de materiales con sus libros. «Pack de materiales» = sin libros (p. ej. material de años anteriores). L+M = solo libros, para el segundo alumno que comparte pack. Para corregir el stock tras un recuento, apunta un ajuste con la diferencia (+ o −).')));
    const borrar = m ? h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (await confirmar({ titulo: 'Borrar apunte', texto: `${TIPO_TXT[m.tipo]} ${signo(m.cantidad)} ${ART_CORTO[m.articulo]} (${nivel})`, ok: 'Borrar', peligro: true })) { try { await api.del('ac_wp_movimientos', m.id); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } } }, 'Borrar') : h('span');
    d.pie.append(borrar, guardarBoton('Guardar', async () => {
      const cant = Number(F.cantidad.value);
      if (!Number.isInteger(cant) || cant === 0) { toast('Pon una cantidad (entera, distinta de 0).', 'error'); return; }
      const fila = { curso_id: curso.id, nivel, fecha: F.fecha.value || hoyISO(), tipo: F.tipo.value, articulo: F.articulo.value, cantidad: cant, nota: F.nota.value.trim() || null, gasto_id: F.gasto.value || null, revisar: F.revisar.checked };
      try { if (m) await api.upd('ac_wp_movimientos', m.id, fila); else await api.ins('ac_wp_movimientos', fila); toast('Apunte guardado'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
    }));
  }

  // ---------- comentarios y registro de cambios ----------
  function vistaRegistro(nivel) {
    const deEste = registro.filter((r) => (nivel === undefined ? true : (r.nivel || null) === nivel)).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const filtro = nivel === undefined ? sel([['', 'Todo'], ['comentario', 'Solo comentarios'], ['cambio', 'Solo cambios']], leerV('wp.reg.f', ''), { 'aria-label': 'Ver' }) : null;
    const lista = h('div', { class: 'wp-reg' });
    const pintarL = () => { const f = filtro?.value || ''; if (filtro) guardarV('wp.reg.f', f);
      const it = deEste.filter((r) => !f || r.tipo === f);
      clear(lista, it.length ? it.map((r) => h('div', { class: 'wp-reg-l ' + r.tipo }, h('span', { class: 'muted small' }, fmtFecha(r.fecha)), nivel === undefined ? h('span', { class: 'wp-tag' }, r.nivel || 'General') : null,
        h('span', { class: 'wp-tag ' + r.tipo }, r.tipo === 'cambio' ? 'cambio' : '💬'), h('span', {}, r.texto))) : h('div', { class: 'muted small' }, 'Nada todavía.')); };
    filtro?.addEventListener('change', pintarL); pintarL();
    const nuevo = txt('', { placeholder: nivel ? `Comentario sobre ${nivel}…` : 'Comentario general…', style: 'flex:1' });
    const anadir = async () => { if (!nuevo.value.trim()) return; try { await api.ins('ac_wp_registro', { curso_id: curso.id, nivel: nivel || null, tipo: 'comentario', texto: nuevo.value.trim() }); recargar(); } catch (ex) { toast(ex.message, 'error'); } };
    nuevo.addEventListener('keydown', (e) => { if (e.key === 'Enter') anadir(); });
    return h('div', { class: 'card' }, h('div', { class: 'ac-fila', style: 'justify-content:space-between' }, h('h3', { class: 'sub-titulo' }, nivel === undefined ? '💬 Comentarios y registro de cambios' : `💬 Comentarios y cambios de ${nivel}`), filtro),
      editor ? h('div', { class: 'ac-fila' }, nuevo, h('button', { class: 'btn small primary', type: 'button', onclick: anadir }, 'Añadir comentario')) : null, lista);
  }

  function pintar() {
    pintarBarra();
    if (actual === 'resumen') clear(cuerpo, vistaResumen());
    else if (actual === 'registro') clear(cuerpo, vistaRegistro(undefined));
    else clear(cuerpo, vistaNivel(calc.get(actual)));
  }
  clear(zona, barra, cuerpo);
  pintar();
}
