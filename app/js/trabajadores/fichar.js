// TEACHERS · Fichar. El horario sale de Academia › Horarios › Por profesora (tr_horario_de).
//  · Horario: solo se ficha lo que hay en el horario de ese día, en horas enteras (lo calcula la base de datos: tr_fichar_horario).
//  · 1to1 y sustituciones: hora de inicio, de fin (horas enteras) y motivo; son las horas extra del mes.
//  · «Mi horario no es correcto»: aviso a administración (le llega por email) por si falta algún cambio en Horarios.
// Dirección (ver «todo» en Contrato y horario) ve el resumen del mes de todo el equipo y los avisos de horario.
import { leerV, guardarV } from '../vista.js';
import { h, clear, cargando, toast, confirmar, fmtFecha, hoyISO } from '../ui.js';
import * as api from './api.js';
import { campo, sel, txt, fecha, tabla, cabecera, refrescar, drawer } from '../academia/kit.js';
import { hhmm, fmtHoras, personasVisibles, nombreUsuario, nombreDia, NOM_FICHAJE, horasFichaje } from './util.js';

const HORAS = Array.from({ length: 15 }, (_, i) => i + 8).map((n) => [`${String(n).padStart(2, '0')}:00`, `${n}:00`]);
const sumaTipo = (l, t) => l.filter((f) => f.tipo === t).reduce((s, f) => s + horasFichaje(f), 0);
const mesDe = (iso) => iso.slice(0, 7);
const finDeMes = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const nombreMes = (ym) => new Date(ym + '-15').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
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
  clear(view, cargando());
  const yo = ctx.state.perfil;
  const hoy = hoyISO();
  const veTodos = ctx.ve('tr_contrato'); const gestiona = veTodos && ctx.edita('tr_contrato');
  let dia = leerV('trab.fichar.dia', hoy); if (dia > hoy || dia < restar(hoy, 31)) dia = hoy;
  let mes = leerV('trab.fichar.mes', mesDe(hoy));
  let verPersona = leerV('trab.fichar.persona', yo.id);
  const [personas, fich, avisos] = await Promise.all([personasVisibles(ctx, api, ['tr_contrato']), api.fichajes(`${mes}-01`, finDeMes(mes)), api.avisosHorario().catch(() => [])]);
  if (!personas.some((u) => u.id === verPersona)) verPersona = yo.id;
  const nombreDe = new Map(personas.map((u) => [u.id, nombreUsuario(u)]));
  const mios = fich.filter((f) => f.profile_id === yo.id);
  // dirección que no tiene horario en Academia no ficha: ve solo el equipo (si tiene horario o ya ha fichado, también ve lo suyo)
  const ficha = !veTodos || mios.length > 0 || (await api.horarioDe(yo.id).catch(() => [])).length > 0;

  // ---- fichar mi horario de un día ----
  const zonaDia = h('div');
  async function pintarDia() {
    guardarV('trab.fichar.dia', dia);
    clear(zonaDia, cargando());
    let prev = []; let error = '';
    try { prev = await api.ficharHorario(dia, true); } catch (ex) { error = ex.message; }
    const yaHoy = await api.fichajes(dia, dia).then((l) => l.filter((f) => f.profile_id === yo.id)).catch(() => []);
    const hecho = (p) => yaHoy.some((f) => f.tipo === 'horario' && hhmm(f.hora_inicio) === hhmm(p.hora_inicio));
    const pendientes = prev.filter((p) => !hecho(p));
    const total = pendientes.reduce((s, p) => s + horasFichaje(p), 0);
    const selDia = fecha(dia, { max: hoy, min: restar(hoy, 31), 'aria-label': 'Día', onchange: (e) => { if (e.target.value) { dia = e.target.value; pintarDia(); } } });
    const btn = h('button', { class: 'btn primary', type: 'button', disabled: !pendientes.length, onclick: async () => {
      btn.disabled = true;
      try { const r = await api.ficharHorario(dia, false); toast(r.length ? `Fichado: ${r.map((f) => `${hhmm(f.hora_inicio)}–${hhmm(f.hora_fin)}`).join(', ')}` : 'Ya estaba fichado'); refrescar(); } catch (ex) { toast(ex.message, 'error'); btn.disabled = false; }
    } }, pendientes.length ? `Fichar mi horario (${fmtHoras(total)})` : 'Ya está fichado');
    clear(zonaDia, h('div', { class: 'tr-barra' }, h('span', {}, 'Día: '), selDia, h('strong', {}, ` ${nombreDia(new Date(dia + 'T12:00:00Z').getUTCDay() || 7)} ${fmtFecha(dia)}`)),
      error ? h('div', { class: 'banner warn', role: 'status' }, error)
        : h('ul', { class: 'tr-lista tr-fichar-prev' }, prev.map((p) => h('li', {}, h('span', {}, h('strong', {}, `${hhmm(p.hora_inicio)}–${hhmm(p.hora_fin)}`), h('span', { class: 'muted' }, ` · ${fmtHoras(horasFichaje(p))}`)),
          hecho(p) ? h('span', { class: 'pill ok' }, 'Fichado') : h('span', { class: 'pill' }, 'Sin fichar')))),
      error ? null : h('div', { class: 'tr-barra' }, btn),
      h('p', { class: 'small muted' }, 'Se ficha tu horario de ese día tal como está en Horarios, en horas enteras (las clases a la media hora como el Excel y cada tramo empieza a la hora en punto). Los 1to1 se fichan aparte.'));
  }

  // ---- mis fichajes del mes ----
  const filaFichaje = (conPersona) => [
    ...(conPersona ? [{ t: 'Persona', v: (f) => nombreDe.get(f.profile_id) || '—', s: (f) => nombreDe.get(f.profile_id) || '' }] : []),
    { t: 'Día', s: (f) => f.fecha + hhmm(f.hora_inicio), v: (f) => `${fmtFecha(f.fecha)}` },
    { t: 'Horas', v: (f) => `${hhmm(f.hora_inicio)}–${hhmm(f.hora_fin)}` },
    { t: 'Tipo', v: (f) => h('span', { class: 'pill' + (f.tipo === 'horario' ? '' : ' warn') }, NOM_FICHAJE[f.tipo] || f.tipo) },
    { t: 'Motivo', v: (f) => f.motivo || '' },
    { t: 'Total', num: true, s: horasFichaje, v: (f) => fmtHoras(horasFichaje(f)) },
    { t: '', sin: true, v: (f) => (gestiona || (f.profile_id === yo.id && Date.now() - new Date(f.created_at).getTime() < 864e5)) ? h('button', { class: 'btn small ghost', type: 'button', title: gestiona ? 'Quitar este fichaje' : 'Deshacer (solo el mismo día)', onclick: async () => {
      if (!await confirmar({ titulo: 'Quitar fichaje', texto: `${fmtFecha(f.fecha)} ${hhmm(f.hora_inicio)}–${hhmm(f.hora_fin)} (${NOM_FICHAJE[f.tipo]})`, ok: 'Quitar', peligro: true })) return;
      try { await api.del('tr_fichajes', f.id); toast('Fichaje quitado'); refrescar(); } catch (ex) { toast(ex.message, 'error'); }
    } }, gestiona ? 'Quitar' : 'Deshacer') : '' },
  ];
  const totales = (l) => { const ho = sumaTipo(l, 'horario'), un = sumaTipo(l, 'uno_a_uno'), su = sumaTipo(l, 'sustitucion'); return { ho, un, su, extra: un + su }; };
  const selMes = h('input', { type: 'month', value: mes, max: mesDe(hoy), 'aria-label': 'Mes', onchange: (e) => { if (e.target.value) { guardarV('trab.fichar.mes', e.target.value); refrescar(); } } });
  const tm = totales(mios);
  const partes = [
    ficha
      ? cabecera('Fichar', `Hola, ${yo.nombre || yo.email}. Ficha tu horario, tus 1to1 y las sustituciones.`,
        h('button', { class: 'btn', type: 'button', onclick: () => ficharExtra(hoy) }, '+ 1to1 o sustitución'),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => avisarHorario(ctx) }, 'Mi horario no es correcto'))
      : cabecera('Fichajes del equipo', `Los fichajes de todo el equipo, mes a mes. ${nombreMes(mes)}.`, selMes),
    ...(ficha ? [
      h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, 'Mi horario'), zonaDia),
      h('div', { class: 'card' }, h('div', { class: 'tr-barra' }, h('h3', { class: 'sub-titulo', style: 'flex:1' }, `Mis fichajes de ${nombreMes(mes)}`), selMes),
        h('div', { class: 'tr-totales' }, h('span', {}, 'Horario: ', h('strong', {}, fmtHoras(tm.ho))), h('span', {}, '1to1: ', h('strong', {}, fmtHoras(tm.un))), h('span', {}, 'Sustituciones: ', h('strong', {}, fmtHoras(tm.su))),
          h('span', {}, 'Horas extra del mes: ', h('strong', {}, fmtHoras(tm.extra)))),
        tabla(filaFichaje(false), mios, { vacio: 'Todavía no has fichado nada este mes.' })),
    ] : []),
  ];
  const misAvisos = avisos.filter((a) => a.profile_id === yo.id && !a.resuelto);
  if (misAvisos.length && !veTodos) partes.push(h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, 'Mis avisos de horario pendientes'), h('ul', { class: 'tr-lista' }, misAvisos.map((a) => h('li', {}, h('span', {}, `${fmtFecha(a.created_at.slice(0, 10))} · ${a.texto}`), h('span', { class: 'pill warn' }, 'Pendiente'))))));

  // ---- dirección: resumen del equipo y avisos ----
  if (veTodos) {
    const filas = personas.map((u) => ({ u, ...totales(fich.filter((f) => f.profile_id === u.id)) })).filter((x) => x.ho || x.un || x.su || x.u.id === verPersona);
    const det = h('div');
    const selP = sel(personas.map((u) => [u.id, nombreUsuario(u)]), verPersona, { 'aria-label': 'Persona', onchange: (e) => { verPersona = e.target.value; pintarDet(); } });
    const pintarDet = () => { guardarV('trab.fichar.persona', verPersona); selP.value = verPersona; clear(det, tabla(filaFichaje(false), fich.filter((f) => f.profile_id === verPersona), { vacio: 'Sin fichajes este mes.' })); };
    partes.push(h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, `Equipo · ${nombreMes(mes)}`),
      h('div', { class: 'tr-barras' }, filas.length ? [
        h('div', { class: 'tr-leyenda' }, h('span', {}, h('i', { class: 'tr-sw ho' }), 'Horario'), h('span', {}, h('i', { class: 'tr-sw un' }), '1to1'), h('span', {}, h('i', { class: 'tr-sw su' }), 'Sustituciones')),
        ...filas.map((x) => { const mx = Math.max(1, ...filas.map((y) => y.ho + y.un + y.su)); const pc = (n) => `${(n / mx) * 100}%`;
          return h('div', { class: 'tr-barra-fila', title: `${nombreUsuario(x.u)}: horario ${fmtHoras(x.ho)}, 1to1 ${fmtHoras(x.un)}, sustituciones ${fmtHoras(x.su)}` },
            h('span', { class: 'tr-barra-nom' }, nombreUsuario(x.u)),
            h('span', { class: 'tr-barra-pista' }, h('i', { class: 'ho', style: `width:${pc(x.ho)}` }), h('i', { class: 'un', style: `width:${pc(x.un)}` }), h('i', { class: 'su', style: `width:${pc(x.su)}` })),
            h('strong', { class: 'tr-barra-val' }, fmtHoras(x.ho + x.un + x.su))); })] : null),
      tabla([
        { t: 'Persona', s: (x) => nombreUsuario(x.u), v: (x) => h('button', { class: 'link-btn', type: 'button', onclick: () => { verPersona = x.u.id; pintarDet(); } }, nombreUsuario(x.u)) },
        { t: 'Horario fichado', num: true, s: (x) => x.ho, v: (x) => fmtHoras(x.ho) },
        { t: '1to1', num: true, s: (x) => x.un, v: (x) => fmtHoras(x.un) },
        { t: 'Sustituciones', num: true, s: (x) => x.su, v: (x) => fmtHoras(x.su) },
        { t: 'Horas extra (1to1 + sust.)', num: true, s: (x) => x.extra, v: (x) => h('strong', {}, fmtHoras(x.extra)) },
      ], filas, { vacio: 'Nadie ha fichado este mes.' }),
      h('div', { class: 'tr-barra', style: 'margin-top:10px' }, h('span', {}, 'Ver los fichajes de: '), selP), det));
    pintarDet();
    const abiertos = avisos.filter((a) => !a.resuelto);
    partes.push(h('div', { class: 'card' }, h('h3', { class: 'sub-titulo' }, `Avisos de horario${abiertos.length ? ` · ${abiertos.length} sin resolver` : ''}`),
      tabla([
        { t: 'Fecha', s: (a) => a.created_at, v: (a) => fmtFecha(a.created_at.slice(0, 10)) },
        { t: 'Persona', v: (a) => nombreDe.get(a.profile_id) || '—' },
        { t: 'Qué dice', v: (a) => a.texto },
        { t: 'Estado', v: (a) => (a.resuelto ? h('span', { class: 'pill ok' }, 'Resuelto') : h('span', { class: 'pill warn' }, 'Pendiente')) },
        ...(gestiona ? [{ t: '', sin: true, v: (a) => (a.resuelto ? '' : h('button', { class: 'btn small', type: 'button', onclick: async () => {
          try { await api.upd('tr_horario_avisos', a.id, { resuelto: true, resuelto_at: new Date().toISOString(), resuelto_por: yo.id }); toast('Marcado como resuelto'); refrescar(); } catch (ex) { toast(ex.message, 'error'); }
        } }, 'Resuelto')) }] : []),
      ], avisos.slice(0, 50), { vacio: 'Nadie ha avisado de errores en su horario.' }),
      h('p', { class: 'small muted' }, 'El horario se corrige en Academia › Horarios › Por profesora.')));
  }
  clear(view, h('div', { style: 'display:flex; flex-direction:column; gap:12px' }, ...partes));
  if (ficha) pintarDia();
}
