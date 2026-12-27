// Utilidades de Recogidas: la clase del colegio va en Notas (observaciones) como «Clase: 5ºA»; si falta se calcula por el año de nacimiento.
import { h, normalizar } from '../ui.js';
import * as api from './api.js';

export const claseDe = (obs) => { const m = /(?:^|\n)\s*Clase\s*:\s*([^\n]*)/i.exec(obs || ''); return m ? m[1].trim() : ''; };
// pone o cambia «Clase: X» en las notas sin tocar el resto del texto
export function conClase(obs, valor) {
  const v = String(valor || '').trim(); const t = obs || '';
  if (/(^|\n)\s*Clase\s*:[^\n]*/i.test(t)) return t.replace(/(^|\n)(\s*)Clase\s*:[^\n]*/i, (_, a, b) => (v ? `${a}${b}Clase: ${v}` : a)).replace(/^\n+/, '').trim() || null;
  return v ? (t.trim() ? `Clase: ${v}\n${t}` : `Clase: ${v}`) : (t || null);
}
// curso del colegio estimado por el año de nacimiento (en el curso 2026.27: nacidos en 2023 → Infantil 3, 2020 → 1º Primaria, 2014 → 1º ESO)
export function claseCalculada(fnac, cursoNombre) {
  const y0 = Number(String(cursoNombre || '').slice(0, 4)); const nac = Number(String(fnac || '').slice(0, 4));
  if (!y0 || !nac) return '';
  const n = y0 - nac;
  if (n >= 3 && n <= 5) return `Infantil ${n}`;
  if (n >= 6 && n <= 11) return `${n - 5}º Primaria`;
  if (n >= 12 && n <= 15) return `${n - 11}º ESO`;
  return '';
}
// { texto, calculada }: lo escrito a mano manda; si no, el calculado
export function claseAlumno(obs, alumno, cursoNombre) {
  const a = claseDe(obs); if (a) return { texto: a, calculada: false };
  const c = claseCalculada(alumno?.fecha_nacimiento, cursoNombre);
  return { texto: c, calculada: !!c };
}
// enlace a una carpeta de OneDrive: abrir si hay, y enlazar o cambiar si se puede editar
// refrescar (opcional): vuelve a leer la carpeta para enlazar archivos nuevos o cambiados (botón «🔄 Refrescar carpeta»)
export function botonCarpeta({ url, editor, titulo, guardar, refrescar = null }) {
  const caja = h('span', { class: 'ac-fila', style: 'gap:6px;flex-wrap:nowrap' });
  const pintar = (u) => {
    caja.replaceChildren(
      u ? h('a', { class: 'btn small', href: u, target: '_blank', rel: 'noopener noreferrer', title: `Abrir la carpeta de OneDrive de ${titulo}` }, '📁 Carpeta OneDrive') : null,
      u && refrescar && editor ? (() => { const b = h('button', { class: 'btn small', type: 'button', title: 'Volver a mirar en la carpeta por archivos nuevos o actualizados y enlazarlos con su alumno', onclick: async () => {
        b.disabled = true; const t = b.textContent; b.textContent = '🔄 Leyendo…';
        try { await refrescar(); } finally { b.disabled = false; b.textContent = t; }
      } }, '🔄 Refrescar carpeta'); return b; })() : null,
      editor ? h('button', { class: 'btn small ghost', type: 'button', title: u ? 'Cambiar el enlace de la carpeta' : `Enlazar la carpeta de OneDrive de ${titulo}`, onclick: async () => {
        const nuevo = window.prompt(`Enlace de la carpeta de OneDrive (${titulo}). Déjalo vacío para quitarlo.`, u || '');
        if (nuevo === null) return;
        const limpio = nuevo.trim();
        if (limpio && !/^https:\/\//i.test(limpio)) { window.alert('El enlace debe empezar por https://'); return; }
        await guardar(limpio || null); u = limpio || null; pintar(u);
      } }, u ? '✎' : '📁 Enlazar carpeta') : (u ? null : h('span', { class: 'muted small' }, 'Sin carpeta enlazada')));
  };
  pintar(url || null);
  return caja;
}

// ---- «📄 Documentos base»: las autorizaciones en blanco (recogida, salida de menores, salidas del centro, imágenes…) para imprimir.
// ambito: recogidas | extraescolares | salidas; los «general» salen en todas. Las que haya en el futuro se suben desde aquí (Storage) o
// se enlazan desde OneDrive (ruta «od:<id>»). Tabla ac_plantillas.
export const AMBITOS = [['recogidas', 'Recogidas'], ['extraescolares', 'Extraescolares'], ['salidas', 'Salida menores'], ['general', 'Todas las pestañas']];
export function botonPlantillas(ambito, editor) {
  return h('button', { class: 'btn small', type: 'button', title: 'Documentos base en blanco para imprimir', onclick: () => abrirPlantillas(ambito, editor) }, '📄 Documentos base');
}
async function abrirPlantillas(ambito, editor) { (await import('./plantillas_doc.js')).abrirPlantillas(ambito, editor); }

// ---- Qué sale en la pestaña Recogidas: las recogidas de tarde y las extraescolares de los colegios donde de verdad vamos a buscar
// a los niños (Montcada: Mas Rampinyo). Las extraescolares de los demás colegios (Elvira Cuyas, Fedac…) son clases en el propio
// colegio: salen solo en Extraescolares. Por centro de la academia.
export const COLEGIOS_RECOGEMOS = { montcada: ['Mas Rampinyo'] };
export const esRecogida = (r) => r.servicio !== 'extraescolar' || (COLEGIOS_RECOGEMOS[api.centroCarpetas()] || []).some((c) => normalizar(c) === normalizar(r.centro));
