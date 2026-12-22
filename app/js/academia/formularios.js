// Formularios públicos (sustituyen a los de Google): la definición vive en ac_formularios, las familias los rellenan en la web
// aparte (carpeta forms/) y aquí el personal ve las respuestas y las procesa. Para añadir un formulario nuevo basta crearlo
// aquí («+ Nuevo formulario»); si necesita un procesado especial (como las tutorías) se añade a PROCESADORES.
import { h, clear, cargando, toast, confirmar, fmtFecha, hoyISO, normalizar } from '../ui.js';
import { FORMULARIOS_URL } from '../config.js';
import * as api from './api.js';
import * as subcapas from '../subcapas.js';
import { abrirFactura } from '../factura-archivo.js';
import { campo, area, fecha, sel, drawer, cabecera, tabla, pill, nombreAlumno, guardarBoton, buscadorAlumno, refrescar } from './kit.js';
import { abrirEditor, slugDe } from './formeditor.js';
import { PLANTILLAS, FAMILIAS, nomFam, cargarFamilias, renombrarFamilia } from './formplantillas.js';
import { corrige, tieneCorrecta } from './formrender.js';

const ABREV = { Lunes: 'Lun', Martes: 'Mar', 'Miércoles': 'Mié', Jueves: 'Jue', Viernes: 'Vie', 'Sábado': 'Sáb', Domingo: 'Dom' };
const IDX = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
const SIN_FAMILIA = '__sin';
const TODAS = '*';
// copia para una nueva edición: mismo formulario, año siguiente (y el año del título si lo lleva); queda desactivado hasta revisarlo
export function duplicarBase(f) {
  // desde una plantilla: mismo título y columnas, sin año (se pone al guardar la edición)
  if (f.plantilla) return { ...f, slug: '', plantilla: false, activo: false, anio: null, id: undefined, plantilla_id: f.id };
  const anio = f.anio ? f.anio + 1 : null;
  const titulo = anio && f.titulo.includes(String(f.anio)) ? f.titulo.replaceAll(String(f.anio), String(anio)) : `Copia de ${f.titulo}`;
  return { ...f, slug: '', titulo, anio, plantilla: false, activo: false, id: undefined };
}
// estadísticas por familia y año: ediciones, respuestas, estado y nota media (útil para comparar un año con otro)
function estadisticas(forms, respPorForm, { familia }) {
  const d = drawer({ titulo: `Estadísticas${FAMILIAS.includes(familia) ? ' · ' + nomFam(familia) : ''}`, ancho: 760 });
  const grupos = new Map();
  for (const f of forms.filter((x) => !x.plantilla)) {
    const k = `${f.familia || 'Sin familia'}|${f.anio || ''}`;
    const g = grupos.get(k) || { fam: nomFam(f.familia) || 'Sin familia', anio: f.anio || null, forms: 0, resp: 0, proc: 0, desc: 0, nuevas: 0, pts: 0, max: 0, tests: 0 };
    g.forms++;
    for (const r of respPorForm.get(f.id) || []) { g.resp++; if (r.estado === 'procesada') g.proc++; else if (r.estado === 'descartada') g.desc++; else g.nuevas++; if (r.puntuacion_max) { g.pts += r.puntuacion / r.puntuacion_max; g.tests++; } }
    grupos.set(k, g);
  }
  const filas = [...grupos.values()].sort((a, b) => a.fam.localeCompare(b.fam) || (b.anio || 0) - (a.anio || 0));
  const tot = (k) => filas.reduce((s, g) => s + g[k], 0);
  d.cuerpo.append(h('p', { class: 'muted small' }, 'Cada fila suma todos los formularios de esa familia y año (las plantillas no cuentan). Respeta el filtro de familia y año de la lista.'),
    tabla([
      { t: 'Familia', v: (g) => g.fam }, { t: 'Año', v: (g) => g.anio || '—' }, { t: 'Formularios', v: (g) => g.forms },
      { t: 'Respuestas', v: (g) => g.resp }, { t: 'Procesadas', v: (g) => g.proc }, { t: 'Sin procesar', v: (g) => g.nuevas }, { t: 'Descartadas', v: (g) => g.desc },
      { t: 'Nota media', v: (g) => (g.tests ? `${Math.round((g.pts / g.tests) * 100)} %` : '—') },
    ], filas, { vacio: 'Todavía no hay formularios con respuestas.' }),
    h('p', { class: 'small' }, `Total: ${tot('forms')} formularios · ${tot('resp')} respuestas.`));
  d.pie.append(h('span'), h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cerrar'));
}
export const urlFormulario = (f) => `${FORMULARIOS_URL}/${f.slug}`;

// ---------- presentación de valores ----------
function resumenRejilla(v) {
  const por = new Map();
  for (const x of v || []) (por.get(x.c) || por.set(x.c, []).get(x.c)).push(x.f);
  return [...por].map(([c, fs]) => `${ABREV[c] || c} ${fs.sort().join(', ')}`).join(' · ');
}
export function textoValor(c, v) {
  if (v === undefined || v === null || v === '') return '';
  if (c.tipo === 'rejilla') return resumenRejilla(v);
  if (Array.isArray(v)) return v.join(', ');
  if (c.tipo === 'acepto') return v ? 'Sí' : 'No';
  if (c.tipo === 'fecha') return fmtFecha(v);
  return String(v);
}

// ---------- coincidencia de alumno por nombre (en cualquier orden); null si no hay coincidencia clara ----------
export function mejorAlumno(texto, alumnos) {
  const q = new Set(normalizar(texto).split(/[\s,]+/).filter((w) => w.length > 1 && w !== 'y' && w !== 'de'));
  if (!q.size) return null;
  let mejor = null; let top = 0; let empate = false;
  for (const a of alumnos) {
    const toks = normalizar(`${a.nombre} ${a.apellidos}`).split(/\s+/).filter((w) => w.length > 1);
    if (!toks.length) continue;
    const comunes = toks.filter((w) => q.has(w)).length;
    const score = comunes / toks.length;
    if (comunes >= 2 && score > top + 1e-9) { top = score; mejor = a; empate = false; } else if (comunes >= 2 && Math.abs(score - top) < 1e-9) empate = true;
  }
  return top >= 0.6 && !empate ? mejor : null;
}
function proximaFecha(dia) {
  const n = IDX[normalizar(dia)]; if (n === undefined) return hoyISO();
  const d = new Date(); d.setHours(12, 0, 0, 0);
  do { d.setDate(d.getDate() + 1); } while (d.getDay() !== n);
  return d.toISOString().slice(0, 10);
}

// ---------- procesadores por tipo de formulario ----------
// Cada uno aporta un panel en la ficha de la respuesta y devuelve una función que la procesa (o null si no hay nada que crear).
const PROCESADORES = {
  tutoria: {
    panel(r, { alumnos, profes, curso }) {
      const d = r.datos; const sugerido = r.alumno || mejorAlumno(d.alumno, alumnos); const primera = (d.disponibilidad || [])[0];
      const F = { al: buscadorAlumno(alumnos, { valorId: sugerido?.id }), fecha: fecha(primera ? proximaFecha(primera.c) : hoyISO()), hora: h('input', { type: 'time', value: primera?.f || '' }),
        prof: sel(profes.filter((p) => p.activa).map((p) => [p.id, p.nombre]), '', { vacio: '—' }), formato: sel([['presencial', 'Presencial'], ['telefono', 'Teléfono'], ['online', 'Online']], 'presencial'),
        motivo: area([d.tema, d.asiste === 'Sí' ? 'Quieren que asista la profesora.' : ''].filter(Boolean).join('\n')) };
      const nodo = h('div', {}, h('h3', { style: 'font-size:15px;margin:16px 0 6px' }, 'Crear la tutoría'),
        h('div', { class: 'form-section' }, campo('Alumno', F.al, { full: true, req: true }), campo('Fecha', F.fecha), campo('Hora', F.hora), campo('Profesora', F.prof), campo('Formato', F.formato), campo('Motivo', F.motivo, { full: true })),
        h('div', { class: 'small muted' }, sugerido ? 'Alumno propuesto por coincidencia de nombre: compruébalo.' : 'No se ha encontrado el alumno con claridad: elígelo de la lista.'));
      const procesar = async () => {
        const al = F.al.getAlumno(); if (!al) throw new Error('Elige un alumno de la lista.');
        const tut = await api.ins('ac_tutorias', { alumno_id: al.id, curso_id: curso.id, fecha: F.fecha.value || hoyISO(), hora: F.hora.value || null, profesora_id: F.prof.value || null, formato: F.formato.value, estado: 'pendiente', motivo: F.motivo.value.trim() || null });
        return { alumno_id: al.id, ref_tabla: 'ac_tutorias', ref_id: tut.id };
      };
      return { nodo, procesar, boton: 'Crear tutoría' };
    },
  },
};
const panelGenerico = (r, { alumnos }) => {
  const F = { al: buscadorAlumno(alumnos, { valorId: r.alumno?.id }), notas: area(r.notas) };
  return { nodo: h('div', {}, h('h3', { style: 'font-size:15px;margin:16px 0 6px' }, 'Procesar'), h('div', { class: 'form-section' }, campo('Alumno (opcional)', F.al, { full: true }), campo('Notas', F.notas, { full: true }))),
    procesar: async () => ({ alumno_id: F.al.getAlumno()?.id || null, notas: F.notas.value.trim() || null }), boton: 'Marcar como procesada' };
};

// ---------- columnas propias de las respuestas (no salen en el formulario público) ----------
// columnas: [{ id, etiqueta, tipo: texto|importe|casilla|opciones, opciones?, color? (casilla), pago? (casilla que marca «pagado»), defecto? (importe) }]
export const COLORES = { verde: 'Verde', amarillo: 'Amarillo', rojo: 'Rojo', gris: 'Gris', azul: 'Azul' };
const valorExtra = (r, c) => { const v = r.extra?.[c.id]; return v === undefined || v === null || v === '' ? (c.tipo === 'importe' && c.defecto != null ? Number(c.defecto) : (c.tipo === 'casilla' ? false : '')) : v; };
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const euros = (n) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: n % 1 ? 2 : 0 });
// color de la fila: la última casilla marcada que tenga color manda (así «Problema» o «No viene» pesan más que «Confirmado» o «Pagado»);
// si el formulario usa colores o pagos y no hay ninguna marcada, la fila queda pendiente (amarillo)
export function colorFila(form, r) {
  const cols = form.columnas || [];
  const cas = cols.filter((c) => c.tipo === 'casilla' && (c.color || c.pago));
  if (!cas.length) return '';
  for (const c of [...cas].reverse()) if (c.color && valorExtra(r, c) === true) return c.color;
  const pago = cas.find((c) => c.pago);
  if (pago && valorExtra(r, pago) === true) return pago.color || 'verde';
  return 'amarillo';
}
// importes de un formulario: previsto (todas las respuestas no descartadas) y cobrado (las que tienen la casilla de pago marcada)
export function totalesPago(form, resp) {
  const imp = (form.columnas || []).find((c) => c.tipo === 'importe'); if (!imp) return null;
  const pago = (form.columnas || []).find((c) => c.tipo === 'casilla' && c.pago);
  const vivas = resp.filter((r) => r.estado !== 'descartada');
  const previsto = vivas.reduce((t, r) => t + num(valorExtra(r, imp)), 0);
  const cobrado = pago ? vivas.filter((r) => valorExtra(r, pago) === true).reduce((t, r) => t + num(valorExtra(r, imp)), 0) : null;
  const pagados = pago ? vivas.filter((r) => valorExtra(r, pago) === true).length : null;
  return { previsto, cobrado, pagados, total: vivas.length };
}

