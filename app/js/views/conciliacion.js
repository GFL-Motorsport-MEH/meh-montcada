// Control > Conciliación bancaria: cuentas, importar extractos (CSV/Excel), conciliar con los gastos y revisar lo pendiente.
import { h, clear, cargando, toast, confirmar, fmtEUR2, fmtFecha, num, normalizar, leerHojaArchivo, descargarCSV } from '../ui.js';
import { cursoContable } from '../gastos-ops.js';
import * as db from '../db.js';
import { vista, filtroFecha, pasaFecha, describirFecha, crearAviso, vincular as vincularCampo, FECHA_VACIA } from '../vista.js';
import { registrarSeccion } from './control.js';
import { parsearExtracto, ponerClaves, cuentaDeArchivo, conciliar, conciliarPorImporte, conciliarComisiones, acumularComisiones, esGastoComision, comisionAbierta, familiaComision, tipoCobro, conciliarDevoluciones, gastosParaMov, movsParaGasto, asignadoMov, asignadoGasto, restanteMov, restanteGasto, esAbono, esDevolucion, bancoDeCuenta, esperadoRemesas, ingresadoRemesas, asignadoRemesasMov, sugerirRemesas, aprenderAlias, motivoGasto } from '../banco.js';
import * as acApi from '../academia/api.js';
import { abrirGastoForm } from './gasto-form.js';
import { verGastosDeMov } from '../vinculos.js';
import { abrirFactura } from '../factura-archivo.js';
import { formatoIBAN, ibanValido } from './config.js';

const ESTADOS = [['pendiente', 'Pendientes'], ['conciliado', 'Conciliados'], ['ignorado', 'Ignorados'], ['', 'Todos']];

