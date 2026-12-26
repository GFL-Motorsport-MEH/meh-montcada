// Visor de documentos dentro de la app: PDF (pdf.js sobre canvas) o imagen, sin salir de la pantalla.
// REGLA DE LA APP: todo documento que se suba o se vea (facturas, nóminas, autorizaciones, DNI, fichas, informes…) se abre con
// verDocumento(origen, titulo) y no con window.open ni enlaces a pestañas nuevas. «origen» puede ser:
//   · un enlace guardado «storage:…» u «od:…» (facturas) · un File o Blob · { bucket, ruta } de Storage
//   · { url: async () => enlace, nombre } (p. ej. documentos de OneDrive) · { cargar: async () => Blob|ArrayBuffer|Uint8Array, nombre }
// Ver no descarga nada; descargar es un botón aparte («Descargar», aquí y en la ficha del documento).
import { h, toast } from './ui.js';
import { descargarArchivo } from './db.js';
import { nombreOriginalApp } from './facturas-enviadas.js';

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
let pdfjsLib = null;
async function cargarPdfjs() {
  if (pdfjsLib) return pdfjsLib;
  pdfjsLib = await import(PDFJS);
  try { // worker de módulo desde un blob (un Worker no se puede crear directamente desde otro dominio)
    const url = URL.createObjectURL(new Blob([`import "${PDFJS_WORKER}";`], { type: 'text/javascript' }));
    pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(url, { type: 'module' });
  } catch { pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; }
  return pdfjsLib;
}

const tipoDe = (u8) => (String.fromCharCode(...u8.subarray(0, 4)) === '%PDF' ? 'pdf' : u8[0] === 0x89 && u8[1] === 0x50 ? 'png' : u8[0] === 0xff && u8[1] === 0xd8 ? 'jpeg' : 'otro');

// Bytes de una factura guardada en la app («storage:…») o en OneDrive («od:…»): { datos: Uint8Array, nombre }
export async function bytesFactura(link) {
  if (String(link).startsWith('storage:')) {
    const blob = await descargarArchivo('facturas', link.slice(8));
    return { datos: new Uint8Array(await blob.arrayBuffer()), nombre: nombreOriginalApp(link) || 'factura.pdf' };
  }
  if (String(link).startsWith('od:')) {
    const r = await (await import('./onedrive.js')).descargarFactura(link);
    return { datos: new Uint8Array(r.datos), nombre: r.nombre || 'factura.pdf' };
  }
  throw new Error('Esta factura no está guardada en la app ni en OneDrive.');
}

// Bytes de cualquier origen admitido por el visor: { datos: Uint8Array, nombre }
export async function bytesDe(origen, nombreDefecto = 'documento.pdf') {
  if (typeof origen === 'string') return bytesFactura(origen);
  if (origen instanceof Blob) return { datos: new Uint8Array(await origen.arrayBuffer()), nombre: origen.name || nombreDefecto };
  const aU8 = async (x) => (x instanceof Uint8Array ? x : new Uint8Array(x instanceof Blob ? await x.arrayBuffer() : x));
  if (origen?.bucket) {
    const blob = await descargarArchivo(origen.bucket, origen.ruta);
    return { datos: await aU8(blob), nombre: origen.nombre || String(origen.ruta).split('/').pop().replace(/^\d{10,}-/, '') || nombreDefecto };
  }
  if (origen?.cargar) return { datos: await aU8(await origen.cargar()), nombre: origen.nombre || nombreDefecto };
  if (origen?.url) { // el enlace puede ser de otro dominio (OneDrive): si no se puede leer desde aquí, se abre en otra pestaña
    const url = await origen.url();
    let r; try { r = await fetch(url); } catch { r = null; }
    if (!r?.ok) { window.open(url, '_blank', 'noopener'); const e = new Error('abierto en otra pestaña'); e.fuera = true; throw e; }
    return { datos: new Uint8Array(await r.arrayBuffer()), nombre: origen.nombre || nombreDefecto };
  }
  throw new Error('Este documento no tiene un archivo que se pueda abrir.');
}

