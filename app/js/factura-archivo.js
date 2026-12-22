// Subir y abrir los PDFs de facturas guardados en Storage.
import { h, toast } from './ui.js';
import { elegirCarpetaGastos, claveCentro, trimestreDeFecha } from './facturas-enviadas.js';
import { subirFactura } from './db.js';

export const esArchivoSubido = (link) => /^(storage|od):/.test(String(link || ''));

// ---- Carpeta de gastos del centro dentro del trimestre ----
// En cada «AAAA nT» hay una carpeta de gastos por centro («Gastos MIMAG Montcada», «Gastos MIMAG ALCANTARILLA»…) y, en trimestres antiguos, solo «Gastos MIMAG».
// La factura va a la carpeta de SU centro; «Gastos MIMAG» (la general) solo si el trimestre no tiene carpetas por centro o no se sabe el centro.
// sin conexión con OneDrive para listar el trimestre: los nombres de siempre
const carpetaPorDefecto = (nombreCentro) => (claveCentro(nombreCentro) === 'alcantarilla' ? 'Gastos MIMAG Alcantarilla' : 'Gastos MIMAG');
const cacheTrimestres = new Map();
async function carpetasDelTrimestre(trim) {
  const c = cacheTrimestres.get(trim);
  if (c && Date.now() - c.t < 120000) return c.p;
  const p = import('./onedrive.js').then((od) => od.carpetasTrimestre(trim)).catch(() => null);
  cacheTrimestres.set(trim, { t: Date.now(), p });
  if (!(await p)) cacheTrimestres.delete(trim);
  return p;
}
export async function carpetaGastosDe(trim, nombreCentro) {
  const lista = await carpetasDelTrimestre(trim);
  return lista ? elegirCarpetaGastos(lista, nombreCentro) : carpetaPorDefecto(nombreCentro);
}
// Carpeta de OneDrive para la factura de un gasto: «AAAA nT/<carpeta de gastos del centro>», por la fecha de la factura
export async function carpetaFacturaOD(g, nombreCentro = '') {
  const trim = trimestreDeFecha(g?.fecha_factura || g?.fecha_pago || new Date().toISOString().slice(0, 10));
  return `${trim}/${await carpetaGastosDe(trim, nombreCentro)}`;
}

// Abre la factura en el visor de la app (los enlaces externos, p. ej. de Google Drive, se abren en otra pestaña)
export async function abrirFactura(link) {
  if (/^https?:\/\//i.test(String(link || ''))) { window.open(link, '_blank', 'noopener'); return; }
  if (!esArchivoSubido(link)) { toast('Esta factura no tiene un enlace que se pueda abrir.', 'error'); return; }
  await (await import('./visor-factura.js')).verFactura(link, 'Factura');
}
export async function descargarFactura(link) {
  try { await (await import('./visor-factura.js')).descargarFacturaArchivo(link); }
  catch (ex) { toast('No se ha podido descargar la factura: ' + ex.message, 'error'); }
}

// Botón "Subir PDF": elige archivo, lo sube y llama a onSubido(link)
export function botonSubirFactura({ carpeta, destino, onSubido, etiqueta = 'Subir PDF', clase = 'btn small' }) {
  const input = h('input', { type: 'file', accept: 'application/pdf,image/*', hidden: true, 'aria-label': 'Archivo de la factura' });
  const btn = h('button', { type: 'button', class: clase, onclick: () => input.click() }, etiqueta);
  input.addEventListener('change', async () => {
    const file = input.files[0]; input.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { toast('El archivo pasa de 20 MB.', 'error'); return; }
    btn.disabled = true; if (etiqueta) btn.textContent = 'Subiendo…';
    try {
      // OneDrive es el almacén de las facturas (carpeta del trimestre y centro); sin conexión se guarda en la app
      const dest = await destino?.(), od = dest ? await import('./onedrive.js') : null;
      let link;
      if (dest && (await od.estado()).conectado) {
        // si ya la guardaste a mano en OneDrive, se enlaza ese archivo en vez de subir otra copia
        const hay = await od.buscarFacturaOD(file, dest.split('/')[0]).catch(() => null);
        link = hay ? 'od:' + hay.id : await od.subirFacturaOD(file, dest, file.name);
      } else link = await subirFactura(file, carpeta());
      await onSubido(link, file);
    }
    catch (ex) { toast('No se ha subido: ' + ex.message, 'error'); }
    finally { btn.disabled = false; if (etiqueta) btn.textContent = etiqueta; }
  });
  return h('span', { class: 'subir-factura' }, input, btn);
}

// Miniatura de la factura escaneada con enlace para abrirla (en la pestaña nueva se ve completa).
// Usa el archivo ya subido (link) o, si no se pudo subir, el archivo local.
export function bloqueFactura({ miniatura, file, link }) {
  if (!miniatura && !file && !link) return null;
  const abrir = () => {
    if (link) return abrirFactura(link);
    if (file) return import('./visor-factura.js').then((m) => m.verFactura(file, file.name));
  };
  const img = miniatura
    ? h('img', { src: miniatura, alt: 'Miniatura de la factura' })
    : h('span', { class: 'mini-ico' }, 'Sin vista previa');
  return h('div', { class: 'factura-mini' },
    h('button', { type: 'button', class: 'mini-img', title: 'Ver la factura', 'aria-label': 'Ver la factura', onclick: abrir }, img),
    h('div', { class: 'mini-info' },
      h('strong', {}, 'Factura escaneada'),
      file ? h('span', { class: 'muted small mini-nombre' }, file.name) : null,
      h('button', { type: 'button', class: 'btn small', onclick: abrir }, 'Abrir factura')));
}
