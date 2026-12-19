// Sustituto de tesseract.js para las pruebas: el «OCR» devuelve window.__ocrTextos[n] (una página por llamada) o window.__textoFactura
let n = 0;
export async function createWorker() {
  return { recognize: async () => { const l = window.__ocrTextos; const t = Array.isArray(l) && l.length ? l[n++ % l.length] : window.__textoFactura || ''; return { data: { text: t, confidence: 88 } }; }, terminate: async () => {} };
}
export default { createWorker };
