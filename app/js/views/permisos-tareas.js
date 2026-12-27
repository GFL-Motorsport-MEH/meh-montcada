// Usuarios › Permisos › «Agenda: quién ve las tareas de quién».
// Cada persona ve sus tareas (asignadas o creadas por ella). Aquí se le da permiso para ver, o ver y editar, las de otras.
// Quien tenga «ver todo» en Agenda por su rol (Administración, Dirección) ya las ve todas, pero se puede marcar igual.
// Asignar tareas es libre: cualquiera puede asignar una tarea a otra persona; esto solo decide qué ve y qué puede cambiar.
import { h, clear, toast, cargando } from '../ui.js';
import * as api from '../academia/api.js';
import { colorDe, iniciales } from '../academia/kit.js';
import { fichaNivel, claseNivel, elegirNivel, leyendaNiveles } from './perm-ui.js';

const OPC = [['', 'No las ve'], ['ver', 'Ver'], ['editar', 'Ver y editar']];

export async function renderPermisosTareas(cont, ctx) {
  clear(cont, cargando());
  let usuarios = [], compartir = [];
  try { [usuarios, compartir] = await Promise.all([api.usuarios(), api.tareasCompartir()]); } catch (ex) { clear(cont, h('p', { class: 'muted' }, 'No se ha podido cargar: ' + ex.message)); return; }
  const siglas = (u) => (u.siglas || iniciales(u.nombre || u.email || '?')).toUpperCase();
  const av = (u) => h('span', { class: 'pr-av', style: `background:${colorDe(u.nombre || u.email || '?')}`, title: u.nombre || u.email }, siglas(u));
  const NROL = { admin: 'Administración', direccion: 'Dirección', coordinacion: 'Coordinación', profesora: 'Profesora' };
  const gente = usuarios.filter((u) => u.activo !== false).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'));
  const filas = gente.filter((u) => u.rol !== 'admin');
  const buscar = (u, d) => compartir.find((c) => c.usuario_id === u.id && c.de_usuario === d.id);
  const editable = ctx.edita('ac_tareas') && ctx.ve('ac_tareas');
  const valor = (u, d) => { const c = buscar(u, d); return c ? (c.editar ? 'editar' : 'ver') : ''; };
  function pintar(b, u, d) {
    const v = valor(u, d);
    b.className = claseNivel(v); b.replaceChildren(...fichaNivel(v));
    b.title = `${u.nombre || u.email} · tareas de ${d.nombre || d.email}: ${OPC.find(([k]) => k === v)[1]}`;
  }
  async function cambiar(u, d, v, b) {
    const c = buscar(u, d);
    try {
      if (!v) { if (c) { await api.del('ac_tareas_compartir', c.id); compartir = compartir.filter((x) => x !== c); } }
      else if (c) Object.assign(c, await api.upd('ac_tareas_compartir', c.id, { editar: v === 'editar' }));
      else compartir.push(await api.ins('ac_tareas_compartir', { usuario_id: u.id, de_usuario: d.id, editar: v === 'editar' }));
      toast('Permiso guardado');
    } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    pintar(b, u, d);
  }
  clear(cont, h('div', { class: 'card' },
    h('div', { class: 'pr-cab' }, h('h3', {}, 'Agenda: quién ve las tareas de quién'), leyendaNiveles({ asignados: false })),
    h('p', { class: 'small muted', style: 'margin:0 0 8px' }, 'Cada persona ve siempre sus propias tareas. Fila = quién mira · columna = de quién son las tareas.'),
    filas.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'pr-matriz pr-agenda' },
      h('thead', {}, h('tr', {}, h('th', {}), gente.map((d) => h('th', { class: 'pr-rol', title: d.nombre || d.email }, av(d), h('span', {}, (d.nombre || d.email || '').split(' ')[0]))))),
      h('tbody', {}, filas.map((u) => h('tr', {},
        h('th', { scope: 'row', class: 'pr-persona' }, av(u), h('span', {}, u.nombre || u.email), h('span', { class: 'pr-rol-tag' }, NROL[u.rol] || u.rol || ''),
          u.rol === 'direccion' ? h('span', { class: 'pr-ve-todas', title: 'Su rol ya ve todas las tareas' }, 've todas') : null),
        gente.map((d) => {
          if (d.id === u.id) return h('td', { class: 'pr-celda' }, h('span', { class: 'pn propia', title: 'Sus propias tareas: siempre' }, '●'));
          const b = h('button', { type: 'button', 'aria-label': `${u.nombre} · tareas de ${d.nombre}`, disabled: !editable, onclick: async () => {
            const v = await elegirNivel(b, OPC, valor(u, d)); if (v !== null && v !== valor(u, d)) cambiar(u, d, v, b);
          } });
          pintar(b, u, d);
          return h('td', { class: 'pr-celda' }, b);
        })))))) : h('p', { class: 'small muted' }, 'No hay más personas en el equipo.')));
}
