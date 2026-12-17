// Calendario de TALLERES (pestaña de Calendario). Kids L1–L5: 5 talleres = 5 aulas. Cada día cada nivel está en un taller distinto
// y van rotando por bloques (lunes–martes / miércoles–viernes); una unidad = los 5 talleres. /H = unidad de Halloween, /C = de Christmas.
// Un festivo da el taller por hecho: la rotación no se mueve. Vistas: todos los niveles (día × nivel), un nivel (calendario por meses
// con su lista de unidades y materiales) y la extraescolar de Elvira. Datos: ac_talleres_plan (día, nivel, taller, unidad) y
// ac_taller_materiales (materiales de cada unidad y taller).
import { leerV, guardarV } from '../vista.js';
import { h, clear, cargando, toast, confirmar } from '../ui.js';
import { supabase } from '../db.js';
import * as api from './api.js';
import { campo, sel, txt, drawer, guardarBoton } from './kit.js';

export const TALLERES = [
  ['arts', 'Arts & Crafts', '#e0709a'],
  ['cooking', 'Cooking & Gardening', '#e08a3c'],
  ['drama', 'Drama & Media', '#8c6bc8'],
  ['science', 'Science & Robotics', '#2e9d5b'],
  ['writers', 'Writers & Readers', '#d4b106'],
];
const T = Object.fromEntries(TALLERES.map(([k, n, c]) => [k, { n, c, corto: n.split(' ')[0] }]));
const NIVELES = [1, 2, 3, 4, 5];
const VARIANTES = [['academia', 'Academia'], ['elvira', 'Extraescolar Elvira Cuyàs']];
const TIPOS_MAT = [['pack', 'Welcome pack'], ['comprar', 'A comprar'], ['super', 'Súper (lista de la compra)'], ['aula', 'Ya hay en el aula']];
const SIN_CLASE = ['festivo', 'vacaciones', 'sin_clase', 'camp'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DSEM = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
const aF = (s) => new Date(`${s}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
const sumar = (s, n) => { const d = aF(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const dsem = (s) => (aF(s).getUTCDay() + 6) % 7;
const corto = (s) => aF(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const hoyISO = () => iso(new Date(Date.now() - new Date().getTimezoneOffset() * 60000));
const especial = (u) => (/\/H$/i.test(u || '') ? ' 🎃' : /\/C$/i.test(u || '') ? ' 🎄' : '');
const err = (r) => { if (r.error) { toast(r.error.message, 'error'); return true; } return false; };

export async function vistaTalleres(ctx, curso, rango) {
  const editor = ctx.edita('ac_calendario');
  const [ini, fin] = rango;
  const raiz = h('div', { class: 'ac-tall' });
  let vista = leerV('talleres.vista', 'todos'); // todos | 1..5 | elvira
  let plan = []; let marcas = []; let materiales = [];
  async function cargar() {
    const [p, m, mat] = await Promise.all([
      supabase.from('ac_talleres_plan').select('*').eq('curso_id', curso.id).order('fecha'),
      api.calendarioDias(curso.id).catch(() => []),
      supabase.from('ac_taller_materiales').select('*').order('orden'),
    ]);
    if (p.error) throw new Error(p.error.message);
    plan = p.data || []; marcas = m || []; materiales = mat.error ? [] : (mat.data || []);
  }
  const sinClase = (f) => marcas.some((m) => m.fecha === f && SIN_CLASE.includes(m.tipo));
  const motivo = (f) => marcas.filter((m) => m.fecha === f && SIN_CLASE.includes(m.tipo)).map((m) => m.nombre || m.tipo).join(' · ');
  // del primer «comienzo de clases» al 30 de junio, como los días de clase del calendario
  const primerDia = () => marcas.filter((m) => m.tipo === 'inicio_clases').map((m) => m.fecha).sort()[0] || plan[0]?.fecha || ini;
  const finClases = () => { const f = `${Number(ini.slice(0, 4)) + 1}-06-30`; return f < fin ? f : fin; };
  const lectivo = (f) => dsem(f) < 5 && f >= primerDia() && f <= finClases() && !sinClase(f);
  const de = (variante, nivel, f) => plan.find((x) => x.variante === variante && x.nivel === nivel && x.fecha === f);
  const chip = (x, { conNivel } = {}) => (x ? h('span', { class: 'ac-tall-chip', style: `--c:${T[x.taller]?.c || '#888'}`, title: `${T[x.taller]?.n || x.taller}${x.unidad ? ' · unidad ' + x.unidad : ''}${x.nota ? ' · ' + x.nota : ''}` },
    conNivel ? h('b', {}, `L${x.nivel} `) : null, T[x.taller]?.corto || x.taller, x.unidad ? h('small', {}, ` ${x.unidad}${especial(x.unidad)}`) : null) : null);

  // ---------- editar un día de un nivel ----------
  function editarDia(variante, nivel, f) {
    if (!editor) return;
    const x = de(variante, nivel, f);
    const d = drawer({ titulo: `Level ${nivel} · ${aF(f).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}`, ancho: 420 });
    const F = { taller: sel(TALLERES.map(([k, n]) => [k, n]), x?.taller || '', { vacio: '— Sin taller —' }), unidad: txt(x?.unidad || '', { placeholder: 'p. ej. 5, 12/H, 13/C' }), nota: txt(x?.nota || '', { placeholder: 'Opcional' }) };
    // ese día, qué aulas tienen ya los otros niveles (para no repetir aula)
    const otros = NIVELES.filter((n) => n !== nivel).map((n) => de(variante, n, f)).filter(Boolean);
    d.cuerpo.append(sinClase(f) ? h('div', { class: 'banner warn small' }, `Ese día no hay clase en el calendario (${motivo(f)}).`) : null,
      h('div', { class: 'form-section' }, campo('Taller (aula)', F.taller, { full: true }), campo('Unidad', F.unidad), campo('Nota', F.nota)),
      otros.length ? h('div', { class: 'small muted' }, 'Ese día: ', otros.map((o) => chip(o, { conNivel: true }))) : null);
    d.pie.append(x ? h('button', { class: 'btn ghost', type: 'button', onclick: async () => { if (!err(await supabase.from('ac_talleres_plan').delete().eq('id', x.id))) { d.cerrar(); await repintar(); } } }, 'Quitar') : h('span'),
      guardarBoton('Guardar', async () => {
        if (!F.taller.value) { toast('Elige el taller (o pulsa «Quitar»).', 'error'); return; }
        const choque = otros.find((o) => o.taller === F.taller.value);
        if (choque && !await confirmar({ titulo: 'Aula repetida', texto: `Ese día Level ${choque.nivel} ya está en ${T[choque.taller].n}. ¿Guardar igualmente?`, ok: 'Guardar' })) return;
        const fila = { curso_id: curso.id, variante, nivel, fecha: f, taller: F.taller.value, unidad: F.unidad.value.trim() || null, nota: F.nota.value.trim() || null };
        if (!err(await supabase.from('ac_talleres_plan').upsert(fila, { onConflict: 'curso_id,variante,nivel,fecha' }))) { toast('Guardado'); d.cerrar(); await repintar(); }
      }));
  }

  // ---------- materiales de una unidad (por taller) ----------
  function editarMateriales(nivel, unidad) {
    const d = drawer({ titulo: `Materiales · Level ${nivel} · unidad ${unidad}${especial(unidad)}`, ancho: 620 });
    const caja = h('div');
    const pintarM = () => clear(caja, TALLERES.map(([k, n, c]) => {
      const l = materiales.filter((m) => m.nivel === nivel && m.unidad === unidad && m.taller === k);
      const mat = txt('', { placeholder: 'Material' }); const cant = txt('', { placeholder: 'Cantidad' }); const tipo = sel(TIPOS_MAT, 'comprar', {});
      return h('div', { class: 'form-section ac-tall-mat', style: `--c:${c}` }, h('h3', {}, n),
        l.length ? h('ul', { class: 'ac-tall-lista' }, l.map((m) => h('li', {}, h('span', {}, m.material, m.cantidad ? h('span', { class: 'muted' }, ` · ${m.cantidad}`) : null, ' ', h('span', { class: `pill ${m.tipo === 'pack' ? 'ok' : m.tipo === 'aula' ? 'off' : 'warn'}` }, (TIPOS_MAT.find((t) => t[0] === m.tipo) || [0, m.tipo])[1])),
          editor ? h('button', { class: 'btn small ghost', type: 'button', title: 'Quitar', onclick: async () => { if (!err(await supabase.from('ac_taller_materiales').delete().eq('id', m.id))) { materiales = materiales.filter((x) => x.id !== m.id); pintarM(); } } }, '✕') : null)))
          : h('div', { class: 'small muted' }, 'Sin materiales apuntados.'),
        editor ? h('div', { class: 'ac-fila' }, mat, cant, tipo, h('button', { class: 'btn small', type: 'button', onclick: async () => {
          if (!mat.value.trim()) { toast('Escribe el material.', 'error'); return; }
          const r = await supabase.from('ac_taller_materiales').insert({ nivel, unidad, taller: k, material: mat.value.trim(), cantidad: cant.value.trim() || null, tipo: tipo.value, orden: l.length + 1 }).select().single();
          if (!err(r)) { materiales.push(r.data); pintarM(); }
        } }, 'Añadir')) : null);
    }));
    pintarM();
    d.cuerpo.append(h('p', { class: 'small muted' }, 'Lo que hace falta en cada taller de esta unidad: lo que viene en el welcome pack, lo que hay que comprar o la lista del súper (Cooking). Sirve para todos los cursos.'), caja);
    d.pie.append(h('span'), h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cerrar'));
  }

  // ---------- lista de la compra de las próximas semanas ----------
  function listaCompra() {
    const d = drawer({ titulo: 'Materiales de las próximas 2 semanas', ancho: 620 });
    const desde = hoyISO(); const hasta = sumar(desde, 14);
    const usos = new Map(); // nivel|unidad|taller -> primera fecha
    for (const x of plan) if (x.variante === 'academia' && x.fecha >= desde && x.fecha <= hasta && x.unidad) { const k = `${x.nivel}|${x.unidad}|${x.taller}`; if (!usos.has(k) || usos.get(k) > x.fecha) usos.set(k, x.fecha); }
    const filas = [...usos.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, f]) => { const [nv, u, t] = k.split('|'); return { f, nivel: Number(nv), unidad: u, taller: t, mats: materiales.filter((m) => m.nivel === Number(nv) && m.unidad === u && m.taller === t && m.tipo !== 'aula') }; });
    const con = filas.filter((x) => x.mats.length);
    d.cuerpo.append(h('p', { class: 'small muted' }, `Del ${corto(desde)} al ${corto(hasta)}: cada nivel, unidad y taller que empieza, con sus materiales (sin los que ya hay en el aula).`),
      con.length ? con.map((x) => h('div', { class: 'form-section' }, h('div', { class: 'ac-fila' }, h('b', {}, corto(x.f)), chip({ nivel: x.nivel, taller: x.taller, unidad: x.unidad }, { conNivel: true })),
        h('ul', { class: 'ac-tall-lista' }, x.mats.map((m) => h('li', {}, `${m.material}${m.cantidad ? ' · ' + m.cantidad : ''} `, h('span', { class: 'pill warn' }, (TIPOS_MAT.find((t) => t[0] === m.tipo) || [0, m.tipo])[1]))))))
        : h('p', { class: 'muted' }, filas.length ? `En estas fechas hay ${filas.length} unidades/talleres, pero todavía no tienen materiales apuntados. Apúntalos desde la vista de cada nivel («Materiales»).` : 'No hay talleres en estas fechas.'));
    d.pie.append(h('span'), h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cerrar'));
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
              return h('td', { class: (falta ? 'falta' : '') + (x && repetidas.has(x.taller) ? ' choque' : '') + (editor ? ' clic' : ''), title: falta ? 'Día de clase sin taller apuntado' : (sinClase(f) ? motivo(f) : ''), onclick: editor ? () => editarDia(variante, n, f) : null }, x ? chip(x) : (sinClase(f) ? h('small', { class: 'muted' }, '—') : falta ? '⚠' : ''));
            }));
        }))))));
  }

  // ---------- vista: un nivel (calendario por meses + unidades) ----------
  function vistaNivel(variante, nivel) {
    const filas = plan.filter((x) => x.variante === variante && x.nivel === nivel);
    const meses = [];
    for (let y = Number(primerDia().slice(0, 4)), m = Number(primerDia().slice(5, 7)) - 1; `${y}-${String(m + 1).padStart(2, '0')}` <= finClases().slice(0, 7); m++) { if (m > 11) { m = 0; y++; } meses.push([y, m]); if (meses.length > 12) break; }
    const hoy = hoyISO();
    const mes = ([y, m]) => {
      const p = `${y}-${String(m + 1).padStart(2, '0')}`; const nDias = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const celdas = []; for (let i = 0; i < dsem(`${p}-01`); i++) celdas.push(h('span', { class: 'ac-tall-v' }));
      for (let dd = 1; dd <= nDias; dd++) {
        const f = `${p}-${String(dd).padStart(2, '0')}`; const x = filas.find((r) => r.fecha === f); const ds = dsem(f);
        const falta = !x && lectivo(f) && variante === 'academia';
        celdas.push(h('div', { class: 'ac-tall-d' + (ds >= 5 ? ' fin' : '') + (f === hoy ? ' hoy' : '') + (sinClase(f) ? ' fiesta' : '') + (falta ? ' falta' : '') + (editor && ds < 5 ? ' clic' : ''),
          title: sinClase(f) ? motivo(f) : (falta ? 'Día de clase sin taller apuntado' : ''), onclick: editor && ds < 5 ? () => editarDia(variante, nivel, f) : null },
          h('span', { class: 'ac-tall-n' }, String(dd)), x ? chip(x) : (sinClase(f) && ds < 5 ? h('small', { class: 'muted ac-tall-fest' }, motivo(f).slice(0, 18)) : null)));
      }
      return h('div', { class: 'card ac-tall-mesn' }, h('h3', {}, `${MESES[m]} ${y}`), h('div', { class: 'ac-tall-sem' }, DSEM.map((x) => h('span', {}, x))), h('div', { class: 'ac-tall-dias' }, celdas));
    };
    // unidades: en orden de aparición, con fechas y talleres
    const unidades = [];
    for (const x of filas) { if (!x.unidad) continue; let u = unidades.find((z) => z.u === x.unidad); if (!u) { u = { u: x.unidad, desde: x.fecha, hasta: x.fecha, t: new Map() }; unidades.push(u); } u.hasta = x.fecha; if (!u.t.has(x.taller)) u.t.set(x.taller, [x.fecha, x.fecha]); else u.t.get(x.taller)[1] = x.fecha; }
    const nMat = (u) => materiales.filter((m) => m.nivel === nivel && m.unidad === u).length;
    const listaU = h('div', { class: 'card ac-tall-unidades' }, h('h3', { class: 'sub-titulo' }, `Unidades de Level ${nivel}`),
      unidades.length ? h('table', { class: 'ac-tall-tabla' }, h('thead', {}, h('tr', {}, h('th', {}, 'Unidad'), h('th', {}, 'Fechas'), h('th', {}, 'Talleres'), h('th', {}, 'Materiales'))),
        h('tbody', {}, unidades.map((u) => h('tr', {}, h('td', {}, h('b', {}, u.u), especial(u.u)), h('td', { class: 'small' }, `${corto(u.desde)} → ${corto(u.hasta)}`),
          h('td', {}, [...u.t.entries()].map(([t, [a, b]]) => h('span', { class: 'ac-tall-chip', style: `--c:${T[t]?.c}`, title: `${T[t]?.n}: ${corto(a)}${a !== b ? ' → ' + corto(b) : ''}` }, T[t]?.corto || t))),
          h('td', {}, variante === 'academia' ? h('button', { class: 'btn small', type: 'button', onclick: () => editarMateriales(nivel, u.u) }, nMat(u.u) ? `Materiales (${nMat(u.u)})` : (editor ? '＋ Materiales' : '—')) : '')))))
        : h('p', { class: 'muted small' }, 'Todavía no hay talleres apuntados para este nivel.'));
    const faltan = []; for (let f = primerDia(); f <= finClases(); f = sumar(f, 1)) if (variante === 'academia' && lectivo(f) && !filas.some((r) => r.fecha === f)) faltan.push(f);
    return h('div', { class: 'ac-tall-nivel' },
      faltan.length ? h('div', { class: 'banner warn small' }, `⚠ ${faltan.length} días de clase sin taller apuntado: ${faltan.slice(0, 12).map(corto).join(', ')}${faltan.length > 12 ? '…' : ''}`) : null,
      h('div', { class: 'ac-tall-cal' }, meses.map(mes)), listaU);
  }

  async function repintar() {
    clear(raiz, cargando());
    try { await cargar(); } catch (ex) { clear(raiz, h('div', { class: 'banner error' }, 'No se ha podido cargar el calendario de talleres: ', ex.message)); return; }
    const opciones = [['todos', 'Todos los niveles'], ...NIVELES.map((n) => [String(n), `Level ${n}`]), ['elvira', 'Elvira (extraescolar)']];
    if (!opciones.some(([k]) => k === vista)) vista = 'todos';
    const seg = h('div', { class: 'segmented', role: 'tablist' }, opciones.map(([k, l]) => h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'aria-selected': String(vista === k), onclick: () => { vista = k; guardarV('talleres.vista', k); repintar(); } }, l)));
    const elvNivel = Number(leerV('talleres.elvira', '1')) || 1;
    const leyenda = h('div', { class: 'ac-leyenda small' }, TALLERES.map(([k, n, c]) => h('span', {}, h('span', { class: 'ac-punto', style: `background:${c}` }), n)), h('span', { class: 'muted' }, '🎃 /H Halloween · 🎄 /C Christmas · ⚠ día de clase sin taller'));
    let cuerpo;
    if (vista === 'todos') cuerpo = vistaTodos('academia');
    else if (vista === 'elvira') cuerpo = h('div', {}, h('div', { class: 'section-actions' }, h('span', { class: 'small muted' }, 'Cada nivel va un día fijo a la escuela y hace el taller y la unidad que toca ese día.'),
      sel(NIVELES.map((n) => [String(n), `Level ${n}`]), String(elvNivel), { onchange: (e) => { guardarV('talleres.elvira', e.target.value); repintar(); } })), vistaNivel('elvira', elvNivel));
    else cuerpo = vistaNivel('academia', Number(vista));
    clear(raiz, h('div', { class: 'section-actions' }, seg, h('button', { class: 'btn small', type: 'button', onclick: listaCompra }, '🛒 Materiales próximas 2 semanas')),
      h('div', { class: 'small muted' }, 'Kids: cada día cada nivel está en un aula distinta y rotan por bloques (lunes–martes / miércoles–viernes); una unidad = los 5 talleres. Un festivo da el taller por hecho. ' + (editor ? 'Clic en un día para cambiar el taller o la unidad.' : '')),
      leyenda, cuerpo);
  }
  await repintar();
  return raiz;
}
