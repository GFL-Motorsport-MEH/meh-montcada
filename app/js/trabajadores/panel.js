// TEACHERS · Fichar › Panel del equipo (coordinación y dirección): quién ha fichado y quién no, calendario mensual y semanal de todo el equipo,
// horas extra en otro color, lo que hay que validar (extras), lo que hay que revisar (fichajes sin parar, faltas sin fichar, avisos de horario).
import { leerV, guardarV } from '../vista.js';
import { h, clear, cargando, toast, confirmar, fmtFecha, hoyISO } from '../ui.js';
import * as api from './api.js';
import { sel, tabla, cabecera, refrescar, drawer, campo } from '../academia/kit.js';
import { fmtHoras, nombreUsuario, horasEnterasDia, tramosTxt, isoDia, lunesDe, sumarDias, finDeMes, nombreMes, horaSeg, horasFichaje, NOM_FICHAJE } from './util.js';
import { calMes, calSemana } from './calendario.js';
import { abrirFicha } from './ficha.js';
import { horasContadas } from './jornada.js';

const SIN_CLASE = ['festivo', 'vacaciones', 'sin_clase'];
const kpi = (icono, t, v, sub, cls = '', attrs = {}) => h('div', { class: 'card tr-card tr-kpi', ...attrs }, h('span', { class: 'tr-kpi-ico', 'aria-hidden': 'true' }, icono), h('h3', {}, t), h('div', { class: `tr-saldo ${cls}` }, v), sub ? h('div', { class: 'small muted' }, sub) : null);
const ahoraMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const dtLocal = (ts) => { const d = new Date(ts); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

function corregir(j, nombre) {
  const d = drawer({ titulo: `Corregir fichaje · ${nombre}`, ancho: 440 });
  const ini = h('input', { type: 'datetime-local', value: dtLocal(j.inicio) }); const fin = h('input', { type: 'datetime-local', value: j.fin ? dtLocal(j.fin) : '' }); const nota = h('input', { type: 'text', value: j.nota || '', placeholder: 'Por ejemplo: se le olvidó parar, salió a las 20:30' });
  d.cuerpo.append(h('div', { class: 'form-section' }, campo('Inicio', ini), campo('Fin', fin, { req: true }), campo('Nota', nota, { full: true })),
    h('p', { class: 'small muted' }, 'Se vuelven a calcular las horas enteras de su horario que cubre esta jornada.'));
  const b = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    if (!ini.value || !fin.value) { toast('Pon el inicio y el fin.', 'error'); return; }
    b.disabled = true;
    try { const n = await api.corregirJornada(j.id, new Date(ini.value).toISOString(), new Date(fin.value).toISOString(), nota.value); toast(`Corregido. Cuentan ${n} hora${n === 1 ? '' : 's'} entera${n === 1 ? '' : 's'}.`); d.cerrar(); refrescar(); } catch (ex) { toast(ex.message, 'error'); b.disabled = false; }
  } }, 'Guardar');
  d.pie.append(b, h('button', { class: 'btn ghost', type: 'button', onclick: d.cerrar }, 'Cancelar'));
}

