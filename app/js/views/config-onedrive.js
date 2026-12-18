// Configuración > OneDrive (solo administradores): conectar la cuenta, ver el estado y anotar cuándo caduca el secreto de la app de Microsoft.
import { h, clear, cargando, toast, fmtFecha, confirmar } from '../ui.js';
import * as db from '../db.js';
import { emparejarAlmacenadas, nombreOriginalApp, trimestresDe, trimestreDeFecha } from '../facturas-enviadas.js';
import { fechaGasto } from '../gestoria-datos.js';
import * as od from '../onedrive.js';
import { registrarSeccionConfig } from './config.js';

// Facturas que solo están guardadas en la app (Storage): se buscan en OneDrive y se reenlazan; las que no estén se pueden subir a su carpeta.
function facturasDeLaApp(ctx) {
  const estado = h('span', { class: 'small muted' }, '');
  const lg = (g) => `${g.empresa || ''} ${g.factura_nr || ''}`.trim() || nombreOriginalApp(g.link_factura);
  const centroDe = (g) => ctx.state.centros.find((c) => c.id === g.centro_id)?.nombre || '';
  const b = h('button', { class: 'btn', type: 'button', onclick: async () => {
    b.disabled = true; estado.textContent = ' Buscando en OneDrive…';
    try {
      const gastos = await db.getGastosEnApp();
      if (!gastos.length) { estado.textContent = ' No hay facturas guardadas solo en la app.'; return; }
      const trims = trimestresDe(gastos), carpetas = [];
      for (let i = 0; i < trims.length; i += 8) carpetas.push(...await od.listarFacturas(trims.slice(i, i + 8)));
      const r = emparejarAlmacenadas(gastos, carpetas, centroDe);
      const filas = r.seguros.map((x) => ({ x, c: h('input', { type: 'checkbox', checked: true, 'aria-label': x.archivo.nombre }) }));
      const ok = await confirmar({ titulo: 'Reenlazar facturas a OneDrive', ok: filas.length ? 'Reenlazar las marcadas' : 'Cerrar', texto: h('div', {},
        h('p', {}, `${gastos.length} facturas están guardadas solo en la app. ${filas.length ? `Encuentro ${filas.length} en OneDrive; el gasto pasará a apuntar al archivo de OneDrive (la copia de la app no se borra):` : 'No encuentro ninguna con seguridad en OneDrive.'}`),
        h('ul', { class: 'lista-viejos' }, filas.map(({ x, c }) => h('li', {}, h('label', { class: 'check small' }, c, `${x.archivo.trimestre} › ${x.archivo.carpeta} › ${x.archivo.nombre}  ←  ${x.gastos.map(lg).join(' + ')} (${x.motivo})`)))),
        r.dudosos.length ? h('p', { class: 'small muted' }, `Dudosas, no se tocan (${r.dudosos.length}): ${r.dudosos.slice(0, 5).map((q) => `${lg(q.gasto)} (${q.motivo})`).join('; ')}${r.dudosos.length > 5 ? '…' : ''}`) : null,
        r.sinArchivo.length ? h('p', { class: 'small muted' }, `Sin archivo en OneDrive (${r.sinArchivo.length}): ${r.sinArchivo.slice(0, 6).map(lg).join(', ')}${r.sinArchivo.length > 6 ? '…' : ''}`) : null) });
      let hechos = 0;
      if (ok) for (const { x, c } of filas) if (c.checked) for (const g of x.gastos) { await db.actualizarGasto(g.id, { link_factura: 'od:' + x.archivo.id }); hechos++; }
      estado.textContent = ` Reenlazadas ${hechos}. Quedan ${gastos.length - hechos} solo en la app.`;
      if (hechos) toast(`${hechos} facturas reenlazadas a OneDrive`);
      // las que no están en OneDrive (y no son nóminas) se pueden subir a la carpeta del trimestre con su nombre original
      const ya = new Set(filas.filter(({ c }) => c.checked).flatMap(({ x }) => x.gastos.map((g) => g.id)));
      const subibles = gastos.filter((g) => !ya.has(g.id) && !/nomin/i.test(g.tipo || '') && fechaGasto(g) && !r.dudosos.some((q) => q.gasto.id === g.id));
      if (!subibles.length) return;
      const carpetaDe = (g) => `${trimestreDeFecha(fechaGasto(g))}/${/alcantarilla/i.test(centroDe(g)) ? 'Gastos MIMAG Alcantarilla' : 'Gastos MIMAG'}`;
      const ok2 = await confirmar({ titulo: 'Subir a OneDrive las que faltan', ok: `Subir ${subibles.length}`, texto: h('div', {},
        h('p', {}, `${subibles.length} facturas no están en OneDrive. Se subirán a la carpeta de su trimestre con su nombre original y el gasto pasará a apuntar a ellas:`),
        h('ul', { class: 'small' }, subibles.slice(0, 12).map((g) => h('li', {}, `${carpetaDe(g)} › ${nombreOriginalApp(g.link_factura)}`))), subibles.length > 12 ? h('p', { class: 'small muted' }, `…y ${subibles.length - 12} más.`) : null) });
      if (!ok2) return;
      let subidas = 0; const fallos = [];
      for (const g of subibles) {
        try {
          const blob = await db.descargarArchivo('facturas', g.link_factura.slice(8));
          const nombre = nombreOriginalApp(g.link_factura) || `${lg(g)}.pdf`;
          const link = await od.subirFacturaOD(new File([blob], nombre, { type: blob.type || 'application/pdf' }), carpetaDe(g), nombre);
          await db.actualizarGasto(g.id, { link_factura: link }); subidas++; estado.textContent = ` Subidas ${subidas} de ${subibles.length}…`;
        } catch (ex) { fallos.push(`${lg(g)}: ${ex.message}`); }
      }
      estado.textContent = ` Subidas ${subidas}${fallos.length ? `; ${fallos.length} con error` : ''}.`;
      toast(fallos.length ? `Subidas ${subidas}; ${fallos.length} fallos: ${fallos[0]}` : `${subidas} facturas subidas a OneDrive`, fallos.length ? 'error' : 'ok');
    } catch (ex) { estado.textContent = ''; toast(ex.message, 'error'); }
    finally { b.disabled = false; }
  } }, 'Reenlazar facturas guardadas en la app');
  return h('div', { class: 'filters' }, b, estado, h('span', { class: 'small muted' }, 'Busca en tus carpetas «Facturas & Nominas» las facturas que se guardaron solo en la app y las enlaza a OneDrive. Te enseña la lista antes de cambiar nada.'));
}

