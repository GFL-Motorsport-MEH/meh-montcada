// Anexo de asistencia de Business: documento aparte con una portada y las hojas de firma FUNDAE subidas (PDF o imagen), en orden de nombre.
const PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm';
const A4 = [595.28, 841.89];
const limpio = (t) => String(t ?? '').replace(/[^\x20-\x7e\xa0-\xff]/g, '-');

export async function crearAnexo({ titulo, lineas, hojas, bajar }) {
  const { PDFDocument, StandardFonts } = await import(PDFLIB);
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica), negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const portada = doc.addPage(A4);
  portada.drawText(limpio(titulo), { x: 50, y: 770, size: 16, font: negrita });
  lineas.forEach((l, i) => portada.drawText(limpio(l), { x: 50, y: 735 - i * 20, size: 11, font: normal }));
  const orden = [...hojas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  for (const hoja of orden) {
    const blob = await bajar(hoja.ruta);
    const datos = await blob.arrayBuffer();
    if (/\.pdf$/i.test(hoja.nombre)) {
      const origen = await PDFDocument.load(datos, { ignoreEncryption: true });
      (await doc.copyPages(origen, origen.getPageIndices())).forEach((p) => doc.addPage(p));
    } else {
      const img = await (/\.png$/i.test(hoja.nombre) ? doc.embedPng(datos) : doc.embedJpg(datos));
      const e = Math.min((A4[0] - 40) / img.width, (A4[1] - 40) / img.height);
      doc.addPage(A4).drawImage(img, { x: (A4[0] - img.width * e) / 2, y: (A4[1] - img.height * e) / 2, width: img.width * e, height: img.height * e });
    }
  }
  return new Blob([await doc.save()], { type: 'application/pdf' });
}
