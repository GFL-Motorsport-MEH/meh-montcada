// Mejoras software (dentro de Tareas): el equipo apunta cosas a mejorar de la app, indicando módulo y pestaña.
import { h, clear, cargando, toast, confirmar } from '../ui.js';
import * as api from './api.js';
import { cabecera, refrescar } from './kit.js';
import { vista, vincular, avisoFiltros } from '../vista.js';

const MODULOS = { facturacion: 'Facturación', academia: 'Academia', trabajadores: 'Teachers' };
const OTRA = 'General / otra';
const PESTANAS = {
  facturacion: ['Panel', 'Gastos', 'Escáner', 'Ingresos', 'Pagos', 'Remesas', 'Balance', 'Control', 'Listados y datos', 'Configuración', 'Usuarios', OTRA],
  academia: ['Alumnos', 'Seguimiento', 'Tutorías', 'Bajas', 'Grupos', 'Horarios', 'Calendario', 'Recogidas', 'Tareas', 'Stocks', 'Protocolos', 'Programaciones', OTRA],
  trabajadores: ['Mi portal', 'Fichar', 'Contrato y horario', 'Bolsa de horas', 'Documentos', 'Equipo', OTRA],
};
const F = vista('mejoras.f', { modulo: 'all', estado: 'pend', q: '', ver: 'mejoras' });
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fechaHora = (ts) => { const d = new Date(ts); return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()} · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const sel = (opciones, valor, extra = {}) => h('select', extra, opciones.map(([v, l]) => h('option', { value: v, selected: v === valor }, l)));

