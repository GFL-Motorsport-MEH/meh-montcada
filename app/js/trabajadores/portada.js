// TEACHERS · Página principal de la profesora (lo primero que ve al entrar): su fichaje, su calendario y su horario general y del día,
// los grupos de ese día (con sus alumnos), los cumpleaños, los talleres que tocan según los grupos y el resumen de la bolsa de horas.
// Las horas extra se pagan a mes vencido (en diciembre se cobran las de noviembre). Dirección puede ver esta misma página «como» una profesora.
import { h, clear, cargando, hoyISO, fmtFecha, normalizar } from '../ui.js';
import * as api from './api.js';
import { cabecera, pillNivel, hhmm } from '../academia/kit.js';
import { cumpleEnAnio } from '../academia/cumpleanos.js';
import { TALLERES } from '../academia/talleres.js';
import { irA } from '../alumnos/util.js';
import { calMes } from './calendario.js';
import { tarjetaJornada } from './jornada.js';
import { abrir } from './documentos.js';
import { NOM_CONTRATO, NOM_TIPO_HORARIO, fmtHoras, claseSaldo, vigente, diasHasta, semana, horasHorario, comoFranjas, nombreUsuario, isoDia, mesSuma, finDeMes, nombreMes, horasEnterasDia, tramosTxt, horasFichaje , horasDeContrato } from './util.js';

const NOM_DOC = { nomina: 'Nómina', contrato: 'Contrato', certificado: 'Certificado', otro: 'Otro' };
const TALL = Object.fromEntries(TALLERES.map(([k, n, c]) => [k, { n, c }]));
const SIN_CLASE = ['festivo', 'vacaciones', 'sin_clase'];
const numNivel = (s) => Number(String(s || '').match(/\d/)?.[0]) || null;
const quiet = (p, v = []) => Promise.resolve(p).catch(() => v);

