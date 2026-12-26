// ALUMNOS · Business: alumnos cuya empresa paga el curso. Informe de progreso según el MCER (objetivos a 2 años), pruebas online
// (formularios «Business Reports»), asistencia (CRM + hojas de firma FUNDAE) e impresión para la empresa. Todo se recalcula solo (business-calc.js).
import { h, clear, cargando, toast, confirmar, hoyISO, fmtFecha, leerHojaArchivo } from '../ui.js';
import * as api from './api.js';
import { campo, sel, txt, area, fecha, numero, drawer, cabecera, tabla, guardarBoton, buscadorAlumno, nombreAlumno, pill } from '../academia/kit.js';
import { leerV, guardarV } from '../vista.js';
import * as subcapas from '../subcapas.js';
import { AREAS, momentosDe, porcentajes, banda, objetivos, actual, cursoDe, resumenAsistencia, fechasDeClase, leerCRM, notasDeRespuesta, redaccionDe, enunciadoWriting, finDe, aniosDe, corteDe } from './business-calc.js';
import { FORMULARIOS_URL } from '../config.js';
import { crearAnexo } from './business-anexo.js';
import { prepararFirma } from './business-firma.js';

const pc = (x) => (x === null || x === undefined ? '—' : `${Math.round(x)} %`);
const dec = (x) => (x === null ? '—' : `${x.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`);
const MCER = [['Comprensión auditiva', 'Comprende exposiciones extensas y líneas argumentales complejas sobre temas razonablemente conocidos.'],
  ['Comprensión lectora', 'Lee con autonomía artículos e informes, adaptando la estrategia de lectura a cada texto.'],
  ['Interacción oral', 'Interactúa con fluidez y espontaneidad suficientes para conversar con hablantes nativos sin esfuerzo para ambas partes.'],
  ['Expresión oral', 'Presenta descripciones claras y detalladas y defiende un punto de vista con ventajas e inconvenientes.'],
  ['Expresión escrita', 'Escribe textos claros y detallados (correos, informes) que sintetizan información y argumentan.'],
  ['Gramática y léxico', 'Buen control gramatical, sin errores que causen malentendidos, y léxico variado.']];
// Niveles del Marco (resumen propio), para situar el B2 en el informe
const NIVELES = [['A1 · Acceso', 'Entiende y usa expresiones cotidianas muy básicas.'], ['A2 · Plataforma', 'Se comunica en tareas sencillas y habituales.'],
  ['B1 · Umbral', 'Se desenvuelve en la mayoría de situaciones conocidas de trabajo y viajes.'], ['B2 · Avanzado (objetivo)', 'Trabaja en inglés con soltura: reuniones, llamadas, informes y argumentación.'],
  ['C1 · Dominio operativo', 'Usa el idioma con flexibilidad y precisión en entornos exigentes.'], ['C2 · Maestría', 'Comprende y se expresa con una facilidad muy próxima a la nativa.']];
const TEXTOS = {
  presentacion: (n, e) => [`En My English House entendemos la formación en idiomas como una inversión, y toda inversión merece poder medirse. Este informe recoge de forma clara y objetiva el recorrido de ${n || 'nuestro alumno'} en el programa de inglés B2${e ? ` patrocinado por ${e}` : ''}: de dónde parte, a dónde queremos llegar y cómo avanza en cada etapa.`,
    'Nuestro método combina grupos reducidos, práctica comunicativa orientada al entorno profesional y un seguimiento continuo del profesorado. Cada resultado que aparece aquí procede de pruebas, registros de asistencia y observaciones del curso.'],
  duracion: 'Para obtener cualquier nivel se necesitan dos años, y así está hecha nuestra programación: los objetivos de este informe se plantean para el conjunto de los dos años.',
  mcer: 'El Marco Común Europeo de Referencia para las Lenguas (MCER), del Consejo de Europa, es el estándar con el que se describen los niveles de idiomas en Europa. Define seis niveles, de A1 a C2, según lo que la persona es capaz de hacer con el idioma. Todo nuestro programa, desde las pruebas hasta los objetivos, toma este marco como referencia.',
  inicial: 'Antes de trazar el camino hay que saber desde dónde se sale. La evaluación inicial analiza cinco áreas (gramática y vocabulario, comprensión lectora, comprensión auditiva, expresión escrita y expresión oral) para obtener una fotografía completa del nivel de partida, detectar puntos fuertes y decidir en qué conviene poner el foco.',
  objetivos: 'El nivel B2 es un salto cualitativo: supone pasar de «defenderse» en inglés a trabajar con él. Como cualquier nivel del MCER, requiere dos años de formación, y así está diseñada la programación, con un objetivo intermedio a mitad de camino. Los objetivos se fijan a partir del resultado inicial de cada alumno, para que sean ambiciosos y a la vez alcanzables.',
  seguimiento: 'El progreso no se deja para el final. Cada trimestre revisamos resultados, participación y trabajo autónomo, y ajustamos el plan de acción. Así la empresa y el alumno pueden ver la evolución mientras ocurre.',
  asistencia: 'La constancia es la base del aprendizaje de un idioma. La asistencia se controla por partida doble: en el sistema de la academia y en las hojas de firma que se presentan a FUNDAE.',
  final: 'La acreditación final compara el punto de partida con los resultados de cierre y resume, con datos, el aprovechamiento de la formación.',
  sinFinal: 'La acreditación se emite con las pruebas de cierre. Hasta entonces, la evolución se recoge en el apartado de seguimiento.',
  duracionPeriodo: 'Para obtener cualquier nivel se necesitan dos años, y así está hecha nuestra programación. Este curso cubre un periodo concreto y el informe mide el avance dentro de él.',
  objetivosPeriodo: 'El nivel B2 es un salto cualitativo: supone pasar de «defenderse» en inglés a trabajar con él. Como cualquier nivel del MCER, requiere dos años de formación. Este curso cubre una parte de ese camino: se parte del resultado inicial y al final se mide cuánto se ha avanzado.',
};
const VALORACION = [['participacion', 'Participación'], ['autonomo', 'Trabajo autónomo'], ['evolucion', 'Evolución (MCER)'], ['fuertes', 'Puntos fuertes'], ['mejora', 'Foco de mejora'], ['plan', 'Plan de acción']];
let informe = null; // qué informe se está viendo/imprimiendo (índice del momento); null = el último con resultados
let verDias = false;
let conFirma = true;
const DIRECTORA = 'María Gómez Peñafiel · Directora';
// entidad que imparte la formación y firma el informe
const ENTIDAD = 'MIMAG English SL · NIF B22652960 · Calle Salvador Dalí 8, 08110 Montcada i Reixac';

