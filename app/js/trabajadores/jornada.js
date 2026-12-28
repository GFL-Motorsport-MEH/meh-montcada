// TEACHERS · Botones de iniciar y parar el fichaje. Se guarda la hora EXACTA de cada inicio y parada (tr_jornadas); a las horas extra
// y a la bolsa solo llegan las horas ENTERAS que están en el horario (y contrato) y que la jornada cubre de principio a fin (lo copia la base de datos a tr_fichajes).
import { h, clear, toast, hoyISO } from '../ui.js';
import * as api from './api.js';
import { horaDe, horaSeg, durTxt, horasEnterasDia, tramosTxt, fmtHoras } from './util.js';

const minLocal = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
// horas enteras que cuenta una jornada: del horario del día (filas de tr_horario_de), cubiertas de principio a fin
export function horasContadas(j, filas, dia) {
  const ini = minLocal(j.inicio); const fin = j.fin ? (new Date(j.fin).toDateString() === new Date(j.inicio).toDateString() ? minLocal(j.fin) : 1440) : minLocal(new Date());
  return horasEnterasDia(filas, dia).filter((g) => g < 23 && ini <= g * 60 && fin >= (g + 1) * 60);
}

// tarjeta con el botón: pasa `ver` = true para enseñarla sin botones (vista previa de otra persona)
export async function tarjetaJornada(ctx, { filasHoy, alCambiar, ver = false, persona = ctx.state.perfil.id }) {
  const hoy = hoyISO(); const dow = new Date(hoy + 'T12:00:00Z').getUTCDay() || 7;
  const [abiertas, deHoy] = await Promise.all([api.jornadasAbiertas().catch(() => []), api.jornadas(hoy, hoy).catch(() => [])]);
  const abierta = abiertas.find((j) => j.profile_id === persona) || null;
  const hoyMias = deHoy.filter((j) => j.profile_id === persona);
  const caja = h('div', { class: 'card tr-card tr-jornada' + (abierta ? ' activa' : '') });
  const timer = h('span', { class: 'tr-reloj' }, abierta ? durTxt(Date.now() - new Date(abierta.inicio).getTime()) : '00:00:00');
  if (abierta) {
    const t = setInterval(() => { if (!timer.isConnected) { clearInterval(t); return; } timer.textContent = durTxt(Date.now() - new Date(abierta.inicio).getTime()); }, 1000);
  }
  const esDeOtroDia = abierta && abierta.fecha !== hoy;
  const boton = ver ? null : abierta
    ? h('button', { class: 'btn tr-parar', type: 'button', onclick: async (e) => {
      e.target.disabled = true;
      try {
        const j = await api.pararJornada();
        const cuentan = horasContadas(j, filasHoy, new Date(j.fecha + 'T12:00:00Z').getUTCDay() || 7);
        toast(cuentan.length ? `Fichaje parado. Cuentan ${fmtHoras(cuentan.length)}: ${tramosTxt(cuentan)}` : 'Fichaje parado. Ninguna hora entera de tu horario queda cubierta, así que no suma horas.');
        alCambiar();
      } catch (ex) { toast(ex.message, 'error'); e.target.disabled = false; }
    } }, '■ Parar fichaje')
    : h('button', { class: 'btn primary tr-iniciar', type: 'button', onclick: async (e) => {
      e.target.disabled = true;
      try { const j = await api.iniciarJornada(); toast(`Fichaje iniciado a las ${horaSeg(j.inicio)}`); alCambiar(); } catch (ex) { toast(ex.message, 'error'); e.target.disabled = false; }
    } }, '▶ Iniciar fichaje');
  const horasHoy = horasEnterasDia(filasHoy, dow);
  clear(caja, h('h3', {}, 'Fichaje de hoy'),
    h('div', { class: 'tr-jornada-fila' },
      h('div', {}, abierta ? h('div', {}, h('span', { class: 'pill ok' }, 'Fichando'), ` desde las ${horaSeg(abierta.inicio)}${esDeOtroDia ? ' (de otro día: páralo y avisa a dirección)' : ''}`) : h('span', { class: 'muted' }, ver ? 'Sin fichaje en marcha.' : 'Pulsa al llegar y vuelve a pulsar al terminar.'), timer),
      boton),
    hoyMias.filter((j) => j.fin).length ? h('ul', { class: 'tr-lista', style: 'margin-top:8px' }, hoyMias.filter((j) => j.fin).map((j) => { const c = horasContadas(j, filasHoy, dow);
      return h('li', {}, h('span', {}, h('strong', {}, `${horaSeg(j.inicio)} → ${horaSeg(j.fin)}`), h('span', { class: 'muted' }, ` · exacto`)), h('span', { class: c.length ? 'pill ok' : 'pill' }, c.length ? `Cuenta ${fmtHoras(c.length)} · ${tramosTxt(c)}` : 'No suma horas')); })) : null,
    h('p', { class: 'small muted', style: 'margin-top:8px' }, horasHoy.length
      ? `Se guarda la hora exacta, pero solo cuentan para horas extra y bolsa las horas enteras de tu horario de hoy (${tramosTxt(horasHoy)}) que cubras de principio a fin.`
      : 'Hoy no tienes horas enteras en tu horario. Se guarda la hora exacta, pero no suma horas.'));
  return caja;
}
export { horaDe };