export async function renderPanel(view, ctx) {
  clear(view, cargando());
  const yo = ctx.state.perfil; const hoy = hoyISO(); const gestiona = ctx.ve('tr_contrato') && ctx.edita('tr_contrato');
  let mes = leerV('trab.panel.mes', hoy.slice(0, 7)); let vista = leerV('trab.panel.vista', 'mes'); let sem = lunesDe(hoy); let dia = hoy; let quien = leerV('trab.panel.persona', '');
  const curso = ctx.cursoActual();
  const eq = (await api.usuarios().catch(() => [])).filter((u) => u.activo !== false);
  const [horarios, fich, jors, abiertas, pend, avisos, primero, marcas] = await Promise.all([
    Promise.all(eq.map((u) => api.horarioDe(u.id).catch(() => []))), api.fichajes(`${mes}-01`, finDeMes(mes)).catch(() => []), api.jornadas(`${mes}-01`, finDeMes(mes)).catch(() => []),
    api.jornadasAbiertas().catch(() => []), api.fichajesPendientes().catch(() => []), api.avisosHorario().catch(() => []), api.primerFichaje().catch(() => null), curso ? api.calendarioDias(curso.id).catch(() => []) : []]);
  // el equipo que ficha: quien tiene horario o ya ha fichado
  const hay = new Set([...fich, ...jors, ...abiertas, ...pend].map((x) => x.profile_id));
  const personas = eq.map((u, i) => ({ u, hor: horarios[i] })).filter((p) => p.hor.length || hay.has(p.u.id));
  if (!personas.some((p) => p.u.id === quien)) quien = '';
  const nombreDe = new Map(eq.map((u) => [u.id, nombreUsuario(u)]));
  const festivo = (f) => marcas.some((m) => m.fecha === f && SIN_CLASE.includes(m.tipo));
  const del = (p) => (quien ? p.u.id === quien : true);
  const esperadas = (p, f) => (festivo(f) ? [] : horasEnterasDia(p.hor, isoDia(f)));
  const fichadas = (p, f) => fich.filter((x) => x.profile_id === p.u.id && x.fecha === f && x.tipo === 'horario');
  const extras = (p, f) => fich.filter((x) => x.profile_id === p.u.id && x.fecha === f && x.tipo !== 'horario');
  const jDe = (p, f) => jors.filter((j) => j.profile_id === p.u.id && j.fecha === f);
  const estado = (p, f) => { // ok · parcial · falta · futuro · libre
    const e = esperadas(p, f).length; if (!e) return extras(p, f).length ? 'libre-extra' : 'libre';
    const hecho = fichadas(p, f).length || jDe(p, f).length; if (f > hoy) return 'futuro';
    if (hecho) return fichadas(p, f).length >= e ? 'ok' : 'parcial';
    return f === hoy ? 'pendiente' : (primero && f >= primero ? 'falta' : 'sin-datos');
  };

  // ---- hoy: quién ha fichado y quién no ----
  const filasHoy = personas.map((p) => { const e = esperadas(p, hoy); const ab = abiertas.find((j) => j.profile_id === p.u.id && j.fecha === hoy); const js = jDe(p, hoy).filter((j) => j.fin);
    const primeraHora = e[0] != null ? e[0] * 60 : null; const tarde = !ab && !js.length && primeraHora != null && ahoraMin() > primeraHora + 10;
    return { p, e, ab, js, tarde, cuentan: js.reduce((s, j) => s + horasContadas(j, p.hor, isoDia(hoy)).length, 0) }; });
  const esperadasHoy = filasHoy.filter((x) => x.e.length); const fichando = filasHoy.filter((x) => x.ab);
  const hanFichado = esperadasHoy.filter((x) => x.ab || x.js.length); const sinFichar = esperadasHoy.filter((x) => x.tarde);
  const extrasPend = pend; const horasPend = pend.reduce((s, f) => s + horasFichaje(f), 0);
  const viejas = abiertas.filter((j) => j.fecha < hoy);
  // faltas: días con horario pasados sin ficha ni jornada, solo desde que se usa el fichaje
  const faltas = [];
  if (primero) for (const p of personas) for (let f = (primero > `${mes}-01` ? primero : `${mes}-01`); f < hoy && f <= finDeMes(mes); f = sumarDias(f, 1)) if (estado(p, f) === 'falta') faltas.push({ p, f });
  const avisosAb = avisos.filter((a) => !a.resuelto);
  const aRevisar = viejas.length + faltas.length + avisosAb.length;

  const kpis = h('div', { class: 'tr-grid', 'data-t': 'kpis-panel' },
    kpi('🟢', 'Fichando ahora', String(fichando.length), fichando.map((x) => nombreUsuario(x.p.u).split(' ')[0]).join(', ') || 'Nadie en este momento'),
    kpi('📋', 'Han fichado hoy', `${hanFichado.length}/${esperadasHoy.length}`, esperadasHoy.length ? 'de las que tienen horario hoy' : 'Hoy nadie tiene horario', hanFichado.length === esperadasHoy.length ? 'tr-pos' : ''),
    kpi(sinFichar.length ? '🔴' : '✅', 'Sin fichar (ya deberían)', String(sinFichar.length), sinFichar.map((x) => nombreUsuario(x.p.u).split(' ')[0]).join(', ') || 'Todo en orden', sinFichar.length ? 'tr-neg' : ''),
    kpi('➕', 'Extras por validar', String(extrasPend.length), extrasPend.length ? `${fmtHoras(horasPend)} de 1to1 y sustituciones` : 'Nada pendiente', extrasPend.length ? 'tr-neg' : '', { 'data-t': 'kpi-validar' }),
    kpi(aRevisar ? '⚠️' : '✅', 'A revisar', String(aRevisar), aRevisar ? `${viejas.length} sin parar · ${faltas.length} sin fichar · ${avisosAb.length} avisos` : 'Nada que revisar', aRevisar ? 'tr-neg' : ''));

  const tablaHoy = h('div', { class: 'card', 'data-t': 'hoy' }, h('h3', { class: 'sub-titulo' }, `Hoy · ${new Date(hoy + 'T12:00:00Z').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}`),
    festivo(hoy) ? h('div', { class: 'banner warn', role: 'status' }, 'Hoy es un día sin clase en el calendario.') : null,
    tabla([
      { t: 'Persona', s: (x) => nombreUsuario(x.p.u), v: (x) => h('button', { class: 'link-btn', type: 'button', onclick: () => abrirFicha(ctx, x.p.u.id) }, nombreUsuario(x.p.u)) },
      { t: 'Horario de hoy', v: (x) => (x.e.length ? tramosTxt(x.e) : h('span', { class: 'muted' }, 'Sin horas enteras')) },
      { t: 'Estado', s: (x) => (x.ab ? 0 : x.js.length ? 1 : x.tarde ? 2 : 3), v: (x) => (x.ab ? h('span', { class: 'pill ok' }, `Fichando desde ${horaSeg(x.ab.inicio).slice(0, 5)}`) : x.js.length ? h('span', { class: 'pill ok' }, 'Ha fichado') : x.tarde ? h('span', { class: 'pill warn' }, 'Sin fichar') : x.e.length ? h('span', { class: 'pill' }, 'Aún no toca') : h('span', { class: 'muted' }, 'Libre')) },
      { t: 'Horas exactas', v: (x) => [...x.js.map((j) => `${horaSeg(j.inicio).slice(0, 5)}→${horaSeg(j.fin).slice(0, 5)}`), x.ab ? `${horaSeg(x.ab.inicio).slice(0, 5)}→…` : null].filter(Boolean).join(' · ') },
      { t: 'Cuentan', num: true, s: (x) => x.cuentan, v: (x) => (x.js.length ? fmtHoras(x.cuentan) : '') },
    ], filasHoy, { vacio: 'Todavía no hay personas con horario ni fichajes.' }));

  // ---- calendario del equipo (mes y semana) ----
  const zonaCal = h('div'); const zonaDet = h('div');
  const filtroP = sel([['', 'Todo el equipo'], ...personas.map((p) => [p.u.id, nombreUsuario(p.u)])], quien, { 'aria-label': 'Persona', onchange: (e) => { quien = e.target.value; guardarV('trab.panel.persona', quien); pintarCal(); pintarDet(); } });
  const celdaMes = (f) => { const ps = personas.filter(del); const es = ps.filter((p) => esperadas(p, f).length); const ok = es.filter((p) => ['ok', 'parcial'].includes(estado(p, f))); const ex = ps.reduce((s, p) => s + extras(p, f).reduce((a, x) => a + horasFichaje(x), 0), 0);
    const mal = es.filter((p) => estado(p, f) === 'falta'); const cls = !es.length ? '' : f > hoy ? 'futuro' : mal.length ? 'mal' : ok.length === es.length ? 'ok' : 'parcial';
    return h('span', { class: 'tr-cal-marcas' }, festivo(f) ? h('i', { class: 'tr-m fest', title: 'Sin clase' }, '🚫') : es.length ? h('i', { class: `tr-m eq ${cls}`, title: `${ok.length} de ${es.length} han fichado` }, f > hoy ? `${es.length}` : `${ok.length}/${es.length}`) : null, ex ? h('i', { class: 'tr-m ex', title: 'Horas extra fichadas' }, `+${ex} h`) : null); };
  const celdaSem = (p, f) => { const e = esperadas(p, f).length; const hch = fichadas(p, f).length; const ex = extras(p, f).reduce((s, x) => s + horasFichaje(x), 0); const st = estado(p, f);
    return h('td', { class: `tr-sem-td ${st}` }, e ? h('i', { class: 'tr-m eq ' + (st === 'ok' ? 'ok' : st === 'falta' ? 'mal' : st === 'parcial' ? 'parcial' : 'futuro'), title: `Horario ${tramosTxt(esperadas(p, f))}` }, f > hoy || st === 'pendiente' ? `${e} h` : `${hch}/${e} h`) : null, ex ? h('i', { class: 'tr-m ex' }, `+${ex} h`) : null); };
  const pintarCal = () => {
    guardarV('trab.panel.vista', vista);
    const barra = h('div', { class: 'tr-barra' }, ['mes', 'semana'].map((k) => h('button', { class: 'btn small' + (vista === k ? ' primary' : ' ghost'), type: 'button', onclick: () => { vista = k; pintarCal(); } }, k === 'mes' ? 'Mes' : 'Semana')), filtroP,
      vista === 'mes' ? h('input', { type: 'month', value: mes, 'aria-label': 'Mes', onchange: (e) => { if (e.target.value) { guardarV('trab.panel.mes', e.target.value); refrescar(); } } })
        : [h('button', { class: 'btn small ghost', type: 'button', onclick: () => { sem = sumarDias(sem, -7); if (sem.slice(0, 7) !== mes) { guardarV('trab.panel.mes', sem.slice(0, 7)); refrescar(); } else pintarCal(); } }, '‹'), h('strong', {}, `${fmtFecha(sem)} – ${fmtFecha(sumarDias(sem, 6))}`), h('button', { class: 'btn small ghost', type: 'button', onclick: () => { sem = sumarDias(sem, 7); if (sem.slice(0, 7) !== mes) { guardarV('trab.panel.mes', sem.slice(0, 7)); refrescar(); } else pintarCal(); } }, '›')]);
    const semana = () => { const dias = Array.from({ length: 7 }, (_, i) => sumarDias(sem, i));
      return h('div', { class: 'tr-tabla-sem' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, ''), dias.map((f) => h('th', { class: f === hoy ? 'hoy' : '' }, `${['L', 'M', 'X', 'J', 'V', 'S', 'D'][isoDia(f) - 1]} ${Number(f.slice(8))}`)))),
        h('tbody', {}, personas.filter(del).map((p) => h('tr', {}, h('th', {}, h('button', { class: 'link-btn', type: 'button', onclick: () => abrirFicha(ctx, p.u.id) }, nombreUsuario(p.u))), dias.map((f) => celdaSem(p, f))))))); };
    clear(zonaCal, barra, vista === 'mes' ? calMes(mes, celdaMes, { hoy, seleccionado: dia, onDia: (f) => { dia = f; pintarCal(); pintarDet(); } }) : semana(),
      h('div', { class: 'tr-leyenda' }, h('span', {}, h('i', { class: 'tr-m eq ok' }, 'n/n'), 'han fichado todos'), h('span', {}, h('i', { class: 'tr-m eq parcial' }, 'n/n'), 'faltan algunos'), h('span', {}, h('i', { class: 'tr-m eq mal' }, 'n/n'), 'sin fichar'), h('span', {}, h('i', { class: 'tr-m ex' }, '+n h'), 'horas extra (otro color)'), h('span', {}, h('i', { class: 'tr-m fest' }, '🚫'), 'sin clase')));
  };
  const pintarDet = () => {
    const ps = personas.filter(del);
    clear(zonaDet, vista === 'mes' ? h('div', { class: 'card tr-card' }, h('h3', {}, `Detalle · ${fmtFecha(dia)}`), tabla([
      { t: 'Persona', s: (p) => nombreUsuario(p.u), v: (p) => nombreUsuario(p.u) }, { t: 'Horario', v: (p) => (esperadas(p, dia).length ? tramosTxt(esperadas(p, dia)) : '—') },
      { t: 'Fichaje exacto', v: (p) => jDe(p, dia).map((j) => h('span', { style: 'margin-right:8px' }, `${horaSeg(j.inicio).slice(0, 5)}→${j.fin ? horaSeg(j.fin).slice(0, 5) : '…'}`, gestiona && j.fin ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => corregir(j, nombreUsuario(p.u)) }, 'Corregir') : null)) },
      { t: 'Estado', v: (p) => { const st = estado(p, dia); return h('span', { class: 'pill ' + (st === 'ok' ? 'ok' : st === 'falta' ? 'warn' : '') }, { ok: 'Fichado', parcial: 'Parcial', falta: 'Sin fichar', pendiente: 'Pendiente', futuro: 'Aún no', libre: 'Libre', 'libre-extra': 'Solo extras', 'sin-datos': '—' }[st]); } },
      { t: 'Extras', v: (p) => extras(p, dia).map((x) => `${NOM_FICHAJE[x.tipo]} ${x.hora_inicio.slice(0, 5)}–${x.hora_fin.slice(0, 5)}${x.validado_el ? ' ✔' : ' (por validar)'}`).join(' · ') },
    ], ps, { vacio: 'Sin personas.' })) : null);
  };

  // ---- totales del mes (barras) ----
  const tot = personas.map((p) => ({ p, ho: fich.filter((f) => f.profile_id === p.u.id && f.tipo === 'horario').reduce((s, f) => s + horasFichaje(f), 0), un: fich.filter((f) => f.profile_id === p.u.id && f.tipo === 'uno_a_uno').reduce((s, f) => s + horasFichaje(f), 0), su: fich.filter((f) => f.profile_id === p.u.id && f.tipo === 'sustitucion').reduce((s, f) => s + horasFichaje(f), 0) }));
  const mx = Math.max(1, ...tot.map((x) => x.ho + x.un + x.su)); const pc = (n) => `${(n / mx) * 100}%`;
  const barras = h('div', { class: 'card', 'data-t': 'barras' }, h('h3', { class: 'sub-titulo' }, `Horas fichadas · ${nombreMes(mes)}`),
    h('div', { class: 'tr-leyenda' }, h('span', {}, h('i', { class: 'tr-sw ho' }), 'Horario'), h('span', {}, h('i', { class: 'tr-sw un' }), '1to1'), h('span', {}, h('i', { class: 'tr-sw su' }), 'Sustituciones')),
    tot.some((x) => x.ho + x.un + x.su) ? h('div', { class: 'tr-barras' }, tot.map((x) => h('div', { class: 'tr-barra-fila', title: `${nombreUsuario(x.p.u)}: horario ${fmtHoras(x.ho)}, 1to1 ${fmtHoras(x.un)}, sustituciones ${fmtHoras(x.su)}` }, h('span', { class: 'tr-barra-nom' }, nombreUsuario(x.p.u)),
      h('span', { class: 'tr-barra-pista' }, h('i', { class: 'ho', style: `width:${pc(x.ho)}` }), h('i', { class: 'un', style: `width:${pc(x.un)}` }), h('i', { class: 'su', style: `width:${pc(x.su)}` })), h('strong', { class: 'tr-barra-val' }, fmtHoras(x.ho + x.un + x.su))))) : h('div', { class: 'muted' }, 'Nadie ha fichado este mes.'));

  // ---- validar y revisar ----
  const validar = h('div', { class: 'card', 'data-t': 'validar' }, h('h3', { class: 'sub-titulo' }, `Horas extra por validar${pend.length ? ` · ${pend.length}` : ''}`), tabla([
    { t: 'Persona', s: (f) => nombreDe.get(f.profile_id) || '', v: (f) => nombreDe.get(f.profile_id) || '—' }, { t: 'Día', s: (f) => f.fecha, v: (f) => fmtFecha(f.fecha) }, { t: 'Horas', v: (f) => `${f.hora_inicio.slice(0, 5)}–${f.hora_fin.slice(0, 5)} · ${fmtHoras(horasFichaje(f))}` },
    { t: 'Tipo', v: (f) => NOM_FICHAJE[f.tipo] }, { t: 'Motivo', v: (f) => f.motivo || '' },
    ...(gestiona ? [{ t: '', sin: true, v: (f) => h('span', {}, h('button', { class: 'btn small primary', type: 'button', onclick: async () => { try { await api.upd('tr_fichajes', f.id, { validado_por: yo.id, validado_el: new Date().toISOString() }); toast('Validado'); refrescar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Validar'), ' ',
      h('button', { class: 'btn small ghost', type: 'button', onclick: async () => { if (!await confirmar({ titulo: 'Quitar fichaje', texto: `${nombreDe.get(f.profile_id)} · ${fmtFecha(f.fecha)} ${f.hora_inicio.slice(0, 5)}–${f.hora_fin.slice(0, 5)}`, ok: 'Quitar', peligro: true })) return; try { await api.del('tr_fichajes', f.id); toast('Quitado'); refrescar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Quitar')) }] : []),
  ], pend, { vacio: 'No hay horas extra pendientes de validar.' }));
  const revisar = h('div', { class: 'card', 'data-t': 'revisar' }, h('h3', { class: 'sub-titulo' }, `A revisar${aRevisar ? ` · ${aRevisar}` : ''}`),
    viejas.length ? h('div', {}, h('h4', {}, 'Fichajes que no se pararon'), tabla([{ t: 'Persona', v: (j) => nombreDe.get(j.profile_id) || '—' }, { t: 'Empezó', v: (j) => `${fmtFecha(j.fecha)} ${horaSeg(j.inicio).slice(0, 5)}` },
      ...(gestiona ? [{ t: '', sin: true, v: (j) => h('button', { class: 'btn small', type: 'button', onclick: () => corregir(j, nombreDe.get(j.profile_id) || '') }, 'Corregir') }] : [])], viejas)) : null,
    faltas.length ? h('div', {}, h('h4', {}, `Días con horario sin fichar (desde el primer fichaje, ${fmtFecha(primero)})`), tabla([{ t: 'Persona', s: (x) => nombreUsuario(x.p.u), v: (x) => nombreUsuario(x.p.u) }, { t: 'Día', s: (x) => x.f, v: (x) => fmtFecha(x.f) }, { t: 'Horario', v: (x) => tramosTxt(esperadas(x.p, x.f)) }], faltas)) : null,
    h('h4', {}, 'Avisos de «mi horario no es correcto»'), tabla([
      { t: 'Fecha', s: (a) => a.created_at, v: (a) => fmtFecha(a.created_at.slice(0, 10)) }, { t: 'Persona', v: (a) => nombreDe.get(a.profile_id) || '—' }, { t: 'Qué dice', v: (a) => a.texto },
      { t: 'Estado', v: (a) => (a.resuelto ? h('span', { class: 'pill ok' }, 'Resuelto') : h('span', { class: 'pill warn' }, 'Pendiente')) },
      ...(gestiona ? [{ t: '', sin: true, v: (a) => (a.resuelto ? '' : h('button', { class: 'btn small', type: 'button', onclick: async () => { try { await api.upd('tr_horario_avisos', a.id, { resuelto: true, resuelto_at: new Date().toISOString(), resuelto_por: yo.id }); toast('Marcado como resuelto'); refrescar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Resuelto')) }] : []),
    ], avisos.slice(0, 30), { vacio: 'Nadie ha avisado de errores en su horario.' }),
    !primero ? h('p', { class: 'small muted' }, 'Todavía nadie ha fichado: cuando empiecen, aquí saldrán los días con horario sin fichar.') : null);

  clear(view, h('div', { style: 'display:flex; flex-direction:column; gap:12px', 'data-t': 'panel' }, cabecera('Panel del equipo', 'Quién ha fichado, quién no, las horas extra y lo que hay que validar o revisar.'), kpis, tablaHoy,
    h('div', { class: 'card', 'data-t': 'calendario-equipo' }, h('h3', { class: 'sub-titulo' }, `Calendario del equipo · ${nombreMes(mes)}`), zonaCal), zonaDet, validar, revisar, barras));
  pintarCal(); pintarDet();
}
