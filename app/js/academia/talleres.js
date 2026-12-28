// Calendario de TALLERES (pestaña de Calendario). Kids L1–L5: 5 talleres = 5 aulas. Cada día cada nivel está en un taller distinto
// y van rotando por bloques (lunes–martes / miércoles–viernes); una unidad = los 5 talleres. /H = unidad de Halloween, /C = de Christmas.
// Un festivo da el taller por hecho: la rotación no se mueve. Las reglas están en talleres_motor.js.
// Cada nivel dura 2 cursos: libros y materiales van por EDICIÓN (1 o 2). Lo que se apunta en cada taller (unidad + taller + nivel):
// notas y lista de la compra, se guarda por edición y sirve para dentro de dos años.
// Vistas: todos los niveles (día × nivel), un nivel (calendario por meses), la extraescolar de Elvira y «Reunión» (los talleres
// de la semana que viene con sus notas y la lista de la compra, para la reunión de los martes).
// «Generar calendario de talleres» crea el de un curso nuevo; un cambio a mano puede recalcular todo lo que viene detrás.
import { leerV, guardarV } from '../vista.js';
import { h, clear, cargando, toast, confirmar, normalizar } from '../ui.js';
import { supabase } from '../db.js';
import * as api from './api.js';
import { campo, sel, txt, fecha, drawer, guardarBoton } from './kit.js';
import { vistaLecciones, parrillaSemanal, LIBROS } from './talleres_lecciones.js';
import { ORDEN, clasificador, bloques, generarNivel, generarExtraescolar, recalcularDesde, diferencias, pausasDesdeMarcas, iniciosEspeciales, esEspecial, dsem, lunesDe, sumar } from './talleres_motor.js';