// Descarga la factura al ordenador (botón «Descargar factura» del visor y de la ficha del gasto)
export async function descargarFacturaArchivo(link) {
  const { datos, nombre } = await bytesFactura(link);
  const tipo = tipoDe(datos);
  const blob = new Blob([datos], { type: tipo === 'pdf' ? 'application/pdf' : tipo === 'png' ? 'image/png' : tipo === 'jpeg' ? 'image/jpeg' : 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: nombre }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// origen: enlace guardado («storage:…», «od:…»), File o Blob
export async function verFactura(origen, titulo = 'Factura', { etiqueta = 'Descargar factura', que = 'la factura' } = {}) {
  const cuerpo = h('div', { class: 'visor-cuerpo', tabindex: '0' }, h('p', { class: 'muted visor-estado' }, `Cargando ${que}…`));
  const lblZoom = h('span', { class: 'visor-zoom muted small', 'aria-live': 'polite' }, '');
  let zoom = 1, pdf = null, imagen = null, cerrado = false;
  const cerrar = () => { cerrado = true; window.removeEventListener('keydown', onKey, true); try { pdf?.destroy(); } catch { /* ya cerrado */ } overlay.remove(); };
  const ajustar = (z) => { zoom = Math.min(4, Math.max(0.4, z)); lblZoom.textContent = `${Math.round(zoom * 100)} %`; pintar(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); cerrar(); }
    else if (e.key === '+' || e.key === '=') ajustar(zoom + 0.2);
    else if (e.key === '-') ajustar(zoom - 0.2);
  };
  async function descargar() {
    try {
      if (typeof origen === 'string') await descargarFacturaArchivo(origen);
      else {
        const { datos, nombre } = await bytesDe(origen, titulo);
        const url = URL.createObjectURL(new Blob([datos], { type: tipoDe(datos) === 'pdf' ? 'application/pdf' : 'application/octet-stream' }));
        const a = h('a', { href: url, download: nombre }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (ex) { if (!ex.fuera) toast(`No se ha podido descargar ${que}: ` + ex.message, 'error'); }
  }
  const barra = h('div', { class: 'visor-barra' },
    h('strong', { class: 'visor-titulo' }, titulo),
    h('span', { class: 'visor-acciones' },
      h('button', { type: 'button', class: 'btn small', 'aria-label': 'Reducir', onclick: () => ajustar(zoom - 0.2) }, '−'), lblZoom,
      h('button', { type: 'button', class: 'btn small', 'aria-label': 'Ampliar', onclick: () => ajustar(zoom + 0.2) }, '+'),
      h('button', { type: 'button', class: 'btn small', onclick: () => ajustar(1) }, 'Ajustar'),
      h('button', { type: 'button', class: 'btn small', title: `Guardar una copia de ${que} en este ordenador`, onclick: descargar }, etiqueta),
      h('button', { type: 'button', class: 'btn small', onclick: cerrar }, 'Cerrar')));
  const overlay = h('div', { class: 'overlay modal-center visor-overlay', onmousedown: (e) => { if (e.target === overlay) cerrar(); } },
    h('div', { class: 'visor', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo }, barra, cuerpo));
  window.addEventListener('keydown', onKey, true); // en captura: Escape cierra solo el visor y no la ficha que haya debajo
  document.body.append(overlay);

  let pintando = 0;
  async function pintar() {
    if (cerrado) return;
    if (imagen) { imagen.style.width = `${Math.round(zoom * 100)}%`; return; }
    if (!pdf) return;
    const n = ++pintando;
    const ancho = Math.max(280, cuerpo.clientWidth - 24);
    const paginas = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      if (n !== pintando || cerrado) return;
      const v1 = page.getViewport({ scale: 1 });
      const escala = (ancho / v1.width) * zoom, dpr = window.devicePixelRatio || 1;
      const vp = page.getViewport({ scale: escala * dpr });
      const canvas = h('canvas', { class: 'visor-pagina', 'aria-label': `Página ${p} de ${pdf.numPages}` });
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      canvas.style.width = `${Math.floor(vp.width / dpr)}px`;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      paginas.push(canvas);
      if (n === pintando && p === 1) cuerpo.replaceChildren(canvas); // la primera página sale enseguida
    }
    if (n === pintando && !cerrado) cuerpo.replaceChildren(...paginas);
  }

  try {
    const { datos } = await bytesDe(origen, titulo);
    if (cerrado) return;
    const tipo = tipoDe(datos);
    if (tipo === 'pdf') {
      pdf = await (await cargarPdfjs()).getDocument({ data: datos }).promise;
      if (cerrado) { pdf.destroy?.(); return; }
      ajustar(1);
    } else if (tipo === 'png' || tipo === 'jpeg') {
      const url = URL.createObjectURL(new Blob([datos], { type: `image/${tipo}` }));
      imagen = h('img', { class: 'visor-imagen', src: url, alt: titulo, draggable: 'false' });
      cuerpo.replaceChildren(imagen); ajustar(1);
    } else throw new Error('Este tipo de archivo no se puede ver aquí.');
    cuerpo.focus({ preventScroll: true });
  } catch (ex) { if (!cerrado) { cerrar(); if (!ex.fuera) toast(`No se ha podido abrir ${que}: ` + ex.message, 'error'); } }
}

// Visor para cualquier documento (nóminas, autorizaciones, DNI, fichas, informes, extractos…)
export const verDocumento = (origen, titulo = 'Documento') => verFactura(origen, titulo, { etiqueta: 'Descargar', que: 'el documento' });

// Al elegir un archivo para subir, añade junto al campo un botón «👁 Ver» para revisarlo en el visor antes de guardar.
// Uso: const archivo = vistaPrevia(h('input', { type: 'file', accept: 'application/pdf,image/*' }));  (devuelve el mismo input)
export function vistaPrevia(input, titulo = 'Documento') {
  let btn = null;
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    if (!f) { btn?.remove(); btn = null; return; }
    if (!btn) { btn = h('button', { type: 'button', class: 'btn small ghost vista-previa', title: 'Ver el archivo elegido antes de guardarlo' }, '👁 Ver'); input.after(btn); }
    btn.onclick = () => verDocumento(input.files[0], titulo === 'Documento' ? f.name : titulo);
  });
  return input;
}
