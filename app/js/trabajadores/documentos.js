// TEACHERS · Documentos (como los formularios): primero los grupos en tarjetas (Nóminas, Contratos, Certificados, Documentos personales)
// y dentro de cada grupo sus documentos por año. Las nóminas, en un calendario (un año por fila, un mes por casilla).
// Cada persona ve solo SUS documentos; quien gestiona el portal (permiso «Portal del trabajador» con alcance «todo») elige a la persona,
// sube documentos y puede quitarlos. Los archivos están en OneDrive (od:…) o en el bucket privado; se abren con un enlace temporal.
import { vistaPrevia } from '../visor-factura.js';
import { leerV, guardarV } from '../vista.js';
import * as subcapas from '../subcapas.js';
import { h, clear, cargando, toast, confirmar, fmtFecha } from '../ui.js';
import * as api from './api.js';
import { campo, sel, txt, cabecera, refrescar } from '../academia/kit.js';

const TIPOS = [['nomina', 'Nómina'], ['contrato', 'Contrato'], ['certificado', 'Certificado'], ['otro', 'Otro']];
const GRUPOS = [
  { k: 'nomina', t: 'Nóminas', icono: '💶', sub: 'Por meses, en calendario' },
  { k: 'contrato', t: 'Contratos', icono: '📄', sub: 'Contratos, anexos, altas y cambios' },
  { k: 'certificado', t: 'Certificados', icono: '🎓', sub: 'Delitos sexuales, diplomas…' },
  { k: 'otro', t: 'Documentos personales', icono: '🪪', sub: 'DNI, justificantes y otros' },
];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
// «mar» no se usa como abreviatura: es también un nombre (Mar Moreno, Mar Franco)
const ABREV = { ene: 1, feb: 2, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, set: 9, oct: 10, nov: 11, dic: 12 };
const sinTildes = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// año y mes de un documento, leídos del título o del periodo: «… - 03 Noviembre - 2026», «Contrato 08092025», «05-12-25»,
// «Nomina Octubre 24», «NÓMINA ABRIL MAR» + curso «2023-24»… Si no hay nada, el año en que se subió.
export function fechaDoc(d) {
  const t = sinTildes(`${d.titulo || ''} ${d.nombre_archivo || ''}`); const per = sinTildes(d.periodo || '');
  const ok = (a, m) => (a >= 2015 && a <= 2040 && (!m || (m >= 1 && m <= 12)));
  let m = t.match(/(?<!\d)(\d{2})[-_.\s]?(\d{2})[-_.\s]?(20\d{2})(?!\d)/); // 08092025 · 05-12-2025
  if (m && ok(+m[3], +m[2]) && +m[1] <= 31) return { anio: +m[3], mes: +m[2] };
  m = t.match(/(?<!\d)(\d{2})-(\d{2})-(\d{2})(?!\d)/); // 05-12-25
  if (m && +m[1] <= 31 && ok(2000 + +m[3], +m[2])) return { anio: 2000 + +m[3], mes: +m[2] };
  const txtMes = `${t} ${per}`;
  let mes = null;
  for (let i = 0; i < 12 && !mes; i++) if (new RegExp(`\\b${MESES[i]}\\b`).test(txtMes)) mes = i + 1;
  if (!mes) for (const [k, v] of Object.entries(ABREV)) if (new RegExp(`\\b${k}\\b`).test(t)) { mes = v; break; }
  let anio = null;
  m = txtMes.match(/\b(20\d{2})\b(?!-\d)/); if (m && !/\d{4}-\d{2}/.test(m[0])) anio = +m[1];
  const curso = `${per} ${t}`.match(/\b(20\d{2})-(\d{2})\b/);
  if (!anio && mes) { m = t.match(new RegExp(`(?:${MESES.join('|')}|${Object.keys(ABREV).join('|')})\\s+(\\d{2})\\b`)); if (m) anio = 2000 + +m[1]; }
  if (!anio && curso) anio = mes ? (mes >= 9 ? +curso[1] : +curso[1] + 1) : +curso[1];
  if (!anio && /\b20\d{2}\b/.test(per)) anio = +per.match(/\b(20\d{2})\b/)[1];
  if (!anio) anio = Number((d.created_at || '').slice(0, 4)) || null;
  return { anio, mes };
}

