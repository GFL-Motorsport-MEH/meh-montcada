// ALUMNOS · Business: ver una prueba como el alumno (con soluciones o con sus respuestas) y editar preguntas y respuestas.
import { h } from '../ui.js';
import { campo, txt, area, drawer, guardarBoton } from '../academia/kit.js';

const LETRAS = 'ABCDEF';
// intento null = vista previa; con intento = examen respondido y corregido
export function examen(def, { intento = null, soluciones = true } = {}) {
  let n = 0;
  const preguntas = (lista, online = true) => lista.map((p) => {
    const r = online ? intento?.respuestas?.[p.id] : undefined;
    const marca = !intento || !online ? '' : r === undefined ? 'Sin contestar' : r === p.k ? '✓ Correcta' : '✗ Incorrecta';
    return h('div', { class: 'bs-preg' }, h('p', {}, h('strong', {}, `${++n}. ${p.q} `), marca ? h('em', { class: r === p.k ? 'bs-ok' : 'bs-mal' }, marca) : null),
      h('ul', {}, p.ops.map((o, i) => h('li', { class: (soluciones && i === p.k ? 'bs-ok' : r === i && r !== p.k ? 'bs-mal' : '') },
        `${LETRAS[i]}. ${o}`, r === i ? ' ← respuesta del alumno' : '', soluciones && i === p.k ? ' ✓' : ''))));
  });
  return h('div', { class: 'bs-examen' },
    h('h3', {}, 'Part 1 · Use of English'), preguntas(def.uoe),
    h('h3', {}, 'Part 2 · Reading'), h('h4', {}, def.read.titulo), def.read.texto.map((p) => h('p', {}, p)), preguntas(def.read.preguntas),
    h('h3', {}, 'Part 3 · Writing'), h('p', {}, def.writing),
    intento ? [h('h4', {}, 'Texto del alumno'), h('div', { class: 'bs-redaccion' }, intento.redaccion || 'Sin texto.'),
      intento.correccion ? [h('h4', {}, 'Texto corregido'), h('div', { class: 'bs-redaccion' }, intento.correccion)] : null,
      intento.observaciones ? [h('h4', {}, 'Comentarios del docente'), h('div', { class: 'bs-redaccion' }, intento.observaciones)] : null] : null,
    h('h3', {}, 'Listening (lo hace el docente en clase)'), def.listen.map((l) => [h('h4', {}, l.titulo), soluciones ? h('div', { class: 'bs-redaccion' }, l.guion) : null, preguntas(l.preguntas, false)]),
    h('h3', {}, 'Speaking (lo hace el docente en clase)'), h('ul', {}, def.speaking.map((t) => h('li', {}, t))));
}

// Se editan textos, opciones y la respuesta correcta; el número de preguntas es fijo para que las puntuaciones sigan cuadrando.
export function editarPrueba(prueba, guardar) {
  const d = drawer({ titulo: 'Editar prueba', ancho: 720 });
  const def = JSON.parse(JSON.stringify(prueba.definicion));
  const cambios = [];
  const ligado = (obj, k, el) => { cambios.push(() => { obj[k] = el.value.trim(); }); return el; };
  const titulo = txt(prueba.titulo);
  let n = 0;
  const preguntas = (lista) => lista.map((p) => {
    const nombre = `k-${p.id}`;
    return h('fieldset', { class: 'bs-edit' }, h('legend', {}, `Pregunta ${++n}`), ligado(p, 'q', area(p.q, { rows: 2, 'aria-label': `Enunciado ${p.id}` })),
      p.ops.map((o, i) => {
        const radio = h('input', { type: 'radio', name: nombre, 'aria-label': `Correcta ${p.id} ${LETRAS[i]}` });
        radio.checked = i === p.k; radio.addEventListener('change', () => { p.k = i; });
        return h('div', { class: 'bs-opcion' }, radio, ligado(p.ops, i, txt(o, { 'aria-label': `Opción ${p.id} ${LETRAS[i]}` })));
      }));
  });
  const parrafos = area(def.read.texto.join('\n\n'), { rows: 12 });
  cambios.push(() => { def.read.texto = parrafos.value.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean); });
  d.cuerpo.append(h('p', { class: 'small muted' }, 'Marca con el círculo la respuesta correcta. Los exámenes ya entregados conservan las preguntas y la nota con las que se hicieron.'),
    campo('Nombre de la prueba', titulo, { full: true }),
    h('h3', { class: 'sub-titulo' }, 'Use of English'), ...preguntas(def.uoe),
    h('h3', { class: 'sub-titulo' }, 'Reading'), campo('Título del texto', ligado(def.read, 'titulo', txt(def.read.titulo)), { full: true }), campo('Texto (párrafos separados por una línea en blanco)', parrafos, { full: true }), ...preguntas(def.read.preguntas),
    h('h3', { class: 'sub-titulo' }, 'Writing'), ligado(def, 'writing', area(def.writing, { rows: 5, 'aria-label': 'Enunciado del writing' })),
    h('h3', { class: 'sub-titulo' }, 'Listening (se hace en clase)'), ...def.listen.flatMap((l) => [campo(l.titulo, ligado(l, 'guion', area(l.guion, { rows: 6 })), { full: true }), ...preguntas(l.preguntas)]),
    h('h3', { class: 'sub-titulo' }, 'Speaking (se hace en clase)'), ...def.speaking.map((t, i) => ligado(def.speaking, i, area(t, { rows: 2, 'aria-label': `Speaking ${i + 1}` }))));
  d.pie.append(guardarBoton('Guardar', async () => { cambios.forEach((f) => f()); await guardar({ titulo: titulo.value.trim() || prueba.titulo, definicion: def }); d.cerrar(); }));
}