// persona: id del usuario cuya página se enseña (por defecto, el propio). Si es otro, es una vista previa de solo lectura para dirección.
export async function renderPortada(view, ctx, { persona = null, volver = null } = {}) {
  clear(view, cargando());
  const yo = ctx.state.perfil; const pid = persona || yo.id; const ver = pid !== yo.id;
  const hoy = hoyISO(); const mes = hoy.slice(0, 7); const curso = ctx.cursoActual();
  const conContrato = ctx.veAlgo('tr_contrato'); const conHoras = ctx.veAlgo('tr_horas'); const conDocs = ctx.veAlgo('ac_portal');
  const [horario, profes, grupos, alumnos, marcas, fich, movs, contratos, docs, usuarios, cfgT, fichasT, aulas] = await Promise.all([
    quiet(api.horarioDe(pid)), quiet(api.profesoras()), curso ? quiet(api.grupos(curso.id)) : [], quiet(api.alumnos()), curso ? quiet(api.calendarioDias(curso.id)) : [],
    quiet(api.fichajes(`${mesSuma(mes, -1)}-01`, finDeMes(mes))), conHoras ? quiet(api.horas()) : [], conContrato ? quiet(api.contratos()) : [], conDocs ? quiet(api.portalDocs()) : [],
    ver ? quiet(api.usuarios()) : [], curso ? quiet(api.configTalleres(curso.id), null) : null, quiet(api.fichasTaller()), quiet(api.aulas())]);
  const persona_ = ver ? usuarios.find((u) => u.id === pid) || { id: pid, nombre: 'Esta persona' } : yo;
  const miProf = profes.find((p) => p.profile_id === pid) || null;
  const mios = fich.filter((f) => f.profile_id === pid);
  const aulaDe = new Map(aulas.map((a) => [a.id, a.nombre]));
  const alumnoPor = new Map(alumnos.map((a) => [a.id, a]));
  const festivo = (f) => marcas.find((m) => m.fecha === f && SIN_CLASE.includes(m.tipo));
  let dia = hoy;

  // ---- piezas que dependen del día elegido ----
  const zonaCal = h('div'); const zonaDia = h('div', { style: 'display:contents' });
  const pintarCal = () => clear(zonaCal, calMes(mes, (f) => {
    const fest = festivo(f); const hs = horasEnterasDia(horario, isoDia(f)); const hecho = mios.some((x) => x.fecha === f && x.tipo === 'horario'); const extra = mios.some((x) => x.fecha === f && x.tipo !== 'horario');
    const falta = f < hoy && !fest && hs.length && !hecho && mios.length > 0;
    return h('span', { class: 'tr-cal-marcas' }, fest ? h('i', { class: 'tr-m fest', title: fest.nombre || fest.tipo }, '🚫') : hs.length ? h('i', { class: 'tr-m h', title: `Horario: ${tramosTxt(hs)}` }, `${hs.length} h`) : null,
      hecho ? h('i', { class: 'tr-m ok', title: 'Fichado' }, '✔') : null, extra ? h('i', { class: 'tr-m ex', title: 'Horas extra fichadas' }, '+') : null, falta ? h('i', { class: 'tr-m mal', title: 'Sin fichar' }, '✖') : null);
  }, { seleccionado: dia, hoy, onDia: (f) => { dia = f; pintarCal(); pintarDia(); } }));

  function pintarDia() {
    const dw = isoDia(dia); const fest = festivo(dia);
    const filas = horario.filter((f) => f.dia === dw);
    const hs = horasEnterasDia(horario, dw);
    const fichadoDia = mios.filter((f) => f.fecha === dia);
    // grupos de ese día (los de la profesora, con sesión ese día de la semana)
    const sesiones = [];
    for (const g of grupos) {
      if (g.activo === false || !miProf) continue;
      for (const s of g.sesiones || []) if (s.dia === dw && (s.profesora_id || g.profesora_id) === miProf.id) sesiones.push({ g, s });
    }
    sesiones.sort((a, b) => hhmm(a.s.hora_inicio).localeCompare(hhmm(b.s.hora_inicio)));
    const miembros = (g) => (g.miembros || []).filter((m) => !m.fecha_baja && (!m.fecha_alta || m.fecha_alta <= dia) && (!Array.isArray(m.dias) || !m.dias.length || m.dias.map(Number).includes(dw))
      && alumnoPor.get(m.alumno_id) && alumnoPor.get(m.alumno_id).estado !== 'baja').map((m) => alumnoPor.get(m.alumno_id))
      .sort((a, b) => `${a.apellidos} ${a.nombre}`.localeCompare(`${b.apellidos} ${b.nombre}`, 'es'));
    const abiertos = new Set();
    const listaGrupos = h('div', { class: 'tr-grupos-dia' });
    const pintarGrupos = () => clear(listaGrupos, ...(sesiones.length ? sesiones.map(({ g, s }) => {
      const al = miembros(g); const abierto = abiertos.has(`${g.id}${s.id}`);
      return h('div', { class: 'tr-grupo-dia' + (abierto ? ' abierto' : '') },
        h('button', { class: 'tr-grupo-cab', type: 'button', 'aria-expanded': abierto ? 'true' : 'false', onclick: () => { const k = `${g.id}${s.id}`; if (abiertos.has(k)) abiertos.delete(k); else abiertos.add(k); pintarGrupos(); } },
          h('strong', { class: 'tr-grupo-hora' }, `${hhmm(s.hora_inicio)}–${hhmm(s.hora_fin)}`), h('span', { class: 'tr-grupo-nom' }, g.nombre), pillNivel(g.nivel),
          h('span', { class: 'muted small' }, `${s.aula_id || g.aula_id ? aulaDe.get(s.aula_id || g.aula_id) || '' : ''}${al.length ? ` · ${al.length} alumno${al.length > 1 ? 's' : ''}` : ''}`), h('span', { class: 'tr-flecha', 'aria-hidden': 'true' }, abierto ? '▾' : '▸')),
        abierto ? h('ul', { class: 'tr-alumnos-dia' }, al.length ? al.map((a) => { const cumple = a.fecha_nacimiento && cumpleEnAnio(a.fecha_nacimiento, Number(dia.slice(0, 4))) === dia;
          return h('li', {}, h('button', { class: 'link-btn', type: 'button', title: 'Abrir la ficha del alumno', onclick: () => irA('al_ficha', a.id) }, `${a.apellidos}, ${a.nombre}`), cumple ? h('span', { class: 'pill warn', title: 'Cumple años hoy' }, '🎂') : null); })
          : h('li', { class: 'muted' }, 'Este grupo todavía no tiene alumnos.')) : null);
    }) : [h('div', { class: 'muted' }, miProf ? (fest ? 'Día sin clase.' : 'No tienes grupos este día.') : 'No hay una ficha de profesora asociada a este usuario en Academia › Horarios.')]));
    pintarGrupos();
    // cumpleaños de los alumnos de esos grupos
    const vistos = new Map();
    for (const { g } of sesiones) for (const a of miembros(g)) if (a.fecha_nacimiento && cumpleEnAnio(a.fecha_nacimiento, Number(dia.slice(0, 4))) === dia) (vistos.get(a.id) || vistos.set(a.id, { a, grupos: [] }).get(a.id)).grupos.push(g.nombre);
    const cumples = [...vistos.values()];
    // talleres que tocan ese día según los grupos
    const nombreTaller = (x) => { const ed = cfgT?.edicion; const fi = fichasT.find((f) => (ed == null || f.edicion === ed) && f.nivel === x.nivel && String(f.unidad) === String(x.unidad) && f.taller === x.taller); return fi?.nombre || ''; };
    const talleres = []; const ya = new Set();
    const zonaTalleres = h('div', { class: 'tr-lista' }, h('div', { class: 'muted' }, 'Cargando…'));
    api.planTalleresDia(curso?.id, dia).catch(() => []).then((plan) => {
      for (const { g, s } of sesiones) {
        const nv = numNivel(g.nivel); const col = normalizar(g.colegio || '');
        for (const x of plan) {
          const ok = x.nivel === nv && (x.variante === 'academia' ? g.modalidad === 'Kids' : g.modalidad === 'Extraescolar' && col.includes(normalizar(x.variante)));
          const k = `${g.id}|${x.id}`; if (!ok || ya.has(k)) continue; ya.add(k); talleres.push({ x, g, s });
        }
      }
      clear(zonaTalleres, ...(talleres.length ? talleres.map(({ x, g, s }) => h('div', { class: 'tr-taller', style: `--c:${TALL[x.taller]?.c || '#888'}` },
        h('strong', {}, TALL[x.taller]?.n || x.taller), x.unidad ? h('span', {}, ` · unidad ${x.unidad}`) : null, nombreTaller(x) ? h('span', { class: 'muted' }, ` · ${nombreTaller(x)}`) : null,
        h('div', { class: 'small muted' }, `${hhmm(s.hora_inicio)} · ${g.nombre}${x.nota ? ` · ${x.nota}` : ''}`))) : [h('div', { class: 'muted' }, sesiones.length ? 'Hoy no hay talleres para tus grupos.' : 'Sin grupos, sin talleres.')]));
    });
    const titulo = new Date(dia + 'T12:00:00Z').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    const cuenta = fichadoDia.filter((f) => f.tipo === 'horario');
    clear(zonaDia,
      h('div', { class: 'card tr-card', 'data-t': 'horario-dia' }, h('h3', {}, `Mi horario · ${titulo}${dia === hoy ? ' (hoy)' : ''}`),
        fest ? h('div', { class: 'banner warn', role: 'status' }, `Día sin clase: ${fest.nombre || fest.tipo}.`) : null,
        filas.length ? h('ul', { class: 'tr-lista' }, filas.map((f) => h('li', {}, h('span', {}, h('strong', {}, `${hhmm(f.hora_inicio)}–${hhmm(f.hora_fin)}`), h('span', { class: 'muted' }, ` · ${f.concepto || ''}`)),
          h('span', {}, h('span', { class: 'pill' + (f.tipo === 'uno_a_uno' ? ' warn' : '') }, f.tipo === 'clase' ? 'Clase' : f.tipo === 'jornada' ? 'Jornada' : NOM_TIPO_HORARIO[f.tipo] || f.tipo), f.fuera ? h('span', { class: 'pill warn', title: 'Extraescolar o empresa: cuenta ×1,5', style: 'margin-left:4px' }, '×1,5') : null)))) : h('div', { class: 'muted' }, 'Ese día no tienes nada en tu horario.'),
        hs.length ? h('p', { class: 'small', style: 'margin-top:8px' }, h('strong', {}, 'Cuentan para horas extra y bolsa: '), `${tramosTxt(hs)} (${fmtHoras(hs.length)} enteras).`) : null,
        cuenta.length ? h('p', { class: 'small' }, h('span', { class: 'pill ok' }, 'Fichado'), ` ${tramosTxt(cuenta.map((f) => Number(f.hora_inicio.slice(0, 2))))}`) : null),
      h('div', { class: 'card tr-card', 'data-t': 'grupos-dia', style: 'grid-column: span 2' }, h('h3', {}, `Mis grupos de este día${sesiones.length ? ` · ${sesiones.length}` : ''}`), listaGrupos,
        h('p', { class: 'small muted', style: 'margin-top:6px' }, 'Pincha en un grupo para ver sus alumnos y en un alumno para abrir su ficha.')),
      h('div', { class: 'card tr-card', 'data-t': 'cumples' }, h('h3', {}, '🎂 Cumpleaños de mis alumnos'),
        cumples.length ? h('ul', { class: 'tr-lista' }, cumples.map(({ a, grupos: gs }) => h('li', {}, h('span', {}, h('strong', {}, `${a.nombre} ${a.apellidos}`), h('span', { class: 'muted' }, ` · ${gs.join(', ')}`)),
          h('span', { class: 'pill warn' }, `${Number(dia.slice(0, 4)) - Number(a.fecha_nacimiento.slice(0, 4))} años`)))) : h('div', { class: 'muted' }, 'Ese día no cumple años ningún alumno de tus grupos.')),
      h('div', { class: 'card tr-card', 'data-t': 'talleres' }, h('h3', {}, '🎨 Talleres de este día'), zonaTalleres));
  }

  // ---- resumen de la bolsa de horas y de las extra (se pagan a mes vencido) ----
  const extraDe = (ym) => mios.filter((f) => f.tipo !== 'horario' && f.fecha.slice(0, 7) === ym).reduce((s, f) => s + horasFichaje(f), 0);
  const saldo = movs.filter((m) => m.profile_id === pid).reduce((s, m) => s + Number(m.horas), 0);
  const ant = mesSuma(mes, -1); const sig = mesSuma(mes, 1);
  const nomMes = (ym) => new Date(ym + '-15').toLocaleDateString('es-ES', { month: 'long' });
  const bolsa = h('div', { class: 'card tr-card', 'data-t': 'bolsa' }, h('h3', {}, 'Mi bolsa de horas y extras'),
    h('div', { class: 'tr-bolsa' },
      h('div', {}, h('div', { class: `tr-saldo ${claseSaldo(saldo)}` }, fmtHoras(saldo, true)), h('div', { class: 'small muted' }, saldo > 0 ? 'Bolsa de horas a tu favor' : saldo < 0 ? 'Bolsa de horas: debes horas' : 'Bolsa de horas')),
      h('div', {}, h('div', { class: 'tr-saldo' }, fmtHoras(extraDe(ant))), h('div', { class: 'small muted' }, `Extras de ${nomMes(ant)} · se cobran en ${nomMes(mes)}`)),
      h('div', {}, h('div', { class: 'tr-saldo' }, fmtHoras(extraDe(mes))), h('div', { class: 'small muted' }, `Extras de ${nomMes(mes)} (hasta hoy) · se cobrarán en ${nomMes(sig)}`))),
    h('p', { class: 'small muted', style: 'margin-top:8px' }, `Las horas extra (1to1 y sustituciones) se pagan a mes vencido: en ${nomMes(mes)} se cobran las de ${nomMes(ant)}.`));

  // ---- horario general y contrato ----
  const hh = horasHorario(horario); const fr = comoFranjas(horario.filter((f) => f.tipo !== 'uno_a_uno'));
  const cs = contratos.filter((c) => c.profile_id === pid); const vig = vigente(cs, hoy); const fin = vig?.fecha_fin ? diasHasta(vig.fecha_fin, hoy) : null;
  const general = h('div', { class: 'card tr-card', style: 'grid-column: 1 / -1', 'data-t': 'horario-general' }, h('h3', {}, `Mi horario general${fr.length ? ` · ${fmtHoras(hh.contrato)} de contrato a la semana${hh.uno ? ` + ${fmtHoras(hh.uno)} de 1to1` : ''}` : ''}`),
    fr.length ? semana(fr) : h('div', { class: 'muted' }, 'No hay horario registrado. Si te falta algo, avisa en Fichar › «Mi horario no es correcto».'));
  const contrato = conContrato ? h('div', { class: 'card tr-card' }, h('h3', {}, 'Mi contrato'),
    vig ? h('dl', { class: 'tr-datos' }, h('dt', {}, 'Contrato'), h('dd', {}, NOM_CONTRATO[vig.tipo] || vig.tipo), vig.categoria ? [h('dt', {}, 'Puesto'), h('dd', {}, vig.categoria)] : null,
      h('dt', {}, 'Jornada'), h('dd', {}, `${vig.jornada === 'completa' ? 'Completa' : 'Parcial'}${horasDeContrato(vig, hh) ? ` · ${fmtHoras(horasDeContrato(vig, hh))} a la semana` : ''}`),
      h('dt', {}, 'Desde'), h('dd', {}, fmtFecha(vig.fecha_inicio)), h('dt', {}, 'Hasta'), h('dd', {}, vig.fecha_fin ? `${fmtFecha(vig.fecha_fin)}${fin <= 60 ? ` (en ${fin} días)` : ''}` : 'Sin fecha de fin'))
      : h('div', { class: 'muted' }, cs.some((c) => c.pendiente_validar) ? 'Tu contrato está pendiente de validar por dirección.' : 'No hay ningún contrato en vigor registrado.'),
    h('div', { style: 'margin-top:8px' }, h('a', { class: 'link-btn', href: '#/tr_contrato' }, 'Ver contrato y horario →'))) : null;
  const dd = docs.filter((d) => d.profile_id === pid).slice(0, 4);
  const documentos = conDocs ? h('div', { class: 'card tr-card' }, h('h3', {}, 'Mis últimos documentos'),
    dd.length ? h('ul', { class: 'tr-lista' }, dd.map((x) => h('li', {}, h('span', {}, h('strong', {}, x.titulo), h('span', { class: 'muted' }, ` · ${NOM_DOC[x.tipo] || x.tipo}${x.periodo ? ' · ' + x.periodo : ''}`)),
      h('button', { class: 'btn small', type: 'button', onclick: () => abrir(x.ruta, x.titulo) }, 'Abrir')))) : h('div', { class: 'muted' }, 'Todavía no tienes documentos.'),
    h('div', { style: 'margin-top:8px' }, h('a', { class: 'link-btn', href: '#/tr_documentos' }, 'Ver todos mis documentos →'))) : null;

  const jornada = await tarjetaJornada(ctx, { filasHoy: horario, ver, persona: pid, alCambiar: () => renderPortada(view, ctx, { persona, volver }) });
  const nombre = nombreUsuario(persona_);
  const cab = cabecera(ver ? `Así ve su página ${nombre}` : `Hola, ${nombre}`, new Date(hoy + 'T12:00:00Z').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
    volver ? h('button', { class: 'btn', type: 'button', onclick: volver }, '← Volver a la vista general') : null);
  clear(view, h('div', { style: 'display:flex; flex-direction:column; gap:12px', 'data-t': 'portada' }, cab,
    ver ? h('div', { class: 'banner warn', role: 'status' }, 'Vista previa de solo lectura: esto es lo que ve ella al entrar. Los botones de fichaje no funcionan aquí.') : null,
    h('div', { class: 'tr-grid tr-portada-arriba' }, jornada, bolsa),
    h('div', { class: 'tr-grid tr-portada-medio' }, h('div', { class: 'card tr-card', 'data-t': 'calendario' }, h('h3', {}, `Calendario · ${nombreMes(mes)}`), zonaCal,
      h('div', { class: 'tr-leyenda' }, h('span', {}, h('i', { class: 'tr-m h' }, 'n h'), 'horas de tu horario'), h('span', {}, h('i', { class: 'tr-m ok' }, '✔'), 'fichado'), h('span', {}, h('i', { class: 'tr-m ex' }, '+'), 'extra'), h('span', {}, h('i', { class: 'tr-m fest' }, '🚫'), 'sin clase'))), zonaDia),
    general, h('div', { class: 'tr-grid' }, contrato, documentos)));
  pintarCal(); pintarDia();
}
