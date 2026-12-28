// TEACHERS · Fichar. El horario sale de Academia › Horarios › Por profesora (tr_horario_de).
//  · Horario: solo se ficha lo que hay en el horario de ese día, en horas enteras (lo calcula la base de datos: tr_fichar_horario).
//  · 1to1 y sustituciones: hora de inicio, de fin (horas enteras) y motivo; son las horas extra del mes.
//  · «Mi horario no es correcto»: aviso a administración (le llega por email) por si falta algún cambio en Horarios.
// Dirección (ver «todo» en Contrato y horario) ve el resumen del mes de todo el equipo y los avisos de horario.
import { leerV, guardarV } from '../vista.js';
import { h, clear, cargando, toast, confirmar, fmtFecha, hoyISO } from '../ui.js';
import * as api from './api.js';
import { campo, sel, txt, fecha, tabla, cabecera, refrescar, drawer } from '../academia/kit.js';
import { hhmm, fmtHoras, nombreDia, NOM_FICHAJE, horasFichaje, esGestor, isoDia, lunesDe, sumarDias, horaSeg, horasEnterasDia, tramosTxt, finDeMes, nombreMes } from './util.js';
import { calMes, calSemana } from './calendario.js';
import { tarjetaJornada } from './jornada.js';
import { renderPanel } from './panel.js';
import { renderCuadrante } from './cuadrante.js';

const HORAS = Array.from({ length: 15 }, (_, i) => i + 8).map((n) => [`${String(n).padStart(2, '0')}:00`, `${n}:00`]);
const sumaTipo = (l, t) => l.filter((f) => f.tipo === t).reduce((s, f) => s + horasFichaje(f), 0);
const mesDe = (iso) => iso.slice(0, 7);
const restar = (iso, dias) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - dias); return d.toISOString().slice(0, 10); };

// «Mi horario no es correcto»: lo puede enviar cualquiera; a administración le llega un aviso por email
export function avisarHorario(ctx) {
  const d = drawer({ titulo: 'Mi horario no es correcto', ancho: 440 });
  const t = h('textarea', { rows: 6, placeholder: 'Qué falta o qué sobra. Por ejemplo: «Los jueves ya no doy el grupo de las 19:10; desde enero tengo coordinación los lunes de 15 a 16».' });
  d.cuerpo.append(h('p', { class: 'small muted' }, 'Tu horario sale de Academia › Horarios. Cuéntanos qué no está bien y dirección lo corregirá. Le llega un aviso por email.'), campo('Qué hay que cambiar', t, { full: true }));
  const b = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    if (!t.value.trim()) { toast('Escribe qué no está bien.', 'error'); return; }
    b.disabled = true;
    try { await api.ins('tr_horario_avisos', { texto: t.value.trim() }); toast('Aviso enviado a dirección'); d.cerrar(); refrescar(); } catch (ex) { toast(ex.message, 'error'); b.disabled = false; }
  } }, 'Enviar aviso');
  d.pie.append(b, h('button', { class: 'btn ghost', type: 'button', onclick: d.cerrar }, 'Cancelar'));
}

// 1to1 o sustitución: fecha, horas enteras y motivo
function ficharExtra(hoy) {
  const d = drawer({ titulo: 'Fichar 1to1 o sustitución', ancho: 440 });
  const F = { tipo: sel([['uno_a_uno', '1to1 (clase particular con bono)'], ['sustitucion', 'Sustitución']], 'uno_a_uno'), fecha: fecha(hoy, { max: hoy, min: restar(hoy, 31) }),
    ini: sel(HORAS, '17:00'), fin: sel(HORAS, '18:00'), motivo: txt('', { placeholder: 'Alumno del 1to1 o a quién sustituyes' }) };
  d.cuerpo.append(h('div', { class: 'form-section' }, campo('Tipo', F.tipo, { full: true }), campo('Día', F.fecha), campo('Desde', F.ini), campo('Hasta', F.fin), campo('Motivo', F.motivo, { full: true, req: true })),
    h('p', { class: 'small muted' }, 'Solo horas enteras. Son horas extra: se suman a final de mes.'));
  const b = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    if (!F.fecha.value) { toast('Elige el día.', 'error'); return; }
    if (F.fin.value <= F.ini.value) { toast('La hora de fin tiene que ser posterior a la de inicio.', 'error'); return; }
    if (!F.motivo.value.trim()) { toast('Escribe el motivo.', 'error'); return; }
    b.disabled = true;
    try { await api.ficharExtra(F.fecha.value, F.ini.value, F.fin.value, F.tipo.value, F.motivo.value.trim()); toast('Fichado'); d.cerrar(); refrescar(); } catch (ex) { toast(ex.message, 'error'); b.disabled = false; }
  } }, 'Fichar');
  d.pie.append(b, h('button', { class: 'btn ghost', type: 'button', onclick: d.cerrar }, 'Cancelar'));
}