// ---------- vista: cuadrícula de formularios -> respuestas del que se abra ----------
export async function renderFormularios(vista, ctx) {
  // se pinta dentro de un contenedor propio: la app puede mover el contenido de «vista» a la página y así los repintados siguen viéndose
  const view = h('div'); clear(vista, view);
  clear(view, cargando());
  const curso = ctx.cursoActual();
  const [forms, alumnos, profes] = await Promise.all([api.formularios(), api.alumnos(), api.profesoras(), cargarFamilias()]);
  const editor = ctx.edita('ac_formularios');
  const recargar = () => { api.invalidar(); refrescar(); };
  const volver = (guardado) => { if (guardado) api.invalidar(); refrescar(); };
  if (!forms.length && !editor) { clear(view, cabecera('Formularios', 'Aún no hay formularios.')); return; }
  const respPorForm = new Map(await Promise.all(forms.map(async (f) => [f.id, await api.formRespuestas(f.id)])));
  // gastos de cada formulario (0183): se suman en las tarjetas, en la plantilla y en las respuestas, con el balance
  const gastos = await api.formGastos().catch(() => []);
  const gastosDe = (ids) => gastos.filter((g) => ids.includes(g.formulario_id));
  const totalGastos = (ids) => gastosDe(ids).reduce((t, g) => t + num(g.importe), 0);
  // ingresos para el balance: lo cobrado si el formulario tiene casilla de pago; si no, lo previsto
  const ingresosDe = (fs) => fs.reduce((t, x) => { const tp = totalesPago(x, respPorForm.get(x.id) || []); return t + (tp ? (tp.cobrado ?? tp.previsto) : 0); }, 0);
  const balanceDe = (fs) => ingresosDe(fs) - totalGastos(fs.map((x) => x.id));
  // balance económico (ingresos, gastos y balance): se elige por formulario (config.balance; si no se ha elegido, sí lleva)
  const conBalance = (f) => f?.config?.balance !== false;
  // marcar/desmarcar: en una plantilla se aplica a ella y a todas sus ediciones; en una edición, solo a esa
  const cambiarBalance = async (f) => {
    const valor = !conBalance(f); const fs = f.plantilla ? [f, ...ediciones(f)] : [f];
    const quien = `«${f.titulo}»${f.plantilla ? ` y sus ${fs.length - 1} ${fs.length === 2 ? 'edición' : 'ediciones'}` : ''}`;
    if (!(await confirmar(valor ? { titulo: 'Poner balance económico', texto: `Se verán ingresos, gastos y balance en ${quien}.`, ok: 'Poner balance' } : { titulo: 'Quitar balance económico', texto: `Dejarán de verse ingresos, gastos y balance en ${quien}. Los gastos ya apuntados no se borran: si vuelves a ponerlo, reaparecen.`, ok: 'Quitar balance' }))) return;
    try { for (const x of fs) { const config = { ...(x.config || {}), balance: valor }; await api.upd('ac_formularios', x.id, { config }); x.config = config; } toast(valor ? 'Con balance económico' : 'Sin balance económico'); pintarTodo(); }
    catch (ex) { toast(ex.message, 'error'); }
  };
  const botonBalance = (f) => (editor ? h('button', { class: 'btn small', type: 'button', title: 'Elegir si este formulario lleva ingresos, gastos y balance', onclick: () => cambiarBalance(f) }, conBalance(f) ? '💶 Con balance' : '💶 Sin balance') : null);
  const claseBal = (b) => (b > 0 ? 'pos' : b < 0 ? 'neg' : '');
  const nuevas = (f) => (respPorForm.get(f.id) || []).filter((r) => r.estado === 'nueva' && !r.visto_at).length;
  const st = { estado: sessionStorage.getItem('ac_form_estado') ?? '', familia: sessionStorage.getItem('ac_form_fam') || '', anio: sessionStorage.getItem('ac_form_anio') || '', ver: sessionStorage.getItem('ac_form_ver') || 'agrupado' };
  let actual = forms.find((f) => f.id === sessionStorage.getItem('ac_form_abierto')) || null; // null = cuadrícula
  const abrirForm = (f) => { paso(f, st.familia); actual = f; if (f) sessionStorage.setItem('ac_form_abierto', f.id); else sessionStorage.removeItem('ac_form_abierto'); pintarTodo(); };

  const enFamilia = (f) => !st.familia || st.familia === TODAS || (st.familia === SIN_FAMILIA ? !f.familia : f.familia === st.familia);
  const enAnio = (f) => !st.anio || (st.anio === SIN_FAMILIA ? !f.anio : String(f.anio) === st.anio);
  const ediciones = (pl) => forms.filter((x) => !x.plantilla && x.plantilla_id === pl.id);
  const esSuelto = (f) => !f.plantilla && !(f.plantilla_id && forms.some((x) => x.id === f.plantilla_id));
  // agrupado: plantillas (con alguna edición del año elegido, si hay año) y formularios sin plantilla; ediciones: todas planas; activos: solo los abiertos
  const enFiltros = (f) => enFamilia(f) && (st.ver === 'agrupado' ? (f.plantilla ? (!st.anio || ediciones(f).some(enAnio)) : esSuelto(f) && enAnio(f))
    : !f.plantilla && enAnio(f) && (st.ver !== 'activos' || f.activo));
  const deTarjeta = (f) => (f.plantilla ? ediciones(f).filter(enAnio) : [f]); // formularios cuyas respuestas suma la tarjeta
  // subcapas (familias → familia → formulario → edición): la flecha ← del navegador vuelve a la pantalla anterior; pinchar la pestaña, a las familias
  const ponerSt = (a, fam) => { actual = a; if (a) sessionStorage.setItem('ac_form_abierto', a.id); else sessionStorage.removeItem('ac_form_abierto'); st.familia = fam; sessionStorage.setItem('ac_form_fam', fam); pintarTodo(); };
  // cada cambio de pantalla es un paso del historial (como en un navegador); la vuelta atrás no añade pasos
  function paso(a2, fam2) { const a = actual, fam = st.familia; if ((a?.id || '') === (a2?.id || '') && fam === fam2) return; subcapas.entrar(() => ponerSt(a, fam)); }
  subcapas.alOrigen(() => ponerSt(null, ''));
  const guardaSt = (k, ses) => (e) => { st[k] = e.target.value; sessionStorage.setItem(ses, st[k]); pintarTodo(); };

  function pintarTodo() { if (!actual) { if (st.familia) pintarRejilla(); else pintarFamilias(); } else if (actual.plantilla) pintarPlantilla(); else pintarRespuestas(); }

  // --- familias (primer nivel) ---
  const irFamilia = (fam) => { paso(actual, fam); st.familia = fam; sessionStorage.setItem('ac_form_fam', fam); pintarTodo(); };
  function pintarFamilias() {
    const de = (fam) => forms.filter((f) => (fam === TODAS ? true : fam === SIN_FAMILIA ? !f.familia : f.familia === fam));
    const nombres = [...new Set([...FAMILIAS, ...forms.map((f) => f.familia).filter(Boolean)])].filter((x) => de(x).length);
    const tarjeta = (fam, titulo) => {
      const fs = de(fam), n = fs.reduce((t, f) => t + nuevas(f), 0), activos = fs.filter((f) => f.activo && !f.plantilla).length;
      return h('button', { class: 'fm-card fm-carpeta' + (n ? ' hay-nuevas' : ''), type: 'button', 'data-familia': fam, onclick: () => irFamilia(fam) },
        h('strong', { class: 'fm-tit' }, '📁 ', titulo),
        h('div', { class: 'fm-badges' }, h('span', { class: 'fm-b nuevas' + (n ? ' on' : ''), title: 'Respuestas nuevas sin abrir' }, '🔔 ', String(n)),
          h('span', { class: 'fm-b' }, `${fs.length} ${fs.length === 1 ? 'formulario' : 'formularios'}`), h('span', { class: 'fm-b' }, `${activos} ${activos === 1 ? 'activo' : 'activos'}`)));
    };
    clear(view, cabecera('Formularios', 'Elige una familia',
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => nuevoDesdePlantilla(view, forms.filter((f) => f.plantilla), { ctx, volver, familia: '' }) }, '+ Nuevo formulario') : null,
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => renombrarCarpetas(FAMILIAS.filter((x) => nombres.includes(x)), recargar) }, '✎ Cambiar nombres') : null),
      h('div', { class: 'fm-rejilla' }, nombres.map((x) => tarjeta(x, nomFam(x))), de(SIN_FAMILIA).length ? tarjeta(SIN_FAMILIA, 'Sin familia') : null, tarjeta(TODAS, 'Todos los formularios')));
  }

  // --- cuadrícula ---
  function pintarRejilla() {
    const cuentaFam = (fam) => forms.filter((f) => (fam === SIN_FAMILIA ? !f.familia : f.familia === fam)).length;
    const anios = [...new Set(forms.map((f) => f.anio).filter(Boolean))].sort((a, b) => b - a);
    const cuentaAnio = (a) => forms.filter((f) => (a === SIN_FAMILIA ? !f.anio : String(f.anio) === String(a))).length;
    const selFamilia = sel([[TODAS, `Todas las familias (${forms.length})`], ...FAMILIAS.map((x) => [x, `${nomFam(x)} (${cuentaFam(x)})`]), ...(forms.some((f) => !f.familia) ? [[SIN_FAMILIA, `Sin familia (${cuentaFam(SIN_FAMILIA)})`]] : [])], st.familia, { onchange: guardaSt('familia', 'ac_form_fam'), 'aria-label': 'Familia' });
    const selAnio = sel([['', 'Todos los años'], ...anios.map((a) => [String(a), `${a} (${cuentaAnio(a)})`]), ...(forms.some((f) => !f.anio) && anios.length ? [[SIN_FAMILIA, `Sin año (${cuentaAnio(SIN_FAMILIA)})`]] : [])], st.anio, { onchange: guardaSt('anio', 'ac_form_anio'), 'aria-label': 'Año' });
    const selVer = sel([['agrupado', 'Plantillas con sus ediciones'], ['ediciones', 'Todas las ediciones'], ['activos', 'Solo los activos']], st.ver, { onchange: guardaSt('ver', 'ac_form_ver'), 'aria-label': 'Qué ver' });
    const nuevasT = (f) => deTarjeta(f).reduce((t, x) => t + nuevas(x), 0);
    const vis = forms.filter(enFiltros).sort((a, b) => (nuevasT(b) - nuevasT(a)) || (!!b.activo - !!a.activo) || (b.anio || 0) - (a.anio || 0) || a.titulo.localeCompare(b.titulo));
    const tarjeta = (f) => {
      const eds = deTarjeta(f); const resp = eds.flatMap((x) => respPorForm.get(x.id) || []); const n = eds.reduce((t, x) => t + nuevas(x), 0);
      const tps = eds.map((x) => totalesPago(x, respPorForm.get(x.id) || [])).filter(Boolean);
      const tp = tps.length ? { previsto: tps.reduce((t, x) => t + x.previsto, 0), cobrado: tps.some((x) => x.cobrado !== null) ? tps.reduce((t, x) => t + (x.cobrado || 0), 0) : null, pagados: tps.reduce((t, x) => t + (x.pagados || 0), 0), total: tps.reduce((t, x) => t + x.total, 0) } : null;
      const activa = f.plantilla && eds.some((x) => x.activo);
      return h('button', { class: 'fm-card' + (f.plantilla ? ' plantilla' : '') + (n ? ' hay-nuevas' : ''), type: 'button', 'data-form': f.slug, onclick: () => abrirForm(f) },
        h('div', { class: 'fm-card-top' }, h('span', { class: 'fm-fam' }, [nomFam(f.familia) || 'Sin familia', f.anio].filter(Boolean).join(' · ')),
          f.plantilla ? h('span', { class: 'pill' + (activa ? ' ok' : '') }, `${eds.length} ${eds.length === 1 ? 'edición' : 'ediciones'}${activa ? ' · activa' : ''}`) : (f.activo ? h('span', { class: 'pill ok' }, 'Activo') : h('span', { class: 'pill off' }, 'Desactivado'))),
        h('strong', { class: 'fm-tit' }, f.titulo),
        h('div', { class: 'fm-badges' },
          h('span', { class: 'fm-b nuevas' + (n ? ' on' : ''), title: 'Respuestas nuevas sin abrir' }, '🔔 ', String(n)),
          h('span', { class: 'fm-b', title: 'Respuestas en total' }, '📝 ', String(resp.length)),
          tp && conBalance(f) ? h('span', { class: 'fm-b pago', title: tp.cobrado === null ? 'Importe previsto' : `Cobrado ${euros(tp.cobrado)} de ${euros(tp.previsto)} (${tp.pagados} de ${tp.total} pagados)` }, '💶 ', tp.cobrado === null ? euros(tp.previsto) : euros(tp.cobrado)) : null,
          (() => { const ids = eds.map((x) => x.id); const g = totalGastos(ids); if (!g || !conBalance(f)) return null; const b = balanceDe(eds);
            return [h('span', { class: 'fm-b gasto', title: `Gastos: ${gastosDe(ids).length} ${gastosDe(ids).length === 1 ? 'línea' : 'líneas'}` }, '🧾 ', euros(g)),
              h('span', { class: 'fm-b bal ' + claseBal(b), title: `Balance: ${tp && tp.cobrado !== null ? 'cobrado' : 'previsto'} ${euros(ingresosDe(eds))} − gastos ${euros(g)}` }, '⚖️ ', euros(b))]; })()));
    };
    clear(view, cabecera('Formularios', st.ver === 'agrupado' ? 'Pulsa una plantilla para ver todas sus ediciones (por fecha) y luego sus respuestas' : 'Pulsa un formulario para ver sus respuestas',
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => nuevoDesdePlantilla(view, forms.filter((f) => f.plantilla), { ctx, volver, familia: FAMILIAS.includes(st.familia) ? st.familia : '' }) }, '+ Nuevo formulario') : null,
      h('button', { class: 'btn small', type: 'button', onclick: () => irFamilia('') }, '← Familias'),
      editor && FAMILIAS.includes(st.familia) ? h('button', { class: 'btn small', type: 'button', onclick: () => renombrarCarpetas([st.familia], recargar) }, '✎ Cambiar nombre de la carpeta') : null,
      h('button', { class: 'btn small', type: 'button', onclick: () => estadisticas(forms.filter(enFiltros), respPorForm, { familia: st.familia }) }, 'Estadísticas')),
      h('div', { class: 'filters filters-3' }, selFamilia, selAnio, selVer),
      vis.length ? h('div', { class: 'fm-rejilla' }, vis.map(tarjeta)) : h('p', { class: 'muted' }, forms.length ? 'No hay formularios con estos filtros.' : 'Crea el primer formulario con «+ Nuevo formulario».'));
  }

  // --- respuestas de un formulario ---
  function pintarRespuestas() {
    const f = actual; const cont = h('div'); const resumen = h('div', { class: 'fm-resumen' });
    const cols = f.columnas || [];
    const pintarResumen = () => {
      const resp = respPorForm.get(f.id) || []; const tp = totalesPago(f, resp);
      const marcas = cols.filter((c) => c.tipo === 'casilla').map((c) => `${c.etiqueta}: ${resp.filter((r) => r.estado !== 'descartada' && valorExtra(r, c) === true).length}`);
      clear(resumen, h('span', {}, `📝 ${resp.length} respuestas`), nuevas(f) ? h('span', {}, `🔔 ${nuevas(f)} sin abrir`) : null,
        tp && conBalance(f) ? h('span', {}, `💶 Previsto ${euros(tp.previsto)}`, tp.cobrado !== null ? ` · Cobrado ${euros(tp.cobrado)} · Pendiente ${euros(tp.previsto - tp.cobrado)}` : '') : null,
        conBalance(f) ? [h('span', {}, `🧾 Gastos ${euros(totalGastos([f.id]))}`), h('span', { class: 'fm-bal ' + claseBal(balanceDe([f])), title: `${tp && tp.cobrado !== null ? 'Cobrado' : 'Previsto'} − gastos` }, `⚖️ Balance ${euros(balanceDe([f]))}`)] : null,
        marcas.length ? h('span', { class: 'muted' }, marcas.join(' · ')) : null);
    };
    const guardarExtra = async (r, c, v, tr) => {
      const antes = r.extra || {}; r.extra = { ...antes, [c.id]: v };
      try { await api.upd('ac_formulario_respuestas', r.id, { extra: r.extra }); } catch (ex) { r.extra = antes; toast(ex.message, 'error'); }
      if (tr) { tr.classList.remove(...Object.keys(COLORES).map((k) => 'fm-' + k)); const k = colorFila(f, r); if (k) tr.classList.add('fm-' + k); }
      pintarResumen();
    };
    const celdaExtra = (c) => (r) => {
      const v = valorExtra(r, c); const parar = (e) => e.stopPropagation(); const fila = (e) => e.target.closest('tr');
      if (!editor) return c.tipo === 'casilla' ? (v ? '✔' : '') : c.tipo === 'importe' ? (v === '' ? '' : euros(num(v))) : String(v);
      if (c.tipo === 'casilla') return h('input', { type: 'checkbox', checked: v === true, 'aria-label': c.etiqueta, onclick: parar, onchange: (e) => guardarExtra(r, c, e.target.checked, fila(e)) });
      if (c.tipo === 'importe') return h('input', { type: 'number', step: '0.01', class: 'fm-in num', value: v === '' ? '' : v, 'aria-label': c.etiqueta, onclick: parar, onchange: (e) => guardarExtra(r, c, e.target.value === '' ? null : num(e.target.value), fila(e)) });
      if (c.tipo === 'opciones') return h('select', { class: 'fm-in', 'aria-label': c.etiqueta, onclick: parar, onchange: (e) => guardarExtra(r, c, e.target.value || null, fila(e)) }, h('option', { value: '' }, '—'), [...new Set([...(c.opciones || []), ...(v ? [v] : [])])].map((o) => h('option', { value: o, selected: o === v }, o)));
      return h('input', { type: 'text', class: 'fm-in', value: v, 'aria-label': c.etiqueta, onclick: parar, onchange: (e) => guardarExtra(r, c, e.target.value.trim() || null, fila(e)) });
    };
    function pintar() {
      pintarResumen();
      const resp = (respPorForm.get(f.id) || []).filter((r) => !st.estado || r.estado === st.estado).sort((a, b) => b.created_at.localeCompare(a.created_at));
      const esQuiz = f.campos.some(tieneCorrecta);
      // columnas de respuestas a la vista: las elegidas para este formulario (config.lista) o, si no se eligió, las primeras
      const preguntas = f.campos.filter((c) => !['info', 'imagen', 'seccion'].includes(c.tipo));
      const lista = Array.isArray(f.config?.lista) ? f.config.lista : null;
      const mostrados = lista ? preguntas.filter((c) => lista.includes(c.id)) : preguntas.filter((c) => c.tipo !== 'acepto').slice(0, esQuiz ? 3 : (cols.length > 3 ? 4 : 5));
      clear(cont, tabla([
        { t: 'Recibida', v: (r) => fmtFecha(r.created_at.slice(0, 10)) },
        ...mostrados.map((c) => ({ t: (c.etiqueta || '').replace(/[:?¿]/g, '').slice(0, 28), v: (r) => textoValor(c, r.datos?.[c.id]) })),
        ...(esQuiz ? [{ t: 'Correctas', num: true, v: (r) => { const c = correctas(f, r); return `${c.bien} / ${c.total}`; }, s: (r) => String(correctas(f, r).bien) },
          { t: 'Nota', v: (r) => (r.puntuacion_max ? `${r.puntuacion} / ${r.puntuacion_max}` : '—') }] : []),
        ...cols.map((c) => ({ t: c.etiqueta, num: c.tipo === 'importe', v: celdaExtra(c), s: (r) => { const v = valorExtra(r, c); return c.tipo === 'casilla' ? (v ? 'Sí' : 'No') : String(v ?? ''); } })),
        { t: 'Estado', v: (r) => (r.estado === 'nueva' && !r.visto_at ? pill('sin abrir', 'warn') : pill(r.estado, r.estado === 'procesada' ? 'ok' : r.estado === 'descartada' ? 'off' : 'warn')) },
      ], resp, { claseFila: (r) => { const k = colorFila(f, r); return [k ? 'fm-' + k : '', r.estado === 'nueva' && !r.visto_at ? 'fm-nueva' : ''].join(' ').trim(); },
        onClick: (r) => { abrir(r, { form: f, alumnos, profes, curso, recargar, editor }); marcarVista(r, { ctx, repintar: pintar }); }, vacio: 'No hay respuestas con este filtro.' }));
    }
    const selEstado = sel([['', 'Todas'], ['nueva', 'Nuevas'], ['procesada', 'Procesadas'], ['descartada', 'Descartadas']], st.estado, { onchange: (e) => { st.estado = e.target.value; sessionStorage.setItem('ac_form_estado', st.estado); pintar(); }, 'aria-label': 'Estado' });
    const copiar = async () => { if (f.plantilla) { toast('Es una plantilla: no tiene enlace público. Crea un formulario a partir de ella.', 'error'); return; } const u = urlFormulario(f); try { await navigator.clipboard.writeText(u); toast('Enlace copiado: ' + u); } catch { window.prompt('Copia este enlace:', u); } };
    clear(view, cabecera(f.titulo, [nomFam(f.familia), f.anio, f.plantilla ? 'plantilla' : (f.activo ? 'activo' : 'desactivado')].filter(Boolean).join(' · '),
      (() => { const pl = forms.find((x) => x.id === f.plantilla_id && x.plantilla); return h('button', { class: 'btn small', type: 'button', onclick: () => abrirForm(st.ver === 'agrupado' && pl ? pl : null) }, st.ver === 'agrupado' && pl ? `← ${pl.titulo}` : '← Formularios'); })(),
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => abrirEditor(document.getElementById('view') || view, { existente: f, base: f, ctx, volver }) }, 'Editar formulario') : null,
      h('button', { class: 'btn small', type: 'button', onclick: () => elegirVisibles(f, { editor, alCambiar: pintar }) }, 'Qué columnas ver'),
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => editarColumnas(f, { recargar }) }, 'Columnas propias') : null,
      f.plantilla || !conBalance(f) ? null : h('button', { class: 'btn small', type: 'button', onclick: () => editarGastos(f, { gastos, editor, alCambiar: pintarTodo }) }, `🧾 Gastos (${gastosDe([f.id]).length})`),
      f.plantilla ? null : botonBalance(f),
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => abrirEditor(document.getElementById('view') || view, { existente: null, base: duplicarBase(f), ctx, volver }) }, f.plantilla ? 'Crear formulario con esta plantilla' : 'Duplicar') : null,
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => importar(f, { respuestas: respPorForm.get(f.id) || [], recargar }) }, 'Importar de Google') : null,
      f.plantilla ? null : h('button', { class: 'btn primary small', type: 'button', onclick: copiar }, 'Copiar enlace para familias')),
      h('div', { class: 'filters filters-2', style: 'grid-template-columns:auto 1fr;align-items:center' }, selEstado, resumen), cont);
    pintar();
  }
  // --- una plantilla: todas sus ediciones por fecha ---
  function pintarPlantilla() {
    const pl = actual;
    const fechaResp = (x, fn) => { const l = (respPorForm.get(x.id) || []).map((r) => r.created_at).sort(); return l.length ? fmtFecha((fn === 'max' ? l[l.length - 1] : l[0]).slice(0, 10)) : '—'; };
    const ultima = (x) => { const l = (respPorForm.get(x.id) || []).map((r) => r.created_at).sort(); return l[l.length - 1] || x.created_at || ''; };
    const eds = ediciones(pl).filter(enAnio).sort((a, b) => (b.anio || 0) - (a.anio || 0) || ultima(b).localeCompare(ultima(a)));
    clear(view, cabecera(pl.titulo, ['Plantilla', nomFam(pl.familia)].filter(Boolean).join(' · ') + ` · ${eds.length} ${eds.length === 1 ? 'edición' : 'ediciones'}`,
      h('button', { class: 'btn small', type: 'button', onclick: () => abrirForm(null) }, '← Formularios'),
      editor ? h('button', { class: 'btn primary small', type: 'button', onclick: () => abrirEditor(document.getElementById('view') || view, { existente: null, base: duplicarBase(pl), ctx, volver }) }, '+ Nueva edición') : null,
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => abrirEditor(document.getElementById('view') || view, { existente: pl, base: pl, ctx, volver }) }, 'Editar plantilla') : null,
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => renombrarPlantilla(pl, recargar) }, '✎ Cambiar nombre') : null,
      botonBalance(pl),
      editor ? h('button', { class: 'btn small', type: 'button', onclick: () => editarColumnas(pl, { recargar }) }, 'Columnas de la plantilla') : null),
      h('p', { class: 'small muted' }, 'Cada edición es un formulario propio (con su enlace y sus respuestas) hecho a partir de esta plantilla. Pulsa una para ver sus respuestas y sus gastos.'),
      eds.length && conBalance(pl) ? h('div', { class: 'fm-resumen fm-resumen-pl' }, h('span', {}, `💶 Ingresos ${euros(ingresosDe(eds))}`), h('span', {}, `🧾 Gastos ${euros(totalGastos(eds.map((x) => x.id)))}`),
        h('span', { class: 'fm-bal ' + claseBal(balanceDe(eds)) }, `⚖️ Balance ${euros(balanceDe(eds))}`), h('span', { class: 'muted' }, `de ${eds.length} ${eds.length === 1 ? 'edición' : 'ediciones'}${st.anio ? ' de ' + st.anio : ''}`)) : null,
      tabla([
        { t: 'Edición', v: (x) => h('strong', {}, x.titulo) },
        { t: 'Año', v: (x) => x.anio || '—' },
        { t: 'Estado', v: (x) => (x.activo ? pill('activo', 'ok') : pill('cerrado', 'off')) },
        { t: 'Respuestas', num: true, v: (x) => (respPorForm.get(x.id) || []).length },
        { t: 'Nuevas', num: true, v: (x) => (nuevas(x) ? pill(String(nuevas(x)), 'warn') : '0'), s: (x) => String(nuevas(x)) },
        ...(conBalance(pl) ? [{ t: 'Cobrado', num: true, v: (x) => { const tp = totalesPago(x, respPorForm.get(x.id) || []); return tp ? euros(tp.cobrado ?? tp.previsto) : '—'; } },
        { t: 'Gastos', num: true, v: (x) => (totalGastos([x.id]) ? euros(totalGastos([x.id])) : '—'), s: (x) => String(totalGastos([x.id])) },
        { t: 'Balance', num: true, v: (x) => h('span', { class: 'fm-bal ' + claseBal(balanceDe([x])) }, euros(balanceDe([x]))), s: (x) => String(balanceDe([x])) }] : []),
        { t: 'Primera respuesta', v: (x) => fechaResp(x, 'min') },
        { t: 'Última respuesta', v: (x) => fechaResp(x, 'max') },
      ], eds, { onClick: (x) => abrirForm(x), claseFila: (x) => (nuevas(x) ? 'fm-nueva' : ''), vacio: 'Todavía no hay ediciones de esta plantilla. Crea una con «+ Nueva edición».' }));
  }
  pintarTodo();
}