export async function renderMejoras(view, ctx, { conmutador } = {}) {
  clear(view, cargando());
  const [lista, usuarios, cambios] = await Promise.all([api.mejoras(), api.usuarios().catch(() => []), api.cambiosSoftware().catch(() => [])]);
  const yo = ctx.state.perfil;
  const editor = ctx.edita('ac_tareas');
  const nombreDe = (id) => { const u = [...usuarios, yo].find((x) => x?.id === id); return u ? (u.nombre || u.email) : ''; };
  const recargar = () => { api.invalidar(); refrescar(); };

  // ---- alta ----
  const nuevo = h('textarea', { rows: 2, placeholder: 'Escribe aquí qué hay que mejorar o qué te ha fallado…', 'aria-label': 'Comentario', disabled: !editor });
  const modulo = sel(Object.entries(MODULOS), 'academia', { 'aria-label': 'Módulo', disabled: !editor });
  const pestana = sel([], '', { 'aria-label': 'Pestaña', disabled: !editor });
  const llenarPestanas = () => { clear(pestana, PESTANAS[modulo.value].map((p) => h('option', { value: p }, p))); };
  modulo.addEventListener('change', llenarPestanas); llenarPestanas();
  async function crear() {
    if (!nuevo.value.trim()) { toast('Escribe el comentario', 'error'); return; }
    try { await api.ins('ac_mejoras_software', { comentario: nuevo.value.trim(), modulo: modulo.value, pestana: pestana.value }); nuevo.value = ''; recargar(); } catch (ex) { toast(ex.message, 'error'); }
  }

  // ---- listado ----
  const cont = h('div', { class: 'ac-mej-lista' });
  async function guardar(m, parche) {
    try { Object.assign(m, await api.upd('ac_mejoras_software', m.id, parche)); } catch (ex) { toast(ex.message, 'error'); }
    pintar();
  }
  function fila(m) {
    const autor = nombreDe(m.created_by);
    const puedeBorrar = editor && (m.created_by === yo.id || yo.rol === 'admin');
    return h('div', { class: 'ac-mej' + (m.estado === 'hecha' ? ' hecha' : ''), dataset: { id: m.id } },
      h('input', { type: 'checkbox', class: 'ac-cb', checked: m.estado === 'hecha', disabled: !editor, title: 'Marcar como hecha', 'aria-label': 'Hecha', onchange: (e) => guardar(m, { estado: e.target.checked ? 'hecha' : 'pend' }) }),
      h('textarea', { class: 'ac-mej-txt', rows: 1, title: m.comentario, disabled: !editor, 'aria-label': 'Comentario', onchange: (e) => { if (e.target.value.trim()) guardar(m, { comentario: e.target.value.trim() }); else e.target.value = m.comentario; } }, m.comentario),
      h('div', { class: 'ac-mej-meta' },
        sel(Object.entries(MODULOS), m.modulo, { disabled: !editor, 'aria-label': 'Módulo', onchange: (e) => guardar(m, { modulo: e.target.value, pestana: OTRA }) }),
        sel((PESTANAS[m.modulo].includes(m.pestana) || !m.pestana ? PESTANAS[m.modulo] : [...PESTANAS[m.modulo], m.pestana]).map((p) => [p, p]), m.pestana || OTRA, { disabled: !editor, 'aria-label': 'Pestaña', onchange: (e) => guardar(m, { pestana: e.target.value }) }),
        h('span', { class: 'muted small' }, `${autor ? autor + ' · ' : ''}${fechaHora(m.created_at)}`),
        puedeBorrar ? h('button', { class: 'ac-x', type: 'button', title: 'Borrar', 'aria-label': 'Borrar', onclick: async () => { if (await confirmar({ titulo: 'Borrar comentario', texto: m.comentario.slice(0, 120), ok: 'Borrar', peligro: true })) { try { await api.del('ac_mejoras_software', m.id); recargar(); } catch (ex) { toast(ex.message, 'error'); } } } }, '✕') : null));
  }
  function pintar() {
    const q = F.q.trim().toLowerCase();
    const it = lista.filter((m) => (F.modulo === 'all' || m.modulo === F.modulo) && (F.estado === 'all' || m.estado === F.estado) && (!q || `${m.comentario} ${m.pestana || ''}`.toLowerCase().includes(q)))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    clear(cont, it.length ? it.map(fila) : h('div', { class: 'card empty' }, 'No hay comentarios con estos filtros.'));
    document.querySelectorAll('.ac-mej-f [data-m]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.m === F.modulo)));
    avisoM?.actualizar?.();
    document.querySelectorAll('.ac-mej-f [data-e]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.e === F.estado)));
  }
  const avisoM = avisoFiltros(F, { etiquetas: { modulo: 'Módulo', estado: 'Estado', q: 'Búsqueda' }, formato: { modulo: (v) => (v === 'all' ? '' : MODULOS[v] || v), estado: (v) => (v === 'all' ? '' : v === 'pend' ? 'Pendientes' : 'Hechas') }, alLimpiar: () => { F.modulo = 'all'; F.estado = 'all'; pintar(); } });
  const fMod = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Módulo' }, [['all', 'Todos'], ...Object.entries(MODULOS)].map(([k, l]) => h('button', { class: 'seg-btn', type: 'button', dataset: { m: k }, onclick: () => { F.modulo = k; pintar(); } }, l)));
  const fEst = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Estado' }, [['pend', 'Pendientes'], ['hecha', 'Hechas'], ['all', 'Todas']].map(([k, l]) => h('button', { class: 'seg-btn', type: 'button', dataset: { e: k }, onclick: () => { F.estado = k; pintar(); } }, l)));

  const btnLog = h('button', { class: 'btn ac-mej-logbtn', type: 'button', title: 'Lo que se ha ido cambiando en la app, por fecha', onclick: () => { F.ver = 'log'; refrescar(); } }, `📜 Registro de cambios (${cambios.length})`);
  if (F.ver === 'log') return pintarRegistro(view, ctx, { conmutador, cambios, editor, nombreDe, volver: () => { F.ver = 'mejoras'; refrescar(); } });
  clear(view, cabecera('Tareas', `${lista.filter((m) => m.estado === 'pend').length} mejoras pendientes`, conmutador),
    h('div', { class: 'card ac-mej-nueva' }, h('h3', { class: 'sub-titulo' }, 'Nueva mejora del software'), nuevo,
      h('div', { class: 'ac-mej-meta' }, modulo, pestana, h('button', { class: 'btn primary', type: 'button', disabled: !editor, onclick: crear }, 'Añadir'))),
    h('div', { class: 'ac-filtros ac-mej-f' }, fMod, fEst, vincular(F, 'q', h('input', { type: 'search', placeholder: 'Buscar…', 'aria-label': 'Buscar mejoras', oninput: (e) => { F.q = e.target.value; pintar(); } })), btnLog),
    avisoM,
    cont);
  pintar();
}

// ---- Registro de cambios: qué se ha cambiado en la app y cuándo (lo apunta Claude cuando se le pide, o el equipo a mano) ----
const FL = vista('mejoras.log', { modulo: 'all', q: '' });
const fechaLarga = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(y, m - 1, d)).replace(/^./, (c) => c.toUpperCase()); };
function pintarRegistro(view, ctx, { conmutador, cambios, editor, nombreDe, volver }) {
  const recargar = () => { api.invalidar(); refrescar(); };
  const cont = h('div', { class: 'ac-log' });
  async function guardar(c, parche) { try { Object.assign(c, await api.upd('ac_cambios_software', c.id, parche)); } catch (ex) { toast(ex.message, 'error'); } pintar(); }
  function linea(c) {
    return h('div', { class: 'ac-log-l', dataset: { id: c.id } },
      h('span', { class: 'ac-log-tag', title: MODULOS[c.modulo] || c.modulo }, c.pestana || MODULOS[c.modulo] || ''),
      editor ? h('input', { class: 'ac-log-txt', value: c.texto, 'aria-label': 'Cambio', onchange: (e) => { if (e.target.value.trim()) guardar(c, { texto: e.target.value.trim() }); else e.target.value = c.texto; } }) : h('span', { class: 'ac-log-txt' }, c.texto),
      editor ? h('button', { class: 'ac-x', type: 'button', title: 'Borrar', 'aria-label': 'Borrar', onclick: async () => { if (await confirmar({ titulo: 'Borrar del registro', texto: c.texto.slice(0, 120), ok: 'Borrar', peligro: true })) { try { await api.del('ac_cambios_software', c.id); recargar(); } catch (ex) { toast(ex.message, 'error'); } } } }, '×') : null);
  }
  function pintar() {
    const q = FL.q.trim().toLowerCase();
    const it = cambios.filter((c) => (FL.modulo === 'all' || c.modulo === FL.modulo) && (!q || `${c.texto} ${c.pestana || ''}`.toLowerCase().includes(q)));
    const dias = new Map(); for (const c of it) (dias.get(c.fecha) || dias.set(c.fecha, []).get(c.fecha)).push(c);
    clear(cont, dias.size ? [...dias.keys()].sort().reverse().map((f) => h('div', { class: 'card ac-log-dia' },
      h('h3', { class: 'sub-titulo' }, fechaLarga(f), h('span', { class: 'muted small' }, ` · ${dias.get(f).length} cambio${dias.get(f).length === 1 ? '' : 's'}`)),
      dias.get(f).sort((a, b) => a.created_at.localeCompare(b.created_at)).map(linea))) : h('div', { class: 'card empty' }, 'No hay cambios con estos filtros.'));
    document.querySelectorAll('.ac-log-f [data-m]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.m === FL.modulo)));
  }
  // alta a mano
  const texto = h('input', { type: 'text', placeholder: 'Apuntar un cambio: qué se ha cambiado (corto y claro)…', 'aria-label': 'Nuevo cambio' });
  const fecha = h('input', { type: 'date', value: new Date().toLocaleDateString('sv-SE'), 'aria-label': 'Fecha' });
  const modulo = sel(Object.entries(MODULOS), 'academia', { 'aria-label': 'Módulo' });
  const pestana = sel([], '', { 'aria-label': 'Pestaña' });
  const llenar = () => clear(pestana, PESTANAS[modulo.value].map((p) => h('option', { value: p }, p)));
  modulo.addEventListener('change', llenar); llenar();
  const anadir = async () => {
    if (!texto.value.trim()) { toast('Escribe el cambio', 'error'); return; }
    try { await api.ins('ac_cambios_software', { texto: texto.value.trim(), fecha: fecha.value || null, modulo: modulo.value, pestana: pestana.value === OTRA ? null : pestana.value }); texto.value = ''; recargar(); } catch (ex) { toast(ex.message, 'error'); }
  };
  const fMod = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Módulo' }, [['all', 'Todos'], ...Object.entries(MODULOS)].map(([k, l]) => h('button', { class: 'seg-btn', type: 'button', dataset: { m: k }, onclick: () => { FL.modulo = k; pintar(); } }, l)));
  clear(view, cabecera('Tareas', `Registro de cambios · ${cambios.length}`, conmutador),
    editor ? h('div', { class: 'card ac-log-nuevo' }, texto, fecha, modulo, pestana, h('button', { class: 'btn primary', type: 'button', onclick: anadir }, 'Apuntar')) : null,
    h('div', { class: 'ac-filtros ac-log-f' }, fMod, vincular(FL, 'q', h('input', { type: 'search', placeholder: 'Buscar…', 'aria-label': 'Buscar en el registro', oninput: (e) => { FL.q = e.target.value; pintar(); } })),
      h('button', { class: 'btn ac-mej-logbtn', type: 'button', onclick: volver }, '← Volver a mejoras')),
    cont);
  pintar();
}
