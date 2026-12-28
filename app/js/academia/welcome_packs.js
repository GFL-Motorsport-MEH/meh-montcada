// Stocks › Welcome Packs (28-dic-2026): control de los packs de material y de los libros de cada nivel.
// Talleres: Día 1 = lunes y martes (y la extraescolar de Elvira); Día 2 = miércoles, jueves y viernes (y Fedac). Un mismo pack de
// materiales sirve a un alumno de Día 1 y a otro de Día 2 (al segundo solo se le dan libros, L+M); quien viene los 2 días tiene su pack.
// Al abrir (quien puede editar) se sincroniza con la matrícula de hoy en la base de datos (ac_wp_sincronizar): las bajas salen y su pack
// queda DISPONIBLE, los cambios de día se apuntan (y si chocan se mueven a un hueco) y los nuevos entran en el hueco que les toca.
// Packs (ac_wp_packs): número por nivel, pedido / recibido. Alumnos (ac_wp_alumnos): pack, día y entregado.
// Stock (ac_wp_movimientos): completos (BOOK-WP), packs de materiales sueltos y libros (L+M, BOOK-LM). Comentarios y cambios: ac_wp_registro.
import { h, clear, cargando, toast, confirmar, fmtFecha, hoyISO, normalizar } from '../ui.js';
import * as api from './api.js';
import { supabase } from '../db.js';
import { campo, txt, fecha, sel, drawer, pill, guardarBoton, refrescar, COLORES_NIVEL, nivelNum } from './kit.js';
import { leerV, guardarV } from '../vista.js';

const KIDS = ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5'];
// colores de cada nivel: los del Horario (L1 amarillo · L2 azul · L3 rojo · L4 verde · L5 gris; Teens y Adults por MCER)
const COLOR_MCER = { A1: '#d3f3f6', A2: '#b5e6ee', B1: '#fde2b3', B2: '#f9cdb3', C1: '#f3c4d6', C2: '#dfcdef' };
const colores = (n) => { const k = nivelNum(String(n).replace(/^Level\s*/i, '')); if (k) return COLORES_NIVEL[k];
  const m = (/\b([ABC][12])\b/i.exec(String(n)) || [])[1]; return [COLOR_MCER[m?.toUpperCase()] || '#e5e7eb', '#333']; };