// ---------- elegir qué respuestas del formulario se ven como columnas en la lista (se guarda en el formulario: lo ve todo el equipo) ----------
// gastos de una edición: líneas propias (concepto, proveedor, fecha, importe) o enlazadas a un gasto ya registrado en Gastos
function editarGastos(form, { gastos, editor, alCambiar }) {
  const d = drawer({ titulo: `🧾 Gastos · ${form.titulo}`, ancho: 720, onCerrar: () => alCambiar() });
  const mios = () => gastos.filter((g) => g.formulario_id === form.id).sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')) || String(a.created_at).localeCompare(String(b.created_at)));
  let enlace = null; // gasto de Gastos elegido para enlazar
  const vinc = new Map(); // id de la línea -> gasto de Gastos enlazado (concepto, nº de factura, enlace) o { visible: false }
  let prop = false; // ¿propietario? (busca libremente; los demás, solo mismo importe y sin nóminas: lo decide el servidor)
  async function cargarVinc() {
    if (!mios().some((g) => g.gasto_id && !vinc.has(g.id))) return;
    try { (await api.gastosEnlazadosForm(form.id)).forEach((x) => vinc.set(x.linea_id, x)); mios().forEach((g) => { if (g.gasto_id && !vinc.has(g.id)) vinc.set(g.id, null); }); pintar(); } catch { mios().forEach((g) => { if (g.gasto_id && !vinc.has(g.id)) vinc.set(g.id, null); }); pintar(); }
  }
  // línea bajo el concepto: de qué gasto de Gastos sale, con su concepto, y botón para abrir la factura
  function lineaVinc(g) {
    if (!g.gasto_id) return null;
    const x = vinc.get(g.id);
    if (x === undefined) return h('div', { class: 'fm-gvinc muted' }, '🔗 Enlazado con Gastos…');
    if (x === null || x.visible === false) return h('div', { class: 'fm-gvinc muted' }, '🔗 Enlazado con un gasto de Gastos');
    const link = String(x.link_factura || '').trim();
    return h('div', { class: 'fm-gvinc' },
      h('span', { class: 'fm-gvinc-txt', title: [x.empresa, x.concepto, x.factura_nr ? `Fra. ${x.factura_nr}` : '', x.fecha_factura ? fmtFecha(x.fecha_factura) : ''].filter(Boolean).join(' · ') },
        '🔗 ', [x.concepto || x.empresa || 'Gasto', x.factura_nr ? `fra. ${x.factura_nr}` : ''].filter(Boolean).join(' · ')),
      link ? h('button', { type: 'button', class: 'btn ghost small fm-gfra', title: 'Abrir la factura', 'aria-label': `Abrir la factura de ${x.empresa || x.concepto || 'este gasto'}`, onclick: () => abrirFactura(link) }, '📄 Factura')
        : h('span', { class: 'muted' }, ' · sin factura adjunta'));
  }
  const fConcepto = h('input', { type: 'text', placeholder: 'Concepto (material, monitores, alquiler…)', 'aria-label': 'Concepto del gasto' });
  const fProv = h('input', { type: 'text', placeholder: 'Proveedor (opcional)', 'aria-label': 'Proveedor' });
  const fFecha = h('input', { type: 'date', value: hoyISO(), 'aria-label': 'Fecha del gasto' });
  const fImp = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00 €', 'aria-label': 'Importe del gasto' });
  const fBus = h('input', { type: 'search', placeholder: '🔎 O busca un gasto ya registrado en Gastos (empresa, concepto, nº factura)', 'aria-label': 'Buscar en Gastos' });
  const ayudaBus = h('p', { class: 'small muted fm-gayuda' });
  api.esPropietario().then((p) => { prop = p; if (!p) { fBus.placeholder = '🔎 Busca su factura en Gastos (escribe antes el importe)'; ayudaBus.textContent = 'Solo salen los gastos de Gastos con el mismo importe que escribas (las nóminas, solo si se pagaron en efectivo).'; } });
  const resBus = h('div', { class: 'fm-gbus' });
  const chipEnlace = h('div');
  let tBus = null;
  const buscar = () => { clearTimeout(tBus); tBus = setTimeout(async () => {
    const imp = fImp.value.trim() === '' ? null : num(fImp.value);
    if (!prop && !imp) { clear(resBus, fBus.value.trim() ? h('p', { class: 'small muted' }, 'Escribe primero el importe del gasto: solo salen las facturas con ese mismo importe.') : null); return; }
    if (!prop && !fBus.value.trim() && document.activeElement !== fBus) return; // con solo el importe, se busca al usar el buscador
    try { const l = await api.buscarGastos(fBus.value, prop && fBus.value.trim().length >= 2 ? null : imp);
      clear(resBus, l.length ? l.map((g) => h('button', { type: 'button', class: 'fm-gres', onclick: () => {
        enlace = g; fConcepto.value = [g.concepto, g.factura_nr ? `(fra. ${g.factura_nr})` : ''].filter(Boolean).join(' ') || g.empresa || 'Gasto'; fProv.value = g.empresa || ''; fFecha.value = g.fecha_factura || fFecha.value; fImp.value = num(g.cantidad);
        clear(resBus); fBus.value = ''; clear(chipEnlace, h('span', { class: 'pill ok' }, `🔗 Enlazado con Gastos: ${g.empresa || ''} ${euros(num(g.cantidad))}`), h('button', { class: 'btn ghost small', type: 'button', onclick: () => { enlace = null; clear(chipEnlace); } }, 'Quitar enlace')); } },
        h('strong', {}, g.empresa || '—'), ` · ${g.concepto || ''}`, h('span', { class: 'muted' }, ` · ${g.fecha_factura ? fmtFecha(g.fecha_factura) : ''} · ${euros(num(g.cantidad))}`))) : h('p', { class: 'small muted' }, prop ? 'No hay gastos con ese texto.' : 'No hay ninguna factura en Gastos con ese importe.'));
    } catch (ex) { clear(resBus, h('p', { class: 'small muted' }, 'No se puede buscar en Gastos: ' + ex.message)); }
  }, 300); };
  fBus.addEventListener('input', buscar);
  fBus.addEventListener('focus', () => { if (!prop) buscar(); });
  // si cambias el importe después de elegir la factura, el enlace se quita (solo se enlaza con el mismo importe)
  fImp.addEventListener('input', () => { if (enlace && !prop && Math.abs(num(fImp.value) - num(enlace.cantidad)) >= 0.005) { enlace = null; clear(chipEnlace); toast('Has cambiado el importe: se quita el enlace con la factura.'); } });
  async function anadir() {
    if (!fConcepto.value.trim() || fImp.value === '') { toast('Pon el concepto y el importe.', 'error'); return; }
    try {
      const n = await api.ins('ac_formulario_gastos', { formulario_id: form.id, concepto: fConcepto.value.trim(), proveedor: fProv.value.trim() || null, fecha: fFecha.value || null, importe: num(fImp.value), gasto_id: enlace?.id || null });
      if (enlace) vinc.set(n.id, { ...enlace, visible: true });
      gastos.push(n); fConcepto.value = ''; fProv.value = ''; fImp.value = ''; enlace = null; clear(chipEnlace); toast('Gasto añadido'); pintar(); fConcepto.focus();
    } catch (ex) { toast(ex.message, 'error'); }
  }
  async function guardar(g, parche) { try { Object.assign(g, await api.upd('ac_formulario_gastos', g.id, parche)); } catch (ex) { toast(ex.message, 'error'); } pintar(); }
  const lista = h('div');
  function pintar() {
    const l = mios(); const tot = l.reduce((t, g) => t + num(g.importe), 0);
    clear(lista, l.length ? h('table', { class: 'data fm-gtab' },
      h('colgroup', {}, h('col', { style: 'width:36%' }), h('col', { style: 'width:24%' }), h('col', { style: 'width:118px' }), h('col', { style: 'width:78px' }), h('col', { style: 'width:26px' })),
      h('thead', {}, h('tr', {}, h('th', {}, 'Concepto'), h('th', {}, 'Proveedor'), h('th', {}, 'Fecha'), h('th', { class: 'num' }, 'Importe'), h('th', {}, ''))),
      h('tbody', {}, l.map((g) => h('tr', {},
        h('td', {}, editor ? h('input', { type: 'text', class: 'fm-in', value: g.concepto, 'aria-label': 'Concepto', onchange: (e) => { if (e.target.value.trim()) guardar(g, { concepto: e.target.value.trim() }); } }) : g.concepto, lineaVinc(g)),
        h('td', {}, editor ? h('input', { type: 'text', class: 'fm-in', value: g.proveedor || '', 'aria-label': 'Proveedor', onchange: (e) => guardar(g, { proveedor: e.target.value.trim() || null }) }) : g.proveedor || ''),
        h('td', {}, editor ? h('input', { type: 'date', class: 'fm-in', value: g.fecha || '', 'aria-label': 'Fecha', onchange: (e) => guardar(g, { fecha: e.target.value || null }) }) : (g.fecha ? fmtFecha(g.fecha) : '')),
        h('td', { class: 'num' }, editor ? h('input', { type: 'text', inputmode: 'decimal', class: 'fm-in num', value: String(num(g.importe)).replace('.', ','), 'aria-label': 'Importe', onchange: (e) => guardar(g, { importe: num(e.target.value) }) }) : euros(num(g.importe))),
        h('td', {}, editor ? h('button', { class: 'ac-x', type: 'button', title: 'Quitar gasto', 'aria-label': `Quitar ${g.concepto}`, onclick: async () => {
          if (!(await confirmar({ titulo: 'Quitar gasto', texto: `${g.concepto} · ${euros(num(g.importe))}${g.gasto_id ? '. El gasto de Gastos no se toca.' : ''}`, ok: 'Quitar', peligro: true }))) return;
          try { await api.del('ac_formulario_gastos', g.id); gastos.splice(gastos.indexOf(g), 1); pintar(); } catch (ex) { toast(ex.message, 'error'); } } }, '✕') : null)))),
      h('tfoot', {}, h('tr', {}, h('td', { colspan: 3 }, h('strong', {}, 'Total gastos')), h('td', { class: 'num' }, h('strong', {}, euros(tot))), h('td', {}))))
      : h('p', { class: 'muted small' }, 'Todavía no hay gastos en este formulario.'));
  }
  pintar(); cargarVinc();
  d.cuerpo.append(
    h('p', { class: 'small muted' }, 'Lo que ha costado esta actividad (material, monitores, comida…). Sale en la tarjeta del formulario, en su plantilla y en el balance (cobrado − gastos). Si el gasto ya está en Gastos, búscalo y quedará enlazado: no se cuenta dos veces en la contabilidad.'),
    lista,
    editor ? h('div', { class: 'fm-gnuevo' }, h('h3', { class: 'sub-titulo' }, '＋ Añadir gasto'), fBus, ayudaBus, resBus, chipEnlace,
      h('div', { class: 'fm-gform' }, fConcepto, fProv, fFecha, fImp), h('button', { class: 'btn primary', type: 'button', onclick: anadir }, 'Añadir gasto')) : null);
  fImp.setAttribute('enterkeyhint', 'done'); fImp.addEventListener('keydown', (e) => { if (e.key === 'Enter') anadir(); });
}