export async function renderFichar(view, ctx) {
  const gestor = esGestor(ctx);
  let sub = gestor ? leerV('trab.fichar.sub', 'mi') : 'mi';
  if (!['mi', 'panel', 'cuadrante'].includes(sub)) sub = 'mi';
  const cont = h('div');
  const pestanas = gestor ? h('div', { class: 'tr-subtabs', role: 'tablist' }, [['mi', 'Mi fichaje'], ['panel', 'Panel del equipo'], ['cuadrante', 'Cuadrante anual de horas extra']].map(([k, t]) =>
    h('button', { class: 'tr-subtab' + (k === sub ? ' activa' : ''), type: 'button', role: 'tab', 'aria-selected': k === sub ? 'true' : 'false', 'data-sub': k, onclick: () => { guardarV('trab.fichar.sub', k); refrescar(); } }, t))) : null;
  clear(view, h('div', { style: 'display:flex; flex-direction:column; gap:12px' }, pestanas, cont));
  if (sub === 'panel') await renderPanel(cont, ctx); else if (sub === 'cuadrante') await renderCuadrante(cont, ctx); else await renderMiFichaje(cont, ctx);
}

async function renderMiFichaje(view, ctx) {
  clear(view, cargando());
  const yo = ctx.state.perfil; const hoy = hoyISO(); const gestiona = ctx.ve('tr_contrato') && ctx.edita('tr_contrato');
  let dia = leerV('trab.fichar.dia', hoy); if (dia > hoy || dia < restar(hoy, 31)) dia = hoy;
  const mes = leerV('trab.fichar.mes', mesDe(hoy)); let vista = leerV('trab.fichar.vista', 'mes'); let sem = lunesDe(hoy);
  const [fich, jors, avisos, horario] = await Promise.all([api.fichajes(`${mes}-01`, finDeMes(mes)), api.jornadas(`${mes}-01`, finDeMes(mes)).catch(() => []), api.avisosHorario().catch(() => []), api.horarioDe(yo.id).catch(() => [])]);
  const mios = fich.filter((f) => f.profile_id === yo.id); const misJ = jors.filter((j) => j.profile_id === yo.id);
  const ficha = mios.length > 0 || horario.length > 0 || misJ.length > 0 || !ctx.ve('tr_contrato');
  if (!ficha) { clear(view, cabecera('Mi fichaje', 'No tienes horario en Academia › Horarios: usa el Panel del equipo.')); return; }

  // ---- fichar mi horario de un día que olvidé (todo el horario de ese día) ----
  const zonaDia = h('div');
  async function pintarDia() {
    guardarV('trab.fichar.dia', dia);
    clear(zonaDia, cargando());
    let prev = []; let error = '';
    try { prev = await api.ficharHorario(dia, true); } catch (ex) { error = ex.message; }
    const yaHoy = await api.fichajes(dia, dia).then((l) => l.filter((f) => f.profile_id === yo.id)).catch(() => []);
    const hecho = (p) => yaHoy.some((f) => f.tipo === 'horario' && hhmm(f.hora_inicio) === hhmm(p.hora_inicio));
    const pendientes = prev.filter((p) => !hecho(p)); const total = pendientes.reduce((s, p) => s + horasFichaje(p), 0);
    const selDia = fecha(dia, { max: hoy, min: restar(hoy, 31), 'aria-label': 'Día', onchange: (e) => { if (e.target.value) { dia = e.target.value; pintarDia(); } } });
    const btn = h('button', { class: 'btn', type: 'button', disabled: !pendientes.length, onclick: async () => {
      btn.disabled = true;
      try { const r = await api.ficharHorario(dia, false); toast(r.length ? `Fichado: ${r.map((f) => `${hhmm(f.hora_inicio)}–${hhmm(f.hora_fin)}`).join(', ')}` : 'Ya estaba fichado'); refrescar(); } catch (ex) { toast(ex.message, 'error'); btn.disabled = false; }
    } }, pendientes.length ? `Fichar mi horario de ese día (${fmtHoras(total)})` : 'Ya está fichado');
    clear(zonaDia, h('div', { class: 'tr-barra' }, h('span', {}, 'Día: '), selDia, h('strong', {}, ` ${nombreDia(isoDia(dia))} ${fmtFecha(dia)}`)),
      error ? h('div', { class: 'banner warn', role: 'status' }, error) : h('ul', { class: 'tr-lista tr-fichar-prev' }, prev.map((p) => h('li', {}, h('span', {}, h('strong', {}, `${hhmm(p.hora_inicio)}–${hhmm(p.hora_fin)}`), h('span', { class: 'muted' }, ` · ${fmtHoras(horasFichaje(p))}`)),
        hecho(p) ? h('span', { class: 'pill ok' }, 'Fichado') : h('span', { class: 'pill' }, 'Sin fichar')))),
      error ? null : h('div', { class: 'tr-barra' }, btn),
      h('p', { class: 'small muted' }, 'Solo para días en los que se te olvidó fichar (hasta 31 días atrás): ficha las horas enteras de tu horario de ese día. El día a día se ficha con «Iniciar / Parar fichaje».'));
  }

  // ---- calendario de mis fichajes ----
  const zonaCal = h('div');
  const chips = (f) => { const hs = horasEnterasDia(horario, isoDia(f)); const ho = mios.filter((x) => x.fecha === f && x.tipo === 'horario').reduce((s, x) => s + horasFichaje(x), 0); const ex = mios.filter((x) => x.fecha === f && x.tipo !== 'horario').reduce((s, x) => s + horasFichaje(x), 0);
    const falta = f < hoy && hs.length && !ho && mios.length > 0 && !misJ.some((j) => j.fecha === f);
    return h('span', { class: 'tr-cal-marcas' }, hs.length ? h('i', { class: 'tr-m h', title: `Horario: ${tramosTxt(hs)}` }, `${hs.length} h`) : null, ho ? h('i', { class: 'tr-m ok', title: 'Horas de horario fichadas' }, `${ho} h ✔`) : null,
      ex ? h('i', { class: 'tr-m ex', title: 'Horas extra' }, `+${ex} h`) : null, falta ? h('i', { class: 'tr-m mal', title: 'Sin fichar' }, '✖') : null); };
  const pintarCal = () => {
    guardarV('trab.fichar.vista', vista);
    const sw = h('div', { class: 'tr-barra' }, ['mes', 'semana'].map((k) => h('button', { class: 'btn small' + (vista === k ? ' primary' : ' ghost'), type: 'button', onclick: () => { vista = k; pintarCal(); } }, k === 'mes' ? 'Mes' : 'Semana')),
      vista === 'semana' ? [h('button', { class: 'btn small ghost', type: 'button', onclick: () => { sem = sumarDias(sem, -7); pintarCal(); } }, '‹'), h('strong', {}, `${fmtFecha(sem)} – ${fmtFecha(sumarDias(sem, 6))}`), h('button', { class: 'btn small ghost', type: 'button', onclick: () => { sem = sumarDias(sem, 7); pintarCal(); } }, '›')] : null);
    const semanaCelda = (f) => h('div', { class: 'tr-sem-celda' }, chips(f), ...misJ.filter((j) => j.fecha === f).map((j) => h('div', { class: 'small' }, `${horaSeg(j.inicio).slice(0, 5)}→${j.fin ? horaSeg(j.fin).slice(0, 5) : '…'}`)),
      ...mios.filter((x) => x.fecha === f && x.tipo !== 'horario').map((x) => h('div', { class: 'small muted' }, `${NOM_FICHAJE[x.tipo]} ${hhmm(x.hora_inicio)}–${hhmm(x.hora_fin)}`)));
    clear(zonaCal, sw, vista === 'mes' ? calMes(mes, chips, { hoy }) : calSemana(sem, semanaCelda, { hoy }),
      h('div', { class: 'tr-leyenda' }, h('span', {}, h('i', { class: 'tr-m h' }, 'n h'), 'horas de tu horario'), h('span', {}, h('i', { class: 'tr-m ok' }, '✔'), 'fichado'), h('span', {}, h('i', { class: 'tr-m ex' }, '+'), 'horas extra (1to1, sustituciones)'), h('span', {}, h('i', { class: 'tr-m mal' }, '✖'), 'sin fichar')));
  };

  const filaFichaje = [
    { t: 'Día', s: (f) => f.fecha + hhmm(f.hora_inicio), v: (f) => `${fmtFecha(f.fecha)}` }, { t: 'Horas', v: (f) => `${hhmm(f.hora_inicio)}–${hhmm(f.hora_fin)}` },
    { t: 'Tipo', v: (f) => h('span', { class: 'pill' + (f.tipo === 'horario' ? '' : ' warn') }, NOM_FICHAJE[f.tipo] || f.tipo) },
    { t: 'Estado', v: (f) => (f.tipo === 'horario' ? '' : f.validado_el ? h('span', { class: 'pill ok' }, 'Validado') : h('span', { class: 'pill' }, 'Pendiente de validar')) },
    { t: 'Motivo', v: (f) => f.motivo || '' }, { t: 'Total', num: true, s: horasFichaje, v: (f) => fmtHoras(horasFichaje(f)) },
    { t: '', sin: true, v: (f) => (gestiona || (f.profile_id === yo.id && Date.now() - new Date(f.created_at).getTime() < 864e5)) ? h('button', { class: 'btn small ghost', type: 'button', title: gestiona ? 'Quitar este fichaje' : 'Deshacer (solo el mismo día)', onclick: async () => {
      if (!await confirmar({ titulo: 'Quitar fichaje', texto: `${fmtFecha(f.fecha)} ${hhmm(f.hora_inicio)}–${hhmm(f.hora_fin)} (${NOM_FICHAJE[f.tipo]})`, ok: 'Quitar', peligro: true })) return;
      try { await api.del('tr_fichajes', f.id); toast('Fichaje quitado'); refrescar(); } catch (ex) { toast(ex.message, 'error'); }
    } }, gestiona ? 'Quitar' : 'Deshacer') : '' },
  ];
  const sumaTipo = (l, t) => l.filter((f) => f.tipo === t).reduce((s, f) => s + horasFichaje(f), 0);
  const ho = sumaTipo(mios, 'horario'); const un = sumaTipo(mios, 'uno_a_uno'); const su = sumaTipo(mios, 'sustitucion');
  const selMes = h('input', { type: 'month', value: mes, max: mesDe(hoy), 'aria-label': 'Mes', onchange: (e) => { if (e.target.value) { guardarV('trab.fichar.mes', e.target.value); refrescar(); } } });
  const jornada = await tarjetaJornada(ctx, { filasHoy: horario, alCambiar: () => renderMiFichaje(view, ctx) });
  const misAvisos = avisos.filter((a) => a.profile_id === yo.id && !a.resuelto);
  clear(view, h('div', { style: 'display:flex; flex-direction:column; gap:12px' },
    cabecera('Mi fichaje', `Hola, ${yo.nombre || yo.email}. Inicia y para tu fichaje, y apunta tus 1to1 y sustituciones.`,
      h('button', { class: 'btn', type: 'button', onclick: () => ficharExtra(hoy) }, '+ 1to1 o sustitución'), h('button', { class: 'btn ghost', type: 'button', onclick: () => avisarHorario(ctx) }, 'Mi horario no es correcto')),
    jornada,
    h('div', { class: 'card' }, h('div', { class: 'tr-barra' }, h('h3', { class: 'sub-titulo', style: 'flex:1' }, `Mi calendario de ${nombreMes(mes)}`), selMes), h('div', { class: 'tr-totales' }, h('span', {}, 'Horario fichado: ', h('strong', {}, fmtHoras(ho))), h('span', {}, '1to1: ', h('strong', {}, fmtHoras(un))), h('span', {}, 'Sustituciones: ', h('strong', {}, fmtHoras(su))), h('span', {}, 'Horas extra del mes: ', h('strong', {}, fmtHoras(un + su)))), zonaCal),
    h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, 'Mis fichajes del mes'), tabla(filaFichaje, mios, { vacio: 'Todavía no has fichado nada este mes.' })),
    h('details', { class: 'card' }, h('summary', {}, 'Se me olvidó fichar un día'), zonaDia),
    misAvisos.length ? h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, 'Mis avisos de horario pendientes'), h('ul', { class: 'tr-lista' }, misAvisos.map((a) => h('li', {}, h('span', {}, `${fmtFecha(a.created_at.slice(0, 10))} · ${a.texto}`), h('span', { class: 'pill warn' }, 'Pendiente'))))) : null));
  pintarCal(); pintarDia();
}
