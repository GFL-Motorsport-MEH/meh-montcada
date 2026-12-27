// Piezas visuales comunes de las pantallas de permisos (Usuarios › Permisos): la «ficha» de nivel de cada casilla y el
// menú que sale al pulsarla. Niveles: sin acceso · ver · editar; con alcance «asignados» (◐) o «todo» (●).
import { h } from '../ui.js';

// valor '' | 'propio:0' | 'propio:1' | 'todo:0' | 'todo:1' (o 'ver' / 'editar' en la Agenda)
export function nivel(valor) {
  if (!valor) return { cls: 'no', icono: '', txt: '—', asig: false };
  if (valor === 'ver') return { cls: 'ver', icono: '👁', txt: 'Ver', asig: false };
  if (valor === 'editar') return { cls: 'edita', icono: '✎', txt: 'Editar', asig: false };
  const [alcance, e] = valor.split(':');
  return { cls: e === '1' ? 'edita' : 'ver', icono: e === '1' ? '✎' : '👁', txt: e === '1' ? 'Editar' : 'Ver', asig: alcance === 'propio' };
}

// contenido de una ficha (botón o etiqueta)
export function fichaNivel(valor, { si = false } = {}) {
  const n = nivel(valor);
  if (si && valor) return [h('span', { class: 'pn-ico' }, '✓'), h('span', {}, 'Sí')];
  return [n.icono ? h('span', { class: 'pn-ico', 'aria-hidden': 'true' }, n.icono) : null, h('span', {}, n.txt), n.asig ? h('span', { class: 'pn-asig', title: 'Solo lo asignado' }, '👤') : null].filter(Boolean);
}
export function claseNivel(valor) { const n = nivel(valor); return `pn ${n.cls}${n.asig ? ' asig' : ''}`; }

// menú de opciones bajo una casilla; devuelve una promesa con el valor elegido (o null si se cierra sin elegir)
let abierto = null;
export function elegirNivel(ancla, opciones, actual, { si = false } = {}) {
  if (abierto) abierto.cerrar(null);
  return new Promise((resolver) => {
    const menu = h('div', { class: 'pn-menu', role: 'menu' },
      opciones.map(([v, t]) => h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(v === actual), class: claseNivel(v) + (v === actual ? ' actual' : ''), onclick: () => cerrar(v) },
        ...(si && v ? [h('span', { class: 'pn-ico' }, '✓')] : (nivel(v).icono ? [h('span', { class: 'pn-ico', 'aria-hidden': 'true' }, nivel(v).icono)] : [])), h('span', {}, t))));
    document.body.append(menu);
    const r = ancla.getBoundingClientRect();
    const ancho = menu.offsetWidth, alto = menu.offsetHeight;
    let left = r.left + window.scrollX + r.width / 2 - ancho / 2;
    left = Math.max(8 + window.scrollX, Math.min(left, window.scrollX + document.documentElement.clientWidth - ancho - 8));
    let top = r.bottom + window.scrollY + 4;
    if (r.bottom + alto + 8 > window.innerHeight && r.top - alto - 4 > 0) top = r.top + window.scrollY - alto - 4;
    menu.style.left = left + 'px'; menu.style.top = top + 'px';
    (menu.querySelector('.actual') || menu.querySelector('button'))?.focus();
    const fuera = (e) => { if (!menu.contains(e.target) && e.target !== ancla && !ancla.contains(e.target)) cerrar(null); };
    const tecla = (e) => { if (e.key === 'Escape') { cerrar(null); ancla.focus(); } };
    setTimeout(() => { document.addEventListener('pointerdown', fuera, true); document.addEventListener('keydown', tecla, true); }, 0);
    function cerrar(v) {
      document.removeEventListener('pointerdown', fuera, true); document.removeEventListener('keydown', tecla, true);
      menu.remove(); abierto = null; resolver(v);
    }
    abierto = { cerrar };
  });
}

// leyenda corta de los niveles
export function leyendaNiveles({ asignados = true } = {}) {
  return h('div', { class: 'pn-leyenda' },
    h('span', { class: 'pn no' }, '—'), h('span', { class: 'muted' }, 'Sin acceso'),
    h('span', { class: 'pn ver' }, h('span', { class: 'pn-ico' }, '👁'), 'Ver'),
    h('span', { class: 'pn edita' }, h('span', { class: 'pn-ico' }, '✎'), 'Editar'),
    asignados ? h('span', { class: 'pn ver asig' }, h('span', { class: 'pn-ico' }, '👁'), 'Ver', h('span', { class: 'pn-asig' }, '👤')) : null,
    asignados ? h('span', { class: 'muted' }, '= solo lo asignado (sus grupos, alumnos y tutorías)') : null);
}