function elegirVisibles(form, { editor, alCambiar }) {
  const d = drawer({ titulo: `Qué columnas ver · ${form.titulo}`, ancho: 520 });
  const preguntas = form.campos.filter((c) => !['info', 'imagen', 'seccion'].includes(c.tipo));
  const actual = Array.isArray(form.config?.lista) ? form.config.lista : null;
  const marcadas = new Set(actual || preguntas.filter((c) => c.tipo !== 'acepto').slice(0, 5).map((c) => c.id));
  const cajas = preguntas.map((c) => h('label', { class: 'check full', style: 'display:flex;gap:6px;align-items:flex-start;padding:3px 0' },
    h('input', { type: 'checkbox', checked: marcadas.has(c.id), 'data-id': c.id }), h('span', {}, c.etiqueta || c.id)));
  const todas = (v) => () => cajas.forEach((l) => { l.querySelector('input').checked = v; });
  d.cuerpo.append(h('p', { class: 'small muted' }, 'Marca las preguntas que quieres ver como columnas en la lista de respuestas (salen en el orden del formulario). Las columnas propias (pagos, notas…) se ven siempre.'),
    h('div', { class: 'section-actions' }, h('button', { class: 'btn small ghost', type: 'button', onclick: todas(true) }, 'Todas'), h('button', { class: 'btn small ghost', type: 'button', onclick: todas(false) }, 'Ninguna')),
    h('div', { class: 'form-section' }, cajas));
  d.pie.append(actual ? h('button', { class: 'btn ghost', type: 'button', onclick: () => guardar(null) }, 'Volver a las de por defecto') : h('span'), guardarBoton('Aplicar', () => guardar(cajas.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => i.dataset.id))));
  async function guardar(lista) {
    const config = { ...(form.config || {}) }; if (lista) config.lista = lista; else delete config.lista;
    form.config = config; d.cerrar(); alCambiar();
    if (!editor) return; // sin permiso de edición solo cambia la vista en esta pantalla
    try { await api.upd('ac_formularios', form.id, { config }); toast('Columnas guardadas para este formulario'); } catch (ex) { toast(ex.message, 'error'); }
  }
}