export const TALLERES = [
  ['arts', 'Arts & Crafts', '#e0709a'],
  ['cooking', 'Cooking & Gardening', '#e08a3c'],
  ['drama', 'Drama & Media', '#8c6bc8'],
  ['science', 'Science & Robotics', '#2e9d5b'],
  ['writers', 'Writers & Readers', '#d4b106'],
];
const T = Object.fromEntries(TALLERES.map(([k, n, c]) => [k, { n, c, corto: n.split(' ')[0] }]));
const NIVELES = [1, 2, 3, 4, 5];
const TIPOS_MAT = [['super', '🛒 Súper (lista de la compra)'], ['comprar', '🛍️ A comprar'], ['pack', '📦 Welcome pack'], ['aula', '🏫 Ya hay en el aula']];
const TIPO_MAT = Object.fromEntries(TIPOS_MAT);
// el pack del welcome pack ya no es una línea de materiales: va en la zona «📦 Pack del welcome pack» de la ficha (solo Arts y Science)
const TIPOS_MAT_EDIT = TIPOS_MAT.filter(([k]) => k !== 'pack');
const CON_PACK = new Set(['arts', 'science']);
// vista previa flotante al pasar el ratón (parrilla semanal, recetas de las notas)
let popTall = null;
function conPreview(el, contenido) {
  if (!el) return el;
  const quitar = () => { popTall?.remove(); popTall = null; };
  el.removeAttribute('title');
  el.addEventListener('mouseenter', () => {
    quitar(); popTall = h('div', { class: 'ac-tall-pop', role: 'tooltip' }, contenido()); document.body.append(popTall);
    const r = el.getBoundingClientRect(); const w = popTall.offsetWidth; const hh = popTall.offsetHeight;
    const x = Math.min(window.innerWidth - w - 8, Math.max(8, r.left)); const y = r.bottom + hh + 8 > window.innerHeight ? Math.max(8, r.top - hh - 6) : r.bottom + 6;
    popTall.style.left = `${x}px`; popTall.style.top = `${y}px`;
  });
  el.addEventListener('mouseleave', quitar);
  return el;
}
const COLOR_NIVEL = { 1: '#2563eb', 2: '#0d9488', 3: '#ca8a04', 4: '#dc2626', 5: '#7c3aed' };
const EMOJI_T = { arts: '🎨', cooking: '🍳', drama: '🎭', science: '🔬', writers: '📚' };
const TIPOS_NOTA = [['nota', '📝 Nota'], ['cuidado', '⚠️ Cuidado con…'], ['cambio', '🔄 Cambio de material / pack'], ['receta', '🍰 Receta (al pasar el ratón y al imprimir)']];
const TIPO_NOTA = Object.fromEntries(TIPOS_NOTA);
const SIN_CLASE = ['festivo', 'vacaciones', 'sin_clase', 'camp'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DSEM = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
const DIAS = [['0', 'Lunes'], ['1', 'Martes'], ['2', 'Miércoles'], ['3', 'Jueves'], ['4', 'Viernes']];
const aF = (s) => new Date(`${s}T00:00:00Z`);
const corto = (s) => aF(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const largo = (s) => aF(s).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const fechaHora = (s) => (s ? new Date(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const especial = (u) => (/\/H$/i.test(u || '') ? ' 🎃' : /\/C$/i.test(u || '') ? ' 🎄' : '');
const err = (r) => { if (r?.error) { toast(r.error.message, 'error'); return true; } return false; };
const otraEd = (e) => (e === 1 ? 2 : 1);

export async function vistaTalleres(ctx, curso, rango) {
  const editor = ctx.edita('ac_calendario');
  const [ini, fin] = rango;
  const raiz = h('div', { class: 'ac-tall' });
  let vista = leerV('talleres.vista', 'todos'); // todos | 1..5 | elvira | reunion
  let plan = []; let marcas = []; let materiales = []; let notas = []; let compras = new Set(); let conf = null;
  let lecciones = []; let fichas = []; let grupos = []; let alumnoPor = new Map();
  const edicion = () => conf?.edicion || null;
  // Supabase devuelve como mucho 1000 filas por consulta: el plan del curso (≈1060 filas) y los materiales (≈1100) se cortaban
  // (por eso a partir del 8 de junio no salía ningún taller). Se piden por páginas.
  async function todas(tabla, build) {
    const out = [];
    for (let desde = 0; ; desde += 1000) {
      const r = await build(supabase.from(tabla).select('*')).order('id').range(desde, desde + 999);
      if (r.error) return { error: r.error, data: null };
      out.push(...(r.data || [])); if ((r.data || []).length < 1000) return { data: out, error: null };
    }
  }
  async function cargar() {
    const [p, m, mat, no, co, cf, fi, gr, al, le] = await Promise.all([
      todas('ac_talleres_plan', (q) => q.eq('curso_id', curso.id).order('fecha')),
      api.calendarioDias(curso.id).catch(() => []),
      todas('ac_taller_materiales', (q) => q.order('orden')),
      todas('ac_taller_notas', (q) => q.order('created_at')),
      supabase.from('ac_taller_compras').select('*').eq('curso_id', curso.id),
      supabase.from('ac_talleres_config').select('*').eq('curso_id', curso.id).maybeSingle(),
      todas('ac_taller_fichas', (q) => q),
      api.grupos(curso.id).catch(() => []), api.alumnos().catch(() => []),
      todas('ac_lecciones_plan', (q) => q.eq('curso_id', curso.id).order('fecha')),
    ]);
    lecciones = le?.error ? [] : (le?.data || []);
    if (p.error) throw new Error(p.error.message);
    plan = p.data || []; marcas = m || []; materiales = mat.error ? [] : (mat.data || []); notas = no.error ? [] : (no.data || []);
    compras = new Set((co.error ? [] : (co.data || [])).map((x) => x.material_id)); conf = cf.error ? null : (cf.data || null);
    fichas = fi.error ? [] : (fi.data || []); grupos = gr || []; alumnoPor = new Map((al || []).map((a) => [a.id, a]));
  }
  const sinClase = (f) => marcas.some((m) => m.fecha === f && SIN_CLASE.includes(m.tipo));
  const motivo = (f) => marcas.filter((m) => m.fecha === f && SIN_CLASE.includes(m.tipo)).map((m) => m.nombre || m.tipo).join(' · ');
  // del primer «comienzo de clases» al fin de clases (de la configuración) o al 30 de junio
  const primerDia = () => conf?.config?.inicio || marcas.filter((m) => m.tipo === 'inicio_clases').map((m) => m.fecha).sort()[0] || plan[0]?.fecha || ini;
  const finClases = () => { if (conf?.config?.fin) return conf.config.fin; const f = `${Number(ini.slice(0, 4)) + 1}-06-30`; return f < fin ? f : fin; };
  const lectivo = (f) => dsem(f) < 5 && f >= primerDia() && f <= finClases() && !sinClase(f);
  const de = (variante, nivel, f) => plan.find((x) => x.variante === variante && x.nivel === nivel && x.fecha === f);
  // resumen de un taller para la vista previa (parrilla semanal)
  const previewTaller = (x) => { const ed = edicion(); const fi = fichaDe(x.nivel, x.unidad, x.taller, ed) || {};
    const ms = ed ? materiales.filter(clave(x.nivel, x.unidad, x.taller, ed)).sort((a, b) => a.orden - b.orden) : [];
    const ns = ed ? notas.filter(clave(x.nivel, x.unidad, x.taller, ed)) : []; const foto = (fi.fotos || [])[0] || (fi.pack_fotos || [])[0];
    const al = x.taller === 'cooking' && x.fecha ? alergiasDia(x.variante || 'academia', x.nivel, x.fecha) : [];
    return h('div', { class: 'ac-tall-prev', style: `--c:${T[x.taller]?.c || '#888'}` },
      h('div', { class: 'ac-tall-prev-cab' }, h('span', { class: 'ac-niv-tag', style: `--cn:${COLOR_NIVEL[x.nivel]}` }, `L${x.nivel}`), h('b', {}, `${T[x.taller]?.n || x.taller} · u.${x.unidad}`), x.fecha ? h('span', { class: 'muted' }, ` · Día ${diaDeTaller(x.fecha)}`) : null),
      foto ? h('img', { src: supabase.storage.from('talleres').getPublicUrl(foto).data.publicUrl, alt: '' }) : null,
      h('div', { class: 'ac-tall-prev-nom' }, fi.nombre || h('span', { class: 'muted' }, 'Sin nombre')),
      CON_PACK.has(x.taller) ? h('div', { class: 'small' }, fi.sin_pack ? 'Sin pack' : fi.pack_nombre ? `📦 ${fi.pack_nombre}` : '') : null,
      al.length ? h('div', { class: 'small ac-tall-prev-al' }, `⚠ ${alergiasTxt(al)}`) : null,
      ms.length ? h('ul', { class: 'small' }, ms.slice(0, 10).map((m) => h('li', {}, `${m.cantidad ? m.cantidad + ' ' : ''}${m.material}`)), ms.length > 10 ? h('li', { class: 'muted' }, `y ${ms.length - 10} más…`) : null) : null,
      ns.filter((n) => n.tipo !== 'receta').slice(0, 3).map((n) => h('div', { class: 'small muted' }, `${TIPO_NOTA[n.tipo] || ''} ${n.texto.slice(0, 120)}`)),
      ns.some((n) => n.tipo === 'receta') ? h('div', { class: 'small' }, '🍰 Tiene receta') : null,
      x.nota ? h('div', { class: 'small muted' }, x.nota) : null);
  };
  const chip = (x, { conNivel, compacto } = {}) => { if (!x) return null;
    const nom = x.unidad ? nombreDe(x.nivel, x.unidad, x.taller) : ''; const al = x.taller === 'cooking' && x.fecha && x.variante ? alergiasDia(x.variante, x.nivel, x.fecha) : [];
    return h('span', { class: 'ac-tall-chip', style: `--c:${T[x.taller]?.c || '#888'}`, title: `${T[x.taller]?.n || x.taller}${x.unidad ? ' · unidad ' + x.unidad : ''}${nom ? ' · ' + nom : ''}${x.nota ? ' · ' + x.nota : ''}${al.length ? '\n⚠ Alergias: ' + alergiasTxt(al) : ''}` },
      conNivel ? h('b', {}, `L${x.nivel} `) : null, T[x.taller]?.corto || x.taller, x.unidad ? h('small', {}, ` ${x.unidad}${compacto ? '' : especial(x.unidad)}`) : null, al.length ? h('span', { class: 'ac-tall-al', 'aria-label': 'Hay alergias' }, ' ⚠') : null); };
  const clave = (nivel, unidad, taller, ed = edicion()) => (x) => x.edicion === ed && x.nivel === nivel && String(x.unidad) === String(unidad) && x.taller === taller;
  const cuentaInfo = (nivel, unidad, taller) => { const fi = fichas.find(clave(nivel, unidad, taller)); return notas.filter(clave(nivel, unidad, taller)).length + materiales.filter(clave(nivel, unidad, taller)).length + (fi ? (fi.receta ? 1 : 0) + (fi.fotos?.length || 0) + (fi.enlaces?.length || 0) : 0); };
  const nombreDe = (nivel, unidad, taller) => fichas.find(clave(nivel, unidad, taller))?.nombre || '';
  // Alergias: alumnos de ese nivel que tienen clase ese día (grupos Kids, o el grupo de la extraescolar del colegio de la variante)
  // y tienen algo apuntado en «Alergias / intolerancias» de su ficha
  const numNivel = (s) => Number(String(s || '').match(/\d/)?.[0]) || null;
  const sinAlergia = (t) => !t || /^(no|no tienen?|ninguna|-|no tiene)$/i.test(t.trim());
  // alumnos de ese nivel que hacen el taller esos días (para los packs del welcome pack: 1 por alumno)
  function alumnosTaller(variantes, nivel, dias) {
    const ids = new Set();
    for (const f of dias) { const d = dsem(f) + 1;
      for (const g of grupos) {
        if (g.activo === false || numNivel(g.nivel) !== nivel || !(g.sesiones || []).some((x) => x.dia === d)) continue;
        const ok = [...variantes].some((v) => (v === 'academia' ? g.modalidad === 'Kids' : g.modalidad === 'Extraescolar' && normalizar(g.colegio || '').includes(normalizar(v))));
        if (!ok) continue;
        for (const m of g.miembros || []) { if ((m.fecha_alta && m.fecha_alta > f) || (m.fecha_baja && m.fecha_baja <= f) || (m.dias?.length && !m.dias.includes(d))) continue;
          const a = alumnoPor.get(m.alumno_id); if (a && a.estado !== 'baja') ids.add(a.id); }
      } }
    return ids.size;
  }
  function alergiasDia(variante, nivel, f) {
    const d = dsem(f) + 1; const vistos = new Map();
    for (const g of grupos) {
      if (g.activo === false || numNivel(g.nivel) !== nivel) continue;
      if (variante === 'academia' ? g.modalidad !== 'Kids' : !(g.modalidad === 'Extraescolar' && normalizar(g.colegio || '').includes(normalizar(variante)))) continue;
      if (!(g.sesiones || []).some((x) => x.dia === d)) continue;
      for (const m of g.miembros || []) {
        if ((m.fecha_alta && m.fecha_alta > f) || (m.fecha_baja && m.fecha_baja <= f) || (m.dias?.length && !m.dias.includes(d))) continue;
        const a = alumnoPor.get(m.alumno_id); if (!a || a.estado === 'baja' || sinAlergia(a.intolerancias)) continue;
        vistos.set(a.id, { nombre: [a.nombre, a.apellidos].filter(Boolean).join(' ').trim() || a.nombre_completo || 'Alumno', texto: a.intolerancias.trim() });
      }
    }
    return [...vistos.values()].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
  }

  // ---------- ficha de un taller (edición + nivel + unidad + taller) ----------
  // Nombre del taller, alergias (Cooking, de los alumnos de ese nivel esos días), fotos y enlaces, materiales
  // en lista (cantidad, material, dónde se compra, tipo y si ya está comprado este curso) y notas. Todo se edita aquí mismo.
  const fichaDe = (nivel, unidad, taller, ed = edicion()) => fichas.find(clave(nivel, unidad, taller, ed)) || null;
  async function guardarFicha(nivel, unidad, taller, parche, ed = edicion()) {
    const r = await supabase.from('ac_taller_fichas').upsert({ edicion: ed, nivel, unidad: String(unidad), taller, ...parche }, { onConflict: 'edicion,nivel,unidad,taller' }).select().single();
    if (err(r)) return null;
    fichas = [...fichas.filter((x) => x.id !== r.data.id), r.data]; return r.data;
  }
  async function subirFotoTaller(file, nivel, unidad, taller, ed) {
    const bmp = await createImageBitmap(file); const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
    const ruta = `e${ed}/l${nivel}/u${String(unidad).replace(/[^\w]+/g, '-')}/${taller}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
    const r = await supabase.storage.from('talleres').upload(ruta, blob, { contentType: 'image/jpeg' });
    if (r.error) throw new Error(r.error.message);
    return ruta;
  }
  const alergiasTxt = (l) => l.map((a) => `${a.nombre} (${a.texto})`).join(' · ');

  function fichaTaller(nivel, unidad, taller, { alCambiar, fechas = [], variante = 'academia', ed: edPedida } = {}) {
    const caja = h('div', { class: 'ac-tall-ficha' });
    const ed = edPedida || edicion(); // el listado puede abrir la ficha de otra edición
    const gF = (n, u, t, parche) => guardarFicha(n, u, t, parche, ed);
    const avisa = () => alCambiar?.();
    const pintarF = () => {
      if (!ed) { clear(caja, h('div', { class: 'small muted' }, 'Falta saber qué edición es este curso: indícalo en «⚙️ Generar calendario de talleres».')); return; }
      const fi = fichaDe(nivel, unidad, taller, ed) || {};
      const ns = notas.filter(clave(nivel, unidad, taller, ed));
      const ms = materiales.filter(clave(nivel, unidad, taller, ed)).sort((a, b) => a.orden - b.orden);
      const dis = !editor;
      // nombre
      const nombre = h('input', { type: 'text', class: 'ac-tall-nombre', value: fi.nombre || '', placeholder: 'Nombre del taller (p. ej. Banana Pancakes)', disabled: dis, 'aria-label': 'Nombre del taller' });
      nombre.addEventListener('change', async () => { if (await gF(nivel, unidad, taller, { nombre: nombre.value.trim() || null })) { toast('Guardado'); avisa(); } });
      // alergias (solo Cooking)
      const alerg = taller === 'cooking' && fechas.length ? fechas.map((f) => ({ f, l: alergiasDia(variante, nivel, f) })) : [];
      const conAlerg = alerg.filter((x) => x.l.length);
      // fotos
      const fotos = Array.isArray(fi.fotos) ? fi.fotos : [];
      const inFoto = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, 'aria-label': 'Añadir fotos del taller', onchange: async () => {
        const fs = [...inFoto.files]; inFoto.value = ''; if (!fs.length) return;
        try { const rutas = []; for (const f of fs) rutas.push(await subirFotoTaller(f, nivel, unidad, taller, ed));
          if (await gF(nivel, unidad, taller, { fotos: [...(fichaDe(nivel, unidad, taller, ed)?.fotos || []), ...rutas] })) { toast(fs.length === 1 ? 'Foto añadida' : `${fs.length} fotos añadidas`); pintarF(); avisa(); }
        } catch (ex) { toast('No se ha podido subir la foto: ' + ex.message, 'error'); }
      } });
      const quitarFoto = async (ruta) => {
        if (!await confirmar({ titulo: 'Quitar foto', texto: '¿Quitar esta foto del taller?', ok: 'Quitar', peligro: true })) return;
        if (await gF(nivel, unidad, taller, { fotos: fotos.filter((x) => x !== ruta) })) { await supabase.storage.from('talleres').remove([ruta]); pintarF(); avisa(); }
      };
      // pack del welcome pack: nombre, fotos del pack y «sin pack» (0203)
      const packFotos = Array.isArray(fi.pack_fotos) ? fi.pack_fotos : [];
      const packNom = h('input', { type: 'text', value: fi.pack_nombre || '', placeholder: 'Nombre del pack (p. ej. Bear Puzzle)', disabled: dis || !!fi.sin_pack, 'aria-label': 'Nombre del pack' });
      packNom.addEventListener('change', async () => { if (await gF(nivel, unidad, taller, { pack_nombre: packNom.value.trim() || null })) { toast('Guardado'); avisa(); } });
      const sinPack = h('input', { type: 'checkbox', checked: !!fi.sin_pack, disabled: dis, 'aria-label': 'Este taller no lleva pack' });
      sinPack.addEventListener('change', async () => { if (await gF(nivel, unidad, taller, { sin_pack: sinPack.checked })) { pintarF(); avisa(); } });
      const inPack = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, 'aria-label': 'Añadir fotos del pack', onchange: async () => {
        const fs = [...inPack.files]; inPack.value = ''; if (!fs.length) return;
        try { const rutas = []; for (const f of fs) rutas.push(await subirFotoTaller(f, nivel, unidad, taller, ed));
          if (await gF(nivel, unidad, taller, { pack_fotos: [...(fichaDe(nivel, unidad, taller, ed)?.pack_fotos || []), ...rutas] })) { toast('Foto del pack añadida'); pintarF(); avisa(); }
        } catch (ex) { toast('No se ha podido subir la foto: ' + ex.message, 'error'); }
      } });
      const quitarPackFoto = async (ruta) => {
        if (!await confirmar({ titulo: 'Quitar foto', texto: '¿Quitar esta foto del pack?', ok: 'Quitar', peligro: true })) return;
        if (await gF(nivel, unidad, taller, { pack_fotos: packFotos.filter((x) => x !== ruta) })) { await supabase.storage.from('talleres').remove([ruta]); pintarF(); avisa(); }
      };
      // enlaces
      const enlaces = Array.isArray(fi.enlaces) ? fi.enlaces : [];
      const nuevoUrl = h('input', { type: 'url', placeholder: 'https://…', 'aria-label': 'Enlace' }); const nuevoTxt = h('input', { type: 'text', placeholder: 'Texto (opcional)', 'aria-label': 'Texto del enlace' });
      const anadirEnlace = async () => {
        let u = nuevoUrl.value.trim(); if (!u) { nuevoUrl.focus(); return; } if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
        if (await gF(nivel, unidad, taller, { enlaces: [...enlaces, { url: u, texto: nuevoTxt.value.trim() || null }] })) { pintarF(); avisa(); }
      };
      // materiales (lista editable)
      const guardarMat = async (m, parche) => { const r = await supabase.from('ac_taller_materiales').update(parche).eq('id', m.id).select().single(); if (!err(r)) { Object.assign(m, r.data); avisa(); } };
      const celda = (m, k, ph, w) => { const i = h('input', { type: 'text', value: m[k] || '', placeholder: ph, disabled: dis, 'aria-label': ph, style: w ? `width:${w}` : '' });
        i.addEventListener('change', () => { if (k === 'material' && !i.value.trim()) { i.value = m.material; return; } guardarMat(m, { [k]: i.value.trim() || null }); }); return i; };
      const filaMat = (m) => {
        const tipo = sel(m.tipo === 'pack' ? TIPOS_MAT : TIPOS_MAT_EDIT, m.tipo, { disabled: dis, 'aria-label': 'Tipo' }); tipo.addEventListener('change', () => guardarMat(m, { tipo: tipo.value }).then(pintarF));
        return h('tr', { class: compras.has(m.id) ? 'comprado' : '' },
          h('td', {}, m.tipo !== 'aula' ? h('input', { type: 'checkbox', checked: compras.has(m.id), disabled: dis, title: 'Comprado / preparado este curso', 'aria-label': 'Comprado', onchange: async (e) => {
            const r = e.target.checked ? await supabase.from('ac_taller_compras').insert({ material_id: m.id, curso_id: curso.id }) : await supabase.from('ac_taller_compras').delete().eq('material_id', m.id).eq('curso_id', curso.id);
            if (err(r)) { e.target.checked = !e.target.checked; return; } if (e.target.checked) compras.add(m.id); else compras.delete(m.id); pintarF(); avisa();
          } }) : null),
          h('td', {}, celda(m, 'cantidad', 'Cantidad')), h('td', {}, celda(m, 'material', 'Material')), h('td', {}, celda(m, 'lugar', 'Dónde se compra')), h('td', {}, tipo),
          h('td', {}, editor ? h('button', { class: 'ac-x', type: 'button', title: 'Quitar de la lista', 'aria-label': `Quitar ${m.material}`, onclick: async () => { if (!err(await supabase.from('ac_taller_materiales').delete().eq('id', m.id))) { materiales = materiales.filter((x) => x.id !== m.id); pintarF(); avisa(); } } }, '✕') : null));
      };
      const nm = { cant: h('input', { type: 'text', placeholder: 'Cantidad', 'aria-label': 'Cantidad nueva' }), mat: h('input', { type: 'text', placeholder: 'Material', 'aria-label': 'Material nuevo' }),
        lugar: h('input', { type: 'text', placeholder: 'Dónde se compra', 'aria-label': 'Lugar nuevo', list: 'dl-tall-lugar' }), tipo: sel(TIPOS_MAT_EDIT, taller === 'cooking' ? 'super' : 'comprar', { 'aria-label': 'Tipo nuevo' }) };
      const anadirMat = async () => {
        if (!nm.mat.value.trim()) { nm.mat.focus(); return; }
        const r = await supabase.from('ac_taller_materiales').insert({ edicion: ed, nivel, unidad: String(unidad), taller, material: nm.mat.value.trim(), cantidad: nm.cant.value.trim() || null, lugar: nm.lugar.value.trim() || null, tipo: nm.tipo.value, orden: (ms.at(-1)?.orden || 0) + 1 }).select().single();
        if (!err(r)) { materiales.push(r.data); pintarF(); avisa(); setTimeout(() => caja.querySelector('input[aria-label="Material nuevo"]')?.focus(), 0); }
      };
      nm.mat.setAttribute('enterkeyhint', 'done'); nm.mat.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); anadirMat(); } });
      const lugares = [...new Set(materiales.map((m) => m.lugar).filter(Boolean))].sort();
      // notas (editables)
      const tipoN = sel(TIPOS_NOTA, 'nota', {}); const texto = h('textarea', { rows: 2, placeholder: 'Qué hay que tener en cuenta, cuidado con…, qué cambia en el pack…' });
      const filaNota = (n) => {
        if (n.tipo === 'receta') { // receta de repostería: en la ficha solo una etiqueta; el texto, al pasar el ratón y al imprimir
          const t2 = h('textarea', { rows: Math.min(14, Math.max(3, n.texto.split('\n').length)), 'aria-label': 'Receta', hidden: true }, n.texto);
          t2.addEventListener('change', async () => { if (!t2.value.trim()) { t2.value = n.texto; return; } const r = await supabase.from('ac_taller_notas').update({ texto: t2.value.trim() }).eq('id', n.id).select().single(); if (!err(r)) { Object.assign(n, r.data); toast('Receta guardada'); avisa(); } });
          const et = conPreview(h('button', { class: 'ac-tall-receta-chip', type: 'button', title: editor ? 'Clic para editar la receta' : '', onclick: () => { if (editor) t2.hidden = !t2.hidden; } }, '🍰 Receta'),
            () => h('pre', { class: 'ac-tall-receta-txt' }, n.texto));
          return h('li', { class: 'nota-receta ac-tall-nota' }, et, h('pre', { class: 'ac-tall-receta-imp solo-imprimir' }, n.texto), t2,
            editor ? h('button', { class: 'ac-x', type: 'button', title: 'Borrar la receta', 'aria-label': 'Borrar la receta', onclick: async () => { if (!await confirmar({ titulo: 'Borrar receta', texto: '¿Borrar esta receta?', ok: 'Borrar', peligro: true })) return; if (!err(await supabase.from('ac_taller_notas').delete().eq('id', n.id))) { notas = notas.filter((x) => x.id !== n.id); pintarF(); avisa(); } } }, '✕') : null);
        }
        const t = h('textarea', { rows: Math.min(5, Math.max(1, n.texto.split('\n').length)), disabled: dis, 'aria-label': 'Nota' }, n.texto);
        t.addEventListener('change', async () => { if (!t.value.trim()) { t.value = n.texto; return; } const r = await supabase.from('ac_taller_notas').update({ texto: t.value.trim() }).eq('id', n.id).select().single(); if (!err(r)) { Object.assign(n, r.data); toast('Nota guardada'); avisa(); } });
        const tp = sel(TIPOS_NOTA, n.tipo, { disabled: dis, 'aria-label': 'Tipo de nota' }); tp.addEventListener('change', async () => { const r = await supabase.from('ac_taller_notas').update({ tipo: tp.value }).eq('id', n.id).select().single(); if (!err(r)) { Object.assign(n, r.data); pintarF(); avisa(); } });
        return h('li', { class: `nota-${n.tipo} ac-tall-nota` }, tp, t, h('span', { class: 'muted small' }, fechaHora(n.created_at)),
          editor ? h('button', { class: 'ac-x', type: 'button', title: 'Borrar la nota', 'aria-label': 'Borrar la nota', onclick: async () => { if (!await confirmar({ titulo: 'Borrar nota', texto: '¿Borrar esta nota?', ok: 'Borrar', peligro: true })) return; if (!err(await supabase.from('ac_taller_notas').delete().eq('id', n.id))) { notas = notas.filter((x) => x.id !== n.id); pintarF(); avisa(); } } }, '✕') : null);
      };
      clear(caja,
        h('div', { class: 'ac-tall-sec sec-nombre' }, h('h4', {}, `🎨 Taller · edición ${ed}`), nombre),
        conAlerg.length ? h('div', { class: 'banner warn small ac-tall-alerg' }, h('b', {}, '⚠ Alergias e intolerancias de los alumnos de ese día: '),
          h('ul', {}, conAlerg.map((x) => h('li', {}, fechas.length > 1 ? h('b', {}, `${DSEM[dsem(x.f)]} ${corto(x.f)}: `) : null, alergiasTxt(x.l)))))
          : alerg.length ? h('div', { class: 'small muted ac-tall-alerg' }, '✓ Ningún alumno de ese día tiene alergias apuntadas.') : null,
        !CON_PACK.has(taller) ? null : h('div', { class: 'ac-tall-sec ac-tall-pack' + (fi.sin_pack ? ' sin' : '') }, h('h4', {}, '📦 Pack del welcome pack'),
          h('label', { class: 'small' }, sinPack, ' Este taller no lleva pack'),
          fi.sin_pack ? null : packNom,
          fi.sin_pack ? null : h('div', { class: 'ac-tall-fotos' }, packFotos.map((r) => { const url = supabase.storage.from('talleres').getPublicUrl(r).data.publicUrl;
            return h('figure', { class: 'ac-tall-foto' }, h('a', { href: url, target: '_blank', rel: 'noopener', title: 'Ver la foto en grande' }, h('img', { src: url, alt: fi.pack_nombre || 'Foto del pack', loading: 'lazy' })),
              editor ? h('button', { class: 'ac-x', type: 'button', title: 'Quitar la foto', 'aria-label': 'Quitar la foto del pack', onclick: () => quitarPackFoto(r) }, '✕') : null); }),
            editor ? h('button', { class: 'ac-tall-foto nueva', type: 'button', title: 'Añadir fotos del pack', onclick: () => inPack.click() }, '＋', h('small', {}, 'Foto')) : null, inPack)),
        h('div', { class: 'ac-tall-sec sec-fotos' }, h('h4', {}, '📷 Fotos y enlaces'),
          // todo en una sola línea: fotos, enlaces (como etiquetas) y los botones para añadir
          h('div', { class: 'ac-tall-fotos ac-tall-linea' }, fotos.map((r) => { const url = supabase.storage.from('talleres').getPublicUrl(r).data.publicUrl;
            return h('figure', { class: 'ac-tall-foto' }, h('a', { href: url, target: '_blank', rel: 'noopener', title: 'Ver la foto en grande' }, h('img', { src: url, alt: fi.nombre || 'Foto del taller', loading: 'lazy' })),
              editor ? h('button', { class: 'ac-x', type: 'button', title: 'Quitar la foto', 'aria-label': 'Quitar la foto', onclick: () => quitarFoto(r) }, '✕') : null); }),
            enlaces.map((l, i) => h('span', { class: 'ac-tall-enlace' }, h('a', { href: l.url, target: '_blank', rel: 'noopener', title: l.url }, '🔗 ', l.texto || l.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 40)),
              editor ? h('button', { class: 'ac-x', type: 'button', title: 'Quitar el enlace', 'aria-label': 'Quitar el enlace', onclick: async () => { if (await gF(nivel, unidad, taller, { enlaces: enlaces.filter((_, j) => j !== i) })) { pintarF(); avisa(); } } }, '✕') : null)),
            editor ? h('button', { class: 'ac-tall-foto nueva', type: 'button', title: 'Añadir fotos', onclick: () => inFoto.click() }, '＋', h('small', {}, 'Foto')) : null,
            editor ? h('button', { class: 'ac-tall-foto nueva', type: 'button', title: 'Añadir un enlace', onclick: (e) => { const f = e.currentTarget.closest('.ac-tall-sec').querySelector('.ac-tall-add-enlace'); f.hidden = !f.hidden; if (!f.hidden) nuevoUrl.focus(); } }, '🔗', h('small', {}, 'Enlace')) : null, inFoto),
          editor ? h('div', { class: 'ac-tall-add fila ac-tall-add-enlace', hidden: true }, nuevoUrl, nuevoTxt, h('button', { class: 'btn small', type: 'button', onclick: anadirEnlace }, 'Añadir')) : null),
        h('div', { class: 'ac-tall-sec sec-mats' }, h('h4', {}, '🛒 Materiales y lista de la compra'),
          h('datalist', { id: 'dl-tall-lugar' }, lugares.map((l) => h('option', { value: l }))),
          ms.length || editor ? h('table', { class: 'ac-tall-mats' }, h('thead', {}, h('tr', {}, h('th', { title: 'Comprado este curso' }, '✓'), h('th', {}, 'Cantidad'), h('th', {}, 'Material'), h('th', {}, 'Dónde'), h('th', {}, 'Tipo'), h('th', {}, ''))),
            h('tbody', {}, ms.map(filaMat), editor ? h('tr', { class: 'nueva' }, h('td', {}), h('td', {}, nm.cant), h('td', {}, nm.mat), h('td', {}, nm.lugar), h('td', {}, nm.tipo), h('td', {}, h('button', { class: 'btn small primary', type: 'button', title: 'Añadir a la lista', 'aria-label': 'Añadir material', onclick: anadirMat }, '＋'))) : null))
            : h('div', { class: 'small muted' }, 'Sin materiales apuntados.')),
        h('div', { class: 'ac-tall-sec sec-notas' }, h('h4', {}, '📝 Notas'),
          ns.length ? h('ul', { class: 'ac-tall-lista ac-tall-notas' }, ns.map(filaNota)) : h('div', { class: 'small muted' }, 'Sin notas.'),
          editor ? h('details', { class: 'ac-tall-mas' }, h('summary', {}, '＋ Añadir nota'), h('div', { class: 'ac-tall-add' }, tipoN, texto, h('button', { class: 'btn small', type: 'button', onclick: async () => {
            if (!texto.value.trim()) { toast('Escribe la nota.', 'error'); return; }
            const r = await supabase.from('ac_taller_notas').insert({ edicion: ed, nivel, unidad: String(unidad), taller, curso_id: curso.id, tipo: tipoN.value, texto: texto.value.trim() }).select().single();
            if (!err(r)) { notas.push(r.data); pintarF(); avisa(); }
          } }, 'Añadir nota'))) : null));
    };
    pintarF();
    return caja;
  }
  const diasDe = (nivel, unidad, taller) => plan.filter((x) => x.variante === 'academia' && x.nivel === nivel && String(x.unidad) === String(unidad) && x.taller === taller).map((x) => x.fecha);
  const tramos = (fs) => { const out = []; for (const f of fs) { const u = out.at(-1); if (u && (sumar(u[1], 1) === f || (dsem(u[1]) === 4 && sumar(u[1], 3) === f))) u[1] = f; else out.push([f, f]); } return out.map(([a, b]) => (a === b ? corto(a) : `${corto(a)} – ${corto(b)}`)).join(', '); };

  function abrirTaller(variante, nivel, f) {
    const x = de(variante, nivel, f);
    if (!x) { editarDia(variante, nivel, f); return; }
    const nom = nombreDe(nivel, x.unidad, x.taller);
    const d = drawer({ titulo: `Level ${nivel} · unidad ${x.unidad || '—'}${especial(x.unidad)} · ${T[x.taller]?.n || x.taller}${nom ? ' · ' + nom : ''}`, ancho: 700, onCerrar: () => pintarCuerpo() });
    const fechasT = variante === 'academia' ? diasDe(nivel, x.unidad, x.taller).filter((g) => Math.abs(aF(g) - aF(f)) < 6 * 864e5) : [f];
    d.cuerpo.append(h('div', { class: 'ac-fila' }, chip(x, { conNivel: true }), h('span', { class: 'small muted' }, `Días: ${tramos(diasDe(nivel, x.unidad, x.taller)) || corto(f)}`)),
      x.nota ? h('div', { class: 'small' }, `Nota del día: ${x.nota}`) : '',
      fichaTaller(nivel, x.unidad, x.taller, { fechas: fechasT.length ? fechasT : [f], variante }));
    d.pie.append(editor ? h('button', { class: 'btn', type: 'button', onclick: () => { d.cerrar(); editarDia(variante, nivel, f); } }, `✏️ Cambiar el ${corto(f)}`) : h('span'), h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cerrar'));
  }

  // ---------- cambiar un día (y, si se quiere, recalcular lo que viene detrás) ----------
  function editarDia(variante, nivel, f) {
    if (!editor) return;
    const x = de(variante, nivel, f);
    const nc = conf?.config?.niveles?.find((n) => Number(n.nivel) === nivel);
    const puedeRecalc = variante === 'academia' && !!nc && !!conf?.config?.inicio;
    const d = drawer({ titulo: `Level ${nivel}${variante !== 'academia' ? ' (Elvira)' : ''} · ${largo(f)}`, ancho: 480 });
    const F = { taller: sel(TALLERES.map(([k, n]) => [k, n]), x?.taller || '', { vacio: '— Sin taller —' }), unidad: txt(x?.unidad || '', { placeholder: 'p. ej. 5, 12/H, 13/C' }), nota: txt(x?.nota || '', { placeholder: 'Opcional' }) };
    const modo = (v, etiqueta, desc, dis) => h('label', { class: 'ac-tall-modo' + (dis ? ' muted' : '') }, h('input', { type: 'radio', name: 'tall-modo', value: v, checked: v === 'dia', disabled: !!dis }), h('span', {}, h('b', {}, etiqueta), h('br'), h('span', { class: 'small muted' }, desc)));
    const otros = NIVELES.filter((n) => n !== nivel).map((n) => de(variante, n, f)).filter(Boolean);
    d.cuerpo.append(sinClase(f) ? h('div', { class: 'banner warn small' }, `Ese día no hay clase en el calendario (${motivo(f)}).`) : null,
      h('div', { class: 'form-section' }, campo('Taller (aula)', F.taller, { full: true }), campo('Unidad', F.unidad), campo('Nota del día', F.nota)),
      otros.length ? h('div', { class: 'small muted' }, 'Ese día: ', otros.map((o) => chip(o, { conNivel: true }))) : null,
      h('div', { class: 'form-section' }, h('h4', {}, '¿Qué cambia?'),
        modo('dia', 'Solo este día', 'El resto del calendario se queda igual.'),
        modo('detras', 'Este día y todo lo que viene detrás', puedeRecalc ? `Level ${nivel} sigue la rotación desde aquí hasta final de curso (Halloween y Christmas en sus fechas). Te enseño los cambios y los problemas de aulas antes de guardar.` : 'Solo se puede con el calendario generado desde «⚙️ Generar calendario de talleres» (y no en Elvira).', !puedeRecalc)));
    d.pie.append(x ? h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
      if (!await confirmar({ titulo: 'Quitar el taller', texto: `¿Quitar el taller del ${corto(f)} de Level ${nivel}? Solo ese día.`, ok: 'Quitar', peligro: true })) return;
      if (!err(await supabase.from('ac_talleres_plan').delete().eq('id', x.id))) { d.cerrar(); await repintar(); }
    } }, 'Quitar') : h('span'),
    guardarBoton('Guardar', async () => {
      if (!F.taller.value) { toast('Elige el taller (o pulsa «Quitar»).', 'error'); return; }
      const m = d.cuerpo.querySelector('input[name=tall-modo]:checked')?.value || 'dia';
      if (m === 'detras') { await revisarRecalculo(nivel, f, F.taller.value, F.unidad.value.trim(), F.nota.value.trim(), () => d.cerrar()); return; }
      const choque = otros.find((o) => o.taller === F.taller.value);
      if (choque && !await confirmar({ titulo: 'Aula ocupada', texto: `Ese día Level ${choque.nivel} ya está en ${T[choque.taller].n}. ¿Guardar igualmente?`, ok: 'Guardar' })) return;
      const fila = { curso_id: curso.id, variante, nivel, fecha: f, taller: F.taller.value, unidad: F.unidad.value.trim() || null, nota: F.nota.value.trim() || null };
      if (!err(await supabase.from('ac_talleres_plan').upsert(fila, { onConflict: 'curso_id,variante,nivel,fecha' }))) { toast('Guardado'); d.cerrar(); await repintar(); }
    }));
  }

  async function revisarRecalculo(nivel, f, taller, unidad, nota, cerrarEdicion) {
    const cfg = conf.config; const nc = cfg.niveles.find((n) => Number(n.nivel) === nivel);
    const tipo = clasificador(cfg, marcas); const bl = bloques(cfg, tipo);
    const actual = plan.filter((x) => x.variante === 'academia' && x.nivel === nivel);
    const asig = new Map();
    const r = recalcularDesde(cfg, bl, nc, actual, f, taller, unidad, { asignacion: asig });
    if (r.error) { toast(r.error, 'error'); return; }
    if (!r.filas.length) { toast('No hay días de clase a partir de esa fecha.', 'error'); return; }
    const nuevas = r.filas.map(({ bloque, ...x }) => ({ ...x, nota: x.fecha === f ? (nota || null) : (actual.find((a) => a.fecha === x.fecha)?.nota || null) })); // eslint-disable-line no-unused-vars
    const dif = diferencias(actual.filter((x) => x.fecha >= f), nuevas);
    // problemas de aulas: otro nivel en el mismo taller el mismo día
    const choques = nuevas.map((n) => ({ n, o: plan.find((o) => o.variante === 'academia' && o.nivel !== nivel && o.fecha === n.fecha && o.taller === n.taller) })).filter((c) => c.o);
    // Elvira: los días que ya tiene ese nivel pasan al taller del bloque lunes–martes de esa semana
    const bi0 = bl.findIndex((b) => b.dias.includes(f) || b.desde > f);
    const bloqueDe = (g) => bl.findIndex((b) => b.dias.includes(g));
    const elv = plan.filter((x) => x.variante !== 'academia' && x.nivel === nivel && x.fecha >= f).map((x) => {
      const lunes = lunesDe(x.fecha); const lm = bloqueDe(lunes) >= 0 ? bloqueDe(lunes) : bloqueDe(sumar(lunes, 1));
      const a = (lm >= bi0 && asig.get(lm)) || asig.get(bloqueDe(x.fecha)); return a && (a.taller !== x.taller || a.unidad !== x.unidad) ? { ...x, taller: a.taller, unidad: a.unidad } : null;
    }).filter(Boolean);
    const total = dif.cambian.length + dif.nuevos.length + dif.quitar.length;
    if (!total && !elv.length) { toast('Con ese cambio todo queda igual que ahora.'); return; }
    const fin1 = nuevas.at(-1);
    const d = drawer({ titulo: `Revisar el cambio · Level ${nivel} desde el ${corto(f)}`, ancho: 640 });
    d.cuerpo.append(
      h('p', {}, `Se cambian ${dif.cambian.length} días`, dif.nuevos.length ? `, se añaden ${dif.nuevos.length}` : '', dif.quitar.length ? ` y se quitan ${dif.quitar.length}` : '', ` de Level ${nivel}. El curso acabaría en `, chip(fin1), ` (${corto(fin1.fecha)}).`),
      nc.ultima && !esEspecial(fin1.unidad) && Number(fin1.unidad) !== Number(nc.ultima) ? h('div', { class: 'banner warn small' }, `⚠ El libro acaba en la unidad ${nc.ultima} y con este cambio el curso acaba en la unidad ${fin1.unidad}.`) : null,
      choques.length ? h('div', { class: 'banner error small ac-tall-choques' }, h('b', {}, `⚠ ${choques.length} días con el aula ocupada por otro nivel: `), choques.slice(0, 12).map((c) => `${corto(c.n.fecha)} ${T[c.n.taller].corto} (Level ${c.o.nivel})`).join(' · '), choques.length > 12 ? '…' : '',
        h('div', {}, 'Habría que mover también esos niveles, o hacer el cambio solo en este día.')) : h('div', { class: 'banner ok small' }, '✓ Ningún otro nivel coincide en la misma aula.'),
      elv.length ? h('div', { class: 'small' }, `También se actualizan ${elv.length} días de la extraescolar de Elvira de Level ${nivel}.`) : null,
      h('table', { class: 'ac-tall-tabla' }, h('thead', {}, h('tr', {}, h('th', {}, 'Día'), h('th', {}, 'Antes'), h('th', {}, 'Después'))),
        h('tbody', {}, [...dif.cambian.map((c) => [c.antes.fecha, c.antes, c.despues]), ...dif.nuevos.map((n) => [n.fecha, null, n]), ...dif.quitar.map((q) => [q.fecha, q, null])].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 40)
          .map(([g, a, b]) => h('tr', {}, h('td', {}, `${DSEM[dsem(g)]} ${corto(g)}`), h('td', {}, a ? chip(a) : '—'), h('td', {}, b ? chip(b) : '—'))))),
      total > 40 ? h('div', { class: 'small muted' }, `… y ${total - 40} más.`) : null);
    d.pie.append(h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cancelar'), guardarBoton('Aplicar el cambio', async () => {
      if (!await confirmar({ titulo: '¿Seguro?', texto: `Se van a cambiar ${total} días de Level ${nivel} a partir del ${corto(f)}${elv.length ? ` y ${elv.length} de Elvira` : ''}${choques.length ? `, y quedarán ${choques.length} días con el aula ocupada por otro nivel` : ''}. No se puede deshacer de golpe.`, ok: 'Sí, cambiar', peligro: true })) return;
      const filas = [...dif.cambian.map((c) => c.despues), ...dif.nuevos, ...nuevas.filter((n) => n.fecha === f)].map((x) => ({ curso_id: curso.id, variante: 'academia', nivel, fecha: x.fecha, taller: x.taller, unidad: x.unidad, nota: x.nota ?? null }));
      const unicos = [...new Map(filas.map((x) => [x.fecha, x])).values()];
      for (let i = 0; i < unicos.length; i += 300) if (err(await supabase.from('ac_talleres_plan').upsert(unicos.slice(i, i + 300), { onConflict: 'curso_id,variante,nivel,fecha' }))) return;
      const ids = dif.quitar.map((q) => q.id).filter(Boolean);
      for (let i = 0; i < ids.length; i += 200) if (err(await supabase.from('ac_talleres_plan').delete().in('id', ids.slice(i, i + 200)))) return;
      if (elv.length && err(await supabase.from('ac_talleres_plan').upsert(elv.map((x) => ({ curso_id: curso.id, variante: x.variante, nivel, fecha: x.fecha, taller: x.taller, unidad: x.unidad, nota: x.nota ?? null })), { onConflict: 'curso_id,variante,nivel,fecha' }))) return;
      toast(`Cambiados ${total} días`); d.cerrar(); cerrarEdicion?.(); await repintar();
    }));
  }

  // ---------- vista: todos los niveles (una fila por día de clase) ----------
  function vistaTodos(variante) {
    const dias = [];
    for (let f = primerDia(); f <= finClases(); f = sumar(f, 1)) if (dsem(f) < 5 && (lectivo(f) || plan.some((x) => x.fecha === f && x.variante === variante))) dias.push(f);
    const porMes = new Map(); for (const f of dias) (porMes.get(f.slice(0, 7)) || porMes.set(f.slice(0, 7), []).get(f.slice(0, 7))).push(f);
    const hoy = hoyISO();
    return h('div', { class: 'ac-tall-meses' }, [...porMes.entries()].map(([k, fs]) => h('div', { class: 'card ac-tall-mes' },
      h('h3', {}, `${MESES[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`),
      h('table', { class: 'ac-tall-tabla' }, h('thead', {}, h('tr', {}, h('th', {}, ''), NIVELES.map((n) => h('th', {}, `L${n}`)))),
        h('tbody', {}, fs.map((f) => {
          const repetidas = new Set(); const vistos = new Set();
          for (const n of NIVELES) { const x = de(variante, n, f); if (x) { if (vistos.has(x.taller)) repetidas.add(x.taller); vistos.add(x.taller); } }
          return h('tr', { class: (f === hoy ? 'hoy ' : '') + (sinClase(f) ? 'fiesta' : '') },
            h('td', { class: 'ac-tall-f' }, `${DSEM[dsem(f)]} ${Number(f.slice(8))}`),
            NIVELES.map((n) => { const x = de(variante, n, f); const falta = !x && lectivo(f) && variante === 'academia';
              const info = x ? cuentaInfo(n, x.unidad, x.taller) : 0;
              return h('td', { class: (falta ? 'falta' : '') + (x && repetidas.has(x.taller) ? ' choque' : '') + (x || editor ? ' clic' : ''), title: falta ? 'Día de clase sin taller apuntado' : (sinClase(f) ? motivo(f) : ''), onclick: x || editor ? () => abrirTaller(variante, n, f) : null },
                x ? chip(x, { compacto: true }) : (sinClase(f) ? h('small', { class: 'muted' }, '—') : falta ? '⚠' : ''), info ? h('span', { class: 'ac-tall-info', title: 'Tiene notas o lista de la compra' }, '•') : null);
            }));
        }))))));
  }

  // ---------- vista: un nivel (calendario por meses + unidades) ----------
  function vistaNivel(variante, nivel) {
    const filas = plan.filter((x) => x.variante === variante && x.nivel === nivel);
    const meses = []; const p0 = primerDia(); const fF = finClases();
    for (let y = Number(p0.slice(0, 4)), m = Number(p0.slice(5, 7)) - 1; meses.length < 12; m++) { if (m > 11) { m = 0; y++; } if (`${y}-${String(m + 1).padStart(2, '0')}` > fF.slice(0, 7)) break; meses.push([y, m]); }
    const hoy = hoyISO();
    const mes = ([y, m]) => {
      const p = `${y}-${String(m + 1).padStart(2, '0')}`; const nDias = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const celdas = []; for (let i = 0; i < dsem(`${p}-01`); i++) celdas.push(h('span', { class: 'ac-tall-v' }));
      for (let dd = 1; dd <= nDias; dd++) {
        const f = `${p}-${String(dd).padStart(2, '0')}`; const x = filas.find((r) => r.fecha === f); const ds = dsem(f);
        const falta = !x && lectivo(f) && variante === 'academia';
        const clic = ds < 5 && (x || editor);
        celdas.push(h('div', { 'data-fecha': f, class: 'ac-tall-d' + (ds >= 5 ? ' fin' : '') + (f === hoy ? ' hoy' : '') + (sinClase(f) ? ' fiesta' : '') + (falta ? ' falta' : '') + (clic ? ' clic' : ''),
          title: sinClase(f) ? motivo(f) : (falta ? 'Día de clase sin taller apuntado' : ''), onclick: clic ? () => abrirTaller(variante, nivel, f) : null },
          h('span', { class: 'ac-tall-n' }, String(dd), x && cuentaInfo(nivel, x.unidad, x.taller) ? h('span', { class: 'ac-tall-info' }, ' •') : null), x ? chip(x) : (sinClase(f) && ds < 5 ? h('small', { class: 'muted ac-tall-fest' }, motivo(f).slice(0, 18)) : null)));
      }
      return h('div', { class: 'card ac-tall-mesn' }, h('h3', {}, `${MESES[m]} ${y}`), h('div', { class: 'ac-tall-sem' }, DSEM.map((x) => h('span', {}, x))), h('div', { class: 'ac-tall-dias' }, celdas));
    };
    const unidades = [];
    for (const x of filas) { if (!x.unidad) continue; let u = unidades.find((z) => z.u === x.unidad); if (!u) { u = { u: x.unidad, desde: x.fecha, hasta: x.fecha, t: new Map() }; unidades.push(u); } u.hasta = x.fecha; if (!u.t.has(x.taller)) u.t.set(x.taller, x.fecha); }
    const listaU = h('div', { class: 'card ac-tall-unidades' }, h('h3', { class: 'sub-titulo' }, `Unidades de Level ${nivel}`, edicion() ? ` · edición ${edicion()}` : ''),
      unidades.length ? h('table', { class: 'ac-tall-tabla' }, h('thead', {}, h('tr', {}, h('th', {}, 'Unidad'), h('th', {}, 'Fechas'), h('th', {}, 'Talleres (clic para ver notas y lista de la compra)'))),
        h('tbody', {}, unidades.map((u) => h('tr', {}, h('td', {}, h('b', {}, u.u), especial(u.u)), h('td', { class: 'small' }, `${corto(u.desde)} → ${corto(u.hasta)}`),
          h('td', {}, [...u.t.entries()].map(([t, f0]) => { const n = cuentaInfo(nivel, u.u, t);
            return h('button', { class: 'ac-tall-chip boton', type: 'button', style: `--c:${T[t]?.c}`, title: `${T[t]?.n}: ${corto(f0)}`, onclick: () => abrirTaller(variante, nivel, f0) }, T[t]?.corto || t, n ? h('small', {}, ` (${n})`) : null); }))))))
        : h('p', { class: 'muted small' }, 'Todavía no hay talleres apuntados para este nivel.'));
    const faltan = []; for (let f = primerDia(); f <= finClases(); f = sumar(f, 1)) if (variante === 'academia' && lectivo(f) && !filas.some((r) => r.fecha === f)) faltan.push(f);
    return h('div', { class: 'ac-tall-nivel' },
      faltan.length ? h('div', { class: 'banner warn small' }, `⚠ ${faltan.length} días de clase sin taller apuntado: ${faltan.slice(0, 12).map(corto).join(', ')}${faltan.length > 12 ? '…' : ''}`) : null,
      h('div', { class: 'ac-tall-cal' }, meses.map(mes)), listaU);
  }

  // ---------- vista: SEMANA (para la reunión de los martes): todos los talleres de una semana con su ficha, las alergias de
  // Cooking y la lista de la compra junta ----------
  function vistaReunion() {
    // la semana es la misma que en «Parrilla semanal» (clave compartida talleres.semana): si te mueves en una, te mueves en la otra
    const lunesHoy = lunesDe(hoyISO());
    const lunes = lunesDe(leerV('talleres.semana', '') || hoyISO());
    const irSemana = (l) => { guardarV('talleres.semana', lunesDe(l)); pintarCuerpo(); };
    const modo = ['0', '1', '2'].find((k) => sumar(lunesHoy, 7 * Number(k)) === lunes) || 'mano';
    const viernes = sumar(lunes, 4);
    const grupos2 = [];
    for (const x of plan.filter((p) => p.fecha >= lunes && p.fecha <= viernes)) {
      let g = grupos2.find((z) => z.variante === x.variante && z.nivel === x.nivel && z.unidad === x.unidad && z.taller === x.taller);
      if (!g) { g = { variante: x.variante, nivel: x.nivel, unidad: x.unidad, taller: x.taller, dias: [], f0: x.fecha }; grupos2.push(g); } g.dias.push(x.fecha);
    }
    grupos2.sort((a, b) => (a.variante === 'academia' ? 0 : 1) - (b.variante === 'academia' ? 0 : 1) || a.nivel - b.nivel || a.f0.localeCompare(b.f0));
    const ed = edicion();
    // tarjetas de la semana: si una extraescolar hace el mismo taller (nivel, unidad y taller) que la academia, no se repite:
    // sale como etiqueta «+ Elvira» en la tarjeta de la academia. Si hace otro (un plan distinto), tiene su propia tarjeta.
    const nombreExtra = (v) => (v === 'elvira' ? 'Elvira' : v.charAt(0).toUpperCase() + v.slice(1));
    const tarjetas = [];
    for (const g of grupos2) {
      const igual = g.variante !== 'academia' && tarjetas.find((t) => t.variante === 'academia' && t.nivel === g.nivel && t.unidad === g.unidad && t.taller === g.taller);
      if (igual) igual.tambien = [...(igual.tambien || []), g.variante]; else tarjetas.push({ ...g });
    }
    const etiq = (g) => `${g.variante === 'academia' ? '' : 'Elvira · '}L${g.nivel} ${T[g.taller].corto} u.${g.unidad}${nombreDe(g.nivel, g.unidad, g.taller) ? ' (' + nombreDe(g.nivel, g.unidad, g.taller) + ')' : ''}`;
    const elegir = fecha(modo === 'mano' ? lunes : '', { onchange: (e) => { if (e.target.value) irSemana(e.target.value); } });
    const seg = h('div', { class: 'segmented', role: 'tablist' }, [['0', 'Esta semana'], ['1', 'Semana que viene'], ['2', 'Dentro de 2 semanas']].map(([k, l]) => h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'aria-selected': String(modo === k), onclick: () => irSemana(sumar(lunesHoy, 7 * Number(k))) }, l)));
    // alergias de la semana (Cooking)
    const alerg = grupos2.filter((g) => g.taller === 'cooking').flatMap((g) => g.dias.map((f) => ({ g, f, l: alergiasDia(g.variante, g.nivel, f) }))).filter((x) => x.l.length).sort((a, b) => a.f.localeCompare(b.f) || a.g.nivel - b.g.nivel);
    const cajaAlerg = h('div', { class: 'card ac-tall-alerg-sem' }, h('h3', { class: 'sub-titulo' }, '⚠ Alergias e intolerancias en Cooking esta semana'),
      alerg.length ? h('ul', { class: 'ac-tall-lista' }, alerg.map((x) => h('li', {}, h('span', {}, h('b', {}, `${DSEM[dsem(x.f)]} ${corto(x.f)} · ${etiq(x.g)}: `), alergiasTxt(x.l)))))
        : h('p', { class: 'small muted' }, grupos2.some((g) => g.taller === 'cooking') ? 'Ningún alumno de los talleres de Cooking de esta semana tiene alergias apuntadas.' : 'Esta semana no hay talleres de Cooking.'));
    // ---- lista de la compra de la semana ----
    // Los materiales de cada taller (ficha) son para 1 grupo y aquí NO se cambian: la lista de la compra es una copia de la semana
    // que se puede cambiar (cantidades, cosas, dónde, quitar y añadir) sin tocar la ficha. Arriba, por taller (solo los que tienen
    // algo que comprar), separados con línea discontinua, con cuántos grupos lo hacen; abajo, la sugerida = cada cosa × grupos,
    // sumando lo repetido. Unidades permitidas: unidades, g, kg, L y ml. Se recuerda por semana (por usuario).
    const unicos = () => { const m = new Map(); for (const g of grupos2) { const k = `${g.nivel}|${g.unidad}|${g.taller}`; const y = m.get(k) || { ...g, dias: [], variantes: new Set() }; y.dias.push(...g.dias); y.variantes.add(g.variante); m.set(k, y); } return [...m.values()]; };
    const kSem = `talleres.compra.${lunes}`;
    let memo = leerV(kSem, null); if (!memo || memo.v !== 2) memo = { v: 2, grupos: {}, t: {}, sug: {}, fuera: [], extra: [], anadidos: [] };
    const guardarMemo = () => guardarV(kSem, memo);
    const gruposPropuestos = (u) => { let n = 0; if (u.variantes.has('academia')) { const ds = new Set(u.dias.map((f) => dsem(f) + 1));
        n += grupos.filter((g) => g.activo !== false && g.modalidad === 'Kids' && numNivel(g.nivel) === u.nivel && (g.sesiones || []).some((x) => ds.has(x.dia))).length || 1; }
      return n + [...u.variantes].filter((v) => v !== 'academia').length; };
    const kU = (u) => `${u.nivel}|${u.unidad}|${u.taller}`;
    const nGrupos = (u) => Number(memo.grupos[kU(u)] ?? gruposPropuestos(u)) || 0;
    // cantidad de la ficha («1/2 cup», «200 gr», «2») → número + unidad permitida (cup/tbsp/tsp se pasan a ml)
    const FRAC = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
    const aUnidad = (cant) => {
      let t = String(cant || '').trim().replace(/[¼½¾⅓⅔⅛]/g, (c) => ` ${FRAC[c]} `).trim();
      const m = t.match(/^(\d+(?:[.,]\d+)?(?:\s+\d+(?:[.,]\d+)?)?(?:\s*\/\s*\d+)?)\s*(.*)$/); if (!m) return { n: null, u: 'ud', resto: t };
      let num = m[1].replace(',', '.'); let n;
      if (num.includes('/')) { const [a, b] = num.split('/'); const ps = a.trim().split(/\s+/); n = ps.length > 1 ? Number(ps[0]) + Number(ps[1]) / Number(b) : Number(ps[0]) / Number(b); }
      else n = num.trim().split(/\s+/).reduce((x, y) => x + Number(y), 0);
      const r = m[2].trim().toLowerCase();
      const U = [[/^(kg|kilos?|kilogramos?)\b/, 'kg', 1], [/^(g|gr|grs|gramos?|grams?)\b/, 'g', 1], [/^(ml|mililitros?)\b/, 'ml', 1], [/^(l|litros?|liters?|litres?)\b/, 'L', 1],
        [/^(cups?|tazas?)\b/, 'ml', 240], [/^(tbsp|tablespoons?|cucharadas?)\b/, 'ml', 15], [/^(tsp|teaspoons?|cucharaditas?)\b/, 'ml', 5]];
      for (const [re, u, f] of U) if (re.test(r)) return { n: Math.round(n * f * 100) / 100, u, resto: m[2].trim().replace(re, '').trim() };
      return { n, u: 'ud', resto: m[2].trim() };
    };
    const UNIDADES = [['ud', 'unidades'], ['g', 'g'], ['kg', 'kg'], ['L', 'L'], ['ml', 'ml']];
    const base = (n, u) => (u === 'kg' ? [n * 1000, 'g'] : u === 'L' ? [n * 1000, 'ml'] : [n, u]); // para sumar
    const bonito = (n, u) => (u === 'g' && n >= 1000 ? [n / 1000, 'kg'] : u === 'ml' && n >= 1000 ? [n / 1000, 'L'] : [n, u]);
    const fmt = (n) => (n === null || n === undefined || n === '' ? '' : String(Math.round(Number(n) * 100) / 100).replace('.', ','));
    // lista de la compra de un taller (1 grupo): materiales de la ficha + cambios de esta semana
    const listaTaller = (u) => {
      const c = memo.t[kU(u)] || { ed: {}, fuera: [], extra: [] };
      const ms = ed ? materiales.filter(clave(u.nivel, u.unidad, u.taller, ed)).filter((m) => m.tipo !== 'aula' && m.tipo !== 'pack').sort((a, b) => a.orden - b.orden) : [];
      const deFicha = ms.filter((m) => !c.fuera.includes(m.id)).map((m) => { const q = aUnidad(m.cantidad);
        return { id: m.id, n: q.n, u: q.u, material: [q.resto, m.material].filter(Boolean).join(' ').trim() || m.material, lugar: m.lugar || '', tipo: m.tipo, ...(c.ed[m.id] || {}) }; });
      return [...deFicha, ...c.extra.map((x) => ({ tipo: 'comprar', ...x }))];
    };
    const cambiaT = (u, fn) => { const k = kU(u); memo.t[k] = memo.t[k] || { ed: {}, fuera: [], extra: [] }; fn(memo.t[k]); guardarMemo(); };
    // sugerida: por taller (cada cosa × los grupos de ese taller), con los cambios hechos aquí; al final, lo añadido a mano
    const sugeridaDe = (u) => { const ng = nGrupos(u); if (!ng) return [];
      return listaTaller(u).map((x) => { const k = `${kU(u)}|${x.id ?? normalizar(x.material)}`; const tiene = x.n !== null && x.n !== undefined && x.n !== '';
        const [nb, ub] = tiene ? base(Number(x.n) * ng, x.u) : [null, x.u]; const [n, uu] = tiene ? bonito(nb, ub) : [null, x.u];
        return { k, material: x.material, lugar: x.lugar, tipo: x.tipo, n, u: uu, sinCant: !tiene, ...(memo.sug[k] || {}) }; }).filter((y) => !memo.fuera.includes(y.k)); };
    // campos de una línea de la compra: cantidad (número) + unidad (solo las permitidas) + cosa + dónde
    const campos = (x, guardar, { conMaterial = true } = {}) => {
      const n = h('input', { type: 'number', min: 0, step: 'any', value: x.n ?? '', class: 'ac-comp-num', 'aria-label': 'Cantidad' });
      const u = sel(UNIDADES, x.u || 'ud', { 'aria-label': 'Unidad' });
      const mat = h('input', { type: 'text', value: x.material || '', class: 'ac-comp-mat', 'aria-label': 'Qué' });
      const lug = h('input', { type: 'text', value: x.lugar || '', class: 'ac-comp-lug', placeholder: 'Dónde', 'aria-label': 'Dónde', list: 'dl-tall-lugar' });
      const leer = () => ({ n: n.value === '' ? null : Number(n.value), u: u.value, material: mat.value.trim() || x.material, lugar: lug.value.trim() });
      [n, u, mat, lug].forEach((el) => el.addEventListener('change', () => guardar(leer())));
      return { n, u, mat: conMaterial ? mat : h('span', {}, x.material), lug };
    };
    const cajaCompra = h('div', { class: 'card ac-tall-compra' });
    const pintarCompra = () => {
      const todos = unicos().sort((a, b) => a.nivel - b.nivel || ORDEN.indexOf(a.taller) - ORDEN.indexOf(b.taller));
      const us = todos.filter((u) => listaTaller(u).length || memo.anadidos.includes(kU(u)));
      const sinNada = todos.filter((u) => !us.includes(u));
      const secciones = us.map((u) => ({ u, xs: sugeridaDe(u) })).filter((x) => x.xs.length);
      const otros = memo.extra.map((x, i) => ({ ...x, k: `extra-${i}`, extraI: i }));
      const sug = [...secciones.flatMap((x) => x.xs), ...otros];
      const linea = (y) => `- ${y.n !== null && y.n !== undefined && y.n !== '' ? fmt(y.n) + ' ' + (y.u === 'ud' ? 'ud.' : y.u) + ' ' : ''}${y.material}${y.lugar ? ' · ' + y.lugar : ''}`;
      const texto = () => [...secciones.map(({ u, xs }) => `L${u.nivel} ${T[u.taller].n} u.${u.unidad} (${nGrupos(u)} ${nGrupos(u) === 1 ? 'grupo' : 'grupos'})\n${xs.map(linea).join('\n')}`),
        otros.length ? `Otros\n${otros.map(linea).join('\n')}` : ''].filter(Boolean).join('\n\n');
      const porTaller = us.map((u) => {
        const inp = h('input', { type: 'number', min: 0, max: 30, value: nGrupos(u), class: 'ac-comp-n', 'aria-label': `Grupos de L${u.nivel} ${T[u.taller].n}`, title: `Propuesto: ${gruposPropuestos(u)}` });
        inp.addEventListener('change', () => { memo.grupos[kU(u)] = Math.max(0, Number(inp.value) || 0); guardarMemo(); pintarCompra(); });
        const filas = listaTaller(u).map((x) => { const esExtra = typeof x.id === 'string' && x.id.startsWith('x');
          const f = campos(x, (v) => { cambiaT(u, (c) => { if (esExtra) Object.assign(c.extra.find((e) => e.id === x.id), v); else c.ed[x.id] = v; }); pintarCompra(); });
          return h('tr', { class: compras.has(x.id) ? 'comprado' : '' }, h('td', {}, f.n, f.u), h('td', {}, f.mat), h('td', {}, f.lug),
            h('td', {}, h('button', { class: 'ac-x', type: 'button', title: 'Quitar de la lista de esta semana (la ficha del taller no cambia)', 'aria-label': `Quitar ${x.material}`, onclick: () => { cambiaT(u, (c) => { if (esExtra) c.extra = c.extra.filter((e) => e.id !== x.id); else c.fuera.push(x.id); }); pintarCompra(); } }, '✕'))); });
        const nuevo = { n: h('input', { type: 'number', min: 0, step: 'any', class: 'ac-comp-num', 'aria-label': 'Cantidad nueva' }), u: sel(UNIDADES, 'ud', { 'aria-label': 'Unidad nueva' }),
          mat: h('input', { type: 'text', class: 'ac-comp-mat', placeholder: 'Añadir algo para 1 grupo…', 'aria-label': `Añadir a la lista de L${u.nivel} ${T[u.taller].n}` }), lug: h('input', { type: 'text', class: 'ac-comp-lug', placeholder: 'Dónde', 'aria-label': 'Dónde nuevo', list: 'dl-tall-lugar' }) };
        const anadir = () => { if (!nuevo.mat.value.trim()) { nuevo.mat.focus(); return; }
          cambiaT(u, (c) => c.extra.push({ id: `x${Date.now()}`, n: nuevo.n.value === '' ? null : Number(nuevo.n.value), u: nuevo.u.value, material: nuevo.mat.value.trim(), lugar: nuevo.lug.value.trim(), tipo: u.taller === 'cooking' ? 'super' : 'comprar' }));
          pintarCompra(); };
        nuevo.mat.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); anadir(); } });
        return h('div', { class: 'ac-comp-taller', style: `--c:${T[u.taller].c};--cn:${COLOR_NIVEL[u.nivel]}` },
          h('div', { class: 'ac-comp-cab' }, h('span', { class: 'ac-niv-tag' }, `L${u.nivel}`), h('span', { class: 'ac-punto', style: `background:${T[u.taller].c}` }), h('b', {}, ` ${T[u.taller].n} · u.${u.unidad}`),
            nombreDe(u.nivel, u.unidad, u.taller) ? h('span', { class: 'muted' }, ` · ${nombreDe(u.nivel, u.unidad, u.taller)}`) : null,
            h('label', { class: 'small ac-comp-grupos' }, 'Grupos ', inp)),
          h('table', { class: 'ac-comp-tabla' }, h('tbody', {}, filas, h('tr', { class: 'nueva no-print' }, h('td', {}, nuevo.n, nuevo.u), h('td', {}, nuevo.mat), h('td', {}, nuevo.lug), h('td', {}, h('button', { class: 'btn small', type: 'button', onclick: anadir, 'aria-label': 'Añadir' }, '＋'))))));
      });
      const otroTaller = sinNada.length ? sel([['', '＋ Añadir cosas a otro taller de la semana…'], ...sinNada.map((u) => [kU(u), `L${u.nivel} ${T[u.taller].n} · u.${u.unidad}`])], '', { 'aria-label': 'Añadir cosas a otro taller' }) : null;
      otroTaller?.addEventListener('change', () => { if (!otroTaller.value) return; memo.anadidos.push(otroTaller.value); guardarMemo(); pintarCompra(); });
      const filaSug = (y) => { const f = campos(y, (v) => { if (y.extraI !== undefined) Object.assign(memo.extra[y.extraI], v); else memo.sug[y.k] = { n: v.n, u: v.u, lugar: v.lugar }; guardarMemo(); pintarCompra(); }, { conMaterial: y.extraI !== undefined });
        return h('tr', {}, h('td', {}, f.n, f.u, y.sinCant ? h('span', { class: 'muted small', title: 'Sin cantidad en la lista del taller' }, ' ?') : null), h('td', {}, f.mat), h('td', {}, f.lug), h('td', { class: 'small' }, TIPO_MAT[y.tipo] || 'Otros'),
          h('td', {}, h('button', { class: 'ac-x', type: 'button', title: 'Quitar de la lista sugerida', 'aria-label': `Quitar ${y.material}`, onclick: () => { if (y.extraI !== undefined) memo.extra.splice(y.extraI, 1); else memo.fuera.push(y.k); guardarMemo(); pintarCompra(); } }, '✕'))); };
      const nuevoS = { n: h('input', { type: 'number', min: 0, step: 'any', class: 'ac-comp-num', 'aria-label': 'Cantidad nueva (sugerida)' }), u: sel(UNIDADES, 'ud', { 'aria-label': 'Unidad nueva (sugerida)' }),
        mat: h('input', { type: 'text', class: 'ac-comp-mat', placeholder: 'Añadir otra cosa a la lista…', 'aria-label': 'Añadir a la lista sugerida' }), lug: h('input', { type: 'text', class: 'ac-comp-lug', placeholder: 'Dónde', 'aria-label': 'Dónde (sugerida)', list: 'dl-tall-lugar' }) };
      const anadirS = () => { if (!nuevoS.mat.value.trim()) { nuevoS.mat.focus(); return; } memo.extra.push({ n: nuevoS.n.value === '' ? null : Number(nuevoS.n.value), u: nuevoS.u.value, material: nuevoS.mat.value.trim(), lugar: nuevoS.lug.value.trim(), tipo: 'comprar' }); guardarMemo(); pintarCompra(); };
      nuevoS.mat.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); anadirS(); } });
      const ps = ed ? todos.filter((u) => CON_PACK.has(u.taller)).map((u) => ({ u, fi: fichaDe(u.nivel, u.unidad, u.taller, ed) })).filter((x) => x.fi?.pack_nombre && !x.fi.sin_pack) : [];
      const hayCambios = Object.keys(memo.grupos).length || Object.keys(memo.t).length || Object.keys(memo.sug).length || memo.fuera.length || memo.extra.length || memo.anadidos.length;
      clear(cajaCompra,
        h('datalist', { id: 'dl-tall-lugar' }, [...new Set(materiales.map((m) => m.lugar).filter(Boolean))].sort().map((l) => h('option', { value: l }))),
        h('h3', { class: 'sub-titulo' }, '🛒 Lista de la compra por taller (para 1 grupo)'),
        h('div', { class: 'small muted' }, 'Sale de los materiales de cada taller. Lo que cambies aquí es solo para la lista de esta semana: la ficha del taller no cambia.'),
        us.length ? h('div', { class: 'ac-comp-talleres' }, porTaller) : h('p', { class: 'small muted' }, 'Esta semana ningún taller tiene nada que comprar.'),
        otroTaller ? h('div', { class: 'no-print', style: 'margin:6px 0' }, otroTaller) : null,
        ps.length ? h('div', { class: 'ac-comp-packs' }, h('h4', {}, '📦 Packs del welcome pack (1 por alumno)'), h('ul', { class: 'ac-tall-lista' }, ps.map((x) => { const na = alumnosTaller(x.u.variantes, x.u.nivel, x.u.dias); return h('li', {}, h('b', {}, `L${x.u.nivel} ${T[x.u.taller].corto} u.${x.u.unidad}: `), x.fi.pack_nombre, ` × ${na} ${na === 1 ? 'alumno' : 'alumnos'}`); }))) : null,
        h('div', { class: 'ac-fila ac-comp-sug-cab' }, h('h3', { class: 'sub-titulo' }, '🧾 Lista de la compra sugerida (por taller, para sus grupos)'),
          h('button', { class: 'btn small', type: 'button', title: 'Imprime solo la lista de la compra de esta semana', onclick: () => conImpresion('imp-compra') }, '🖨 Imprimir lista de la compra'),
          h('button', { class: 'btn small', type: 'button', onclick: async () => { const t = texto(); try { await navigator.clipboard.writeText(t); toast('Lista copiada'); } catch { window.prompt('Copia la lista:', t); } } }, '📋 Copiar'),
          hayCambios ? h('button', { class: 'btn small', type: 'button', title: 'Vuelve a las listas calculadas (borra lo cambiado a mano en esta semana)', onclick: async () => {
            if (!await confirmar({ titulo: 'Restablecer', texto: '¿Volver a las listas calculadas? Se pierden los cambios hechos a mano en las listas de esta semana. Las fichas de los talleres no cambian.', ok: 'Restablecer' })) return;
            memo = { v: 2, grupos: {}, t: {}, sug: {}, fuera: [], extra: [], anadidos: [] }; guardarMemo(); pintarCompra(); } }, '↺ Restablecer') : null),
        h('div', { class: 'small muted' }, 'Cada cosa de la lista del taller × sus grupos. Se puede cambiar la cantidad, la unidad y dónde, quitar líneas o añadir otras.'),
        h('table', { class: 'tabla ac-comp-sug' }, h('thead', {}, h('tr', {}, ['Cantidad', 'Qué', 'Dónde', 'Tipo', ''].map((t) => h('th', {}, t)))),
          secciones.map(({ u, xs }) => h('tbody', { class: 'ac-comp-sec', style: `--c:${T[u.taller].c};--cn:${COLOR_NIVEL[u.nivel]}` },
            h('tr', { class: 'ac-comp-sec-cab' }, h('th', { colspan: 5 }, h('span', { class: 'ac-niv-tag' }, `L${u.nivel}`), h('span', { class: 'ac-punto', style: `background:${T[u.taller].c}` }), ` ${T[u.taller].n} · u.${u.unidad}`,
              nombreDe(u.nivel, u.unidad, u.taller) ? h('span', { class: 'muted' }, ` · ${nombreDe(u.nivel, u.unidad, u.taller)}`) : null, h('span', { class: 'muted' }, ` · ${nGrupos(u)} ${nGrupos(u) === 1 ? 'grupo' : 'grupos'}`))),
            xs.map(filaSug))),
          h('tbody', { class: 'ac-comp-sec' }, otros.length ? h('tr', { class: 'ac-comp-sec-cab' }, h('th', { colspan: 5 }, 'Otros')) : null, otros.map(filaSug), h('tr', { class: 'nueva no-print' }, h('td', {}, nuevoS.n, nuevoS.u), h('td', {}, nuevoS.mat), h('td', {}, nuevoS.lug), h('td', {}), h('td', {}, h('button', { class: 'btn small', type: 'button', onclick: anadirS, 'aria-label': 'Añadir a la sugerida' }, '＋'))))));
    };
    pintarCompra();
    return h('div', { class: 'ac-tall-reunion' },
      h('div', { class: 'section-actions' }, h('button', { class: 'btn small', type: 'button', onclick: () => irSemana(sumar(lunes, -7)) }, '← Anterior'), seg,
        h('button', { class: 'btn small', type: 'button', onclick: () => irSemana(sumar(lunes, 7)) }, 'Siguiente →'), h('label', { class: 'small' }, 'u otra semana: ', elegir), h('b', { class: 'ac-tall-semana' }, `Semana del ${corto(lunes)} al ${corto(viernes)}`)),
      h('div', { class: 'small muted' }, 'Talleres de la semana por nivel con su ficha (si una extraescolar hace el mismo taller, sale como «+ Elvira»). Arriba, las alergias de Cooking; abajo, la lista de la compra por taller y la sugerida.'),
      cajaAlerg,
      tarjetas.length ? NIVELES.filter((n) => tarjetas.some((g) => g.nivel === n)).map((n) => h('section', { class: 'ac-tall-semnivel', style: `--cn:${COLOR_NIVEL[n]}` },
        h('h3', { class: 'ac-tall-semnivel-cab' }, `Level ${n}`), h('div', { class: 'ac-tall-grupos' }, tarjetas.filter((g) => g.nivel === n).map((g) => h('div', { class: 'card ac-tall-grupo', style: `--c:${T[g.taller].c}` },
        h('div', { class: 'ac-fila' }, chip({ nivel: g.nivel, taller: g.taller, unidad: g.unidad }, { conNivel: true }), g.variante !== 'academia' ? h('span', { class: 'pill info' }, nombreExtra(g.variante)) : null,
          (g.tambien || []).map((v) => h('span', { class: 'pill info', title: `${nombreExtra(v)} hace este mismo taller` }, `+ ${nombreExtra(v)}`)),
          g.variante === 'academia' ? h('span', { class: 'pill', title: textoDia(diaDeTaller(g.dias[0])) }, `Día ${diaDeTaller(g.dias[0])}`) : null,
          h('span', { class: 'small muted' }, g.dias.map((f) => `${DSEM[dsem(f)]} ${Number(f.slice(8))}`).join(', '))),
        fichaTaller(g.nivel, g.unidad, g.taller, { alCambiar: pintarCompra, fechas: g.dias, variante: g.variante }))))))
        : h('p', { class: 'muted' }, 'Esa semana no hay talleres (vacaciones, camp o fuera del curso).'),
      cajaCompra);
  }

  // ---------- generar el calendario de talleres de un curso ----------
  async function generador() {
    const cfg0 = structuredClone(conf?.config || {});
    const otros = await supabase.from('ac_talleres_config').select('*').order('updated_at', { ascending: false });
    const previo = (otros.data || []).find((c) => c.curso_id !== curso.id);
    const refs = await (api.centroActual() ? supabase.from('ac_colegios_ref').select('*').or(`centro_id.is.null,centro_id.eq.${api.centroActual()}`) : supabase.from('ac_colegios_ref').select('*')).order('orden');
    const colegios = refs.error ? [] : (refs.data || []);
    const d = drawer({ titulo: `⚙️ Generar el calendario de talleres · ${curso.nombre}`, ancho: 980 });
    const inicioM = marcas.filter((m) => m.tipo === 'inicio_clases').map((m) => m.fecha).sort()[0] || '';
    const finDef = () => { const pj = marcas.filter((m) => ['camp', 'vacaciones'].includes(m.tipo) && m.fecha >= `${Number(ini.slice(0, 4)) + 1}-06-01`).map((m) => m.fecha).sort()[0]; let f = pj ? sumar(pj, -1) : `${Number(ini.slice(0, 4)) + 1}-06-30`; while (dsem(f) > 4) f = sumar(f, -1); return f; };
    const prevNivel = (n) => previo?.config?.niveles?.find((x) => Number(x.nivel) === n);
    const C = {
      edicion: sel([['1', 'Edición 1'], ['2', 'Edición 2']], String(conf?.edicion || (previo ? otraEd(previo.edicion) : 1)), {}),
      inicio: fecha(cfg0.inicio || inicioM), fin: fecha(cfg0.fin || finDef()),
    };
    let pausas = cfg0.pausas || pausasDesdeMarcas(marcas, C.inicio.value || ini, C.fin.value || fin);
    const niveles = NIVELES.map((n) => { const a = cfg0.niveles?.find((x) => Number(x.nivel) === n) || prevNivel(n) || {};
      const base = a.taller || ORDEN[n - 1];
      const selT = (v) => sel(TALLERES.map(([k, l]) => [k, l.split(' ')[0]]), v || base, {});
      // de otro curso no se copian las fechas de Halloween y Christmas (cambian cada año); sí el taller con que empieza cada nivel
      const delCurso = !!cfg0.niveles?.length;
      return { nivel: n, genera: h('input', { type: 'checkbox', checked: true }), taller: sel(TALLERES.map(([k, l]) => [k, l]), base, {}), unidad: txt(String(a.unidad || 1), { style: 'width:60px' }),
        h: txt(a.h || (n === 1 ? '12/H' : '14/H'), { style: 'width:70px' }), c: txt(a.c || (n === 1 ? '13/C' : '15/C'), { style: 'width:70px' }), ultima: txt(String(a.ultima || (n === 1 ? 15 : 13)), { style: 'width:60px' }),
        h_ini: fecha(delCurso ? (a.h_ini || cfg0.halloween || '') : ''), h_fin: fecha(delCurso ? (a.h_fin || '') : ''), h_taller: selT(a.h_taller),
        c_ini: fecha(delCurso ? (a.c_ini || cfg0.christmas || '') : ''), c_fin: fecha(delCurso ? (a.c_fin || '') : ''), c_taller: selT(a.c_taller) }; });
    const ex0 = cfg0.extraescolares?.[0] || previo?.config?.extraescolares?.[0] || { variante: 'elvira', nombre: 'Elvira Cuyàs', moverFestivo: true, niveles: NIVELES.map((n) => ({ nivel: n, dia: n - 1 })) };
    const E = { incluir: h('input', { type: 'checkbox', checked: false }), desde: fecha(cfg0.extraescolares?.[0]?.desde || ''), hasta: fecha(cfg0.extraescolares?.[0]?.hasta || ''),
      mover: h('input', { type: 'checkbox', checked: ex0.moverFestivo !== false }),
      cole: sel(colegios.map((c) => [c.id, c.nombre]), ex0.colegio_id || '', { vacio: '— No quitar días —' }),
      dias: NIVELES.map((n) => sel(DIAS, String(ex0.niveles?.find((x) => Number(x.nivel) === n)?.dia ?? n - 1), { vacio: '— No va —' })) };
    const cajaPausas = h('div'); const cajaFest = h('div', { class: 'small' }); const cajaPrev = h('div', { class: 'ac-tall-prev' });
    const leer = () => ({
      inicio: C.inicio.value, fin: C.fin.value,
      pausas: pausas.filter((p) => p.desde && p.hasta),
      niveles: niveles.map((n) => ({ nivel: n.nivel, taller: n.taller.value, unidad: Number(n.unidad.value) || 1, h: n.h.value.trim(), c: n.c.value.trim(), ultima: Number(n.ultima.value) || null,
        h_ini: n.h_ini.value, h_fin: n.h_fin.value, h_taller: n.h_taller.value, c_ini: n.c_ini.value, c_fin: n.c_fin.value, c_taller: n.c_taller.value })),
      extraescolares: E.incluir.checked ? [{ variante: 'elvira', nombre: 'Elvira Cuyàs', desde: E.desde.value, hasta: E.hasta.value, moverFestivo: E.mover.checked, colegio_id: E.cole.value || null, niveles: NIVELES.map((n, i) => ({ nivel: n, dia: E.dias[i].value === '' ? null : Number(E.dias[i].value) })) }] : [],
    });
    const pintarFest = () => {
      const c = leer(); if (!c.inicio || !c.fin) { clear(cajaFest, h('span', { class: 'muted' }, 'Pon el comienzo y el fin de clases.')); return; }
      const tipo = clasificador(c, marcas); const fs = [];
      for (let f = c.inicio; f <= c.fin; f = sumar(f, 1)) if (tipo(f) === 'festivo') fs.push(f);
      clear(cajaFest, fs.length ? fs.map((f) => h('span', { class: 'ac-chip', title: motivo(f) }, `${DSEM[dsem(f)]} ${corto(f)}`, h('span', { class: 'muted' }, ` ${motivo(f)}`))) : h('span', { class: 'muted' }, 'No hay festivos entre esas fechas.'));
    };
    const pintarPausas = () => clear(cajaPausas, pausas.map((p, i) => h('div', { class: 'ac-fila' }, txt(p.nombre || '', { placeholder: 'Nombre (Navidad…)', style: 'width:160px', oninput: (e) => { p.nombre = e.target.value; } }),
      fecha(p.desde, { onchange: (e) => { p.desde = e.target.value; pintarFest(); } }), '→', fecha(p.hasta, { onchange: (e) => { p.hasta = e.target.value; pintarFest(); } }),
      h('button', { class: 'btn small ghost', type: 'button', title: 'Quitar la pausa', onclick: () => { pausas.splice(i, 1); pintarPausas(); pintarFest(); } }, '✕'))),
    h('div', { class: 'ac-fila' }, h('button', { class: 'btn small', type: 'button', onclick: () => { pausas.push({ nombre: '', desde: '', hasta: '' }); pintarPausas(); } }, '＋ Añadir pausa'),
      h('button', { class: 'btn small ghost', type: 'button', onclick: () => { pausas = pausasDesdeMarcas(marcas, C.inicio.value || ini, C.fin.value || fin); pintarPausas(); pintarFest(); } }, 'Proponer desde el calendario del curso')));
    let resultado = null;
    const previsualizar = () => {
      const c = leer(); resultado = null;
      const sinH = c.niveles.filter((n) => !n.h_ini || !n.h_fin).map((n) => 'L' + n.nivel); const sinC = c.niveles.filter((n) => !n.c_ini || !n.c_fin).map((n) => 'L' + n.nivel);
      const malos = c.niveles.filter((n) => (n.h_ini && n.h_fin && n.h_fin < n.h_ini) || (n.c_ini && n.c_fin && n.c_fin < n.c_ini)).map((n) => 'L' + n.nivel);
      const faltan = [!c.inicio && 'el comienzo de clases', !c.fin && 'el fin de clases', sinH.length && `cuándo empieza y acaba Halloween (${sinH.join(', ')})`, sinC.length && `cuándo empieza y acaba Christmas (${sinC.join(', ')})`, malos.length && `revisar las fechas de Halloween/Christmas: el fin va antes del inicio (${malos.join(', ')})`].filter(Boolean);
      if (faltan.length) { clear(cajaPrev, h('div', { class: 'banner warn small' }, `Falta: ${faltan.join(', ')}.`)); return; }
      const tipo = clasificador(c, marcas); const bl = bloques(c, tipo);
      const filas = []; const asigs = new Map(); const resumen = [];
      for (const nc of c.niveles) {
        const am = new Map(); asigs.set(nc.nivel, am); const g = generarNivel(c, bl, nc, { asignacion: am }); filas.push(...g.map(({ bloque, ...x }) => ({ ...x, variante: 'academia' }))); // eslint-disable-line no-unused-vars
        const esps = iniciosEspeciales(c, bl, nc).map((e) => { const xs = g.filter((x) => x.unidad === e.l); return { l: e.l, desde: xs[0]?.fecha, hasta: xs.at(-1)?.fecha }; });
        const regs = g.filter((x) => !esEspecial(x.unidad)); const ult = regs.at(-1);
        resumen.push({ nc, n: g.length, esps, ult, ultFecha: g.at(-1)?.fecha, acabaUnidad: !!ult && ult.taller === ORDEN[(ORDEN.indexOf(nc.taller) + 4) % 5] });
      }
      const ex = c.extraescolares.flatMap((e) => generarExtraescolar(c, bl, tipo, asigs, e).map((x) => ({ ...x, variante: e.variante })));
      const usos = new Map(); for (const x of filas) { const k = `${x.fecha}|${x.taller}`; usos.set(k, (usos.get(k) || 0) + 1); }
      const nChoques = [...usos.values()].filter((v) => v > 1).length;
      resultado = { c, filas, ex };
      clear(cajaPrev, h('h4', {}, 'Vista previa'),
        h('table', { class: 'ac-tall-tabla' }, h('thead', {}, h('tr', {}, ['Nivel', 'Días con taller', 'Halloween', 'Christmas', 'Último día', 'Aviso'].map((t) => h('th', {}, t)))),
          h('tbody', {}, resumen.map((r) => h('tr', {}, h('td', {}, `Level ${r.nc.nivel}`), h('td', {}, String(r.n)),
            ...r.esps.map((e) => h('td', { class: 'small' }, e.desde ? `${e.l}: ${corto(e.desde)} – ${corto(e.hasta)}` : `${e.l}: no cabe`)),
            h('td', { class: 'small' }, r.ultFecha ? `${corto(r.ultFecha)} · ` : '', r.ult ? chip(r.ult) : ''),
            h('td', { class: 'small' }, r.nc.ultima && r.ult && Number(r.ult.unidad) !== r.nc.ultima ? h('span', { class: 'pill warn' }, Number(r.ult.unidad) < r.nc.ultima ? `No da tiempo: llega a la unidad ${r.ult.unidad} de ${r.nc.ultima}` : `Sobran días: pasa de la unidad ${r.nc.ultima}`)
              : r.ult && !r.acabaUnidad ? h('span', { class: 'pill warn' }, `La unidad ${r.ult.unidad} queda a medias`) : h('span', { class: 'pill ok' }, 'OK')))))),
        h('div', { class: 'small' }, nChoques ? h('span', { class: 'pill warn' }, `⚠ ${nChoques} veces coinciden dos niveles en la misma aula`) : '✓ Ningún día coinciden dos niveles en la misma aula.',
          c.extraescolares.length ? ` · Elvira: ${ex.length} días (antes de quitar los días sin cole del colegio).` : ''),
        plan.length ? h('div', { class: 'banner warn small' }, `Este curso ya tiene ${plan.filter((x) => x.variante === 'academia').length} días de talleres (y ${plan.filter((x) => x.variante !== 'academia').length} de Elvira). Al generar se sustituyen los de los niveles marcados; las notas y la lista de la compra no se tocan.`) : null);
    };
    async function sinColeDe(id) { if (!id) return new Set(); const r = await supabase.from('ac_colegio_dias').select('*').eq('colegio_id', id); return new Set((r.data || []).filter((x) => (x.estado || 'validado') === 'validado').map((x) => x.fecha)); }
    d.cuerpo.append(
      h('p', { class: 'small muted' }, 'Con estos datos se genera la rotación de los 5 niveles: bloques lunes–martes y miércoles–viernes, cada nivel empieza cada unidad por su taller, un festivo da el taller por hecho y las pausas (vacaciones, camps) paran la rotación. Halloween y Christmas duran 5 bloques desde la fecha que pongas. Los festivos y camps salen del calendario del curso: si falta alguno, márcalo allí primero.'),
      h('div', { class: 'form-section' }, h('h4', {}, '1. Curso y fechas'), campo('Edición de libros y materiales', C.edicion), campo('Comienzo de las clases', C.inicio), campo('Fin de clases (último día con taller)', C.fin)),
      h('div', { class: 'form-section' }, h('h4', {}, '2. Pausas: vacaciones y camps (la rotación se para)'), h('div', { class: 'small muted' }, 'Navidad, Semana Santa… Los días de camp o vacaciones marcados en el calendario también paran aunque no estén aquí.'), cajaPausas),
      h('div', { class: 'form-section' }, h('h4', {}, '3. Festivos (el taller se da por hecho)'), cajaFest),
      h('div', { class: 'form-section' }, h('h4', {}, '4. Halloween y Christmas (cada nivel)'),
        h('div', { class: 'small muted' }, 'No duran siempre lo mismo: para cada nivel, el día en que empieza, el taller con el que empieza y el día en que acaba. Dentro, la rotación es la de siempre (un taller por bloque). Mientras dura, la unidad normal se para y luego sigue donde estaba.'),
        h('div', { class: 'ac-fila small' }, 'Poner a todos: ',
          ...[['h_ini', 'Halloween empieza'], ['h_fin', 'acaba'], ['c_ini', 'Christmas empieza'], ['c_fin', 'acaba']].map(([k, l]) => h('label', {}, `${l} `, fecha('', { onchange: (e) => { if (e.target.value) niveles.forEach((n) => { n[k].value = e.target.value; }); } })))),
        h('table', { class: 'ac-tall-tabla ac-tall-esp' }, h('thead', {}, h('tr', {}, h('th', {}, 'Nivel'), h('th', { colspan: 3 }, '🎃 Halloween: empieza · taller · acaba'), h('th', { colspan: 3 }, '🎄 Christmas: empieza · taller · acaba'))),
          h('tbody', {}, niveles.map((n) => h('tr', {}, h('td', {}, `Level ${n.nivel}`), h('td', {}, n.h_ini), h('td', {}, n.h_taller), h('td', {}, n.h_fin), h('td', {}, n.c_ini), h('td', {}, n.c_taller), h('td', {}, n.c_fin)))))),
      h('div', { class: 'form-section' }, h('h4', {}, '5. Niveles'),
        h('table', { class: 'ac-tall-tabla' }, h('thead', {}, h('tr', {}, ['Generar', 'Nivel', 'Empieza en el taller', 'Unidad inicial', 'Unidad Halloween', 'Unidad Christmas', 'Última unidad del libro'].map((t) => h('th', {}, t)))),
          h('tbody', {}, niveles.map((n) => h('tr', {}, h('td', {}, n.genera), h('td', {}, `Level ${n.nivel}`), h('td', {}, n.taller), h('td', {}, n.unidad), h('td', {}, n.h), h('td', {}, n.c), h('td', {}, n.ultima)))))),
      h('div', { class: 'form-section' }, h('h4', {}, '6. Extraescolar Elvira Cuyàs (opcional)'), h('label', { class: 'small' }, E.incluir, ' Proponer también su calendario (sustituye el que haya)'),
        h('div', { class: 'small muted' }, 'El de Elvira se hace a mano. Si lo marcas, propone una base: L1 lunes, L2 martes, L3 miércoles, L4 jueves y L5 viernes, con el mismo taller que hace la academia esa semana (el del bloque lunes–martes), así que hay unidades que no se hacen. Después se ajusta a mano en la vista Elvira. Si no lo marcas, el de Elvira no se toca.'),
        campo('Empieza el', E.desde), campo('Acaba el (vacío = fin de clases)', E.hasta), campo('Quitar los días sin cole de', E.cole),
        h('label', { class: 'small' }, E.mover, ' Si el día cae en festivo, pasarlo al día siguiente (si es del mismo bloque)'),
        h('div', { class: 'ac-fila' }, NIVELES.map((n, i) => h('label', { class: 'small' }, `L${n}: `, E.dias[i])))),
      cajaPrev);
    pintarPausas(); pintarFest();
    for (const el of [C.inicio, C.fin]) el.addEventListener('change', pintarFest);
    d.pie.append(h('button', { class: 'btn', type: 'button', onclick: previsualizar }, '👁 Vista previa'), guardarBoton('Generar', async () => {
      previsualizar(); if (!resultado) return;
      const { c } = resultado;
      if (c.extraescolares[0]?.colegio_id) { const sc = await sinColeDe(c.extraescolares[0].colegio_id); resultado.ex = resultado.ex.filter((x) => !sc.has(x.fecha)); }
      const gen = new Set(niveles.filter((n) => n.genera.checked).map((n) => n.nivel));
      if (!gen.size) { toast('Marca algún nivel.', 'error'); return; }
      const borrar = plan.filter((x) => gen.has(x.nivel) && (x.variante === 'academia' || c.extraescolares.length));
      if (!await confirmar({ titulo: 'Generar el calendario de talleres', texto: `Se van a crear ${resultado.filas.filter((x) => gen.has(x.nivel)).length} días de taller de ${[...gen].map((n) => 'L' + n).join(', ')}${c.extraescolares.length ? ` y ${resultado.ex.filter((x) => gen.has(x.nivel)).length} de Elvira` : ''} (edición ${C.edicion.value}).${borrar.length ? ` Se sustituyen los ${borrar.length} días que hay ahora.` : ''}`, ok: 'Seguir' })) return;
      if (borrar.length && !await confirmar({ titulo: '¿Seguro?', texto: `Los ${borrar.length} días de talleres que hay ahora en ${curso.nombre} (incluidos los cambios hechos a mano) se borran y se ponen los nuevos. Las notas y listas de la compra se conservan.`, ok: 'Sí, sustituir', peligro: true })) return;
      if (err(await supabase.from('ac_talleres_config').upsert({ curso_id: curso.id, edicion: Number(C.edicion.value), config: c }, { onConflict: 'curso_id' }))) return;
      const ids = borrar.map((x) => x.id);
      for (let i = 0; i < ids.length; i += 200) if (err(await supabase.from('ac_talleres_plan').delete().in('id', ids.slice(i, i + 200)))) return;
      const nuevas = [...resultado.filas, ...resultado.ex].filter((x) => gen.has(x.nivel)).map((x) => ({ curso_id: curso.id, variante: x.variante, nivel: x.nivel, fecha: x.fecha, taller: x.taller, unidad: x.unidad }));
      for (let i = 0; i < nuevas.length; i += 300) if (err(await supabase.from('ac_talleres_plan').upsert(nuevas.slice(i, i + 300), { onConflict: 'curso_id,variante,nivel,fecha' }))) return;
      toast(`Calendario de talleres generado (${nuevas.length} días)`); d.cerrar(); await repintar();
    }));
  }

  const depLec = () => ({ lecciones, editor, curso, dsem, sumar, lunesDe, hoyISO, corto, sinClase, motivo, primerDia, finClases, lectivo, repintar });
  const cuerpoVista = h('div');
  function pintarCuerpo() {
    const elvNivel = Number(leerV('talleres.elvira', '1')) || 1;
    let cuerpo;
    if (vista === 'todos') cuerpo = vistaTodos('academia');
    else if (vista === 'reunion') cuerpo = vistaReunion();
    else if (vista === 'listado') cuerpo = vistaListado();
    else if (vista === 'parrilla') cuerpo = parrillaSemanal(depLec(), { de: (n, f) => de('academia', n, f), chip: (x) => conPreview(chip(x, { compacto: true }), () => previewTaller(x)) });
    else if (vista === 'teens') cuerpo = vistaLecciones(depLec(), leerV('talleres.libro', 'todos'));
    else if (vista === 'elvira') cuerpo = h('div', {}, h('div', { class: 'section-actions' }, h('span', { class: 'small muted' }, 'Cada nivel va un día fijo a la escuela y hace el taller y la unidad del bloque lunes–martes de esa semana.'),
      sel(NIVELES.map((n) => [String(n), `Level ${n}`]), String(elvNivel), { onchange: (e) => { guardarV('talleres.elvira', e.target.value); pintarCuerpo(); } })), vistaNivel('elvira', elvNivel));
    else cuerpo = vistaNivel('academia', Number(vista));
    clear(cuerpoVista, cuerpo);
  }

  // ---------- Día 1 / Día 2 de taller ----------
  // Día 1 = lunes y martes; Día 2 = miércoles y jueves. El viernes y las extraescolares cambian cada curso: se configuran
  // en «🗓 Días de taller» (config.dias de ac_talleres_config). Más Rampinyó va como una clase normal (según su día de la semana).
  const DIAS_DEF = { viernes: 2, extra: [{ nombre: 'Elvira', dia: '1' }, { nombre: 'Fedac', dia: '2' }, { nombre: 'Mas Rampinyó', dia: 'normal' }] }; // como el Excel de Welcome Packs (28-dic)
  const diasCfg = () => ({ ...DIAS_DEF, ...(conf?.config?.dias || {}) });
  const diaDeTaller = (f) => { const d = dsem(f); return d <= 1 ? 1 : d <= 3 ? 2 : Number(diasCfg().viernes) || 2; };
  const textoDia = (n) => { const c = diasCfg(); const dd = n === 1 ? ['lunes', 'martes'] : ['miércoles', 'jueves']; if (Number(c.viernes) === n) dd.push('viernes');
    const ex = (c.extra || []).filter((e) => String(e.dia) === String(n)).map((e) => e.nombre); return `Día ${n}: ${dd.join(', ')}${ex.length ? ' · ' + ex.join(', ') : ''}`; };
  function configurarDias() {
    if (!conf) { toast('Primero genera el calendario de talleres de este curso.', 'error'); return; }
    const c = diasCfg(); const d = drawer({ titulo: '🗓 Días de taller · este curso', ancho: 520 });
    const OP = [['1', 'Día 1'], ['2', 'Día 2']]; const OPX = [...OP, ['normal', 'Como una clase normal']];
    const vie = sel(OP, String(c.viernes || 2));
    let extra = (c.extra || []).map((e) => ({ ...e }));
    const lista = h('div', {});
    const pintarX = () => clear(lista, extra.map((e, i) => { const n = h('input', { type: 'text', value: e.nombre, 'aria-label': 'Extraescolar' }); n.addEventListener('input', () => { e.nombre = n.value; });
      const s2 = sel(OPX, String(e.dia)); s2.addEventListener('change', () => { e.dia = s2.value; });
      return h('div', { class: 'ac-fila' }, n, s2, h('button', { class: 'ac-x', type: 'button', title: 'Quitar', 'aria-label': 'Quitar', onclick: () => { extra.splice(i, 1); pintarX(); } }, '✕')); }),
      h('button', { class: 'btn small', type: 'button', onclick: () => { extra.push({ nombre: '', dia: '1' }); pintarX(); } }, '＋ Añadir extraescolar'));
    pintarX();
    d.cuerpo.append(h('p', { class: 'small muted' }, 'Día 1 = lunes y martes · Día 2 = miércoles y jueves. El viernes y las extraescolares dependen del curso.'),
      campo('Viernes', vie, { full: true }), h('h4', {}, 'Extraescolares'), lista);
    d.pie.append(h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cancelar'), guardarBoton('Guardar', async () => {
      const dias = { viernes: Number(vie.value), extra: extra.filter((e) => e.nombre.trim()).map((e) => ({ nombre: e.nombre.trim(), dia: e.dia })) };
      const config = { ...(conf.config || {}), dias };
      const r = await supabase.from('ac_talleres_config').update({ config }).eq('curso_id', curso.id).select().single();
      if (err(r)) return; conf = r.data; toast('Días de taller guardados'); d.cerrar(); pintarCuerpo();
    }));
  }

  // ---------- vista: listado de todos los talleres (sin días ni calendario) ----------
  // Cada taller = edición + nivel + unidad + taller (las fichas). Filtros por edición, nivel, taller y texto; clic abre su ficha.
  const ordenUnidad = (u) => { const m = String(u).match(/^(\d+)(.*)$/); return m ? Number(m[1]) * 10 + (m[2] ? 1 : 0) : 9999; };
  function vistaListado() {
    const caja = h('div', { class: 'ac-tall-listado' });
    const F = { ed: sel([['1', 'Edición 1'], ['2', 'Edición 2']], leerV('talleres.lis.ed', String(edicion() || 1))),
      nivel: sel([['', 'Todos los niveles'], ...NIVELES.map((n) => [String(n), `Level ${n}`])], leerV('talleres.lis.nivel', '')),
      taller: sel([['', 'Todos los talleres'], ...TALLERES.map(([k, n]) => [k, n])], leerV('talleres.lis.taller', '')),
      q: h('input', { type: 'search', placeholder: 'Buscar por nombre, pack o material…', 'aria-label': 'Buscar taller', value: leerV('talleres.lis.q', '') }) };
    const pintarL = () => {
      const ed = Number(F.ed.value); const nv = F.nivel.value ? Number(F.nivel.value) : null; const tl = F.taller.value; const q = normalizar(F.q.value.trim());
      guardarV('talleres.lis.ed', F.ed.value); guardarV('talleres.lis.nivel', F.nivel.value); guardarV('talleres.lis.taller', tl); guardarV('talleres.lis.q', F.q.value);
      // talleres de esa edición: los que tienen ficha y los que solo tienen materiales o notas
      const mapa = new Map();
      const meter = (x) => { if (x.edicion !== ed) return; const k = `${x.nivel}|${x.unidad}|${x.taller}`; if (!mapa.has(k)) mapa.set(k, { nivel: x.nivel, unidad: String(x.unidad), taller: x.taller }); };
      fichas.forEach(meter); materiales.forEach(meter); notas.forEach(meter);
      let filas = [...mapa.values()].filter((x) => (!nv || x.nivel === nv) && (!tl || x.taller === tl));
      filas = filas.map((x) => { const fi = fichaDe(x.nivel, x.unidad, x.taller, ed) || {}; const ms = materiales.filter(clave(x.nivel, x.unidad, x.taller, ed));
        const dias = ed === edicion() ? plan.filter((p) => p.variante === 'academia' && p.nivel === x.nivel && String(p.unidad) === x.unidad && p.taller === x.taller).map((p) => p.fecha).sort() : [];
        return { ...x, fi, ms, nNotas: notas.filter(clave(x.nivel, x.unidad, x.taller, ed)).length, dias }; });
      if (q) filas = filas.filter((x) => normalizar([x.fi.nombre, x.fi.pack_nombre, ...x.ms.map((m) => m.material)].filter(Boolean).join(' ')).includes(q));
      filas.sort((a, b) => a.nivel - b.nivel || ordenUnidad(a.unidad) - ordenUnidad(b.unidad) || ORDEN.indexOf(a.taller) - ORDEN.indexOf(b.taller));
      const abrir = (x) => { const d = drawer({ titulo: `Level ${x.nivel} · Unidad ${x.unidad} · ${T[x.taller]?.n || x.taller} · edición ${ed}`, ancho: 720 });
        d.cuerpo.append(fichaTaller(x.nivel, x.unidad, x.taller, { ed, fechas: x.dias, alCambiar: () => pintarL() })); };
      const url = (r) => supabase.storage.from('talleres').getPublicUrl(r).data.publicUrl;
      const tarjeta = (x) => {
        const foto = (x.fi.fotos || [])[0] || (x.fi.pack_fotos || [])[0];
        const dia = x.dias.length ? diaDeTaller(x.dias[0]) : null;
        return h('button', { class: 'ac-lis-card', type: 'button', style: `--c:${T[x.taller]?.c || '#888'}`, title: 'Abrir la ficha del taller', onclick: () => abrir(x) },
          h('div', { class: 'ac-lis-img' + (foto ? '' : ' vacia') }, foto ? h('img', { src: url(foto), alt: x.fi.nombre || '', loading: 'lazy' }) : h('span', {}, EMOJI_T[x.taller] || '🎨'),
            h('span', { class: 'ac-lis-uni' }, `U${x.unidad}${especial(x.unidad)}`)),
          h('div', { class: 'ac-lis-cuerpo' },
            h('div', { class: 'ac-lis-taller' }, h('span', { class: 'ac-punto', style: `background:${T[x.taller]?.c || '#888'}` }), ` ${T[x.taller]?.n || x.taller} · L${x.nivel}`),
            h('div', { class: 'ac-lis-nombre' }, x.fi.nombre || h('span', { class: 'muted' }, 'Sin nombre')),
            h('div', { class: 'ac-lis-badges' },
              CON_PACK.has(x.taller) ? (x.fi.sin_pack ? h('span', { class: 'ac-lis-b muted' }, 'Sin pack') : x.fi.pack_nombre ? h('span', { class: 'ac-lis-b pack', title: 'Pack del welcome pack' }, `📦 ${x.fi.pack_nombre}`) : null) : null,
              x.ms.length ? h('span', { class: 'ac-lis-b', title: 'Materiales' }, `🛒 ${x.ms.length}`) : null,
              x.nNotas ? h('span', { class: 'ac-lis-b', title: 'Notas' }, `📝 ${x.nNotas}`) : null,
              dia ? h('span', { class: 'ac-lis-b dia', title: textoDia(dia) }, `Día ${dia} · ${corto(x.dias[0])}`) : null)));
      };
      const porNivel = NIVELES.map((n) => [n, filas.filter((x) => x.nivel === n)]).filter(([, xs]) => xs.length);
      clear(caja, h('div', { class: 'small muted' }, `${filas.length} talleres · edición ${ed}`, ed === edicion() ? ' (la de este curso: se ve si es Día 1 o Día 2 y cuándo toca)' : ' (no es la de este curso)'),
        filas.length ? porNivel.map(([n, xs]) => h('div', { class: 'ac-lis-nivel' }, h('h3', { class: 'sub-titulo' }, `Level ${n}`, h('span', { class: 'muted small' }, ` · ${xs.length} talleres`)),
          h('div', { class: 'ac-lis-grid' }, xs.map(tarjeta))))
          : h('div', { class: 'small muted' }, 'No hay talleres con estos filtros.'));
    };
    [F.ed, F.nivel, F.taller].forEach((x) => x.addEventListener('change', pintarL)); F.q.addEventListener('input', pintarL);
    pintarL();
    return h('div', {}, h('div', { class: 'section-actions ac-lis-filtros' }, F.ed, F.nivel, F.taller, F.q), caja);
  }

  // ---------- «📝 Cosas a revisar»: lista compartida (la edita quien edita el calendario, p. ej. Paula Alcalá) ----------
  async function cosasARevisar() {
    const d = drawer({ titulo: '📝 Cosas a revisar · Talleres', ancho: 560 });
    let lista = []; let nombres = new Map();
    const cuerpo = h('div', {});
    const cargarR = async () => {
      const [r, pr] = await Promise.all([supabase.from('ac_talleres_revisar').select('*').order('hecho').order('orden').order('created_at'), supabase.from('profiles').select('id,nombre')]);
      if (err(r)) return; lista = r.data || []; nombres = new Map((pr.data || []).map((x) => [x.id, x.nombre]));
    };
    const quien = (id) => nombres.get(id) || '';
    const nuevo = h('input', { type: 'text', placeholder: 'Qué hay que revisar…', 'aria-label': 'Nueva cosa a revisar', maxlength: 500 });
    const anadir = async () => { const t = nuevo.value.trim(); if (!t) { nuevo.focus(); return; }
      const orden = Math.max(0, ...lista.map((x) => x.orden || 0)) + 1;
      if (err(await supabase.from('ac_talleres_revisar').insert({ texto: t, orden }))) return; nuevo.value = ''; await cargarR(); pintarR(); nuevo.focus(); };
    nuevo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); anadir(); } });
    const fila = (x) => {
      const chk = h('input', { type: 'checkbox', checked: x.hecho, disabled: !editor, 'aria-label': 'Revisado', onchange: async (e) => {
        const r = await supabase.from('ac_talleres_revisar').update({ hecho: e.target.checked, hecho_at: e.target.checked ? new Date().toISOString() : null, hecho_por: e.target.checked ? ctx.state?.perfil?.id || null : null, updated_at: new Date().toISOString() }).eq('id', x.id);
        if (err(r)) { e.target.checked = !e.target.checked; return; } await cargarR(); pintarR(); } });
      const t = h('textarea', { rows: Math.min(5, Math.max(1, Math.ceil(x.texto.length / 60))), disabled: !editor, 'aria-label': 'Texto' }, x.texto);
      t.addEventListener('change', async () => { if (!t.value.trim()) { t.value = x.texto; return; } if (!err(await supabase.from('ac_talleres_revisar').update({ texto: t.value.trim(), updated_at: new Date().toISOString() }).eq('id', x.id))) x.texto = t.value.trim(); });
      return h('li', { class: 'ac-revisar-fila' + (x.hecho ? ' hecho' : '') }, chk, h('div', {}, t,
        h('div', { class: 'small muted' }, [quien(x.created_by) ? `${quien(x.created_by)} · ` : '', fechaHora(x.created_at), x.hecho ? ` · ✓ revisado${quien(x.hecho_por) ? ' por ' + quien(x.hecho_por) : ''} ${fechaHora(x.hecho_at)}` : ''].join(''))),
        editor ? h('button', { class: 'ac-x', type: 'button', title: 'Borrar', 'aria-label': 'Borrar', onclick: async () => {
          if (!await confirmar({ titulo: 'Borrar', texto: '¿Borrar esta cosa a revisar?', ok: 'Borrar', peligro: true })) return;
          if (!err(await supabase.from('ac_talleres_revisar').delete().eq('id', x.id))) { await cargarR(); pintarR(); } } }, '✕') : null);
    };
    const pintarR = () => {
      const pend = lista.filter((x) => !x.hecho); const hechas = lista.filter((x) => x.hecho);
      clear(cuerpo, editor ? h('div', { class: 'ac-tall-add fila' }, nuevo, h('button', { class: 'btn small primary', type: 'button', onclick: anadir }, 'Añadir')) : null,
        h('h4', {}, `Pendientes (${pend.length})`), pend.length ? h('ul', { class: 'ac-revisar' }, pend.map(fila)) : h('div', { class: 'small muted' }, 'Nada pendiente.'),
        hechas.length ? h('details', {}, h('summary', {}, `Revisadas (${hechas.length})`), h('ul', { class: 'ac-revisar' }, hechas.map(fila))) : null);
      pintarBotonRevisar(pend.length);
    };
    d.cuerpo.append(cuerpo); clear(cuerpo, cargando()); await cargarR(); pintarR();
  }
  const btnRevisar = h('button', { class: 'btn small', type: 'button', title: 'Lista compartida de cosas a revisar de los talleres', onclick: () => cosasARevisar() }, '📝 Cosas a revisar');
  function pintarBotonRevisar(n) { clear(btnRevisar, '📝 Cosas a revisar', n ? h('span', { class: 'pill warn', style: 'margin-left:6px' }, String(n)) : null); }
  supabase.from('ac_talleres_revisar').select('id', { count: 'exact', head: true }).eq('hecho', false).then((r) => { if (!r.error) pintarBotonRevisar(r.count || 0); });

  // ---------- imprimir ----------
  // «Imprimir»: lo que se ve. En la lista de la compra, «Imprimir lista de la compra»: solo esa lista.
  const conImpresion = (clase, nodo) => {
    document.body.classList.add('imp-talleres', clase); if (nodo) document.body.append(nodo);
    const fin = () => { document.body.classList.remove('imp-talleres', clase); nodo?.remove(); window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin); setTimeout(() => window.print(), 80); setTimeout(fin, 60000);
  };
  const imprimir = () => conImpresion('imp-talleres-vista');

  async function repintar() {
    clear(raiz, cargando());
    try { await cargar(); } catch (ex) { clear(raiz, h('div', { class: 'banner error' }, 'No se ha podido cargar el calendario de talleres: ', ex.message)); return; }
    const GRUPOS = [['kids', 'Kids'], ['teens', 'Teens + Adultos'], ['parrilla', 'Parrilla semanal'], ['reunion', 'Talleres'], ['listado', '📚 Listado']];
    const subKids = [['todos', 'Todos los niveles'], ...NIVELES.map((n) => [String(n), `Level ${n}`]), ['elvira', 'Extraescolares (Elvira)']];
    const subTeens = [['todos', 'Todos los libros'], ...LIBROS.map(([k, n]) => [k, n])];
    const grupoDe = (v) => (['teens', 'parrilla', 'reunion', 'listado'].includes(v) ? v : 'kids');
    if (!subKids.some(([k]) => k === vista) && !['teens', 'parrilla', 'reunion', 'listado'].includes(vista)) vista = 'todos';
    let libro = leerV('talleres.libro', 'todos'); if (!subTeens.some(([k]) => k === libro)) libro = 'todos';
    const segG = h('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Calendario de talleres' }); const segS = h('div', { class: 'segmented ac-tall-sub', role: 'tablist' });
    const pintarSeg = () => {
      const g = grupoDe(vista);
      clear(segG, GRUPOS.map(([k, l]) => h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'data-g': k, 'aria-selected': String(g === k), onclick: () => {
        vista = k === 'kids' ? (subKids.some(([x]) => x === leerV('talleres.kids', 'todos')) ? leerV('talleres.kids', 'todos') : 'todos') : k;
        guardarV('talleres.vista', vista); pintarSeg(); pintarCuerpo();
      } }, l)));
      const lista = g === 'kids' ? subKids : g === 'teens' ? subTeens : [];
      clear(segS, lista.map(([k, l]) => { const act = g === 'kids' ? vista === k : libro === k;
        return h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'data-k': k, 'aria-selected': String(act), onclick: () => {
          if (g === 'kids') { vista = k; guardarV('talleres.vista', k); guardarV('talleres.kids', k); } else { libro = k; guardarV('talleres.libro', k); }
          pintarSeg(); pintarCuerpo(); } }, l); }));
      segS.hidden = !lista.length;
    };
    pintarSeg();
    const leyenda = h('div', { class: 'ac-leyenda small' }, TALLERES.map(([, n, c]) => h('span', {}, h('span', { class: 'ac-punto', style: `background:${c}` }), n)), h('span', { class: 'muted' }, '🎃 /H Halloween · 🎄 /C Christmas · • con notas o lista de la compra · ⚠ día de clase sin taller'));
    clear(raiz, h('div', { class: 'section-actions' }, segG,
      h('span', { class: `pill ${edicion() ? 'info' : 'warn'}`, title: 'Cada nivel dura 2 cursos: libros y materiales van por edición' }, edicion() ? `Edición ${edicion()}` : 'Edición sin indicar'),
      btnRevisar,
      h('span', { class: 'ac-tall-derecha' },
        h('button', { class: 'btn small', type: 'button', title: 'Imprime lo que se ve ahora (calendario, nivel, parrilla, talleres de la semana o listado)', onclick: () => imprimir() }, '🖨 Imprimir'),
        h('button', { class: 'btn small', type: 'button', title: 'Qué días son Día 1 y Día 2 este curso (viernes y extraescolares)', onclick: () => { if (editor) configurarDias(); else toast(textoDia(1) + ' · ' + textoDia(2)); } }, '🗓 Días de taller'),
        editor ? h('button', { class: 'btn small', type: 'button', onclick: generador }, '⚙️ Generar calendario de talleres') : null)),
    segS,
    h('div', { class: 'small muted' }, 'Kids: cada día cada nivel está en un aula distinta y rotan por bloques (lunes–martes / miércoles–viernes); una unidad = los 5 talleres. Un festivo da el taller por hecho. Clic en un taller para ver o editar su ficha: nombre, fotos, enlaces, materiales y notas.'),
    !plan.length ? h('div', { class: 'banner warn' }, 'Este curso todavía no tiene calendario de talleres. ', editor ? h('button', { class: 'btn small primary', type: 'button', onclick: generador }, '⚙️ Generarlo') : null) : null,
    leyenda, cuerpoVista);
    pintarCuerpo();
  }
  await repintar();
  return raiz;
}
