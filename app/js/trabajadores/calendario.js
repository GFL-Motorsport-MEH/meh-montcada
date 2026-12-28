// TEACHERS · Calendarios pequeños que comparten la página principal, Fichar y el panel de dirección:
// mes (lunes a domingo, con una celda por día) y semana (siete columnas). La celda la pinta quien llama.
import { h } from '../ui.js';
import { sumarDias, isoDia, lunesDe, finDeMes } from './util.js';

const DIAS_CAB = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
export const DIAS_LARGO = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

// celda(fecha, { fuera }) -> nodo | null · fuera = día de otro mes (se pinta apagado)
export function calMes(ym, celda, { seleccionado = null, onDia = null, hoy = null } = {}) {
  const ini = `${ym}-01`; const fin = finDeMes(ym);
  const desde = lunesDe(ini); const hasta = sumarDias(lunesDe(fin), 6);
  const celdas = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    const fuera = f < ini || f > fin;
    const cls = ['tr-cal-dia', fuera ? 'fuera' : '', f === hoy ? 'hoy' : '', f === seleccionado ? 'sel' : '', isoDia(f) > 5 ? 'finde' : ''].filter(Boolean).join(' ');
    celdas.push(h(onDia && !fuera ? 'button' : 'div', { class: cls, type: onDia && !fuera ? 'button' : null, 'data-fecha': f, onclick: onDia && !fuera ? () => onDia(f) : null },
      h('span', { class: 'tr-cal-num' }, String(Number(f.slice(8)))), fuera ? null : celda(f)));
  }
  return h('div', { class: 'tr-calmes' }, h('div', { class: 'tr-calmes-cab' }, DIAS_CAB.map((d) => h('span', {}, d))), h('div', { class: 'tr-calmes-cuerpo' }, celdas));
}

// semana que empieza en `lunes`: una columna por día con su cabecera y lo que devuelva celda(fecha)
export function calSemana(lunes, celda, { seleccionado = null, onDia = null, hoy = null } = {}) {
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  return h('div', { class: 'tr-calsem' }, dias.map((f, i) => h('div', { class: ['tr-calsem-col', f === hoy ? 'hoy' : '', f === seleccionado ? 'sel' : '', i > 4 ? 'finde' : ''].filter(Boolean).join(' ') },
    h(onDia ? 'button' : 'div', { class: 'tr-calsem-cab', type: onDia ? 'button' : null, onclick: onDia ? () => onDia(f) : null }, h('span', {}, DIAS_LARGO[i].slice(0, 3)), h('strong', {}, String(Number(f.slice(8))))),
    h('div', { class: 'tr-calsem-cuerpo' }, celda(f)))));
}
