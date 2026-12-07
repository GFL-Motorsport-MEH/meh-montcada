// Escritor mínimo de PDF (solo texto, Courier, A4). Sirve para el listado de movimientos que va en el paquete de la gestoría.
// crearPdf(paginas): paginas = [[linea, linea, ...], ...] -> Uint8Array. Los caracteres fuera de Latin-1 salen como «?».
const LATIN1 = (t) => String(t).replace(/[^\x20-\xff]/g, '?');
const ESC = (t) => LATIN1(t).replace(/([\\()])/g, '\\$1');

export function crearPdf(paginas, { titulo = 'Extracto', tam = 8, interlineado = 10.5 } = {}) {
  const W = 595, H = 842, M = 40;
  const objs = []; // cada objeto: string
  const add = (s) => { objs.push(s); return objs.length; };
  const catalogo = add(''), padre = add(''), fuente = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'), negrita = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  (paginas.length ? paginas : [[]]).forEach((lineas, n) => {
    let y = H - M, cont = 'BT\n';
    for (const l of lineas) {
      const neg = typeof l === 'object' && l !== null;
      const texto = neg ? l.negrita : l;
      cont += `/${neg ? 'F2' : 'F1'} ${tam} Tf 1 0 0 1 ${M} ${y.toFixed(1)} Tm (${ESC(texto)}) Tj\n`;
      y -= interlineado;
    }
    cont += `/F1 7 Tf 1 0 0 1 ${M} 22 Tm (${ESC(`${titulo} - pagina ${n + 1} de ${paginas.length || 1}`)}) Tj\nET`;
    const bytes = { length: cont.length }; // Latin-1: 1 byte por carácter
    const c = add(`<< /Length ${bytes.length} >>\nstream\n${cont}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${padre} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${fuente} 0 R /F2 ${negrita} 0 R >> >> /Contents ${c} 0 R >>`));
  });
  objs[catalogo - 1] = `<< /Type /Catalog /Pages ${padre} 0 R >>`;
  objs[padre - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  // el contenido es Latin-1: se escribe byte a byte (no UTF-8)
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalogo} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const u = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) u[i] = out.charCodeAt(i) & 255;
  return u;
}
