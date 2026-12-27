// Usuarios > Permisos de los roles: matriz editable (rol × permiso). Solo la ve el administrador.
// Lo que se guarda aquí es lo que aplica la base de datos (tabla rol_permisos); el rol Administrador siempre lo tiene todo.
// Cada casilla es una ficha (— / 👁 Ver / ✎ Editar, con 👤 si es solo lo asignado); al pulsarla sale un menú con las opciones.
import { h, clear, toast, cargando, confirmar } from '../ui.js';
import { getRoles, getPermisosRoles, guardarPermisos, getDominios } from '../db.js';
import { GRUPOS_PERMISOS, OPCIONES, celda, RECOMENDADOS } from '../permisos.js';
import { renderPermisosTareas } from './permisos-tareas.js';
import { fichaNivel, claseNivel, elegirNivel, leyendaNiveles } from './perm-ui.js';
import { colorDe, iniciales } from '../academia/kit.js';

const COLOR_ROL = { admin: '#475569', direccion: '#7c3aed', coordinacion: '#0d9488', profesora: '#2563eb', escaner: '#b45309' };
const avatarRol = (r) => h('span', { class: 'pr-av', style: `background:${COLOR_ROL[r.rol] || colorDe(r.nombre)}` }, iniciales(r.nombre || r.rol));

export async function renderPermisosRoles(cont, ctx) {
  clear(cont, cargando());
  const [roles, filas] = await Promise.all([getRoles(), getPermisosRoles()]);
  const editables = roles.filter((r) => r.rol !== 'admin');
  const admin = roles.find((r) => r.rol === 'admin') || { rol: 'admin', nombre: 'Administrador' };
  const actual = new Map(filas.map((f) => [`${f.rol}|${f.permiso}`, celda(f)]));
  const cambios = new Map(); // 'rol|permiso' -> valor nuevo
  const valor = (rol, permiso) => (cambios.has(`${rol}|${permiso}`) ? cambios.get(`${rol}|${permiso}`) : actual.get(`${rol}|${permiso}`) || '');
  const nombreRol = (rol) => roles.find((r) => r.rol === rol)?.nombre || rol;
  const todos = GRUPOS_PERMISOS.flatMap((g) => g.items);

  const btnGuardar = h('button', { class: 'btn primary', type: 'button', disabled: true }, 'Guardar cambios');
  const btnDescartar = h('button', { class: 'btn', type: 'button', disabled: true }, 'Descartar');
  const celdas = new Map(); // 'rol|permiso' -> botón

  function pintarCelda(rol, p) {
    const b = celdas.get(`${rol}|${p.k}`); const v = valor(rol, p.k);
    b.className = claseNivel(v) + (cambios.has(`${rol}|${p.k}`) ? ' cambiado' : '');
    b.replaceChildren(...fichaNivel(v, { si: p.tipo === 'si' }));
    b.title = `${nombreRol(rol)} · ${p.n}: ${(OPCIONES[p.tipo].find(([x]) => x === v) || [0, 'Sin acceso'])[1]}`;
  }
  function marcar(rol, p, v) {
    const k = `${rol}|${p.k}`;
    if (v === (actual.get(k) || '')) cambios.delete(k); else cambios.set(k, v);
    pintarCelda(rol, p); refrescarBoton();
  }
  function refrescarBoton() {
    btnGuardar.disabled = !cambios.size; btnDescartar.disabled = !cambios.size;
    btnGuardar.textContent = cambios.size ? `Guardar cambios (${cambios.size})` : 'Guardar cambios';
  }

  const tbody = h('tbody');
  for (const g of GRUPOS_PERMISOS) {
    tbody.append(h('tr', { class: 'pr-grupo' }, h('td', { colspan: String(2 + editables.length) }, h('span', { 'aria-hidden': 'true' }, g.icono || ''), ' ', g.grupo)));
    for (const p of g.items) {
      const tr = h('tr', {},
        h('th', { scope: 'row', class: 'pr-permiso', title: p.t }, p.n, p.dinero ? h('span', { class: 'pr-dinero', title: 'Da acceso a datos de dinero' }, '€') : null),
        h('td', { class: 'pr-celda' }, h('span', { class: 'pn edita fijo', title: 'El administrador siempre tiene acceso total' }, h('span', { class: 'pn-ico' }, '✎'), 'Todo')));
      for (const r of editables) {
        const b = h('button', { type: 'button', 'aria-label': `${p.n} · ${r.nombre}`, onclick: async () => {
          const v = await elegirNivel(b, OPCIONES[p.tipo], valor(r.rol, p.k), { si: p.tipo === 'si' });
          if (v !== null) marcar(r.rol, p, v);
        } });
        celdas.set(`${r.rol}|${p.k}`, b);
        pintarCelda(r.rol, p);
        tr.append(h('td', { class: 'pr-celda' }, b));
      }
      tbody.append(tr);
    }
  }

  btnDescartar.addEventListener('click', () => {
    const ks = [...cambios.keys()]; cambios.clear();
    for (const k of ks) { const [rol, permiso] = k.split('|'); pintarCelda(rol, todos.find((x) => x.k === permiso)); }
    refrescarBoton();
  });

  btnGuardar.addEventListener('click', async () => {
    const lista = [...cambios.entries()].map(([k, v]) => { const [rol, permiso] = k.split('|'); return { rol, permiso, valor: v, antes: actual.get(k) || '' }; });
    const linea = (c) => { const p = todos.find((x) => x.k === c.permiso); const t = (v) => (OPCIONES[p.tipo].find(([x]) => x === v) || [0, v])[1]; return `${nombreRol(c.rol)} · ${p.n}: ${t(c.antes)} → ${t(c.valor)}`; };
    const ok = await confirmar({
      titulo: 'Guardar permisos',
      texto: h('div', {}, h('p', {}, 'Se aplican al momento. Quien esté dentro los verá al recargar la página.'),
        h('ul', { class: 'small', style: 'margin:6px 0 0; padding-left:18px' }, lista.map((c) => h('li', {}, linea(c))))),
      ok: 'Guardar',
    });
    if (!ok) return;
    btnGuardar.disabled = true;
    try {
      await guardarPermisos(lista);
      for (const c of lista) { const k = `${c.rol}|${c.permiso}`; if (c.valor) actual.set(k, c.valor); else actual.delete(k); }
      cambios.clear();
      for (const c of lista) pintarCelda(c.rol, todos.find((x) => x.k === c.permiso));
      refrescarBoton();
      toast('Permisos guardados');
    } catch (ex) { btnGuardar.disabled = false; toast('No se han guardado: ' + ex.message, 'error'); }
  });

  // volver un rol a lo recomendado (queda pendiente de guardar)
  const selReset = h('select', { 'aria-label': 'Rol a restablecer' }, editables.filter((r) => RECOMENDADOS[r.rol]).map((r) => h('option', { value: r.rol }, r.nombre)));
  const btnReset = h('button', { class: 'btn small', type: 'button', onclick: () => {
    const rec = RECOMENDADOS[selReset.value] || {};
    for (const p of todos) marcar(selReset.value, p, rec[p.k] || '');
    toast('Valores recomendados puestos: revisa y pulsa «Guardar cambios».');
  } }, 'Restablecer');

  const cajaTareas = h('div', { style: 'margin-top:12px' });
  const cajaDominios = h('div', { style: 'margin-top:12px' });
  clear(cont,
    h('div', { class: 'card' },
      h('div', { class: 'pr-cab' }, h('h3', {}, 'Roles y permisos'), leyendaNiveles()),
      h('div', { class: 'table-wrap' }, h('table', { class: 'pr-matriz' },
        h('thead', {}, h('tr', {}, h('th', {}),
          [admin, ...editables].map((r) => h('th', { class: 'pr-rol', title: r.descripcion || '' }, avatarRol(r), h('span', {}, r.nombre))))),
        tbody)),
      h('div', { class: 'pr-pie' }, btnGuardar, btnDescartar, h('span', { class: 'pr-sep' }),
        h('span', { class: 'muted small' }, 'Valores recomendados para'), selReset, btnReset)),
    cajaTareas, cajaDominios);
  renderPermisosTareas(cajaTareas, ctx);
  renderDominios(cajaDominios, todos);
}

