// PDF de tablas (A4, Helvetica) para los Excel del paquete de la gestoría: mismas hojas, con cabecera azul, colores de fila,
// texto que baja de línea y la cabecera repetida en cada página. Vertical o apaisado según el ancho de la tabla.
// crearPdfTablas(hojas, { titulo }) -> Uint8Array. hojas: [{ nombre, filas: [[...]], fondos?: [null|'rojo'|'amarillo'|'verde'|'gris'], anchos? }]
import { esDinero } from './zip.js';
const ANCHO = { 32: 278, 33: 278, 34: 355, 35: 556, 36: 556, 37: 889, 38: 667, 39: 191, 40: 333, 41: 333, 42: 389, 43: 584, 44: 278, 45: 333, 46: 278, 47: 278, 58: 278, 59: 278, 60: 584, 61: 584, 62: 584, 63: 556, 64: 1015,
  65: 667, 66: 667, 67: 722, 68: 722, 69: 667, 70: 611, 71: 778, 72: 722, 73: 278, 74: 500, 75: 667, 76: 556, 77: 833, 78: 722, 79: 778, 80: 667, 81: 778, 82: 722, 83: 667, 84: 611, 85: 722, 86: 667, 87: 944, 88: 667, 89: 667, 90: 611,
  91: 278, 92: 278, 93: 278, 94: 469, 95: 556, 96: 333, 97: 556, 98: 556, 99: 500, 100: 556, 101: 556, 102: 278, 103: 556, 104: 556, 105: 222, 106: 222, 107: 500, 108: 222, 109: 833, 110: 556, 111: 556, 112: 556, 113: 556, 114: 333,
  115: 500, 116: 278, 117: 556, 118: 500, 119: 722, 120: 500, 121: 500, 122: 500, 123: 334, 124: 260, 125: 334, 126: 584 };
const FONDO = { rojo: [1, 0.78, 0.81], amarillo: [1, 0.92, 0.61], verde: [0.78, 0.94, 0.81], gris: [0.91, 0.9, 0.9] };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

// carácter -> byte WinAnsi (el euro es 0x80); lo que no existe sale como «?»
const byte = (ch) => { const c = ch.charCodeAt(0); if (ch === '€') return 0x80; if (ch === '–' || ch === '—') return 45; if (ch === '’' || ch === '‘') return 39; if (ch === '“' || ch === '”') return 34; if (ch === '→') return 62; if (ch === '↔') return 61; if (c >= 32 && c <= 255) return c; return 63; };
const ancho = (t, tam, neg) => { let w = 0; for (const ch of t) { const b = byte(ch); w += ANCHO[b] ?? (b >= 192 ? ANCHO[b >= 224 ? 97 : 65] ?? 600 : b === 0x80 ? 556 : b === 0xb7 ? 278 : 556); } return (w * tam * (neg ? 1.07 : 1)) / 1000; };
const esc = (t) => { let s = ''; for (const ch of t) { const b = byte(ch); s += b === 40 || b === 41 || b === 92 ? `\\${String.fromCharCode(b)}` : String.fromCharCode(b); } return s; };

const f2 = (n) => n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
function texto(v, dinero) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return dinero ? `${f2(v)} €` : Number.isInteger(v) ? String(v) : `${f2(v)} €`;
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  const s = String(v);
  return ISO.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s;
}
// parte un texto en líneas que quepan en `max` puntos (respeta los saltos de línea; corta palabras muy largas)
function lineas(t, max, tam, neg) {
  const out = [];
  for (const parr of String(t).split('\n')) {
    let act = '';
    for (const pal of parr.split(/\s+/).filter(Boolean)) {
      let p = pal;
      while (ancho(p, tam, neg) > max && p.length > 1) { let k = p.length - 1; while (k > 1 && ancho(p.slice(0, k), tam, neg) > max) k--; if (act) { out.push(act); act = ''; } out.push(p.slice(0, k)); p = p.slice(k); }
      const prueba = act ? `${act} ${p}` : p;
      if (act && ancho(prueba, tam, neg) > max) { out.push(act); act = p; } else act = prueba;
    }
    out.push(act);
  }
  return out;
}
const anchosDe = (hj) => hj.anchos || (hj.filas[0] || []).map((_, c) => Math.min(45, Math.max(8, ...hj.filas.slice(0, 300).map((f) => Math.max(0, ...String(f[c] ?? '').split('\n').map((l) => l.length)) + 4))));

