// Usuarios › Permisos › «Agenda: quién ve las tareas de quién».
// Cada persona ve sus tareas (asignadas o creadas por ella). Aquí se le da permiso para ver, o ver y editar, las de otras.
// Quien tenga «ver todo» en Agenda por su rol (Administración, Dirección) ya las ve todas, pero se puede marcar igual.
// Asignar tareas es libre: cualquiera puede asignar una tarea a otra persona; esto solo decide qué ve y qué puede cambiar.
import { h, clear, toast, cargando } from '../ui.js';
import * as api from '../academia/api.js';
import { colorDe, iniciales } from '../academia/kit.js';

export async function renderPermisosTareas(cont, ctx) {
  clear(cont, cargando());
  let usuarios = [], compartir = [], permisos = [];
  try { [usuarios, compartir] = await Promise.all([api.usuarios(), api.tareasCompartir()]); } catch (ex) { clear(cont, h('p', { class: 'muted' }, 'No se ha podido cargar: ' + ex.message)); return; }
  const siglas = (u) => (u.siglas || iniciales(u.nombre || u.email || '?')).toUpperCase();
  const av = (u) => h('span', { class: 'ac-ag-av', style: `background:${colorDe(u.nombre || u.email || '?')}`, title: u.nombre || u.email }, siglas(u));
  const NROL = { admin: 'Administración', direccion: 'Dirección', coordinacion: 'Coordinación', profesora: 'Profesora' };
  const gente = usuarios.filter((u) => u.activo !== false).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'));
  const filas = gente.filter((u) => u.rol !== 'admin');
  const buscar = (u, d) => compartir.find((c) => c.usuario_id === u.id && c.de_usuario === d.id);
  const editable = ctx.edita('ac_tareas') && ctx.ve('ac_tareas');
  async function cambiar(u, d, v, sl) {
    const c = buscar(u, d);
    try {
      if (!v) { if (c) { await api.del('ac_tareas_compartir', c.id); compartir = compartir.filter((x) => x !== c); } }
      else if (c) Object.assign(c, await api.upd('ac_tareas_compartir', c.id, { editar: v === 'editar' }));
      else compartir.push(await api.ins('ac_tareas_compartir', { usuario_id: u.id, de_usuario: d.id, editar: v === 'editar' }));
      sl.className = v ? 'on' : ''; toast('Permiso guardado');
    } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); sl.value = c ? (c.editar ? 'editar' : 'ver') : ''; }
  }
  clear(cont, h('div', { class: 'card' },
    h('h3', {}, 'Agenda: quién ve las tareas de quién'),
    h('p', { class: 'small muted' }, 'Cada persona ve sus propias tareas (las asignadas a ella y las que ha creado). En cada fila eliges de quién más puede ver las tareas, o verlas y editarlas. Asignar tareas es libre: cualquiera puede asignar una tarea a otra persona. Administración y Dirección ven todas por su rol. Las de Contabilidad y Domiciliaciones siguen necesitando permiso de Pagos.'),
    filas.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data ac-ag-ptab' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Puede ver las tareas de →'), gente.map((d) => h('th', { title: d.nombre || d.email }, av(d))))),
      h('tbody', {}, filas.map((u) => h('tr', {},
        h('th', { scope: 'row' }, h('span', { class: 'ac-ag-pnom' }, av(u), ' ', u.nombre || u.email, h('small', { class: 'muted' }, ` · ${NROL[u.rol] || u.rol || ''}${['direccion'].includes(u.rol) ? ' (ve todas por su rol)' : ''}`))),
        gente.map((d) => {
          if (d.id === u.id) return h('td', { class: 'muted', title: 'Sus propias tareas: siempre' }, '✓');
          const c = buscar(u, d); const v = c ? (c.editar ? 'editar' : 'ver') : '';
          const sl = h('select', { 'aria-label': `${u.nombre} · tareas de ${d.nombre}`, class: v ? 'on' : '', disabled: !editable }, [['', '—'], ['ver', '👁 Ver'], ['editar', '✏️ Ver y editar']].map(([k, l]) => h('option', { value: k, selected: k === v }, l)));
          sl.addEventListener('change', () => cambiar(u, d, sl.value, sl));
          return h('td', {}, sl);
        })))))) : h('p', { class: 'small muted' }, 'No hay más personas en el equipo.')));
}
