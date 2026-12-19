// Sustituto de pdf-lib para las pruebas: cuenta las páginas añadidas (window.__pdfPaginas) y guarda un PDF mínimo
export const PDFDocument = {
  create: async () => { window.__pdfPaginas = 0; return { embedJpg: async () => ({ width: 100, height: 140 }), addPage: () => { window.__pdfPaginas++; return { drawImage() {} }; }, save: async () => new TextEncoder().encode('%PDF-1.4 fotos') }; },
  load: async () => ({ getPageCount: () => 1 }),
};
