// Grupos de trabajo (Coordinación, Dirección, Profesoras, Marketing…): sirven para asignar una tarea a varias personas de golpe
// y para filtrar la Agenda por grupo. Tabla ac_tareas_grupos (nombre + miembros). Los crea Administración / Dirección.
// Se usa en Configuración; la Agenda tiene el mismo panel en su lateral.
import { h, clear, toast, cargando, confirmar } from '../ui.js';
import * as api from '../academia/api.js';
import { colorDe, iniciales } from '../academia/kit.js';

export async function seccionGrupos(ctx) {
  const cont = h('div', { class: 'card aj-card' });
  if (!ctx.veAlgo('ac_tareas')) return null;
  const edita = ctx.ve('ac_tareas') && ctx.edita('ac_tareas');
  let grupos = [], personas = [];
  const err = (ex) => toast('No se ha guardado: ' + ex.message, 'error');
  const av = (u) => h('span', { class: 'ac-ag-av', style: `background:${colorDe(u.nombre || u.email || '?')}` }, (u.siglas || iniciales(u.nombre || u.email || '?')).toUpperCase());
  async function cargar() {
    clear(cont, cargando());
    try { [grupos, personas] = await Promise.all([api.tareasGrupos(), api.usuarios()]); } catch (ex) { clear(cont, h('p', { class: 'muted' }, 'No se han podido cargar los grupos: ' + ex.message)); return; }
    personas = personas.filter((u) => u.activo !== false).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'));
    pintar();
  }
  const guardar = async (g, parche) => { try { Object.assign(g, await api.upd('ac_tareas_grupos', g.id, parche)); api.invalidar(); } catch (ex) { err(ex); } pintar(); };
  function pintar() {
    const nuevo = h('input', { type: 'text', placeholder: 'Nombre del grupo nuevo (Coordinación, Profesoras…) y Enter', 'aria-label': 'Nombre del grupo nuevo', disabled: !edita });
    nuevo.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || !nuevo.value.trim()) return;
      try { grupos.push(await api.ins('ac_tareas_grupos', { nombre: nuevo.value.trim(), miembros: [], orden: grupos.length + 1 })); api.invalidar(); toast('Grupo creado: ahora elige sus personas'); } catch (ex) { err(ex); }
      pintar(); cont.querySelector('input[aria-label="Nombre del grupo nuevo"]')?.focus();
    });
    clear(cont,
      h('h3', { class: 'sub-titulo' }, '👥 Grupos de trabajo'),
      h('p', { class: 'muted small' }, 'Agrupa a la gente (Coordinación, Dirección, Profesoras, Marketing…). En la Agenda, al asignar una tarea puedes elegir un grupo y se ponen todas sus personas; y en los filtros, pulsar un grupo enseña solo sus tareas. Pulsa una persona para meterla o sacarla del grupo.'),
      grupos.length ? h('div', { class: 'aj-grupos' }, grupos.slice().sort((a, b) => (a.orden || 0) - (b.orden || 0)).map((g) => h('div', { class: 'ac-ag-grp' },
        h('div', { class: 'ac-ag-tl' },
          h('input', { type: 'text', value: g.nombre, disabled: !edita, 'aria-label': 'Nombre del grupo', onchange: (e) => { if (e.target.value.trim()) guardar(g, { nombre: e.target.value.trim() }); else e.target.value = g.nombre; } }),
          h('small', { class: 'muted' }, `${g.miembros.length} ${g.miembros.length === 1 ? 'persona' : 'personas'}`),
          edita ? h('button', { class: 'ac-x', type: 'button', title: 'Borrar grupo', 'aria-label': `Borrar el grupo ${g.nombre}`, onclick: async () => {
            if (!(await confirmar({ titulo: 'Borrar grupo', texto: `Se borrará el grupo «${g.nombre}». Las tareas ya asignadas no cambian.`, ok: 'Borrar', peligro: true }))) return;
            try { await api.del('ac_tareas_grupos', g.id); grupos = grupos.filter((x) => x !== g); api.invalidar(); } catch (ex) { err(ex); } pintar(); } }, '✕') : null),
        h('div', { class: 'ac-ag-gm' }, personas.map((u) => { const dentro = g.miembros.includes(u.id);
          return h('button', { type: 'button', class: 'ac-ag-gp' + (dentro ? ' on' : ''), disabled: !edita, 'aria-pressed': String(dentro), title: u.nombre || u.email,
            onclick: () => guardar(g, { miembros: dentro ? g.miembros.filter((x) => x !== u.id) : [...g.miembros, u.id] }) }, av(u), ' ', u.nombre || u.email); })))))
        : h('p', { class: 'muted small' }, 'Todavía no hay grupos.'),
      edita ? nuevo : h('p', { class: 'muted small' }, 'Solo Administración y Dirección pueden crear o cambiar grupos.'));
  }
  await cargar();
  return cont;
}