// ---------- editar las columnas propias de un formulario ----------
function editarColumnas(form, { recargar }) {
  const d = drawer({ titulo: `Columnas de «${form.titulo}»`, ancho: 640 });
  let cols = (form.columnas || []).map((c) => ({ ...c }));
  const caja = h('div');
  const TIPOS = [['texto', 'Texto (info adicional)'], ['importe', 'Importe (€)'], ['casilla', 'Casilla (sí / no)'], ['opciones', 'Lista de opciones']];
  const idDe = (t) => { const b = normalizar(t).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'col'; let id = b, n = 2; while (cols.some((c) => c.id === id)) id = `${b}_${n++}`; return id; };
  function pintar() {
    clear(caja, cols.length ? cols.map((c, i) => {
      const fila = h('div', { class: 'form-section fm-col' },
        campo('Nombre', h('input', { type: 'text', value: c.etiqueta, oninput: (e) => { c.etiqueta = e.target.value; } })),
        campo('Tipo', sel(TIPOS, c.tipo, { onchange: (e) => { c.tipo = e.target.value; pintar(); } })),
        c.tipo === 'opciones' ? campo('Opciones (separadas por comas)', h('input', { type: 'text', value: (c.opciones || []).join(', '), oninput: (e) => { c.opciones = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); } }), { full: true }) : null,
        c.tipo === 'importe' ? campo('Importe por defecto (opcional)', h('input', { type: 'number', step: '0.01', value: c.defecto ?? '', oninput: (e) => { c.defecto = e.target.value === '' ? undefined : Number(e.target.value); } })) : null,
        c.tipo === 'casilla' ? campo('Color de la fila al marcarla', sel([['', 'Sin color'], ...Object.entries(COLORES)], c.color || '', { onchange: (e) => { c.color = e.target.value || undefined; } })) : null,
        c.tipo === 'casilla' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!c.pago, onchange: (e) => { cols.forEach((x) => { if (x !== c) delete x.pago; }); c.pago = e.target.checked || undefined; pintar(); } }), ' Es la casilla de «pagado» (cuenta para el total cobrado)') : null,
        h('div', { class: 'section-actions full' },
          h('button', { class: 'btn small ghost', type: 'button', disabled: i === 0 || null, onclick: () => { [cols[i - 1], cols[i]] = [cols[i], cols[i - 1]]; pintar(); } }, '↑'),
          h('button', { class: 'btn small ghost', type: 'button', disabled: i === cols.length - 1 || null, onclick: () => { [cols[i + 1], cols[i]] = [cols[i], cols[i + 1]]; pintar(); } }, '↓'),
          h('button', { class: 'btn small ghost', type: 'button', onclick: () => { cols.splice(i, 1); pintar(); } }, 'Quitar')));
      return fila;
    }) : h('p', { class: 'muted small' }, 'Sin columnas propias.'));
  }
  d.cuerpo.append(h('p', { class: 'small muted' }, 'Columnas para tu control que no salen en el formulario público: notas, importe a pagar, método de pago, casillas «Pagado», «Confirmado»… Se rellenan directamente en la lista de respuestas. La última casilla marcada con color pinta la fila; si hay colores o pagos y no hay ninguna marcada, la fila sale en amarillo (pendiente). Quitar una columna no borra lo que se había apuntado.'),
    caja, h('div', { class: 'section-actions' },
      h('button', { class: 'btn small', type: 'button', onclick: () => { cols.push({ id: idDe('Notas'), etiqueta: 'Notas', tipo: 'texto' }); pintar(); } }, '+ Texto'),
      h('button', { class: 'btn small', type: 'button', onclick: () => { cols.push({ id: idDe('Importe'), etiqueta: 'Importe', tipo: 'importe' }); pintar(); } }, '+ Importe'),
      h('button', { class: 'btn small', type: 'button', onclick: () => { cols.push({ id: idDe('Pagado'), etiqueta: 'Pagado', tipo: 'casilla', ...(cols.some((c) => c.pago) ? {} : { pago: true, color: 'verde' }) }); pintar(); } }, '+ Casilla'),
      h('button', { class: 'btn small', type: 'button', onclick: () => { cols.push({ id: idDe('Método de pago'), etiqueta: 'Método de pago', tipo: 'opciones', opciones: ['Tarjeta', 'Efectivo', 'Transferencia', 'Bizum'] }); pintar(); } }, '+ Lista')));
  pintar();
  d.pie.append(h('span'), guardarBoton('Guardar columnas', async () => {
    if (cols.some((c) => !c.etiqueta.trim())) { toast('Todas las columnas necesitan un nombre.', 'error'); return; }
    try { await api.upd('ac_formularios', form.id, { columnas: cols.map((c) => ({ ...c, etiqueta: c.etiqueta.trim() })) }); toast('Columnas guardadas'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
  }));
}

// la primera vez que alguien con permiso de edición abre una respuesta nueva se marca como vista (quita el aviso de arriba)
async function marcarVista(r, { ctx, repintar }) {
  if (r.visto_at || !ctx.edita('ac_formularios')) return;
  try {
    r.visto_at = new Date().toISOString();
    await api.upd('ac_formulario_respuestas', r.id, { visto_at: r.visto_at });
    repintar(); ctx.actualizarAvisoFormularios?.();
  } catch { r.visto_at = null; }
}

// preguntas con respuesta correcta: cuántas acertó de cuántas hay (sin pesos; la nota sí cuenta los puntos de cada pregunta)
function correctas(form, r) {
  const qs = (form.campos || []).filter(tieneCorrecta);
  return { bien: qs.filter((c) => corrige(c, r.datos?.[c.id]) > 0).length, total: qs.length };
}

// ---------- ficha de una respuesta ----------
function abrir(r, { form, alumnos, profes, curso, recargar, editor }) {
  const d = drawer({ titulo: `${form.titulo} · ${fmtFecha(r.created_at.slice(0, 10))}`, ancho: 620 });
  const datos = form.campos.filter((c) => !['info', 'imagen', 'seccion'].includes(c.tipo) && (c.tipo !== 'acepto' || r.datos?.[c.id]));
  if (form.campos.some(tieneCorrecta)) { const c = correctas(form, r); d.cuerpo.append(h('div', { class: 'fe-nota' }, `Respuestas correctas: ${c.bien} de ${c.total}`, h('span', { class: 'small muted' }, ` (${c.total ? Math.round((c.bien / c.total) * 100) : 0} %)`))); }
  if (r.puntuacion_max) d.cuerpo.append(h('div', { class: 'fe-nota' }, `Nota: ${r.puntuacion} / ${r.puntuacion_max}`, h('span', { class: 'small muted' }, ` (${Math.round((r.puntuacion / r.puntuacion_max) * 100)} %)`)));
  d.cuerpo.append(h('div', { class: 'form-section' }, datos.map((c) => {
    const v = r.datos?.[c.id]; const t = textoValor(c, v);
    const marca = tieneCorrecta(c) ? (corrige(c, v) > 0 ? h('span', { class: 'fe-ok' }, ' ✓') : h('span', { class: 'fe-ko' }, ` ✗ (correcta: ${[].concat(c.correcta).join(', ')})`)) : null;
    return campo(c.etiqueta, h('div', { style: 'white-space:pre-wrap' }, t || '—', marca), { full: ['textarea', 'rejilla'].includes(c.tipo) || String(t).length > 40 });
  })));
  const act = (estado) => async () => { try { await api.upd('ac_formulario_respuestas', r.id, { estado }); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } };
  if (r.estado === 'nueva' && editor) {
    const p = (PROCESADORES[form.tipo]?.panel || panelGenerico)(r, { alumnos, profes, curso });
    d.cuerpo.append(p.nodo);
    const hecho = guardarBoton(p.boton, async () => {
      try { const extra = await p.procesar(); await api.upd('ac_formulario_respuestas', r.id, { estado: 'procesada', ...extra }); toast('Procesada'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
    });
    d.pie.append(h('button', { class: 'btn', type: 'button', onclick: async () => { if (await confirmar({ titulo: 'Descartar respuesta', texto: 'Quedará como descartada (se puede recuperar).', ok: 'Descartar' })) act('descartada')(); } }, 'Descartar'), hecho);
  } else if (editor && r.estado !== 'nueva') {
    if (r.notas) d.cuerpo.append(h('div', { class: 'small muted', style: 'margin-top:10px' }, 'Notas: ' + r.notas));
    d.pie.append(h('span', { class: 'small muted' }, r.estado === 'procesada' ? (r.alumno ? `Procesada · ${nombreAlumno(r.alumno)}` : 'Procesada') : 'Descartada'), h('button', { class: 'btn', type: 'button', onclick: act('nueva') }, 'Volver a nuevas'));
  } else d.pie.append(h('span'));
}

// ---------- crear / editar la definición: editor visual (formeditor.js) ----------
const EN_BLANCO = { titulo: '', slug: '', familia: '', tipo: 'generico', activo: true, plantilla: false, campos: [], columnas: [] };
const resumenPlantilla = (p) => `${p.campos.filter((c) => !['info', 'imagen', 'seccion'].includes(c.tipo)).length} preguntas${p.campos.some((c) => c.tipo === 'seccion') ? ' · varias páginas' : ''}${p.campos.some(tieneCorrecta) ? ' · con corrección' : ''}`;
// cambiar el nombre de las carpetas: solo cambia el nombre que se ve; los formularios siguen en su carpeta (la clave no cambia)
function renombrarCarpetas(claves, recargar) {
  const d = drawer({ titulo: claves.length === 1 ? 'Cambiar el nombre de la carpeta' : 'Cambiar el nombre de las carpetas', ancho: 480 });
  const inps = claves.map((k) => [k, h('input', { type: 'text', value: nomFam(k), maxlength: 60 })]);
  d.cuerpo.append(h('p', { class: 'muted small' }, 'Los formularios no se mueven: siguen en su carpeta con el nombre nuevo.'),
    ...inps.map(([k, inp]) => campo(k === nomFam(k) ? k : `${nomFam(k)} (antes ${k})`, inp, { full: true })));
  d.pie.append(h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cancelar'), guardarBoton('Guardar', async () => { try {
    const cambios = inps.map(([k, inp]) => [k, inp.value.trim()]).filter(([k, n]) => n !== nomFam(k));
    if (cambios.some(([, n]) => !n)) throw new Error('El nombre no puede quedar vacío');
    for (const [k, n] of cambios) await renombrarFamilia(k, n);
    toast(cambios.length ? 'Nombre cambiado' : 'Sin cambios'); d.cerrar(); recargar();
  } catch (ex) { toast(ex.message, 'error'); } }));
}

