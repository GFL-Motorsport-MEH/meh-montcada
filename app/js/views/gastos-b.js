// Pestaña «Gastos B»: pagos en EFECTIVO y SIN FACTURA (las dos cosas a la vez), de todos los cursos y todos los centros.
// Es una hoja aparte de Gastos: no salen en la hoja general ni en lo que se envía a la gestoría. En los balances sí cuentan
// (en Balance se pueden quitar con «Sin gastos B»).
// No hay que «mover» nada a mano: un gasto con método Efectivo y marcado «sin factura» está aquí; si se le adjunta factura
// o se cambia el método, vuelve a la hoja general.
import { h, clear, fmtEUR2, fmtFecha, num, capitalizar, normalizar, cargando, descargarCSV, toast } from '../ui.js';
import { abrirGastoForm } from './gasto-form.js';
import { esGastoB } from '../gasto-b.js';
import { vista } from '../vista.js';

export async function renderGastosB(view, ctx) {
  clear(view, cargando());
  const { state } = ctx;
  const cursos = state.cursosVisibles;
  const nombreCurso = new Map(cursos.map((c) => [c.id, c.nombre]));
  const principal = ctx.centroPrincipal()?.id;
  const nombreCentro = new Map(state.centros.map((c) => [c.id, ctx.tituloCentro(c.nombre)]));
  const centroDe = (g) => g.centro_id || principal;
  let todos = [];
  async function cargar() {
    const listas = await Promise.all(cursos.map((c) => ctx.gastos(c.id).catch(() => [])));
    todos = listas.flat().filter(esGastoB);
  }
  await cargar();
  ctx.cargarSugerencias();

  const f = vista('gastosB.f', { q: '', curso: '', centro: '', tipo: '' });
  const fecha = (g) => g.fecha_pago || g.fecha_factura || '';
  const fQ = h('input', { type: 'search', placeholder: 'Buscar persona, concepto, comentario…', value: f.q, 'aria-label': 'Buscar', oninput: () => { f.q = fQ.value; pintar(); } });
  const opcion = (v, t, actual) => h('option', { value: v, selected: v === actual }, t);
  const fCurso = h('select', { 'aria-label': 'Curso', onchange: () => { f.curso = fCurso.value; pintar(); } }, opcion('', 'Todos los cursos', f.curso), [...cursos].reverse().map((c) => opcion(c.id, c.nombre, f.curso)));
  const fCentro = h('select', { 'aria-label': 'Centro', onchange: () => { f.centro = fCentro.value; pintar(); } }, opcion('', 'Todos los centros', f.centro), state.centros.map((c) => opcion(c.id, ctx.tituloCentro(c.nombre), f.centro)));
  const fTipo = h('select', { 'aria-label': 'Tipo', onchange: () => { f.tipo = fTipo.value; pintar(); } });
  const pintarTipos = () => clear(fTipo, opcion('', 'Todos los tipos', f.tipo), [...new Set(todos.map((g) => g.tipo).filter(Boolean))].sort().map((t) => opcion(t, t, f.tipo)));

  const filtrados = () => {
    const q = normalizar(f.q.trim());
    return todos.filter((g) => (!f.curso || g.curso_id === f.curso) && (!f.centro || centroDe(g) === f.centro) && (!f.tipo || g.tipo === f.tipo)
      && (!q || normalizar(`${g.empresa} ${g.concepto} ${g.comentarios} ${g.tipo} ${g.factura_nr} ${g.cantidad}`).includes(q)))
      .sort((a, b) => fecha(b).localeCompare(fecha(a)) || (a.empresa || '').localeCompare(b.empresa || '', 'es'));
  };

  const resumen = h('div', { class: 'card gb-resumen', style: 'margin-bottom:12px' });
  const tbody = h('tbody');
  const titulo = h('div', { class: 'count' });

  function pintarResumen(lista) {
    // total por curso y centro
    const cs = [...new Set(lista.map((g) => g.curso_id))].sort((a, b) => (nombreCurso.get(a) || '').localeCompare(nombreCurso.get(b) || ''));
    const ces = [...new Set(lista.map(centroDe))];
    const tot = (fn) => lista.filter(fn).reduce((s, g) => s + num(g.cantidad), 0);
    clear(resumen, h('h3', { class: 'sub-titulo' }, 'Total por curso'),
      lista.length ? h('table', { class: 'data tabla-compacta', style: 'width:auto; min-width:420px' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Curso'), ces.length > 1 ? ces.map((c) => h('th', { class: 'num' }, nombreCentro.get(c) || '—')) : null, h('th', { class: 'num' }, 'Total'), h('th', { class: 'num' }, 'Pagos'))),
        h('tbody', {}, cs.map((c) => h('tr', {}, h('td', {}, nombreCurso.get(c) || '—'),
          ces.length > 1 ? ces.map((ce) => h('td', { class: 'num' }, fmtEUR2(tot((g) => g.curso_id === c && centroDe(g) === ce)))) : null,
          h('td', { class: 'num' }, h('strong', {}, fmtEUR2(tot((g) => g.curso_id === c)))), h('td', { class: 'num' }, String(lista.filter((g) => g.curso_id === c).length))))),
        h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), ces.length > 1 ? ces.map((ce) => h('td', { class: 'num' }, fmtEUR2(tot((g) => centroDe(g) === ce)))) : null,
          h('td', { class: 'num' }, h('strong', {}, fmtEUR2(tot(() => true)))), h('td', { class: 'num' }, String(lista.length)))))
        : h('p', { class: 'muted small' }, 'No hay pagos con estos filtros.'));
  }

  function pintar() {
    const lista = filtrados();
    const total = lista.reduce((s, g) => s + num(g.cantidad), 0);
    titulo.textContent = `${lista.length} de ${todos.length} pagos · total ${fmtEUR2(total)}`;
    pintarResumen(lista);
    clear(tbody, lista.length ? lista.map((g) => h('tr', { class: 'clickable', tabindex: 0, title: 'Abrir la ficha del gasto', onclick: () => editar(g), onkeydown: (e) => { if (e.key === 'Enter') editar(g); } },
      h('td', {}, fecha(g) ? fmtFecha(fecha(g)) : '—'),
      h('td', {}, nombreCurso.get(g.curso_id) || '—', g.mes ? h('div', { class: 'small muted' }, capitalizar(g.mes)) : null),
      h('td', {}, nombreCentro.get(centroDe(g)) || '—'),
      h('td', {}, g.empresa || '—'),
      h('td', {}, g.tipo || ''),
      h('td', {}, g.concepto || '', g.factura_nr && g.factura_nr !== g.empresa ? h('div', { class: 'small muted' }, g.factura_nr) : null),
      h('td', { class: 'num' }, fmtEUR2(num(g.cantidad))),
      h('td', { class: 'small' }, g.comentarios || '')))
      : h('tr', {}, h('td', { colspan: '8', class: 'empty' }, todos.length ? 'Ningún pago coincide con los filtros.' : 'No hay pagos en efectivo sin factura.')));
  }

  const alGuardar = (curso0) => async (nuevo) => {
    ctx.invalidar(curso0); if (nuevo?.curso_id) ctx.invalidar(nuevo.curso_id);
    await cargar(); pintarTipos(); pintar(); ctx.refrescarResumen?.();
    if (nuevo && !esGastoB(nuevo)) toast('Ya no es efectivo sin factura: vuelve a la hoja de Gastos');
  };
  function editar(g) {
    abrirGastoForm({ gasto: g, ctx, onGuardado: alGuardar(g.curso_id), onBorrado: alGuardar(g.curso_id), onDividido: alGuardar(g.curso_id) });
  }
  function nuevo() {
    abrirGastoForm({ gasto: null, ctx, inicial: { metodo_pago: 'Efectivo', sin_factura: true, pago: 'True', check_banca: false }, onGuardado: alGuardar(ctx.cursoActual().id), onBorrado: () => {} });
  }
  function exportar() {
    const cab = ['Fecha', 'Curso', 'Mes', 'Centro', 'Persona / empresa', 'Tipo', 'Concepto', 'Referencia', 'Importe', 'Comentarios'];
    descargarCSV('gastos_B_efectivo_sin_factura.csv', [cab, ...filtrados().map((g) => [fecha(g), nombreCurso.get(g.curso_id) || '', g.mes || '', nombreCentro.get(centroDe(g)) || '', g.empresa || '', g.tipo || '', g.concepto || '', g.factura_nr || '', num(g.cantidad).toFixed(2).replace('.', ','), g.comentarios || ''])]);
  }

  pintarTipos();
  clear(view,
    h('div', { class: 'section-head' },
      h('div', {}, h('h2', {}, 'Gastos B · efectivo sin factura'), titulo,
        h('div', { class: 'count small muted' }, 'Todos los cursos y centros. Son los gastos pagados en efectivo y marcados «sin factura» (las dos cosas). No salen en la hoja de Gastos ni en lo que se envía a la gestoría; en los balances sí cuentan (en Balance puedes verlos «sin gastos B»).')),
      h('div', { class: 'section-actions' },
        h('button', { class: 'btn', onclick: exportar }, 'Exportar CSV'),
        ctx.puedeEditar() ? h('button', { class: 'btn primary', onclick: nuevo }, '+ Nuevo pago B') : null)),
    h('div', { class: 'filters filters-4' }, h('div', { class: 'search' }, fQ), fCurso, fCentro, fTipo),
    resumen,
    h('div', { class: 'table-wrap' }, h('table', { class: 'data tabla-gastos-b' },
      h('thead', {}, h('tr', {}, ['Fecha', 'Curso', 'Centro', 'Persona / empresa', 'Tipo', 'Concepto', 'Importe', 'Comentarios'].map((t) => h('th', { class: t === 'Importe' ? 'num' : '' }, t)))), tbody)));
  pintar();
}
