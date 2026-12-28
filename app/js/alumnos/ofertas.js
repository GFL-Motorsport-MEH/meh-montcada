// ALUMNOS · Ofertas: promociones y precios especiales (sobre todo para adultos).
// - Lista de control: qué está vigente, qué empieza pronto, qué caduca esta semana y qué ya caducó.
// - «Ver para imprimir o captura»: cartel limpio con las ofertas vigentes de un público (adultos por defecto), listo para
//   imprimir / guardar en PDF o hacer una captura de pantalla y mandarla. Las notas internas nunca salen ahí.
// Permiso al_ofertas (tipo «todo»): dirección y coordinación editan; las profesoras solo las ven.
import { h, clear, cargando, toast, confirmar, fmtEUR2 } from '../ui.js';
import * as api from './api.js';
import * as ac from '../academia/api.js';
import * as subcapas from '../subcapas.js';
import { leerV, guardarV } from '../vista.js';
import { campo, sel, txt, area, fecha, numero, drawer, cabecera, tabla, guardarBoton, refrescar, pill, selCentro, etiquetaCentro, nombreCentro } from '../academia/kit.js';

export const PUBLICOS = [['adultos', 'Adultos'], ['teens', 'Teens'], ['ninos', 'Niños'], ['empresas', 'Empresas'], ['todos', 'Todos']];
const NOM_PUBLICO = Object.fromEntries(PUBLICOS);
const PARA_CARTEL = { adultos: 'Ofertas para adultos', teens: 'Ofertas para teens', ninos: 'Ofertas para niños y niñas', empresas: 'Ofertas para empresas', todos: 'Ofertas' };
const COLORES = ['#d76f9a', '#4f7cff', '#e08a3c', '#5aa469', '#8c6bc8', '#d9b72e', '#2b2b2b'];
const COLOR_DEF = '#d76f9a';
const ESTADOS = [['vigentes', 'Vigentes'], ['proximas', 'Próximas'], ['caducadas', 'Caducadas'], ['todas', 'Todas']];

