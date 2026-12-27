// Imprimir varios documentos juntos (p. ej. la autorización y el DNI de un alumno, o todos los de Recogidas) en un solo PDF.
// Cada documento: { origen, titulo } con el mismo «origen» que verDocumento (Storage, OneDrive, File…). Los PDF se copian tal cual;
// las imágenes van a una página A4 con el título arriba. Luego se abre el diálogo de imprimir del navegador.
import { toast } from './ui.js';
import { bytesDe } from './visor-factura.js';

const PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm';
const A4 = [595.28, 841.89];

const esPdf = (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
const esPng = (b) => b[0] === 0x89 && b[1] === 0x50;
const esJpg = (b) => b[0] === 0xff && b[1] === 0xd8;

// cualquier otra imagen (webp, gif, heic que el navegador sepa leer…) se pasa a PNG con un canvas
async function aPng(datos) {
  const bmp = await createImageBitmap(new Blob([datos]));
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  return new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/png'))).arrayBuffer());
}

export async function unirDocumentos(docs) {
  const { PDFDocument, StandardFonts, rgb } = await import(PDFLIB);
  const pdf = await PDFDocument.create();
  const fuente = await pdf.embedFont(StandardFonts.Helvetica);
  const fallos = [];
  for (const d of docs) {
    try {
      const { datos } = await bytesDe(d.origen);
      if (esPdf(datos)) {
        const src = await PDFDocument.load(datos, { ignoreEncryption: true });
        (await pdf.copyPages(src, src.getPageIndices())).forEach((p) => pdf.addPage(p));
        continue;
      }
      const img = esJpg(datos) ? await pdf.embedJpg(datos) : await pdf.embedPng(esPng(datos) ? datos : await aPng(datos));
      const horizontal = img.width > img.height * 1.15;
      const [W, H] = horizontal ? [A4[1], A4[0]] : A4;
      const pag = pdf.addPage([W, H]);
      const m = 28; const cab = 22;
      // Helvetica no tiene todos los caracteres: lo que no sepa escribir se quita
      const titulo = String(d.titulo || '').normalize('NFC').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '');
      if (titulo) pag.drawText(titulo, { x: m, y: H - m - 10, size: 11, font: fuente, color: rgb(0.2, 0.2, 0.2) });
      const esc = Math.min((W - 2 * m) / img.width, (H - 2 * m - cab) / img.height, 1.5);
      const w = img.width * esc; const hh = img.height * esc;
      pag.drawImage(img, { x: (W - w) / 2, y: m + (H - 2 * m - cab - hh) / 2, width: w, height: hh });
    } catch (ex) {
      if (ex?.fuera) continue; // se abrió en otra pestaña (OneDrive que el navegador no deja leer)
      fallos.push(`${d.titulo}: ${ex.message}`);
    }
  }
  return { pdf, paginas: pdf.getPageCount(), fallos };
}

// une e imprime; devuelve el número de páginas
export async function imprimirDocumentos(docs, { nombre = 'documentos.pdf' } = {}) {
  if (!docs.length) { toast('No hay documentos que imprimir.', 'error'); return 0; }
  toast(`Preparando ${docs.length} documento${docs.length > 1 ? 's' : ''} para imprimir…`);
  const { pdf, paginas, fallos } = await unirDocumentos(docs);
  if (fallos.length) toast(`No se han podido añadir ${fallos.length}: ${fallos.slice(0, 3).join(' · ')}`, 'error');
  if (!paginas) return 0;
  const blob = new Blob([await pdf.save()], { type: 'application/pdf' });
  window.__ultimoPdfImpreso = { paginas, nombre }; // para los tests
  const url = URL.createObjectURL(blob);
  const marco = document.createElement('iframe');
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  marco.src = url;
  marco.onload = () => {
    try { marco.contentWindow.focus(); marco.contentWindow.print(); } catch {
      // si el navegador no deja imprimir desde el marco, se abre el PDF unido en el visor (con «Descargar»)
      import('./visor-factura.js').then((m) => m.verDocumento(new File([blob], nombre, { type: 'application/pdf' }), nombre.replace(/\.pdf$/, '')));
    }
    setTimeout(() => { marco.remove(); URL.revokeObjectURL(url); }, 120000);
  };
  document.body.append(marco);
  return paginas;
}
