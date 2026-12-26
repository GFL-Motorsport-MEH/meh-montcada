// Escáner de facturas: lee un PDF o una foto, saca proveedor, NIF, fecha, nº e importe, y propone el gasto
// completando la clasificación con la del último gasto de ese proveedor. Todo se hace en el navegador.
import { h, clear, toast, fmtEUR2, fmtFecha, mesDeFecha, MESES, hoyISO, normalizar, num, tituloCategoria, capitalizar, importeEscrito } from '../ui.js';
import { cursoContable, mesContable } from '../gastos-ops.js';
import * as od from '../onedrive.js';
import { carpetaGastosDe } from '../factura-archivo.js';
import { trimestreDeFecha } from '../facturas-enviadas.js';
import { subirFactura, escanerProveedores, escanerEmpresas, escanerSugerencia, escanerDuplicado, gastosDeEmpresaMes, getPlantillas } from '../db.js';
import { analizarFactura, rutaSugerida, idPedido, tipoAbono, mejorNombre } from '../escaner-parse.js';
import { esNomina, analizarNomina } from '../escaner-nomina.js';
import { segmentar } from '../escaner-docs.js';
import { comboEmpresa } from '../combo-empresa.js';
import { cursoDeFecha, nombreNomina, elegirPersona } from '../nomina-archivo.js';
import { supabase } from '../db.js';
import * as trab from '../trabajadores/api.js';

// Renombrado al formato estándar «AAMMDD - Empresa - Nº - Concepto»: preparado pero DESACTIVADO por ahora (20-nov-2026).
// Con false se sigue subiendo con el nombre original del archivo y el botón «Renombrar» no hace nada.
// Se activa poniéndolo en true cuando la conexión con OneDrive pueda renombrar de verdad.
const RENOMBRAR_ACTIVO = true; // el archivo de OneDrive se renombra a «AAMMDD - Empresa - Nº - Concepto» (se puede cambiar el nombre propuesto antes de crear el gasto)

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
const PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm';
const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';
// el titular de las facturas (no es el proveedor): NIF de MIMAG y nombres con los que aparece
export const PROPIOS = ['B22652960', 'MIMAG ENGLISH', 'MY ENGLISH HOUSE MONTCADA', 'MONTCADA - MEH', 'Maria Gomez Peñafiel'];

let pdfjsLib = null;
async function cargarPdfjs() {
  if (pdfjsLib) return pdfjsLib;
  pdfjsLib = await import(PDFJS);
  try {
    // worker de módulo desde un blob (un Worker no se puede crear directamente desde otro dominio)
    const url = URL.createObjectURL(new Blob([`import "${PDFJS_WORKER}";`], { type: 'text/javascript' }));
    pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(url, { type: 'module' });
  } catch { pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; }
  return pdfjsLib;
}

// Texto de cada página de un PDF digital, reconstruyendo las líneas por la posición vertical de cada trozo
async function textosPdf(pdf, maxPaginas = 3) {
  const paginas = [];
  for (let p = 1; p <= Math.min(pdf.numPages, maxPaginas); p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const filas = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      let f = filas.find((r) => Math.abs(r.y - y) < Math.max(2, (it.height || 8) * 0.45));
      if (!f) { f = { y, trozos: [] }; filas.push(f); }
      f.trozos.push({ x, fin: it.width ? x + it.width : null, s: it.str, letra: it.width && it.str.length ? it.width / it.str.length : null });
    }
    filas.sort((a, b) => b.y - a.y);
    // columnas: si entre dos trozos hay un hueco grande (más de 3 letras), se separan con tabulador para poder leer tablas
    const unir = (ts) => ts.map((t, i) => { if (!i) return t.s; const a = ts[i - 1]; const hueco = a.fin != null && a.letra ? (t.x - a.fin) / a.letra : 0; return (hueco > 3 ? '\t' : ' ') + t.s; }).join('');
    paginas.push(filas.map((f) => unir(f.trozos.sort((a, b) => a.x - b.x))).join('\n'));
  }
  return paginas;
}
const textoPdf = async (pdf, maxPaginas = 3) => (await textosPdf(pdf, maxPaginas)).join('\n');

// Un PDF nuevo solo con las páginas indicadas (0, 1, …); si no se puede, devuelve el original
async function recortarPdf(file, paginas, nombre) {
  try {
    const { PDFDocument } = await import(PDFLIB);
    const origen = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    const nuevo = await PDFDocument.create();
    (await nuevo.copyPages(origen, paginas)).forEach((p) => nuevo.addPage(p));
    return new File([await nuevo.save()], nombre, { type: 'application/pdf' });
  } catch { return file; }
}

// Varias fotos (páginas de una misma factura hechas con la cámara) en un solo PDF, una página por foto
async function fotosAPdf(canvases, nombre) {
  const { PDFDocument } = await import(PDFLIB);
  const doc = await PDFDocument.create();
  for (const c of canvases) {
    const k = Math.min(1, 2000 / Math.max(c.width, c.height)); const r = document.createElement('canvas');
    r.width = Math.round(c.width * k); r.height = Math.round(c.height * k);
    const x = r.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, r.width, r.height); x.drawImage(c, 0, 0, r.width, r.height);
    const jpg = await new Promise((ok) => r.toBlob(ok, 'image/jpeg', 0.82));
    const img = await doc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
    doc.addPage([img.width, img.height]).drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  }
  return new File([await doc.save()], nombre, { type: 'application/pdf' });
}