export async function abrir(ruta, titulo = 'Documento') {
  try { // visor de la app; los de OneDrive salen por su enlace temporal
    const { verDocumento } = await import('../visor-factura.js');
    await verDocumento(String(ruta).startsWith('od:') ? { url: () => api.urlPortal(ruta) } : { bucket: 'trabajadores', ruta }, titulo);
  } catch (ex) { toast('No se ha podido abrir: ' + ex.message, 'error'); }
}

export async function renderDocumentos(view, ctx) {
  clear(view, cargando());
  const yo = ctx.state.perfil;
  const veTodos = ctx.ve('ac_portal');
  const gestiona = veTodos && ctx.edita('ac_portal');
  const [docs, equipo] = await Promise.all([api.portalDocs(), veTodos ? api.usuarios().catch(() => []) : Promise.resolve([])]);
  const personas = veTodos ? equipo.filter((u) => u.activo !== false).sort((a, b) => (a.nombre || a.email || '').localeCompare(b.nombre || b.email || '', 'es')) : [yo];
  if (!personas.some((u) => u.id === yo.id)) personas.unshift(yo);
  const nombreDe = new Map(personas.map((u) => [u.id, u.nombre || u.email || '—']));
  let quien = leerV('trab.documentos.persona', yo.id); if (!personas.some((u) => u.id === quien)) quien = yo.id;
  let grupo = leerV('trab.documentos.grupo', ''); if (grupo && !GRUPOS.some((g) => g.k === grupo)) grupo = '';
  const cont = h('div', { class: 'tr-docs' });
  const aGrupos = () => { grupo = ''; pintar(); };
  subcapas.alOrigen(aGrupos); // pinchar otra vez «Documentos»: a los grupos

  const quitar = (d) => h('button', { class: 'tr-doc-quitar', type: 'button', title: 'Quitar del portal', 'aria-label': `Quitar ${d.titulo}`, onclick: async (e) => {
    e.stopPropagation();
    if (!await confirmar({ titulo: 'Quitar documento', texto: `Se quitará «${d.titulo}» del portal de ${nombreDe.get(d.profile_id) || 'esta persona'}. El archivo de OneDrive no se borra.`, ok: 'Quitar', peligro: true })) return;
    try { await api.delDocumento(d); toast('Documento quitado'); refrescar(); } catch (ex) { toast(ex.message, 'error'); }
  } }, '✕');
  const tarjetaDoc = (d) => { const f = fechaDoc(d);
    return h('div', { class: 'fm-card tr-doc', role: 'button', tabindex: '0', title: 'Abrir', onclick: () => abrir(d.ruta, d.titulo), onkeydown: (e) => { if (e.key === 'Enter') abrir(d.ruta, d.titulo); } },
      h('div', { class: 'fm-card-top' }, h('span', { class: 'fm-fam' }, f.mes ? `${MESES[f.mes - 1]} ${f.anio}` : (d.periodo || String(f.anio || ''))), gestiona ? quitar(d) : null),
      h('strong', { class: 'fm-tit' }, d.titulo), h('span', { class: 'small muted' }, /^od:/.test(d.ruta) ? 'OneDrive' : `Subido el ${fmtFecha((d.created_at || '').slice(0, 10))}`)); };
  // agrupados por año (el más reciente arriba)
  const porAnio = (lista) => {
    const m = new Map(); for (const d of lista) { const a = fechaDoc(d).anio || 'Sin año'; if (!m.has(a)) m.set(a, []); m.get(a).push(d); }
    return [...m.entries()].sort((a, b) => String(b[0]).localeCompare(String(a[0]))).map(([a, l]) => h('section', { class: 'tr-anio' }, h('h4', {}, `${a}`, h('span', { class: 'muted small' }, ` · ${l.length}`)),
      h('div', { class: 'fm-rejilla' }, l.sort((x, y) => { const fx = fechaDoc(x), fy = fechaDoc(y); return (fy.mes || 0) - (fx.mes || 0) || x.titulo.localeCompare(y.titulo, 'es'); }).map(tarjetaDoc))));
  };
  // nóminas: calendario, un año por fila y un mes por casilla (verde si hay nómina; si hay varias, se elige)
  const calendario = (lista) => {
    const conMes = lista.filter((d) => fechaDoc(d).mes); const sinMes = lista.filter((d) => !fechaDoc(d).mes);
    const anios = [...new Set(conMes.map((d) => fechaDoc(d).anio))].sort((a, b) => b - a);
    const casilla = (a, m) => {
      const l = conMes.filter((d) => { const f = fechaDoc(d); return f.anio === a && f.mes === m; });
      if (!l.length) return h('div', { class: 'tr-cal-c vacia', title: `${MESES[m - 1]} ${a}: sin nómina` }, MES_CORTO[m - 1]);
      if (l.length === 1) return h('button', { class: 'tr-cal-c ok', type: 'button', title: `Abrir ${l[0].titulo}`, onclick: () => abrir(l[0].ruta, l[0].titulo) }, MES_CORTO[m - 1]);
      const menu = h('div', { class: 'tr-cal-menu', hidden: true }, l.map((d) => h('button', { type: 'button', class: 'link-btn', onclick: (e) => { e.stopPropagation(); abrir(d.ruta, d.titulo); } }, d.titulo)));
      return h('div', { class: 'tr-cal-c ok varias', tabindex: '0', role: 'button', title: `${l.length} documentos en ${MESES[m - 1]} ${a}`, onclick: () => { menu.hidden = !menu.hidden; } }, MES_CORTO[m - 1], h('span', { class: 'tr-cal-n' }, String(l.length)), menu);
    };
    return [anios.length ? h('div', { class: 'tr-cal' }, anios.map((a) => h('div', { class: 'tr-cal-fila' }, h('strong', { class: 'tr-cal-anio' }, String(a)),
      h('div', { class: 'tr-cal-meses' }, Array.from({ length: 12 }, (_, i) => casilla(a, i + 1)))))) : null,
      h('p', { class: 'small muted' }, 'Pulsa un mes en verde para abrir la nómina. Si hay un número, ese mes tiene varios documentos (liquidación, extra…): pulsa y elige.'),
      sinMes.length ? [h('h4', { class: 'tr-otros' }, 'Liquidaciones y otros documentos de nómina'), ...porAnio(sinMes)] : null,
      gestiona ? h('details', { class: 'tr-lista-nom' }, h('summary', {}, 'Ver como lista (para quitar alguna)'), ...porAnio(lista)) : null];
  };

  const subir = () => {
    const F = { quien: sel(personas.map((u) => [u.id, u.nombre || u.email]), quien), tipo: sel(TIPOS, grupo || 'nomina'), titulo: txt('', { placeholder: 'Nómina de noviembre 2026' }), periodo: txt('', { placeholder: 'Noviembre - 2026' }),
      archivo: vistaPrevia(h('input', { type: 'file', accept: 'application/pdf,image/*', 'aria-label': 'Archivo' })) };
    const b = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      const f = F.archivo.files[0];
      if (!F.quien.value || !F.titulo.value.trim() || !f) { toast('Elige persona, escribe un título y selecciona el archivo.', 'error'); return; }
      if (f.size > 20 * 1024 * 1024) { toast('El archivo pasa de 20 MB.', 'error'); return; }
      b.disabled = true; let ruta = null;
      try {
        ruta = await api.subirPortal(F.quien.value, f);
        await api.insDocumento({ profile_id: F.quien.value, tipo: F.tipo.value, titulo: F.titulo.value.trim(), periodo: F.periodo.value.trim() || null, ruta, nombre_archivo: f.name });
        toast('Documento subido'); refrescar();
      } catch (ex) { if (ruta) api.quitarArchivoPortal(ruta); toast('No se ha subido: ' + ex.message, 'error'); b.disabled = false; }
    } }, 'Subir documento');
    return h('details', { class: 'card tr-subir' }, h('summary', {}, '＋ Subir un documento'),
      h('div', { class: 'form-section' }, campo('Persona', F.quien), campo('Grupo', F.tipo), campo('Título', F.titulo), campo('Mes y año (para el calendario de nóminas)', F.periodo), campo('Archivo (PDF o imagen)', F.archivo, { full: true }), h('div', { class: 'full' }, b)));
  };

  function pintar() {
    guardarV('trab.documentos.persona', quien); guardarV('trab.documentos.grupo', grupo);
    const mios = docs.filter((d) => d.profile_id === quien);
    const selP = veTodos ? sel(personas.map((u) => [u.id, u.nombre || u.email]), quien, { 'aria-label': 'Persona', onchange: (e) => { quien = e.target.value; pintar(); } }) : null;
    const nombre = quien === yo.id ? 'Mis documentos' : `Documentos de ${nombreDe.get(quien)}`;
    if (!grupo) {
      const tarjeta = (g) => { const l = mios.filter((d) => d.tipo === g.k); const fs = l.map(fechaDoc).filter((f) => f.anio);
        const ult = g.k === 'nomina' ? l.filter((d) => fechaDoc(d).mes).sort((a, b) => { const fa = fechaDoc(a), fb = fechaDoc(b); return fb.anio - fa.anio || fb.mes - fa.mes; })[0] : null;
        const anios = [...new Set(fs.map((f) => f.anio))].sort();
        return h('button', { class: 'fm-card tr-grupo', type: 'button', disabled: !l.length && !gestiona, onclick: () => { grupo = g.k; subcapas.entrar(aGrupos); pintar(); } },
          h('div', { class: 'fm-card-top' }, h('span', { class: 'tr-grupo-ic' }, g.icono), h('span', { class: 'pill' + (l.length ? ' ok' : ' off') }, `${l.length} ${l.length === 1 ? 'documento' : 'documentos'}`)),
          h('strong', { class: 'fm-tit' }, g.t), h('span', { class: 'small muted' }, g.sub),
          h('div', { class: 'fm-badges' }, anios.length ? h('span', { class: 'fm-b' }, anios.length > 1 ? `${anios[0]}–${anios[anios.length - 1]}` : String(anios[0])) : null,
            ult ? h('span', { class: 'fm-b', title: 'Última nómina' }, `Última: ${MESES[fechaDoc(ult).mes - 1]} ${fechaDoc(ult).anio}`) : null)); };
      clear(cont, h('div', { class: 'tr-docs-barra' }, h('h3', { class: 'sub-titulo' }, nombre), selP),
        h('div', { class: 'fm-rejilla tr-grupos' }, GRUPOS.map(tarjeta)),
        mios.length ? null : h('p', { class: 'muted' }, quien === yo.id ? 'Todavía no tienes documentos en tu portal.' : 'Esta persona no tiene documentos todavía.'));
      return;
    }
    const g = GRUPOS.find((x) => x.k === grupo); const l = mios.filter((d) => d.tipo === grupo);
    clear(cont, h('div', { class: 'tr-docs-barra' }, h('button', { class: 'btn small ghost', type: 'button', onclick: () => subcapas.atras(aGrupos) }, '← Grupos'),
      h('h3', { class: 'sub-titulo' }, `${g.icono} ${g.t}`, h('span', { class: 'muted small' }, ` · ${nombre.replace(/^Documentos de /, '')} · ${l.length}`)), selP),
      l.length ? (grupo === 'nomina' ? calendario(l) : porAnio(l)) : h('p', { class: 'muted' }, 'No hay documentos en este grupo.'));
  }
  const btnRefrescar = gestiona ? h('button', { class: 'btn small', type: 'button', title: 'Volver a mirar en las carpetas de OneDrive de cada persona por documentos nuevos o actualizados', onclick: async () => {
    btnRefrescar.disabled = true; btnRefrescar.textContent = '🔄 Leyendo carpetas…';
    try { await refrescarCarpetas(docs, personas); } catch (ex) { toast(ex.message, 'error'); } finally { btnRefrescar.disabled = false; btnRefrescar.textContent = '🔄 Refrescar carpetas'; }
  } }, '🔄 Refrescar carpetas') : null;
  clear(view, cabecera('Documentos', veTodos ? 'Nóminas, contratos, certificados y documentos personales de cada persona.' : `Hola, ${yo.nombre || yo.email}. Aquí tienes tus nóminas, contratos y certificados; solo los ves tú.`, btnRefrescar),
    cont, gestiona ? subir() : null);
  pintar();
}

