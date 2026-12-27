// Sustituto de pdf-lib para «imprimir documentos juntos»: cuenta las páginas del PDF unido (window.__pdfUnido)
const pagina = () => ({ drawText() {}, drawImage() {} });
const doc = () => { const d = { n: 0, embedFont: async () => ({}), embedJpg: async () => ({ width: 100, height: 140 }), embedPng: async () => ({ width: 100, height: 140 }),
  addPage: () => { d.n++; window.__pdfUnido = d.n; return pagina(); }, copyPages: async (src) => src.getPageIndices().map(() => pagina()), getPageCount: () => d.n,
  getPageIndices: () => [0], save: async () => new Uint8Array([37, 80, 68, 70]) }; return d; };
export const PDFDocument = { create: async () => { window.__pdfUnido = 0; return doc(); }, load: async () => ({ getPageIndices: () => [0], getPageCount: () => 1 }) };
export const StandardFonts = { Helvetica: 'Helvetica' };
export const rgb = () => ({});