const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const masDias = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const fLarga = (iso) => (iso ? new Date(iso + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const fCorta = (iso) => (iso ? new Date(iso + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit' }) : '');
export const precioTxt = (n) => (n === null || n === undefined || n === '' ? '' : Number(n) % 1 === 0 ? `${Number(n).toLocaleString('es-ES')} €` : fmtEUR2(Number(n)));

// vigente · proxima · caducada · desactivada
export function estadoOferta(o, hoy = hoyISO()) {
  if (!o.activa) return 'desactivada';
  if (o.fecha_inicio && o.fecha_inicio > hoy) return 'proxima';
  if (o.fecha_fin && o.fecha_fin < hoy) return 'caducada';
  return 'vigente';
}
const caducaPronto = (o, hoy = hoyISO()) => estadoOferta(o, hoy) === 'vigente' && o.fecha_fin && o.fecha_fin <= masDias(hoy, 7);
function pillEstado(o) {
  const e = estadoOferta(o);
  if (e === 'vigente') return caducaPronto(o) ? pill(o.fecha_fin === hoyISO() ? 'Último día' : `Caduca el ${fCorta(o.fecha_fin)}`, 'warn') : pill('Vigente', 'ok');
  if (e === 'proxima') return pill(`Empieza el ${fCorta(o.fecha_inicio)}`, 'proxima');
  if (e === 'caducada') return pill('Caducada', 'off');
  return pill('Desactivada', 'off');
}
const validez = (o) => (o.fecha_inicio && o.fecha_fin ? `Del ${fLarga(o.fecha_inicio)} al ${fLarga(o.fecha_fin)}` : o.fecha_fin ? `Hasta el ${fLarga(o.fecha_fin)}` : o.fecha_inicio ? `Desde el ${fLarga(o.fecha_inicio)}` : '');
const ordenCartel = (a, b) => (b.destacada - a.destacada) || ((a.orden || 0) - (b.orden || 0)) || String(a.fecha_fin || '9999').localeCompare(String(b.fecha_fin || '9999')) || a.titulo.localeCompare(b.titulo, 'es');

// tarjeta de una oferta tal como sale en el cartel (también la vista previa del formulario)
export function tarjetaOferta(o) {
  const color = o.color || COLOR_DEF;
  return h('article', { class: 'of-tarjeta' + (o.destacada ? ' destacada' : ''), style: `--of-c:${color}` },
    o.etiqueta ? h('div', { class: 'of-etiqueta' }, o.etiqueta) : null,
    h('h3', { class: 'of-titulo' }, o.titulo || 'Título de la oferta'),
    o.subtitulo ? h('div', { class: 'of-subtitulo' }, o.subtitulo) : null,
    o.descripcion ? h('p', { class: 'of-desc' }, o.descripcion) : null,
    o.precio !== null && o.precio !== undefined && o.precio !== '' ? h('div', { class: 'of-precio' },
      o.precio_antes ? h('s', { class: 'of-antes' }, precioTxt(o.precio_antes)) : null,
      h('span', { class: 'of-ahora' }, precioTxt(o.precio)),
      o.precio_unidad ? h('span', { class: 'of-unidad' }, o.precio_unidad) : null) : null,
    validez(o) || o.codigo ? h('div', { class: 'of-pie' }, validez(o) ? h('span', {}, validez(o)) : null, o.codigo ? h('span', { class: 'of-codigo' }, 'Código: ', h('strong', {}, o.codigo)) : null) : null,
    o.condiciones ? h('div', { class: 'of-condiciones' }, o.condiciones) : null);
}

export async function renderOfertas(view, ctx) {
  clear(view, cargando());
  const ofertas = await api.ofertas();
  const editor = ctx.edita('al_ofertas');
  const hoy = hoyISO();
  // las vistas se montan fuera del DOM y luego se mueven: todo se pinta dentro de esta raíz, que sí acaba en la pantalla
  const raizVista = h('div');
  clear(view, raizVista);
  const F = { estado: leerV('al.ofertas.estado') || 'vigentes', publico: leerV('al.ofertas.publico') || '' };

  const cuenta = (fn) => ofertas.filter(fn).length;
  const kpi = (n, t, tipo, estado) => h('button', { type: 'button', class: 'of-kpi ' + tipo + (F.estado === estado ? ' activo' : ''), onclick: () => { F.estado = estado; guardarV('al.ofertas.estado', estado); pintar(); } }, h('strong', {}, String(n)), h('span', {}, t));
  const cont = h('div');
  const pasa = (o) => {
    const e = estadoOferta(o, hoy);
    if (F.publico && o.publico !== F.publico && o.publico !== 'todos') return false;
    if (F.estado === 'vigentes') return e === 'vigente';
    if (F.estado === 'proximas') return e === 'proxima';
    if (F.estado === 'caducadas') return e === 'caducada' || e === 'desactivada';
    return true;
  };

  function pintar() {
    const lista = ofertas.filter(pasa).sort(ordenCartel);
    clear(cont,
      h('div', { class: 'of-kpis' },
        kpi(cuenta((o) => estadoOferta(o, hoy) === 'vigente'), 'vigentes', 'ok', 'vigentes'),
        kpi(cuenta((o) => caducaPronto(o, hoy)), 'caducan esta semana', 'warn', 'vigentes'),
        kpi(cuenta((o) => estadoOferta(o, hoy) === 'proxima'), 'próximas', 'info', 'proximas'),
        kpi(cuenta((o) => ['caducada', 'desactivada'].includes(estadoOferta(o, hoy))), 'caducadas o desactivadas', 'off', 'caducadas')),
      h('div', { class: 'filters' },
        h('label', {}, 'Ver ', sel(ESTADOS, F.estado, { onchange: (e) => { F.estado = e.target.value; guardarV('al.ofertas.estado', F.estado); pintar(); } })),
        h('label', {}, 'Para ', sel(PUBLICOS.filter(([v]) => v !== 'todos'), F.publico, { vacio: 'Todos los públicos', onchange: (e) => { F.publico = e.target.value; guardarV('al.ofertas.publico', F.publico); pintar(); } }))),
      tabla([
        { t: 'Oferta', s: (o) => o.titulo, v: (o) => h('span', { class: 'of-celda' }, h('i', { class: 'of-punto', style: `background:${o.color || COLOR_DEF}` }), o.destacada ? h('span', { title: 'Destacada' }, '★ ') : null, h('strong', {}, o.titulo), o.etiqueta ? h('span', { class: 'of-mini-etq' }, o.etiqueta) : null, etiquetaCentro(o.centro_id)) },
        { t: 'Para', s: (o) => NOM_PUBLICO[o.publico] || '', v: (o) => NOM_PUBLICO[o.publico] || '' },
        { t: 'Precio', num: true, s: (o) => Number(o.precio ?? -1), v: (o) => h('span', {}, o.precio_antes ? h('s', { class: 'muted' }, precioTxt(o.precio_antes)) : null, o.precio_antes ? ' ' : null, precioTxt(o.precio), o.precio_unidad ? h('span', { class: 'muted' }, ' ' + o.precio_unidad) : null) },
        { t: 'Desde', s: (o) => o.fecha_inicio || '', v: (o) => fCorta(o.fecha_inicio) },
        { t: 'Hasta', s: (o) => o.fecha_fin || '9999', v: (o) => fCorta(o.fecha_fin) || 'Sin fecha' },
        { t: 'Código', v: (o) => o.codigo || '' },
        { t: 'Estado', s: (o) => estadoOferta(o, hoy), v: (o) => pillEstado(o) },
      ], lista, { onClick: (o) => abrir(o), vacio: F.estado === 'vigentes' ? 'No hay ofertas vigentes.' : 'No hay ofertas con este filtro.' }));
  }

  // ---------- formulario (lateral) con vista previa ----------
  function abrir(o, copia) {
    const base = o || copia || null;
    const d = drawer({ titulo: o ? o.titulo : 'Nueva oferta', ancho: 760 });
    const dis = !editor;
    const F2 = {
      titulo: txt(base?.titulo ? (copia ? `${base.titulo} (copia)` : base.titulo) : '', { placeholder: 'Curso intensivo de verano', disabled: dis }),
      subtitulo: txt(base?.subtitulo, { placeholder: 'Conversación B1-B2, 2 días a la semana', disabled: dis }),
      etiqueta: txt(base?.etiqueta, { placeholder: '-20 %  ·  2x1  ·  Matrícula gratis', disabled: dis }),
      publico: sel(PUBLICOS, base?.publico || 'adultos', { disabled: dis }),
      antes: numero(base?.precio_antes ?? '', { disabled: dis }),
      precio: numero(base?.precio ?? '', { disabled: dis }),
      unidad: txt(base?.precio_unidad, { placeholder: '/mes', disabled: dis }),
      inicio: fecha(copia ? '' : base?.fecha_inicio, { disabled: dis }),
      fin: fecha(copia ? '' : base?.fecha_fin, { disabled: dis }),
      desc: area(base?.descripcion, { disabled: dis, placeholder: 'Lo que incluye la oferta, en dos o tres frases.' }),
      cond: area(base?.condiciones, { disabled: dis, rows: 2, placeholder: 'Plazas limitadas. No acumulable a otros descuentos.' }),
      codigo: txt(base?.codigo, { disabled: dis }),
      color: h('input', { type: 'color', value: base?.color || COLOR_DEF, disabled: dis }),
      centro: selCentro(base ? base.centro_id : undefined),
      destacada: h('input', { type: 'checkbox', checked: !!base?.destacada, disabled: dis }),
      activa: h('input', { type: 'checkbox', checked: base ? base.activa : true, disabled: dis }),
      notas: area(base?.notas_internas, { disabled: dis, rows: 2, placeholder: 'Solo para nosotros: no sale al imprimir.' }),
      orden: numero(base?.orden ?? 0, { step: '1', disabled: dis }),
    };
    F2.centro.disabled = dis;
    const muestras = h('span', { class: 'of-muestras' }, COLORES.map((c) => h('button', { type: 'button', class: 'of-muestra', style: `background:${c}`, title: c, disabled: dis, onclick: () => { F2.color.value = c; previa(); } })));
    const num = (el) => { const v = String(el.value).trim().replace(',', '.'); return v === '' ? null : Number(v); };
    const fila = () => ({
      titulo: F2.titulo.value.trim(), subtitulo: F2.subtitulo.value.trim() || null, etiqueta: F2.etiqueta.value.trim() || null, publico: F2.publico.value,
      precio_antes: num(F2.antes), precio: num(F2.precio), precio_unidad: F2.unidad.value.trim() || null,
      fecha_inicio: F2.inicio.value || null, fecha_fin: F2.fin.value || null, descripcion: F2.desc.value.trim() || null, condiciones: F2.cond.value.trim() || null,
      codigo: F2.codigo.value.trim() || null, color: F2.color.value || null, centro_id: F2.centro.value || null, destacada: F2.destacada.checked, activa: F2.activa.checked,
      notas_internas: F2.notas.value.trim() || null, orden: Number(F2.orden.value || 0),
    });
    const zonaPrevia = h('div', { class: 'of-previa' });
    const previa = () => clear(zonaPrevia, h('div', { class: 'muted', style: 'margin-bottom:6px' }, 'Así sale en el cartel'), tarjetaOferta(fila()));
    d.cuerpo.addEventListener('input', previa); d.cuerpo.addEventListener('change', previa);
    d.cuerpo.append(h('div', { class: 'of-form' },
      h('div', { class: 'form-section' },
        campo('Título', F2.titulo, { full: true, req: true }), campo('Subtítulo', F2.subtitulo, { full: true }),
        campo('Lo que se destaca', F2.etiqueta), campo('Para', F2.publico),
        campo('Precio antes (€)', F2.antes), campo('Precio de la oferta (€)', F2.precio), campo('Unidad del precio', F2.unidad), campo('Código promocional', F2.codigo),
        campo('Desde', F2.inicio), campo('Hasta', F2.fin),
        campo('Descripción', F2.desc, { full: true }), campo('Condiciones (letra pequeña)', F2.cond, { full: true }),
        campo('Color', h('span', { class: 'of-color' }, F2.color, muestras)), campo('Centro', F2.centro),
        campo('Orden en el cartel', F2.orden),
        h('div', { class: 'full of-checks' }, h('label', { class: 'al-check' }, F2.destacada, ' Destacada (sale la primera y más grande)'), h('label', { class: 'al-check' }, F2.activa, ' Activa')),
        campo('Notas internas', F2.notas, { full: true })),
      zonaPrevia));
    previa();
    d.pie.append(
      o ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { d.cerrar(); cartel({ solo: o }); } }, 'Ver para captura') : null,
      editor && o ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { d.cerrar(); abrir(null, o); } }, 'Duplicar') : null,
      editor && o ? h('button', { class: 'btn danger', type: 'button', onclick: async () => {
        if (!await confirmar({ titulo: 'Quitar oferta', texto: `Se quitará «${o.titulo}». Si solo ha terminado, mejor déjala: pasará sola a «Caducadas».`, ok: 'Quitar', peligro: true })) return;
        try { await api.delAc('al_ofertas', o.id); toast('Oferta quitada'); d.cerrar(); refrescar(); } catch (ex) { toast(ex.message, 'error'); }
      } }, 'Quitar') : null,
      editor ? guardarBoton('Guardar', async () => {
        const f = fila();
        if (!f.titulo) { toast('Pon un título.', 'error'); return; }
        if ([f.precio, f.precio_antes].some((x) => x !== null && Number.isNaN(x))) { toast('Revisa los precios: solo números.', 'error'); return; }
        if (f.fecha_inicio && f.fecha_fin && f.fecha_fin < f.fecha_inicio) { toast('La fecha «Hasta» es anterior a «Desde».', 'error'); return; }
        try { if (o) await api.updAc('al_ofertas', o.id, f); else await api.insAc('al_ofertas', f); toast('Oferta guardada'); d.cerrar(); refrescar(); } catch (ex) { toast(ex.message, 'error'); }
      }) : null);
  }

  // ---------- cartel para imprimir o captura ----------
  function cartel({ solo } = {}) {
    subcapas.entrar(() => inicio());
    const C = { publico: leerV('al.ofertas.cartel') || 'adultos', proximas: false };
    const raiz = h('div', { class: 'of-cartel-pantalla' });
    const centro = ac.centrosLista().find((c) => c.id === ac.centroActual()) || null;
    function pintarCartel() {
      const lista = solo ? [solo] : ofertas.filter((o) => { const e = estadoOferta(o, hoy); return (e === 'vigente' || (C.proximas && e === 'proxima')) && (o.publico === C.publico || o.publico === 'todos' || C.publico === 'todos'); }).sort(ordenCartel);
      clear(raiz,
        h('div', { class: 'al-noimp of-barra' },
          h('button', { class: 'btn small ghost', type: 'button', onclick: () => history.back() }, '← Volver'),
          solo ? null : h('label', {}, 'Para ', sel(PUBLICOS, C.publico, { onchange: (e) => { C.publico = e.target.value; guardarV('al.ofertas.cartel', C.publico); pintarCartel(); } })),
          solo ? null : h('label', { class: 'al-check' }, h('input', { type: 'checkbox', checked: C.proximas, onchange: (e) => { C.proximas = e.target.checked; pintarCartel(); } }), ' Incluir las que empiezan pronto'),
          h('span', { class: 'muted' }, 'Para captura: amplía la ventana y recorta el cartel.'),
          h('button', { class: 'btn small primary', type: 'button', onclick: imprimir }, '🖨 Imprimir / PDF')),
        h('div', { class: 'of-cartel' + (solo ? ' solo' : '') },
          h('header', { class: 'of-cab' }, h('img', { src: '/logo.png', alt: 'My English House', class: 'of-logo' }),
            h('div', {}, h('div', { class: 'of-marca' }, 'My English House' + (centro ? ` · ${nombreCentro(centro)}` : '')), h('h2', {}, solo ? (PARA_CARTEL[solo.publico] || 'Oferta').replace('Ofertas', 'Oferta') : PARA_CARTEL[C.publico]))),
          lista.length ? h('div', { class: 'of-rejilla' }, lista.map(tarjetaOferta)) : h('div', { class: 'of-vacio' }, 'No hay ofertas vigentes para este público.'),
          h('footer', { class: 'of-pie-cartel' }, 'Infórmate y apúntate en recepción. Ofertas válidas en las fechas indicadas.')));
    }
    function imprimir() {
      document.body.classList.add('of-imp');
      window.addEventListener('afterprint', () => document.body.classList.remove('of-imp'), { once: true });
      window.print();
    }
    pintarCartel();
    clear(raizVista, raiz);
    window.scrollTo(0, 0);
  }

  function inicio() {
    clear(raizVista, cabecera('Ofertas', 'Promociones y precios especiales: para tenerlas controladas y enseñarlas a los adultos',
      h('button', { class: 'btn small', type: 'button', onclick: () => cartel() }, '🖨 Ver para imprimir o captura'),
      editor ? h('button', { class: 'btn primary small', type: 'button', onclick: () => abrir(null) }, '+ Nueva oferta') : null), cont);
    pintar();
  }
  subcapas.alOrigen(inicio);
  inicio();
}
