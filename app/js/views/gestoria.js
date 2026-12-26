// Control > Gestoría: paquete para la gestoría de un mes, de varios meses o de un trimestre (ZIP con listados, facturas, extractos,
// conciliación gasto-pago resaltada, balance y resumen), extractos bancarios (PDF y N43, o N43 generado desde los movimientos importados),
// comprobación de que no falta nada (con el detalle al dejar el ratón quieto sobre el icono), notas y registro de envíos.
import { leerV, guardarV } from '../vista.js';
import { sinGastosB } from '../gasto-b.js';
import { h, clear, cargando, toast, confirmar, fmtEUR2, fmtFecha, num, hoyISO } from '../ui.js';
import * as db from '../db.js';
import { registrarSeccion } from './control.js';
import { crearZip, crearXlsx, descargarBlob } from '../zip.js';
import { crearPdfTablas } from '../pdf-tablas.js';
import { parsearN43, cuentaN43, esN43 } from '../n43.js';
import { ponerClaves } from '../banco.js';
import { ponerPopup } from '../popup-detalle.js';
import * as od from '../onedrive.js';
import { vistaPrevia } from '../visor-factura.js';
import { emparejarFacturas, trimestresDe, cruzarMarcas } from '../facturas-enviadas.js';
import { faltaFactura, rangoPeriodo, nombrePeriodo, nombreSeleccion, etiquetaArchivo, mesesTrimestre, trimestreDe, inicioTrimestre, esTrimestre, datosPeriodo, esNomina, hojasPaquete, hojasBanco, pdfExtracto, hojasResumen, textoLeeme, lineaGasto, fechaGasto, enviado, NOMBRES_MES } from '../gestoria-datos.js';

export { rangoPeriodo, nombrePeriodo };
export { cubre, datosPeriodo, hojasPaquete, estadoBanco } from '../gestoria-datos.js';

const periodoAnterior = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const limpio = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70);
const MODOS = [['mes', 'Mes completo'], ['meses', 'Varios meses'], ['trimestre', 'Trimestre']];

