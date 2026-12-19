// Plantillas de gastos que se repiten (gastos mensuales y nóminas):
//  - Configuración > Plantillas de gastos: crear, editar, activar/desactivar, borrar y sugerir desde los gastos.
//  - Gastos > "Generar gastos del mes": crea de una vez los gastos de un mes a partir de las plantillas.
import { h, clear, cargando, toast, confirmar, fmtEUR2, num, MESES, capitalizar, tituloCategoria, importeEscrito } from '../ui.js';
import * as db from '../db.js';
import { registrarSeccionConfig } from './config.js';
import { propuestaDesdePlantillas, sugerirPlantillas } from '../gastos-ops.js';

const GRUPOS = [['mensual', 'Gastos mensuales'], ['nomina', 'Nóminas']];
// primero los gastos mensuales, luego las nóminas, y dentro de cada grupo el orden que haya puesto el usuario
const porOrden = (a, b) => (a.grupo === b.grupo ? 0 : a.grupo === 'mensual' ? -1 : 1) || (a.orden ?? 0) - (b.orden ?? 0);
const leerImporte = importeEscrito;

async function cargarPlantillas(ctx) {
  if (!ctx.state.plantillas) ctx.state.plantillas = await db.getPlantillas();
  return ctx.state.plantillas;
}

function selectSubcat(ctx, valor, label) {
  return h('select', { 'aria-label': label, class: 'select-celda' }, h('option', { value: '' }, '— categoría —'),
    ctx.state.taxonomia.map((c) => h('optgroup', { label: tituloCategoria(c.nombre) },
      c.subcategorias.map((s) => h('option', { value: s.id, selected: s.id === valor }, `${tituloCategoria(c.nombre)} › ${s.nombre}`)))));
}
const catDeSub = (ctx, subId) => ctx.state.taxonomia.find((c) => c.subcategorias.some((s) => s.id === subId))?.id || null;

