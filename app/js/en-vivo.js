// Cambios en vivo: cuando otra persona guarda algo (una factura, un gasto, un alumno, el horario…), esta pantalla se
// actualiza sola al poco, sin moverse de donde estaba. Usa Supabase Realtime (solo llegan las filas que esta persona puede
// ver según sus permisos) y aquí solo se mira qué tabla cambió y quién lo hizo, no los datos.
// No se actualiza mientras se está escribiendo, con una ventana o un diálogo abierto, arrastrando algo o con la pestaña
// del navegador oculta: espera a que se pueda, para no perder lo que se está haciendo.
import { supabase } from './db.js';

const ESPERA = 1500; // ms desde el último cambio recibido hasta actualizar (para juntar varios cambios seguidos)
let canal = null; let temporizador = null; let pendiente = false; let yo = null; let alActualizar = null;
let ultimoPropio = 0; // instante del último guardado propio (sus avisos se ignoran: esta pantalla ya se refresca sola)

export const marcarCambioPropio = () => { ultimoPropio = Date.now(); };
// cualquier clic o tecla propia cuenta como «acabo de hacer algo» (para no refrescar por mis propios borrados)
document.addEventListener('click', marcarCambioPropio, true); document.addEventListener('keydown', marcarCambioPropio, true);

const ocupado = () => {
  const t = document.activeElement;
  const escribiendo = t && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file', 'color'].includes(t.type)));
  return document.hidden || escribiendo || !!document.querySelector('.overlay, .drawer, .dialog, .arrastrando, .ac-pop-edit');
};

function programar() {
  pendiente = true;
  clearTimeout(temporizador);
  temporizador = setTimeout(intentar, ESPERA);
}
async function intentar() {
  if (!pendiente) return;
  if (ocupado()) { temporizador = setTimeout(intentar, 2000); return; }
  pendiente = false;
  try { await alActualizar?.(); } catch (ex) { console.warn('No se ha podido actualizar en vivo', ex); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && pendiente) { clearTimeout(temporizador); temporizador = setTimeout(intentar, 300); } });

export function empezar(perfilId, actualizar) {
  parar();
  yo = perfilId; alActualizar = actualizar;
  if (typeof supabase?.channel !== 'function') return; // (pruebas sin servidor)
  try {
    canal = supabase.channel('cambios-en-vivo')
      .on('postgres_changes', { event: '*', schema: 'public' }, (p) => {
        const fila = p.new && Object.keys(p.new).length ? p.new : null;
        const quien = fila ? (p.eventType === 'INSERT' ? fila.created_by || fila.updated_by : fila.updated_by || fila.created_by) : null;
        if (quien && quien === yo) return; // es mío: ya se refrescó al guardarlo
        if (!quien && Date.now() - ultimoPropio < 4000) return; // borrado (no dice quién): si acabo de guardar yo, será mío
        programar();
      })
      .subscribe();
  } catch (ex) { console.warn('Sin cambios en vivo', ex); canal = null; }
}
export function parar() {
  clearTimeout(temporizador); pendiente = false;
  if (canal) { try { supabase.removeChannel(canal); } catch { /* ya cerrado */ } canal = null; }
}
