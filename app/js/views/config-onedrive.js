// Configuración > OneDrive (solo administradores): conectar la cuenta, ver el estado y anotar cuándo caduca el secreto de la app de Microsoft.
import { h, clear, cargando, toast, fmtFecha, confirmar } from '../ui.js';
import * as db from '../db.js';
import { emparejarAlmacenadas, nombreOriginalApp, trimestresDe, trimestreDeFecha } from '../facturas-enviadas.js';
import { fechaGasto } from '../gestoria-datos.js';
import * as od from '../onedrive.js';
import { carpetaGastosDe } from '../factura-archivo.js';
import { registrarSeccionConfig } from './config.js';
import { drawer } from '../academia/kit.js';

// ---- Carpetas que usa la app (od_enlaces). Cada fila es un «hueco»: lo que necesita una parte de la app y la carpeta de OneDrive que
// lo cubre, enlazada por su identificador (renombrar o mover la carpeta en OneDrive no rompe nada). «En uso» = la app ya la lee hoy;
// «Preparada» = hueco para un módulo futuro: se puede dejar sin enlazar o enlazar ya, la app todavía no la usa.
// Desde aquí solo se lee OneDrive y se guarda qué carpeta es: nunca se mueve, renombra ni borra nada.
const MODULOS = ['Facturación', 'Academia', 'Alumnos', 'Teachers', 'Marketing', 'Empresa', 'General'];
function elegirCarpeta(e, alElegir) {
  const d = drawer({ titulo: `Elegir carpeta · ${e.titulo}`, ancho: 620 });
  const lista = h('div', { class: 'od-picker' }); const migas = h('div', { class: 'od-migas small' }); const estado = h('div', { class: 'small muted' });
  let actual = null;
  const ir = async (item, rutaIni) => {
    clear(lista, cargando('Leyendo OneDrive…'));
    try {
      const r = await od.carpetasHijas(item, rutaIni);
      actual = r.carpeta;
      clear(migas, h('button', { class: 'btn small ghost', type: 'button', onclick: () => ir('', '') }, '☁ OneDrive'),
        ...(actual.ruta ? actual.ruta.split('/').map((n, i, arr) => h('span', {}, ' › ', i === arr.length - 1 ? h('strong', {}, n) : h('button', { class: 'btn small ghost', type: 'button', onclick: () => ir('', arr.slice(0, i + 1).join('/')) }, n))) : []));
      clear(lista, r.hijas.length ? r.hijas.map((c) => h('button', { class: 'od-carpeta', type: 'button', onclick: () => ir(c.id) },
        h('span', {}, '📁 ', c.nombre), h('span', { class: 'small muted' }, c.hijos != null ? `${c.hijos} elementos` : ''))) : h('p', { class: 'small muted' }, 'No tiene subcarpetas.'));
      estado.textContent = actual.ruta ? `Carpeta abierta: ${actual.ruta}` : 'Raíz del OneDrive: entra en la carpeta que quieras enlazar.';
      bEnlazar.disabled = !actual.ruta;
    } catch (ex) { clear(lista, h('div', { class: 'banner error' }, ex.message)); }
  };
  const bEnlazar = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: async () => {
    if (!actual?.id) return;
    bEnlazar.disabled = true;
    try { await od.enlacePoner(e.clave, actual.id); toast(`«${e.titulo}» enlazada a ${actual.ruta}`); d.cerrar(); alElegir(); } catch (ex) { toast(ex.message, 'error'); bEnlazar.disabled = false; }
  } }, 'Enlazar esta carpeta');
  d.cuerpo.append(h('p', { class: 'small' }, e.descripcion || ''), migas, estado, lista);
  d.pie.append(h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cancelar'), bEnlazar);
  const inicio = e.ruta ? e.ruta.split('/').slice(0, -1).join('/') : (e.ruta_defecto ? e.ruta_defecto.split('/').slice(0, -1).join('/') : 'MEH');
  ir('', inicio).catch(() => ir('', ''));
}
function carpetasEnlazadas(ctx) {
  const caja = h('div', { class: 'card od-enlaces' });
  const pill = (e) => e.estado === 'ok' ? h('span', { class: 'pill ok', title: e.comprobado ? 'Comprobada ' + fmtFecha(String(e.comprobado).slice(0, 10)) : '' }, '✓ Enlazada')
    : e.estado === 'no_encontrada' ? h('span', { class: 'pill error' }, '⚠ No se encuentra') : h('span', { class: 'pill' }, e.uso === 'en_uso' ? '○ Sin enlazar (usa la ruta por defecto)' : '○ Sin enlazar');
  async function pintar(filas) {
    const grupos = [...new Set(filas.map((e) => e.modulo))].sort((a, b) => MODULOS.indexOf(a) - MODULOS.indexOf(b));
    const sinEnlazarEnUso = filas.filter((e) => e.uso === 'en_uso' && e.estado !== 'ok');
    clear(caja,
      h('div', { class: 'ac-fila' }, h('h3', { class: 'sub-titulo' }, 'Carpetas que usa la app'),
        h('button', { class: 'btn small', type: 'button', onclick: async (ev) => { ev.target.disabled = true; ev.target.textContent = 'Comprobando…'; try { pintar(await od.enlacesComprobar()); toast('Carpetas comprobadas'); } catch (ex) { toast(ex.message, 'error'); ev.target.disabled = false; ev.target.textContent = 'Comprobar todas'; } } }, 'Comprobar todas')),
      h('p', { class: 'small muted' }, 'Cada carpeta queda enlazada por su identificador de OneDrive: si la renombras o la mueves dentro de OneDrive, la app la sigue encontrando. «Preparada» es un hueco para un módulo que todavía no lee OneDrive: puedes enlazarla ya o dejarla para más adelante. Desde aquí no se mueve ni se borra nada.'),
      sinEnlazarEnUso.length ? h('div', { class: 'banner warn small' }, `Falta enlazar o no se encuentra: ${sinEnlazarEnUso.map((e) => e.titulo).join(', ')}.`) : null,
      ...grupos.map((g) => h('div', {}, h('h4', {}, g), h('table', { class: 'table od-tabla' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Para qué'), h('th', {}, 'Uso'), h('th', {}, 'Carpeta en OneDrive'), h('th', {}, 'Estado'), h('th', {}, ''))),
        h('tbody', {}, filas.filter((e) => e.modulo === g).map((e) => h('tr', { 'data-clave': e.clave },
          h('td', {}, h('strong', {}, e.titulo), e.descripcion ? h('div', { class: 'small muted' }, e.descripcion) : null),
          h('td', {}, e.uso === 'en_uso' ? h('span', { class: 'pill info' }, 'En uso') : h('span', { class: 'pill' }, 'Preparada')),
          h('td', { class: 'small' }, e.ruta ? (e.web ? h('a', { href: e.web, target: '_blank', rel: 'noopener' }, e.ruta) : e.ruta) : h('span', { class: 'muted' }, e.ruta_defecto ? `(por defecto: ${e.ruta_defecto})` : '—')),
          h('td', {}, pill(e), e.error ? h('div', { class: 'small error' }, e.error) : null),
          h('td', { class: 'nowrap' }, h('button', { class: 'btn small', type: 'button', onclick: () => elegirCarpeta(e, recargar) }, e.item_id ? 'Cambiar…' : 'Elegir carpeta…'),
            e.item_id && e.uso !== 'en_uso' ? h('button', { class: 'btn small ghost', type: 'button', title: 'Quitar el enlace (la carpeta no se toca)', onclick: async () => {
              if (!await confirmar({ titulo: 'Quitar enlace', texto: `«${e.titulo}» dejará de apuntar a ${e.ruta}. La carpeta de OneDrive no se toca.`, ok: 'Quitar enlace' })) return;
              try { await od.enlaceQuitar(e.clave); recargar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Quitar') : null))))))),
      nuevoHueco());
  }
  function nuevoHueco() {
    const modulo = h('select', { 'aria-label': 'Módulo' }, MODULOS.map((m) => h('option', { value: m }, m)));
    const titulo = h('input', { type: 'text', placeholder: 'Para qué (p. ej. Contratos de la franquicia)', 'aria-label': 'Para qué' });
    const desc = h('input', { type: 'text', placeholder: 'Nota (opcional)', 'aria-label': 'Nota' });
    return h('details', { class: 'small' }, h('summary', {}, '＋ Preparar una carpeta para otro módulo'),
      h('div', { class: 'filters' }, modulo, titulo, desc, h('button', { class: 'btn small', type: 'button', onclick: async () => {
        if (!titulo.value.trim()) { titulo.focus(); return; }
        try { await od.enlaceCrear({ modulo: modulo.value, titulo: titulo.value.trim(), descripcion: desc.value.trim() }); toast('Hueco preparado: enlázale una carpeta cuando quieras'); recargar(); } catch (ex) { toast(ex.message, 'error'); }
      } }, 'Preparar')));
  }
  async function recargar() { clear(caja, cargando()); try { pintar(await od.enlaces()); } catch (ex) { clear(caja, h('div', { class: 'banner error' }, ex.message)); } }
  recargar();
  return caja;
}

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
      const destinos = new Map(); // carpeta del centro dentro del trimestre (la que ya existe en OneDrive)
      for (const g of subibles) { const t = trimestreDeFecha(fechaGasto(g)); destinos.set(g.id, `${t}/${await carpetaGastosDe(t, centroDe(g))}`); }
      const carpetaDe = (g) => destinos.get(g.id);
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
    h('button', { class: 'btn small', type: 'button', onclick: async () => { try { await od.guardarCaducidad(fecha.value); toast('Guardado'); renderOneDrive(cont, ctx); } catch (ex) { toast(ex.message, 'error'); } } }, 'Guardar fecha')),
    est.conectado && ctx.esAdmin() ? carpetasEnlazadas(ctx) : null);
}
registrarSeccionConfig('onedrive', renderOneDrive);
