// Extraescolares: cuadrante por centro (Mas Rampinyo, Elvira Cuyas, Fedac…) con nombre y apellidos y la clase del colegio, listo para enviar al centro.
// Mas Rampinyo funciona como las recogidas (los llevamos y traemos), así que ahí salen también los días, la hora y la documentación.
import { h, toast, descargarCSV, normalizar } from '../ui.js';
import * as api from './api.js';
import { hhmm, DIAS_CORTO } from './kit.js';
import { claseAlumno, conClase, botonCarpeta } from './recogidas_util.js';
import { refrescarCarpeta, avisoRefresco } from './carpeta_casar.js';

// colegios donde damos extraescolares, por centro de la academia (los demás salen solos en cuanto tienen alumnos)
const CENTROS_FIJOS = { montcada: ['Mas Rampinyo', 'Elvira Cuyas', 'Fedac'] };
const slug = (c) => normalizar(c).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const esMas = (c) => normalizar(c) === 'mas rampinyo';
const nomCompleto = (a) => `${a?.nombre || ''} ${a?.apellidos || ''}`.trim();
const diasTxt = (dias) => (dias || []).slice().sort().map((d) => DIAS_CORTO[d]).join(' ');

// recs: todas las recogidas del curso; docs(r) → iconos de documentación; abrir(r, nuevo) abre la ficha (nuevo = valores por defecto)
export async function vistaExtraescolares({ recs, curso, editor, abrir, docs, filtro = () => true }) {
  const enlaces = await api.enlacesCarpeta();
  const extras = recs.filter((r) => r.activa && r.servicio === 'extraescolar' && r.alumno && filtro(r));
  const centros = [...(CENTROS_FIJOS[api.centroCarpetas()] || [])];
  for (const r of extras) if (r.centro && !centros.some((c) => normalizar(c) === normalizar(r.centro))) centros.push(r.centro);
  const caja = h('div', { class: 'ac-extra' });

  const seccion = (centro) => {
    const filas = extras.filter((r) => normalizar(r.centro || '') === normalizar(centro))
      .sort((a, b) => `${a.alumno.apellidos} ${a.alumno.nombre}`.localeCompare(`${b.alumno.apellidos} ${b.alumno.nombre}`, 'es'));
    const mas = esMas(centro);
    const clase = (r) => claseAlumno(r.observaciones, r.alumno, curso.nombre);
    const copiar = async () => {
      const txt = ['Nombre y apellidos\tCurso', ...filas.map((r) => `${nomCompleto(r.alumno)}\t${clase(r).texto}`)].join('\n');
      try { await navigator.clipboard.writeText(txt); toast('Cuadrante copiado: pégalo en un correo o en Excel'); } catch { toast('No se ha podido copiar', 'error'); }
    };
    const csv = () => descargarCSV(`Extraescolares ${centro} ${curso.nombre}`, [['Nombre y apellidos', 'Curso'], ...filas.map((r) => [nomCompleto(r.alumno), clase(r).texto])]);
    const filaTr = (r, i) => {
      const c = clase(r);
      const inp = h('input', { type: 'text', class: 'cell' + (c.calculada ? ' ac-extra-calc' : ''), value: c.texto, placeholder: 'Curso…', disabled: !editor, style: 'width:140px', title: c.calculada ? 'Calculado por el año de nacimiento: escríbelo si no es el correcto' : 'Clase del colegio (se guarda en Notas como «Clase: …»)', 'aria-label': `Curso de ${nomCompleto(r.alumno)}` });
      inp.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('change', async () => {
        try { const obs = conClase(r.observaciones, inp.value); await api.upd('ac_recogidas', r.id, { observaciones: obs }); r.observaciones = obs; inp.classList.remove('ac-extra-calc'); toast('Curso guardado'); }
        catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
      });
      return h('tr', { class: 'clic', onclick: () => abrir(r) },
        h('td', { class: 'muted' }, String(i + 1)), h('td', {}, h('strong', {}, nomCompleto(r.alumno))), h('td', {}, inp),
        ...(mas ? [h('td', {}, diasTxt(r.dias)), h('td', {}, hhmm(r.hora_recogida)), h('td', {}, docs ? docs(r) : '')] : []));
    };
    const cab = ['#', 'Nombre y apellidos', 'Curso', ...(mas ? ['Días', 'Hora', 'Documentos'] : [])];
    return h('section', { class: 'card ac-extra-centro' },
      h('div', { class: 'ac-fila', style: 'justify-content:space-between;flex-wrap:wrap;gap:8px' },
        h('h3', { style: 'margin:0' }, centro, h('span', { class: 'muted small' }, ` · ${filas.length} ${filas.length === 1 ? 'alumno' : 'alumnos'}`)),
        h('span', { class: 'ac-fila ac-extra-botones', style: 'gap:6px;flex-wrap:wrap' },
          botonCarpeta({ url: enlaces.get('extra_' + slug(centro)), editor, titulo: `Extraescolares ${centro}`, guardar: (u) => api.guardarEnlaceCarpeta('extra_' + slug(centro), u), refrescar: async () => {
            try { // cada archivo de la carpeta del centro pasa a ser la autorización de su alumno (si aún no tenía)
              const r = await refrescarCarpeta({ clave: 'extra_' + slug(centro), cursoNombre: curso.nombre, filas: filas.map((x) => ({ fila: x, alumno: x.alumno })), tieneDoc: (x) => x.doc_autorizacion,
                guardar: (x, ruta) => api.upd('ac_recogidas', x.id, { doc_autorizacion: ruta }) });
              await avisoRefresco(r, { titulo: `Extraescolares ${centro}: carpeta leída`, queFila: 'recogida', nombre: (x) => nomCompleto(x.alumno) });
              if (r.enlazados.length) { api.invalidar(); window.dispatchEvent(new Event('hashchange')); }
            } catch (ex) { toast(ex.message, 'error'); }
          } }),
          h('button', { class: 'btn small', type: 'button', disabled: !filas.length, onclick: copiar }, 'Copiar'), h('button', { class: 'btn small', type: 'button', disabled: !filas.length, onclick: csv }, 'CSV'),
          h('button', { class: 'btn small', type: 'button', disabled: !filas.length, onclick: () => { document.body.classList.add('imprimir-extra'); document.querySelectorAll('.ac-extra-centro').forEach((s) => s.classList.toggle('imprimir', s.dataset.centro === centro)); window.print(); setTimeout(() => document.body.classList.remove('imprimir-extra'), 500); } }, 'Imprimir'),
          editor ? h('button', { class: 'btn small primary', type: 'button', onclick: () => abrir(null, { servicio: 'extraescolar', centro }) }, '+ Añadir alumno') : null)),
      filas.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data ac-compacta ac-extra-tabla' }, h('thead', {}, h('tr', {}, cab.map((t) => h('th', {}, t)))), h('tbody', {}, filas.map(filaTr))))
        : h('div', { class: 'muted small', style: 'margin-top:8px' }, 'Todavía no hay alumnos de extraescolares en este centro.'));
  };
  for (const c of centros) { const s = seccion(c); s.dataset.centro = c; caja.append(s); }
  return caja;
}