const TAREA_CORRECCION = 'https://claude.ai/scheduled-task/trig_01PCeCnjvJqMHU4XmLxQ8mWh';
const SVG = 'http://www.w3.org/2000/svg';
const s = (tag, attrs, texto) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (texto !== undefined) e.textContent = texto; return e; };
function grafico(momentos, intentos, meta) {
  const W = 760, H = 230, X = (i) => 40 + (i * (W - 70)) / Math.max(1, momentos.length - 1), Y = (v) => 15 + ((100 - v) * (H - 50)) / 100;
  const g = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'bs-graf', role: 'img', 'aria-label': 'Evolución del resultado global' });
  for (const v of [0, 25, 50, 75, 100]) g.append(s('line', { x1: 40, x2: W - 30, y1: Y(v), y2: Y(v), class: 'bs-eje' }), s('text', { x: 32, y: Y(v) + 4, 'text-anchor': 'end' }, v));
  g.append(s('line', { x1: 40, x2: W - 30, y1: Y(meta), y2: Y(meta), class: 'bs-meta' }), s('text', { x: W - 30, y: Y(meta) - 5, 'text-anchor': 'end', class: 'bs-meta-t' }, `objetivo ${meta} %`));
  const pts = [];
  momentos.forEach((m, i) => {
    g.append(s('text', { x: X(i), y: H - 8, 'text-anchor': 'middle' }, m.corto));
    const it = intentos.find((x) => x.anio === m.anio && x.momento === m.momento), v = it ? porcentajes(it).global : null;
    if (v !== null) pts.push([X(i), Y(v), v]);
  });
  if (pts.length > 1) g.append(s('polyline', { points: pts.map((p) => `${p[0]},${p[1]}`).join(' '), class: 'bs-linea' }));
  for (const [x, y, v] of pts) g.append(s('circle', { cx: x, cy: y, r: 5, class: 'bs-punto' }), s('text', { x, y: y - 10, 'text-anchor': 'middle', class: 'bs-val' }, `${v} %`));
  return g;
}
// gráfico pequeño de un área, con la misma escala y los mismos momentos que el global
function miniGrafico(titulo, k, momentos, intentos, meta) {
  const W = 240, H = 120, X = (i) => 30 + (i * (W - 45)) / Math.max(1, momentos.length - 1), Y = (v) => 16 + ((100 - v) * (H - 40)) / 100;
  const g = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'bs-graf', role: 'img', 'aria-label': `Evolución de ${titulo}` });
  for (const v of [0, 50, 100]) g.append(s('line', { x1: 30, x2: W - 10, y1: Y(v), y2: Y(v), class: 'bs-eje' }), s('text', { x: 24, y: Y(v) + 4, 'text-anchor': 'end' }, v));
  g.append(s('line', { x1: 30, x2: W - 10, y1: Y(meta), y2: Y(meta), class: 'bs-meta' }));
  const pts = [];
  momentos.forEach((m, i) => {
    if (i === 0 || i === momentos.length - 1) g.append(s('text', { x: X(i), y: H - 6, 'text-anchor': i ? 'end' : 'start' }, m.corto));
    const it = intentos.find((x) => x.anio === m.anio && x.momento === m.momento), v = it ? porcentajes(it)[k] : null;
    if (v !== null && v !== undefined) pts.push([X(i), Y(v), v]);
  });
  if (pts.length > 1) g.append(s('polyline', { points: pts.map((p) => `${p[0]},${p[1]}`).join(' '), class: 'bs-linea' }));
  for (const [x, y, v] of pts) g.append(s('circle', { cx: x, cy: y, r: 3.5, class: 'bs-punto' }), s('text', { x, y: y - 7, 'text-anchor': 'middle', class: 'bs-val' }, Math.round(v)));
  return h('figure', { class: 'bs-mini' }, h('figcaption', {}, titulo, h('small', {}, ` · objetivo ${meta} %`)), g);
}
function barra(titulo, valor, meta, hito) {
  return h('div', { class: 'bs-barra' }, h('span', {}, titulo),
    h('div', { class: 'bs-pista' }, h('div', { class: 'bs-relleno', style: `width:${valor ?? 0}%` }),
      hito !== null && hito !== undefined ? h('i', { class: 'bs-hito', style: `left:${hito}%`, title: `Objetivo intermedio: ${hito} %` }) : null,
      h('i', { class: 'bs-marca', style: `left:${meta}%`, title: `Objetivo: ${meta} %` })),
    h('strong', {}, pc(valor)));
}
const tabHtml = (cabeceras, filas, clase = '') => h('div', { class: 'bs-scroll' }, h('table', { class: 'bs-tabla ' + clase },
  h('thead', {}, h('tr', {}, cabeceras.map((c) => h('th', {}, c)))), h('tbody', {}, filas.map((f) => h('tr', f.clase ? { class: f.clase } : {}, f.map((c) => h('td', {}, c)))))));
const intro = (t) => h('p', { class: 'bs-intro' }, t);
const bloque = (titulo, ...c) => h('section', { class: 'card bs-bloque' }, h('h3', { class: 'sub-titulo' }, titulo), ...c);

