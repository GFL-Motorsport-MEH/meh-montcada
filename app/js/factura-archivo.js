// Subir y abrir los PDFs de facturas guardados en Storage.
import { h, toast } from './ui.js';
import { subirFactura, urlFactura } from './db.js';

export const esArchivoSubido = (link) => /^(storage|od):/.test(String(link || ''));

// Carpeta de OneDrive para la factura de un gasto: «AAAA nT/Gastos MIMAG» (o «… Alcantarilla» según el centro), por la fecha de la factura
export function carpetaFacturaOD(g, nombreCentro = '') {
  const f = g?.fecha_factura || g?.fecha_pago || new Date().toISOString().slice(0, 10);
  return `${f.slice(0, 4)} ${Math.ceil(Number(f.slice(5, 7)) / 3)}T/${/alcantarilla/i.test(nombreCentro || '') ? 'Gastos MIMAG Alcantarilla' : 'Gastos MIMAG'}`;
}

// Abre la factura en otra pestaña (la ventana se abre antes de pedir el enlace firmado para que el navegador no la bloquee)
export async function abrirFactura(link) {
  const w = window.open('', '_blank');
  try {
    const url = await urlFactura(link);
    if (!url) { w?.close(); toast('Esta factura no tiene un enlace que se pueda abrir.', 'error'); return; }
    if (w) { w.opener = null; w.location.href = url; } else window.location.href = url;
  } catch (ex) { w?.close(); toast('No se ha podido abrir la factura: ' + ex.message, 'error'); }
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
      const dest = destino?.(), od = dest ? await import('./onedrive.js') : null;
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
    if (file) { const url = URL.createObjectURL(file); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 600000); }
  };
  const img = miniatura
    ? h('img', { src: miniatura, alt: 'Miniatura de la factura' })
    : h('span', { class: 'mini-ico' }, 'Sin vista previa');
  return h('div', { class: 'factura-mini' },
    h('button', { type: 'button', class: 'mini-img', title: 'Abrir la factura en otra pestaña', 'aria-label': 'Abrir la factura', onclick: abrir }, img),
    h('div', { class: 'mini-info' },
      h('strong', {}, 'Factura escaneada'),
      file ? h('span', { class: 'muted small mini-nombre' }, file.name) : null,
      h('button', { type: 'button', class: 'btn small', onclick: abrir }, 'Abrir factura')));
}