async function renderGestoria(cont, ctx) {
  clear(cont, cargando());
  const editar = ctx.puedeEditar ? ctx.puedeEditar() : true;
  const [cuentas, extractos, envios, notas, facturacion] = await Promise.all([db.getCuentas(), db.getExtractos(), db.getEnvios(), db.getGestoriaNotas(), ctx.state.facturacion ? Promise.resolve(ctx.state.facturacion) : db.getFacturacion()]);
  ctx.state.facturacion = facturacion;
  if (!ctx.state.movimientos) ctx.state.movimientos = await db.getMovimientos();
  if (!ctx.state.movGastos) ctx.state.movGastos = await db.getMovGastos();
  const gastosPorCurso = new Map();
  for (const c of ctx.state.cursosVisibles) gastosPorCurso.set(c.id, await ctx.gastos(c.id));
  // los «Gastos B» (efectivo sin factura) no se envían a la gestoría
  const todosGastos = () => sinGastosB([...gastosPorCurso.values()].flat());

  // qué se envía: un mes, varios meses sueltos o un trimestre (se recuerda mientras la app está abierta)
  const sel = ctx.state.gestoriaSel || (ctx.state.gestoriaSel = { modo: 'mes', meses: [periodoAnterior()] });
  const periodos = () => [...new Set(sel.meses)].sort();
  const claveNota = () => periodos()[periodos().length - 1]; // las notas nuevas y las del envío van al último mes elegido
  let anioVista = Number(periodos()[0].slice(0, 4));
  let incluirAnteriores = true, incluirEnviados = false;
  const viejosIncluidos = new Set(); // gastos anteriores al trimestre en curso que se han confirmado uno a uno

  const anios = (() => {
    const hoy = new Date().getFullYear(), ys = new Set([hoy, hoy - 1, ...periodos().map((p) => Number(p.slice(0, 4)))]);
    for (const g of todosGastos()) { const y = Number(fechaGasto(g).slice(0, 4)); if (y >= 2020 && y <= hoy + 1) ys.add(y); }
    return [...ys].sort((a, b) => b - a);
  })();
  const cuerpo = h('div', { class: 'gestoria' });
  const selEl = h('div', { class: 'sel-periodo' });
  const nombreCuenta = (id) => cuentas.find((c) => c.id === id)?.nombre || '—';
  const datos = () => datosPeriodo({ periodos: periodos(), gastos: todosGastos(), facturacion, movimientos: ctx.state.movimientos, extractos, cuentas, incluirAnteriores, incluirEnviados, viejosIncluidos, enlaces: ctx.state.movGastos || [] });
  const cambiaSeleccion = () => { viejosIncluidos.clear(); pintarSelector(); pintar(); };
  const irAMes = (p) => { sel.modo = 'mes'; sel.meses = [p]; cambiaSeleccion(); };

  function pintarSelector() {
    const ps = periodos();
    const cambiarModo = (modo) => {
      const ult = ps[ps.length - 1];
      sel.modo = modo;
      if (modo === 'mes') sel.meses = [ult];
      else if (modo === 'trimestre') sel.meses = mesesTrimestre(ult.slice(0, 4), trimestreDe(ult));
      anioVista = Number(sel.meses[0].slice(0, 4));
      cambiaSeleccion();
    };
    const selAnio = (alCambiar) => h('select', { 'aria-label': 'Año', onchange: (e) => alCambiar(Number(e.target.value)) }, anios.map((y) => h('option', { value: y, selected: y === anioVista }, String(y))));
    let controles;
    if (sel.modo === 'mes') {
      controles = h('input', { type: 'month', value: ps[0], 'aria-label': 'Mes del envío', onchange: (e) => { if (e.target.value) irAMes(e.target.value); } });
    } else if (sel.modo === 'meses') {
      controles = h('div', { class: 'sel-periodo' }, selAnio((y) => { anioVista = y; pintarSelector(); }),
        h('div', { class: 'meses', role: 'group', 'aria-label': 'Meses del envío' }, NOMBRES_MES.map((nom, i) => {
          const p = `${anioVista}-${String(i + 1).padStart(2, '0')}`, on = sel.meses.includes(p);
          return h('button', { type: 'button', class: 'chip-mes', 'aria-pressed': on ? 'true' : 'false', title: nombrePeriodo(p), onclick: () => {
            if (on && sel.meses.length === 1) { toast('Tiene que quedar al menos un mes elegido.', 'error'); return; }
            sel.meses = on ? sel.meses.filter((x) => x !== p) : [...sel.meses, p].sort(); cambiaSeleccion();
          } }, nom.slice(0, 3));
        })));
    } else {
      const q0 = trimestreDe(ps[0]), anio = Number(ps[0].slice(0, 4));
      controles = h('div', { class: 'sel-periodo' }, selAnio((y) => { anioVista = y; sel.meses = mesesTrimestre(y, q0); cambiaSeleccion(); }),
        h('div', { class: 'seg', role: 'group', 'aria-label': 'Trimestre' }, [1, 2, 3, 4].map((t) => h('button', { type: 'button', 'aria-pressed': t === q0 && ps.length === 3 ? 'true' : 'false', title: `${NOMBRES_MES[(t - 1) * 3]}–${NOMBRES_MES[t * 3 - 1]} ${anio}`,
          onclick: () => { sel.meses = mesesTrimestre(anio, t); cambiaSeleccion(); } }, `T${t}`))));
    }
    clear(selEl,
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Qué enviar' }, MODOS.map(([m, t]) => h('button', { type: 'button', 'aria-pressed': sel.modo === m ? 'true' : 'false', onclick: () => cambiarModo(m) }, t))),
      controles, h('span', { class: 'sel-resumen' }, nombreSeleccion(ps)));
  }

  function pintar() {
    const d = datos();
    const ps = d.periodos, etiqueta = nombreSeleccion(ps);
    const envs = ps.map((p) => envios.find((e) => e.periodo === p));
    const nEnv = envs.filter((e) => e?.estado === 'enviado').length;
    const faltan = d.checks.filter((c) => !c.ok && !c.info);
    const criticos = faltan.filter((c) => c.critico);
    const pillEnvio = nEnv === ps.length
      ? h('span', { class: `pill ${envs.some((e) => e.incompleto) ? 'warn' : 'ok'}` }, `Enviado${ps.length === 1 ? ` el ${fmtFecha(envs[0].fecha_envio)}` : ` (${ps.length} meses)`}${envs.some((e) => e.incompleto) ? ' (incompleto)' : ''}`)
      : nEnv ? h('span', { class: 'pill warn' }, `Enviados ${nEnv} de ${ps.length} meses`) : h('span', { class: 'pill off' }, 'Pendiente de enviar');
    clear(cuerpo,
      h('div', { class: 'gestoria-grid' },
        // ----- comprobación y paquete -----
        h('section', { class: 'card' },
          h('div', { class: 'section-head' }, h('div', {}, h('h3', {}, `Envío de ${etiqueta}`), h('div', { class: 'count' }, pillEnvio))),
          h('ul', { class: 'checklist' }, d.checks.map((c) => checkItem(c, d))),
          h('div', { class: 'muted small' }, `${d.lista.length} gastos a enviar${d.gAnt.length ? ` (${d.gAnt.length} de meses anteriores aún sin enviar)` : ''} · ${fmtEUR2(d.lista.reduce((s, g) => s + num(g.cantidad), 0))} · ${d.ingresos.length} facturas de ingresos · ${d.enStorage.length} PDFs de facturas`),
          h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: incluirAnteriores, onchange: (e) => { incluirAnteriores = e.target.checked; pintar(); } }), 'Incluir gastos de meses anteriores (del mismo trimestre) que aún no se han enviado'),
          h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: incluirEnviados, onchange: (e) => { incluirEnviados = e.target.checked; pintar(); } }), `Incluir también los gastos que ya se enviaron antes${d.gEnviados.length ? ` (${d.gEnviados.length})` : ''}`),
          avisoMarcasSueltas(d),
          h('label', { class: 'small campo-bloque' }, `Notas del envío (van en el ZIP${ps.length > 1 ? `; se guardan en ${nombrePeriodo(claveNota())}` : ''})`, notasEnvio()),
          h('div', { class: 'acciones' },
            h('button', { class: 'btn primary', onclick: () => descargarPaquete(d, criticos, faltan) }, 'Descargar paquete (ZIP)'),
            h('details', { class: 'sueltos' }, h('summary', { class: 'btn' }, 'Descargar archivos sueltos'),
              h('div', { class: 'ac-fila', style: 'gap:6px;flex-wrap:wrap;margin-top:6px' }, [['Resumen', 'Resumen gestoría'], ['Gastos', 'Gastos'], ['Ingresos', 'Ingresos'], ['Conciliacion', 'Conciliación bancaria'], ['Balance', 'Balance'], ['Banco', 'Banco (Excel, PDF, N43)'], ['Facturas', 'Facturas (ZIP)'], ['Leeme', 'LEEME']]
                .map(([k, t]) => h('button', { class: 'btn small', type: 'button', onclick: () => descargarPaquete(d, criticos, faltan, k) }, t)))),
            editar ? h('button', { class: 'btn', onclick: () => marcarEnviado(d, faltan) }, nEnv === ps.length ? 'Volver a marcar como enviado' : 'Marcar como enviado') : null,
            editar ? h('button', { class: 'btn', title: 'Solo mira (no cambia nada): cruza las marcas «enviado a gestoría» con la carpeta de enviados de OneDrive y avisa de lo que no cuadre', onclick: () => comprobarMarcasArchivos() }, 'Comprobar marcas y archivos') : null,
            editar && d.gEnviados.length ? h('button', { class: 'btn', title: 'Mueve las facturas de los gastos ya enviados a la carpeta «!Enviados FISCONTAL» de su carpeta de gastos en OneDrive (te enseña la lista antes de mover nada)', onclick: () => moverFacturasEnviadas() }, 'Mover facturas a !Enviados FISCONTAL') : null)),
        // ----- notas -----
        seccionNotas()),
      seccionExtractos(d),
      seccionHistorial());
  }

  // Un punto de la comprobación: icono (con pop-up de detalle al dejar el ratón quieto) + texto + botón si hay acción
  // abre Control > Conciliación bancaria con el filtro «Ignorados» para añadir el comentario para la gestoría
  function irAIgnorados() {
    try {
      localStorage.setItem('meh.control', 'conciliacion');
      guardarV('conciliacion.f', { ...leerV('conciliacion.f', {}), estado: 'ignorado', tipo: '' });
    } catch { /* sin almacenamiento */ }
    window.location.hash = '#/control';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }

  function checkItem(c, d) {
    const ico = h('span', { class: `chk-ico${c.detalle?.length ? ' con-detalle' : ''}`, ...(c.detalle?.length ? { role: 'img', 'aria-label': `Ver detalle: ${c.texto}` } : { 'aria-hidden': 'true' }) }, c.ok ? (c.info ? 'ℹ' : '✓') : c.critico ? '✗' : '!');
    if (c.detalle?.length) ponerPopup(ico, () => ({ titulo: c.texto, lineas: c.detalle }));
    return h('li', { class: `${c.ok ? 'ok' : c.critico ? 'falta' : 'aviso'}${c.info ? ' info' : ''}` }, ico, h('span', {}, c.texto),
      c.accion === 'viejos' && editar ? h('button', { class: 'btn small', onclick: () => revisarViejos(d) }, 'Revisar…') : null,
      c.accion === 'conciliacion-ignorados' ? h('button', { class: 'btn small', onclick: irAIgnorados }, 'Ir a Conciliación…') : null);
  }

  // Gastos anteriores al trimestre en curso: se avisa y solo entran los que se marquen.
  // También se pueden marcar como YA enviados (se enviaron en su día y se olvidó marcarlos) sin volver a enviarlos.
  async function revisarViejos(d) {
    const filas = d.gViejos.map((g) => ({ g, c: h('input', { type: 'checkbox', checked: viejosIncluidos.has(g.id), 'aria-label': lineaGasto(g) }) }));
    const accion = h('select', { 'aria-label': 'Qué hacer con los marcados' },
      h('option', { value: 'incluir' }, 'Incluirlos en este envío'),
      h('option', { value: 'enviados' }, 'Marcarlos como ya enviados (sin enviarlos de nuevo)'));
    const todos = h('button', { type: 'button', class: 'btn-link', onclick: () => { const on = filas.some(({ c }) => !c.checked); filas.forEach(({ c }) => { c.checked = on; }); } }, 'Marcar / desmarcar todos');
    const ok = await confirmar({ titulo: 'Gastos anteriores al trimestre en curso', ok: 'Aplicar a los marcados',
      texto: h('div', {}, h('p', {}, `Estos ${filas.length} gastos son de antes del ${fmtFecha(inicioTrimestre(d.desde))} (el trimestre en curso empieza ahí) y no constan como enviados a la gestoría. Marca los que quieras:`), todos,
        h('ul', { class: 'lista-viejos' }, filas.map(({ g, c }) => h('li', {}, h('label', { class: 'check small' }, c, lineaGasto(g))))),
        h('label', { class: 'small campo-bloque' }, 'Con los marcados: ', accion),
        h('p', { class: 'muted small' }, 'Lo que no marques seguirá sin enviar y volverá a avisarte. «Ya enviados» los quita de la lista y deja de avisar (no se envían otra vez).')) });
    if (!ok) return;
    const marcados = filas.filter(({ c }) => c.checked).map(({ g }) => g);
    if (accion.value === 'enviados') {
      if (!marcados.length) return;
      try {
        const act = await db.marcarGastosGestoria(marcados.map((g) => g.id), hoyISO());
        for (const g of act) { const l = gastosPorCurso.get(g.curso_id); if (!l) continue; const j = l.findIndex((x) => x.id === g.id); if (j >= 0) l[j] = g; ctx.setGastos?.(g.curso_id, l); }
        for (const g of marcados) viejosIncluidos.delete(g.id);
        ctx.refrescarResumen?.();
        toast(`${act.length} gastos marcados como ya enviados`);
      } catch (ex) { toast(ex.message, 'error'); }
    } else {
      viejosIncluidos.clear();
      for (const { g, c } of filas) if (c.checked) viejosIncluidos.add(g.id);
    }
    pintar();
  }

  function notasEnvio() {
    const env = () => envios.find((e) => e.periodo === claveNota());
    const t = h('textarea', { rows: 2, 'aria-label': 'Notas del envío', placeholder: 'p.ej. "Falta la factura de X, la mando la semana que viene"', disabled: !editar }, env()?.notas || '');
    t.addEventListener('blur', async () => {
      if ((t.value.trim() || null) === (env()?.notas || null)) return;
      try { const p = claveNota(), e = await db.guardarEnvio(p, { notas: t.value.trim() || null }); const i = envios.findIndex((x) => x.periodo === p); if (i >= 0) envios[i] = e; else envios.unshift(e); toast('Nota guardada'); } catch (ex) { toast(ex.message, 'error'); }
    });
    return t;
  }

  function seccionNotas() {
    const ps = periodos(), varios = ps.length > 1;
    const lista = notas.filter((n) => ps.includes(n.periodo));
    const nueva = h('input', { type: 'text', placeholder: `Añadir nota para la gestoría${varios ? ` (en ${nombrePeriodo(claveNota())})` : ''}…`, 'aria-label': 'Nueva nota', disabled: !editar });
    const anadir = async () => {
      const texto = nueva.value.trim(); if (!texto) return;
      try { notas.push(await db.crearGestoriaNota({ periodo: claveNota(), texto })); pintar(); } catch (ex) { toast(ex.message, 'error'); }
    };
    nueva.setAttribute('enterkeyhint', 'done'); nueva.addEventListener('keydown', (e) => { if (e.key === 'Enter') anadir(); });
    const otros = [...new Set(notas.filter((n) => !ps.includes(n.periodo) && !n.hecho).map((n) => n.periodo))];
    return h('section', { class: 'card' },
      h('h3', {}, `Notas de ${nombreSeleccion(ps)}`),
      lista.length ? h('ul', { class: 'notas-gestoria' }, lista.map((n) => h('li', { class: n.hecho ? 'hecha' : '' },
        h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: n.hecho, disabled: !editar, onchange: async (e) => { try { Object.assign(n, await db.actualizarGestoriaNota(n.id, { hecho: e.target.checked })); pintar(); } catch (ex) { toast(ex.message, 'error'); } } }), varios ? `${nombrePeriodo(n.periodo)}: ${n.texto}` : n.texto)))) : h('p', { class: 'muted small' }, 'Sin notas en este periodo.'),
      editar ? h('div', { class: 'fila-nota' }, nueva, h('button', { class: 'btn small', onclick: anadir }, 'Añadir')) : null,
      otros.length ? h('p', { class: 'muted small' }, 'Notas pendientes de otros meses: ', ...otros.map((p) => h('button', { class: 'btn-link', onclick: () => irAMes(p) }, nombrePeriodo(p)))) : null);
  }

  // N43 generado con los movimientos importados en Conciliación (un archivo por cuenta)
  const nombreN43 = (x, d) => `N43 ${limpio(x.cuenta.nombre)} ${d.desde} a ${d.hasta}.n43`;
  function generarN43Descarga(d) {
    const items = d.porCuenta.filter((x) => x.n43gen && !x.n43gen.error && x.n43gen.movimientos > 0);
    if (!items.length) { toast(d.porCuenta.map((x) => x.n43gen?.error).find(Boolean) || 'No hay movimientos importados en ese periodo: importa el extracto en Conciliación bancaria y se generará el N43.', 'error'); return; }
    if (items.length === 1) descargarBlob(new Blob([items[0].n43gen.texto], { type: 'text/plain' }), nombreN43(items[0], d));
    else descargarBlob(crearZip(items.map((x) => ({ nombre: nombreN43(x, d), datos: x.n43gen.texto }))), `N43 ${etiquetaArchivo(d.periodos)}.zip`);
    const sinSaldo = items.filter((x) => !x.n43gen.fiable);
    toast(sinSaldo.length ? `N43 generado, pero sin saldos reales en ${sinSaldo.map((x) => x.cuenta.nombre).join(', ')} (el saldo inicial sale a 0)` : `N43 generado (${items.length} ${items.length === 1 ? 'cuenta' : 'cuentas'})`, sinSaldo.length ? 'error' : 'ok');
  }

  function seccionExtractos(d) {
    const filas = [...extractos].sort((a, b) => b.fecha_hasta.localeCompare(a.fecha_hasta) || nombreCuenta(a.cuenta_id).localeCompare(nombreCuenta(b.cuenta_id)));
    const abrir = async (ruta) => { try { await (await import('../visor-factura.js')).verDocumento({ bucket: 'gestoria', ruta }, 'Extracto bancario'); } catch (ex) { toast(ex.message, 'error'); } };
    const enPeriodo = (e) => e.fecha_hasta >= d.desde && e.fecha_desde <= d.hasta;
    return h('section', { class: 'card lista-card' },
      h('div', { class: 'section-head' }, h('div', {}, h('h3', {}, 'Extractos bancarios'),
        h('div', { class: 'count' }, 'La gestoría los pide en PDF y en N43. Si importaste el extracto en Conciliación, el N43 y un PDF con los movimientos se generan solos.')),
        h('div', { class: 'acciones' },
          h('button', { class: 'btn small', onclick: () => generarN43Descarga(d), title: 'Crea el archivo N43 (Norma 43) de cada cuenta con los movimientos importados en Conciliación bancaria, del primer al último día del periodo elegido' }, 'Generar N43'),
          editar ? h('button', { class: 'btn small primary', onclick: () => subirExtracto() }, '+ Subir extracto') : null)),
      h('div', { class: 'cuentas-estado' }, d.porCuenta.map((x) => h('span', { class: `pill ${(x.pdf || x.usable) && (x.n43 || x.generable) ? 'ok' : 'warn'}` }, `${x.cuenta.nombre}: ${x.pdf ? 'PDF ✓' : x.usable ? 'PDF (se genera)' : 'PDF ✗'} · ${x.n43 ? 'N43 ✓' : x.generable ? 'N43 (se genera)' : 'N43 ✗'}`))),
      filas.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data tabla-extractos' },
        h('thead', {}, h('tr', {}, ['Cuenta', 'Desde', 'Hasta', 'PDF', 'N43', 'Saldo inicial', 'Saldo final', 'Movs.', 'Notas', ''].map((t, i) => h('th', { scope: 'col', class: i >= 5 && i <= 7 ? 'num' : '' }, t)))),
        h('tbody', {}, filas.map((e) => h('tr', { class: enPeriodo(e) ? 'en-periodo' : '' },
          h('td', {}, nombreCuenta(e.cuenta_id)), h('td', { class: 'mono' }, fmtFecha(e.fecha_desde)), h('td', { class: 'mono' }, fmtFecha(e.fecha_hasta)),
          h('td', {}, e.archivo_pdf ? h('button', { class: 'btn-link', onclick: () => abrir(e.archivo_pdf), title: e.nombre_pdf }, 'Ver PDF') : h('span', { class: 'pill warn' }, 'falta')),
          h('td', {}, e.archivo_n43 ? h('button', { class: 'btn-link', onclick: () => abrir(e.archivo_n43), title: e.nombre_n43 }, 'N43') : h('span', { class: 'pill warn' }, 'falta')),
          h('td', { class: 'num' }, e.saldo_inicial == null ? '' : fmtEUR2(e.saldo_inicial)), h('td', { class: 'num' }, e.saldo_final == null ? '' : fmtEUR2(e.saldo_final)),
          h('td', { class: 'num' }, e.movimientos ?? ''), h('td', { class: 'small' }, e.notas || ''),
          h('td', {}, editar ? h('button', { class: 'btn small', onclick: () => subirExtracto(e) }, e.archivo_pdf && e.archivo_n43 ? 'Editar' : 'Completar') : null)))))) : h('p', { class: 'muted small' }, 'Aún no hay extractos. Descárgalos del banco (PDF y N43) y súbelos aquí.'));
  }

  function seccionHistorial() {
    if (!envios.length) return null;
    return h('section', { class: 'card' }, h('h3', {}, 'Envíos anteriores'),
      h('ul', { class: 'envios' }, envios.map((e) => h('li', {}, h('button', { class: 'btn-link', onclick: () => irAMes(e.periodo) }, nombrePeriodo(e.periodo)),
        ' · ', e.estado === 'enviado' ? `enviado el ${fmtFecha(e.fecha_envio)}` : 'pendiente', e.incompleto ? h('span', { class: 'pill warn' }, `faltaba: ${e.faltaba || '—'}`) : null, e.notas ? h('span', { class: 'muted small' }, ` · ${e.notas}`) : null))));
  }

  // ----- subir / completar un extracto -----
  async function subirExtracto(ext = null) {
    if (!cuentas.length) { toast('Primero da de alta las cuentas bancarias (con su IBAN) en Control > Conciliación bancaria.', 'error'); return; }
    const selCuenta = h('select', { 'aria-label': 'Cuenta' }, cuentas.filter((c) => c.activo !== false || c.id === ext?.cuenta_id).map((c) => h('option', { value: c.id, selected: c.id === ext?.cuenta_id }, c.nombre)));
    const fPdf = vistaPrevia(h('input', { type: 'file', accept: '.pdf,application/pdf', 'aria-label': 'Extracto en PDF' }), 'Extracto bancario');
    const fN43 = h('input', { type: 'file', accept: '.n43,.txt,.aeb,.csb,.q43,text/plain', 'aria-label': 'Extracto N43' });
    const ps = periodos();
    const [d0] = rangoPeriodo(ps[0]), [, h0] = rangoPeriodo(ps[ps.length - 1]);
    const iDesde = h('input', { type: 'date', value: ext?.fecha_desde || d0, 'aria-label': 'Desde' });
    const iHasta = h('input', { type: 'date', value: ext?.fecha_hasta || h0, 'aria-label': 'Hasta' });
    const iNotas = h('input', { type: 'text', value: ext?.notas || '', placeholder: 'Opcional', 'aria-label': 'Notas del extracto' });
    const chkMovs = h('input', { type: 'checkbox', checked: true });
    const info = h('div', { class: 'muted small' }, ext ? `Ya tiene: ${ext.archivo_pdf ? 'PDF' : ''}${ext.archivo_pdf && ext.archivo_n43 ? ' y ' : ''}${ext.archivo_n43 ? 'N43' : ''}. Lo que subas sustituye al archivo de ese tipo.` : 'Si subes el N43, las fechas, la cuenta y los saldos se rellenan solos.');
    let n43 = null;
    fN43.addEventListener('change', async () => {
      n43 = null;
      const f = fN43.files[0]; if (!f) return;
      const texto = await f.text();
      if (!esN43(texto)) { info.textContent = 'Ese archivo no parece un N43 (Norma 43). Revísalo.'; info.classList.add('error-texto'); return; }
      const cs = parsearN43(texto);
      n43 = cs[0];
      const c = cuentaN43(n43, cuentas);
      if (c) selCuenta.value = c.id;
      iDesde.value = n43.desde; iHasta.value = n43.hasta;
      info.classList.remove('error-texto');
      info.textContent = `N43: ${c ? c.nombre : 'cuenta …' + n43.cuenta.slice(-4) + ' (elígela abajo)'} · del ${fmtFecha(n43.desde)} al ${fmtFecha(n43.hasta)} · ${n43.movimientos.length} movimientos · saldo ${fmtEUR2(n43.saldo_inicial)} → ${fmtEUR2(n43.saldo_final)}${cs.length > 1 ? ` · el archivo trae ${cs.length} cuentas: se usa la primera` : ''}`;
    });
    const ok = await confirmar({ titulo: ext ? 'Completar extracto' : 'Subir extracto bancario', ok: 'Guardar',
      texto: h('div', { class: 'form-extracto' }, info,
        h('label', {}, 'Cuenta', selCuenta), h('label', {}, 'PDF', fPdf), h('label', {}, 'N43', fN43),
        h('div', { class: 'fila-2' }, h('label', {}, 'Desde', iDesde), h('label', {}, 'Hasta', iHasta)),
        h('label', {}, 'Notas', iNotas),
        h('label', { class: 'check small' }, chkMovs, 'Importar también los movimientos del N43 a Conciliación bancaria (los repetidos se ignoran)')) });
    if (!ok) return;
    if (!iDesde.value || !iHasta.value || iHasta.value < iDesde.value) { toast('Revisa las fechas del extracto.', 'error'); return; }
    if (!ext && !fPdf.files[0] && !fN43.files[0]) { toast('No has elegido ningún archivo.', 'error'); return; }
    const cuenta = cuentas.find((c) => c.id === selCuenta.value);
    const carpeta = `extractos/${limpio(cuenta.nombre)}`;
    try {
      const cambios = { cuenta_id: cuenta.id, fecha_desde: iDesde.value, fecha_hasta: iHasta.value, notas: iNotas.value.trim() || null };
      if (fPdf.files[0]) Object.assign(cambios, { archivo_pdf: await db.subirArchivoGestoria(fPdf.files[0], carpeta), nombre_pdf: fPdf.files[0].name });
      if (fN43.files[0]) Object.assign(cambios, { archivo_n43: await db.subirArchivoGestoria(fN43.files[0], carpeta), nombre_n43: fN43.files[0].name });
      if (n43) Object.assign(cambios, { saldo_inicial: n43.saldo_inicial, saldo_final: n43.saldo_final, movimientos: n43.movimientos.length });
      // ¿Ya hay un extracto de esa cuenta con las mismas fechas? Se completa en lugar de duplicarlo
      const mismo = ext || extractos.find((e) => e.cuenta_id === cuenta.id && e.fecha_desde === cambios.fecha_desde && e.fecha_hasta === cambios.fecha_hasta);
      if (mismo) Object.assign(mismo, await db.actualizarExtracto(mismo.id, cambios));
      else extractos.unshift(await db.crearExtracto(cambios));
      let importados = 0;
      if (n43 && chkMovs.checked && n43.movimientos.length) {
        const filas = ponerClaves(n43.movimientos.map((m) => ({ fecha: m.fecha, fecha_valor: m.fecha_valor, concepto: m.concepto || null, importe: Math.round(m.importe * 100) / 100, saldo: null })))
          .map((m) => ({ ...m, cuenta_id: cuenta.id, centro_id: cuenta.centro_id || null, archivo: fN43.files[0].name, estado: 'pendiente' }));
        const nuevos = await db.insertarMovimientos(filas);
        importados = nuevos.length;
        ctx.state.movimientos = [...nuevos, ...ctx.state.movimientos];
      }
      toast(`Extracto guardado (${nombreCuenta(cuenta.id)}, ${fmtFecha(cambios.fecha_desde)} – ${fmtFecha(cambios.fecha_hasta)})${importados ? ` · ${importados} movimientos nuevos en Conciliación` : ''}`);
      pintar();
    } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
  }

  // Las descargas desde OneDrive a veces se cortan («connection reset»): se reintenta hasta 3 veces antes de darlo por fallido
  const conReintentos = async (fn, veces = 3) => {
    for (let i = 1; ; i++) { try { return await fn(); } catch (ex) { if (i >= veces) throw ex; await new Promise((r) => setTimeout(r, 700 * i)); } }
  };
  // mensaje de error legible y sin enlaces (los de OneDrive llevan un código de acceso temporal y el texto acaba en el LEEME)
  const msgError = (ex) => {
    const t = String(ex?.message || ex || '');
    if (/connection (reset|error)|error sending request|timed? ?out|fetch failed/i.test(t)) return 'OneDrive cortó la conexión al descargar (tras 3 intentos). Vuelve a descargar el paquete; si sigue, descarga esa factura a mano desde OneDrive';
    return t.replace(/https?:\/\/\S+/g, '(enlace)').slice(0, 220);
  };

  // ----- paquete ZIP -----
  async function descargarPaquete(d, criticos, faltan, solo = null) {
    const quiere = (k) => !solo || solo === k; // solo = un archivo suelto en vez de todo el paquete
    const nombre = nombreSeleccion(d.periodos), etiqueta = etiquetaArchivo(d.periodos);
    if (criticos.length && !solo) {
      const seguir = await confirmar({ titulo: 'Falta documentación', ok: 'Descargar igualmente', peligro: true,
        texto: h('div', {}, h('p', {}, `Para ${nombre} falta:`), h('ul', {}, criticos.map((c) => h('li', {}, c.texto))), h('p', { class: 'muted small' }, 'Lo mejor es subirlo todo antes de mandarlo a la gestoría.')) });
      if (!seguir) return;
    }
    toast('Preparando el paquete…');
    const base = `Gestoria ${etiqueta}`;
    // orden fijo de los archivos del paquete: 1 bancos, 2 resumen, 3 balance, 4 gastos, 5 ingresos, 6 conciliación, 7 facturas, 8 LEEME
    const NUM = { 'Resumen gestoria': 2, Balance: 3, Gastos: 4, Ingresos: 5, 'Conciliacion bancaria': 6 };
    const archivos = [];
    const hojas = hojasPaquete(d, ctx), rs = hojasResumen(d, ctx, todosGastos());
    const LEYENDA = { rojo: 'Falta algo', amarillo: 'Revisar / parcial', verde: 'Correcto', gris: 'Explicado' };
    const xlsx = async (n, hs, carpeta = '') => {
      const usados = new Set(hs.flatMap((x) => x.fondos || []).filter(Boolean));
      const leyenda = Object.entries(LEYENDA).filter(([k]) => usados.has(k));
      const cabecera = `My English House · ${n} · Periodo: ${nombre}`;
      archivos.push({ nombre: `${base}/${carpeta}${carpeta ? '' : `${NUM[n]}. `}${n} ${etiqueta}.xlsx`, datos: await crearXlsx(hs, { cabecera, leyenda }).arrayBuffer() });
      // cada Excel (menos los del banco, que ya llevan su PDF de movimientos) también en PDF para imprimir: vertical o apaisado según su ancho
      if (!carpeta) archivos.push({ nombre: `${base}/${carpeta}${carpeta ? '' : `${NUM[n]}. `}${n} ${etiqueta}.pdf`, datos: crearPdfTablas(hs, { titulo: `${n} ${etiqueta}`, cabecera, leyenda }) });
    };
    await xlsx('Resumen gestoria', [{ nombre: 'Resumen', filas: rs.resumen }, { nombre: 'Gastos por categoria', filas: rs.categorias }, { nombre: 'Proveedores', filas: rs.proveedores, fondos: rs.fondosProv }, { nombre: 'Alertas', filas: rs.alertas, fondos: rs.fondosAl }]);
    await xlsx('Gastos', [{ nombre: 'Gastos', filas: hojas.gastos, fondos: hojas.fondosGastos, anchos: hojas.gastos[0].length === 9 ? [10.5, 19, 12, 25, 12, 11.5, 28, 11, 25] : [10.5, 20, 12, 26, 13, 11.5, 29, 28] }]);
    const hojasIngresos = [{ nombre: 'Resumen', titulo: `Resumen de facturas emitidas · ${nombre}`, filas: hojas.resumenIngresos.filas, fondos: hojas.resumenIngresos.fondos, anchos: [52, 9, 12, 11, 12, 70] }, { nombre: 'Facturas emitidas', filas: hojas.ingresos }];
    await xlsx('Conciliacion bancaria', [{ nombre: hojas.gastoPago.nombre, filas: hojas.gastoPago.filas, fondos: hojas.gastoPago.fondos, anchos: [27, 40, 12, 40, 12, 12, 24] }, { nombre: 'Conciliación', filas: hojas.conciliacion, anchos: [24, 40, 12, 38, 12, 12, 12, 12] }, { nombre: 'Abonos', filas: hojas.abonos },
      { nombre: 'Factura en varios pagos', filas: hojas.variosPagos, anchos: [24, 40, 12, 38, 12, 12, 12, 12] }, { nombre: 'Pago de varias facturas', filas: hojas.variosFacturas, anchos: [24, 40, 12, 38, 12, 12, 12, 12] }, { nombre: 'Sin factura', filas: hojas.ignorados }]);
    await xlsx('Balance', [{ nombre: 'Balance', filas: hojas.balance }]);
    const errores = [];
    // Comparación Banco vs Facturación vs Pagos reales (FactCheck) dentro del archivo de Ingresos: mensual siempre; trimestral solo con un trimestre completo
    if (quiere('Ingresos')) try {
      const { cargarFactcheck, filasFactcheck } = await import('./factcheck.js');
      const F = await cargarFactcheck(ctx), trim = esTrimestre(d.periodos);
      const mens = filasFactcheck(F, d.periodos, 'mes'), tri = trim ? filasFactcheck(F, d.periodos, 'trimestre') : null;
      if (mens) {
        hojasIngresos.push({ nombre: 'Comparación mensual', titulo: 'Comparación Banco vs Facturación vs Pagos reales · mensual', filas: [mens.cab, ...mens.filas] });
        if (tri) hojasIngresos.push({ nombre: 'Comparación trimestral', titulo: 'Comparación Banco vs Facturación vs Pagos reales · trimestral', filas: [tri.cab, ...tri.filas] });
        if (mens.fuera.length) errores.push(`Comparación: ${mens.fuera.map(nombrePeriodo).join(', ')} no está en el curso abierto, no sale en la comparación`);
      } else errores.push('Comparación: ningún mes del envío está en el curso abierto (cambia de curso y vuelve a descargar)');
    } catch (ex) { errores.push(`Comparación: ${ex.message}`); }
    await xlsx('Ingresos', hojasIngresos);
    // todas las facturas de gastos, en un ZIP aparte dentro del paquete
    const facturas = [], usados = new Set();
    const poner = (orig, ext, g) => {
      const o = orig || `${g.empresa || 'factura'}.${ext}`;
      let nombreF = o, k = 2; while (usados.has(nombreF.toLowerCase())) nombreF = o.replace(/(\.\w{2,5})?$/, ` (${k++})$1`);
      usados.add(nombreF.toLowerCase()); return nombreF;
    };
    for (const g of (quiere('Facturas') ? d.enStorage : [])) {
      try {
        if (g.link_factura.startsWith('od:')) { // OneDrive: el archivo con su nombre original
          const f = await conReintentos(() => od.descargarFactura(g.link_factura));
          facturas.push({ nombre: poner(f.nombre, 'pdf', g), datos: f.datos });
          continue;
        }
        const ruta = g.link_factura.slice(8);
        const ext = (ruta.match(/\.(\w{2,5})$/) || [, 'pdf'])[1].toLowerCase();
        // nombre original del archivo (el almacén lo guarda como «<marca de tiempo>-<nombre original>»)
        let orig = ruta.split('/').pop().replace(/^\d{10,}-/, ''); try { orig = decodeURIComponent(orig); } catch { /* */ }
        facturas.push({ nombre: poner(orig, ext, g), datos: await conReintentos(async () => (await db.descargarArchivo('facturas', ruta)).arrayBuffer()) });
      } catch (ex) { errores.push(`${g.empresa} ${g.factura_nr || ''}: ${msgError(ex)}`); }
    }
    if (facturas.length) archivos.push({ nombre: `${base}/7. Facturas gastos ${etiqueta}.zip`, datos: await crearZip(facturas).arrayBuffer() });
    // banco: Excel (todos los movimientos, en orden cronológico), PDF y N43 de cada cuenta
    for (const l of (quiere('Banco') ? hojasBanco(d) : [])) await xlsx(`Banco ${limpio(l.nombre)}`, l.hojas, '1. Banco/');
    for (const x of (quiere('Banco') ? d.porCuenta : [])) {
      for (const e of x.extractos) for (const [k, n, tipo] of [['archivo_pdf', 'nombre_pdf', 'pdf'], ['archivo_n43', 'nombre_n43', 'n43']]) {
        if (!e[k]) continue;
        const ext = tipo === 'pdf' ? 'pdf' : ((e[n] || '').match(/\.(\w{2,4})$/) || [, 'n43'])[1];
        try { archivos.push({ nombre: `${base}/1. Banco/${limpio(x.cuenta.nombre)} ${e.fecha_desde} a ${e.fecha_hasta}.${ext}`, datos: await (await db.descargarArchivo('gestoria', e[k])).arrayBuffer() }); }
        catch (ex) { errores.push(`Extracto ${x.cuenta.nombre}: ${ex.message}`); }
      }
      // sin PDF subido que cubra el periodo: se genera un listado con los movimientos importados
      if (!x.pdf && x.usable) archivos.push({ nombre: `${base}/1. Banco/${limpio(x.cuenta.nombre)} ${d.desde} a ${d.hasta} (generado).pdf`, datos: pdfExtracto(d, x) });
      // sin N43 subido que cubra el periodo: se genera con los movimientos importados
      if (!x.n43 && x.usable) archivos.push({ nombre: `${base}/1. Banco/${nombreN43(x, d).replace(/\.n43$/, ' (generado).n43')}`, datos: x.n43gen.texto });
    }
    archivos.push({ nombre: `${base}/8. LEEME.txt`, datos: textoLeeme({ d, nombre, etiqueta, envios, notas, faltan, errores }) });
    if (solo) { // archivos sueltos: solo los que pidió, con su nombre (varios → un ZIP pequeño)
      const rel = (a) => a.nombre.slice(base.length + 1);
      const pide = { Resumen: '2. Resumen gestoria', Gastos: '4. Gastos ', Ingresos: '5. Ingresos', Conciliacion: '6. Conciliacion bancaria', Balance: '3. Balance', Facturas: '7. Facturas gastos', Banco: '1. Banco/', Leeme: '8. LEEME' }[solo];
      const sel = archivos.filter((a) => rel(a).startsWith(pide));
      if (!sel.length) { toast('No hay nada que descargar de esto en el periodo.', 'error'); return; }
      if (sel.length === 1) descargarBlob(new Blob([sel[0].datos]), rel(sel[0]).split('/').pop());
      else descargarBlob(crearZip(sel.map((a) => ({ ...a, nombre: rel(a) }))), `${solo} ${etiqueta}.zip`);
      toast(errores.length ? `Descargado, pero ${errores.length} cosas no se han podido añadir` : 'Descargado', errores.length ? 'error' : 'ok');
      return;
    }
    descargarBlob(crearZip(archivos), `${base}.zip`);
    toast(errores.length ? `Paquete descargado, pero ${errores.length} archivos no se han podido añadir (mira LEEME.txt)` : 'Paquete descargado', errores.length ? 'error' : 'ok');
  }

  // Doble seguridad 1: gastos marcados como enviados con una fecha que no es la de ningún envío hecho desde esta pantalla (marcados a mano o por otra vía)
  function avisoMarcasSueltas(d) {
    const sueltas = d.gEnviados.filter((g) => g.fiscontal_fecha && !envios.some((e) => e.fecha_envio === g.fiscontal_fecha));
    if (!sueltas.length) return null;
    return h('details', { class: 'sueltos' }, h('summary', { class: 'small falta' }, `${sueltas.length} gastos marcados como enviados fuera de un envío: revisa que de verdad se mandaron`),
      h('ul', { class: 'small lista-viejos' }, sueltas.slice(0, 40).map((g) => h('li', {}, `${g.empresa || ''} ${g.factura_nr || ''} · ${fmtEUR2(num(g.cantidad))} · marcado el ${fmtFecha(g.fiscontal_fecha)}`))),
      sueltas.length > 40 ? h('div', { class: 'muted small' }, `… y ${sueltas.length - 40} más`) : null);
  }

  // Doble seguridad 2: cruza la marca de cada gasto con la carpeta de enviados de OneDrive (solo lectura). Devuelve null si no se ha podido mirar.
  async function cruceMarcasArchivos(d) {
    const est = await od.estado();
    if (!est.conectado) return null;
    const gs = [...new Map([...d.lista, ...d.gEnviados].filter((g) => !esNomina(g)).map((g) => [g.id, g])).values()];
    if (!gs.length) return { marcadaFuera: [], dentroSinMarca: [], dudosos: [] };
    const carpetas = await od.listarFacturas(trimestresDe(gs), false, true);
    if (!carpetas.some((c) => c.archivos)) return null;
    return cruzarMarcas(gs, carpetas, (g) => ctx.state.centros.find((c) => c.id === g.centro_id)?.nombre || '');
  }
  const lgC = (g) => `${g.empresa || ''} ${g.factura_nr || ''}`.trim();
  function listaCruce(c) {
    return h('div', {},
      c.dentroSinMarca.length ? h('div', {}, h('p', { class: 'falta' }, `Archivo YA en enviados pero el gasto NO está marcado como enviado (${c.dentroSinMarca.length}):`),
        h('ul', { class: 'small' }, c.dentroSinMarca.map((x) => h('li', {}, `${x.archivo.nombre} ← ${x.gastos.map(lgC).join(' + ')}`)))) : null,
      c.marcadaFuera.length ? h('div', {}, h('p', { class: 'falta' }, `Gasto marcado como enviado pero su archivo sigue FUERA de la carpeta de enviados (${c.marcadaFuera.length}):`),
        h('ul', { class: 'small' }, c.marcadaFuera.map((x) => h('li', {}, `${x.archivo.carpeta} › ${x.archivo.nombre} ← ${x.gastos.map(lgC).join(' + ')}`)))) : null);
  }
  const hayCruce = (c) => !!c && (c.dentroSinMarca.length || c.marcadaFuera.length);
  async function comprobarMarcasArchivos() {
    try {
      toast('Comprobando marcas y archivos en OneDrive…');
      const c = await cruceMarcasArchivos(datos());
      if (!c) { toast('No he podido mirar OneDrive (no está conectado o no encuentro las carpetas).', 'error'); return; }
      await confirmar({ titulo: 'Comprobar marcas y archivos', ok: 'Cerrar', texto: h('div', {}, hayCruce(c) ? listaCruce(c) : h('p', {}, 'Todo cuadra: lo marcado como enviado está en la carpeta de enviados y lo que está en esa carpeta está marcado.'),
        c.dudosos.length ? h('p', { class: 'muted small' }, `${c.dudosos.length} facturas no se han podido emparejar con seguridad y no se han comprobado.`) : null,
        h('p', { class: 'muted small' }, 'Solo se miran las facturas que se emparejan con seguridad por nº de factura. Esta comprobación no cambia nada.')) });
    } catch (ex) { toast(ex.message, 'error'); }
  }

  // Mueve en OneDrive las facturas de los gastos enviados a «!Enviados FISCONTAL» (dentro de su carpeta «Gastos…» de cada trimestre).
  // Solo mueve lo que se empareja con seguridad por nº de factura y lo que el usuario deja marcado; lo dudoso solo se lista.
  async function moverFacturasEnviadas() {
    const d = datos(), gs = d.gEnviados.filter((g) => !esNomina(g));
    if (!gs.length) { toast('No hay gastos enviados en este periodo.', 'error'); return; }
    try {
      const est = await od.estado();
      if (!est.conectado) { toast('OneDrive no está conectado (Configuración > OneDrive).', 'error'); return; }
      toast('Buscando las facturas en OneDrive…');
      const carpetas = await od.listarFacturas(trimestresDe(gs));
      const fallos = carpetas.filter((c) => c.error);
      if (fallos.length && !carpetas.some((c) => c.archivos)) { toast(`No encuentro las carpetas en OneDrive: ${fallos[0].error}`, 'error'); return; }
      const r = emparejarFacturas(gs, carpetas, (g) => ctx.state.centros.find((c) => c.id === g.centro_id)?.nombre || '');
      const filas = r.seguros.map((x) => ({ x, c: h('input', { type: 'checkbox', checked: true, 'aria-label': x.archivo.nombre }) }));
      const lg = (g) => `${g.empresa || ''} ${g.factura_nr || ''}`.trim();
      const ok = await confirmar({ titulo: 'Mover facturas a «!Enviados FISCONTAL»', ok: filas.length ? 'Mover los marcados' : 'Cerrar', texto: h('div', {},
        h('p', {}, filas.length ? `Se han encontrado ${filas.length} facturas de gastos enviados. Marca las que quieras mover (cada una pasa a «!Enviados FISCONTAL» dentro de su carpeta de gastos; no se borra nada):` : 'No hay ninguna factura que se pueda mover con seguridad.'),
        h('ul', { class: 'lista-viejos' }, filas.map(({ x, c }) => h('li', {}, h('label', { class: 'check small' }, c, `${x.archivo.trimestre} › ${x.archivo.carpeta} › ${x.archivo.nombre}  ←  ${x.gastos.map(lg).join(' + ')}`)))),
        r.dudosos.length ? h('div', {}, h('p', { class: 'small' }, `No se mueven (dudosas, ${r.dudosos.length}):`), h('ul', { class: 'small muted' }, r.dudosos.map((q) => h('li', {}, `${lg(q.gasto)}: ${q.motivo} (${q.archivos.map((a) => a.nombre).join(' | ')})`)))) : null,
        r.sinArchivo.length ? h('p', { class: 'muted small' }, `${r.sinArchivo.length} gastos sin archivo con ese nº de factura (quizá ya movido o aún sin guardar): ${r.sinArchivo.slice(0, 6).map(lg).join(', ')}${r.sinArchivo.length > 6 ? '…' : ''}`) : null,
        fallos.length ? h('p', { class: 'muted small' }, `Carpetas no encontradas: ${fallos.map((f) => f.trimestre).join(', ')}`) : null) });
      const ids = filas.filter(({ c }) => c.checked).map(({ x }) => x.archivo.id);
      if (!ok || !ids.length) return;
      const res = await od.moverFacturas(ids);
      const bien = res.filter((x) => x.ok).length, mal = res.filter((x) => !x.ok);
      toast(mal.length ? `Movidas ${bien}; ${mal.length} no se han podido mover: ${mal[0].error}` : `${bien} facturas movidas a «!Enviados FISCONTAL»`, mal.length ? 'error' : 'ok');
    } catch (ex) { toast(ex.message, 'error'); }
  }

  async function marcarEnviado(d, faltan) {
    const sinFactura = d.lista.filter((g) => !enviado(g) && faltaFactura(g)); // lo que no tiene factura no se da por enviado: sigue pendiente
    const pend = d.lista.filter((g) => !enviado(g) && !faltaFactura(g));
    const nombre = nombreSeleccion(d.periodos);
    let cruce = null; try { cruce = await cruceMarcasArchivos(d); } catch { /* sin OneDrive: no bloquea */ }
    const ok = await confirmar({ titulo: `Marcar ${nombre} como enviado`, ok: faltan.some((c) => c.critico) || hayCruce(cruce) ? 'Marcar enviado aunque no cuadre todo' : 'Marcar enviado', peligro: faltan.some((c) => c.critico) || hayCruce(cruce),
      texto: h('div', {}, hayCruce(cruce) ? h('div', {}, h('p', {}, 'Ojo, las marcas y los archivos no cuadran. Revísalo antes de confirmar:'), listaCruce(cruce)) : null,
        faltan.length ? h('div', {}, h('p', {}, 'Ojo, todavía hay avisos:'), h('ul', {}, faltan.map((c) => h('li', { class: c.critico ? 'falta' : '' }, c.texto)))) : h('p', {}, 'Está todo completo.'),
        h('p', {}, `Se marcarán ${pend.length} gastos como "enviados a gestoría" con fecha de hoy${d.periodos.length > 1 ? ` y ${d.periodos.length} meses como enviados` : ''}.`), sinFactura.length ? h('p', { class: 'falta' }, `${sinFactura.length} gastos sin factura NO se marcarán como enviados y volverán a salir en el próximo envío.`) : null) });
    if (!ok) return;
    try {
      const hoy = hoyISO();
      const criticos = faltan.filter((c) => c.critico);
      for (const p of d.periodos) {
        const e = await db.guardarEnvio(p, { estado: 'enviado', fecha_envio: hoy, incompleto: criticos.length > 0, faltaba: criticos.map((c) => c.texto).join('; ') || null });
        const i = envios.findIndex((x) => x.periodo === p); if (i >= 0) envios[i] = e; else envios.unshift(e);
      }
      if (pend.length) {
        const act = await db.marcarGastosGestoria(pend.map((g) => g.id), hoy);
        for (const g of act) { const l = gastosPorCurso.get(g.curso_id); if (!l) continue; const j = l.findIndex((x) => x.id === g.id); if (j >= 0) l[j] = g; ctx.setGastos?.(g.curso_id, l); }
      }
      viejosIncluidos.clear();
      ctx.refrescarResumen?.();
      toast(`${nombre} marcado como enviado`);
      pintar();
      od.estado().then((est) => { if (est.conectado) moverFacturasEnviadas(); }).catch(() => {});
    } catch (ex) { toast(ex.message, 'error'); }
  }

  clear(cont, h('div', { class: 'gestoria-filtros' }, selEl), cuerpo);
  pintarSelector();
  pintar();
}
registrarSeccion('gestoria', renderGestoria);