export function crearPdfTablas(hojas, { titulo = 'Documento', cabecera = '', leyenda = [] } = {}) {
  const paginas = []; // { W, H, cont, nombre }
  for (const hj of hojas) {
    const filas = hj.filas.filter((f, i) => i === 0 || f.length || true);
    if (!filas.length) continue;
    const an = anchosDe(hj), suma = an.reduce((s, x) => s + x, 0);
    const apaisado = suma > 92 || an.length > 8;
    const W = apaisado ? 842 : 595, H = apaisado ? 595 : 842, M = 28;
    const util = W - 2 * M, tam = suma > 150 ? 6.5 : suma > 110 ? 7 : 8, lead = tam + 2.4, pad = 2.5;
    const k = Math.min(util / suma, 7); // puntos por unidad de ancho de Excel
    const cols = an.map((x) => x * k), tabla = cols.reduce((s, x) => s + x, 0);
    const xs = cols.reduce((a, w, i) => { a.push(i ? a[i - 1] + cols[i - 1] : M); return a; }, []);
    let cont = '', y = 0, pag = 0;
    const nueva = (primera) => {
      if (cont) paginas.push({ W, H, cont, nombre: hj.nombre });
      cont = ''; y = H - M; pag += 1;
      cont += `BT /F2 ${primera ? 12 : 9} Tf 1 0 0 1 ${M} ${(y - 10).toFixed(1)} Tm (${esc((hj.titulo || hj.nombre) + (primera ? '' : ' (continuación)'))}) Tj ET\n`;
      y -= primera ? 22 : 16;
    };
    const dibujaFila = (fila, i, cabecera) => {
      const neg = cabecera;
      const cel = cols.map((w, c) => { const v = fila[c]; const t = texto(v, esDinero(hj.filas, i, c)); return { t, ls: t ? lineas(t, w - 2 * pad, tam, neg) : [''], num: typeof v === 'number' }; });
      const alto = Math.max(...cel.map((c) => c.ls.length)) * lead + 2 * pad;
      return { cel, alto, neg };
    };
    const pinta = (r, fondo, cabecera) => {
      let col = null;
      if (cabecera) col = [0.12, 0.31, 0.47]; else if (fondo && FONDO[fondo]) col = FONDO[fondo];
      const y0 = y - r.alto;
      if (col) cont += `${col.join(' ')} rg ${M} ${y0.toFixed(1)} ${tabla.toFixed(1)} ${r.alto.toFixed(1)} re f\n`;
      cont += '0.75 G 0.4 w\n';
      r.cel.forEach((c, ci) => {
        cont += `${xs[ci].toFixed(1)} ${y0.toFixed(1)} ${cols[ci].toFixed(1)} ${r.alto.toFixed(1)} re S\n`;
        let ty = y - pad - tam;
        for (const l of c.ls) {
          if (l) {
            const w = ancho(l, tam, cabecera);
            const tx = cabecera ? xs[ci] + (cols[ci] - w) / 2 : c.num ? xs[ci] + cols[ci] - pad - w : xs[ci] + pad;
            cont += `BT /${cabecera ? 'F2' : 'F1'} ${tam} Tf ${cabecera ? '1 1 1' : '0 0 0'} rg 1 0 0 1 ${tx.toFixed(1)} ${ty.toFixed(1)} Tm (${esc(l)}) Tj ET\n`;
          }
          ty -= lead;
        }
      });
      y = y0;
    };
    nueva(true);
    const cab = dibujaFila(filas[0], 0, true);
    pinta(cab, null, true);
    for (let i = 1; i < filas.length; i++) {
      const fila = filas[i];
      if (!fila.length) { y -= lead; continue; }
      const r = dibujaFila(fila, i, false);
      if (y - r.alto < M + 14) { nueva(false); pinta(cab, null, true); }
      pinta(r, hj.fondos?.[i], false);
    }
    if (cont) { paginas.push({ W, H, cont, nombre: hj.nombre }); cont = ''; }
  }
  if (!paginas.length) paginas.push({ W: 595, H: 842, cont: '', nombre: '' });
  const objs = []; const add = (s) => { objs.push(s); return objs.length; };
  const catalogo = add(''), padre = add('');
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2o = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  paginas.forEach((p, n) => {
    // leyenda de colores arriba a la derecha: cuadradito de color + texto, alineada a la derecha
    let ley = ''; if (leyenda.length) { const tam = 7, gap = 10, piezas = leyenda.map(([k, t]) => ({ c: FONDO[k] || [1, 1, 1], t, w: 9 + ancho(t, tam, false) })); let x = p.W - 28 - piezas.reduce((a, z) => a + z.w + gap, -gap); for (const z of piezas) { ley += `${z.c.join(' ')} rg ${x.toFixed(1)} ${p.H - 22} 7 7 re f 0.5 G ${x.toFixed(1)} ${p.H - 22} 7 7 re S BT /F1 ${tam} Tf 0.2 g 1 0 0 1 ${(x + 10).toFixed(1)} ${p.H - 21} Tm (${esc(z.t)}) Tj ET\n`; x += z.w + gap; } }
    const pie = `${ley}${cabecera ? `BT /F2 8 Tf 0.25 g 1 0 0 1 28 ${p.H - 18} Tm (${esc(cabecera)}) Tj ET\n` : ''}BT /F1 7 Tf 0.4 g 1 0 0 1 28 14 Tm (${esc(`${titulo} - ${p.nombre}`)}) Tj ET BT /F1 7 Tf 0.4 g 1 0 0 1 ${p.W - 28 - 70} 14 Tm (${esc(`Pagina ${n + 1} de ${paginas.length}`)}) Tj ET\n`;
    const c = p.cont + pie;
    const cid = add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${padre} 0 R /MediaBox [0 0 ${p.W} ${p.H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2o} 0 R >> >> /Contents ${cid} 0 R >>`));
  });
  objs[catalogo - 1] = `<< /Type /Catalog /Pages ${padre} 0 R >>`;
  objs[padre - 1] = `<< /Type /Pages /Kids [${kids.map((x) => `${x} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalogo} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const u = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) u[i] = out.charCodeAt(i) & 255;
  return u;
}