const estiloNivel = (n) => { const [bg, fg] = colores(n); return `--cn:${bg};--cf:${fg}`; };
const DIA_TXT = { dos: '2 días', d1: 'Día 1', d2: 'Día 2' };
const ART_TXT = { completo: 'Completo · BOOK-WP (materiales + libro)', materiales: 'Pack de materiales (sin libro)', libros: 'Libro y mochila · BOOK-LM (L+M)' };
const ART_CORTO = { completo: 'completos', materiales: 'materiales', libros: 'L+M' };
const TIPO_TXT = { stock_anterior: 'Stock anterior', pedido: 'Pedido a la franquicia', ajuste: 'Ajuste / recuento', devolucion: 'Devolución' };
// Día de taller de las extraescolares (Excel de WP: Elvira = Día 1, Fedac = Día 2; Mas Rampinyó como una clase normal).
const EXTRA_DEF = [{ nombre: 'Elvira', dia: '1' }, { nombre: 'Fedac', dia: '2' }, { nombre: 'Mas Rampinyó', dia: 'normal' }];
const nombreDe = (a) => (a ? `${a.nombre} ${a.apellidos || ''}`.trim() : '—');
const esKids = (n) => KIDS.includes(n);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// ---------- matrícula real: nivel y días de taller de cada alumno (igual que ac_wp_matricula en la base de datos) ----------
export function matricula({ grupos, alumnos, diasCfg }) {
  const hoy = hoyISO();
  const alu = new Map(alumnos.map((a) => [a.id, a]));
  const viernes = Number(diasCfg.viernes) === 1 ? 'd1' : 'd2';
  const diaSemana = (d) => (d <= 2 ? 'd1' : d <= 4 ? 'd2' : viernes);
  const extra = (colegio) => (diasCfg.extra || []).find((e) => e.nombre && normalizar(colegio || '').includes(normalizar(e.nombre).split(' ')[0]));
  const out = new Map();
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

// ---------- cálculo por nivel ----------
export function calcularNivel(nivel, { mat, asig, movs, packsT }) {
  // «Adults B2+» va en grupos de B2: son suyos los de B2 apuntados a B2+ (y no cuentan en B2)
  const base = nivel.replace(/\+$/, ''); const plus = base !== nivel;
  const enPlus = new Set(asig.filter((w) => w.nivel === `${base}+`).map((w) => w.alumno_id));
  const reales = [...mat.values()].filter((x) => x.nivel === base && (plus ? enPlus.has(x.alumno.id) : !enPlus.has(x.alumno.id)));
  const realDe = new Map(reales.map((x) => [x.alumno.id, x]));
  const filas = asig.filter((w) => w.nivel === nivel);
  const asignados = new Set(filas.map((w) => w.alumno_id));
  const kids = esKids(nivel);
  const cero = () => ({ completo: 0, materiales: 0, libros: 0 });
  const stock = cero(); const pedido = cero(); const anterior = cero();
  for (const m of movs.filter((x) => x.nivel === nivel)) { stock[m.articulo] += m.cantidad; if (m.tipo === 'pedido') pedido[m.articulo] += m.cantidad; if (m.tipo === 'stock_anterior') anterior[m.articulo] += m.cantidad; }
  const dispMat = stock.completo + stock.materiales; const dispLib = stock.completo + stock.libros;
  const n = { dos: 0, d1: 0, d2: 0, sin: 0 }; for (const x of reales) n[x.cat || 'sin']++;
  const total = reales.length;
  // lo que habría que pedir con la matrícula de hoy: completos = 2 días + el mayor de Día 1 / Día 2; L+M = el menor
  const necCompletos = kids ? n.dos + Math.max(n.d1, n.d2) + n.sin : 0;
  const necLM = kids ? Math.min(n.d1, n.d2) : total;
  // packs tal como están
  const numeros = new Set([...packsT.filter((p) => p.nivel === nivel).map((p) => p.numero), ...filas.filter((w) => w.pack).map((w) => w.pack)]);
  const packs = new Map([...numeros].sort((a, b) => a - b).map((p) => [p, { numero: p, fila: packsT.find((x) => x.nivel === nivel && x.numero === p) || null, ws: filas.filter((w) => w.pack === p) }]));
  const estado = new Map();
  for (const w of filas) {
    const r = realDe.get(w.alumno_id);
    if (!r) estado.set(w.alumno_id, { tipo: 'fuera', texto: 'Ya no está en este nivel (baja o cambio): sale al sincronizar' });
    else if (kids && r.cat && w.dia && r.cat !== w.dia) estado.set(w.alumno_id, { tipo: 'dia', texto: `Ahora va ${DIA_TXT[r.cat]} (apuntado como ${DIA_TXT[w.dia]}): se cambia al sincronizar` });
  }
  const sinAsignar = reales.filter((x) => !asignados.has(x.alumno.id));
  const dos = []; const uno = []; const disponibles = []; const conflictos = []; const huecos = { d1: [], d2: [] };
  for (const p of packs.values()) {
    if (!p.ws.length) { disponibles.push(p); continue; }
    const dias = p.ws.map((w) => w.dia);
    if (dias.includes('dos')) { dos.push(p); if (p.ws.length > 1) conflictos.push({ pack: p.numero, texto: 'un alumno de 2 días comparte pack' }); continue; }
    uno.push(p);
    if (dias.filter((d) => d === 'd1').length > 1) conflictos.push({ pack: p.numero, texto: 'dos alumnos de Día 1 en el mismo pack' });
    else if (dias.filter((d) => d === 'd2').length > 1) conflictos.push({ pack: p.numero, texto: 'dos alumnos de Día 2 en el mismo pack' });
    else if (!dias.includes('d1')) huecos.d1.push(p.numero);
    else if (!dias.includes('d2')) huecos.d2.push(p.numero);
  }
  const enUso = dos.length + uno.length;
  const avisos = [];
  if (kids) {
    if (disponibles.length) avisos.push({ t: 'ok', x: `${plural(disponibles.length, 'pack disponible', 'packs disponibles')}` });
    if (huecos.d1.length + huecos.d2.length) avisos.push({ t: 'warn', x: `${plural(huecos.d1.length + huecos.d2.length, 'pack con un día libre', 'packs con un día libre')} (${huecos.d1.length} de Día 1, ${huecos.d2.length} de Día 2)` });
    if (conflictos.length) avisos.push({ t: 'bad', x: plural(conflictos.length, 'pack con choque', 'packs con choque') });
    if (sinAsignar.length) avisos.push({ t: 'bad', x: `${plural(sinAsignar.length, 'matriculado', 'matriculados')} sin pack` });
  } else if (sinAsignar.length) avisos.push({ t: 'bad', x: `${sinAsignar.length} sin libro apuntado` });
  const fuera = filas.filter((w) => estado.get(w.alumno_id)?.tipo === 'fuera').length;
  if (fuera) avisos.push({ t: 'bad', x: `${fuera} que ya no está${fuera === 1 ? '' : 'n'}` });
  const cd = [...estado.values()].filter((e) => e.tipo === 'dia').length;
  if (cd) avisos.push({ t: 'warn', x: plural(cd, 'cambio de día pendiente', 'cambios de día pendientes') });
  return { nivel, kids, reales, realDe, filas, estado, sinAsignar, packs, dos, uno, disponibles, huecos, conflictos, enUso, n, total, stock, pedido, anterior,
    dispMat, dispLib, necCompletos, necLM, avisos,
    entregados: filas.filter((w) => w.entregado).length, recibidos: [...packs.values()].filter((p) => p.fila?.recibido).length, pedidos: [...packs.values()].filter((p) => p.fila?.pedido).length };
}

const signo = (v) => (v > 0 ? `+${v}` : String(v));
const pillSobra = (v, que) => { const q = Math.abs(v) === 1 ? que.replace(/s$/, '') : que; return v === 0 ? pill('justo', 'ok') : v > 0 ? pill(`sobra${v === 1 ? '' : 'n'} ${v} ${q}`, 'warn') : pill(`falta${v === -1 ? '' : 'n'} ${-v} ${q}`, 'bad'); };
const ESTADO_PACK = [['', 'Sin pedir'], ['pedido', '📦 Pedido'], ['recibido', '✅ Recibido']];
const estadoPack = (f) => (f?.recibido ? 'recibido' : f?.pedido ? 'pedido' : '');
const sincronizados = new Set(); // cursos ya sincronizados hace menos de un minuto

export async function renderWelcomePacks(zona, ctx) {
  clear(zona, cargando());
  const curso = ctx.cursoActual(); const editor = ctx.edita('ac_biblioteca');
  // 1) sincronizar con la matrícula de hoy (bajas fuera, cambios de día, nuevos dentro): lo hace la base de datos y queda en el registro
  let cambiosSync = 0;
  if (editor && !sincronizados.has(curso.id)) {
    sincronizados.add(curso.id); setTimeout(() => sincronizados.delete(curso.id), 60000);
    try { const { data, error } = await supabase.rpc('ac_wp_sincronizar', { p_curso: curso.id }); if (!error) cambiosSync = Number(data) || 0; } catch { /* sin conexión: se ve lo guardado */ }
    if (cambiosSync) api.invalidar();
  }
  const [grupos, alumnos, asig, movs, registro, packsT, conf] = await Promise.all([api.grupos(curso.id), api.alumnos(), api.wpAlumnos(curso.id), api.wpMovimientos(curso.id), api.wpRegistro(curso.id), api.wpPacks(curso.id),
    supabase.from('ac_talleres_config').select('config').eq('curso_id', curso.id).maybeSingle().then((r) => r.data).catch(() => null)]);
  const diasCfg = { viernes: 2, extra: EXTRA_DEF, ...(conf?.config?.dias || {}) };
  const mat = matricula({ grupos, alumnos, diasCfg });
  const alu = new Map(alumnos.map((a) => [a.id, a]));
  const niveles = [...new Set([...KIDS, ...asig.map((w) => w.nivel), ...movs.map((m) => m.nivel), ...[...mat.values()].map((x) => x.nivel)])]
    .sort((a, b) => (esKids(b) - esKids(a)) || a.localeCompare(b, 'es'));
  const calc = new Map(niveles.map((n) => [n, calcularNivel(n, { mat, asig, movs, packsT })]));
  let actual = leerV('wp.nivel', 'resumen'); if (!['resumen', 'registro'].includes(actual) && !calc.has(actual)) actual = 'resumen';
  const recargar = () => { api.invalidar(); refrescar(); };
  const ir = (n) => { actual = n; guardarV('wp.nivel', n); pintar(); };

  const cuerpo = h('div');
  const barra = h('div', { class: 'wp-niveles' });
  function pintarBarra() {
    clear(barra, h('button', { type: 'button', class: 'btn small' + (actual === 'resumen' ? ' primary' : ''), onclick: () => ir('resumen') }, '📊 Resumen'),
      niveles.map((n) => { const c = calc.get(n); const malo = c.avisos.some((a) => a.t === 'bad'); const libre = c.disponibles.length;
        return h('button', { type: 'button', class: 'btn small wp-tab' + (actual === n ? ' activa' : ''), style: estiloNivel(n), 'data-nivel': n, onclick: () => ir(n) }, n,
          libre ? h('span', { class: 'wp-badge', title: `${plural(libre, 'pack disponible', 'packs disponibles')}` }, `🎁${libre}`) : null,
          malo ? h('span', { class: 'wp-punto bad', title: 'Hay avisos' }, '●') : c.avisos.some((a) => a.t === 'warn') ? h('span', { class: 'wp-punto', title: 'Hay avisos' }, '●') : null); }),
      h('button', { type: 'button', class: 'btn small' + (actual === 'registro' ? ' primary' : ''), onclick: () => ir('registro') }, `💬 Comentarios y cambios (${registro.length})`));
  }

  // ---------- resumen ----------
  function vistaResumen() {
    const filas = niveles.map((n) => calc.get(n));
    const kids = filas.filter((c) => c.kids); const resto = filas.filter((c) => !c.kids);
    const tot = (lista, f) => lista.reduce((s, c) => s + f(c), 0);
    const libres = kids.filter((c) => c.disponibles.length);
    const revisar = movs.filter((m) => m.revisar).length;
    return h('div', {},
      cambiosSync ? h('div', { class: 'wp-aviso ok' }, `🔄 Actualizado con la matrícula de hoy: ${plural(cambiosSync, 'cambio', 'cambios')} (bajas, cambios de día y nuevos). Están en «Comentarios y cambios».`) : null,
      libres.length ? h('div', { class: 'wp-disp-banner' }, h('strong', {}, '🎁 PACKS DISPONIBLES: '), libres.map((c) => h('button', { type: 'button', class: 'wp-disp-chip', style: estiloNivel(c.nivel), onclick: () => ir(c.nivel) }, `${c.nivel}: ${c.disponibles.map((p) => 'pack ' + p.numero).join(', ')}`))) : null,
      h('div', { class: 'card', style: 'overflow:auto' }, h('h3', { class: 'sub-titulo' }, '🛒 Qué habría que pedir con la matrícula de hoy'),
        h('p', { class: 'small muted' }, 'WP completos (BOOK-WP) = los que vienen 2 días + el mayor entre los de Día 1 y los de Día 2. Solo libro y mochila (BOOK-LM, L+M) = el menor de los dos, porque comparten el pack de materiales. Teens y Adults: un libro por alumno.'),
        h('table', { class: 'wp-tabla' },
          h('thead', {}, h('tr', {}, ['Nivel', 'Alumnos', '2 días', 'Día 1', 'Día 2', 'WP completos', 'Solo L+M / libros', 'Ya pedido', 'Stock anterior', 'Diferencia'].map((t) => h('th', {}, t)))),
          h('tbody', {}, filas.map((c) => {
            const tieneC = c.pedido.completo + c.pedido.materiales + c.anterior.completo + c.anterior.materiales;
            const difC = tieneC - c.necCompletos;
            const difL = c.kids ? c.pedido.libros + c.anterior.libros - c.necLM : c.pedido.libros + c.anterior.libros + c.pedido.completo + c.anterior.completo - c.necLM;
            return h('tr', { class: 'wp-fila', onclick: () => ir(c.nivel) },
              h('td', {}, h('span', { class: 'wp-nivel', style: estiloNivel(c.nivel) }, c.nivel)), h('td', { class: 'num' }, c.total),
              h('td', { class: 'num' }, c.kids ? c.n.dos : ''), h('td', { class: 'num' }, c.kids ? c.n.d1 : ''), h('td', { class: 'num' }, c.kids ? c.n.d2 : ''),
              h('td', { class: 'num' }, h('strong', {}, c.kids ? c.necCompletos : '')), h('td', { class: 'num' }, h('strong', {}, c.necLM)),
              h('td', { class: 'num' }, c.kids ? `${c.pedido.completo + c.pedido.materiales} WP · ${c.pedido.libros} L+M` : `${c.pedido.libros + c.pedido.completo}`),
              h('td', { class: 'num' }, c.kids ? `${c.anterior.completo + c.anterior.materiales} · ${c.anterior.libros}` : `${c.anterior.libros + c.anterior.completo}`),
              h('td', {}, c.kids ? [pillSobra(difC, 'WP'), ' ', pillSobra(difL, 'L+M')] : pillSobra(difL, 'libros')));
          })),
          h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', { class: 'num' }, tot(filas, (c) => c.total)), h('td', {}), h('td', {}), h('td', {}),
            h('td', { class: 'num' }, tot(kids, (c) => c.necCompletos)), h('td', { class: 'num' }, `${tot(kids, (c) => c.necLM)} L+M · ${tot(resto, (c) => c.necLM)} libros`), h('td', {}), h('td', {}), h('td', {})))),
        h('div', { class: 'wp-aviso' }, `⚠ El stock real todavía no se sabe: lo «ya pedido» sale del Excel de principio de curso${revisar ? ` (${plural(revisar, 'apunte por revisar', 'apuntes por revisar')})` : ''}. Cuando se apunten los pedidos con sus facturas de la franquicia (BOOK-WP = completo, BOOK-LM = libro y mochila), todo tiene que cuadrar.`)),
      h('div', { class: 'card', style: 'overflow:auto' }, h('h3', { class: 'sub-titulo' }, '🔔 Estado de cada nivel'),
        h('table', { class: 'wp-tabla' },
          h('thead', {}, h('tr', {}, ['Nivel', 'Packs en uso', 'Disponibles', 'Con un día libre', 'Pedidos / recibidos', 'Entregados', 'Avisos'].map((t) => h('th', {}, t)))),
          h('tbody', {}, filas.map((c) => h('tr', { class: 'wp-fila', onclick: () => ir(c.nivel) },
            h('td', {}, h('span', { class: 'wp-nivel', style: estiloNivel(c.nivel) }, c.nivel)),
            h('td', { class: 'num' }, c.kids ? `${c.enUso} (mín. ${c.necCompletos})` : ''), h('td', { class: 'num' }, c.kids ? (c.disponibles.length ? h('strong', { class: 'wp-ok' }, `🎁 ${c.disponibles.length}`) : '0') : ''),
            h('td', { class: 'num' }, c.kids ? c.huecos.d1.length + c.huecos.d2.length : ''), h('td', { class: 'num' }, c.kids ? `${c.pedidos} / ${c.recibidos}` : ''),
            h('td', { class: 'num' }, `${c.entregados} / ${c.filas.length}`),
            h('td', {}, c.avisos.map((a) => h('span', { class: `pill ${a.t}`, style: 'margin:1px 3px 1px 0' }, a.x)))))))));
  }

  // ---------- acciones ----------
  const guarda = async (fn, ok) => { try { await fn(); if (ok) toast(ok); recargar(); } catch (ex) { toast(ex.message, 'error'); } };
  const parcheEstado = (fila, valor) => { const hoy = hoyISO();
    return valor === 'recibido' ? { pedido: true, pedido_at: fila?.pedido ? fila.pedido_at : hoy, recibido: true, recibido_at: hoy }
      : valor === 'pedido' ? { pedido: true, pedido_at: fila?.pedido_at || hoy, recibido: false, recibido_at: null } : { pedido: false, pedido_at: null, recibido: false, recibido_at: null }; };
  const guardarPack = (c, p, parche) => (p.fila ? api.upd('ac_wp_packs', p.fila.id, parche) : api.ins('ac_wp_packs', { curso_id: curso.id, nivel: c.nivel, numero: p.numero, ...parche }));
  async function marcarTodos(c, que) {
    if (que === 'entregado') {
      const ws = c.filas.filter((w) => !w.entregado); if (!ws.length) { toast('Ya están todos entregados'); return; }
      if (!(await confirmar({ titulo: 'Marcar como entregado', texto: `${plural(ws.length, 'alumno', 'alumnos')} de ${c.nivel} pasan a «entregado».`, ok: 'Marcar' }))) return;
      await guarda(async () => { for (const w of ws) await api.upd('ac_wp_alumnos', w.id, { entregado: true, fecha_entrega: hoyISO() }); }, 'Marcados como entregados');
    } else {
      const ps = [...c.packs.values()].filter((p) => !p.fila?.[que]); if (!ps.length) { toast(`Ya están todos ${que === 'pedido' ? 'pedidos' : 'recibidos'}`); return; }
      if (!(await confirmar({ titulo: `Marcar como ${que}`, texto: `${plural(ps.length, 'pack', 'packs')} de ${c.nivel} pasan a «${que}» con fecha de hoy.`, ok: 'Marcar' }))) return;
      await guarda(async () => { for (const p of ps) await guardarPack(c, p, parcheEstado(p.fila, que)); }, 'Hecho');
    }
  }
  function moverAlumno(c, w) {
    const a = alu.get(w.alumno_id); const dia = w.dia;
    const opciones = [];
    if (dia === 'd1' || dia === 'd2') for (const p of c.huecos[dia]) if (p !== w.pack) opciones.push([String(p), `Pack ${p} · hueco de ${DIA_TXT[dia]}`]);
    for (const p of c.disponibles) opciones.push([String(p.numero), `Pack ${p.numero} · disponible`]);
    const nuevo = Math.max(0, ...c.packs.keys()) + 1; opciones.push([String(nuevo), `Pack ${nuevo} · nuevo`]);
    const d = drawer({ titulo: `Mover a ${nombreDe(a)} (${DIA_TXT[dia] || ''})`, ancho: 460 });
    const s = sel(opciones, opciones[0][0]);
    d.cuerpo.append(h('div', { class: 'form-section' }, campo(`Ahora en el pack ${w.pack || '—'}. Pasa a:`, s, { full: true })));
    d.pie.append(guardarBoton('Mover', async () => {
      if (!(await confirmar({ titulo: 'Mover de pack', texto: `${nombreDe(a)}: pack ${w.pack || '—'} → ${s.value}.`, ok: 'Mover' }))) return;
      d.cerrar();
      await guarda(async () => { const num = Number(s.value); await api.upd('ac_wp_alumnos', w.id, { pack: num }); if (!c.packs.has(num)) await api.ins('ac_wp_packs', { curso_id: curso.id, nivel: c.nivel, numero: num }); }, 'Movido');
    }));
  }

  function chipAlumno(c, w) {
    const a = alu.get(w.alumno_id); const e = c.estado.get(w.alumno_id); const r = c.realDe.get(w.alumno_id);
    return h('span', { class: 'wp-al' + (e ? ` ${e.tipo}` : ''), title: [e?.texto, r ? r.grupos.join(' · ') : '', w.nota].filter(Boolean).join('\n') },
      h('span', {}, nombreDe(a)), e ? h('span', { class: 'wp-al-aviso' }, e.tipo === 'fuera' ? '✕ ya no está' : `→ ${DIA_TXT[r.cat]}`) : null,
      h('button', { type: 'button', class: 'wp-ent' + (w.entregado ? ' si' : ''), disabled: !editor, 'data-t': 'entregado', title: w.entregado ? `Entregado${w.fecha_entrega ? ' el ' + fmtFecha(w.fecha_entrega) : ''} · pulsa para quitarlo` : 'Sin entregar · pulsa para marcarlo',
        onclick: () => guarda(() => api.upd('ac_wp_alumnos', w.id, { entregado: !w.entregado, fecha_entrega: !w.entregado ? hoyISO() : null })) }, w.entregado ? '✓' : '○'),
      editor && c.kids ? h('button', { class: 'wp-mov', type: 'button', title: 'Mover a otro pack', 'aria-label': 'Mover a otro pack', onclick: () => moverAlumno(c, w) }, '⇄') : null);
  }
  const selEstado = (c, p) => { const v = estadoPack(p.fila);
    const s = sel(ESTADO_PACK, v, { class: 'wp-estado ' + (v || 'nada'), disabled: !editor, 'aria-label': `Estado del pack ${p.numero}`,
      title: [p.fila?.pedido ? `Pedido${p.fila.pedido_at ? ' el ' + fmtFecha(p.fila.pedido_at) : ''}` : '', p.fila?.recibido ? `Recibido${p.fila.recibido_at ? ' el ' + fmtFecha(p.fila.recibido_at) : ''}` : ''].filter(Boolean).join(' · ') || 'Sin pedir' });
    s.addEventListener('change', () => guarda(() => guardarPack(c, p, parcheEstado(p.fila, s.value)))); return s; };
  // quién estuvo antes en un pack o hueco libre (del registro: al salir, moverse de pack o cambiar de día)
  const motivo = (t) => { if (/: sale/.test(t)) return 'baja o cambio de nivel'; const m = /cambia de ([^·]+?) a ([^·]+?)(?: ·|$)/.exec(t); const mv = /pack \d+ → (\d+|sin pack)/.exec(t);
    return [m ? `pasó de ${m[1].trim()} a ${m[2].trim()}` : '', mv ? `se fue al pack ${mv[1]}` : ''].filter(Boolean).join(' y ') || 'cambio'; };
  const antes = (nivel, numero) => registro.filter((r) => r.nivel === nivel && r.pack_deja === numero).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const textoAntes = (nivel, numero) => { const l = antes(nivel, numero);
    return l.length ? 'Antes en este pack:\n' + l.map((r) => `· ${r.texto.split(':')[0]} — ${motivo(r.texto)} (${fmtFecha(r.fecha)})`).join('\n') : 'Libre desde el principio de curso (en el listado no había nadie)'; };
  const huboAlguien = (nivel, numero) => antes(nivel, numero).length > 0;
  // asignar un alumno a un hueco libre o a un pack disponible: los que no tienen pack y los que están solos en otro pack (ese pack queda disponible)
  function asignarHueco(c, p, dia) {
    const cand = [];
    for (const x of c.sinAsignar) if (x.cat && (!dia || x.cat === dia)) cand.push({ id: 'n:' + x.alumno.id, txt: `${nombreDe(x.alumno)} · ${DIA_TXT[x.cat]} · sin pack`, x });
    for (const q of c.uno) { if (q.numero === p.numero || q.ws.length !== 1) continue; const w = q.ws[0]; if (dia && w.dia !== dia) continue;
      cand.push({ id: 'w:' + w.id, txt: `${nombreDe(alu.get(w.alumno_id))} · ${DIA_TXT[w.dia]} · solo en el pack ${q.numero} (quedaría disponible)`, w }); }
    if (!dia) for (const q of c.dos) { if (q.ws.length !== 1) continue; const w = q.ws[0]; cand.push({ id: 'w:' + w.id, txt: `${nombreDe(alu.get(w.alumno_id))} · 2 días · pack ${q.numero} (quedaría disponible)`, w }); }
    if (!cand.length) { toast(dia ? `No hay nadie de ${DIA_TXT[dia]} sin pack o solo en otro pack.` : 'No hay nadie para este pack.', 'error'); return; }
    const d = drawer({ titulo: `${dia ? `Hueco de ${DIA_TXT[dia]}` : 'Pack disponible'} · pack ${p.numero} · ${c.nivel}`, ancho: 520 });
    const s2 = sel(cand.map((k) => [k.id, k.txt]), cand[0].id);
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Quién va a este pack', s2, { full: true }),
      h('p', { class: 'small muted full', style: 'white-space:pre-line' }, textoAntes(c.nivel, p.numero, dia))));
    d.pie.append(guardarBoton('Asignar', async () => {
      const k = cand.find((z) => z.id === s2.value); if (!k) return;
      if (!(await confirmar({ titulo: 'Asignar al pack', texto: `${k.txt.split(' · ')[0]} → pack ${p.numero} de ${c.nivel}.`, ok: 'Asignar' }))) return;
      d.cerrar();
      await guarda(async () => {
        if (k.w) await api.upd('ac_wp_alumnos', k.w.id, { pack: p.numero });
        else await api.ins('ac_wp_alumnos', { curso_id: curso.id, alumno_id: k.x.alumno.id, nivel: c.nivel, pack: p.numero, dia: k.x.cat });
        if (!p.fila) await api.ins('ac_wp_packs', { curso_id: curso.id, nivel: c.nivel, numero: p.numero });
      }, 'Asignado');
    }));
  }
  const libreCelda = (c, p, dia) => h(editor ? 'button' : 'span', { type: editor ? 'button' : undefined, class: 'wp-libre' + (huboAlguien(c.nivel, p.numero) ? ' antes' : ''), title: textoAntes(c.nivel, p.numero, dia) + (editor ? '\n\nPulsa para asignar a alguien' : ''),
    onclick: editor ? () => asignarHueco(c, p, dia) : null }, `🎁 ${DIA_TXT[dia]} libre`, huboAlguien(c.nivel, p.numero) ? h('span', { class: 'wp-antes' }, ' ⓘ') : null);

  function vistaNivel(c) {
    const tarjetas = h('div', { class: 'wp-cards' },
      h('div', { class: 'card wp-kpi' }, h('div', { class: 'muted small' }, 'Alumnos ahora'), h('div', { class: 'wp-num' }, c.total),
        c.kids ? h('div', { class: 'small' }, `${c.n.dos} de 2 días · ${c.n.d1} Día 1 · ${c.n.d2} Día 2`) : null),
      c.kids ? h('div', { class: 'card wp-kpi' }, h('div', { class: 'muted small' }, 'Packs'), h('div', { class: 'wp-num' }, c.enUso), h('div', { class: 'small' }, `en uso · mínimo con esta matrícula: ${c.necCompletos}`),
        c.disponibles.length ? pill(plural(c.disponibles.length, 'disponible', 'disponibles'), 'ok') : null) : null,
      h('div', { class: 'card wp-kpi' }, h('div', { class: 'muted small' }, 'Pedir con esta matrícula'), h('div', { class: 'wp-num' }, c.kids ? `${c.necCompletos} + ${c.necLM}` : c.necLM), h('div', { class: 'small' }, c.kids ? 'WP completos + solo L+M' : 'libros')),
      h('div', { class: 'card wp-kpi' }, h('div', { class: 'muted small' }, 'Entregados'), h('div', { class: 'wp-num' }, `${c.entregados} / ${c.filas.length}`), c.kids ? h('div', { class: 'small' }, `packs pedidos ${c.pedidos} · recibidos ${c.recibidos}`) : null));
    const avisos = c.avisos.length || c.conflictos.length ? h('div', { class: 'wp-alarmas' }, '🔔 ', c.avisos.map((a) => h('span', { class: `pill ${a.t}` }, a.x)),
      c.conflictos.length ? h('div', { class: 'small' }, c.conflictos.map((k) => `⚠ Pack ${k.pack}: ${k.texto}`).join(' · ')) : null) : null;
    const disponibles = c.kids && c.disponibles.length ? h('div', { class: 'wp-disp-banner' }, h('strong', {}, '🎁 PACK DISPONIBLE'),
      c.disponibles.map((p) => h('span', { class: 'wp-disp-chip grande', style: estiloNivel(c.nivel), title: textoAntes(c.nivel, p.numero, null) + '\n\nLo ocupa solo el próximo alumno que entre' + (editor ? ', o pulsa «Asignar».' : '.') },
        `Pack ${p.numero}`, huboAlguien(c.nivel, p.numero) ? h('span', { class: 'wp-antes' }, 'ⓘ') : null, selEstado(c, p),
        editor ? h('button', { type: 'button', class: 'btn tiny', onclick: () => asignarHueco(c, p, null) }, 'Asignar') : null)),
      h('div', { class: 'small' }, 'Se quedaron libres por bajas o cambios. El próximo alumno nuevo de este nivel lo ocupa solo.')) : null;
    const masivo = editor ? h('div', { class: 'ac-fila wp-masivo' }, h('span', { class: 'small muted' }, 'Marcar todos los que falten como:'),
      c.kids ? h('button', { class: 'btn small', type: 'button', onclick: () => marcarTodos(c, 'pedido') }, '📦 Pedidos') : null,
      c.kids ? h('button', { class: 'btn small', type: 'button', onclick: () => marcarTodos(c, 'recibido') }, '✅ Recibidos') : null,
      h('button', { class: 'btn small', type: 'button', onclick: () => marcarTodos(c, 'entregado') }, '🤝 Entregados'),
      h('span', { class: 'small muted' }, '· en cada pack, su estado; en cada alumno, ✓ = entregado')) : null;
    let zonas;
    if (c.kids) {
      const fila2 = (p) => h('tr', { class: c.conflictos.some((k) => k.pack === p.numero) ? 'choque' : '' }, h('td', { class: 'num' }, h('strong', {}, p.numero)), h('td', {}, p.ws.map((w) => chipAlumno(c, w))), h('td', {}, selEstado(c, p)));
      const fila1 = (p) => { const d1 = p.ws.filter((w) => w.dia === 'd1'); const d2 = p.ws.filter((w) => w.dia !== 'd1');
        return h('tr', { class: c.conflictos.some((k) => k.pack === p.numero) ? 'choque' : (!d1.length || !d2.length ? 'hueco' : '') },
          h('td', { class: 'num' }, h('strong', {}, p.numero)), h('td', {}, d1.length ? d1.map((w) => chipAlumno(c, w)) : libreCelda(c, p, 'd1')), h('td', {}, d2.length ? d2.map((w) => chipAlumno(c, w)) : libreCelda(c, p, 'd2')), h('td', {}, selEstado(c, p))); };
      zonas = h('div', { class: 'wp-zonas' },
        h('div', { class: 'card wp-zona dos', 'data-zona': 'dos' }, h('h3', { class: 'sub-titulo' }, `🟢 Vienen 2 días · pack propio (${c.dos.length})`),
          h('table', { class: 'wp-tabla wp-packs' }, h('thead', {}, h('tr', {}, h('th', {}, 'Pack'), h('th', {}, 'Alumno'), h('th', {}, 'Estado del pack'))), h('tbody', {}, c.dos.map(fila2)))),
        h('div', { class: 'card wp-zona uno', 'data-zona': 'uno' }, h('h3', { class: 'sub-titulo' }, `🔵 Vienen 1 día · comparten pack (${c.uno.length} packs${c.huecos.d1.length + c.huecos.d2.length ? `, ${c.huecos.d1.length + c.huecos.d2.length} con un día libre` : ''})`),
          h('table', { class: 'wp-tabla wp-packs' }, h('thead', {}, h('tr', {}, h('th', {}, 'Pack'), h('th', {}, 'Día 1 (L-M · Elvira)'), h('th', {}, 'Día 2 (X-J-V · Fedac)'), h('th', {}, 'Estado del pack'))), h('tbody', {}, c.uno.map(fila1)))),
        c.sinAsignar.length ? h('div', { class: 'card wp-sin' }, h('strong', {}, `Matriculados sin pack (${c.sinAsignar.length}): `),
          c.sinAsignar.map((x) => h('span', { class: 'wp-al sinpack', title: x.grupos.join(' · ') }, nombreDe(x.alumno), ' ', h('span', { class: 'wp-tag' }, x.cat ? DIA_TXT[x.cat] : 'sin día'))),
          h('div', { class: 'small muted' }, 'Se asignan solos al abrir Welcome Packs alguien que pueda editar Stocks.')) : null);
    } else {
      zonas = h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, `📚 Alumnos de ${c.nivel} (${c.filas.length})`), h('div', { class: 'wp-lista' }, c.filas.map((w) => chipAlumno(c, w))),
        c.sinAsignar.length ? h('div', { class: 'wp-sin' }, h('strong', {}, `Sin apuntar (${c.sinAsignar.length}): `), c.sinAsignar.map((x) => h('span', { class: 'wp-al sinpack' }, nombreDe(x.alumno)))) : null);
    }
    return h('div', { class: 'wp-nivel-vista', style: estiloNivel(c.nivel) }, tarjetas, avisos, disponibles, masivo, zonas, vistaStock(c), vistaRegistro(c.nivel));
  }

  // ---------- stock: apuntes por nivel (enlazables a la factura de la franquicia) ----------
  let gastosCache = null;
  const gastosFranquicia = async () => gastosCache || (gastosCache = (await supabase.from('gastos').select('id,fecha_factura,empresa,factura_nr,concepto,cantidad').eq('curso_id', curso.id).ilike('empresa', '%english house%').order('fecha_factura', { ascending: false })).data || []);
  function vistaStock(c) {
    const lista = movs.filter((m) => m.nivel === c.nivel).sort((a, b) => a.fecha.localeCompare(b.fecha));
    return h('div', { class: 'card' }, h('div', { class: 'ac-fila', style: 'justify-content:space-between' }, h('h3', { class: 'sub-titulo' }, `🗃 Stock y pedidos de ${c.nivel}`),
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => abrirMov(c.nivel, null) }, '＋ Apunte (pedido, stock, ajuste)') : null),
      h('div', { class: 'small muted' }, `Completos ${c.stock.completo} · materiales sueltos ${c.stock.materiales} · L+M ${c.stock.libros}`),
      lista.length ? h('table', { class: 'wp-tabla' }, h('tbody', {}, lista.map((m) => h('tr', { class: 'wp-fila' + (m.revisar ? ' revisar' : ''), onclick: editor ? () => abrirMov(c.nivel, m) : null },
        h('td', {}, fmtFecha(m.fecha)), h('td', {}, TIPO_TXT[m.tipo]), h('td', { class: 'num' }, h('strong', {}, signo(m.cantidad))), h('td', {}, ART_CORTO[m.articulo]),
        h('td', { class: 'small' }, m.nota || ''), h('td', { class: 'small' }, m.gasto_id ? '🧾 factura' : ''), h('td', {}, m.revisar ? pill('revisar', 'warn') : ''))))) : h('div', { class: 'muted small' }, 'Sin apuntes todavía.'));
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
      h('p', { class: 'small muted full' }, 'En las facturas: «BOOK-WP» = pack completo; «BOOK-LM» = solo libro y mochila (L+M); sin nivel = libros de Teens/Adults. Los precios de la factura son sin IVA. Para corregir el stock tras un recuento, apunta un ajuste con la diferencia (+ o −).')));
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
    const filtro = sel([['', 'Todo'], ['comentario', 'Solo comentarios'], ['cambio', 'Solo cambios']], leerV('wp.reg.f', ''), { 'aria-label': 'Ver' });
    const lista = h('div', { class: 'wp-reg' });
    const pintarL = () => { const f = filtro.value || ''; guardarV('wp.reg.f', f);
      const it = deEste.filter((r) => !f || r.tipo === f);
      clear(lista, it.length ? it.map((r) => h('div', { class: 'wp-reg-l ' + r.tipo + (/DISPONIBLE/.test(r.texto) ? ' disp' : '') }, h('span', { class: 'muted small' }, fmtFecha(r.fecha)),
        nivel === undefined ? h('span', { class: 'wp-tag', style: r.nivel ? `background:${colores(r.nivel)[0]};color:${colores(r.nivel)[1]}` : '' }, r.nivel || 'General') : null,
        h('span', { class: 'wp-tag ' + r.tipo }, r.tipo === 'cambio' ? 'cambio' : '💬'), h('span', {}, r.texto))) : h('div', { class: 'muted small' }, 'Nada todavía.')); };
    filtro.addEventListener('change', pintarL); pintarL();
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