// ---- 🔄 Refrescar carpetas: lee la carpeta de OneDrive de cada persona (Contratos, Nominas/<curso>, Documentos personales…) y enlaza
// los archivos que aún no están en la app. No borra nada (hay documentos enlazados desde otras carpetas, p. ej. la de la gestoría).
const tipoDeArchivo = (a) => { const t = sinTildes(`${a.ruta} ${a.nombre}`); if (/nomin/.test(t)) return 'nomina'; if (/certific|diploma|delito/.test(t)) return 'certificado'; if (/contrat|anexo|alta ss|\balta\b|baja|cambio/.test(t)) return 'contrato'; return 'otro'; };
const cursoDeRuta = (r) => { const m = String(r || '').match(/(20\d{2})\D(\d{2})(?!\d)/); return m ? `${m[1]}-${m[2]}` : null; };
async function refrescarCarpetas(docs, personas) {
  const od = await import('../onedrive.js');
  const { personas: carpetas } = await od.listarDocsTrabajadores();
  const porRuta = new Map(docs.filter((d) => String(d.ruta).startsWith('od:')).map((d) => [d.ruta, d]));
  const norm = (s) => sinTildes(s).split(/[^a-z0-9ñ]+/).filter(Boolean);
  const nuevos = []; const cambiados = []; const sinPersona = [];
  for (const c of carpetas) {
    // de quién es la carpeta: por los documentos que ya están enlazados desde ella; si no hay, por el nombre de la carpeta
    const votos = new Map(); for (const a of c.archivos) { const d = porRuta.get('od:' + a.id); if (d) votos.set(d.profile_id, (votos.get(d.profile_id) || 0) + 1); }
    let pid = [...votos].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!pid) { const pc = norm(c.nombre); const cand = personas.filter((u) => { const pu = norm(u.nombre || u.email); return pc.length && pc.filter((x) => pu.includes(x)).length >= Math.min(2, pc.length); }); if (cand.length === 1) pid = cand[0].id; }
    if (!pid) { sinPersona.push(c.nombre); continue; }
    for (const a of c.archivos) {
      if (/^~\$|\.(tmp|ini|db)$/i.test(a.nombre)) continue;
      const ya = porRuta.get('od:' + a.id);
      if (ya) { if (ya.nombre_archivo !== a.nombre) { await api.updDocumento(ya.id, { nombre_archivo: a.nombre }); cambiados.push(a.nombre); } continue; }
      const tipo = tipoDeArchivo(a);
      nuevos.push({ profile_id: pid, tipo, titulo: a.nombre.replace(/\.[A-Za-z0-9]{2,5}$/, ''), periodo: tipo === 'nomina' ? cursoDeRuta(a.ruta) : null, ruta: 'od:' + a.id, nombre_archivo: a.nombre, _quien: c.nombre });
    }
  }
  for (const n of nuevos) { const { _quien, ...fila } = n; await api.insDocumento(fila); }
  const nombreDe = new Map(personas.map((u) => [u.id, u.nombre || u.email]));
  const total = carpetas.reduce((s, c) => s + c.archivos.length, 0);
  await confirmar({ titulo: 'Carpetas de las trabajadoras leídas', ok: 'Cerrar', texto: h('div', {},
    h('p', {}, `${carpetas.length} carpetas y ${total} archivos leídos. ${nuevos.length ? `${nuevos.length} documentos nuevos enlazados` : 'No había documentos nuevos'}${cambiados.length ? ` · ${cambiados.length} renombrados actualizados` : ''}.`),
    nuevos.length ? h('ul', { class: 'small lista-viejos' }, nuevos.slice(0, 80).map((n) => h('li', {}, `${nombreDe.get(n.profile_id) || n._quien} · ${(TIPOS.find(([k]) => k === n.tipo) || [0, n.tipo])[1]} · ${n.nombre_archivo}`))) : null,
    sinPersona.length ? h('p', { class: 'small' }, `Carpetas sin persona en la app (no se enlazan): ${sinPersona.join(', ')}`) : null,
    h('p', { class: 'muted small' }, 'El tipo (nómina, contrato, certificado, otro) se deduce de la subcarpeta y del nombre del archivo; se puede cambiar quitándolo y subiéndolo de nuevo. No se borra nada.')) });
  if (nuevos.length || cambiados.length) refrescar();
}