export async function renderBusiness(view, ctx) {
  clear(view, cargando());
  const [alumnos, profes, lista, pruebas, formularios] = await Promise.all([api.alumnos(), api.profesoras(), api.business(), api.businessPruebas(), api.formulariosBusiness().catch(() => [])]);
  const editor = ctx.edita('al_business');
  let firma = await api.firmaURL().catch(() => null);
  const porId = new Map(alumnos.map((a) => [a.id, a]));
  const raiz = h('div', { class: 'bs' });
  clear(view, raiz);
  let id = leerV('al.business', '');
  const fallo = (ex) => toast(ex.message, 'error');
  const aLista = () => { informe = null; id = ''; guardarV('al.business', ''); pintar().catch(fallo); };
  subcapas.alOrigen(aLista); // pinchar otra vez «Business»: a la lista

  async function pintar() {
    const b = lista.find((x) => x.id === id);
    if (!b) return pintarLista();
    const [intentos, sesiones, evals] = await Promise.all([api.businessIntentos(b.id), api.businessSesiones(b.id), api.evaluaciones(b.alumno_id).catch(() => [])]);
    pintarInforme(b, porId.get(b.alumno_id), intentos, sesiones, evals);
  }

  // vista a pantalla completa del examen entregado, con su corrección
  function verExamen(titulo, it) {
    const texto = (t, v) => (v ? [h('h4', {}, t), h('div', { class: 'bs-redaccion' }, v)] : null);
    let n = 0;
    const preguntas = (it.definicion?.campos || []).map((c) => {
      if (c.tipo === 'seccion') return c.id === 'sec_writing' ? null : h('h3', {}, c.etiqueta);
      if (c.tipo === 'info') return [h('h4', {}, c.etiqueta || ''), h('div', { class: 'bs-redaccion' }, c.ayuda || '')];
      if (!c.correcta) return null;
      const r = it.respuestas?.[c.id], bien = r === c.correcta;
      return h('div', { class: 'bs-preg' }, h('p', {}, h('strong', {}, `${++n}. ${c.etiqueta} `), h('em', { class: bien ? 'bs-ok' : 'bs-mal' }, r === undefined ? 'Sin contestar' : bien ? '✓ Correcta' : '✗ Incorrecta')),
        h('ul', {}, (c.opciones || []).map((o) => h('li', { class: o === c.correcta ? 'bs-ok' : o === r ? 'bs-mal' : '' }, o, o === r ? ' ← respuesta del alumno' : '', o === c.correcta ? ' ✓' : ''))));
    });
    clear(raiz, cabecera(titulo, 'Examen del alumno',
      h('span', { class: 'al-noimp bs-acciones' }, h('button', { class: 'btn small ghost', type: 'button', onclick: () => subcapas.atras(() => pintar().catch(fallo)) }, '← Volver'),
        h('button', { class: 'btn small primary', type: 'button', onclick: imprimir }, 'Imprimir / PDF'))),
      bloque(titulo, h('div', { class: 'bs-examen' }, preguntas, h('h3', {}, 'Writing'), h('p', {}, enunciadoWriting(it.definicion?.campos)),
        texto('Texto del alumno', it.redaccion || 'Sin texto.'), texto('Texto corregido', it.correccion), texto('Comentarios del docente', it.observaciones))));
    window.scrollTo(0, 0);
  }
  function imprimir() {
    raiz.querySelectorAll('details.bs-trim:not(.al-noimp)').forEach((x) => { x.open = true; });
    document.body.classList.add('bs-imp');
    window.addEventListener('afterprint', () => document.body.classList.remove('bs-imp'), { once: true });
    window.print();
  }
  const enlaceForm = (f) => `${FORMULARIOS_URL}/${f.slug}`;
  const tablaPruebas = () => bloque('Pruebas (Formularios › Business Reports)', intro('Cada prueba tiene un único enlace para todos. Las preguntas y la respuesta correcta se editan en Formularios. Cuando alguien responda, entra en su informe y pulsa «Vincular respuesta».'),
    tabla([{ t: 'Prueba', v: (f) => f.titulo }, { t: 'Enlace', v: (f) => h('span', { class: 'bs-acciones' }, h('a', { href: enlaceForm(f), target: '_blank', rel: 'noopener' }, 'Abrir'),
      h('button', { class: 'btn small', type: 'button', onclick: () => copiar(enlaceForm(f)) }, 'Copiar enlace')) }], formularios, { vacio: 'No hay formularios en Business Reports.' }));

  // elegir cuál de las respuestas recibidas es la de este alumno para esta prueba
  async function vincular(b, m, it) {
    const [resp, usadas] = await Promise.all([api.respuestasDe(formularios.map((f) => f.id)), api.businessVinculadas()]);
    const al = porId.get(b.alumno_id);
    const plano = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const suyo = (r) => plano(r.datos?.nombre).includes(plano(al?.apellidos).split(' ')[0] || '—') ? 1 : 0;
    const libres = resp.filter((r) => !usadas.includes(r.id) && r.datos?.nombre && r.estado !== 'descartada' && (!r.alumno_id || r.alumno_id === b.alumno_id))
      .sort((x, y) => suyo(y) - suyo(x) || String(y.created_at).localeCompare(String(x.created_at)));
    const d = drawer({ titulo: `Vincular respuesta · ${m.titulo}`, ancho: 640 });
    const boton = (r) => h('button', { class: 'btn small', type: 'button', onclick: async () => {
        const f = formularios.find((x) => x.id === r.formulario_id);
        const speaking = pruebas.find((p) => p.clave === f.config?.business)?.definicion?.speaking || [];
        const puntos = { ...it?.puntos, ...notasDeRespuesta(f.campos, r.datos) };
        const fila = { respuesta_id: r.id, respuestas: r.datos, redaccion: redaccionDe(r.datos), definicion: { campos: f.campos, speaking }, puntos, fecha: String(r.created_at).slice(0, 10), entregada_at: r.created_at, estado: 'entregada', correccion: null, propuesta: null };
        try {
          if (it) await api.upd('al_business_intentos', it.id, fila);
          else await api.ins('al_business_intentos', { ...fila, business_id: b.id, alumno_id: b.alumno_id, anio: m.anio, momento: m.momento });
          await api.upd('ac_formulario_respuestas', r.id, { alumno_id: b.alumno_id, estado: 'procesada' });
          toast('Respuesta vinculada'); d.cerrar(); await pintar();
        } catch (ex) { fallo(ex); }
      } }, 'Vincular');
    d.cuerpo.append(libres.length ? h('ul', { class: 'al-lista' }, libres.map((r) => h('li', {},
      h('div', {}, h('strong', {}, r.datos?.nombre || '—'), h('br'), h('small', {}, [r.datos?.empresa, r.datos?.email].filter(Boolean).join(' · ')), h('br'),
        h('small', { class: 'muted' }, `${formularios.find((f) => f.id === r.formulario_id)?.titulo} · enviada el ${fmtFecha(String(r.created_at).slice(0, 10))}`)),
      h('span', { class: 'bs-acciones' }, boton(r), h('button', { class: 'btn small ghost', type: 'button', onclick: async (e) => {
        const li = e.target.closest('li');
        if (!await confirmar({ titulo: 'Descartar respuesta', texto: `La respuesta de ${r.datos?.nombre || 'sin nombre'} deja de ofrecerse para vincular. Sigue guardada en Formularios como descartada.`, ok: 'Descartar', peligro: true })) return;
        try { await api.upd('ac_formulario_respuestas', r.id, { estado: 'descartada' }); li.remove(); toast('Respuesta descartada'); } catch (ex) { fallo(ex); }
      } }, 'Descartar'))))) : h('p', { class: 'muted' }, 'No hay respuestas sin vincular.'));
  }

  // quita del informe la respuesta vinculada y todo lo puntuado en esa prueba; la respuesta vuelve a quedar libre en Formularios
  async function desvincular(it, d) {
    if (!await confirmar({ titulo: 'Desvincular la respuesta', texto: 'Se borran del informe todos los resultados de esta prueba: respuestas, Writing, Listening, Speaking y observaciones. La respuesta sigue en Formularios y se puede volver a vincular.', ok: 'Desvincular', peligro: true })) return;
    await api.upd('ac_formulario_respuestas', it.respuesta_id, { alumno_id: null, estado: 'nueva' });
    await api.upd('al_business_intentos', it.id, { respuesta_id: null, estado: 'pendiente', respuestas: null, redaccion: null, correccion: null, propuesta: null, definicion: null, puntos: {}, rubricas: {}, observaciones: null, fecha: null, entregada_at: null });
    d?.cerrar(); toast('Respuesta desvinculada'); await pintar();
  }

  async function pintarLista() {
    const todos = await Promise.all(lista.map(async (b) => ({ b, intentos: await api.businessIntentos(b.id), ses: await api.businessSesiones(b.id) })));
    clear(raiz, cabecera('Business', 'Alumnos cuya empresa paga el curso', editor ? h('button', { class: 'btn primary small', type: 'button', onclick: () => datos(null) }, '+ Añadir alumno') : null),
      tabla([{ t: 'Alumno', v: (x) => h('strong', {}, nombreAlumno(porId.get(x.b.alumno_id))) }, { t: 'Empresa', v: (x) => x.b.empresa || '—' },
        { t: 'Resultado actual', v: (x) => { const a = actual(x.intentos, momentosDe(aniosDe(x.b), x.b.tipo)).global; return a === null ? '—' : `${a} % · ${banda(a)}`; } },
        { t: 'Asistencia', v: (x) => dec(resumenAsistencia(x.ses, x.b, null, hoyISO()).crm.pct) },
        { t: 'Por corregir', num: true, v: (x) => x.intentos.filter((i) => i.estado === 'entregada').length || '' }],
      todos, { onClick: (x) => { id = x.b.id; guardarV('al.business', id); subcapas.entrar(aLista); pintar().catch(fallo); }, vacio: 'Todavía no hay alumnos de empresa.' }),
      tablaPruebas(), bloqueFirmas());
  }

  // firmas: se suben una vez y salen en los informes donde esa persona es docente
  const subeFirma = (texto, profeId, alTerminar, clase = 'btn small ghost') => {
    const inp = h('input', { type: 'file', accept: '.png,.jpg,.jpeg', hidden: true, 'aria-label': texto, onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { await api.subirFirma(await prepararFirma(f), profeId); toast('Firma guardada'); await alTerminar(); } catch (ex) { fallo(ex); }
    } });
    return [h('button', { class: clase, type: 'button', onclick: () => inp.click() }, texto), inp];
  };
  function bloqueFirmas() {
    if (!ctx.edita('al_business')) return null;
    const filas = profes.filter((p) => p.activa).map((p) => {
      const caja = h('span', { class: 'bs-acciones' });
      const pinta = async () => {
        const url = await api.firmaURL(p.id).catch(() => null);
        clear(caja, url ? h('img', { class: 'bs-firma-mini', src: url, alt: `Firma de ${p.nombre}` }) : h('span', { class: 'small muted' }, 'Sin firma'), subeFirma(url ? 'Cambiar' : 'Subir firma', p.id, pinta));
      };
      pinta();
      return h('li', {}, h('strong', {}, p.nombre), caja);
    });
    return bloque('Firmas del profesorado', intro('Sube una foto o escaneado de cada firma sobre papel blanco (PNG o JPG); el fondo se quita solo.'), h('ul', { class: 'al-lista' }, filas));
  }

  function datos(b) {
    const d = drawer({ titulo: b ? 'Datos del informe' : 'Añadir alumno de empresa', ancho: 520 });
    const F = { al: buscadorAlumno(alumnos, { valorId: b?.alumno_id, soloActivos: true }), emp: txt(b?.empresa), doc: sel(profes.filter((p) => p.activa || p.id === b?.docente_id).map((p) => [p.id, p.nombre]), b?.docente_id, { vacio: '—' }),
      coord: txt(b?.coordinacion || 'Paula Alcalá'), ini: fecha(b?.inicio || '2026-09-07'), fin: fecha(b ? finDe(b) : '2027-06-20'), tipo: sel([['anual', 'Anual (inicial, trimestres y final)'], ['periodo', 'Periodo concreto (solo inicial y final)']], b?.tipo || 'anual'), mf: numero(b?.min_fundae ?? 75, { step: '1' }), me: numero(b?.min_empresa ?? 85, { step: '1' }), ses: numero(b?.sesiones_anio ?? 70, { step: '1' }) };
    d.cuerpo.append(h('div', { class: 'form-section' }, b ? null : campo('Alumno', F.al, { full: true, req: true }), campo('Empresa', F.emp, { full: true }), campo('Docente', F.doc), campo('Coordinación', F.coord), campo('Tipo de curso', F.tipo, { full: true }), campo('Inicio del curso', F.ini), campo('Fin del curso', F.fin), campo('Sesiones del curso', F.ses), campo('Mínimo FUNDAE (%)', F.mf), campo('Objetivo empresa (%)', F.me)));
    d.pie.append(guardarBoton('Guardar', async () => {
      const a = b ? porId.get(b.alumno_id) : F.al.getAlumno();
      if (!a) { toast('Elige un alumno de la lista.', 'error'); return; }
      if (F.fin.value && F.fin.value <= (F.ini.value || '2026-09-07')) { toast('El fin del curso tiene que ser posterior al inicio.', 'error'); return; }
      const fila = { tipo: F.tipo.value || 'anual', fin: F.fin.value || null, alumno_id: a.id, empresa: F.emp.value.trim() || null, docente_id: F.doc.value || null, coordinacion: F.coord.value.trim() || null, inicio: F.ini.value || '2026-09-07', min_fundae: +F.mf.value || 75, min_empresa: +F.me.value || 85, sesiones_anio: +F.ses.value || 70 };
      try {
        if (b) { Object.assign(b, await api.upd('al_business', b.id, fila)); informe = null; }
        else { const n = await api.ins('al_business', fila); lista.push(n); id = n.id; guardarV('al.business', id); subcapas.entrar(aLista); }
        d.cerrar(); await pintar();
      } catch (ex) { fallo(ex); }
    }));
  }

  function corregir(b, m, it) {
    const d = drawer({ titulo: `${m.titulo} · resultados`, ancho: 640 });
    const def = it?.definicion || pruebas.find((p) => p.id === it?.prueba_id)?.definicion;
    const consigna = def?.campos ? enunciadoWriting(def.campos) : def?.writing;
    const F = { fecha: fecha(it?.fecha || hoyISO()), obs: area(it?.observaciones, { rows: 3 }) };
    F.corr = area(it?.correccion || it?.redaccion || '', { rows: 10, 'aria-label': 'Texto corregido' });
    const auto = ['uoe', 'read', 'listen'].map((k) => [k, numero(it?.puntos?.[k] ?? '', { step: '1' })]);
    const rub = (tipo, criterios) => criterios.map((c, i) => [c, sel([0, 1, 2, 3, 4, 5].map((n) => [String(n), String(n)]), it?.rubricas?.[tipo]?.[i] === undefined ? '' : String(it.rubricas[tipo][i]), { vacio: '—' })]);
    const W = rub('writing', ['Contenido y tarea', 'Organización', 'Registro y léxico', 'Corrección gramatical']);
    const S = rub('speaking', ['Fluidez y coherencia', 'Gama y corrección', 'Pronunciación', 'Interacción']);
    const cajaPropuesta = h('div', {});
    const pintaPropuesta = () => {
      const p = it?.propuesta;
      // la corrección se lanza a mano desde Claude («Ejecutar ahora» en la tarea): aquí se abre la tarea y se recoge el resultado
      const comprobar = async () => {
        const nuevo = (await api.businessIntentos(b.id)).find((x) => x.id === it.id);
        if (!nuevo?.propuesta) { toast('Todavía no está. Suele tardar unos minutos.'); return; }
        it.propuesta = nuevo.propuesta; pintaPropuesta();
      };
      const peticion = p || !it?.redaccion || !editor ? null : h('div', {},
        h('p', { class: 'small muted' }, 'Se abre la tarea en Claude (cuenta de Gustavo): pulsa «Ejecutar ahora», espera unos minutos y vuelve aquí.'),
        h('span', { class: 'bs-acciones' }, h('a', { class: 'btn small primary', href: TAREA_CORRECCION, target: '_blank', rel: 'noopener' }, 'Proponer corrección'),
          h('button', { class: 'btn small', type: 'button', onclick: () => comprobar().catch(fallo) }, 'Comprobar si ya está')));
      clear(cajaPropuesta, p ? h('div', { class: 'bs-propuesta' }, h('strong', {}, `Nota propuesta por Claude: ${(p.writing || []).reduce((a, c) => a + c, 0)} / 20`), h('p', {}, p.comentario || ''),
        h('button', { class: 'btn small', type: 'button', onclick: () => W.forEach(([, x], i) => { x.value = String(p.writing?.[i] ?? ''); }) }, 'Usar esta nota (luego puedes cambiarla)'),
        p.correccion ? [h('h4', {}, 'Texto corregido propuesto'), h('div', { class: 'bs-redaccion' }, p.correccion), h('button', { class: 'btn small', type: 'button', onclick: () => { F.corr.value = p.correccion; } }, 'Usar esta corrección')] : null) : null, peticion);
    };
    pintaPropuesta();
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Fecha real de la prueba', F.fecha, { full: true }),
      auto.map(([k, inp]) => { const a = AREAS.find((x) => x[0] === k); return campo(`${a[1]} (0–${a[2]})${k === 'listen' ? ' · a mano' : ' · automática'}`, inp); })),
      it?.respuestas && def?.campos ? h('p', {}, h('button', { class: 'btn small', type: 'button', onclick: () => { d.cerrar(); subcapas.entrar(() => pintar().catch(fallo)); verExamen(m.titulo, it); } }, 'Ver examen respondido / imprimir')) : null,
      h('h3', { class: 'sub-titulo' }, 'Writing (0–5 por criterio)'), consigna ? h('p', { class: 'small muted' }, consigna) : null, it?.redaccion ? h('div', { class: 'bs-redaccion' }, it.redaccion) : null,
      it?.redaccion ? campo('Corrige aquí sobre el texto del alumno (el original se conserva)', F.corr, { full: true }) : null,
      cajaPropuesta,
      h('div', { class: 'form-section' }, W.map(([c, x]) => campo(c, x))),
      h('h3', { class: 'sub-titulo' }, 'Speaking (0–5 por criterio)'), def?.speaking ? h('ul', { class: 'small muted' }, def.speaking.map((t) => h('li', {}, t))) : null,
      h('div', { class: 'form-section' }, S.map(([c, x]) => campo(c, x)), campo('Observaciones del docente', F.obs, { full: true })));
    d.pie.append(it?.respuesta_id && ctx.edita('ac_formularios') ? h('button', { class: 'btn ghost', type: 'button', onclick: () => desvincular(it, d).catch(fallo) }, 'Desvincular') : null, guardarBoton('Guardar', async () => {
      const puntos = {}; const rubricas = {};
      for (const [k, inp] of auto) if (inp.value !== '') { const max = AREAS.find((x) => x[0] === k)[2]; const v = Number(inp.value); if (!(v >= 0 && v <= max)) { toast(`Puntos fuera de rango (0–${max}).`, 'error'); return; } puntos[k] = v; }
      for (const [tipo, lst] of [['writing', W], ['speaking', S]]) {
        const v = lst.map(([, x]) => x.value);
        if (v.every((x) => x !== '')) { rubricas[tipo] = v.map(Number); puntos[tipo] = rubricas[tipo].reduce((a, c) => a + c, 0); }
        else if (v.some((x) => x !== '')) { toast(`Completa los 4 criterios de ${tipo === 'writing' ? 'Writing' : 'Speaking'}.`, 'error'); return; }
      }
      const completa = AREAS.every(([k]) => puntos[k] !== undefined);
      const fila = { puntos, rubricas, fecha: F.fecha.value || null, observaciones: F.obs.value.trim() || null, correccion: F.corr.value.trim() && F.corr.value.trim() !== (it?.redaccion || '').trim() ? F.corr.value.trim() : null, estado: completa ? 'corregida' : it?.estado === 'entregada' ? 'entregada' : 'pendiente' };
      try {
        if (it) await api.upd('al_business_intentos', it.id, fila);
        else await api.ins('al_business_intentos', { ...fila, business_id: b.id, alumno_id: b.alumno_id, anio: m.anio, momento: m.momento });
        d.cerrar(); await pintar();
      } catch (ex) { fallo(ex); }
    }));
  }

  const copiar = async (t) => { try { await navigator.clipboard.writeText(t); toast('Enlace copiado'); } catch { window.prompt('Copia el enlace', t); } };

  async function guardarSesiones(b, filas) {
    // filas: [{fecha, crm?, firmada?}] — crea o actualiza sin borrar lo que no venga
    const hay = new Map((await api.businessSesiones(b.id)).map((x) => [x.fecha, x]));
    const nuevas = [];
    for (const f of filas) {
      const x = hay.get(f.fecha);
      if (!x) nuevas.push({ business_id: b.id, alumno_id: b.alumno_id, fecha: f.fecha, crm: f.crm ?? null, firmada: null });
      else if (f.crm !== undefined && f.crm !== x.crm) await api.upd('al_business_sesiones', x.id, { crm: f.crm });
    }
    if (nuevas.length) await api.insMany('al_business_sesiones', nuevas);
    return nuevas.length;
  }

  // enlaces de las pruebas a mano en el seguimiento de cada alumno (no salen en el informe impreso)
  const enlacesSeguimiento = () => (formularios.length ? h('div', { class: 'al-barra al-noimp bs-enlaces' }, h('span', { class: 'small muted' }, 'Enviar prueba:'),
    formularios.map((f) => h('button', { class: 'btn small', type: 'button', title: enlaceForm(f), onclick: () => copiar(enlaceForm(f)) }, `Copiar enlace · ${f.titulo}`))) : null);

  // fechas de clase entre el inicio y el fin, según el horario del grupo y los festivos del curso elegido arriba
  async function calendario(b) {
    const curso = ctx.cursoActual();
    const y = Number(String(curso.nombre).slice(0, 4));
    const desde = b.inicio > `${y}-09-01` ? b.inicio : `${y}-09-07`;
    const hasta = finDe(b) < `${y + 1}-08-31` ? finDe(b) : `${y + 1}-06-20`;
    if (y < cursoDe(b.inicio) || y > cursoDe(finDe(b)) || desde > hasta) { toast('Elige arriba un curso escolar que esté dentro de las fechas de este alumno.', 'error'); return; }
    const [grupos, marcas, rel] = await Promise.all([api.grupos(curso.id), api.calendarioDias(curso.id), api.gruposDeAlumno(b.alumno_id)]);
    const dias = [...new Set(grupos.filter((g) => rel.includes(g.id)).flatMap((g) => (g.sesiones || []).map((x) => x.dia)))];
    if (!dias.length) { toast('El alumno no tiene grupo con horario en este curso.', 'error'); return; }
    const centro = porId.get(b.alumno_id)?.centro_id;
    const fechas = fechasDeClase(desde, hasta, dias, marcas.filter((m) => !m.centro_id || m.centro_id === centro));
    const n = await guardarSesiones(b, fechas.map((f) => ({ fecha: f })));
    if (cursoDe(b.inicio) === cursoDe(finDe(b)) && fechas.length) { await api.upd('al_business', b.id, { sesiones_anio: fechas.length }); b.sesiones_anio = fechas.length; }
    toast(`${n} sesiones añadidas · ${b.sesiones_anio} en el curso`); await pintar();
  }

  function pintarInforme(b, al, intentos, sesiones, evals) {
    const anios = aniosDe(b), periodo = b.tipo === 'periodo';
    const momentos = momentosDe(anios, b.tipo);
    const de = (m) => intentos.find((i) => i.anio === m.anio && i.momento === m.momento);
    // informe elegido: solo cuenta lo que había hasta ese momento
    const conResultado = momentos.map((m, i) => (porcentajes(de(m)).global === null ? -1 : i));
    const corte = Math.min(informe ?? Math.max(0, ...conResultado), momentos.length - 1);
    const esInicial = corte === 0, esFinal = corte === momentos.length - 1;
    const hasta = momentos.slice(0, corte + 1);
    const hechos = intentos.filter((i) => hasta.some((m) => m.anio === i.anio && m.momento === i.momento));
    const ini = porcentajes(de(momentos[0]));
    const obj = objetivos(ini), act = actual(hechos, momentos);
    const asis = resumenAsistencia(sesiones, b, esInicial ? null : corteDe(b, momentos[corte]), hoyISO());
    const nombreInforme = esInicial ? 'Informe inicial' : esFinal ? 'Informe final' : `Informe del ${momentos[corte].titulo.toLowerCase()}`;
    const evalsInforme = evals.filter((e) => e.fecha <= (esFinal ? finDe(b) : corteDe(b, momentos[corte])));
    const sinImp = (no) => (no ? ' al-noimp' : '');
    const nombre = al ? `${al.nombre || ''} ${al.apellidos || ''}`.trim() : '';
    const docente = profes.find((p) => p.id === b.docente_id)?.nombre || '—';
    const tile = (t, v, sub) => h('div', { class: 'bs-tile' }, h('span', {}, t), h('strong', {}, v), sub ? h('small', {}, sub) : null);

    // --- pruebas ---
    const filasPruebas = momentos.map((m) => {
      const it = de(m), p = porcentajes(it);
      const estado = !it ? pill('sin preparar', 'off') : it.estado === 'corregida' ? pill('corregida', 'ok') : it.estado === 'entregada' ? pill('falta corregir', 'warn') : pill('pendiente', 'off');
      const acciones = h('span', { class: 'al-noimp bs-acciones' });
      if (editor) {
        if ((!it || it.estado === 'pendiente') && ctx.edita('ac_formularios')) acciones.append(h('button', { class: 'btn small', type: 'button', onclick: () => vincular(b, m, it).catch(fallo) }, 'Vincular respuesta'));
        acciones.append(h('button', { class: 'btn small ghost', type: 'button', onclick: () => corregir(b, m, it) }, it?.estado === 'entregada' ? 'Corregir' : 'Resultados'));
        if (it?.respuesta_id && ctx.edita('ac_formularios')) acciones.append(h('button', { class: 'btn small ghost', type: 'button', onclick: () => desvincular(it).catch(fallo) }, 'Desvincular'));
      }
      const sinResultados = AREAS.every(([k]) => p[k] === null || p[k] === undefined);
      const fuera = sinResultados || momentos.indexOf(m) > corte;
      return Object.assign([m.titulo, it?.fecha ? fmtFecha(it.fecha) : '—', ...AREAS.map(([k]) => pc(p[k])), h('strong', {}, pc(p.global)), h('span', {}, h('span', { class: 'al-noimp' }, estado), acciones)], fuera ? { clase: 'al-noimp' } : {});
    });

    // --- valoración trimestral ---
    const trimestres = [['t1', '1.er trimestre'], ['t2', '2.º trimestre'], ['final', '3.er trimestre']];
    const guardarVal = async (clave, campoV, v) => {
      b.valoraciones = { ...b.valoraciones, [clave]: { ...b.valoraciones?.[clave], [campoV]: v } };
      try { await api.upd('al_business', b.id, { valoraciones: b.valoraciones }); toast('Guardado'); } catch (ex) { fallo(ex); }
    };
    // evolución del trimestre: resultado de su prueba y cuánto ha cambiado desde la anterior hecha
    const evolucion = (anio, t) => {
      const i = momentos.findIndex((m) => m.anio === anio && m.momento === t);
      const p = porcentajes(de(momentos[i]));
      const previos = momentos.slice(0, i).map((m) => porcentajes(de(m)));
      const cambios = [...AREAS, ['global', 'Global']].filter(([k]) => p[k] !== null && p[k] !== undefined).map(([k, titulo]) => {
        const antes = previos.map((x) => x[k]).filter((x) => x !== null && x !== undefined).pop();
        const dif = antes === undefined ? null : p[k] - antes;
        return h('div', { class: 'bs-cambio' + (k === 'global' ? ' global' : '') }, h('span', {}, titulo), h('strong', {}, `${p[k]} %`),
          dif === null ? null : h('em', { class: dif > 0 ? 'bs-ok' : dif < 0 ? 'bs-mal' : '' }, `${dif > 0 ? '▲ +' : dif < 0 ? '▼ ' : '= '}${dif}`));
      });
      return cambios.length ? h('div', { class: 'bs-cambios' }, cambios) : null;
    };
    const valor = (anio, [t]) => {
      const clave = `${anio}-${t}`, v = b.valoraciones?.[clave] || {};
      const evo = evolucion(anio, t);
      const pos = momentos.findIndex((m) => m.anio === anio && m.momento === t);
      const conDatos = pos <= corte && (!!evo || VALORACION.some(([k]) => v[k]));
      const filas = VALORACION.map(([k, titulo]) => {
        const com = area(v[k] || '', { rows: 2, disabled: !editor, 'aria-label': `${titulo} año ${anio} ${t}` });
        com.addEventListener('change', () => guardarVal(clave, k, com.value.trim()));
        return [titulo, com];
      });
      return h('details', { class: 'bs-trim' + (conDatos ? '' : ' al-noimp'), ...(conDatos || clave === '1-t1' ? { open: '' } : {}) },
        h('summary', {}, periodo ? 'Valoración del curso' : momentos[pos].titulo), evo, tabHtml(['Aspecto', 'Comentario'], filas, 'bs-valor'));
    };

    // --- asistencia ---
    const tri = (x, campoS, etiqueta) => sel([['si', 'Sí'], ['no', 'No']], x[campoS] === null ? '' : x[campoS] ? 'si' : 'no', { vacio: '—', disabled: !editor, 'aria-label': `${etiqueta} ${x.fecha}`,
      onchange: async (e) => { try { x[campoS] = e.target.value === '' ? null : e.target.value === 'si'; await api.upd('al_business_sesiones', x.id, { [campoS]: x[campoS] }); await pintar(); } catch (ex) { fallo(ex); } } });
    const archivoCRM = h('input', { type: 'file', accept: '.xlsx,.xls', hidden: true, onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const reg = leerCRM(await leerHojaArchivo(f), al.num);
        if (!reg.length) { toast(`El reporte no tiene asistencias del alumno nº ${al.num}.`, 'error'); return; }
        await guardarSesiones(b, reg.map((r) => ({ fecha: r.fecha, crm: r.asiste }))); toast(`${reg.length} asistencias importadas`); await pintar();
      } catch (ex) { fallo(ex); }
    } });
    const archivoHoja = h('input', { type: 'file', accept: '.pdf,.jpg,.jpeg,.png', multiple: true, hidden: true, onchange: async (e) => {
      const fs = [...e.target.files]; if (!fs.length) return;
      try {
        for (const f of fs) { const ruta = await api.subir(api.BUCKET_MATERIAL, b.alumno_id, f); b.hojas = [...(b.hojas || []), { ruta, nombre: f.name, fecha: hoyISO() }]; await api.upd('al_business', b.id, { hojas: b.hojas }); }
        toast(fs.length === 1 ? 'Hoja subida' : `${fs.length} hojas subidas`); await pintar();
      } catch (ex) { fallo(ex); }
    } });
    const anexo = async (e) => {
      const bt = e.target; bt.disabled = true;
      try {
        const blob = await crearAnexo({ titulo: 'Anexo de asistencia · Hojas de firma FUNDAE', hojas: b.hojas, bajar: (ruta) => api.descargar(api.BUCKET_MATERIAL, ruta),
          lineas: [`Alumno: ${nombre}`, `Empresa: ${b.empresa || '—'}`, `Programa: Inglés B2 (MCER) · del ${fmtFecha(b.inicio)} al ${fmtFecha(finDe(b))}`, `Hojas adjuntas: ${b.hojas.length} documento(s)`, `Fecha: ${fmtFecha(hoyISO())}`, ENTIDAD] });
        const a = h('a', { href: URL.createObjectURL(blob), download: `Anexo asistencia ${nombre}.pdf` }); document.body.append(a); a.click(); a.remove();
      } catch (ex) { fallo(ex); }
      bt.disabled = false;
    };
    const quitarHoja = async (x) => {
      if (!await confirmar({ titulo: 'Quitar hoja', texto: `Se quita «${x.nombre}» del informe y del anexo.`, ok: 'Quitar', peligro: true })) return;
      try { const hojas = b.hojas.filter((y) => y.ruta !== x.ruta); await api.upd('al_business', b.id, { hojas }); b.hojas = hojas; await pintar(); } catch (ex) { fallo(ex); }
    };
    const pctAsis = asis.crm.pct;
    const minimo = (k, titulo) => {
      const inp = numero(b[k], { step: '1', min: '0', max: '100', disabled: !editor, 'aria-label': titulo });
      inp.addEventListener('change', async () => {
        const v = Math.round(Number(inp.value));
        if (inp.value === '' || !(v >= 0 && v <= 100)) { toast('El mínimo debe estar entre 0 y 100.', 'error'); inp.value = b[k]; return; }
        try { await api.upd('al_business', b.id, { [k]: v }); b[k] = v; toast('Guardado'); await pintar(); } catch (ex) { fallo(ex); }
      });
      return h('label', {}, `${titulo} (%) `, inp);
    };
    const final = area(b.valoracion_final || '', { rows: 4, disabled: !editor, 'aria-label': 'Valoración final' });
    final.addEventListener('change', async () => { try { b.valoracion_final = final.value.trim() || null; await api.upd('al_business', b.id, { valoracion_final: b.valoracion_final }); toast('Guardado'); } catch (ex) { fallo(ex); } });
    const cierre = momentos[momentos.length - 1];
    const ultimoFin = porcentajes(de(cierre)).global !== null ? cierre : null;
    const fin = porcentajes(ultimoFin ? de(ultimoFin) : null);
    // si el programa sigue (curso anual de un solo año), al cerrar se compara con el objetivo intermedio
    const metaCierre = anios === 1 ? 'hito' : 'meta';
    final.rows = 12;
    const finalImp = h('div', { class: 'bs-solo-imp bs-redaccion' }, b.valoracion_final || '');
    final.addEventListener('input', () => { finalImp.textContent = final.value; });

    const sello = firma ? h('img', { class: 'bs-sello' + (conFirma ? '' : ' oculto'), src: firma, alt: 'Sello y firma de dirección' }) : null;
    const selloDoc = h('span', {});
    const pintaDoc = async () => {
      const url = b.docente_id ? await api.firmaURL(b.docente_id).catch(() => null) : null;
      clear(selloDoc, url ? h('img', { class: 'bs-sello' + (conFirma ? '' : ' oculto'), src: url, alt: `Firma de ${docente}` }) : null);
    };
    pintaDoc();
    const opcionesFirma = h('div', { class: 'al-barra al-noimp' }, h('label', {}, h('input', { type: 'checkbox', ...(conFirma ? { checked: '' } : {}), onchange: (e) => { conFirma = e.target.checked; raiz.querySelectorAll('.bs-firmas .bs-sello').forEach((x) => x.classList.toggle('oculto', !conFirma)); } }), ' Incluir sello y firmas'),
      editor && b.docente_id ? subeFirma(`Subir firma de ${docente}`, b.docente_id, pintaDoc) : null,
      editor ? subeFirma(firma ? 'Cambiar sello de dirección' : 'Subir sello y firma de dirección', null, async () => { firma = await api.firmaURL(); await pintar(); }) : null);

    clear(raiz,
      h('div', { class: 'bs-membrete' }, h('img', { src: '/logo.png', alt: 'My English House' }), h('strong', {}, 'My English House Montcada')),
      cabecera(`${nombreInforme} · ${nombre}`, `${b.empresa || 'Empresa sin indicar'} · Inglés B2 (MCER) · Curso del ${fmtFecha(b.inicio)} al ${fmtFecha(finDe(b))} · Docente: ${docente} · Coordinación: ${b.coordinacion || '—'}`,
        h('span', { class: 'al-noimp bs-acciones' }, h('button', { class: 'btn small ghost', type: 'button', onclick: () => subcapas.atras(aLista) }, '← Todos'),
          editor ? h('button', { class: 'btn small', type: 'button', onclick: () => datos(b) }, 'Datos') : null,
          h('button', { class: 'btn small primary', type: 'button', onclick: imprimir }, 'Imprimir / PDF'))),
      h('div', { class: 'al-barra al-noimp bs-informes' }, h('span', { class: 'small muted' }, 'Informe a preparar:'), momentos.map((m, i) => h('button', { class: 'btn small' + (i === corte ? ' primary' : ''), type: 'button', onclick: () => { informe = i; pintar().catch(fallo); } }, i === 0 ? 'Inicial' : i === momentos.length - 1 ? 'Final' : m.titulo))),
      h('div', { class: 'bs-tiles' }, tile('Nivel inicial', pc(ini.global), banda(ini.global)), tile('Resultado actual', pc(act.global), banda(act.global)),
        tile(periodo ? 'Objetivo del nivel' : 'Objetivo a 2 años', pc(obj.global.meta), periodo || obj.global.hito === null ? '' : `intermedio: ${obj.global.hito} %`), Object.assign(tile('Asistencia', dec(pctAsis), `${asis.crm.asistidas} de ${asis.crm.registradas} registradas`), { className: 'bs-tile' + sinImp(esInicial) })),
      bloque('Presentación', ...TEXTOS.presentacion(nombre, b.empresa).map(intro), h('p', { class: 'bs-duracion' }, periodo ? TEXTOS.duracionPeriodo : TEXTOS.duracion)),
      bloque('El Marco Común Europeo de Referencia (MCER)', intro(TEXTOS.mcer), tabHtml(['Nivel', 'Qué permite hacer'], NIVELES)),
      bloque('1. Evaluación inicial', intro(TEXTOS.inicial), tabHtml(['Área', 'Resultado', 'Nivel orientativo MCER'], [...AREAS.map(([k, t]) => [t, pc(ini[k]), banda(ini[k]) || '—']), ['Global', pc(ini.global), banda(ini.global) || '—']]),
        h('p', { class: 'small muted' }, `Fecha de realización: ${de(momentos[0])?.fecha ? fmtFecha(de(momentos[0]).fecha) : 'pendiente'}. Escala interna: menos de 40 % B1 · 40–59 B1+ · 60–74 B2 en desarrollo · 75 o más B2 consolidado. No equivale a una certificación oficial.`)),
      bloque(periodo ? '2. Objetivos de aprendizaje' : '2. Objetivos de aprendizaje (a 2 años)', intro(periodo ? TEXTOS.objetivosPeriodo : TEXTOS.objetivos), tabHtml(['Destreza (MCER B2)', 'Al finalizar el nivel'], MCER),
        periodo ? tabHtml(['Área', 'Inicial', 'Objetivo del nivel'], AREAS.map(([k, t]) => [t, pc(ini[k]), pc(obj[k].meta)]))
          : tabHtml(['Área', 'Inicial', 'Objetivo intermedio', 'Objetivo final'], AREAS.map(([k, t]) => [t, pc(ini[k]), pc(obj[k].hito), pc(obj[k].meta)])),
        h('p', { class: 'small muted' }, `Objetivo del nivel: 75 % o más en cada área (si ya se parte de ahí, 10 puntos más).${periodo ? '' : ' El objetivo intermedio es la mitad del recorrido.'}`)),
      h('div', { class: esInicial ? 'al-noimp' : '' }, bloque('3. Seguimiento', intro(periodo ? 'El avance se comprueba comparando la prueba inicial con la final.' : TEXTOS.seguimiento), enlacesSeguimiento(), tabHtml(['Prueba', 'Fecha', ...AREAS.map((a) => a[1]), 'Global', 'Estado'], filasPruebas, 'bs-pr'),
        h('h4', {}, 'Evolución global'), grafico(momentos, hechos, obj.global.meta),
        h('h4', {}, 'Evolución por apartado'), h('div', { class: 'bs-minis' }, AREAS.map(([k, t]) => miniGrafico(t, k, momentos, hechos, obj[k].meta))),
        h('h4', {}, 'Progreso hacia el objetivo'), ...AREAS.map(([k, t]) => barra(t, act[k], obj[k].meta, periodo ? null : obj[k].hito)),
        h('h4', {}, 'Otras pruebas del curso'), evalsInforme.length ? tabHtml(['Fecha', 'Periodo', 'Área', 'Nota', 'Valoración'], evalsInforme.map((e) => [fmtFecha(e.fecha), e.periodo, e.area, e.nota ?? '—', e.valoracion || ''])) : h('p', { class: 'muted small' }, 'Sin notas todavía (se añaden en Alumnos › Notas y aparecen aquí).'),
        h('h4', {}, periodo ? 'Valoración' : 'Valoración trimestral'), ...(periodo ? [valor(1, ['final'])] : Array.from({ length: anios }, (_, i) => trimestres.map((tr) => valor(i + 1, tr))).flat()))),
      h('div', { class: esInicial ? 'al-noimp' : '' }, bloque('4. Asistencia', intro(TEXTOS.asistencia),
        h('div', { class: 'al-barra al-noimp' }, editor ? [h('button', { class: 'btn small', type: 'button', onclick: () => archivoCRM.click() }, 'Importar reporte CRM'), h('button', { class: 'btn small', type: 'button', onclick: () => calendario(b).catch(fallo) }, 'Generar calendario'), h('button', { class: 'btn small', type: 'button', onclick: () => archivoHoja.click() }, 'Subir hoja firmada'), archivoCRM, archivoHoja] : null),
        h('div', { class: 'al-barra al-noimp bs-minimos' }, minimo('min_empresa', 'Mínimo exigido por la empresa'), minimo('min_fundae', 'Mínimo FUNDAE')),
        barra(`Asistencia (CRM) · empresa ${b.min_empresa} %`, pctAsis === null ? null : Math.round(pctAsis), b.min_empresa, b.min_fundae),
        tabHtml(['', 'Registradas', 'Asistidas', 'Faltas', '% asistencia'], [['CRM de la academia', asis.crm.registradas, asis.crm.asistidas, asis.crm.faltas, dec(asis.crm.pct)], ['Hojas de firma FUNDAE', asis.firmas.registradas, asis.firmas.asistidas, asis.firmas.faltas, dec(asis.firmas.pct)]]),
        h('p', { class: 'small' }, `Faltas máximas en el curso (${b.sesiones_anio} sesiones): ${asis.maxFaltasEmpresa} para el ${b.min_empresa} % y ${asis.maxFaltasFundae} para el ${b.min_fundae} % de FUNDAE.`),
        asis.sinRegistro || asis.descuadres ? h('p', { class: 'small al-baja al-noimp' }, [asis.sinRegistro ? `${asis.sinRegistro} clases pasadas sin registro en el CRM. ` : '', asis.descuadres ? `${asis.descuadres} días no coinciden entre CRM y firma.` : '']) : null,
        h('p', { class: 'small muted bs-ses-nota' }, 'El detalle diario, con las hojas de firma, se entrega como Anexo de asistencia en documento aparte.'),
        h('div', { class: 'al-noimp' },
          asis.lista.length ? h('details', { class: 'bs-dias', ...(verDias ? { open: '' } : {}), ontoggle: (e) => { verDias = e.target.open; } }, h('summary', {}, `Detalle día a día (${asis.lista.length} sesiones)`),
            tabHtml(['Fecha', 'CRM: asiste', 'Hoja FUNDAE: firmada'], asis.lista.map((x) => [fmtFecha(x.fecha), tri(x, 'crm', 'CRM'), tri(x, 'firmada', 'Firma')]), 'bs-ses')) : h('p', { class: 'muted small' }, 'Sin sesiones todavía: genera el calendario o importa el reporte del CRM.'),
          h('h4', {}, 'Hojas de firma adjuntas'), (b.hojas || []).length ? [h('ul', { class: 'al-lista' }, b.hojas.map((x) => h('li', {}, h('button', { class: 'link-btn', type: 'button', onclick: () => api.abrir(api.BUCKET_MATERIAL, x.ruta, x.nombre || 'Hoja de firma').catch(fallo) }, x.nombre),
            editor ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => quitarHoja(x) }, 'Quitar') : null))),
            h('button', { class: 'btn small primary', type: 'button', onclick: anexo }, 'Descargar Anexo de asistencia (PDF)')] : h('p', { class: 'muted small' }, 'Ninguna todavía: súbelas con «Subir hoja firmada» para generar el anexo.')))),
      h('div', { class: 'al-salto' + sinImp(!esFinal) }, bloque('5. Acreditación del aprovechamiento', intro(TEXTOS.final), ultimoFin ? tabHtml(['Área', 'Inicial', 'Final', 'Progresión', ...(periodo ? [] : [metaCierre === 'hito' ? 'Objetivo intermedio alcanzado' : 'Objetivo alcanzado'])],
        [...AREAS, ['global', 'Resultado global']].map(([k, t]) => [t, pc(ini[k]), pc(fin[k]), ini[k] === null || fin[k] === null ? '—' : `${fin[k] - ini[k] > 0 ? '+' : ''}${fin[k] - ini[k]} puntos`, ...(periodo ? [] : [fin[k] === null || ini[k] === null ? '—' : fin[k] >= obj[k][metaCierre] ? 'Sí' : 'Todavía no'])])) : intro(TEXTOS.sinFinal),
        h('h4', {}, 'Resumen del curso (profesorado)'), h('p', { class: 'small muted al-noimp' }, 'Resumen amplio de todo lo trabajado y conseguido; sale en el informe final.'), final, finalImp)),
      bloque('Firmas', opcionesFirma,
        h('div', { class: 'bs-firmas' }, h('div', { class: 'bs-docente' }, selloDoc, `Docente: ${docente}`), h('div', {}, `Coordinación: ${b.coordinacion || '—'}`), h('div', { class: 'bs-direccion' }, sello, DIRECTORA, h('br'), `Fecha: ${fmtFecha(hoyISO())}`)),
        h('p', { class: 'small muted' }, 'Informe de aprovechamiento de My English House Montcada. No sustituye a una certificación oficial de nivel.'),
        h('p', { class: 'small muted' }, `Entidad que imparte la formación: ${ENTIDAD}`)),
      h('div', { class: 'al-noimp' }, tablaPruebas()));
  }

  await pintar();
}