async function renderConciliacion(cont, ctx) {
  ctx.cargarSugerencias(); // para los desplegables (empresa, tipo…) de «Crear gasto»
  clear(cont, cargando());
  const { state } = ctx;
  const admin = ctx.esAdmin();
  const [cuentas, movs, enlaces, movRem, envios] = await Promise.all([db.getCuentas(), state.movimientos ? Promise.resolve(state.movimientos) : db.getMovimientos(), state.movGastos ? Promise.resolve(state.movGastos) : db.getMovGastos(),
    state.movRemesas ? Promise.resolve(state.movRemesas) : db.getMovRemesas().catch(() => []), db.getRemesaEnvios().catch(() => [])]);
  const devs = state.movDevs || await db.getMovDevoluciones().catch(() => []);
  state.movDevs = devs;   // devoluciones enlazadas con el pago original (se modifica en el sitio)
  const impagos = state.movImpagos || await db.getMovImpagos().catch(() => []);   // impagos de recibos con su alumno (solo información)
  state.movImpagos = impagos;
  const cuotasRem = await db.getCuotasRemesas().catch(() => []);   // cuotas de Pagos que van en remesa
  const alumnosMap = new Map((await acApi.alumnos().catch(() => [])).map((a) => [a.id, a]));
  const alumnoDeImpago = (x) => { const a = alumnosMap.get(x.alumno_id); return a ? `${a.apellidos || ''}${a.apellidos && a.nombre ? ', ' : ''}${a.nombre || ''}` : ''; };
  const esImpago = (m) => num(m.importe) < 0 && /impag|devol\w*\s+recibo|devol\w*\s+adeudo|rechaz|retroc/.test(normalizar(m.concepto || '')) && !/^liquidacion/.test(normalizar(m.concepto || ''));
  state.movRemesas = movRem;   // ingresos de remesas enlazados (se modifica en el sitio)
  state.movimientos = movs; state.movGastos = enlaces;   // `enlaces` se modifica siempre en el sitio: lo comparten Conciliación y Gestoría
  const gastosPorCurso = new Map();
  for (const c of state.cursosVisibles) gastosPorCurso.set(c.id, await ctx.gastos(c.id));
  const todosGastos = () => [...gastosPorCurso.values()].flat();
  const gastoPorId = () => new Map(todosGastos().map((g) => [g.id, g]));
  const r2c = (n) => Math.round(n * 100) / 100;
  const asigRem = (m) => asignadoRemesasMov(m, movRem);
  const TOL = 0.10;   // margen de céntimos: a veces el banco y las facturas se descuadran unos céntimos
  // Busca entre `extras` el grupo (hasta 4) cuya suma cierra la diferencia `dif` dentro del margen; null si no hay o hay varias opciones
  function cierraDif(extras, dif) {
    if (dif <= TOL) return null;
    const lista = extras.slice(0, 24), res = [];
    const rec = (i, sel, suma) => { if (res.length > 1) return; if (sel.length && Math.abs(suma - dif) <= TOL) { res.push([...sel]); return; } if (sel.length >= 4 || i >= lista.length) return; for (let j = i; j < lista.length; j++) { sel.push(lista[j]); rec(j + 1, sel, suma + num(lista[j].cantidad)); sel.pop(); } };
    rec(0, [], 0);
    return res.length === 1 ? res[0] : null;
  }
  const asigDev = (m) => r2c(devs.filter((d) => d.movimiento_id === m.id).reduce((s, d) => s + num(d.importe), 0));
  // El enlace con el pago original (devoluciones) es una segunda vista del mismo importe: solo cuenta para completar si no hay abono / remesas enlazados
  const restTotal = (m) => r2c(restanteMov(m, enlaces) - asigRem(m) - (enlaces.some((e) => e.movimiento_id === m.id) || movRem.some((x) => x.movimiento_id === m.id) ? 0 : asigDev(m)));   // lo que falta por cubrir de un movimiento (facturas/abonos + remesas)
  const nombreCentro = (id) => ctx.tituloCentro(state.centros.find((c) => c.id === id)?.nombre || '');
  const nombreCuenta = (id) => cuentas.find((c) => c.id === id)?.nombre || '—';
  const f = vista('conciliacion.f', { cuenta: '', estado: 'pendiente', tipo: 'pagos', q: '', fecha: { ...FECHA_VACIA } });
  if (f.cuenta && !cuentas.some((c) => c.id === f.cuenta)) f.cuenta = '';
  let limite = 150;

  // ---- actualizar gastos en la caché de la app ----
  function refrescarGastos(actualizados) {
    for (const g of actualizados) {
      const lista = gastosPorCurso.get(g.curso_id);
      if (!lista) continue;
      const i = lista.findIndex((x) => x.id === g.id);
      if (i >= 0) lista[i] = g; else lista.unshift(g);
      ctx.setGastos(g.curso_id, lista);
    }
  }
  function refrescarMovs(actualizados) {
    const porId = new Map(actualizados.map((m) => [m.id, m]));
    for (let i = 0; i < movs.length; i++) if (porId.has(movs[i].id)) movs[i] = porId.get(movs[i].id);
  }

  // ---- enlaces movimiento <-> gasto: un pago puede cubrir varias facturas y una factura puede pagarse en varios pagos ----
  const fg = (g) => g.fecha_pago || g.fecha_factura;
  const textoGasto = (g) => `${fmtFecha(fg(g))} · ${g.empresa || '—'}${g.factura_nr ? ` · ${g.factura_nr}` : ''} · ${g.concepto || ''} · ${fmtEUR2(num(g.cantidad))}`;
  const textoMov = (m) => `${fmtFecha(m.fecha)} · ${m.concepto || '—'} · ${fmtEUR2(num(m.importe))}`;
  // Aplica un cambio de enlaces en la lista local: quita los de los movimientos/gastos indicados y añade los nuevos. Devuelve lo tocado.
  function aplicarLocal({ quitarMovs = [], quitarGastos = [], nuevos = [] }) {
    const tocM = new Set(quitarMovs), tocG = new Set(quitarGastos);
    for (let i = enlaces.length - 1; i >= 0; i--) {
      const e = enlaces[i];
      if (quitarMovs.includes(e.movimiento_id) || quitarGastos.includes(e.gasto_id)) { tocM.add(e.movimiento_id); tocG.add(e.gasto_id); enlaces.splice(i, 1); }
    }
    for (const n of nuevos) {
      const i = enlaces.findIndex((e) => e.movimiento_id === n.movimiento_id && e.gasto_id === n.gasto_id);
      if (i >= 0) enlaces[i] = { ...enlaces[i], ...n }; else enlaces.push(n);
      tocM.add(n.movimiento_id); tocG.add(n.gasto_id);
    }
    return { movIds: [...tocM], gastoIds: [...tocG] };
  }
  // Recalcula el estado de los movimientos (conciliado solo si sus enlaces suman su importe) y el "comprobado en banco" de los gastos
  async function recalcular({ movIds, gastoIds }) {
    const porEstado = new Map();
    for (const id of movIds) {
      const m = movs.find((x) => x.id === id); if (!m) continue;
      const mis = enlaces.filter((e) => e.movimiento_id === id);
      const conRem = movRem.some((x) => x.movimiento_id === id);
      const conDev = devs.some((d) => d.movimiento_id === id);
      const completo = (mis.length > 0 || conRem || conDev) && Math.abs(restTotal(m)) <= TOL;
      const estado = completo ? 'conciliado' : (m.estado === 'ignorado' && !mis.length && !conRem && !conDev ? 'ignorado' : 'pendiente');
      const gasto_id = mis[0]?.gasto_id || null;
      if (m.estado !== estado || (m.gasto_id || null) !== gasto_id) { const k = `${estado}|${gasto_id || ''}`; if (!porEstado.has(k)) porEstado.set(k, { estado, gasto_id, ids: [] }); porEstado.get(k).ids.push(id); }
    }
    for (const { estado, gasto_id, ids } of porEstado.values()) refrescarMovs(await db.actualizarMovimientos(ids, { estado, gasto_id }));
    const marcar = [], desmarcar = [];
    const porId = gastoPorId();
    for (const id of gastoIds) {
      const g = porId.get(id); if (!g) continue;
      const completo = asignadoGasto(g, enlaces) > 0.009 && Math.abs(restanteGasto(g, enlaces)) <= TOL;
      if (completo && !g.check_banca) marcar.push(id); else if (!completo && g.check_banca) desmarcar.push(id);
    }
    if (marcar.length) {
      // fecha de pago = la del último movimiento enlazado (solo se usa si el gasto no tenía fecha de pago)
      const fechas = {};
      for (const id of marcar) for (const e of enlaces) { if (e.gasto_id !== id) continue; const f = movs.find((x) => x.id === e.movimiento_id)?.fecha; if (f && (!fechas[id] || f > fechas[id])) fechas[id] = f; }
      refrescarGastos(await db.marcarGastosBanca(marcar, true, fechas));
    }
    if (desmarcar.length) refrescarGastos(await db.marcarGastosBanca(desmarcar, false));
  }
  // Escribe en la base de datos y recalcula. alcance: { movimiento_id } o { gasto_id } (sustituye todos sus enlaces) o { nuevos } (solo añade)
  async function guardarEnlaces(alcance, filas) {
    if (alcance.movimiento_id || alcance.gasto_id) {
      const guardados = await db.reemplazarEnlaces(alcance, filas);
      return recalcular(aplicarLocal({ quitarMovs: alcance.movimiento_id ? [alcance.movimiento_id] : [], quitarGastos: alcance.gasto_id ? [alcance.gasto_id] : [], nuevos: guardados }));
    }
    return recalcular(aplicarLocal({ nuevos: await db.insertarEnlaces(filas) }));
  }
  async function quitarEnlacesDe(movId) {
    await db.quitarEnlacesMov([movId]);
    if (devs.some((d) => d.movimiento_id === movId)) { await db.quitarDevolucionesMov([movId]); for (let i = devs.length - 1; i >= 0; i--) if (devs[i].movimiento_id === movId) devs.splice(i, 1); }
    if (movRem.some((x) => x.movimiento_id === movId)) { await db.quitarMovRemesasMov([movId]); for (let i = movRem.length - 1; i >= 0; i--) if (movRem[i].movimiento_id === movId) movRem.splice(i, 1); }
    return recalcular(aplicarLocal({ quitarMovs: [movId] }));
  }

  // Ventana para elegir uno o varios elementos que cubren un importe (facturas para un pago, pagos para una factura, ingresos para un abono).
  // ancla = importe que hay que cubrir; previos = Map id -> importe ya enlazado (se pueden cambiar); buscar(q) -> [{ id, texto, restante }]
  async function elegirEnlaces({ titulo, cabecera, ancla, previos, buscar, ayuda, opciones = [] }) {
    const op = {};
    const sel = new Map([...previos].map(([id, imp]) => [id, imp]));
    const conocidos = new Map();   // id -> { id, texto, restante } (incluye los ya enlazados)
    const q = h('input', { type: 'search', placeholder: 'Buscar por empresa, concepto, nº de factura o importe…', 'aria-label': 'Buscar' });
    const lista = h('div', { class: 'candidatos' });
    const total = h('div', { class: 'small', role: 'status' });
    const r2 = (n) => Math.round(n * 100) / 100;
    function pintarTotal() {
      const suma = r2([...sel.values()].reduce((a, b) => a + (Number(b) || 0), 0)), dif = r2(ancla - suma);
      total.className = `small ${Math.abs(dif) <= TOL ? '' : dif < 0 ? 'critical' : 'muted'}`;
      total.textContent = `Asignado ${fmtEUR2(suma)} de ${fmtEUR2(ancla)}` + (Math.abs(dif) <= TOL ? (Math.abs(dif) > 0.004 ? ` ✓ (diferencia de ${fmtEUR2(Math.abs(dif))}, dentro del margen)` : ' ✓') : dif > 0 ? ` · falta ${fmtEUR2(dif)} (queda como parcial)` : ` · sobran ${fmtEUR2(-dif)}: baja algún importe`);
    }
    function pintarLista() {
      const items = new Map();
      for (const id of sel.keys()) if (conocidos.has(id)) items.set(id, conocidos.get(id));
      for (const c of buscar(q.value, op)) { conocidos.set(c.id, c); if (!items.has(c.id)) items.set(c.id, c); }
      const pendiente = () => r2(ancla - [...sel.values()].reduce((a, b) => a + (Number(b) || 0), 0));
      clear(lista, items.size ? [...items.values()].map((c) => {
        const activo = sel.has(c.id);
        const imp = h('input', { type: 'text', inputmode: 'decimal', 'data-punto': '1', autocomplete: 'off', step: '0.01', min: '0.01', class: 'input-corto', 'aria-label': `Importe de ${c.texto}`, value: activo ? sel.get(c.id) : '', disabled: !activo,
          oninput: () => { sel.set(c.id, imp.value === '' ? '' : Number(imp.value)); pintarTotal(); } });
        const chk = h('input', { type: 'checkbox', checked: activo, onchange: () => {
          if (chk.checked) { const v = r2(Math.min(c.restante, Math.max(pendiente(), 0)) || c.restante); sel.set(c.id, v); imp.value = v; imp.disabled = false; } else { sel.delete(c.id); imp.value = ''; imp.disabled = true; }
          pintarTotal();
        } });
        const ver = c.link ? h('button', { type: 'button', class: 'btn small btn-ver-factura', title: 'Abrir la factura en otra pestaña', onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); abrirFactura(c.link); } }, 'Ver factura') : null;
        return h('label', { class: 'check small cand' }, chk, h('span', {}, c.texto, c.restante !== undefined && c.parcial ? h('span', { class: 'muted' }, ` (por cubrir ${fmtEUR2(c.restante)})`) : null, c.motivo ? h('span', { class: 'line2' }, c.motivo) : null, ver), imp);
      }) : h('p', { class: 'muted small' }, opciones.length ? 'No hay candidatos claros (mismo importe o empresa reconocida). Escribe en el buscador o marca «otros centros».' : 'No hay nada que encaje. Prueba con otra búsqueda.'));
      pintarTotal();
    }
    q.addEventListener('input', pintarLista);
    pintarLista();
    const checks = opciones.length ? h('div', { class: 'filters' }, opciones.map(([clave, label]) => h('label', { class: 'check small' }, h('input', { type: 'checkbox', onchange: (e) => { op[clave] = e.target.checked; pintarLista(); } }), label))) : null;
    const cont = h('div', { class: 'enlazar' }, h('p', {}, cabecera), ayuda ? h('p', { class: 'muted small' }, ayuda) : null, q, checks, lista, total);
    for (;;) {
      const ok = await confirmar({ titulo, ok: 'Guardar enlaces', texto: cont });
      if (!ok) return null;
      const filas = [...sel].map(([id, importe]) => ({ id, importe: Number(importe) }));
      const suma = r2(filas.reduce((a, f) => a + f.importe, 0));
      if (filas.some((f) => !(f.importe > 0))) { toast('Pon un importe mayor que 0 en cada elemento marcado.', 'error'); continue; }
      const pasa = filas.find((f) => conocidos.get(f.id) && f.importe > conocidos.get(f.id).restante + TOL);
      if (pasa) { toast(`«${conocidos.get(pasa.id).texto}» solo tiene ${fmtEUR2(conocidos.get(pasa.id).restante)} por cubrir.`, 'error'); continue; }
      if (suma > ancla + TOL) { toast(`Lo asignado (${fmtEUR2(suma)}) supera el importe a cubrir (${fmtEUR2(ancla)}).`, 'error'); continue; }
      return filas;
    }
  }

  // ---- ingresos de remesas: solo se comprueba que el total ingresado coincide con el total esperado (Sabadell no ingresa por remesas) ----
  const NOMBRE_BANCO = { SABADELL: 'Sabadell', BBVA: 'BBVA' };
  const cursoNombre = (id) => state.cursos.find((c) => c.id === id)?.nombre || '';
  const etiquetaEnvio = (e) => `${e.mes.charAt(0).toUpperCase() + e.mes.slice(1)} · ${cursoNombre(e.curso_id)}`;
  const enviosOrden = () => [...envios].sort((a, b) => (b.enviado_el || '').localeCompare(a.enviado_el || ''));
  const enGrupo = (k) => movRem.filter((x) => x.curso_id === k.curso_id && x.mes === k.mes && x.banco === k.banco);
  const sumaDias = (iso, d) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
  // Ventana para elegir los ingresos del banco que corresponden a las remesas de un mes y banco. Permite cambiar de envío y banco.
  async function vincularRemesas({ env, banco, movPre = null }) {
    let grupo = { curso_id: env.curso_id, mes: env.mes, banco };
    const sel = new Map();   // movimiento_id -> remesa_nombre ('' = total del banco)
    const prevMap = new Map();
    const cargarGrupo = () => {
      sel.clear(); prevMap.clear();
      for (const x of enGrupo(grupo)) { sel.set(x.movimiento_id, x.remesa_nombre || ''); prevMap.set(x.movimiento_id, num(x.importe)); }
      if (movPre && !sel.has(movPre.id)) sel.set(movPre.id, '');
    };
    cargarGrupo();
    const envActual = () => envios.find((e) => e.curso_id === grupo.curso_id && e.mes === grupo.mes) || env;
    const disp = (m) => r2c(restTotal(m) + (prevMap.get(m.id) || 0));
    const selEnv = h('select', { 'aria-label': 'Remesas de' }, enviosOrden().map((e) => h('option', { value: `${e.curso_id}|${e.mes}`, selected: e.curso_id === grupo.curso_id && e.mes === grupo.mes }, etiquetaEnvio(e))));
    const selBanco = h('select', { 'aria-label': 'Banco de las remesas' }, [['SABADELL', 'Sabadell'], ['BBVA', 'BBVA']].map(([v, t]) => h('option', { value: v, selected: v === banco }, t)));
    const desde = h('input', { type: 'date', 'aria-label': 'Ingresos desde' }), hasta = h('input', { type: 'date', 'aria-label': 'Ingresos hasta' });
    const selCuenta = h('select', { 'aria-label': 'Cuenta' }, h('option', { value: '' }, 'Todas las cuentas'), cuentas.map((c) => h('option', { value: c.id }, c.nombre)));
    const q = h('input', { type: 'search', placeholder: 'Buscar concepto o importe…', 'aria-label': 'Buscar ingreso' });
    const lista = h('div', { class: 'candidatos' }); const total = h('div', { class: 'small', role: 'status' });
    const ponerFiltros = () => {
      const e = envActual(); const f0 = (e.enviado_el || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
      desde.value = sumaDias(f0, -7); hasta.value = sumaDias(f0, 75);
      selCuenta.value = cuentas.find((c) => bancoDeCuenta(c) === grupo.banco)?.id || '';
    };
    ponerFiltros();
    const visibles = () => {
      const nq = normalizar(q.value.trim());
      const esDevRec = (m) => num(m.importe) < 0 && /devol|impag|rechaz|retroc/.test(normalizar(m.concepto || ''));
      const l = movs.filter((m) => num(m.importe) !== 0 && (num(m.importe) > 0 || sel.has(m.id) || esDevRec(m) || !!nq) && (sel.has(m.id) || (m.estado !== 'ignorado' && disp(m) > 0.009))
        && (sel.has(m.id) || ((!selCuenta.value || m.cuenta_id === selCuenta.value) && (!desde.value || m.fecha >= desde.value) && (!hasta.value || m.fecha <= hasta.value)))
        && (!nq || sel.has(m.id) || normalizar(`${m.concepto} ${num(m.importe).toFixed(2).replace('.', ',')} ${m.importe}`).includes(nq)));
      return l.sort((a, b) => Number(sel.has(b.id)) - Number(sel.has(a.id)) || a.fecha.localeCompare(b.fecha)).slice(0, 300);
    };
    function pintarTotal() {
      const e = envActual(); const esp = esperadoRemesas(e, grupo.banco);
      const suma = r2c([...sel.keys()].reduce((s, id) => { const m = movs.find((x) => x.id === id); return s + (m ? Math.sign(num(m.importe)) * disp(m) : 0); }, 0)); const dif = r2c(esp - suma);
      total.className = `small ${Math.abs(dif) <= 0.01 ? '' : dif < 0 ? 'critical' : 'muted'}`;
      total.textContent = esp <= 0 ? `Este envío no tiene remesas de ${NOMBRE_BANCO[grupo.banco]}.` : `Ingresos (menos devoluciones) marcados ${fmtEUR2(suma)} de ${fmtEUR2(esp)} esperados` + (Math.abs(dif) <= 0.01 ? ' ✓ cuadra' : dif > 0 ? ` · faltan ${fmtEUR2(dif)}` : ` · sobran ${fmtEUR2(-dif)}`);
    }
    function pintarLista() {
      const e = envActual(); const nombres = (e.resumen || []).filter((x) => x.banco === 'BBVA').map((x) => x.remesa_nombre);
      const vis = visibles();
      clear(lista, vis.length ? vis.map((m) => {
        const chk = h('input', { type: 'checkbox', checked: sel.has(m.id), onchange: () => { if (chk.checked) sel.set(m.id, ''); else sel.delete(m.id); pintarTotal(); pintarLista(); } });
        const rem = grupo.banco === 'BBVA' && sel.has(m.id) ? h('select', { class: 'select-celda', 'aria-label': 'Remesa de este ingreso', onchange: (ev) => sel.set(m.id, ev.target.value) },
          h('option', { value: '' }, 'Total BBVA'), nombres.map((n) => h('option', { value: n, selected: n === sel.get(m.id) }, n))) : null;
        return h('label', { class: 'check small cand' }, chk, h('span', {}, `${fmtFecha(m.fecha)} · ${m.concepto || '—'} · ${nombreCuenta(m.cuenta_id)} · `, num(m.importe) < 0 ? h('span', { class: 'pill warn' }, 'devolución') : null, ' ', h('strong', {}, (num(m.importe) < 0 ? '−' : '') + fmtEUR2(disp(m)))), rem);
      }) : h('p', { class: 'muted small' }, 'No hay ingresos con estos filtros. Amplía las fechas o cambia de cuenta.'));
      pintarTotal();
    }
    const cambiarGrupo = () => { const [c, mes] = selEnv.value.split('|'); grupo = { curso_id: c, mes, banco: selBanco.value }; cargarGrupo(); ponerFiltros(); pintarLista(); };
    selEnv.addEventListener('change', cambiarGrupo); selBanco.addEventListener('change', cambiarGrupo);
    for (const el of [desde, hasta, selCuenta]) el.addEventListener('change', pintarLista);
    q.addEventListener('input', pintarLista);
    const marcar = (v) => h('button', { class: 'btn small', type: 'button', onclick: () => { for (const m of visibles()) { if (v) sel.set(m.id, sel.get(m.id) || ''); else sel.delete(m.id); } pintarLista(); } }, v ? 'Marcar todos los visibles' : 'Desmarcar');
    pintarLista();
    const cont = h('div', { class: 'enlazar' },
      h('div', { class: 'filters', style: 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px' }, h('label', { class: 'small' }, 'Remesas de ', selEnv), selBanco),
      h('p', { class: 'muted small' }, 'Marca los ingresos del banco que corresponden a estas remesas. Solo se compara el total: no hace falta emparejar cada recibo.'),
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px' }, selCuenta, h('label', { class: 'small' }, 'Del ', desde), h('label', { class: 'small' }, 'al ', hasta), q, marcar(true), marcar(false)), lista, total);
    const ok = await confirmar({ titulo: 'Ingresos de remesas', ok: 'Guardar', texto: cont });
    if (!ok) return;
    try {
      const filas = [...sel].map(([id, remesa]) => { const m = movs.find((x) => x.id === id); return { movimiento_id: id, ...grupo, remesa_nombre: remesa || null, importe: Math.sign(num(m.importe)) * disp(m) }; }).filter((f) => f.importe !== 0);
      const antes = enGrupo(grupo).map((x) => x.movimiento_id);
      const guardados = await db.reemplazarMovRemesas(grupo, filas);
      for (let i = movRem.length - 1; i >= 0; i--) if (movRem[i].curso_id === grupo.curso_id && movRem[i].mes === grupo.mes && movRem[i].banco === grupo.banco) movRem.splice(i, 1);
      movRem.push(...guardados);
      await recalcular({ movIds: [...new Set([...antes, ...guardados.map((x) => x.movimiento_id)])], gastoIds: [] });
      toast(filas.length ? 'Ingresos de remesas guardados' : 'Enlaces de remesas quitados'); pintarCuentas(); pintar();
    } catch (ex) { toast(ex.message, 'error'); }
  }
  // Compara por alumno (ID) lo enviado en la remesa con lo cobrado en Pagos ese mes. Solo se carga al pulsar.
  async function compararConPagos(o) {
    try {
      const lineas = await acApi.remesaEnvioLineas(o.envId);
      const env = new Map(); for (const l of lineas) env.set(l.alumno_id, (env.get(l.alumno_id) || 0) + (Number(l.importe) || 0));
      const pag = new Map(); const nom = (id, n) => (alumnosMap.get(id) ? `${alumnosMap.get(id).apellidos || ''}, ${alumnosMap.get(id).nombre || ''}` : n || '?');
      for (const c of o.cuotas) if (c.estado === 'pagado') pag.set(c.alumno_id, (pag.get(c.alumno_id) || 0) + (Number(c.importe) || 0));
      const nl = new Map(lineas.map((l) => [l.alumno_id, l.alumno_nombre]));
      const soloPagos = [], soloEnvio = [], distinto = [];
      for (const [id, v] of pag) { if (!env.has(id)) soloPagos.push([id, v]); else if (Math.abs(env.get(id) - v) > 0.01) distinto.push([id, env.get(id), v]); }
      for (const [id, v] of env) if (!pag.has(id)) soloEnvio.push([id, v]);
      const tabla = (tit, filas, cab) => filas.length ? h('div', {}, h('h4', { style: 'margin:10px 0 4px' }, tit), h('table', { class: 'data', 'data-no-ordenar': '' }, h('thead', {}, h('tr', {}, cab.map((t, i) => h('th', { class: i ? 'num' : '' }, t)))), h('tbody', {}, filas))) : null;
      const suma = (a) => fmtEUR2(a.reduce((t, x) => t + x[1], 0));
      const cont = h('div', {}, h('p', { class: 'muted small' }, `${etiquetaEnvio({ mes: o.mes, curso_id: o.curso_id })}: ${lineas.length} recibos enviados · ${pag.size} alumnos con cuota pagada en Pagos.`),
        tabla(`En Pagos pero no en la remesa enviada (${suma(soloPagos)})`, soloPagos.map(([id, v]) => h('tr', {}, h('td', {}, nom(id)), h('td', { class: 'num' }, fmtEUR2(v)))), ['Alumno', 'Pagos']),
        tabla(`En la remesa pero sin cuota pagada en Pagos (${suma(soloEnvio)})`, soloEnvio.map(([id, v]) => h('tr', {}, h('td', {}, nom(id, nl.get(id))), h('td', { class: 'num' }, fmtEUR2(v)))), ['Alumno', 'Remesa']),
        tabla('Importe distinto', distinto.map(([id, a, b]) => h('tr', {}, h('td', {}, nom(id)), h('td', { class: 'num' }, fmtEUR2(a)), h('td', { class: 'num' }, fmtEUR2(b)))), ['Alumno', 'Remesa', 'Pagos']),
        !soloPagos.length && !soloEnvio.length && !distinto.length ? h('p', {}, 'Coinciden todos los alumnos.') : null);
      await confirmar({ titulo: 'Remesa enviada frente a Pagos', ok: 'Cerrar', texto: cont });
    } catch (ex) { toast(ex.message, 'error'); }
  }
  // Impago / devolución de recibos: solo información. Un movimiento puede incluir varios recibos (varios alumnos): una línea por recibo con su alumno,
  // la cuota de Pagos, la situación y, si lo paga por transferencia, la transferencia.
  async function impagoDeMov(m) {
    const previas = impagos.filter((x) => x.movimiento_id === m.id);
    const als = await acApi.alumnos();
    const cuotasPor = new Map();
    // Solo cuotas de los 3 meses anteriores a la devolución (y el mes de la devolución)
    const MESES_CURSO = ['septiembre', 'octubre', 'noviembre', 'diciembre', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto'];
    const mesAbs = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
    const enVentana = (curso, mes) => { const i = MESES_CURSO.indexOf(mes); if (i < 0 || !curso.fecha_inicio) return false; const y0 = Number(curso.fecha_inicio.slice(0, 4)); const abs = (y0 + (i >= 4 ? 1 : 0)) * 12 + ((i + 8) % 12); const f = mesAbs(m.fecha); return abs >= f - 3 && abs <= f; };
    const cuotasDe = async (a) => { if (!a) return []; if (!cuotasPor.has(a.id)) { const l = []; for (const c of state.cursosVisibles) l.push(...(await acApi.cuotas(c.id)).filter((q) => q.alumno_id === a.id && q.estado !== 'exento' && Number(q.importe) > 0 && enVentana(c, q.mes))); cuotasPor.set(a.id, l); } return cuotasPor.get(a.id); };
    const etiquetaAl = (a) => `${a.apellidos || ''}${a.apellidos && a.nombre ? ', ' : ''}${a.nombre || ''}${a.num ? ` · nº ${a.num}` : ''}`;
    const posteriores = movs.filter((x) => num(x.importe) > 0 && x.fecha >= m.fecha && x.id !== m.id).sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(0, 150);
    const total = Math.abs(num(m.importe));
    const lineas = [];
    const contLineas = h('div', {});
    const resumen = h('p', { class: 'small' });
    const pintarResumen = () => { const t = lineas.reduce((s0, l) => s0 + (Number(String(l.imp.value).replace(',', '.')) || 0), 0); const d = r2c(total - t); resumen.textContent = `Repartido ${fmtEUR2(t)} de ${fmtEUR2(total)}${Math.abs(d) > 0.01 ? ` · ${d > 0 ? 'faltan' : 'sobran'} ${fmtEUR2(Math.abs(d))}` : ' ✓'}`; resumen.className = 'small' + (Math.abs(d) > 0.01 ? ' critical' : ''); };
    function nuevaLinea(previa) {
      const L = { alumno: als.find((a) => a.id === previa?.alumno_id) || null, cuotas: [] };
      L.inpAl = h('input', { type: 'text', placeholder: 'Escribe apellido o nombre del alumno…', autocomplete: 'off', 'aria-label': 'Alumno', value: L.alumno ? etiquetaAl(L.alumno) : '' });
      L.res = h('div', { style: 'max-height:160px;overflow:auto;border:1px solid var(--border,#ccc);border-radius:6px;margin-top:2px', hidden: true });
      L.selCuota = h('select', { 'aria-label': 'Cuota de Pagos que se devolvió' });
      L.imp = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Importe del recibo', style: 'width:90px', value: previa?.importe != null ? String(previa.importe).replace('.', ',') : (lineas.length || previas.length > 1 ? '' : String(total).replace('.', ',')) });
      L.selRes = h('select', { 'aria-label': 'Situación del impago' }, [['', 'Pendiente (sin resolver)'], ['baja_sin_pago', 'Baja: no pagará (sin factura)'], ['pagado_transferencia', 'Pagado por transferencia'], ['pagado_tpv', 'Pagado por TPV'], ['pagado_efectivo', 'Pagado en efectivo']].map(([v, t]) => h('option', { value: v, selected: v === (previa?.resolucion || '') }, t)));
      L.selRec = h('select', { 'aria-label': 'Transferencia con la que lo ha pagado' }, h('option', { value: '' }, '— elegir transferencia —'),
        posteriores.map((x) => h('option', { value: x.id, selected: x.id === previa?.recuperado_mov_id }, `${fmtFecha(x.fecha)} · ${(x.concepto || '').slice(0, 50)} · ${fmtEUR2(num(x.importe))}`)));
      L.chk = h('input', { type: 'checkbox', checked: !previa });
      L.recDiv = h('div', { style: 'margin-top:4px' }, L.selRec);
      const ver = () => { L.recDiv.style.display = L.selRes.value === 'pagado_transferencia' ? 'block' : 'none'; };
      L.selRes.addEventListener('change', ver); ver();
      L.cargarCuotas = async () => {
        L.cuotas = await cuotasDe(L.alumno);
        const imp = Number(String(L.imp.value).replace(',', '.')) || 0;
        const mejor = L.cuotas.find((q) => q.id === previa?.cuota_id && L.alumno?.id === previa?.alumno_id) || L.cuotas.find((q) => imp && Math.abs(Number(q.importe) - imp) < 0.01);
        clear(L.selCuota, h('option', { value: '' }, L.alumno ? '— no elegir cuota —' : 'Primero elige el alumno'), L.cuotas.map((q) => h('option', { value: q.id, selected: q.id === mejor?.id }, `${q.mes} · ${q.concepto} · ${fmtEUR2(Number(q.importe))} (${q.estado})`)));
      };
      const buscar = () => {
        const q = normalizar(L.inpAl.value.trim());
        if (L.alumno && etiquetaAl(L.alumno) !== L.inpAl.value) { L.alumno = null; L.cargarCuotas(); }
        const r = q ? als.filter((a) => normalizar(`${a.apellidos || ''} ${a.nombre || ''} ${a.num || ''}`).includes(q)).slice(0, 10) : [];
        L.res.hidden = !r.length || !!L.alumno;
        clear(L.res, r.map((a) => h('button', { type: 'button', class: 'btn ghost small', style: 'display:block;width:100%;text-align:left', onclick: () => { L.alumno = a; L.inpAl.value = etiquetaAl(a); L.res.hidden = true; L.cargarCuotas(); } }, etiquetaAl(a))));
      };
      L.inpAl.addEventListener('input', buscar); L.imp.addEventListener('input', pintarResumen);
      L.quitar = h('button', { type: 'button', class: 'btn small ghost', onclick: () => { lineas.splice(lineas.indexOf(L), 1); L.el.remove(); pintarResumen(); } }, 'Quitar recibo');
      const f = (t, el) => h('label', { class: 'field', style: 'display:block;margin-bottom:6px' }, h('span', { class: 'small' }, t), el);
      L.el = h('div', { style: 'border:1px solid var(--border,#ccc);border-radius:8px;padding:8px;margin-bottom:8px' }, f('Alumno', h('div', {}, L.inpAl, L.res)), f('Importe del recibo', L.imp), f('Cuota de Pagos que se devolvió', L.selCuota),
        h('label', { class: 'check small', style: 'display:flex;gap:6px;margin-bottom:6px' }, L.chk, h('span', {}, 'Marcar esa cuota como «Devuelto» en Pagos (solo si no está pagado)')), f('Situación', L.selRes), L.recDiv, L.quitar);
      lineas.push(L); contLineas.append(L.el); L.cargarCuotas(); pintarResumen();
    }
    if (previas.length) previas.forEach(nuevaLinea); else nuevaLinea(null);
    const com = h('textarea', { rows: 2, 'aria-label': 'Comentario para la gestoría', placeholder: 'Comentario para la gestoría (p. ej. «baja, no habrá factura»)' }, m.notas || '');
    const cont = h('div', {},
      h('p', { class: 'muted small' }, `${fmtFecha(m.fecha)} · ${m.concepto || ''} · ${fmtEUR2(num(m.importe))}. Solo es información: no cambia el total ingresado de la remesa. Si la devolución incluye varios recibos, añade uno por alumno.`),
      contLineas, resumen, h('button', { type: 'button', class: 'btn small', onclick: () => nuevaLinea(null) }, '+ Añadir otro recibo'),
      h('label', { class: 'field', style: 'display:block;margin-top:8px' }, h('span', { class: 'small' }, 'Comentario para la gestoría'), com));
    const ok = await confirmar({ titulo: 'Impago / devolución de recibos', ok: 'Guardar', texto: cont });
    if (!ok) return;
    if (lineas.some((l) => !l.alumno)) { toast('Elige el alumno de cada recibo (o quita el recibo que sobre).', 'error'); return; }
    try {
      const filas = lineas.map((l) => ({ alumno_id: l.alumno.id, cuota_id: l.selCuota.value || null, importe: Number(String(l.imp.value).replace(',', '.')) || null, resolucion: l.selRes.value || null, recuperado_mov_id: l.selRes.value === 'pagado_transferencia' ? (l.selRec.value || null) : null }));
      const g = await db.guardarImpagos(m.id, filas);
      for (let i = impagos.length - 1; i >= 0; i--) if (impagos[i].movimiento_id === m.id) impagos.splice(i, 1);
      impagos.push(...g);
      for (const l of lineas) {
        const cuota = l.cuotas.find((q) => q.id === l.selCuota.value); if (!cuota) continue;
        if (!l.selRes.value.startsWith('pagado') && l.chk.checked && cuota.estado !== 'devuelto') await acApi.upd('ac_cuotas', cuota.id, { estado: 'devuelto' });
        if (l.selRes.value.startsWith('pagado') && cuota.estado === 'devuelto') await acApi.upd('ac_cuotas', cuota.id, { estado: 'pagado' });
      }
      await cambiarEstado(m, 'conciliado', com.value.trim() || null);
      toast('Impago guardado'); pintarRemesas(); pintar();
    } catch (ex) { toast(ex.message, 'error'); }
  }
  async function quitarImpagoDe(m) {
    try { await db.quitarImpago(m.id); for (let i = impagos.length - 1; i >= 0; i--) if (impagos[i].movimiento_id === m.id) impagos.splice(i, 1); await cambiarEstado(m, 'pendiente'); pintarRemesas(); } catch (ex) { toast(ex.message, 'error'); }
  }
  // Desde un ingreso: abre la ventana con el envío y el banco que mejor encajan con su importe
  function remesasDeMov(m) {
    if (!envios.length) { toast('Todavía no hay remesas enviadas guardadas (pestaña Remesas → REMESAS ENVIADAS).', 'error'); return; }
    const bc = bancoDeCuenta(cuentas.find((c) => c.id === m.cuenta_id)); const imp = Math.abs(num(m.importe));
    let mejor = null;
    for (const e of enviosOrden()) for (const b of ['SABADELL', 'BBVA']) {
      if (esperadoRemesas(e, b) <= 0) continue;
      const pts = (Math.abs(esperadoRemesas(e, b) - imp) <= 0.01 ? 4 : 0) + (b === bc ? 2 : 0) + ((e.enviado_el || '').slice(0, 10) <= m.fecha ? 1 : 0);
      if (!mejor || pts > mejor.pts) mejor = { e, b, pts };
    }
    vincularRemesas({ env: mejor?.e || enviosOrden()[0], banco: mejor?.b || bc || 'SABADELL', movPre: m });
  }
  const remesasEl = h('div', {});
  function pintarRemesas() {
    const lista = enviosOrden().slice(0, 8);
    if (!lista.length && !movRem.length) { clear(remesasEl); return; }
    const filas = [];
    let hayPend = false;
    for (const e of lista) for (const b of ['SABADELL', 'BBVA']) {
      const esp = esperadoRemesas(e, b); if (esp <= 0) continue;
      const ing = ingresadoRemesas(movRem, e, b); const dif = r2c(esp - ing);
      const estado = ing === 0 ? ['warn', 'Sin ingreso'] : Math.abs(dif) <= 0.01 ? ['ok', 'Cuadra'] : dif > 0 ? ['warn', `Falta ${fmtEUR2(dif)}`] : ['warn', `Sobra ${fmtEUR2(-dif)}`];
      if (estado[1] !== 'Cuadra') hayPend = true;
      filas.push(h('tr', {}, h('td', {}, etiquetaEnvio(e)), h('td', {}, NOMBRE_BANCO[b]), h('td', { class: 'num' }, fmtEUR2(esp)), h('td', { class: 'num' }, fmtEUR2(ing), movRem.some((x) => x.curso_id === e.curso_id && x.mes === e.mes && x.banco === b && num(x.importe) < 0) ? h('div', { class: 'muted small' }, `(incl. − ${fmtEUR2(-movRem.filter((x) => x.curso_id === e.curso_id && x.mes === e.mes && x.banco === b && num(x.importe) < 0).reduce((t, x) => t + num(x.importe), 0))} devueltos)`) : null), h('td', { class: `num ${Math.abs(dif) > 0.01 ? 'critical' : ''}` }, fmtEUR2(dif)),
        h('td', {}, h('span', { class: `pill ${estado[0]}` }, estado[1])), h('td', {}, h('button', { class: 'btn small', onclick: () => vincularRemesas({ env: e, banco: b }) }, ing ? 'Editar ingresos' : 'Vincular ingresos'))));
      if (b === 'BBVA' && movRem.some((x) => x.curso_id === e.curso_id && x.mes === e.mes && x.banco === 'BBVA' && x.remesa_nombre)) {
        for (const r of e.resumen.filter((x) => x.banco === 'BBVA').sort((x, y) => x.orden - y.orden)) {
          const ri = ingresadoRemesas(movRem, e, 'BBVA', r.remesa_nombre); const rd = r2c(num(r.total) - ri);
          filas.push(h('tr', { class: 'muted small' }, h('td', {}, ''), h('td', {}, `· ${r.remesa_nombre}`), h('td', { class: 'num' }, fmtEUR2(num(r.total))), h('td', { class: 'num' }, fmtEUR2(ri)), h('td', { class: 'num' }, fmtEUR2(rd)), h('td', {}, ''), h('td', {}, '')));
        }
      }
    }
    // meses ya conciliados con los ingresos del banco pero sin envío guardado (no hay «esperado» con que comparar)
    const cubiertos = new Set(lista.flatMap((e) => ['SABADELL', 'BBVA'].filter((b) => esperadoRemesas(e, b) > 0).map((b) => `${e.curso_id}|${e.mes}|${b}`)));
    const idxMes = (m) => ['septiembre', 'octubre', 'noviembre', 'diciembre', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto'].indexOf(m);
    const sinEnvio = new Map();
    for (const x of movRem) { const k = `${x.curso_id}|${x.mes}|${x.banco}`; if (!cubiertos.has(k)) sinEnvio.set(k, (sinEnvio.get(k) || 0) + num(x.importe)); }
    for (const [k, tot] of [...sinEnvio.entries()].sort((a, b) => idxMes(b[0].split('|')[1]) - idxMes(a[0].split('|')[1]) || a[0].localeCompare(b[0]))) {
      const [curso_id, mes, b] = k.split('|');
      const dev = movRem.filter((x) => x.curso_id === curso_id && x.mes === mes && x.banco === b && num(x.importe) < 0).reduce((s, x) => s - num(x.importe), 0);
      filas.push(h('tr', {}, h('td', {}, etiquetaEnvio({ mes, curso_id })), h('td', {}, NOMBRE_BANCO[b]), h('td', { class: 'num muted' }, '—'), h('td', { class: 'num' }, fmtEUR2(r2c(tot)), dev > 0.001 ? h('div', { class: 'muted small' }, `(incl. − ${fmtEUR2(dev)} devueltos)`) : null),
        h('td', { class: 'num muted' }, '—'), h('td', {}, h('span', { class: 'pill ok', title: 'Conciliado con lo cobrado en el banco; no hay remesa enviada guardada con que compararlo' }, 'Conciliado sin envío')), h('td', {}, '')));
    }
    // Tres bandas por mes: remesa enviada (Remesas) · ingresado en el banco · Pagos (cuotas incluidas en la remesa del mes). En Pagos no se sabe el banco, así que se compara por mes con los dos bancos sumados.
    const meses = new Map();
    const mm = (curso_id, mes) => { const k = `${curso_id}|${mes}`; if (!meses.has(k)) meses.set(k, { curso_id, mes, env: 0, ing: 0, pag: 0, pen: 0, dev: 0, hayEnv: false, cuotas: [], envId: null }); return meses.get(k); };
    for (const e of enviosOrden()) { const t = ['SABADELL', 'BBVA'].reduce((s0, b) => s0 + Math.max(0, esperadoRemesas(e, b)), 0); const o = mm(e.curso_id, e.mes); o.env += t; o.hayEnv = o.hayEnv || t > 0; if (t > 0) o.envId = e.id; }
    for (const x of movRem) mm(x.curso_id, x.mes).ing += num(x.importe);
    for (const c of cuotasRem) { const o = mm(c.curso_id, c.mes); const v = Number(c.importe) || 0; o.cuotas.push(c); if (c.estado === 'pagado') o.pag += v; else if (c.estado === 'devuelto') o.dev += v; else if (c.estado === 'pendiente') o.pen += v; }
    const filasMes = [...meses.values()].filter((o) => o.env || o.ing || o.pag).sort((x, y) => idxMes(y.mes) - idxMes(x.mes)).slice(0, 8).map((o) => {
      const dEI = r2c(o.env - o.ing), dEP = r2c(o.env - o.pag);
      const cel = (d, t) => h('td', { class: `num ${Math.abs(d) > 0.01 ? 'critical' : ''}`, title: t }, o.hayEnv ? fmtEUR2(d) : '—');
      const ok = o.hayEnv && Math.abs(dEI) <= 0.01 && Math.abs(dEP) <= 0.01;
      // El detalle por alumno solo se carga al pulsar el botón (no al abrir la pantalla), para no ralentizarla
      const detalle = o.envId && Math.abs(dEP) > 0.01 ? h('div', {}, h('button', { class: 'btn small', title: 'Compara alumno por alumno lo enviado en la remesa con lo que figura cobrado en Pagos', onclick: () => compararConPagos(o) }, 'Ver diferencias con Pagos')) : null;
      return h('tr', {}, h('td', {}, etiquetaEnvio({ mes: o.mes, curso_id: o.curso_id }), detalle), h('td', { class: 'num' }, o.hayEnv ? fmtEUR2(o.env) : '—'), h('td', { class: 'num' }, fmtEUR2(r2c(o.ing))),
        h('td', { class: 'num' }, fmtEUR2(r2c(o.pag)), o.pen > 0.001 || o.dev > 0.001 ? h('div', { class: 'muted small' }, [o.pen > 0.001 ? `pendiente ${fmtEUR2(o.pen)}` : '', o.dev > 0.001 ? `devuelto ${fmtEUR2(o.dev)}` : ''].filter(Boolean).join(' · ')) : null),
        cel(dEI, 'Remesa enviada − ingresado en el banco'), cel(dEP, 'Remesa enviada − cobrado en Pagos'),
        h('td', {}, h('span', { class: `pill ${ok ? 'ok' : 'warn'}` }, !o.hayEnv ? 'Sin envío guardado' : ok ? 'Cuadra' : 'Revisar')));
    });
    const impPend = impagos.filter((x) => !x.resolucion);
    const tresBandas = filasMes.length ? h('div', {},
      h('h4', { style: 'margin:12px 0 4px' }, 'Por mes: remesa enviada · banco · Pagos'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data', 'data-no-ordenar': '' }, h('thead', {}, h('tr', {}, ['Mes', 'Remesa enviada', 'Ingresado banco', 'Pagos (cobrado)', 'Enviada − banco', 'Enviada − Pagos', 'Estado'].map((t, i) => h('th', { scope: 'col', class: i > 0 && i < 6 ? 'num' : '' }, t)))), h('tbody', {}, filasMes))),
      impPend.length ? h('p', { class: 'small' }, `⚠ ${impPend.length} impago${impPend.length === 1 ? '' : 's'} de alumnos pendiente${impPend.length === 1 ? '' : 's'} de resolver: ${impPend.slice(0, 6).map((x) => { const mv = movs.find((y) => y.id === x.movimiento_id); return `${alumnoDeImpago(x) || 'alumno'} (${fmtEUR2(Number(x.importe ?? Math.abs(num(mv?.importe))))})`; }).join(', ')}${impPend.length > 6 ? '…' : ''}`) : null) : null;
    clear(remesasEl, h('details', { class: 'card abonos-pend', open: hayPend }, h('summary', {}, `Remesas: esperado frente a ingresado en el banco${hayPend ? ' (hay diferencias o sin ingreso)' : ' ✓'}`),
      h('p', { class: 'muted small' }, 'Lo esperado es lo guardado con «REMESAS ENVIADAS» en la pestaña Remesas. Se comparan solo los totales por mes y banco. Los impagos de alumnos se registran con «Impago de alumno…» (solo información, no restan). «Devolución de remesa» sí resta del ingresado.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data', 'data-no-ordenar': '' }, h('thead', {}, h('tr', {}, ['Remesas de', 'Banco', 'Esperado', 'Ingresado', 'Diferencia', 'Estado', ''].map((t, i) => h('th', { scope: 'col', class: [2, 3, 4].includes(i) ? 'num' : '' }, t)))), h('tbody', {}, filas))),
      tresBandas));
  }

  // ---- cuentas ----
  const cuentasEl = h('div', { class: 'cuentas-grid' });
  function pintarCuentas() {
    clear(cuentasEl, cuentas.map((c) => {
      const ms = movs.filter((m) => m.cuenta_id === c.id);
      const pend = ms.filter((m) => m.estado === 'pendiente' && num(m.importe) < 0).length;
      const ult = ms.reduce((a, m) => (m.fecha > a ? m.fecha : a), '');
      const campo = (k, label, attrs = {}) => {
        if (!admin) return h('div', { class: 'small' }, `${label}: ${c[k] || '—'}`);
        const i = h('input', { type: 'text', value: c[k] || '', placeholder: label, 'aria-label': `${label} · ${c.nombre}`, class: 'input-cuenta', ...attrs });
        i.setAttribute('enterkeyhint', 'done'); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); });
        i.addEventListener('blur', async () => {
          let v = i.value.trim();
          if (k === 'iban') { if (v && !ibanValido(v)) { toast('El IBAN no es válido.', 'error'); i.value = c.iban || ''; return; } v = v ? formatoIBAN(v) : ''; }
          if (v === (c[k] || '') || (k === 'nombre' && !v)) { i.value = c[k] || ''; return; }
          try { Object.assign(c, await db.actualizarCuenta(c.id, { [k]: v || null })); i.value = c[k] || ''; toast('Cuenta guardada'); pintarFiltros(); if (k === 'nombre') pintarCuentas(); } catch (ex) { toast(ex.message, 'error'); }
        });
        return i;
      };
      const cen = state.centros.length > 1 && admin ? h('select', { 'aria-label': `Centro · ${c.nombre}`, onchange: async (e) => {
        try { Object.assign(c, await db.actualizarCuenta(c.id, { centro_id: e.target.value || null })); toast('Cuenta guardada'); } catch (ex) { toast(ex.message, 'error'); }
      } }, h('option', { value: '' }, 'Centro: principal'), state.centros.map((x) => h('option', { value: x.id, selected: x.id === c.centro_id }, `Centro: ${ctx.tituloCentro(x.nombre)}`))) : null;
      return h('div', { class: 'card cuenta' }, campo('nombre', 'Nombre'), campo('iban', 'IBAN', { class: 'input-cuenta mono' }),
        campo('referencia', 'Referencia en el extracto', { title: 'Un texto que aparezca en los extractos de esta cuenta (nº de cuenta, alias...) para reconocerlos al importar' }),
        cen, h('div', { class: 'muted small' }, `${c.banco || 'Banco sin detectar'} · ${ms.length} movimientos${ult ? ` · hasta ${fmtFecha(ult)}` : ''} · ${pend} pagos pendientes`),
        admin ? h('button', { class: 'btn-eliminar-cuenta', title: 'Eliminar esta cuenta', onclick: async () => {
          if (ms.length) { toast(`«${c.nombre}» tiene ${ms.length} movimientos importados y no se puede eliminar.`, 'error'); return; }
          if (!confirm(`¿Eliminar la cuenta «${c.nombre}»? No se puede deshacer.`)) return;
          try { await db.borrarCuenta(c.id); cuentas.splice(cuentas.indexOf(c), 1); toast('Cuenta eliminada'); pintarCuentas(); pintarFiltros(); } catch (ex) { toast(ex.message, 'error'); }
        } }, 'eliminar') : null);
    }), admin ? h('button', { class: 'card cuenta nueva', onclick: async () => {
      try { cuentas.push(await db.crearCuenta({ nombre: `Cuenta ${cuentas.length + 1}`, orden: cuentas.length })); pintarCuentas(); pintarFiltros(); } catch (ex) { toast(ex.message, 'error'); }
    } }, '+ Añadir cuenta bancaria') : null);
  }

  // ---- importar ----
  const archivo = h('input', { type: 'file', accept: '.xlsx,.xls,.csv,.txt', hidden: true, 'aria-label': 'Extracto bancario', onchange: () => importar(archivo.files[0]) });
  async function importar(file) {
    archivo.value = '';
    if (!file) return;
    if (!cuentas.length) { toast('Primero añade la cuenta bancaria.', 'error'); return; }
    let filas;
    try { filas = await leerHojaArchivo(file); } catch (ex) { toast('No se ha podido leer el archivo: ' + ex.message, 'error'); return; }
    const ext = parsearExtracto(filas);
    if (!ext.movimientos.length) { toast(ext.errores[0] || 'No hay movimientos en el archivo.', 'error'); return; }
    const detectada = cuentaDeArchivo(`${file.name} ${ext.cabecera}`, cuentas);
    const sel = h('select', { 'aria-label': 'Cuenta del extracto' }, cuentas.map((c) => h('option', { value: c.id, selected: c === (detectada || cuentas[0]) }, c.nombre)));
    const fechas = ext.movimientos.map((m) => m.fecha).sort();
    const pagos = ext.movimientos.filter((m) => m.importe < 0), cobros = ext.movimientos.filter((m) => m.importe > 0);
    const resumen = h('ul', {},
      h('li', {}, `${ext.movimientos.length} movimientos del ${fmtFecha(fechas[0])} al ${fmtFecha(fechas.at(-1))}`),
      h('li', {}, `${pagos.length} pagos (${fmtEUR2(pagos.reduce((s, m) => s + m.importe, 0))}) y ${cobros.length} cobros (${fmtEUR2(cobros.reduce((s, m) => s + m.importe, 0))})`),
      ext.banco ? h('li', {}, `Formato ${ext.banco}`) : null,
      ext.errores.length ? h('li', { class: 'critical' }, `${ext.errores.length} filas no se han podido leer`) : null);
    const ok = await confirmar({ titulo: 'Importar extracto bancario', ok: 'Importar',
      texto: h('div', {}, h('p', {}, file.name), resumen, h('label', { class: 'check small' }, 'Cuenta:', sel),
        h('p', { class: 'muted small' }, detectada ? 'Cuenta reconocida por el IBAN o la referencia del archivo.' : 'No he reconocido la cuenta en el archivo: elígela (y pon su IBAN o una referencia en la cuenta para la próxima vez).'),
        h('p', { class: 'muted small' }, 'Los movimientos ya importados antes no se duplican.')) });
    if (!ok) return;
    const cuenta = cuentas.find((c) => c.id === sel.value);
    const filasNuevas = ponerClaves(ext.movimientos).map((m) => ({ ...m, cuenta_id: cuenta.id, centro_id: cuenta.centro_id || null, archivo: file.name, estado: 'pendiente' }));
    try {
      const insertados = await db.insertarMovimientos(filasNuevas);
      movs.unshift(...insertados);
      if (!cuenta.banco && ext.banco) Object.assign(cuenta, await db.actualizarCuenta(cuenta.id, { banco: ext.banco }).catch(() => cuenta));
      toast(`${insertados.length} movimientos nuevos importados en ${cuenta.nombre} (${filasNuevas.length - insertados.length} ya estaban).`);
      pintarCuentas(); pintar();
    } catch (ex) { toast('Error al importar: ' + ex.message, 'error'); }
  }

  // ---- conciliar automáticamente ----
  // Una cuenta bancaria cada vez (y solo con los gastos de su centro) para no mezclar nada
  async function elegirCuentaAuto() {
    if (f.cuenta) return cuentas.find((c) => c.id === f.cuenta) || null;
    if (cuentas.length === 1) return cuentas[0];
    const sel = h('select', { 'aria-label': 'Cuenta bancaria' }, cuentas.map((c) => h('option', { value: c.id }, c.nombre)));
    const ok = await confirmar({ titulo: 'Conciliar automáticamente', ok: 'Buscar coincidencias', texto: h('div', {}, h('p', {}, 'Elige la cuenta bancaria. Se concilia de una en una, solo con los gastos de su centro.'), sel) });
    return ok ? cuentas.find((c) => c.id === sel.value) || null : null;
  }
  async function autoConciliar() {
    const cuenta = await elegirCuentaAuto();
    if (!cuenta) return;
    const principal = ctx.centroPrincipal()?.id || null, alias = aprenderAlias(enlaces, movs, todosGastos());
    const movsCuenta = movs.filter((m) => m.cuenta_id === cuenta.id);
    const gastosCentro = todosGastos().filter((g) => (g.centro_id || principal) === (cuenta.centro_id || principal));
    // primero las comisiones (muchos movimientos pequeños = 1 gasto mensual, solo con suma exacta); lo que usan no entra en lo demás
    const { pares: coms, sin: comsSinGasto } = acumularComisiones(gastosCentro, movsCuenta, { enlaces, principal, banco: bancoDeCuenta(cuenta) });
    const comsSin = [];
    const movsUsados = new Set(coms.flatMap((p) => p.movs.map((x) => x.id))), gastosUsados = new Set(coms.map((p) => p.gasto.id));
    const pagos = conciliar(gastosCentro.filter((g) => !gastosUsados.has(g.id)), movsCuenta.filter((x) => !movsUsados.has(x.id)), { enlaces, principal, alias });
    const usadosM = new Set([...movsUsados, ...pagos.flatMap((p) => p.movs.map((x) => x.id))]), usadosG = new Set([...gastosUsados, ...pagos.map((p) => p.gasto.id)]);
    const porImp = conciliarPorImporte(gastosCentro.filter((g) => !usadosG.has(g.id)), movsCuenta.filter((x) => !usadosM.has(x.id)), { enlaces, principal });
    const devs = conciliarDevoluciones(gastosCentro, movsCuenta, { enlaces, principal, alias });
    const comsDudosas = comsSin.filter((x) => /comisi|tpv|domicili|tarjeta/.test(normalizar(`${x.gasto.concepto || ''}`)));
    const pares = [...coms, ...pagos, ...devs];   // lo seguro; las parejas «solo por importe y fecha» (porImp) se marcan una a una
    const rems = sugerirRemesas(envios, movsCuenta, { movRemesas: movRem, enlaces, cuentas: [cuenta] });
    if (!pares.length && !rems.length && !porImp.length) { toast(`No he encontrado nuevas coincidencias en ${cuenta.nombre}.` + (comsSinGasto.length ? ` Hay ${comsSinGasto.length} movimientos de comisiones sin gasto mensual de su mes y tipo (p. ej. «Comisiones TPV» de ${[...new Set(comsSinGasto.map((x) => x.mov.fecha.slice(0, 7)))].sort().join(', ')}): crea ese gasto y vuelve a conciliar.` : '')); return; }
    const linea = (p) => p.grupo
      ? `${fmtFecha(p.gasto.fecha_pago || p.gasto.fecha_factura)} · ${p.gasto.empresa} «${p.gasto.concepto}» ${fmtEUR2(p.gasto.cantidad)} ↔ ${p.movs.length} movimiento${p.movs.length === 1 ? '' : 's'} del banco que suman ${fmtEUR2(p.movs.reduce((a, x) => a + Math.abs(num(x.importe)), 0))}`
      : `${fmtFecha(p.gasto.fecha_pago || p.gasto.fecha_factura)} · ${p.gastos.map((g) => `${g.empresa} ${fmtEUR2(g.cantidad)}`).join(' + ')} ↔ ${p.movs.map((m) => `${fmtFecha(m.fecha)} ${fmtEUR2(m.importe)}`).join(' + ')}`;
    const itemPar = (p) => h('li', {}, p.grupo ? h('strong', {}, 'Comisiones · ') : p.movs[0] && num(p.movs[0].importe) > 0 ? h('strong', {}, 'Devolución · ') : null, linea(p));
    const selImp = porImp.map((p) => ({ p, chk: h('input', { type: 'checkbox', checked: true, 'aria-label': 'Conciliar esta pareja' }) }));
    const bloqueImp = selImp.length ? h('div', {}, h('p', {}, `Además, ${selImp.length} pagos sin la empresa en el concepto del banco, que coinciden en importe EXACTO y fecha cercana (±10 días) y son la única opción para ese pago. Desmarca los que no sean:`),
      h('ul', { class: 'lista-pares', style: 'list-style:none;padding-left:0;max-height:40vh;overflow:auto' }, selImp.map(({ p, chk }) => h('li', {}, h('label', { class: 'check small' }, chk,
        h('span', {}, `${fmtFecha(p.gasto.fecha_pago || p.gasto.fecha_factura)} · ${p.gasto.empresa} «${p.gasto.concepto || ''}» ${fmtEUR2(p.gasto.cantidad)} ↔ ${fmtFecha(p.movs[0].fecha)} «${(p.movs[0].concepto || '').slice(0, 60)}»`, h('span', { class: 'line2' }, p.dias === 0 ? 'mismo día' : `${p.dias} día${p.dias === 1 ? '' : 's'} de diferencia`))))))) : null;
    const POCOS = 14;
    const listaPares = h('ul', { class: 'lista-pares', style: 'max-height:50vh;overflow:auto' }, pares.slice(0, POCOS).map(itemPar));
    const masBtn = pares.length > POCOS ? h('button', { type: 'button', class: 'btn small', onclick: () => { clear(listaPares, pares.map(itemPar)); masBtn.remove(); } }, `Ver todas (${pares.length - POCOS} más)`) : null;
    const ok = await confirmar({ titulo: `Conciliar automáticamente · ${cuenta.nombre}`, ok: porImp.length ? 'Conciliar lo marcado' : `Conciliar ${pares.length + rems.length}`,
      texto: h('div', {}, pares.length ? h('p', {}, `He encontrado ${pagos.length} pagos con su movimiento en esta cuenta (importe EXACTO, empresa reconocida en el concepto, ±20 días)${devs.length ? ` y ${devs.length} devoluciones (concepto «DEVOLUCIÓN») que cuadran con un abono` : ''}.`) : null,
        rems.length ? h('div', {}, h('p', {}, `Ingresos de remesas (${rems.length}):`), h('ul', { class: 'lista-pares' }, rems.map((r) => h('li', {}, `${r.mes} · ${NOMBRE_BANCO[r.banco]} · ${fmtEUR2(r.total)} ← ${r.movs.map((x) => `${fmtFecha(x.fecha)} ${fmtEUR2(x.importe)}`).join(' + ')}`)))) : null,
        coms.length ? h('p', { class: 'muted small' }, `Comisiones: ${coms.length} gasto${coms.length === 1 ? '' : 's'} mensual${coms.length === 1 ? '' : 'es'} al que se suman ${coms.reduce((t, p) => t + p.movs.length, 0)} movimientos del banco (su importe se actualiza con la suma).`) : null,
        comsSinGasto.length ? h('p', { class: 'muted small' }, `${comsSinGasto.length} movimiento${comsSinGasto.length === 1 ? '' : 's'} de comisiones sin gasto mensual de su mes y tipo (créalo y vuelve a conciliar, o enlázalos a mano).`) : null,
        comsDudosas.length ? h('div', { class: 'small' }, h('p', { class: 'muted' }, 'Comisiones que NO cuadran y se dejan para hacer a mano:'), h('ul', { class: 'lista-pares' }, comsDudosas.map((x) => h('li', {}, `${fmtFecha(x.gasto.fecha_pago || x.gasto.fecha_factura)} · ${x.gasto.empresa} «${x.gasto.concepto}» ${fmtEUR2(x.gasto.cantidad)} — ${x.motivo}`)))) : null,
        listaPares, masBtn, bloqueImp,
        h('p', { class: 'muted small' }, 'Las comisiones se suman al gasto de su mes y tipo (domiciliaciones, TPV, tarjeta) aunque el mes no haya acabado. Se marcará "Comprobado en el banco" en los gastos que queden cubiertos del todo. Los pagos múltiples se enlazan a mano.')) });
    if (!ok) return;
    try {
      const todos = [...pares, ...selImp.filter((x) => x.chk.checked).map((x) => x.p)];
      const filas = todos.flatMap((p) => p.asignaciones.map((x) => ({ movimiento_id: x.mov.id, gasto_id: (x.gasto || p.gasto).id, importe: x.importe })));
      if (filas.length) await guardarEnlaces({}, filas);
      // el gasto de comisiones es una «cuenta»: su importe pasa a ser la suma de lo enlazado
      const tocados = [...new Set(coms.map((p) => p.gasto.id))];
      for (const id of tocados) {
        const g = gastoPorId().get(id); if (!g) continue;
        const total = r2c(enlaces.filter((x) => x.gasto_id === id).reduce((t, x) => t + num(x.importe), 0));
        if (Math.abs(total - num(g.cantidad)) > 0.004) refrescarGastos([await db.actualizarGasto(id, { cantidad: total })]);
      }
      if (tocados.length) await recalcular({ movIds: [], gastoIds: tocados });
      if (rems.length) {
        const nuevas = await db.insertarMovRemesas(rems.flatMap((r) => r.asignaciones.map((x) => ({ movimiento_id: x.mov.id, curso_id: r.curso_id, mes: r.mes, banco: r.banco, remesa_nombre: x.remesa_nombre, importe: x.importe }))));
        movRem.push(...nuevas); await recalcular({ movIds: [...new Set(nuevas.map((x) => x.movimiento_id))], gastoIds: [] });
      }
      toast(`${todos.length + rems.length} conciliaciones guardadas`);
      pintarCuentas(); pintar();
    } catch (ex) { toast('Error al conciliar: ' + ex.message, 'error'); }
  }

  // ---- acciones por movimiento ----
  // Enlazar un movimiento con una o varias facturas (pago) o con los abonos (devolución / ingreso). Se puede repetir para editar.
  async function vincular(m) {
    const pago = num(m.importe) < 0;
    const previos = new Map(enlaces.filter((e) => e.movimiento_id === m.id).map((e) => [e.gasto_id, num(e.importe)]));
    const previoDe = (g) => previos.get(g.id) || 0;
    const principal = ctx.centroPrincipal()?.id || null, alias = aprenderAlias(enlaces, movs, todosGastos());
    // las comisiones bancarias siempre se pueden añadir a un gasto de comisiones, aunque el importe no coincida (el banco las cobra en varios cargos)
    const esComisionG = (g) => g.tipo === 'Comisiones' || /comision/.test(normalizar(g.concepto || ''));
    const info = (g) => ({ id: g.id, link: String(g.link_factura || '').trim() || null, texto: textoGasto(g), motivo: pago ? motivoGasto(g, m, enlaces, alias) : '', restante: esComisionG(g) && pago ? Math.max(Math.round((restanteGasto(g, enlaces) + previoDe(g)) * 100) / 100, Math.abs(num(m.importe))) : Math.round((restanteGasto(g, enlaces) + previoDe(g)) * 100) / 100, parcial: asignadoGasto(g, enlaces) - previoDe(g) > 0.009 });
    // Seguridad Social (cotización 001): se paga a mes vencido; se compara con el total de «SS mes» del mes anterior
    const MESES_N = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const esSSmov = pago && /seguridad social.*cotizacion 001/.test(normalizar(m.concepto || ''));
    let ssPrev = [], cabeceraSS = '';
    if (esSSmov) {
      const d = new Date(`${m.fecha.slice(0, 7)}-01T12:00:00`); d.setMonth(d.getMonth() - 1);
      const prev = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      ssPrev = todosGastos().filter((g) => g.subcategoria_texto === 'Seguridad Social' && (g.fecha_factura || g.fecha_pago || '').slice(0, 7) === prev && num(g.cantidad) > 0)
        .sort((a, b) => num(b.cantidad) - num(a.cantidad));
      const tot = r2c(ssPrev.reduce((s, g) => s + num(g.cantidad), 0)), dif = r2c(Math.abs(num(m.importe)) - tot);
      cabeceraSS = ` — Seguridad Social de ${MESES_N[d.getMonth()]}: ${ssPrev.length} gastos, total ${fmtEUR2(tot)} · pagado ${fmtEUR2(Math.abs(num(m.importe)))} · ${Math.abs(dif) <= TOL ? (Math.abs(dif) < 0.005 ? 'cuadra' : `diferencia de ${fmtEUR2(Math.abs(dif))}, dentro del margen`) : `diferencia ${fmtEUR2(dif)}`}`;
      // si falta dinero, mirar SS de meses anteriores sin pagar (a veces se paga a la vez una regularización)
      const antes = todosGastos().filter((g) => g.subcategoria_texto === 'Seguridad Social' && (g.fecha_factura || g.fecha_pago || '') < `${prev}-01` && (g.fecha_factura || g.fecha_pago || '') >= `${new Date(d.getFullYear(), d.getMonth() - 3, 1, 12).toISOString().slice(0, 7)}-01` && num(g.cantidad) > 0 && restanteGasto(g, enlaces) > 0.009);
      const cierre = cierraDif(antes, dif);
      if (cierre) { ssPrev.push(...cierre); cabeceraSS += ` · cuadraría añadiendo SS de meses anteriores (${cierre.map((g) => `${g.empresa} ${fmtEUR2(num(g.cantidad))}`).join(', ')})`; }
      else if (antes.length && dif > TOL) ssPrev.push(...antes);
    }
    // IRPF (modelo 111): se paga en enero, abril, julio y octubre y corresponde al total del trimestre anterior. El concepto del banco es genérico («CARGO POR PAGO DE IMPUESTOS - TRIBUTOS»)
    let motivoGrupo = 'Seguridad Social del mes anterior';
    if (!esSSmov && pago && /cargo por pago de impuestos|tributos/.test(normalizar(m.concepto || '')) && [0, 3, 6, 9].includes(Number(m.fecha.slice(5, 7)) - 1)) {
      const mesFin = Number(m.fecha.slice(5, 7)) - 1, anioFin = Number(m.fecha.slice(0, 4));
      const mesesT = [1, 2, 3].map((k) => { const d = new Date(anioFin, mesFin - k, 1, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
      const esIRPF = (g) => /^irpf/i.test(g.subcategoria_texto || '') || /^irpf/i.test((g.concepto || '').trim());   // incluye el IRPF de las facturas de notaría
      ssPrev = todosGastos().filter((g) => esIRPF(g) && mesesT.includes((g.fecha_factura || g.fecha_pago || '').slice(0, 7)) && num(g.cantidad) > 0)
        .sort((a, b) => num(b.cantidad) - num(a.cantidad));
      const desdeAnt = new Date(anioFin, mesFin - 9, 1, 12).toISOString().slice(0, 10);   // IRPF de facturas de trimestres anteriores que aún no se ha pagado
      const antesIRPF = todosGastos().filter((g) => esIRPF(g) && !mesesT.includes((g.fecha_factura || g.fecha_pago || '').slice(0, 7)) && (g.fecha_factura || g.fecha_pago || '') >= desdeAnt && (g.fecha_factura || g.fecha_pago || '') < `${mesesT[0]}-01` && num(g.cantidad) > 0 && !(g.check_banca && g.subcategoria_texto === 'IRPF Trabajadores') && restanteGasto(g, enlaces) > 0.009);
      const tot = r2c(ssPrev.reduce((s, g) => s + num(g.cantidad), 0)), imp = Math.abs(num(m.importe)), dif = r2c(imp - tot);
      const otros = movs.filter((x) => x.id !== m.id && num(x.importe) < 0 && /cargo por pago de impuestos|tributos/.test(normalizar(x.concepto || '')) && x.fecha.slice(0, 7) === m.fecha.slice(0, 7));
      motivoGrupo = 'IRPF del trimestre anterior';
      cabeceraSS = ` — IRPF del trimestre ${mesesT.map((x) => MESES_N[Number(x.slice(5)) - 1]).reverse().join(', ')}: ${ssPrev.length} gastos, total ${fmtEUR2(tot)} · este cargo ${fmtEUR2(imp)} · ${Math.abs(dif) <= TOL ? 'cuadra' : `diferencia ${fmtEUR2(dif)}`}${otros.length ? `. Ojo: este mes hay otros cargos de impuestos (${otros.map((x) => fmtEUR2(Math.abs(num(x.importe)))).join(', ')}) que pueden ser de otro modelo` : ''}`;
      if (dif > TOL) {
        const cierre = cierraDif(antesIRPF, dif);
        if (cierre) { ssPrev.push(...cierre); cabeceraSS += ` · cuadraría añadiendo IRPF de facturas de trimestres anteriores (${cierre.map((g) => `${g.empresa} ${fmtEUR2(num(g.cantidad))}`).join(', ')})`; }
        else if (antesIRPF.length) { ssPrev.push(...antesIRPF); cabeceraSS += ` · abajo salen también ${antesIRPF.length} IRPF de trimestres anteriores sin pagar (${fmtEUR2(r2c(antesIRPF.reduce((a, g) => a + num(g.cantidad), 0)))} en total) por si el resto es IRPF de facturas`; }
      }
    }
    const elegidos = await elegirEnlaces({
      titulo: pago ? 'Enlazar pago con facturas' : 'Enlazar ingreso con abonos / notas de crédito', ancla: Math.abs(num(m.importe)) - asigRem(m), previos,
      cabecera: textoMov(m) + cabeceraSS,
      ayuda: pago ? 'Solo salen las facturas de este centro con el mismo importe o con la empresa en el concepto. Marca todas las que paga este movimiento (puede ser 1 o varias). Si una factura se paga en 2 o más pagos, enlaza cada pago por separado con el importe que cubre.'
        : 'Marca el abono o nota de crédito que devuelve este ingreso. Busca por empresa o importe.',
      opciones: [['otrosCentros', 'Incluir otros centros']],
      buscar: (q, op) => { const grupo = ssPrev.length && !(q || '').trim() ? ssPrev.map((g) => ({ ...info(g), motivo: motivoGrupo })) : []; const l = gastosParaMov(m, todosGastos().filter((g) => previos.has(g.id) || (!comisionAbierta(g) && (num(m.importe) > 0 || !!familiaComision(m) || g.tipo !== 'Comisiones'))), enlaces, q, { principal, alias, otrosCentros: !!op.otrosCentros });
        // Comisión bancaria: ofrece los gastos mensuales de comisiones de ese banco de los meses cercanos (también el mes anterior: el banco puede cobrar al mes siguiente)
        if (pago && familiaComision(m) && !(q || '').trim()) {
          const bc = bancoDeCuenta(cuentas.find((c) => c.id === m.cuenta_id)), t0 = new Date(m.fecha).getTime(), dd = (g) => Math.abs(new Date(fg(g) || m.fecha).getTime() - t0);
          const extra = todosGastos().filter((g) => esComisionG(g) && num(g.cantidad) > 0 && !l.includes(g) && (!bc || !/sabadell|bbva/i.test(g.empresa || '') || normalizar(g.empresa).includes(bc.toLowerCase())) && fg(g) && dd(g) <= 75 * 864e5).sort((x, y) => dd(x) - dd(y));
          l.push(...extra);
        }
        for (const id of previos.keys()) { const g = gastoPorId().get(id); if (g && !l.includes(g)) l.unshift(g); } const idsGrupo = new Set(grupo.map((x) => x.id)); return [...grupo, ...l.filter((g) => !idsGrupo.has(g.id)).map(info)]; },
    });
    if (!elegidos) return;
    try {
      await guardarEnlaces({ movimiento_id: m.id }, elegidos.map((e) => ({ movimiento_id: m.id, gasto_id: e.id, importe: e.importe })));
      // un gasto de comisiones es una «cuenta»: lo que se le enlaza se suma a su importe
      if (pago) for (const e of elegidos) {
        const g = gastoPorId().get(e.id);
        if (!g || !(g.tipo === 'Comisiones' || /comision/.test(normalizar(g.concepto || ''))) || num(g.cantidad) <= 0) continue;
        const total = r2c(enlaces.filter((x) => x.gasto_id === g.id).reduce((t, x) => t + num(x.importe), 0));
        if (total > num(g.cantidad) + 0.004) refrescarGastos([await db.actualizarGasto(g.id, { cantidad: total })]);
      }
      toast(elegidos.length ? 'Movimiento enlazado' : 'Enlaces quitados'); pintarCuentas(); pintar();
    } catch (ex) { toast(ex.message, 'error'); }
  }
  // Un ingreso que devuelve un pago: se enlaza con el pago original del banco (además o en lugar del abono / nota de crédito)
  async function vincularPago(m) {
    const previos = new Map(devs.filter((d) => d.movimiento_id === m.id).map((d) => [d.pago_id, num(d.importe)]));
    const devuelto = (id) => r2c(devs.filter((d) => d.pago_id === id && d.movimiento_id !== m.id).reduce((s, d) => s + num(d.importe), 0));
    const info = (p) => ({ id: p.id, texto: `${fmtFecha(p.fecha)} · ${nombreCuenta(p.cuenta_id)} · ${p.concepto || ''} · ${fmtEUR2(num(p.importe))}`, restante: r2c(Math.abs(num(p.importe)) - devuelto(p.id)), parcial: devuelto(p.id) > 0.009 });
    const imp = Math.abs(num(m.importe)), ref = new Date(m.fecha).getTime();
    const elegidos = await elegirEnlaces({
      titulo: 'Enlazar devolución con el pago original', ancla: imp, previos, cabecera: textoMov(m),
      ayuda: 'Marca el pago del banco que se devuelve (puede ser más de uno). Salen los pagos de los 180 días anteriores; busca por concepto o importe.',
      buscar: (q) => {
        const t = normalizar((q || '').trim());
        return movs.filter((p) => previos.has(p.id) || (num(p.importe) < 0 && !familiaComision(p) && new Date(p.fecha).getTime() <= ref && ref - new Date(p.fecha).getTime() <= 180 * 864e5
          && (t ? normalizar(`${p.concepto} ${num(p.importe).toFixed(2).replace('.', ',')}`).includes(t) : (Math.abs(Math.abs(num(p.importe)) - imp) < 0.005 || normalizar(p.concepto || '').split(' ').some((w) => w.length > 4 && normalizar(m.concepto || '').includes(w))))))
          .sort((a, b) => Math.abs(Math.abs(num(a.importe)) - imp) - Math.abs(Math.abs(num(b.importe)) - imp) || b.fecha.localeCompare(a.fecha)).slice(0, 40).map(info);
      },
    });
    if (!elegidos) return;
    try {
      const nuevas = await db.reemplazarDevoluciones(m.id, elegidos.map((e) => ({ movimiento_id: m.id, pago_id: e.id, importe: e.importe })));
      for (let i = devs.length - 1; i >= 0; i--) if (devs[i].movimiento_id === m.id) devs.splice(i, 1);
      devs.push(...nuevas);
      await recalcular({ movIds: [m.id], gastoIds: [] });
      toast(elegidos.length ? 'Devolución enlazada con el pago' : 'Enlace con el pago quitado'); pintarCuentas(); pintar();
    } catch (ex) { toast(ex.message, 'error'); }
  }
  // Desde un abono: buscar el ingreso del banco que lo devuelve
  // Da por finalizado un abono que no va a tener ingreso en el banco (con comentario); se puede reabrir
  async function cerrarAbono(g) {
    const com = h('textarea', { rows: 3, 'aria-label': 'Comentario', placeholder: 'Por qué se da por finalizado (p. ej. «compensado en la siguiente factura», «no se cobrará»)' });
    const ok = await confirmar({ titulo: num(g.cantidad) < 0 ? 'Archivar abono' : 'Archivar gasto sin pago del banco', ok: 'Archivar', texto: h('div', {}, h('p', { class: 'muted small' }, textoGasto(g)), com) });
    if (!ok) return;
    if (!com.value.trim()) { toast('Escribe un comentario para archivarlo.', 'error'); return; }
    try { refrescarGastos([await db.actualizarGasto(g.id, { abono_cerrado: true, abono_cerrado_nota: com.value.trim() })]); toast(num(g.cantidad) < 0 ? 'Abono archivado' : 'Gasto archivado'); pintar(); } catch (ex) { toast(ex.message, 'error'); }
  }
  // Pago del banco sin gasto que se da por conciliado con un comentario (se puede reabrir desde la lista de movimientos)
  async function archivarMov(m) {
    const com = h('textarea', { rows: 3, 'aria-label': 'Comentario', placeholder: 'Por qué se da por conciliado (p. ej. «devolución personal», «ya registrado en otra cuenta»)' });
    const ok = await confirmar({ titulo: 'Archivar pago del banco', ok: 'Archivar', texto: h('div', {}, h('p', { class: 'muted small' }, textoMov(m)), com) });
    if (!ok) return;
    if (!com.value.trim()) { toast('Escribe un comentario para archivarlo.', 'error'); return; }
    await cambiarEstado(m, 'conciliado', com.value.trim()); pintar();
  }
  async function reabrirAbono(g) {
    try { refrescarGastos([await db.actualizarGasto(g.id, { abono_cerrado: false, abono_cerrado_nota: null })]); toast('Reabierto'); pintar(); } catch (ex) { toast(ex.message, 'error'); }
  }
  async function buscarIngresoDeAbono(g) {
    const previos = new Map(enlaces.filter((e) => e.gasto_id === g.id).map((e) => [e.movimiento_id, num(e.importe)]));
    const info = (m) => ({ id: m.id, texto: textoMov(m), restante: Math.round((restanteMov(m, enlaces) + (previos.get(m.id) || 0)) * 100) / 100, parcial: asignadoMov(m, enlaces) - (previos.get(m.id) || 0) > 0.009 });
    const elegidos = await elegirEnlaces({
      titulo: 'Buscar el ingreso de un abono', ancla: Math.abs(num(g.cantidad)), previos, cabecera: textoGasto(g),
      ayuda: 'Ingresos del banco que pueden ser la devolución de este abono. Los que dicen «DEVOLUCIÓN» salen primero.',
      buscar: (q) => { const l = movsParaGasto(g, movs, enlaces, q); for (const id of previos.keys()) { const m = movs.find((x) => x.id === id); if (m && !l.includes(m)) l.unshift(m); } return l.map(info); },
    });
    if (!elegidos) return;
    try {
      await guardarEnlaces({ gasto_id: g.id }, elegidos.map((e) => ({ movimiento_id: e.id, gasto_id: g.id, importe: e.importe })));
      toast(elegidos.length ? 'Abono enlazado con el ingreso' : 'Enlaces quitados'); pintarCuentas(); pintar();
    } catch (ex) { toast(ex.message, 'error'); }
  }
  // Movimientos que no llevan factura (traspasos entre cuentas, pagos sin factura…): se dan por conciliados con un comentario para la gestoría,
  // o se ignoran si de verdad no cuentan (duplicados, errores). El comentario aparece en el resumen que se envía a la gestoría.
  async function decidirSinFactura(m, { editar = false } = {}) {
    const ya = m.estado === 'ignorado' ? 'ignorado' : 'conciliado';
    const t = h('textarea', { rows: '3', class: 'input-comentario', placeholder: 'Ej.: Traspaso de la cuenta de Montcada a la de Alcantarilla · Pago sin factura de…', 'aria-label': 'Comentario para la gestoría', style: 'width:100%' });
    t.value = m.notas || '';
    const modo = h('select', { 'aria-label': 'Qué hacer con el movimiento', disabled: editar }, h('option', { value: 'conciliado', selected: ya === 'conciliado' }, 'Darlo por conciliado (cuenta como cubierto)'), h('option', { value: 'ignorado', selected: ya === 'ignorado' }, 'Ignorarlo (no cuenta: duplicado, error…)'));
    for (;;) {
      const ok = await confirmar({ titulo: editar ? 'Comentario del movimiento' : 'Movimiento sin factura', ok: 'Guardar',
        texto: h('div', {}, h('p', {}, textoMov(m)), editar ? null : h('p', {}, modo), h('p', { class: 'muted small' }, 'El comentario aparecerá en el resumen que se envía a la gestoría.'), t) });
      if (!ok) return null;
      const estado = editar ? m.estado : modo.value, comentario = t.value.trim();
      if (estado === 'conciliado' && !comentario) { toast('Escribe un comentario: explica a la gestoría por qué no lleva factura.', 'error'); continue; }
      return { estado, comentario };
    }
  }
  async function sinFactura(m) {
    const r = await decidirSinFactura(m);
    if (r) await cambiarEstado(m, r.estado, r.comentario);
  }
  async function editarComentario(m) {
    const r = await decidirSinFactura(m, { editar: true });
    if (!r) return;
    try { refrescarMovs(await db.actualizarMovimientos([m.id], { notas: r.comentario || null })); toast('Comentario guardado'); pintar(); } catch (ex) { toast(ex.message, 'error'); }
  }
  async function cambiarEstado(m, estado, comentario) {
    try {
      const tieneEnlaces = enlaces.some((e) => e.movimiento_id === m.id) || movRem.some((x) => x.movimiento_id === m.id) || devs.some((d) => d.movimiento_id === m.id);
      if (tieneEnlaces) await quitarEnlacesDe(m.id);   // quita los enlaces y recalcula las facturas afectadas
      const mm = movs.find((x) => x.id === m.id) || m;
      const cambios = { estado, gasto_id: null };
      if (estado === 'pendiente' && mm.metodo_cobro) cambios.metodo_cobro = null;
      if (comentario !== undefined) cambios.notas = comentario || null;
      else if (!tieneEnlaces && mm.notas && estado === 'pendiente') cambios.notas = null;   // el comentario era el motivo de darlo por conciliado / ignorarlo
      if (mm.estado !== estado || mm.gasto_id || 'metodo_cobro' in cambios || ('notas' in cambios && (mm.notas || null) !== cambios.notas)) refrescarMovs(await db.actualizarMovimientos([m.id], cambios));
      pintarCuentas(); pintar();
    } catch (ex) { toast(ex.message, 'error'); }
  }
  function crearGasto(m) {
    const curso = cursoContable(state.cursos, m.fecha) || ctx.cursoActual();
    abrirGastoForm({ ctx, gasto: null, inicial: { curso_id: curso.id, fecha_factura: m.fecha, fecha_pago: m.fecha, cantidad: Math.abs(num(m.importe)), concepto: m.concepto || '', centro_id: m.centro_id || null, check_banca: true },
      onGuardado: async (g) => {
        refrescarGastos([g]);
        try { await guardarEnlaces({ movimiento_id: m.id }, [{ movimiento_id: m.id, gasto_id: g.id, importe: Math.min(Math.abs(num(m.importe)), Math.abs(num(g.cantidad))) }]); } catch (ex) { toast(ex.message, 'error'); }
        pintarCuentas(); pintar();
      }, onBorrado: () => {} });
  }
  async function moverCentro(m, centro_id) {
    try { refrescarMovs(await db.actualizarMovimientos([m.id], { centro_id: centro_id || null })); toast('Movimiento movido de centro'); } catch (ex) { toast(ex.message, 'error'); }
  }

  // ---- filtros y lista ----
  const filtrosEl = h('div', { class: 'filters filters-conc' });
  const fQ = h('input', { type: 'search', placeholder: 'Buscar concepto o importe…', 'aria-label': 'Buscar movimiento', oninput: () => { f.q = fQ.value; pintar(); } });
  fQ.value = f.q;
  const fFecha = filtroFecha(f.fecha, (d) => { f.fecha = d; pintar(); }, { etiqueta: 'Fecha del movimiento' });
  vincularCampo(f, 'fecha', fFecha);
  const aviso = crearAviso({
    obtener: () => [['Búsqueda', f.q.trim() ? `«${f.q.trim()}»` : ''], ['Cuenta', f.cuenta ? nombreCuenta(f.cuenta) : ''], ['Estado', f.estado ? ESTADOS.find(([v]) => v === f.estado)?.[1] : ''],
      ['Tipo', f.tipo ? (f.tipo === 'pagos' ? 'Pagos (gastos)' : f.tipo === 'comisiones' ? 'Comisiones bancarias' : 'Cobros (ingresos)') : ''], ['Fecha', describirFecha(f.fecha)]],
    limpiar: () => { f.q = ''; fQ.value = ''; f.cuenta = ''; f.estado = ''; f.tipo = ''; f.fecha = { ...FECHA_VACIA }; pintarFiltros(); pintar(); },
  });
  function pintarFiltros() {
    clear(filtrosEl, h('div', { class: 'search' }, fQ),
      h('select', { 'aria-label': 'Cuenta', onchange: (e) => { f.cuenta = e.target.value; pintar(); } }, h('option', { value: '' }, 'Todas las cuentas'), cuentas.map((c) => h('option', { value: c.id, selected: c.id === f.cuenta }, c.nombre))),
      h('select', { 'aria-label': 'Estado', onchange: (e) => { f.estado = e.target.value; pintar(); } }, ESTADOS.map(([v, t]) => h('option', { value: v, selected: v === f.estado }, t))),
      h('select', { 'aria-label': 'Tipo de movimiento', onchange: (e) => { f.tipo = e.target.value; pintar(); } },
        [['pagos', 'Pagos (gastos)'], ['comisiones', 'Comisiones bancarias'], ['cobros', 'Cobros (ingresos)'], ['', 'Todo']].map(([v, t]) => h('option', { value: v, selected: v === f.tipo }, t))),
      fFecha);
  }
  const contador = h('div', { class: 'count' });
  const tbody = h('tbody');
  const pie = h('div', { class: 'table-foot' });
  const resumenGastos = h('div', { class: 'chips' });
  const abonosEl = h('div', {});
  function filtrados() {
    const q = normalizar(f.q.trim());
    return movs.filter((m) => (!f.cuenta || m.cuenta_id === f.cuenta) && (!f.estado || m.estado === f.estado)
      && (!f.tipo || (f.tipo === 'comisiones' ? !!familiaComision(m) : f.tipo === 'pagos' ? num(m.importe) < 0 && !familiaComision(m) : num(m.importe) > 0))
      && (!state.centroId || (m.centro_id || ctx.centroPrincipal()?.id) === state.centroId)
      && pasaFecha(m.fecha, f.fecha)
      && (!q || normalizar(`${m.concepto} ${num(m.importe).toFixed(2).replace('.', ',')} ${m.importe}`).includes(q)))
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
  }
  function pintar() {
    aviso.actualizar();
    pintarRemesas();
    pintarCobros();
    pintarControl();
    const lista = filtrados();
    const porId = gastoPorId();
    contador.textContent = `${lista.length} movimientos · ${fmtEUR2(lista.reduce((s, m) => s + num(m.importe), 0))}`;
    const sinBanco = todosGastos().filter((g) => !g.check_banca && !g.abono_cerrado && num(g.cantidad) > 0 && g.tipo !== 'Comisiones');
    const comsPend = movs.filter((m) => m.estado === 'pendiente' && num(m.importe) < 0 && familiaComision(m));
    const comsGastosPend = todosGastos().filter((g) => g.tipo === 'Comisiones' && !g.check_banca && !g.abono_cerrado && num(g.cantidad) > 0);
    // los cursos anteriores están cerrados: solo se ven los abonos del curso activo
    const abonosCerrados = todosGastos().filter((g) => esAbono(g) && g.abono_cerrado && g.curso_id === state.cursoId).sort((a, b) => (fg(b) || '').localeCompare(fg(a) || ''));
    const abonosPend = todosGastos().filter((g) => esAbono(g) && g.curso_id === state.cursoId && !g.abono_cerrado && restanteGasto(g, enlaces) > 0.009).sort((a, b) => (fg(b) || '').localeCompare(fg(a) || ''));
    const devPend = movs.filter((m) => m.estado === 'pendiente' && num(m.importe) > 0 && esDevolucion(m) && restanteMov(m, enlaces) > 0.009);
    clear(resumenGastos, h('span', { class: 'chip' }, `Gastos sin confirmar en el banco: ${sinBanco.length} · ${fmtEUR2(sinBanco.reduce((s, g) => s + num(g.cantidad), 0))}`),
      h('span', { class: 'chip' }, `Pagos del banco sin gasto: ${movs.filter((m) => m.estado === 'pendiente' && num(m.importe) < 0 && !familiaComision(m)).length}`),
      comsPend.length || comsGastosPend.length ? h('button', { class: 'chip', type: 'button', title: 'Ver solo las comisiones bancarias', onclick: () => { f.tipo = 'comisiones'; f.estado = 'pendiente'; pintarFiltros(); pintar(); } }, `Comisiones: ${comsPend.length} movimientos · ${comsGastosPend.length} gastos mensuales sin conciliar`) : null,
      h('span', { class: 'chip' }, `Abonos sin ingreso en el banco: ${abonosPend.length} · ${fmtEUR2(abonosPend.reduce((s, g) => s + restanteGasto(g, enlaces), 0))}`),
      devPend.length ? h('span', { class: 'chip' }, `Devoluciones del banco sin abono: ${devPend.length}`) : null);
    clear(abonosEl, abonosPend.length ? h('details', { class: 'card abonos-pend' }, h('summary', {}, `Abonos / notas de crédito pendientes de cobrar (${abonosPend.length})`),
      h('ul', { class: 'lista-pares' }, abonosPend.slice(0, 30).map((g) => h('li', {}, `${textoGasto(g)}${asignadoGasto(g, enlaces) > 0.009 ? ` · cobrado ${fmtEUR2(asignadoGasto(g, enlaces))}` : ''} `,
        h('button', { class: 'btn small', onclick: () => buscarIngresoDeAbono(g) }, 'Buscar en ingresos del banco'), ' ',
        h('button', { class: 'btn small ghost', title: 'Dar por finalizado este abono sin ingreso en el banco, con un comentario. Sale de la lista de pendientes y queda en «archivados»', onclick: () => cerrarAbono(g) }, 'Archivar…'))))) : null,
      abonosCerrados.length ? h('details', { class: 'card abonos-pend' }, h('summary', {}, `Abonos archivados sin ingreso (${abonosCerrados.length})`),
        h('ul', { class: 'lista-pares' }, abonosCerrados.slice(0, 50).map((g) => h('li', {}, `${textoGasto(g)} · ${g.abono_cerrado_nota || 'sin comentario'} `, h('button', { class: 'btn small ghost', onclick: () => reabrirAbono(g) }, 'Reabrir'))))) : null);
    clear(tbody, lista.length ? lista.slice(0, limite).map((m) => {
      const mis = enlaces.filter((e) => e.movimiento_id === m.id);
      const pago = num(m.importe) < 0;
      const misRem = movRem.filter((x) => x.movimiento_id === m.id);
      const parcial = m.estado === 'pendiente' && (mis.length > 0 || misRem.length > 0);
      const acciones = m.estado === 'pendiente'
        ? [misRem.length ? h('button', { class: 'btn small', onclick: () => remesasDeMov(m) }, 'Editar remesas') : null,
          !misRem.length || mis.length ? h('button', { class: 'btn small', onclick: () => vincular(m) }, pago ? (parcial ? 'Editar enlaces' : 'Vincular') : (mis.length ? 'Editar abono' : 'Vincular abono')) : null,
          pago && esImpago(m) && !misRem.length ? h('button', { class: 'btn small primary', title: 'Asocia este impago al alumno (solo información, no resta de la remesa) para poder seguirlo si paga después', onclick: () => impagoDeMov(m) }, 'Impago de alumno…') : null,
          !misRem.length && (!pago || /devol|impag|rechaz|retroc/.test(normalizar(m.concepto || ''))) ? h('button', { class: 'btn small', onclick: () => remesasDeMov(m) }, pago ? 'Devolución de remesa' : 'Remesas') : null,
          pago && !parcial ? h('button', { class: 'btn small', onclick: () => crearGasto(m) }, 'Crear gasto') : null,
          !pago && !misRem.length ? h('button', { class: 'btn small', title: 'Enlazar con el pago del banco que devuelve', onclick: () => vincularPago(m) }, devs.some((d) => d.movimiento_id === m.id) ? 'Editar pago devuelto' : 'Devuelve un pago') : null,
          !pago && !misRem.length && !mis.length ? h('button', { class: 'btn small', title: 'Contarlo como cobro por TPV, transferencia o domiciliación', onclick: () => comoCobro(m) }, 'Cobro por…') : null,
          parcial ? h('button', { class: 'btn small ghost', onclick: () => cambiarEstado(m, 'pendiente') }, 'Quitar enlaces') : h('button', { class: 'btn small ghost', title: 'Traspaso entre cuentas, pago sin factura… o ignorar el movimiento', onclick: () => sinFactura(m) }, 'Sin factura / ignorar')]
        : [m.estado === 'conciliado' ? h('button', { class: 'btn small', title: 'Ver con qué gastos o remesas está conciliado', onclick: () => verGastosDeMov(m, { enlaces, gastoPorId, movRem, devs, movs, nombreBanco: NOMBRE_BANCO }) }, 'Ver') : null, m.estado === 'conciliado' ? h('button', { class: 'btn small', onclick: () => (misRem.length ? remesasDeMov(m) : vincular(m)) }, 'Editar') : null, m.estado === 'conciliado' && !pago && !misRem.length && !mis.length && !devs.some((d) => d.movimiento_id === m.id) ? h('button', { class: 'btn small', onclick: () => comoCobro(m) }, 'Cobro por…') : null, m.estado === 'conciliado' && !pago && !misRem.length ? h('button', { class: 'btn small', title: 'Enlazar con el pago del banco que devuelve', onclick: () => vincularPago(m) }, devs.some((d) => d.movimiento_id === m.id) ? 'Editar pago devuelto' : 'Devuelve un pago') : null, h('button', { class: 'btn small ghost', onclick: () => cambiarEstado(m, 'pendiente') }, 'Deshacer')];
      const miImpago = impagos.some((x) => x.movimiento_id === m.id);
      if (miImpago && m.estado === 'conciliado') acciones.unshift(h('button', { class: 'btn small', title: 'Cambiar el alumno, la cuota o la transferencia con la que lo recupera', onclick: () => impagoDeMov(m) }, 'Impago'), h('button', { class: 'btn small ghost', onclick: () => quitarImpagoDe(m) }, 'Quitar impago'));
      if (m.estado === 'ignorado' || (m.estado === 'conciliado' && !mis.length && !misRem.length)) acciones.unshift(h('button', { class: 'btn small', onclick: () => editarComentario(m) }, m.notas ? 'Comentario' : 'Añadir comentario'));
      const enlacesTxt = mis.map((e) => { const g = porId.get(e.gasto_id); return g ? `↔ ${g.empresa}${g.factura_nr ? ' ' + g.factura_nr : ''} · ${g.concepto || ''} (${fmtEUR2(num(e.importe))}${Math.abs(num(g.cantidad)) - num(e.importe) > 0.01 ? ` de ${fmtEUR2(Math.abs(num(g.cantidad)))}` : ''})` : null; }).filter(Boolean);
      for (const d of devs) {
        if (d.movimiento_id === m.id) { const p = movs.find((x) => x.id === d.pago_id); if (p) enlacesTxt.push(`↩ devuelve pago ${fmtFecha(p.fecha)} ${p.concepto || ''} (${fmtEUR2(num(d.importe))})`); }
        else if (d.pago_id === m.id) { const r = movs.find((x) => x.id === d.movimiento_id); if (r) enlacesTxt.push(`↪ devuelto ${fmtEUR2(num(d.importe))} el ${fmtFecha(r.fecha)}`); }
      }
      for (const x of impagos.filter((y) => y.movimiento_id === m.id)) { const r = x.recuperado_mov_id && movs.find((y) => y.id === x.recuperado_mov_id); enlacesTxt.push(`⚠ impago de ${alumnoDeImpago(x) || 'alumno'}${x.importe != null ? ` (${fmtEUR2(Number(x.importe))})` : ''}${r ? ` · pagado por transferencia el ${fmtFecha(r.fecha)} (${fmtEUR2(num(r.importe))})` : ({ baja_sin_pago: ' · baja sin pago (sin factura)', pagado_transferencia: ' · pagado por transferencia', pagado_tpv: ' · pagado por TPV', pagado_efectivo: ' · pagado en efectivo' })[x.resolucion] || ' · pendiente de resolver'}`); }
      const recup = impagos.filter((x) => x.recuperado_mov_id === m.id); for (const x of recup) { const p = movs.find((y) => y.id === x.movimiento_id); if (p) enlacesTxt.push(`↺ pago del impago de ${alumnoDeImpago(x) || 'alumno'} (${fmtEUR2(Math.abs(num(p.importe)))} del ${fmtFecha(p.fecha)})`); }
      for (const x of misRem) enlacesTxt.push(`↔ Remesas ${x.mes} ${NOMBRE_BANCO[x.banco]}${x.remesa_nombre ? ' ' + x.remesa_nombre : ''} (${fmtEUR2(num(x.importe))})`);
      const cen = state.centros.length > 1 ? h('select', { class: 'select-celda', 'aria-label': `Centro del movimiento ${m.concepto || ''}`, onchange: (e) => moverCentro(m, e.target.value) },
        h('option', { value: '' }, ctx.tituloCentro(ctx.centroPrincipal()?.nombre)), state.centros.filter((c) => !c.principal).map((c) => h('option', { value: c.id, selected: c.id === m.centro_id }, ctx.tituloCentro(c.nombre)))) : null;
      return h('tr', { class: `mov-${m.estado}` },
        h('td', { class: 'mono' }, fmtFecha(m.fecha)),
        h('td', {}, m.concepto || '—', m.metodo_cobro ? h('span', { class: 'pill ok' }, { tpv: 'Cobro TPV', transferencia: 'Cobro transferencia', domiciliacion: 'Cobro domiciliación' }[m.metodo_cobro]) : null, !pago && esDevolucion(m) ? h('span', { class: 'pill ok' }, 'Devolución') : null, h('span', { class: 'line2' }, [nombreCuenta(m.cuenta_id), ...enlacesTxt].filter(Boolean).join(' · ')), m.estado === 'ignorado' || m.notas ? h('span', { class: 'line2' }, m.notas ? `📝 ${m.notas}` : 'Sin comentario para la gestoría') : null),
        h('td', { class: `num ${pago ? '' : 'pos'}` }, fmtEUR2(num(m.importe))),
        cen ? h('td', {}, cen) : null,
        h('td', {}, h('span', { class: `pill ${m.estado === 'conciliado' ? 'ok' : m.estado === 'ignorado' ? 'off' : 'warn'}` }, parcial ? `parcial ${fmtEUR2(asignadoMov(m, enlaces) + asigRem(m))} de ${fmtEUR2(Math.abs(num(m.importe)))}` : m.estado)),
        h('td', { class: 'acciones-mov' }, acciones));
    }) : h('tr', {}, h('td', { colspan: 6, class: 'empty' }, movs.length ? 'Ningún movimiento con estos filtros.' : 'Aún no hay extractos importados. Añade la cuenta e importa un CSV o Excel del banco.')));
    clear(pie, h('span', {}, lista.length > limite ? `Mostrando ${limite} de ${lista.length}` : ''), lista.length > limite ? h('button', { class: 'btn', onclick: () => { limite += 300; pintar(); } }, 'Mostrar más') : null);
  }
  // Cobros por TPV y transferencia: se concilian por el total del mes y se comparan con lo cobrado según el CRM Franquicia (Facturación)
  const cobrosEl = h('div', {});
  let crmTot = null;
  const METODO_CRM = { tpv: 'Tarjeta', transferencia: 'Transferencia' };
  async function pintarCobros() {
    const meses = [...new Set(movs.filter((m) => tipoCobro(m) && m.estado !== 'ignorado').map((m) => m.fecha.slice(0, 7)))].sort().reverse().slice(0, 4);
    if (!meses.length) { clear(cobrosEl); return; }
    if (!crmTot) { try { crmTot = await db.getFactcheckFacturacion(`${meses.at(-1)}-01`, `${meses[0]}-31`); } catch { crmTot = []; } }
    const filas = [];
    for (const mes of meses) for (const tipo of ['tpv', 'transferencia']) {
      const ms = movs.filter((m) => m.fecha.slice(0, 7) === mes && tipoCobro(m) === tipo && m.estado !== 'ignorado' && (!f.cuenta || m.cuenta_id === f.cuenta));
      if (!ms.length) continue;
      const banco = ms.reduce((s, m) => s + num(m.importe), 0);
      const crm = crmTot.filter((l) => l.periodo === mes && l.metodo_pago === METODO_CRM[tipo]).reduce((s, l) => s + num(l.total), 0);
      const pend = ms.filter((m) => m.estado === 'pendiente');
      const dif = Math.round((banco - crm) * 100) / 100;
      filas.push(h('tr', {}, h('td', {}, mes), h('td', {}, tipo === 'tpv' ? 'TPV' : 'Transferencias'), h('td', { class: 'num' }, String(ms.length)), h('td', { class: 'num' }, fmtEUR2(banco)), h('td', { class: 'num' }, fmtEUR2(crm)),
        h('td', { class: `num ${Math.abs(dif) < 0.005 ? 'pos' : ''}` }, Math.abs(dif) < 0.005 ? 'Coincide' : fmtEUR2(dif)),
        h('td', {}, pend.length ? h('button', { class: 'btn small', onclick: async () => {
          const txt = `${pend.length} movimientos de ${tipo === 'tpv' ? 'TPV' : 'transferencias'} de ${mes} (${fmtEUR2(pend.reduce((s, m) => s + num(m.importe), 0))}) se darán por conciliados por el total del mes.${Math.abs(dif) >= 0.005 ? ` Hay una diferencia de ${fmtEUR2(dif)} con el CRM Franquicia.` : ''}`;
          if (!await confirmar({ titulo: 'Conciliar por total', ok: 'Conciliar', texto: txt })) return;
          try { refrescarMovs(await db.actualizarMovimientos(pend.map((m) => m.id), { estado: 'conciliado', gasto_id: null })); pintarCuentas(); pintar(); toast('Movimientos conciliados por total'); } catch (ex) { toast(ex.message, 'error'); }
        } }, `Conciliar ${pend.length} pendientes`) : h('span', { class: 'pill ok' }, 'Conciliado'))));
    }
    clear(cobrosEl, filas.length ? h('details', { class: 'card abonos-pend' }, h('summary', {}, 'Cobros por TPV y transferencia: total del mes frente al CRM Franquicia'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, h('thead', {}, h('tr', {}, ['Mes', 'Tipo', 'Mov.', 'Banco', 'CRM Franquicia', 'Diferencia', ''].map((t, i) => h('th', { scope: 'col', class: i >= 2 && i <= 5 ? 'num' : '' }, t)))), h('tbody', {}, filas))),
      h('p', { class: 'muted small' }, 'El CRM Franquicia suma todos los centros; usa el filtro de cuenta para comparar una sola cuenta.')) : null);
  }
  // Marca un ingreso como cobro por un método (domiciliación, TPV o transferencia) y lo da por conciliado, aunque el concepto del banco no lo diga
  async function comoCobro(m) {
    const sel = h('select', { 'aria-label': 'Método de cobro' }, [['', 'Según el concepto del banco'], ['domiciliacion', 'Domiciliación'], ['tpv', 'TPV / tarjeta'], ['transferencia', 'Transferencia']].map(([v, t]) => h('option', { value: v, selected: v === (m.metodo_cobro || '') }, t)));
    const ok = await confirmar({ titulo: 'Contar como cobro por…', ok: 'Guardar y conciliar', texto: h('div', {}, h('p', { class: 'small' }, `${fmtFecha(m.fecha)} · ${m.concepto || ''} · ${fmtEUR2(num(m.importe))}`), h('p', { class: 'muted small' }, 'Entra en el total de ese método del mes (FactCheck y resumen de gestoría) y el movimiento queda conciliado.'), sel) });
    if (!ok) return;
    try { refrescarMovs(await db.actualizarMovimientos([m.id], { metodo_cobro: sel.value || null, estado: 'conciliado' })); pintarCuentas(); pintar(); toast('Cobro guardado'); } catch (ex) { toast(ex.message, 'error'); }
  }
  // Control mensual: de un vistazo qué gastos no tienen pago del banco y qué pagos del banco no tienen gasto, por mes (con lista para buscar)
  const controlEl = h('div', {});
  let mesCtrl = null, qCtrl = '';
  function pintarControl() {
    const hoy = new Date().toISOString().slice(0, 10), mesHoy = hoy.slice(0, 7);
    const fg = (g) => g.fecha_pago || g.fecha_factura || '';
    const cuenta = (g) => num(g.cantidad) > 0 && !g.abono_cerrado && fg(g) && fg(g) <= hoy && !/efectivo|caja/i.test(g.metodo_pago || '') && !(g.tipo === 'Comisiones' && comisionAbierta(g));
    const gastos = todosGastos().filter(cuenta);
    const pagado = (g) => !!g.check_banca || (asignadoGasto(g, enlaces) > 0.009 && Math.abs(restanteGasto(g, enlaces)) <= TOL);
    const pagosSin = movs.filter((m) => m.estado === 'pendiente' && num(m.importe) < 0 && (!state.centroId || (m.centro_id || ctx.centroPrincipal()?.id) === state.centroId));
    const meses = [...new Set([...gastos.map((g) => fg(g).slice(0, 7)), ...pagosSin.map((m) => m.fecha.slice(0, 7))])].filter((x) => x <= mesHoy).sort().reverse().slice(0, 8);
    if (!meses.length) { clear(controlEl); return; }
    const filas = meses.map((mes) => {
      const gm = gastos.filter((g) => fg(g).slice(0, 7) === mes), sin = gm.filter((g) => !pagado(g)), ps = pagosSin.filter((m) => m.fecha.slice(0, 7) === mes);
      const eur = (l, k) => fmtEUR2(l.reduce((a, x) => a + Math.abs(num(x[k])), 0));
      const ok = !sin.length && !ps.length;
      return h('tr', { class: mesCtrl === mes ? 'fila-activa' : '', style: 'cursor:pointer', title: 'Ver cuáles son', onclick: () => { mesCtrl = mesCtrl === mes ? null : mes; qCtrl = ''; pintarControl(); } },
        h('td', {}, mes), h('td', { class: 'num' }, String(gm.length)), h('td', { class: 'num' }, String(gm.length - sin.length)),
        h('td', { class: `num ${sin.length ? 'critical' : ''}` }, sin.length ? `${sin.length} · ${eur(sin, 'cantidad')}` : '—'),
        h('td', { class: `num ${ps.length ? 'critical' : ''}` }, ps.length ? `${ps.length} · ${eur(ps, 'importe')}` : '—'),
        h('td', {}, h('span', { class: `pill ${ok ? 'ok' : 'warn'}` }, ok ? 'Al día' : 'Faltan')));
    });
    let detalle = null;
    if (mesCtrl) {
      const q = normalizar(qCtrl.trim());
      const gm = gastos.filter((g) => fg(g).slice(0, 7) === mesCtrl && !pagado(g)).sort((a, b) => num(b.cantidad) - num(a.cantidad));
      const ps = pagosSin.filter((m) => m.fecha.slice(0, 7) === mesCtrl);
      const buscar = h('input', { type: 'search', placeholder: 'Buscar por empresa, concepto o importe…', 'aria-label': 'Buscar en lo que falta', value: qCtrl, oninput: (e) => { qCtrl = e.target.value; pintarControl(); const i = controlEl.querySelector('input[type=search]'); if (i) { i.focus(); i.setSelectionRange(qCtrl.length, qCtrl.length); } } });
      const pasa = (t) => !q || normalizar(t).includes(q);
      const lg = gm.filter((g) => pasa(`${g.empresa} ${g.concepto} ${g.factura_nr || ''} ${num(g.cantidad).toFixed(2).replace('.', ',')}`));
      const lp = ps.filter((m) => pasa(`${m.concepto} ${num(m.importe).toFixed(2).replace('.', ',')}`));
      const archG = todosGastos().filter((g) => g.abono_cerrado && num(g.cantidad) > 0 && fg(g).slice(0, 7) === mesCtrl);
      detalle = h('div', { class: 'enlazar' }, h('h4', {}, `Qué falta en ${mesCtrl}`), buscar,
        h('p', { class: 'small' }, h('strong', {}, `Gastos sin pago del banco (${lg.length}${lg.length !== gm.length ? ` de ${gm.length}` : ''})`)),
        lg.length ? h('ul', { class: 'lista-pares' }, lg.slice(0, 80).map((g) => h('li', {}, `${textoGasto(g)}${asignadoGasto(g, enlaces) > 0.009 ? ` · cubierto ${fmtEUR2(asignadoGasto(g, enlaces))} de ${fmtEUR2(num(g.cantidad))}` : ''} `, h('button', { class: 'btn small ghost', title: 'Dar por finalizado este gasto sin pago en el banco, con un comentario', onclick: () => cerrarAbono(g) }, 'Archivar…')))) : h('p', { class: 'muted small' }, 'Ninguno.'),
        h('p', { class: 'small' }, h('strong', {}, `Pagos del banco sin gasto (${lp.length}${lp.length !== ps.length ? ` de ${ps.length}` : ''})`)),
        lp.length ? h('ul', { class: 'lista-pares' }, lp.slice(0, 80).map((m) => h('li', {}, `${textoMov(m)} · ${nombreCuenta(m.cuenta_id)} `, h('button', { class: 'btn small ghost', title: 'Dar por conciliado este pago sin gasto, con un comentario', onclick: () => archivarMov(m) }, 'Archivar…')))) : h('p', { class: 'muted small' }, 'Ninguno.'),
        archG.length ? h('details', {}, h('summary', { class: 'small' }, `Gastos archivados en ${mesCtrl} (${archG.length})`), h('ul', { class: 'lista-pares' }, archG.map((g) => h('li', {}, `${textoGasto(g)} · ${g.abono_cerrado_nota || 'sin comentario'} `, h('button', { class: 'btn small ghost', onclick: () => reabrirAbono(g) }, 'Reabrir'))))) : null);
    }
    clear(controlEl, h('details', { class: 'card abonos-pend', open: !!mesCtrl },
      h('summary', {}, 'Control mensual: gastos sin pago del banco y pagos sin gasto'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, h('thead', {}, h('tr', {}, ['Mes', 'Gastos', 'Con pago', 'Sin pago', 'Pagos banco sin gasto', ''].map((t, i) => h('th', { scope: 'col', class: i >= 1 && i <= 4 ? 'num' : '' }, t)))), h('tbody', {}, filas))),
      h('p', { class: 'muted small' }, 'No cuenta lo que aún no ha llegado a su fecha, el efectivo ni las comisiones del mes en curso. Pulsa un mes para ver cuáles son.'), detalle));
  }
  function exportar() {
    descargarCSV('movimientos_banco.csv', [['Fecha', 'Cuenta', 'Concepto', 'Importe', 'Estado', 'Gasto vinculado', 'Centro'],
      ...filtrados().map((m) => { const por = gastoPorId(); const vinc = enlaces.filter((e) => e.movimiento_id === m.id).map((e) => { const g = por.get(e.gasto_id); return g ? `${g.empresa} ${g.factura_nr || ''} · ${g.concepto || ''} (${num(e.importe).toFixed(2).replace('.', ',')})` : ''; }).filter(Boolean).join(' + '); return [fmtFecha(m.fecha), nombreCuenta(m.cuenta_id), m.concepto, num(m.importe).toFixed(2).replace('.', ','), m.estado, vinc, nombreCentro(m.centro_id) || ctx.tituloCentro(ctx.centroPrincipal()?.nombre)]; })]);
  }

  clear(cont,
    h('div', { class: 'section-head' }, h('div', {}, h('h2', {}, 'Conciliación bancaria'), contador),
      h('div', { class: 'section-actions' }, archivo,
        h('button', { class: 'btn', type: 'button', title: 'Imprime los movimientos tal como se ven ahora (con los filtros elegidos), para pasarlos a quien tiene que traer las facturas', onclick: () => window.print() }, 'Imprimir'),
        h('button', { class: 'btn', onclick: exportar }, 'Exportar CSV'),
        h('button', { class: 'btn', onclick: () => archivo.click() }, 'Importar extracto'),
        h('button', { class: 'btn primary', onclick: autoConciliar }, 'Conciliar automáticamente'))),
    h('div', { class: 'solo-imprimir' }, h('strong', {}, 'Conciliación bancaria'), ` · impreso el ${fmtFecha(new Date().toISOString().slice(0, 10))}`),
    ...[cuentasEl, resumenGastos, controlEl, abonosEl, remesasEl, cobrosEl, filtrosEl].map((el) => { el.classList.add('no-print'); return el; }), aviso,
    h('div', { class: 'table-wrap' }, h('table', { class: 'data tabla-movs' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Fecha'), h('th', { scope: 'col' }, 'Concepto'), h('th', { scope: 'col', class: 'num' }, 'Importe'),
        state.centros.length > 1 ? h('th', { scope: 'col' }, 'Centro') : null, h('th', { scope: 'col' }, 'Estado'), h('th', { scope: 'col' }, ''))),
      tbody)), pie);
  pintarCuentas(); pintarFiltros(); pintar();
}

registrarSeccion('conciliacion', renderConciliacion);