async function canvasDePdf(pdf, escala = 2, pagina = 1) {
  const page = await pdf.getPage(pagina);
  const vp = page.getViewport({ scale: escala });
  const c = document.createElement('canvas');
  c.width = vp.width; c.height = vp.height;
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  return c;
}
async function canvasDeImagen(file) {
  const bmp = await createImageBitmap(file);
  const max = 2400, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
function rotar(c, grados) {
  const r = document.createElement('canvas');
  const giro = grados % 180 !== 0;
  r.width = giro ? c.height : c.width; r.height = giro ? c.width : c.height;
  const x = r.getContext('2d');
  x.translate(r.width / 2, r.height / 2); x.rotate((grados * Math.PI) / 180); x.drawImage(c, -c.width / 2, -c.height / 2);
  return r;
}

// OCR (Tesseract, en español). Si la confianza es baja prueba la página girada (fotos o escaneos del revés).
async function ocr(canvas, progreso) {
  const T = await import(TESSERACT);
  const createWorker = T.createWorker || T.default?.createWorker;
  const worker = await createWorker('spa', 1, { logger: (m) => { if (m.status === 'recognizing text') progreso(Math.round(m.progress * 100)); } });
  try {
    let mejor = null;
    for (const g of [0, 180, 90, 270]) {
      const { data } = await worker.recognize(g ? rotar(canvas, g) : canvas);
      if (!mejor || data.confidence > mejor.confidence) mejor = { text: data.text, confidence: data.confidence };
      if (data.confidence >= 70) break;
    }
    return mejor;
  } finally { await worker.terminate(); }
}

const leerImporte = importeEscrito; // «,» y «.» valen igual como decimal
// miniatura ligera (JPEG) de la primera página, para enseñarla en el paso siguiente
function miniaturaDe(canvas, ancho = 420) {
  if (!canvas) return null;
  try {
    const k = Math.min(1, ancho / canvas.width), c = document.createElement('canvas');
    c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(canvas, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  } catch { return null; }
}

const CONF = { alta: ['ok', 'Seguro'], media: ['warn', 'Revisar'], baja: ['bad', 'Dudoso'] };

// Monta el escáner dentro de un contenedor. Al terminar llama a onDatos(datos, info) con el gasto propuesto
// (los datos leídos + la clasificación del último gasto del proveedor) y el archivo ya subido.
// Pago y mes de contabilización: «Pagado» sí/no, fecha de pago y mes en el que cuenta el gasto (por defecto, el de la fecha de pago
// o, si no hay, el de la fecha de la factura; si se cambia a mano deja de seguirlas).
// catNombre (opcional): nombre de la categoría elegida, para llevar el Welcome Pack de julio/agosto a septiembre
function bloquePago(iFecha, pagadoIni = false, catNombre = () => '') {
  let mesTocado = false;
  const sPagado = h('select', { 'aria-label': 'Pagado' }, h('option', { value: 'False', selected: !pagadoIni }, 'No, pendiente de pago'), h('option', { value: 'True', selected: pagadoIni }, 'Sí, ya está pagado'));
  const iPago = h('input', { type: 'date', 'aria-label': 'Fecha de pago', disabled: !pagadoIni });
  const sMes = h('select', { 'aria-label': 'Mes en que se contabiliza', onchange: () => { mesTocado = true; } }, MESES.map((m) => h('option', { value: m }, capitalizar(m))));
  const auto = () => { if (!mesTocado) sMes.value = mesContable(iPago.value || iFecha.value, catNombre()) || sMes.value; };
  sPagado.addEventListener('change', () => { const on = sPagado.value === 'True'; iPago.disabled = !on; if (on && !iPago.value) iPago.value = hoyISO(); if (!on) iPago.value = ''; auto(); });
  iPago.addEventListener('change', auto); iFecha.addEventListener('change', auto); iFecha.addEventListener('input', auto);
  auto();
  const fila = h('tr', {}, h('th', { scope: 'row' }, 'Pago y mes'), h('td', { colspan: 2 }, h('div', { class: 'escaner-tipopago' },
    h('label', { class: 'small muted' }, 'Pagado', sPagado), h('label', { class: 'small muted' }, 'Fecha de pago', iPago), h('label', { class: 'small muted' }, 'Mes contable', sMes))));
  return { fila, sPagado, iPago, sMes, auto, pago: () => sPagado.value === 'True', fechaPago: () => (sPagado.value === 'True' ? iPago.value || null : null), mes: () => sMes.value };
}

export function montarEscaner(cuerpo, ctx, { onDatos, onVarios = null, onCerrar = () => {}, textoBoton = 'Crear el gasto' }) {
  const { state } = ctx;
  let cerrado = false;
  let cola = null; // PDF con varios documentos: { docs, idx, acum, file, pdf }
  let lote = null; // varios archivos elegidos a la vez: { files, idx, acum }; se revisan uno a uno y se guardan todos al terminar
  // proveedores conocidos (de la BD, sin necesidad de ver los gastos)
  let conocidas = [];
  let listado = [];
  // además de los nombres de los gastos, las empresas del listado: el texto de la factura suele llevar la razón social
  // y el gasto se guarda con el nombre comercial (canon)
  const cargaConocidas = Promise.all([escanerProveedores().catch(() => []), escanerEmpresas().catch(() => [])]).then(([gs, es]) => {
    const vistos = new Set(), out = [];
    const add = (nombre, nif, canon) => { const k = `${normalizar(nombre)}|${normalizar(canon || '')}`; if (nombre && !vistos.has(k)) { vistos.add(k); out.push({ nombre, nif, canon }); } };
    for (const e of es) { add(e.nombre_comercial, e.cif); if (e.razon_social && normalizar(e.razon_social) !== normalizar(e.nombre_comercial)) add(e.razon_social, e.cif, e.nombre_comercial); }
    for (const x of gs) if (!es.some((e) => normalizar(e.nombre_comercial) === normalizar(x.nombre))) add(x.nombre, x.nif);
    conocidas = out;
    // listado para el desplegable del proveedor: empresas (nombre comercial) y los demás nombres usados en gastos
    listado = [...es.map((e) => ({ nombre_comercial: e.nombre_comercial, razon_social: e.razon_social, cif: e.cif })),
      ...gs.filter((x) => !es.some((e) => normalizar(e.nombre_comercial) === normalizar(x.nombre))).map((x) => ({ nombre_comercial: x.nombre, razon_social: null, cif: x.nif }))]
      .filter((e) => e.nombre_comercial).map((e) => ({ ...e, _k: normalizar(`${e.nombre_comercial} ${e.razon_social || ''} ${e.cif || ''}`) }));
  });

  function inicio() {
    cola = null; lote = null;
    const inputArchivo = h('input', { type: 'file', accept: 'application/pdf,image/*', multiple: !!onVarios, hidden: true, 'aria-label': 'Archivos de las facturas', onchange: () => procesarArchivos([...inputArchivo.files]) });
    const inputFoto = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, 'aria-label': 'Foto de la factura', onchange: () => { const f = inputFoto.files[0]; inputFoto.value = ''; if (f) paginasFoto([f]); } });
    const zona = h('div', { class: 'zona-escaner', tabindex: '0', role: 'button', 'aria-label': 'Elegir o arrastrar las facturas', onclick: () => inputArchivo.click(),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputArchivo.click(); } },
      ondragover: (e) => { e.preventDefault(); zona.classList.add('encima'); }, ondragleave: () => zona.classList.remove('encima'),
      ondrop: (e) => { e.preventDefault(); zona.classList.remove('encima'); procesarArchivos([...e.dataTransfer.files]); } },
    h('strong', {}, onVarios ? 'Arrastra aquí las facturas o tickets (PDF o foto)' : 'Arrastra aquí la factura o el ticket (PDF o foto)'), h('span', { class: 'muted small' }, onVarios ? 'o haz clic para elegirlas: puedes escoger varios archivos a la vez y se revisan uno a uno. Se leen el proveedor, el NIF, la fecha, el número y el importe.' : 'o haz clic para elegirla. Se leen el proveedor, el NIF, la fecha, el número y el importe.'));
    clear(cuerpo, zona, h('div', { class: 'escaner-acciones' }, inputArchivo, inputFoto,
      h('button', { class: 'btn', type: 'button', onclick: () => inputArchivo.click() }, 'Elegir archivo'),
      h('button', { class: 'btn solo-movil primary', type: 'button', onclick: () => inputFoto.click() }, 'Hacer foto')));
  }

  // Fotos con la cámara del móvil: se pueden hacer varias (una por página de la misma factura) antes de leerla.
  // Con una sola foto se lee como siempre; con varias se juntan en un PDF (una página por foto) y se lee el texto de todas.
  function paginasFoto(fotos) {
    const camara = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, 'aria-label': 'Foto de otra página',
      onchange: () => { const f = camara.files[0]; camara.value = ''; if (f) paginasFoto([...fotos, f]); } });
    const urls = fotos.map((f) => URL.createObjectURL(f));
    const quitar = (i) => { urls.forEach((u) => URL.revokeObjectURL(u)); const r = fotos.filter((_, j) => j !== i); r.length ? paginasFoto(r) : inicio(); };
    clear(cuerpo, h('div', { class: 'escaner-paginas' },
      h('strong', {}, fotos.length === 1 ? '1 página' : `${fotos.length} páginas`),
      h('span', { class: 'muted small' }, ' · si la factura tiene más páginas, haz una foto de cada una'),
      h('div', { class: 'escaner-pags' }, fotos.map((f, i) => h('figure', { class: 'escaner-pag' }, h('img', { src: urls[i], alt: `Página ${i + 1}` }),
        h('figcaption', {}, `Pág. ${i + 1}`, h('button', { class: 'ac-x', type: 'button', title: 'Quitar esta página', 'aria-label': `Quitar la página ${i + 1}`, onclick: () => quitar(i) }, '✕'))))),
      h('div', { class: 'escaner-acciones' }, camara,
        h('button', { class: 'btn', type: 'button', onclick: () => camara.click() }, '📷 Añadir otra página'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => { urls.forEach((u) => URL.revokeObjectURL(u)); procesarFotos(fotos); } }, fotos.length === 1 ? 'Leer la factura' : `Leer la factura (${fotos.length} páginas)`),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { urls.forEach((u) => URL.revokeObjectURL(u)); inicio(); } }, 'Cancelar'))));
  }
  async function procesarFotos(fotos) {
    if (fotos.length === 1) return procesar(fotos[0]);
    const estado = h('div', { class: 'escaner-estado' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', {}, 'Leyendo las fotos…'));
    const ponEstado = (t) => { estado.lastChild.textContent = t; };
    clear(cuerpo, estado);
    try {
      const canvases = []; const textos = []; const confs = [];
      for (const [i, f] of fotos.entries()) {
        const c = await canvasDeImagen(f); canvases.push(c);
        const r = await ocr(c, (p) => ponEstado(`Página ${i + 1} de ${fotos.length}: reconociendo el texto (OCR) ${p}%…`));
        textos.push(r.text); confs.push(r.confidence);
        if (cerrado) return;
      }
      ponEstado('Juntando las páginas en un PDF…');
      const nombre = `Factura ${hoyISO().slice(2).replace(/-/g, '')} (${fotos.length} págs).pdf`;
      const pdf = await fotosAPdf(canvases, nombre);
      await cargaConocidas;
      if (cerrado) return;
      await mostrar(pdf, textos.join('\n'), canvases[0], 'ocr', Math.min(...confs));
    } catch (ex) {
      if (cerrado) return;
      clear(cuerpo, h('div', { class: 'banner error' }, 'No se han podido leer las fotos: ', ex.message),
        h('div', { class: 'escaner-acciones' }, h('button', { class: 'btn', onclick: () => paginasFoto(fotos) }, 'Volver a las fotos'), h('button', { class: 'btn', onclick: inicio }, 'Empezar de nuevo')));
    }
  }

  // varios archivos a la vez: se leen y se revisan de uno en uno, y los gastos se guardan todos al terminar
  function procesarArchivos(files) {
    files = files.filter(Boolean);
    if (!files.length) return;
    if (files.length === 1 || !onVarios) return procesar(files[0]);
    lote = { files, idx: 0, acum: [] };
    return procesar(files[0]);
  }
  function siguienteArchivo() {
    lote.idx++;
    if (lote.idx < lote.files.length) return procesar(lote.files[lote.idx]);
    const todo = lote.acum; lote = null;
    if (todo.length) onVarios(todo, { file: null, link: null }); else { toast('No se ha creado ningún gasto.'); inicio(); }
  }
  async function procesar(file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { toast(`${file.name || 'El archivo'} pasa de 20 MB.`, 'error'); if (lote) siguienteArchivo(); return; }
    const estado = h('div', { class: 'escaner-estado' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', {}, 'Leyendo el archivo…'));
    const ponEstado = (t) => { estado.lastChild.textContent = t; };
    clear(cuerpo, estado);
    let texto = '', canvas = null, origen = 'pdf', confOcr = null;
    try {
      if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) {
        const lib = await cargarPdfjs();
        const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
        texto = await textoPdf(pdf);
        // varios documentos en un mismo PDF (nóminas de toda la plantilla, facturas seguidas): se revisan uno a uno
        if (onVarios && pdf.numPages > 1 && texto.replace(/\s/g, '').length >= 60) {
          ponEstado(`Leyendo las ${pdf.numPages} páginas…`);
          const docs = segmentar(await textosPdf(pdf, 80), { analizarFactura, propios: PROPIOS });
          if (docs.length > 1) { await cargaConocidas; if (cerrado) return; cola = { docs, idx: 0, acum: [], file, pdf }; return mostrarDoc(); }
        }
        canvas = await canvasDePdf(pdf, texto.replace(/\s/g, '').length < 60 ? 2.2 : 1.2);
        if (texto.replace(/\s/g, '').length < 60) {
          origen = 'ocr'; ponEstado('PDF escaneado: reconociendo el texto (OCR)…');
          const r = await ocr(canvas, (p) => ponEstado(`PDF escaneado: reconociendo el texto (OCR) ${p}%…`));
          texto = r.text; confOcr = r.confidence;
        }
      } else if (/^image\//.test(file.type)) {
        origen = 'ocr';
        canvas = await canvasDeImagen(file);
        ponEstado('Reconociendo el texto de la foto (OCR)…');
        const r = await ocr(canvas, (p) => ponEstado(`Reconociendo el texto de la foto (OCR) ${p}%…`));
        texto = r.text; confOcr = r.confidence;
      } else throw new Error('Formato no admitido: usa un PDF o una imagen.');
      await cargaConocidas;
    } catch (ex) {
      if (cerrado) return;
      clear(cuerpo, h('div', { class: 'banner error' }, 'No se ha podido leer la factura: ', ex.message),
        lote ? h('div', { class: 'escaner-acciones' }, h('strong', {}, `${file.name}`), h('button', { class: 'btn', onclick: () => siguienteArchivo() }, lote.idx + 1 >= lote.files.length ? 'Saltar este y terminar' : 'Saltar este archivo'))
          : h('div', { class: 'escaner-acciones' }, h('button', { class: 'btn', onclick: inicio }, 'Probar con otro archivo'),
          h('button', { class: 'btn', onclick: () => onDatos({}, { file, link: null }) }, 'Rellenar a mano')));
      return;
    }
    if (cerrado) return;
    await mostrar(file, texto, canvas, origen, confOcr);
    if (cerrado || !lote || cola) return;
    const ultimo = lote.idx + 1 >= lote.files.length;
    cuerpo.prepend(h('div', { class: 'banner' }, h('strong', {}, `Archivo ${lote.idx + 1} de ${lote.files.length}`), ` (${file.name}). `,
      lote.acum.length ? `Llevas ${lote.acum.length} ${lote.acum.length === 1 ? 'gasto preparado' : 'gastos preparados'}; se guardan todos al terminar. ` : 'Los gastos se guardan todos al terminar. ',
      h('button', { class: 'link-btn', type: 'button', onclick: () => siguienteArchivo() }, ultimo ? 'Saltar este y terminar' : 'Saltar este archivo')));
  }

  // ---------- PDF con varios documentos ----------
  async function mostrarDoc() {
    const d = cola.docs[cola.idx];
    clear(cuerpo, h('div', { class: 'escaner-estado' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', {}, `Preparando el documento ${cola.idx + 1} de ${cola.docs.length}…`)));
    const base = cola.file.name.replace(/\.pdf$/i, '');
    const canvas = await canvasDePdf(cola.pdf, 1.2, d.paginas[0] + 1);
    const parte = await recortarPdf(cola.file, d.paginas, `${base} - ${d.paginas.length > 1 ? `págs ${d.paginas[0] + 1}-${d.paginas[d.paginas.length - 1] + 1}` : `pág ${d.paginas[0] + 1}`}.pdf`);
    if (cerrado || !cola) return;
    await mostrar(parte, d.texto, canvas, 'pdf', null);
    if (cerrado || !cola) return;
    const n = cola.docs.length, ultimo = cola.idx + 1 >= n;
    cuerpo.prepend(h('div', { class: 'banner' },
      h('strong', {}, `Documento ${cola.idx + 1} de ${n}`), ` (${d.tipo === 'nomina' ? 'nómina' : 'factura'}, ${d.paginas.length > 1 ? 'págs' : 'pág'} ${d.paginas.map((p) => p + 1).join('-')}). `,
      cola.acum.length ? `Llevas ${cola.acum.length} ${cola.acum.length === 1 ? 'gasto preparado' : 'gastos preparados'}; se guardan todos al terminar. ` : 'Los gastos se guardan todos al terminar. ',
      h('button', { class: 'link-btn', type: 'button', onclick: () => avanzar() }, ultimo ? 'Saltar este y terminar' : 'Saltar este documento')));
  }
  async function avanzar() {
    cola.idx++;
    if (cola.idx < cola.docs.length) return mostrarDoc();
    const todo = cola.acum; cola = null;
    if (lote) { lote.acum.push(...todo); return siguienteArchivo(); }
    if (todo.length) onVarios(todo, { file: null, link: null }); else { toast('No se ha creado ningún gasto.'); inicio(); }
  }
  const entregar = (dato, info) => { if (!cola) { if (lote) { lote.acum.push(dato); siguienteArchivo(); return; } onDatos(dato, info); return; } cola.acum.push(dato); avanzar(); };
  const entregarVarios = (lista, info) => { if (!cola) { if (lote) { lote.acum.push(...lista); siguienteArchivo(); return; } if (onVarios) onVarios(lista, info); else onDatos(lista[0], info); return; } cola.acum.push(...lista); avanzar(); };
  const textoCrear = (normal) => (cola ? (cola.idx + 1 >= cola.docs.length && !(lote && lote.idx + 1 < lote.files.length) ? 'Añadir y terminar' : 'Añadir y pasar al siguiente')
    : lote ? (lote.idx + 1 >= lote.files.length ? 'Añadir y terminar' : 'Añadir y pasar al siguiente') : normal);

  async function mostrar(file, texto, canvas, origen, confOcr) {
    if (esNomina(texto)) return mostrarNomina(file, texto, canvas, origen, confOcr);
    const r = analizarFactura(texto, { conocidas, propios: PROPIOS, nombreArchivo: file.name });
    const hoy = new Date().toISOString().slice(0, 10);
    if (r.fecha && r.fecha > hoy && r.confianza.fecha === 'alta') r.confianza.fecha = 'media';
    // último gasto de ese proveedor (categoría, método, periodicidad, tipo, centro…) y posible duplicado
    let ultimo = null, duplicado = null;
    try { if (r.empresa || r.nif) ultimo = await escanerSugerencia(r.empresa || '', r.nif); } catch { /* opcional */ }
    try { if (r.empresa) duplicado = await escanerDuplicado(r.empresa, r.numero, r.fecha, r.total); } catch { /* opcional */ }
    if (ultimo?.empresa && r.confianza.empresa !== 'alta') r.empresa = ultimo.empresa;
    const centroId = ultimo?.centro_id || ctx.centroActual()?.id || ctx.centroPrincipal()?.id || null;
    const centro = state.centros.find((c) => c.id === centroId);
    const tn = normalizar(texto);
    // carpeta de gastos: la del centro dentro del trimestre (la que ya existe en OneDrive); «Gastos Maria» si la factura es a su nombre
    const esMaria = !/alcantarilla/.test(normalizar(centro?.nombre)) && !/mimag/.test(tn) && /maria gomez/.test(tn);
    let entidad = esMaria ? 'Gastos Maria' : /alcantarilla/.test(normalizar(centro?.nombre)) ? 'Gastos MIMAG Alcantarilla' : 'Gastos MIMAG';
    const miniatura = miniaturaDe(canvas);

    // Datos leídos, todos editables: se corrige lo que haya leído mal antes de pasar al gasto
    const importeIni = r.total != null ? r.total.toFixed(2).replace('.', ',') : '';
    const iEmp = h('input', { type: 'text', value: r.empresa || '', autocomplete: 'off', placeholder: 'Elige de tu listado o escribe uno nuevo', 'aria-label': 'Proveedor' });
    const cbEmp = comboEmpresa(iEmp, () => listado, (e) => { if (!iNif.value.trim() && e.cif && e.cif.length <= 12) iNif.value = e.cif; ponerRuta(); });
    const iNif = h('input', { type: 'text', value: r.nif || '', autocomplete: 'off', 'aria-label': 'NIF' });
    const iFecha = h('input', { type: 'date', value: r.fecha || '', 'aria-label': 'Fecha factura' });
    // desplegables que salen de las listas de la app (tipo, método de pago, periodicidad) y de los centros
    const selLista = (lista, actual, etiqueta) => {
      const vals = [...new Set([...state.listas.filter((x) => x.lista === lista).map((x) => x.valor), actual].filter(Boolean))];
      return h('select', { 'aria-label': etiqueta }, h('option', { value: '' }, '—'), vals.map((v) => h('option', { value: v, selected: v === actual }, v)));
    };
    const sTipo = selLista('tipo', ultimo?.tipo || 'Factura', 'Tipo de documento');
    const sMet = selLista('metodo_pago', ultimo?.metodo_pago || '', 'Método de pago');
    const sPer = selLista('periodicidad', ultimo?.periodicidad || '', 'Periodicidad');
    const sCentro = h('select', { 'aria-label': 'Centro' }, state.centros.map((c) => h('option', { value: c.id, selected: c.id === centroId }, c.nombre)));
    let iCat = null;
    const bp = bloquePago(iFecha, false, () => state.taxonomia.find((x) => x.id === iCat?.value)?.nombre || '');
    const iNum = h('input', { type: 'text', value: r.numero || '', autocomplete: 'off', 'aria-label': 'Nº factura' });
    const iConcepto = h('input', { type: 'text', value: r.concepto || '', autocomplete: 'off', placeholder: 'Ej. Material oficina', 'aria-label': 'Concepto' });
    const iTotal = h('input', { type: 'text', inputmode: 'decimal', value: importeIni, placeholder: '0,00', autocomplete: 'off', 'aria-label': 'Importe total' });
    iCat = h('select', { 'aria-label': 'Categoría' }, h('option', { value: '' }, '— Sin clasificar —'),
      state.taxonomia.map((c) => h('option', { value: c.id, selected: c.id === ultimo?.categoria_id }, tituloCategoria(c.nombre))));
    const iSub = h('select', { 'aria-label': 'Subcategoría' });
    const pintarSub = () => {
      const c = state.taxonomia.find((x) => x.id === iCat.value);
      iSub.replaceChildren(h('option', { value: '' }, c ? 'Elige…' : '—'), ...(c ? c.subcategorias.map((s) => h('option', { value: s.id, selected: s.id === ultimo?.subcategoria_id && c.id === ultimo?.categoria_id }, s.nombre)) : []));
      iSub.disabled = !c;
    };
    iCat.addEventListener('change', () => { pintarSub(); bp.auto(); }); pintarSub(); bp.auto();

    const ext = (file.name.match(/\.([a-z0-9]+)$/i) || [, 'pdf'])[1];
    let rutaTocada = false, conceptoTocado = false;
    const pedido = idPedido(texto);
    // concepto propuesto: el del último gasto de ese proveedor (si no cambia la categoría) con el mes de esta factura
    const conceptoPropuesto = () => {
      const c = state.taxonomia.find((x) => x.id === iCat.value);
      if (!(ultimo && c?.id === ultimo.categoria_id && ultimo.concepto)) return '';
      const mes = mesDeFecha(iFecha.value || hoy);
      return ultimo.concepto.replace(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i, (m) => (mes ? mes.charAt(0).toUpperCase() + mes.slice(1) : m));
    };
    // primero lo que pone la factura; el concepto del último gasto de ese proveedor queda como sugerencia a un clic
    iConcepto.addEventListener('input', () => { conceptoTocado = true; });
    const sugConcepto = h('span', { class: 'muted small' });
    const ponerConcepto = () => {
      const ant = conceptoPropuesto();
      if (!conceptoTocado && !r.concepto) iConcepto.value = ant;
      sugConcepto.replaceChildren(...(ant && ant !== iConcepto.value ? [' Anterior: ', h('button', { class: 'link-btn', type: 'button', onclick: () => { iConcepto.value = ant; conceptoTocado = true; ponerRuta(); ponerConcepto(); } }, ant)] : []));
    };
    iCat.addEventListener('change', () => { ponerConcepto(); ponerRuta(); });
    ponerConcepto();
    const rutaActual = () => rutaSugerida({ fecha: iFecha.value || null, empresa: iEmp.value, numero: iNum.value, pedido, concepto: iConcepto.value, abono: tipoAbono({ importe: Number.isNaN(leerImporte(iTotal.value)) ? null : leerImporte(iTotal.value), texto }), extension: ext, carpetaEntidad: entidad });
    // Aviso (no bloquea): el nombre escrito a mano no sigue el patrón YYMMDD - Empresa - Nº - Concepto
    const avisoRuta = h('div', { class: 'banner warn', role: 'status', hidden: true });
    const comprobarRuta = () => {
      const q = rutaActual();
      const nom = inpRuta.value.split('/').pop().trim(), car = inpRuta.value.split('/').slice(0, -1).join('/').trim();
      const dif = [];
      if (nom !== q.nombre) dif.push(`el nombre debería ser «${q.nombre}»`);
      if (car !== q.carpeta) dif.push(`la carpeta debería ser «${q.carpeta}»`);
      avisoRuta.hidden = !dif.length;
      avisoRuta.replaceChildren(h('strong', {}, 'No coincide con el formato estándar: '), dif.join(' y '), '. Puedes dejarlo así si no es una factura normal (recibo de préstamo, factura ilegible…). ',
        h('button', { class: 'btn small', type: 'button', onclick: () => { rutaTocada = false; ponerRuta(); } }, 'Usar el sugerido'));
    };
    const inpRuta = h('input', { type: 'text', value: '', 'aria-label': 'Carpeta y nombre en OneDrive', class: 'input-ruta', oninput: () => { rutaTocada = true; comprobarRuta(); } });
    const ponerRuta = () => { if (!rutaTocada) { const q = rutaActual(); inpRuta.value = `${q.carpeta}/${q.nombre}`; } comprobarRuta(); };
    ponerRuta();
    // al cambiar el centro o la fecha (trimestre) se busca la carpeta de ese centro en OneDrive y se propone en la ruta
    let busquedaCarpeta = 0;
    const afinarCarpeta = async () => {
      if (esMaria) return;
      const n = ++busquedaCarpeta;
      const nueva = await carpetaGastosDe(trimestreDeFecha(iFecha.value || hoyISO()), state.centros.find((c) => c.id === sCentro.value)?.nombre || centro?.nombre);
      if (n !== busquedaCarpeta || nueva === entidad) return;
      entidad = nueva; ponerRuta();
    };
    sCentro.addEventListener('change', afinarCarpeta); iFecha.addEventListener('change', afinarCarpeta); afinarCarpeta();
    const nombreFinal = () => inpRuta.value.split('/').pop().trim() || rutaActual().nombre;
    const carpetaFinal = () => inpRuta.value.split('/').slice(0, -1).join('/').trim() || rutaActual().carpeta;

    // fila editable con su indicador: «Seguro / Revisar / Dudoso» según lo leído, y «Corregido» si se ha tocado
    const filaEd = (label, input, conf, inicial, extra, caja = null) => {
      const badge = h('span', {});
      const pintar = () => {
        const v = input.value.trim();
        const [cls, txt] = !v ? ['bad', 'No encontrado'] : v !== String(inicial).trim() ? ['ok', 'Corregido'] : (CONF[conf] || ['bad', 'No encontrado']);
        badge.className = `conf ${cls}`; badge.textContent = txt;
      };
      input.addEventListener('input', pintar); pintar();
      return h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, caja || input, extra ? h('span', { class: 'muted small' }, ` ${extra}`) : null), h('td', {}, badge));
    };
    for (const i of [iEmp, iNif, iFecha, iNum, iConcepto, iTotal]) i.addEventListener('input', () => { if (i === iFecha) ponerConcepto(); ponerRuta(); });
    const vista = canvas ? (() => { canvas.classList.add('escaner-preview'); return canvas; })() : null;
    const verTexto = h('details', { class: 'escaner-texto' }, h('summary', {}, `Texto leído (${origen === 'ocr' ? `OCR, confianza ${Math.round(confOcr || 0)}%` : 'PDF'})`), h('pre', {}, texto.slice(0, 6000)));

    const btnCrear = h('button', { class: 'btn primary', type: 'button', onclick: crear }, textoCrear(textoBoton));
    async function crear() {
      const importe = leerImporte(iTotal.value);
      if (Number.isNaN(importe)) { toast('El importe no es válido: escríbelo como 44,20.', 'error'); iTotal.focus(); return; }
      const fecha = iFecha.value || hoy;
      const cat = state.taxonomia.find((c) => c.id === iCat.value);
      const mes = bp.mes() || mesDeFecha(fecha) || null;
      const cursoFecha = cursoContable(state.cursos, fecha);
      const sub = cat?.subcategorias.find((x) => x.id === iSub.value);
      const mismaClasif = !!ultimo && cat?.id === ultimo.categoria_id;   // método y periodicidad solo valen si no cambia la categoría
      const concepto = iConcepto.value.trim();
      btnCrear.disabled = true; btnCrear.textContent = 'Subiendo la factura…';
      let link = null;
      try {
        const aSubir = RENOMBRAR_ACTIVO ? new File([file], nombreFinal(), { type: file.type || 'application/pdf' }) : file;
        // OneDrive es el almacén de las facturas: carpeta del trimestre y del centro; si no está conectado, se guarda en la app como antes
        const conectado = (await od.estado()).conectado;
        if (conectado) {
          // lo normal: la factura ya está guardada a mano en OneDrive -> se enlaza ese archivo (y se renombra); si no está, se sube a su carpeta
          const trim = carpetaFinal().split('/')[0];
          const hay = await od.buscarFacturaOD(file, trim).catch(() => null);
          if (hay) {
            link = 'od:' + hay.id;
            if (RENOMBRAR_ACTIVO && nombreFinal() && nombreFinal() !== hay.nombre) { try { await od.renombrarFacturaOD(link, nombreFinal()); } catch (ex) { toast('Enlazada a OneDrive, pero no se ha podido renombrar: ' + ex.message, 'error'); } }
          } else link = await od.subirFacturaOD(aSubir, carpetaFinal(), RENOMBRAR_ACTIVO ? nombreFinal() : file.name);
        } else link = await subirFactura(aSubir, RENOMBRAR_ACTIVO ? carpetaFinal() : 'general');
      } catch (ex) { toast('No se ha podido subir la factura (se crea el gasto sin adjunto): ' + ex.message, 'error'); }
      const empresa = iEmp.value.trim();
      entregar({
        fecha_factura: fecha, empresa, factura_nr: iNum.value.trim(), cantidad: importe ?? '', nif: iNif.value.trim() || ultimo?.nif || '',
        iban: ultimo?.iban || '', swift: ultimo?.swift || '', concepto,
        tipo: sTipo.value || 'Factura', periodicidad: sPer.value, metodo_pago: sMet.value,
        categoria_id: cat?.id || null, subcategoria_id: sub?.id || null,
        centro_id: sCentro.value || centroId, mes: mes || undefined, curso_id: (cursoFecha || ctx.cursoActual()).id,
        link_factura: link, sin_factura: false, pago: bp.sPagado.value, fecha_pago: bp.fechaPago(),
        comentarios: '',
      }, { file, link, duplicado, confianza: r.confianza, miniatura, listo: true }); // listo: ya revisado aquí, se guarda directamente (un solo paso)
    }
    function descargar() {
      const url = URL.createObjectURL(file);
      const a = h('a', { href: url, download: nombreFinal() });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    clear(cuerpo,
      duplicado ? h('div', { class: 'banner warn' }, h('span', {}, h('strong', {}, 'Posible duplicado: '), `ya hay un gasto de ${r.empresa} del ${fmtFecha(duplicado.fecha_factura)} por ${fmtEUR2(num(duplicado.cantidad))}${duplicado.factura_nr ? ` (nº ${duplicado.factura_nr})` : ''}.`)) : null,
      h('div', { class: 'escaner-res' },
        vista ? h('div', { class: 'escaner-vista' }, vista) : null,
        h('div', { class: 'escaner-datos' },
          h('div', { class: 'small muted' }, 'Revisa lo leído y corrige lo que haga falta: puedes cambiar cualquier dato antes de continuar.'),
          h('table', { class: 'data escaner-tabla' }, h('tbody', {},
            filaEd('Proveedor', iEmp, r.confianza.empresa, r.empresa || '', r.empresaNueva && !ultimo ? '(nuevo)' : null, cbEmp),
            filaEd('NIF', iNif, r.confianza.nif, r.nif || ''),
            filaEd('Fecha factura', iFecha, r.confianza.fecha, r.fecha || ''),
            bp.fila,
            filaEd('Nº factura', iNum, r.confianza.numero, r.numero || '', !r.numero && pedido ? `(sin nº: se usa el pedido ${pedido})` : null),
            filaEd('Concepto', iConcepto, r.concepto ? r.confianza.concepto : 'baja', iConcepto.value, null, h('span', {}, iConcepto, sugConcepto)),
            filaEd('Importe total (€)', iTotal, r.confianza.total, importeIni, r.base != null && r.base !== r.total ? `(base ${fmtEUR2(r.base)})` : null),
            h('tr', {}, h('th', { scope: 'row' }, 'Tipo y pago'), h('td', { colspan: 2 }, h('div', { class: 'escaner-tipopago' }, sTipo, sMet, sPer, state.centros.length > 1 ? sCentro : null))),
            h('tr', {}, h('th', { scope: 'row' }, 'Clasificación'), h('td', { colspan: 2 }, h('div', { class: 'escaner-clasif' }, iCat, iSub),
              ultimo
                ? h('span', { class: 'muted small' }, `${[ultimo.metodo_pago, ultimo.periodicidad].filter(Boolean).join(' · ')}${ultimo.metodo_pago || ultimo.periodicidad ? ' · ' : ''}propuesta como el gasto del ${fmtFecha(ultimo.fecha_factura)}`)
                : h('span', { class: 'muted small' }, 'Proveedor sin gastos anteriores: elige la categoría.'))))),
          avisoRuta,
          h('label', { class: 'field' }, h('span', {}, RENOMBRAR_ACTIVO ? 'Guardar en OneDrive como' : 'Nombre propuesto en OneDrive (todavía no se aplica)'), h('div', { class: 'ruta-onedrive' }, h('span', { class: 'muted small' }, 'Facturas & Nominas/'), inpRuta),
            h('span', { class: 'small muted', style: 'font-weight:400' }, 'Formato: AAMMDD - Empresa - Nº factura - Concepto (con «Abono» o «Nota de Credito» si lo es). Se puede cambiar a mano; si no coincide, aparece un aviso.' + (RENOMBRAR_ACTIVO ? '' : ' Por ahora el archivo se guarda con su nombre original.'))),
          h('div', { class: 'escaner-acciones' },
            h('button', { class: 'btn', type: 'button', onclick: inicio }, 'Otra factura'),
            h('button', { class: 'btn', type: 'button', onclick: descargar, title: 'Descarga el archivo con el nombre sugerido para guardarlo en la carpeta de OneDrive' }, 'Descargar renombrada'),
            h('button', { class: 'btn', type: 'button', disabled: !RENOMBRAR_ACTIVO, title: RENOMBRAR_ACTIVO ? 'Renombra la factura con el nombre indicado' : 'Pendiente: todavía no se renombra en OneDrive' }, 'Renombrar'),
            btnCrear),
          verTexto)));
  }

  // ---------- nómina: un PDF por trabajador → hasta 3 gastos (Nómina = líquido, SS = trabajador + empresa, IRPF) ----------
  async function mostrarNomina(file, texto, canvas, origen, confOcr) {
    const n = analizarNomina(texto, { propios: PROPIOS });
    const trabajadores = conocidas.filter((e) => !e.canon);
    const hallado = (n.trabajador && mejorNombre(n.trabajador, conocidas)) || null;
    const miniatura = miniaturaDe(canvas);
    const hoy = new Date().toISOString().slice(0, 10);
    const iTrab = h('input', { type: 'text', value: hallado?.nombre || n.trabajador || '', autocomplete: 'off', 'aria-label': 'Trabajador' });
    const cbTrab = comboEmpresa(iTrab, () => listado, () => revisarExistentes());
    const dlTrab = h('datalist', { id: 'dl-nom-trab' }, [...new Set(trabajadores.map((e) => e.nombre))].map((v) => h('option', { value: v })));
    const iFecha = h('input', { type: 'date', value: n.fecha || '', 'aria-label': 'Fecha de la nómina (fin de mes)' });
    const impTxt = (v) => (v == null ? '' : Number(v).toFixed(2).replace('.', ','));
    const cat = state.taxonomia.find((c) => normalizar(c.nombre) === 'trabajadores');
    const subDe = (nombre) => cat?.subcategorias.find((s) => normalizar(s.nombre) === nombre);
    // filas: nómina, SS, IRPF
    const defs = [
      { clave: 'nomina', etiqueta: 'Nómina (líquido)', concepto: 'Nomina mes', sub: subDe('nominas'), valor: n.liquido, conf: n.confianza.liquido, metodo: 'Transferencia', pago: false,
        detalle: null },
      { clave: 'ss', etiqueta: 'Seguridad Social', concepto: 'SS mes', sub: subDe('seguridad social'), valor: n.ss, conf: n.confianza.ss || 'baja', metodo: 'Domiciliacion bancaria', pago: false,
        detalle: n.ssTrabajador != null || n.ssEmpresa != null ? `trabajador ${n.ssTrabajador != null ? fmtEUR2(n.ssTrabajador) : '¿?'} + empresa ${n.ssEmpresa != null ? fmtEUR2(n.ssEmpresa) : '¿?'}` : null },
      { clave: 'irpf', etiqueta: 'IRPF', concepto: 'IRPF', sub: subDe('irpf trabajadores'), valor: n.irpf > 0 ? n.irpf : null, conf: n.irpf > 0 ? n.confianza.irpf : 'alta', metodo: 'Domiciliacion bancaria', pago: false,
        detalle: n.irpf > 0 ? null : 'sin retención de IRPF en esta nómina' },
    ];
    for (const d of defs) {
      d.chk = h('input', { type: 'checkbox', checked: d.valor != null && d.valor > 0, 'aria-label': `Crear gasto de ${d.etiqueta}` });
      d.inp = h('input', { type: 'text', inputmode: 'decimal', value: impTxt(d.valor), placeholder: '0,00', autocomplete: 'off', 'aria-label': `Importe ${d.etiqueta}` });
      d.nota = h('span', { class: 'muted small' });
      d.selMet = h('select', { 'aria-label': `Método de pago ${d.etiqueta}` }, [...new Set([...state.listas.filter((x) => x.lista === 'metodo_pago').map((x) => x.valor), d.metodo])].map((v) => h('option', { value: v, selected: v === d.metodo }, v)));
      d.badge = h('span', {});
      const pintarBadge = () => {
        const v = d.inp.value.trim();
        const [cls, txt] = d.clave === 'irpf' && !v ? ['ok', 'Sin IRPF'] : !v ? ['bad', 'No encontrado'] : v !== impTxt(d.valor) ? ['ok', 'Corregido'] : (CONF[d.conf] || ['bad', 'Dudoso']);
        d.badge.className = `conf ${cls}`; d.badge.textContent = txt;
      };
      d.inp.addEventListener('input', () => { pintarBadge(); if (d.inp.value.trim()) d.chk.checked = true; });
      pintarBadge();
    }
    // ¿ya existen esos gastos (p. ej. generados desde las plantillas)? se avisa y la casilla queda sin marcar
    const existentes = [];
    const revisarExistentes = async () => {
      existentes.length = 0;
      const fecha = iFecha.value, emp = iTrab.value.trim();
      const curso = cursoContable(state.cursos, fecha);
      let lista = [];
      if (fecha && emp && curso) { try { lista = await gastosDeEmpresaMes(emp, curso.id, mesDeFecha(fecha)); } catch { /* opcional */ } }
      for (const d of defs) {
        const ya = lista.find((x) => (d.sub && x.subcategoria_id === d.sub.id) || normalizar(x.subcategoria_texto) === normalizar(d.sub?.nombre));
        d.nota.textContent = ya ? `Ya hay un gasto así en ${mesDeFecha(fecha)} (${fmtEUR2(num(ya.cantidad))}): se deja sin marcar para no duplicar.` : (d.detalle || '');
        if (ya) { d.chk.checked = false; existentes.push(d.clave); }
      }
    };
    iTrab.addEventListener('change', revisarExistentes); iFecha.addEventListener('change', revisarExistentes);
    revisarExistentes();

    // método, periodicidad y centro del trabajador: de las plantillas (si está) y, si no, del último gasto
    let plantillas = [], ultimo = null;
    try { plantillas = await getPlantillas(); } catch { /* opcional */ }
    try { if (iTrab.value.trim()) ultimo = await escanerSugerencia(iTrab.value.trim(), n.nif); } catch { /* opcional */ }

    const plDe = (d) => plantillas.find((p) => normalizar(p.empresa) === normalizar(iTrab.value) && d.sub && p.subcategoria_id === d.sub.id);
    for (const d of defs) { const pl = plDe(d); if (pl?.metodo_pago && [...d.selMet.options].some((o) => o.value === pl.metodo_pago)) d.selMet.value = pl.metodo_pago; }
    const centroIni = defs.map(plDe).find((pl) => pl?.centro_id)?.centro_id || ultimo?.centro_id || ctx.centroActual()?.id || ctx.centroPrincipal()?.id || null;
    const sCentro = h('select', { 'aria-label': 'Centro' }, state.centros.map((c) => h('option', { value: c.id, selected: c.id === centroIni }, c.nombre)));
    const bp = bloquePago(iFecha);

    // ---- guardar este PDF (solo esta nómina) en la carpeta de la profesora de OneDrive y en su espacio del software
    const chkOD = h('input', { type: 'checkbox', disabled: true, 'aria-label': 'Guardar en la carpeta de la profesora (OneDrive)' });
    const selCarpeta = h('select', { 'aria-label': 'Carpeta de la profesora en OneDrive', disabled: true }, h('option', { value: '' }, 'Cargando carpetas…'));
    const chkPortal = h('input', { type: 'checkbox', disabled: true, 'aria-label': 'Añadir a su espacio en el software' });
    const selPerfil = h('select', { 'aria-label': 'Espacio de la profesora en el software', disabled: true }, h('option', { value: '' }, 'Cargando personas…'));
    const notaOD = h('div', { class: 'muted small' }), notaPortal = h('div', { class: 'muted small' });
    let carpetasOD = [], perfiles = [];
    const nombreArch = () => nombreNomina(n.trabajador || iTrab.value.trim(), iFecha.value);
    const pintarDestino = () => {
      const a = nombreArch(), curso = cursoDeFecha(iFecha.value), c = carpetasOD[Number(selCarpeta.value)];
      notaOD.textContent = !a || !curso ? 'Falta la fecha para saber el curso y el nombre del archivo.' : c ? `Se guardará como «${a.archivo}» en 1. Trabajadores / ${c.antigua ? '!Old / ' : ''}${c.nombre} / Nominas / ${curso}` : '';
      const p = perfiles.find((x) => x.id === selPerfil.value);
      notaPortal.textContent = !a ? '' : p ? `Aparecerá en el espacio de ${p.nombre} como «${a.titulo}» (${a.periodo}).` : '';
    };
    [iTrab, iFecha, selCarpeta, selPerfil].forEach((el) => el.addEventListener('change', pintarDestino));
    (async () => {
      let puede = false;
      try { puede = (await supabase.rpc('perm_edita_todo', { p: 'ac_portal' })).data === true; } catch { /* sin permiso */ }
      if (!puede) { notaOD.textContent = 'Con tu usuario no se pueden guardar nóminas en las carpetas de las profesoras.'; clear(selCarpeta, h('option', { value: '' }, '—')); clear(selPerfil, h('option', { value: '' }, '—')); return; }
      const nombreBuscado = n.trabajador || iTrab.value.trim();
      try { perfiles = (await trab.usuarios()).filter((u) => u.nombre).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')); } catch { perfiles = []; }
      const pf = elegirPersona(nombreBuscado, perfiles);
      clear(selPerfil, h('option', { value: '' }, perfiles.length ? '— elige a quién —' : 'No se han podido cargar las personas'), perfiles.map((u) => h('option', { value: u.id, selected: pf?.id === u.id }, u.nombre)));
      selPerfil.disabled = !perfiles.length; chkPortal.disabled = !perfiles.length; chkPortal.checked = !!pf;
      try { carpetasOD = (await od.carpetasNominas()).personas; } catch (ex) { carpetasOD = []; notaOD.textContent = 'No se pueden leer las carpetas de OneDrive (' + ex.message + '). La nómina se guardará solo en el software.'; }
      const cf = elegirPersona(nombreBuscado, carpetasOD);
      clear(selCarpeta, h('option', { value: '' }, carpetasOD.length ? '— elige la carpeta —' : 'Sin carpetas'), carpetasOD.map((c, i) => h('option', { value: String(i), selected: cf === c }, (c.antigua ? '!Old / ' : '') + c.nombre)));
      selCarpeta.disabled = !carpetasOD.length; chkOD.disabled = !carpetasOD.length; chkOD.checked = !!cf;
      pintarDestino();
    })();
    const btnCrear = h('button', { class: 'btn primary', type: 'button', onclick: crear }, textoCrear('Crear los gastos marcados'));
    async function crear() {
      const emp = iTrab.value.trim(), fecha = iFecha.value;
      if (!emp) { toast('Falta el trabajador.', 'error'); iTrab.focus(); return; }
      if (!fecha) { toast('Falta la fecha (último día del mes de la nómina).', 'error'); iFecha.focus(); return; }
      const cursoFecha = cursoContable(state.cursos, fecha);
      if (!cursoFecha) { toast('No hay ningún curso para esa fecha.', 'error'); return; }
      const elegidos = [];
      for (const d of defs) {
        if (!d.chk.checked) continue;
        const v = leerImporte(d.inp.value);
        if (v == null || Number.isNaN(v) || !d.inp.value.trim()) { toast(`El importe de «${d.etiqueta}» no es válido: escríbelo como 1234,56.`, 'error'); d.inp.focus(); return; }
        elegidos.push([d, v]);
      }
      if (!elegidos.length) { toast('No hay ningún gasto marcado.', 'error'); return; }
      const mes = bp.mes() || mesDeFecha(fecha);
      const mesNomina = mesDeFecha(fecha);
      btnCrear.disabled = true; btnCrear.textContent = 'Subiendo la nómina…';
      let link = null;
      try { link = await subirFactura(file, 'general'); } catch (ex) { toast('No se ha podido subir la nómina (se crean los gastos sin adjunto): ' + ex.message, 'error'); }
      // la misma nómina, en la carpeta de la profesora y en su espacio (cada paso avisa si falla; los gastos se crean igualmente)
      const guardado = [];
      const arch = nombreArch(), cursoDoc = cursoDeFecha(fecha);
      let idOD = null;
      if (chkOD.checked) {
        const c = carpetasOD[Number(selCarpeta.value)];
        if (!c || !arch || !cursoDoc) toast('No se ha guardado en OneDrive: falta elegir la carpeta de la profesora.', 'error');
        else {
          try { const r = await od.subirNomina(file, { persona: c.nombre, antigua: c.antigua, curso: cursoDoc, nombre: arch.archivo }); idOD = r.id; guardado.push(r.existe ? `ya estaba en OneDrive (${c.nombre})` : `OneDrive: ${c.nombre} / Nominas / ${cursoDoc}`); }
          catch (ex) { toast('No se ha podido guardar en la carpeta de OneDrive: ' + ex.message, 'error'); }
        }
      }
      if (chkPortal.checked) {
        const p = perfiles.find((x) => x.id === selPerfil.value);
        if (!p || !arch) toast('No se ha añadido al espacio de la profesora: falta elegir a quién.', 'error');
        else {
          try {
            const ya = (await trab.portalDocs()).some((d) => d.profile_id === p.id && normalizar(d.titulo) === normalizar(arch.titulo));
            if (ya) guardado.push(`ya estaba en el espacio de ${p.nombre}`);
            else {
              const ruta = idOD ? 'od:' + idOD : await trab.subirPortal(p.id, new File([file], arch.archivo, { type: 'application/pdf' }));
              await trab.insDocumento({ profile_id: p.id, tipo: 'nomina', titulo: arch.titulo, periodo: arch.periodo, ruta, nombre_archivo: arch.archivo });
              guardado.push(`espacio de ${p.nombre}`);
            }
          } catch (ex) { toast('No se ha podido añadir al espacio de la profesora: ' + ex.message, 'error'); }
        }
      }
      if (guardado.length) toast('Nómina guardada → ' + guardado.join(' · '));
      const nombreEmp = normalizar(emp);
      const lista = elegidos.map(([d, v]) => {
        const centroId = sCentro.value || centroIni;
        return {
          fecha_factura: fecha, empresa: emp, factura_nr: `Sueldos ${capitalizar(mesNomina)}`, cantidad: v, nif: n.nif || ultimo?.nif || '', iban: ultimo?.iban || '', swift: ultimo?.swift || '',
          concepto: d.concepto, tipo: 'Nomina', periodicidad: 'Mensual', metodo_pago: d.selMet.value || d.metodo,
          categoria_id: cat?.id || null, subcategoria_id: d.sub?.id || null, categoria_texto: cat ? tituloCategoria(cat.nombre) : null, subcategoria_texto: d.sub?.nombre || null,
          pago: bp.sPagado.value, fecha_pago: bp.fechaPago(), fiscontal: 'False', check_banca: false,
          centro_id: centroId, mes: mes || undefined, curso_id: cursoFecha.id, link_factura: link, sin_factura: !link,
          comentarios: '',
        };
      });
      const info = { file, link, duplicado: null, confianza: n.confianza, miniatura };
      entregarVarios(lista, info);
    }

    const fila = (d) => h('tr', {}, h('th', { scope: 'row' }, h('label', { class: 'check' }, d.chk, d.etiqueta)),
      h('td', {}, h('div', { class: 'escaner-clasif' }, d.inp, d.selMet), h('div', {}, d.nota)), h('td', {}, d.badge));
    clear(cuerpo,
      h('div', { class: 'escaner-res' },
        canvas ? h('div', { class: 'escaner-vista' }, (() => { canvas.classList.add('escaner-preview'); return canvas; })()) : null,
        h('div', { class: 'escaner-datos' },
          h('div', { class: 'banner' }, h('strong', {}, 'Es una nómina. '), 'Se crean hasta 3 gastos con este mismo PDF: nómina (líquido), Seguridad Social (cuota del trabajador + cuota de la empresa) e IRPF si hay retención. Este PDF también se guarda en la carpeta de la profesora y en su espacio del software (puedes desmarcarlo). Revisa los importes.'),
          h('table', { class: 'data escaner-tabla' }, h('tbody', {},
            h('tr', {}, h('th', { scope: 'row' }, 'Trabajador'), h('td', { colspan: 2 }, cbTrab, hallado ? null : h('span', { class: 'muted small' }, ' no está en el listado: se creará con este nombre'))),
            state.centros.length > 1 ? h('tr', {}, h('th', { scope: 'row' }, 'Centro'), h('td', { colspan: 2 }, sCentro)) : null,
            h('tr', {}, h('th', { scope: 'row' }, 'Fecha (fin de mes)'), h('td', { colspan: 2 }, iFecha, !n.fecha ? h('span', { class: 'muted small' }, ' no se ha encontrado el periodo: ponlo a mano') : null)),
            bp.fila,
            h('tr', {}, h('th', { scope: 'row' }, h('label', { class: 'check' }, chkOD, 'Carpeta de la profesora')), h('td', { colspan: 2 }, selCarpeta, notaOD)),
            h('tr', {}, h('th', { scope: 'row' }, h('label', { class: 'check' }, chkPortal, 'Su espacio en el software')), h('td', { colspan: 2 }, selPerfil, notaPortal)),
            defs.map(fila))),
          h('div', { class: 'escaner-acciones' },
            h('button', { class: 'btn', type: 'button', onclick: inicio }, 'Otro documento'),
            btnCrear),
          h('details', { class: 'escaner-texto' }, h('summary', {}, `Texto leído (${origen === 'ocr' ? `OCR, confianza ${Math.round(confOcr || 0)}%` : 'PDF'})`), h('pre', {}, texto.slice(0, 6000))))));
  }

  inicio();
  return { reiniciar: inicio, cerrar: () => { cerrado = true; onCerrar(); } };
}

// Versión en ventana (se usa desde la ficha de gasto u otras pantallas)
export function abrirEscaner(ctx, { onDatos, onVarios = null }) {
  const cuerpo = h('div', { class: 'escaner-cuerpo' });
  const overlay = h('div', { class: 'overlay modal-center', onmousedown: (e) => { if (e.target === overlay) cerrar(); } },
    h('div', { class: 'dialog escaner', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'esc-t' },
      h('div', { class: 'escaner-cab' }, h('h3', { id: 'esc-t' }, 'Escanear factura'), h('button', { class: 'btn ghost', type: 'button', 'aria-label': 'Cerrar', onclick: () => cerrar() }, '✕')),
      cuerpo));
  const onKey = (e) => { if (e.key === 'Escape') cerrar(); };
  let esc;
  function cerrar() { esc?.cerrar(); document.removeEventListener('keydown', onKey); overlay.remove(); }
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  esc = montarEscaner(cuerpo, ctx, { onDatos: (d, info) => { cerrar(); onDatos(d, info); }, onVarios: onVarios ? (l, info) => { cerrar(); onVarios(l, info); } : null });
}