// cambiar solo el nombre de la plantilla (el formulario base); sus ediciones conservan el suyo, las nuevas lo copian
function renombrarPlantilla(pl, recargar) {
  const d = drawer({ titulo: 'Cambiar el nombre de la plantilla', ancho: 480 });
  const inp = h('input', { type: 'text', value: pl.titulo, maxlength: 150 });
  d.cuerpo.append(campo('Nombre', inp, { full: true }), h('p', { class: 'muted small' }, 'Solo cambia la plantilla. Las ediciones ya hechas mantienen su nombre (y su enlace); las nuevas ediciones empezarán con este nombre.'));
  d.pie.append(h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cancelar'), guardarBoton('Guardar', async () => { try {
    const t = inp.value.trim(); if (!t) throw new Error('El nombre no puede quedar vacío');
    if (t !== pl.titulo) { await api.upd('ac_formularios', pl.id, { titulo: t }); pl.titulo = t; }
    toast('Nombre cambiado'); d.cerrar(); recargar();
  } catch (ex) { toast(ex.message, 'error'); } }));
}

function nuevoDesdePlantilla(view, plantillas, { ctx, volver, familia }) {
  const d = drawer({ titulo: 'Nuevo formulario', ancho: 560 });
  const tarjeta = (titulo, sub, base) => h('button', { class: 'fe-plantilla', type: 'button', onclick: () => { d.cerrar(); abrirEditor(document.getElementById('view') || view, { existente: null, base: { ...base, familia: base.familia || familia || '' }, ctx, volver }); } }, h('strong', {}, titulo), h('span', { class: 'small muted' }, sub));
  // plantillas de la academia y las guardadas, agrupadas por familia (las de la familia elegida en la lista, primero)
  const todas = [...PLANTILLAS.map(({ clave, ...p }) => ({ ...p, _propia: false })), ...plantillas.map((p) => ({ ...p, slug: '', plantilla: false, id: undefined, plantilla_id: p.id, activo: true, _propia: true }))];
  const orden = [...(familia ? [familia] : []), ...FAMILIAS.filter((x) => x !== familia), ''];
  d.cuerpo.append(h('p', { class: 'muted small' }, 'Empieza desde cero o copia una plantilla (Prematrículas, Camps, Encuesta, Prueba de nivel…). Podrás cambiarlo todo, también la familia.'),
    tarjeta('Formulario en blanco', familia ? `Sin preguntas · familia ${nomFam(familia)}` : 'Sin preguntas', EN_BLANCO),
    ...orden.flatMap((fam) => {
      const g = todas.filter((p) => (p.familia || '') === fam); if (!g.length) return [];
      return [h('h3', { style: 'font-size:14px;margin:8px 0 0' }, nomFam(fam) || 'Otras plantillas'), ...g.map((p) => tarjeta(p.titulo, `${resumenPlantilla(p)}`, p))];
    }));
  d.pie.append(h('span'), h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cancelar'));
}

// ---------- importar el Excel de respuestas de Google (no duplica: la clave es fecha + correo) ----------
function importar(form, { respuestas, recargar }) {
  const hoy = new Date(); const corte0 = `${hoy.getMonth() >= 8 ? hoy.getFullYear() : hoy.getFullYear() - 1}-09-01`;
  const d = drawer({ titulo: `Importar respuestas · ${form.titulo}`, ancho: 520 });
  const inp = h('input', { type: 'file', accept: '.xlsx,.xls,.csv' }); const corte = fecha(corte0); const info = h('div', { class: 'small muted' });
  d.cuerpo.append(h('div', { class: 'form-section' }, campo('Excel de respuestas de Google', inp, { full: true }), campo('Marcar como procesadas las anteriores a', corte, { full: true })), info);
  let nuevas = [];
  inp.onchange = async () => {
    nuevas = []; const file = inp.files[0]; if (!file) return;
    try {
      const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      const filas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
      const cab = (filas[0] || []).map((x) => normalizar(String(x ?? '')));
      const iF = cab.findIndex((c) => /marca temporal/.test(c)); const iE = cab.findIndex((c) => /correo/.test(c));
      if (iF < 0) throw new Error('No encuentro la columna «Marca temporal»: ¿es el Excel de respuestas de un formulario de Google?');
      const cols = form.campos.map((c) => {
        const pistas = (c.google || []).map(normalizar);
        const idx = cab.map((x, i) => [i, x]).filter(([, x]) => pistas.some((p) => x.includes(p)));
        return { c, idx };
      });
      if (!cols.some((x) => x.idx.length)) throw new Error('Los encabezados del Excel no coinciden con los campos de este formulario (campo «google» de cada campo).');
      const existentes = new Set(respuestas.map((r) => r.origen_ref).filter(Boolean));
      for (const r of filas.slice(1)) {
        const fh = r[iF] instanceof Date ? r[iF] : null; if (!fh) continue;
        const iso = fh.toISOString(); const ref = `google:${iso}|${String(iE >= 0 ? r[iE] || '' : '').toLowerCase()}`;
        if (existentes.has(ref)) continue;
        const datos = {};
        for (const { c, idx } of cols) {
          if (!idx.length) continue;
          const crudo = (i) => (r[i] == null ? '' : String(r[i]).trim());
          if (c.tipo === 'rejilla') {
            const v = [];
            for (const [i, x] of idx) {
              const fila = (c.filas || []).find((ff) => normalizar(ff) === normalizar((x.match(/\[([^\]]+)\]/)?.[1] || '').replace(/\s*h$/i, '')) || normalizar(ff).replace(/^0/, '') === normalizar((x.match(/\[([^\]]+)\]/)?.[1] || '').replace(/\s*h$/i, '')).replace(/^0/, ''));
              if (!fila) continue;
              for (const parte of crudo(i).split(/[,;]/).map((s) => normalizar(s.trim())).filter(Boolean)) { const col = (c.columnas || []).find((cc) => normalizar(cc) === parte); if (col) v.push({ c: col, f: fila }); }
            }
            if (v.length) datos[c.id] = v;
          } else if (c.tipo === 'casillas') {
            const v = crudo(idx[0][0]).split(/[,;]/).map((s) => (c.opciones || []).find((o) => normalizar(o) === normalizar(s.trim()))).filter(Boolean); if (v.length) datos[c.id] = v;
          } else if (c.tipo === 'radio' || c.tipo === 'select') {
            const o = (c.opciones || []).find((x) => normalizar(x) === normalizar(crudo(idx[0][0]))); if (o) datos[c.id] = o;
          } else if (c.tipo === 'acepto') { datos[c.id] = /^(s|true|1|x)/i.test(crudo(idx[0][0])); } else { const v = crudo(idx[0][0]); if (v) datos[c.id] = v; }
        }
        nuevas.push({ formulario_id: form.id, created_at: iso, datos, origen: 'google', origen_ref: ref });
      }
      info.textContent = nuevas.length ? `${nuevas.length} respuestas nuevas para importar (las que ya estaban se omiten).` : 'No hay respuestas nuevas que importar.';
    } catch (ex) { info.textContent = ''; toast(ex.message, 'error'); }
  };
  const ir = guardarBoton('Importar', async () => {
    if (!nuevas.length) { toast('Elige primero el Excel (con respuestas nuevas).', 'error'); return; }
    try { await api.insMany('ac_formulario_respuestas', nuevas.map((n) => ({ ...n, estado: n.created_at.slice(0, 10) < corte.value ? 'procesada' : 'nueva' }))); toast(`${nuevas.length} respuestas importadas`); d.cerrar(); recargar(); } catch (ex) { toast('No se ha importado: ' + ex.message, 'error'); }
  });
  d.pie.append(h('span'), ir);
}