async function renderOneDrive(cont, ctx) {
  clear(cont, cargando());
  const [est, cad] = await Promise.all([od.estado(true), od.caducidad().catch(() => null)]);
  if (/onedrive=ok/.test(location.hash)) { toast('OneDrive conectado'); history.replaceState(null, '', '#/ajustes'); }
  const dias = od.diasHasta(cad);
  const aviso = dias !== null && dias <= 30
    ? h('div', { class: 'banner error', role: 'alert' }, dias < 0 ? 'El secreto de la app de Microsoft ha caducado: crea uno nuevo en Azure y cámbialo en Supabase (MS_CLIENT_SECRET).' : `El secreto de la app de Microsoft caduca en ${dias} días (${fmtFecha(cad)}). Crea uno nuevo en Azure, cámbialo en Supabase (MS_CLIENT_SECRET) y anota aquí la nueva fecha.`)
    : null;
  const mapa = () => {
    const estadoMapa = h('span', { class: 'small muted' }, '');
    const b = h('button', { class: 'btn', type: 'button', onclick: async () => {
      b.disabled = true; estadoMapa.textContent = ' Recorriendo tu OneDrive…';
      try { const n = await od.mapear(true, (t) => { estadoMapa.textContent = ` ${t} elementos leídos…`; }); estadoMapa.textContent = ` Listo: ${n} elementos.`; toast('Mapa de OneDrive terminado'); } catch (ex) { estadoMapa.textContent = ''; toast(ex.message, 'error'); }
      b.disabled = false;
    } }, 'Mapear mi OneDrive');
    return h('div', { class: 'filters' }, b, estadoMapa, h('span', { class: 'small muted' }, 'Solo lee nombres, tamaños y fechas de tus carpetas y archivos, no su contenido, para proponer una estructura ordenada.'));
  };
  const fecha = h('input', { type: 'date', class: 'cell', value: cad || '', 'aria-label': 'Caducidad del secreto' });
  clear(cont, h('div', { class: 'card' },
    h('h3', { class: 'sub-titulo' }, 'OneDrive'),
    aviso,
    h('p', {}, est.conectado ? `Conectado${est.cuenta ? ' con ' + est.cuenta : ''}. Los documentos del Portal del trabajador se guardan en la carpeta «${est.carpeta || 'MEH Web'}» de ese OneDrive.` : 'Sin conectar. Mientras no lo esté, los documentos se guardan en Supabase.'),
    ctx.esAdmin() ? h('div', { class: 'filters' }, h('button', { class: 'btn primary', type: 'button', onclick: async (e) => { e.target.disabled = true; try { await od.conectar(); } catch (ex) { toast(ex.message, 'error'); e.target.disabled = false; } } }, est.conectado ? 'Volver a conectar' : 'Conectar OneDrive')) : null,
    h('label', { class: 'field' }, h('span', {}, 'El secreto de la app de Microsoft caduca el'), fecha,
      h('span', { class: 'small muted' }, 'Es la fecha que muestra Azure junto al secreto. Avisaremos a los administradores 30 días antes.')),
    est.conectado && ctx.esAdmin() ? mapa() : null,
    est.conectado && ctx.esAdmin() ? facturasDeLaApp(ctx) : null,
    h('button', { class: 'btn small', type: 'button', onclick: async () => { try { await od.guardarCaducidad(fecha.value); toast('Guardado'); renderOneDrive(cont, ctx); } catch (ex) { toast(ex.message, 'error'); } } }, 'Guardar fecha')));
}
registrarSeccionConfig('onedrive', renderOneDrive);