async function renderPlantillas(cont, ctx) {
  clear(cont, cargando());
  const plantillas = await cargarPlantillas(ctx);
  const metodos = (ctx.state.listas || []).filter((x) => x.lista === 'metodo_pago').map((x) => x.valor);
  const secciones = {};

  async function guardar(p, cambios, el) {
    el?.classList.add('saving');
    try { Object.assign(p, await db.actualizarPlantilla(p.id, cambios)); el?.classList.add('saved'); setTimeout(() => el?.classList.remove('saved'), 900); pintarTotales(); }
    catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    finally { el?.classList.remove('saving'); }
  }

  // Misma presentación que la hoja de Gastos: una línea por plantilla, celdas editables y desplegables
  const tipos = [...new Set([...(ctx.state.listas || []).filter((x) => x.lista === 'tipo').map((x) => x.valor), ...plantillas.map((p) => p.tipo)].filter(Boolean))];
  const periodicidades = [...new Set([...(ctx.state.listas || []).filter((x) => x.lista === 'periodicidad').map((x) => x.valor), ...plantillas.map((p) => p.periodicidad)].filter(Boolean))];
  const varios = ctx.state.centros.length > 1;
  const COLS = [['c-mov', '', 'Arrastra la fila para cambiar el orden'], ['c-sel', 'Activa', 'Plantilla activa'], ['c-dia', 'Día', 'Día del mes del pago'], varios ? ['c-centro', 'Centro'] : null, ['c-tipo', 'Tipo'],
    ['c-emp', 'Empresa / persona'], ['c-conc', 'Concepto', 'En el concepto, {mes} se cambia por el mes'], ['c-cat', 'Categoría'], ['c-sub', 'Subcategoría'],
    ['c-per', 'Periodicidad'], ['c-met', 'Método'], ['c-imp', 'Importe'], ['c-ico', '']].filter(Boolean);

  function fila(p) {
    const txt = (campo, label, attrs = {}) => {
      const i = h('input', { type: 'text', class: 'gc', value: campo === 'cantidad' ? (p[campo] == null ? '' : fmtEUR2(p[campo]).replace(/\s?€/, '')) : (p[campo] ?? ''), 'aria-label': `${label} · ${p.empresa}`, spellcheck: 'false', ...attrs });
      i.setAttribute('enterkeyhint', 'done'); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); });
      i.addEventListener('blur', () => {
        let v = i.value.trim();
        if (campo === 'cantidad') { v = leerImporte(v); if (Number.isNaN(v)) { i.classList.add('invalid'); toast('Importe no válido', 'error'); return; } i.classList.remove('invalid'); i.value = v == null ? '' : fmtEUR2(v).replace(/\s?€/, ''); }
        if (campo === 'dia_pago') { v = v === '' ? null : Math.min(31, Math.max(1, parseInt(v, 10) || 1)); i.value = v ?? ''; }
        if (campo === 'empresa' && !v) { i.value = p.empresa; return; }
        if ((v ?? null) === (p[campo] ?? null) || (campo === 'cantidad' && num(v) === num(p[campo]) && p[campo] != null)) return;
        guardar(p, { [campo]: v === '' ? null : v }, i).then(() => { if (campo === 'empresa') pintar(); });
      });
      return h('td', {}, i);
    };
    const sel = (campo, label, valores, vacio = '—') => {
      const s0 = h('select', { class: 'gc', 'aria-label': `${label} · ${p.empresa}` }, h('option', { value: '' }, vacio),
        [...new Set([...valores, p[campo]].filter(Boolean))].map((v) => h('option', { value: v, selected: v === p[campo] }, v)));
      s0.addEventListener('change', () => guardar(p, { [campo]: s0.value || null }, s0));
      return h('td', {}, s0);
    };
    const catId = p.categoria_id || catDeSub(ctx, p.subcategoria_id);
    const selCat = h('select', { class: 'gc', 'aria-label': `Categoría · ${p.empresa}` }, h('option', { value: '' }, '—'),
      ctx.state.taxonomia.map((c) => h('option', { value: c.id, selected: c.id === catId }, tituloCategoria(c.nombre))));
    const selSub = h('select', { class: 'gc', 'aria-label': `Subcategoría · ${p.empresa}` });
    const pintarSub = () => {
      const cat = ctx.state.taxonomia.find((c) => c.id === selCat.value);
      selSub.replaceChildren(h('option', { value: '' }, cat ? 'Elige…' : '—'), ...(cat ? cat.subcategorias.map((x) => h('option', { value: x.id, selected: x.id === p.subcategoria_id }, x.nombre)) : []));
      selSub.classList.toggle('falta', !!cat && !selSub.value);
    };
    pintarSub();
    selCat.addEventListener('change', () => { const cat = ctx.state.taxonomia.find((c) => c.id === selCat.value); const unica = cat?.subcategorias.length === 1 ? cat.subcategorias[0].id : null;
      guardar(p, { categoria_id: selCat.value || null, subcategoria_id: unica }, selCat).then(pintarSub); });
    selSub.addEventListener('change', () => guardar(p, { subcategoria_id: selSub.value || null, categoria_id: selCat.value || null }, selSub).then(pintarSub));
    const cen = varios ? h('select', { 'aria-label': `Centro · ${p.empresa}`, class: 'gc' }, h('option', { value: '' }, 'General'),
      ctx.state.centros.map((c) => h('option', { value: c.id, selected: c.id === p.centro_id }, ctx.tituloCentro(c.nombre)))) : null;
    cen?.addEventListener('change', () => guardar(p, { centro_id: cen.value || null }, cen));
    const act = h('input', { type: 'checkbox', checked: p.activo !== false, 'aria-label': `Activa · ${p.empresa}`, onchange: () => guardar(p, { activo: act.checked }).then(() => tr.classList.toggle('inactiva', !act.checked)) });
    const asa = h('button', { type: 'button', class: 'asa-fila', title: 'Arrastra la fila para moverla (o usa ↑ ↓ con la flecha del teclado)', 'aria-label': `Mover ${p.empresa} ${p.concepto || ''}`,
      onkeydown: (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); moverPaso(p, e.key === 'ArrowUp' ? -1 : 1).then(() => secciones[p.grupo].querySelector(`tr[data-id="${p.id}"] .asa-fila`)?.focus()); } } }, '⋮⋮');
    const tr = h('tr', { class: p.activo === false ? 'inactiva' : '', dataset: { id: p.id } },
      h('td', { class: 'center' }, asa),
      h('td', { class: 'col-check' }, act),
      txt('dia_pago', 'Día', { inputmode: 'numeric', class: 'gc gc-num' }),
      cen ? h('td', {}, cen) : null,
      sel('tipo', 'Tipo', tipos),
      txt('empresa', 'Empresa', { list: 'dl-pl-empresa' }), txt('concepto', 'Concepto', { placeholder: 'p.ej. Nómina {mes}' }),
      h('td', {}, selCat), h('td', {}, selSub),
      sel('periodicidad', 'Periodicidad', periodicidades),
      sel('metodo_pago', 'Método', metodos),
      txt('cantidad', 'Importe', { class: 'gc gc-num', inputmode: 'decimal' }),
      h('td', { class: 'center' }, h('button', { class: 'ib', type: 'button', title: 'Borrar plantilla', 'aria-label': `Borrar plantilla ${p.empresa}`, onclick: async () => {
        if (!(await confirmar({ titulo: 'Borrar plantilla', texto: `Se borrará la plantilla "${p.empresa} · ${p.concepto || ''}". Los gastos ya creados no se tocan.`, ok: 'Borrar', peligro: true }))) return;
        try { await db.borrarPlantilla(p.id); plantillas.splice(plantillas.indexOf(p), 1); pintar(); } catch (ex) { toast(ex.message, 'error'); }
      } }, '✕')));
    [...tr.children].forEach((td, i) => td.classList.add(COLS[i][0]));
    arrastrable(tr, p);
    return tr;
  }

  // ---------- orden: arrastrar la fila entera (o ↑ ↓ en el asa) ----------
  const delGrupo = (g) => plantillas.filter((p) => p.grupo === g);
  async function mover(p, destino, despues) {
    const lista = delGrupo(p.grupo).sort(porOrden);
    if (destino === p) return;
    lista.splice(lista.indexOf(p), 1);
    const i = destino ? lista.indexOf(destino) + (despues ? 1 : 0) : lista.length;
    lista.splice(i, 0, p);
    lista.forEach((x, k) => { x.orden = k; });           // se ve al momento
    plantillas.sort(porOrden);
    pintar();
    await guardarOrdenBD(lista);
  }
  // guarda solo las que han cambiado respecto a lo que hay en la base de datos
  const enBD = new Map(plantillas.map((p) => [p.id, p.orden]));
  async function guardarOrdenBD(lista) {
    try {
      for (const [k, p] of lista.entries()) {
        if (enBD.get(p.id) === k) continue;
        await db.actualizarPlantilla(p.id, { orden: k }); enBD.set(p.id, k);
      }
    } catch (ex) { toast('No se ha guardado el orden: ' + ex.message, 'error'); }
  }
  async function moverPaso(p, paso) {
    const lista = delGrupo(p.grupo).sort(porOrden);
    const vecino = lista[lista.indexOf(p) + paso];
    if (vecino) await mover(p, vecino, paso > 0);
  }
  let arrastrada = null;
  function arrastrable(tr, p) {
    // se puede agarrar la fila por cualquier sitio salvo los campos de texto y desplegables
    tr.addEventListener('mousedown', (e) => { tr.draggable = !e.target.closest('input, select, textarea, button:not(.asa-fila)'); });
    tr.addEventListener('dragstart', (e) => { arrastrada = p; tr.classList.add('arrastrando'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', p.id); } catch { /* ok */ } });
    tr.addEventListener('dragend', () => { arrastrada = null; tr.draggable = false; document.querySelectorAll('.tabla-plantillas tr').forEach((r) => r.classList.remove('arrastrando', 'suelta-antes', 'suelta-despues')); });
    tr.addEventListener('dragover', (e) => {
      if (!arrastrada || arrastrada.grupo !== p.grupo || arrastrada === p) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      const r = tr.getBoundingClientRect(), abajo = e.clientY > r.top + r.height / 2;
      tr.classList.toggle('suelta-antes', !abajo); tr.classList.toggle('suelta-despues', abajo);
    });
    tr.addEventListener('dragleave', () => tr.classList.remove('suelta-antes', 'suelta-despues'));
    tr.addEventListener('drop', (e) => {
      if (!arrastrada || arrastrada.grupo !== p.grupo) return;
      e.preventDefault();
      const abajo = tr.classList.contains('suelta-despues');
      const mov = arrastrada; arrastrada = null;
      confirmar({ titulo: 'Mover plantilla', texto: `¿Mover «${mov.empresa}${mov.concepto ? ` · ${mov.concepto}` : ''}» ${abajo ? 'debajo' : 'encima'} de «${p.empresa}»?`, ok: 'Mover' }).then((ok) => { if (ok) mover(mov, p, abajo); else document.querySelectorAll('.tabla-plantillas tr').forEach((r) => r.classList.remove('suelta-antes', 'suelta-despues')); });
    });
  }

  const totales = {};
  function pintarTotales() {
    for (const [g] of GRUPOS) {
      const act = plantillas.filter((p) => p.grupo === g && p.activo !== false);
      if (totales[g]) totales[g].textContent = `${act.length} activas · ${fmtEUR2(act.reduce((s, p) => s + num(p.cantidad), 0))} al mes`;
    }
  }
  function pintar() {
    for (const [g] of GRUPOS) {
      const lista = plantillas.filter((p) => p.grupo === g).sort(porOrden);
      clear(secciones[g], lista.length
        ? lista.map(fila)
        : h('tr', {}, h('td', { colspan: 13, class: 'empty' }, 'Sin plantillas. Añade una o pulsa "Sugerir desde los gastos".')));
    }
    pintarTotales();
  }
  async function anadir(grupo, datos = {}) {
    try {
      const p = await db.crearPlantilla({ grupo, empresa: datos.empresa || (grupo === 'nomina' ? 'Nueva persona' : 'Nueva empresa'), concepto: datos.concepto ?? (grupo === 'nomina' ? 'Nómina {mes}' : '{mes}'),
        tipo: datos.tipo || (grupo === 'nomina' ? 'Nomina' : 'Factura'), periodicidad: 'Mensual', orden: Math.max(-1, ...plantillas.filter((x) => x.grupo === grupo).map((x) => x.orden ?? 0)) + 1, ...datos, grupo });
      plantillas.push(p); enBD.set(p.id, p.orden); pintar();
      return p;
    } catch (ex) { toast('No se ha creado: ' + ex.message, 'error'); return null; }
  }
  // Empresas para el desplegable: maestro de empresas + las que aparecen en los gastos de los últimos cursos
  const ultimosCursos = () => { const i = ctx.state.cursos.findIndex((c) => c.id === ctx.cursoActual()?.id); return ctx.state.cursos.slice(Math.max(0, i - 1), i + 1); };
  const dlEmpresa = h('datalist', { id: 'dl-pl-empresa' });
  (async () => {
    const nombres = new Set();
    try { for (const e of await ctx.empresas()) if (e.nombre_comercial) nombres.add(e.nombre_comercial.trim()); } catch { /* sin maestro */ }
    for (const c of ultimosCursos()) { try { for (const g of await ctx.gastos(c.id)) if (g.empresa) nombres.add(g.empresa.trim()); } catch { /* curso sin datos */ } }
    dlEmpresa.replaceChildren(...[...nombres].sort((a, b) => a.localeCompare(b, 'es')).map((n) => h('option', { value: n })));
  })();

  // Crear / actualizar plantillas a partir de lo que se repite cada mes (nunca borra: solo añade o actualiza)
  async function crearDesdeGastos() {
    const cursos = ultimosCursos();
    const gastos = [];
    for (const c of cursos) for (const g of await ctx.gastos(c.id)) gastos.push({ ...g, mes: `${c.id}|${g.mes}` });
    const props = sugerirPlantillas(gastos, []);
    const clave = (e, sub) => `${String(e || '').trim().toLowerCase()}|${sub || ''}`;
    const existentes = new Map(plantillas.map((p) => [clave(p.empresa, p.subcategoria_id), p]));
    const CAMPOS = [['cantidad', 'importe'], ['dia_pago', 'día'], ['metodo_pago', 'método'], ['categoria_id', 'categoría'], ['tipo', 'tipo']];
    const filas = [];
    for (const s of props) {
      const { meses, ...datos } = s;
      const p = existentes.get(clave(s.empresa, s.subcategoria_id));
      if (!p) { filas.push({ nuevo: true, s, datos, texto: `${s.empresa} · ${s.concepto || ''} · ${fmtEUR2(s.cantidad)} · ${meses} meses` }); continue; }
      const cambios = {};
      for (const [k] of CAMPOS) if (datos[k] != null && datos[k] !== '' && (k === 'cantidad' ? num(datos[k]) !== num(p[k]) : datos[k] !== p[k])) cambios[k] = datos[k];
      if (Object.keys(cambios).length) filas.push({ nuevo: false, p, cambios, texto: `${p.empresa}: ` + Object.keys(cambios).map((k) => `${CAMPOS.find((c) => c[0] === k)[1]} ${k === 'cantidad' ? fmtEUR2(p[k]) + ' → ' + fmtEUR2(cambios[k]) : (p[k] ?? '—') + ' → ' + cambios[k]}`).join(' · ') });
    }
    if (!filas.length) { toast(`Las plantillas ya están al día con los gastos de ${cursos.map((c) => c.nombre).join(' y ')}.`); return; }
    filas.forEach((f) => { f.chk = h('input', { type: 'checkbox', checked: true, 'aria-label': f.texto }); });
    const lista = (nuevo) => filas.filter((f) => f.nuevo === nuevo);
    const ok = await confirmar({ titulo: 'Crear / actualizar plantillas', ok: 'Aplicar',
      texto: h('div', {}, h('p', { class: 'muted small' }, `Gastos que se repiten al menos 5 meses en ${cursos.map((c) => c.nombre).join(' y ')}. No se borra ninguna plantilla.`),
        lista(true).length ? h('div', {}, h('h4', {}, `Nuevas (${lista(true).length})`), h('ul', { class: 'lista-checks' }, lista(true).map((f) => h('li', {}, h('label', { class: 'check small' }, f.chk, f.texto, h('span', { class: 'pill' }, f.s.grupo === 'nomina' ? 'nómina' : 'mensual')))))) : null,
        lista(false).length ? h('div', {}, h('h4', {}, `A actualizar (${lista(false).length})`), h('ul', { class: 'lista-checks' }, lista(false).map((f) => h('li', {}, h('label', { class: 'check small' }, f.chk, f.texto))))) : null) });
    if (!ok) return;
    let n = 0, u = 0;
    for (const f of filas.filter((x) => x.chk.checked)) {
      if (f.nuevo) { if (await anadir(f.s.grupo, f.datos)) n++; }
      else { try { Object.assign(f.p, await db.actualizarPlantilla(f.p.id, f.cambios)); u++; } catch (ex) { toast('No se ha actualizado ' + f.p.empresa + ': ' + ex.message, 'error'); } }
    }
    pintar();
    toast(`${n} plantillas nuevas · ${u} actualizadas`);
  }

  const sugCont = h('div');
  async function sugerir() {
    const curso = ctx.cursoActual();
    const sug = sugerirPlantillas(await ctx.gastos(curso.id), plantillas);
    if (!sug.length) { clear(sugCont, h('p', { class: 'muted small' }, `No hay más gastos que se repitan cada mes en ${curso.nombre}.`)); return; }
    clear(sugCont, h('section', { class: 'card sugerencias' }, h('h3', {}, `Sugerencias (gastos que se repiten en ${curso.nombre})`),
      h('ul', {}, sug.map((s) => {
        const li = h('li', {}, h('span', {}, h('strong', {}, s.empresa), ` · ${s.concepto || ''} · ${fmtEUR2(s.cantidad)} · ${s.meses} meses`, h('span', { class: 'pill' }, s.grupo === 'nomina' ? 'nómina' : 'mensual')),
          h('button', { class: 'btn small', onclick: async () => { const { meses, ...datos } = s; if (await anadir(s.grupo, datos)) li.remove(); } }, 'Añadir'));
        return li;
      }))));
  }

  clear(cont,
    h('div', { class: 'section-head' }, h('div', {}, h('h2', {}, 'Plantillas de gastos'),
      h('div', { class: 'count' }, 'Gastos que se repiten cada mes y nóminas. Cada plantilla va a su centro; las de centro «General» se generan en cualquiera. Desde Gastos > "Generar gastos del mes" se crean todos de una vez. En el concepto, {mes} se cambia por el mes.')),
      h('div', { class: 'section-actions' }, h('button', { class: 'btn primary', onclick: crearDesdeGastos, title: 'Crea las que faltan y actualiza importes, día y método de las que ya hay. No borra nada.' }, 'Crear / actualizar plantillas'),
        h('button', { class: 'btn', onclick: sugerir }, 'Sugerir desde los gastos'))),
    sugCont,
    dlEmpresa,
    GRUPOS.map(([g, titulo]) => {
      secciones[g] = h('tbody');
      totales[g] = h('span', { class: 'muted small' });
      return h('section', { class: 'card lista-card' },
        h('div', { class: 'section-head' }, h('div', {}, h('h3', {}, titulo), totales[g]), h('button', { class: 'btn small primary', onclick: () => anadir(g) }, g === 'nomina' ? '+ Añadir nómina' : '+ Añadir gasto mensual')),
        h('div', { class: 'table-wrap' }, h('table', { class: `data tabla-gastos tabla-plantillas pl-${g}` },
          h('colgroup', {}, COLS.map(([c]) => h('col', { class: c }))),
          h('thead', {}, h('tr', {}, COLS.map(([c, t, title]) => h('th', { scope: 'col', class: c + (c === 'c-imp' ? ' num' : ''), title }, t)))),
          secciones[g])));
    }));
  pintar();
}
registrarSeccionConfig('plantillas', renderPlantillas);

// ---------- Generar gastos del mes ----------
export async function generarGastosDelMes(ctx, { curso, gastos, onCreados }) {
  const plantillas = await cargarPlantillas(ctx);
  if (!plantillas.some((p) => p.activo !== false)) { toast('No hay plantillas activas. Créalas en Configuración > Plantillas de gastos.', 'error'); return; }
  const hoyMes = MESES[(new Date().getMonth() + 4) % 12];
  const selMes = h('select', { 'aria-label': 'Mes a generar' }, MESES.map((m) => h('option', { value: m, selected: m === hoyMes }, capitalizar(m))));
  const selGrupo = h('select', { 'aria-label': 'Qué generar' }, h('option', { value: '' }, 'Mensuales y nóminas'), GRUPOS.map(([g, t]) => h('option', { value: g }, t)));
  const tbody = h('tbody');
  const resumen = h('div', { class: 'muted small' });
  let filas = [];
  function pintar() {
    // con un centro elegido: las plantillas de ese centro y las generales (sin centro); sin centro elegido: todas
    const centroSel = ctx.centroActual();
    const lista = plantillas.filter((p) => (!selGrupo.value || p.grupo === selGrupo.value) && (!centroSel || !p.centro_id || p.centro_id === centroSel.id)).sort(porOrden);
    filas = propuestaDesdePlantillas(lista, { curso, mes: selMes.value, existentes: gastos, centroPorDefecto: ctx.centroActual()?.id || ctx.centroPrincipal()?.id }).map((x) => ({
      ...x, chk: h('input', { type: 'checkbox', checked: !x.duplicado, 'aria-label': `Crear ${x.gasto.empresa} ${x.gasto.concepto}`, onchange: total }),
      imp: h('input', { type: 'text', class: 'cell', inputmode: 'decimal', value: x.gasto.cantidad ? x.gasto.cantidad.toFixed(2).replace('.', ',') : '', 'aria-label': `Importe ${x.gasto.empresa}`, placeholder: 'sin importe', oninput: total }),
    }));
    clear(tbody, filas.map((x) => h('tr', { class: x.duplicado ? 'duplicado' : '' },
      h('td', { class: 'center' }, x.chk), h('td', {}, x.gasto.empresa, h('span', { class: 'line2' }, x.gasto.concepto)),
      h('td', { class: 'mono' }, x.gasto.fecha_pago), h('td', { class: 'cell-td' }, x.imp),
      h('td', {}, x.duplicado ? h('span', { class: 'pill warn' }, 'ya existe') : ''))));
    total();
  }
  function total() {
    const sel = filas.filter((x) => x.chk.checked);
    resumen.textContent = `${sel.length} gastos · ${fmtEUR2(sel.reduce((s, x) => s + num(leerImporte(x.imp.value)), 0))}`;
  }
  selMes.addEventListener('change', pintar); selGrupo.addEventListener('change', pintar);
  pintar();
  const ok = await confirmar({ titulo: `Generar gastos del mes · ${curso.nombre}`, ok: 'Crear gastos',
    texto: h('div', { class: 'generar' }, h('div', { class: 'generar-ctrl' }, h('label', { class: 'check small' }, 'Mes', selMes), h('label', { class: 'check small' }, selGrupo), resumen),
      h('p', { class: 'muted small' }, 'Revisa los importes (las nóminas pueden variar). Puedes dejar el importe en blanco y rellenarlo después (se crea con 0,00 €). Los que ya existen en ese mes salen desmarcados.'),
      h('div', { class: 'table-wrap generar-tabla' }, h('table', { class: 'data' }, h('thead', {}, h('tr', {}, ['', 'Gasto', 'Fecha', 'Importe', ''].map((t, i) => h('th', { scope: 'col', class: i === 3 ? 'num' : '' }, t)))), tbody))) });
  if (!ok) return;
  const nuevos = [];
  for (const x of filas.filter((f) => f.chk.checked)) {
    const v0 = leerImporte(x.imp.value);   // vacío = sin cantidad todavía (0): se rellena después
    if (Number.isNaN(v0)) { toast(`El importe de ${x.gasto.empresa} no es válido.`, 'error'); return; }
    const v = v0 ?? 0;
    const cat = ctx.state.taxonomia.find((c) => c.id === x.gasto.categoria_id);
    const sub = cat?.subcategorias.find((s) => s.id === x.gasto.subcategoria_id);
    nuevos.push({ ...x.gasto, cantidad: v, categoria_texto: cat ? tituloCategoria(cat.nombre) : null, subcategoria_texto: sub?.nombre || null });
  }
  if (!nuevos.length) { toast('No has marcado ningún gasto.'); return; }
  try {
    const creados = await db.crearGastos(nuevos);
    toast(`${creados.length} gastos creados en ${capitalizar(selMes.value)}`);
    onCreados(creados);
  } catch (ex) { toast('No se han creado: ' + ex.message, 'error'); }
}
