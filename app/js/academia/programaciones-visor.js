// Visor de Programaciones: abre un archivo de OneDrive dentro de la app, sin descargarlo.
//   PDF -> PDF.js (se carga la primera vez; páginas pintadas a medida que se ven)
//   Word, Excel y PowerPoint -> vista de Office incrustada (la da OneDrive; si no, el visor web de Office con el enlace temporal)
//   imágenes, audio, vídeo y texto -> directamente
//   lo demás (Keynote, ZIP…) -> miniatura grande, si la hay, y «Descargar»
// Este módulo se importa solo al abrir el primer archivo, para que la pestaña cargue igual de rápido.
import { h, clear, toast } from '../ui.js';
import * as od from '../onedrive.js';

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
let pdfjs = null;
async function cargarPdfjs() {
  if (pdfjs) return pdfjs;
  pdfjs = await import(PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  return pdfjs;
}

export const clase = (n) => {
  n = String(n || '').toLowerCase();
  if (/\.pdf$/.test(n)) return 'pdf';
  if (/\.(docx?|xlsx?|xlsm|pptx?|ppsx?|odt|ods|odp|rtf)$/.test(n)) return 'office';
  if (/\.(png|jpe?g|gif|webp|svg|bmp)$/.test(n)) return 'imagen';
  if (/\.(mp3|wav|m4a|aac|ogg)$/.test(n)) return 'audio';
  if (/\.(mp4|m4v|webm|mov)$/.test(n)) return 'video';
  if (/\.(txt|csv|md)$/.test(n)) return 'texto';
  return 'otro';
};

// bytes de un archivo: primero el enlace directo de OneDrive; si el navegador no puede, a través del servidor (máx. 25 MB)
export async function bytesDe(id, url) {
  if (url) {
    try { const r = await fetch(url); if (r.ok) return new Uint8Array(await r.arrayBuffer()); } catch { /* plan B */ }
  }
  const b = await od.progBytes(id);
  const bin = atob(b.base64); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let abierto = null; // solo un visor a la vez

// lista: archivos de la carpeta (para ‹ ›); i: el que se abre; extras: { descargar(it), tipoArchivo(nombre), tamano(b) }
export function abrirVisor(lista, i, extras) {
  if (abierto) abierto.cerrar();
  let pos = i, gen = 0, limpiar = [];
  const titulo = h('div', { class: 'prog-v-titulo' });
  const cuerpo = h('div', { class: 'prog-v-cuerpo' });
  const herr = h('div', { class: 'prog-v-herr' });
  const anterior = document.activeElement;
  const caja = h('div', { class: 'prog-visor', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Visor de archivos', tabindex: '-1' },
    h('div', { class: 'prog-v-barra' },
      h('button', { type: 'button', class: 'btn small', title: 'Anterior (←)', 'aria-label': 'Archivo anterior', onclick: () => mover(-1) }, '‹'),
      titulo,
      h('button', { type: 'button', class: 'btn small', title: 'Siguiente (→)', 'aria-label': 'Archivo siguiente', onclick: () => mover(1) }, '›'),
      herr,
      h('button', { type: 'button', class: 'btn small', title: 'Cerrar (Esc)', 'aria-label': 'Cerrar el visor', onclick: () => cerrar() }, '✕')),
    cuerpo);
  const fondo = h('div', { class: 'prog-v-fondo', onclick: (e) => { if (e.target === fondo) cerrar(); } }, caja);
  const teclas = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); cerrar(); }
    else if (e.key === 'ArrowLeft' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) mover(-1);
    else if (e.key === 'ArrowRight' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) mover(1);
  };
  document.addEventListener('keydown', teclas);
  document.body.append(fondo);
  document.body.classList.add('prog-v-abierto');

  function vaciar() { limpiar.forEach((f) => { try { f(); } catch { /* nada */ } }); limpiar = []; }
  function cerrar() {
    gen++; vaciar();
    document.removeEventListener('keydown', teclas);
    fondo.remove(); document.body.classList.remove('prog-v-abierto');
    abierto = null;
    try { anterior?.focus?.(); } catch { /* nada */ }
  }
  function mover(d) { if (lista.length < 2) return; pos = (pos + d + lista.length) % lista.length; mostrar(); }
  const cargando = (t) => h('div', { class: 'prog-v-cargando' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' ', t || 'Abriendo…');
  const nada = (it, v, texto) => h('div', { class: 'prog-v-nada' },
    v?.miniatura ? h('img', { src: v.miniatura, alt: '', class: 'prog-v-mini', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : h('div', { class: 'prog-v-ico' }, extras.tipoArchivo(it.nombre).ico),
    h('p', {}, texto || 'Este tipo de archivo no se puede ver aquí.'),
    h('button', { type: 'button', class: 'btn primary', onclick: () => extras.descargar(it) }, '⬇ Descargar'));

  async function mostrar() {
    const yo = ++gen; vaciar();
    const it = lista[pos];
    const t = extras.tipoArchivo(it.nombre);
    clear(titulo, h('span', { class: 'prog-v-ico-t', 'aria-hidden': 'true' }, t.ico), h('span', { class: 'prog-v-nombre', title: it.nombre }, it.nombre),
      h('span', { class: 'small muted' }, ` ${extras.tamano(it.tamano)}${lista.length > 1 ? ` · ${pos + 1} de ${lista.length}` : ''}`));
    const bDesc = h('button', { type: 'button', class: 'btn small primary', onclick: () => extras.descargar(it, bDesc) }, '⬇ Descargar');
    clear(herr, bDesc);
    clear(cuerpo, cargando());
    caja.focus();
    let v;
    try { v = await od.progVista(it.id); } catch (ex) { if (yo === gen) clear(cuerpo, nada(it, null, '⚠ ' + ex.message)); return; }
    if (yo !== gen) return;
    const tipo = clase(it.nombre);
    const pestana = (url) => h('a', { class: 'btn small', href: url, target: '_blank', rel: 'noopener', title: 'Abrir en una pestaña nueva' }, '↗');
    try {
      if (tipo === 'office' && v.embed) {
        herr.prepend(pestana(v.embed));
        const marco = h('iframe', { src: v.embed, class: 'prog-v-marco', title: it.nombre, allow: 'fullscreen', referrerpolicy: 'no-referrer' });
        clear(cuerpo, marco, h('div', { class: 'prog-v-nota small muted' }, 'Vista de Office (solo lectura). Si no carga, usa «⬇ Descargar».'));
      } else if (tipo === 'pdf') {
        clear(cuerpo, cargando('Abriendo PDF…'));
        const [lib, datos] = await Promise.all([cargarPdfjs(), bytesDe(it.id, v.url)]);
        if (yo !== gen) return;
        const blobUrl = URL.createObjectURL(new Blob([datos], { type: 'application/pdf' }));
        limpiar.push(() => URL.revokeObjectURL(blobUrl));
        herr.prepend(pestana(blobUrl));
        await pintarPdf(lib, datos, yo);
      } else if (tipo === 'imagen' && v.url) {
        clear(cuerpo, h('div', { class: 'prog-v-centro' }, h('img', { src: v.url, alt: it.nombre, class: 'prog-v-img', referrerpolicy: 'no-referrer', onerror: () => clear(cuerpo, nada(it, v, 'No se ha podido mostrar la imagen.')) })));
      } else if (tipo === 'audio' && v.url) {
        clear(cuerpo, h('div', { class: 'prog-v-centro prog-v-audio' }, h('div', { class: 'prog-v-ico' }, '🎵'), h('audio', { controls: true, autoplay: true, src: v.url })));
      } else if (tipo === 'video' && v.url) {
        clear(cuerpo, h('div', { class: 'prog-v-centro' }, h('video', { controls: true, autoplay: true, src: v.url, class: 'prog-v-video', playsinline: true })));
      } else if (tipo === 'texto' && v.url && (it.tamano || 0) < 2e6) {
        const txt = new TextDecoder().decode(await bytesDe(it.id, v.url));
        if (yo !== gen) return;
        clear(cuerpo, h('pre', { class: 'prog-v-texto' }, txt));
      } else {
        clear(cuerpo, nada(it, v, /\.key$/i.test(it.nombre) ? 'Las presentaciones de Keynote no se pueden ver aquí (solo la portada). Descárgala para abrirla en el Mac o iPad.' : null));
      }
    } catch (ex) {
      if (yo === gen) clear(cuerpo, nada(it, v, '⚠ No se ha podido abrir: ' + ex.message));
    }
  }

  async function pintarPdf(lib, datos, yo) {
    const doc = await lib.getDocument({ data: datos }).promise;
    limpiar.push(() => doc.destroy());
    if (yo !== gen) return;
    let zoom = 0; // 0 = ajustar al ancho
    const paginas = h('div', { class: 'prog-v-pdf' });
    const zoomTxt = h('span', { class: 'small muted prog-v-zoom' }, 'Ajustado');
    const setZoom = (z) => { zoom = z; zoomTxt.textContent = z ? `${Math.round(z * 100)} %` : 'Ajustado'; repintar(); };
    herr.prepend(h('span', { class: 'prog-v-zooms' },
      h('button', { type: 'button', class: 'btn small', 'aria-label': 'Alejar', onclick: () => setZoom(Math.max(0.4, (zoom || escalaAjuste) - 0.2)) }, '−'),
      zoomTxt,
      h('button', { type: 'button', class: 'btn small', 'aria-label': 'Acercar', onclick: () => setZoom(Math.min(3, (zoom || escalaAjuste) + 0.2)) }, '+'),
      h('button', { type: 'button', class: 'btn small', title: 'Ajustar al ancho', onclick: () => setZoom(0) }, '↔')));
    clear(cuerpo, paginas, h('div', { class: 'prog-v-nota small muted' }, `${doc.numPages} página${doc.numPages === 1 ? '' : 's'}`));
    let escalaAjuste = 1;
    const pintadas = new Map();
    const obs = new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting) pintar(Number(e.target.dataset.n)); }), { root: cuerpo, rootMargin: '600px 0px' });
    limpiar.push(() => obs.disconnect());
    const pag1 = await doc.getPage(1);
    const base = pag1.getViewport({ scale: 1 });
    function escala() { return zoom || escalaAjuste; }
    async function pintar(n) {
      const hoja = paginas.children[n - 1]; if (!hoja) return;
      const s = escala();
      if (pintadas.get(n) === s) return;
      pintadas.set(n, s);
      const p = await doc.getPage(n);
      if (yo !== gen) return;
      const vp = p.getViewport({ scale: s });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const lienzo = h('canvas', { width: Math.floor(vp.width * dpr), height: Math.floor(vp.height * dpr), 'aria-label': `Página ${n}` });
      lienzo.style.width = `${Math.floor(vp.width)}px`; lienzo.style.height = `${Math.floor(vp.height)}px`;
      await p.render({ canvasContext: lienzo.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
      if (yo !== gen || pintadas.get(n) !== s) return;
      clear(hoja, lienzo);
    }
    function repintar() {
      escalaAjuste = Math.max(0.3, Math.min(2.5, Math.min(cuerpo.clientWidth - 40, 960) / base.width)); // ajustar al ancho, con un máximo cómodo de lectura
      const s = escala();
      [...paginas.children].forEach((hoja) => { hoja.style.width = `${Math.floor(base.width * s)}px`; hoja.style.height = `${Math.floor(base.height * s)}px`; });
      pintadas.clear();
      [...paginas.children].forEach((hoja) => { obs.unobserve(hoja); obs.observe(hoja); });
    }
    for (let n = 1; n <= doc.numPages; n++) paginas.append(h('div', { class: 'prog-v-hoja', 'data-n': n }));
    repintar();
    const alCambiar = () => { if (!zoom) repintar(); };
    window.addEventListener('resize', alCambiar);
    limpiar.push(() => window.removeEventListener('resize', alCambiar));
  }

  abierto = { cerrar };
  mostrar();
  return abierto;
}