// Datos que comparten varios módulos (alumnos, grupos, cuotas…) y qué permisos los abren. Es la misma lista que usa la base de
// datos (tabla perm_dominios). Detalle técnico: va plegado.
async function renderDominios(cont, todos) {
  const doms = await getDominios();
  if (!doms.length) { clear(cont); return; }
  const nombre = new Map(todos.map((p) => [p.k, p.n]));
  const chips = (d, acc) => {
    const ps = d.permisos.filter((p) => acc.includes(p.accion)).map((p) => nombre.get(p.permiso) || p.permiso).sort((a, b) => a.localeCompare(b, 'es'));
    return ps.length ? h('div', { class: 'pr-chips' }, ps.map((t) => h('span', { class: 'pr-chip' }, t))) : h('span', { class: 'muted' }, '—');
  };
  clear(cont, h('details', { class: 'card pr-dominios', id: 'datos-compartidos' },
    h('summary', {}, h('strong', {}, 'Datos compartidos entre módulos'), h('span', { class: 'muted small' }, ' · qué permisos abren cada tipo de dato')),
    h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Datos'), h('th', {}, '👁 Ver todo'), h('th', {}, '👤 Ver asignados'), h('th', {}, '✎ Editar'))),
      h('tbody', {}, doms.map((d) => h('tr', { 'data-dominio': d.dominio, title: d.descripcion || '' },
        h('td', {}, h('strong', {}, d.nombre)),
        h('td', {}, chips(d, ['ve', 'alguno'])), h('td', {}, chips(d, ['propio'])),
        h('td', {}, d.permisos.some((p) => p.accion === 'edita') ? chips(d, ['edita']) : h('span', { class: 'muted small' }, 'su propio permiso')))))))));
}
