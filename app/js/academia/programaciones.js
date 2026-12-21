// PROGRAMACIONES Y RECURSOS: las carpetas compartidas de las profesoras, tal cual están en OneDrive
// («MEH\1. Gestion Academica\1. Programaciones & recursos»). Los archivos NO se copian a la app (son ~13 GB): se leen en vivo
// a través de la función «onedrive». Todos los que ven el módulo pueden navegar, descargar y SUBIR archivos (se guardan en
// la carpeta de OneDrive que estén viendo; nunca se sobrescribe nada). Nadie modifica ni borra archivos desde la web.
// Quien edita Programaciones puede además crear carpetas. Cada subida queda apuntada en ac_prog_subidas (quién y cuándo).
import { h, clear, toast, confirmar, fmtFecha, normalizar } from '../ui.js';
import { leerV, guardarV } from '../vista.js';
import { supabase } from '../db.js';
import * as od from '../onedrive.js';
import * as api from './api.js';
import { cabecera } from './kit.js';
import * as subcapas from '../subcapas.js';

// carpetas principales: icono y color (por nombre; las que no estén aquí cogen un color de la paleta)
const PRINCIPALES = [
  [/^babies/, '🍼', '#f6c1cf'], [/^kids/, '🧸', '#ffd98a'], [/^teens/, '🎓', '#b9d4f2'], [/^intensivos/, '⚡', '#ffbf94'],
  [/^official/, '📜', '#cdbdf2'], [/^fundays|camps/, '🏕️', '#bfe3b4'], [/^songs/, '🎵', '#f3bde3'], [/^london/, '💂', '#a9d9e2'],
  [/^empresas/, '💼', '#cfd7e0'], [/^cursos speaking|speaking/, '🗣️', '#f5df98'],
];
const PALETA = ['#f6c1cf', '#ffd98a', '#b9d4f2', '#ffbf94', '#cdbdf2', '#bfe3b4', '#f3bde3', '#a9d9e2', '#cfd7e0', '#f5df98'];
export function estiloCarpeta(nombre) {
  const n = normalizar(nombre || '');
  const p = PRINCIPALES.find(([re]) => re.test(n));
  if (p) return { ico: p[1], color: p[2] };
  let x = 0; for (const c of n) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return { ico: '📁', color: PALETA[x % PALETA.length] };
}
// tipo de archivo: icono, color y etiqueta
const TIPOS = [
  [/\.pdf$/i, '📕', '#d64541', 'PDF'], [/\.(pptx?|key|odp)$/i, '📊', '#e67e22', 'Presentación'], [/\.(docx?|pages|odt|rtf|txt)$/i, '📝', '#2e6fd8', 'Documento'],
  [/\.(xlsx?|numbers|ods|csv)$/i, '📗', '#1e9e57', 'Hoja'], [/\.(mp3|wav|m4a|aac|ogg|flac)$/i, '🎵', '#8e44ad', 'Audio'],
  [/\.(mp4|mov|avi|m4v|webm|mkv)$/i, '🎬', '#c0392b', 'Vídeo'], [/\.(png|jpe?g|gif|webp|heic|svg)$/i, '🖼️', '#16a085', 'Imagen'],
  [/\.(zip|rar|7z)$/i, '🗜️', '#7f8c8d', 'Comprimido'],
];
export const tipoArchivo = (nombre) => { const t = TIPOS.find(([re]) => re.test(nombre || '')); return t ? { ico: t[1], color: t[2], etq: t[3] } : { ico: '📄', color: '#6b7280', etq: 'Archivo' }; };
const esAudio = (n) => /\.(mp3|wav|m4a|aac|ogg)$/i.test(n || '');
export const tamano = (b) => { if (b === null || b === undefined) return ''; if (b < 1024) return `${b} B`; if (b < 1048576) return `${Math.round(b / 1024)} KB`; if (b < 1073741824) return `${(b / 1048576).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`; return `${(b / 1073741824).toLocaleString('es-ES', { maximumFractionDigits: 1 })} GB`; };
const orden = (a, b) => (a.carpeta === b.carpeta ? a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' }) : a.carpeta ? -1 : 1);
const fecha = (ts) => (ts ? fmtFecha(String(ts).slice(0, 10)) : '');

// estado del módulo (se mantiene al cambiar de pestaña; la carpeta y el modo de vista se recuerdan)
const S = { migas: null, vista: null, q: '', cache: new Map(), subidas: null, nombres: null };
const migasIni = () => [{ id: '', nombre: 'Inicio' }];

export async function renderProgramaciones(view, ctx) {
  if (!S.migas) { const m = leerV('prog.migas', null); S.migas = Array.isArray(m) && m.length && m[0].id === '' ? m : migasIni(); }
  if (!S.vista) S.vista = leerV('prog.vista', 'cuadricula');
  const editor = ctx.edita('ac_programaciones');
  const actual = () => S.migas[S.migas.length - 1];
  const principal = () => S.migas[1]?.nombre || '';
  const zona = h('div', { class: 'prog-zona' });
  const estadoTxt = h('div', { class: 'prog-estado small muted', 'aria-live': 'polite' });
  const migasEl = h('nav', { class: 'prog-migas', 'aria-label': 'Carpeta actual' });
  const input = h('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { const fs = [...e.target.files]; e.target.value = ''; subir(fs); } });
  const buscador = h('input', { type: 'search', class: 'prog-buscar', placeholder: '🔎 Buscar en esta carpeta…', value: S.q, 'aria-label': 'Buscar archivos' });
  let tBus = null;
  buscador.addEventListener('input', () => { clearTimeout(tBus); tBus = setTimeout(() => { S.q = buscador.value.trim(); pintar(); }, 400); });
  const btnVista = (v, ico, t) => h('button', { type: 'button', class: 'btn small' + (S.vista === v ? ' primary' : ''), title: t, 'aria-label': t, onclick: () => { S.vista = v; guardarV('prog.vista', v); barra(); pintar(); } }, ico);
  const barraEl = h('div', { class: 'prog-barra' });

  const irSin = (migas) => { S.migas = migas; S.q = ''; buscador.value = ''; guardarV('prog.migas', migas); barra(); pintar(); };
  // como un explorador de archivos: cada carpeta abierta es un paso del historial (flecha ← del navegador = carpeta anterior)
  const ir = (migas) => { const antes = S.migas; if (JSON.stringify(antes) !== JSON.stringify(migas)) subcapas.entrar(() => irSin(antes)); irSin(migas); };
  subcapas.alOrigen(() => irSin(migasIni())); // pinchar otra vez «Programaciones»: a la carpeta inicial
  const abrirCarpeta = (it) => ir([...S.migas, { id: it.id, nombre: it.nombre }]);
  async function abrirPorId(id, nombre) {
    estadoTxt.textContent = 'Abriendo carpeta…';
    try { const m = await od.progRuta(id); ir([...migasIni(), ...m]); } catch (ex) { estadoTxt.textContent = ''; toast(ex.message, 'error'); if (nombre) toast(`No se ha podido abrir «${nombre}».`, 'error'); }
  }

  function barra() {
    clear(migasEl, ...S.migas.flatMap((m, i) => {
      const ult = i === S.migas.length - 1;
      const st = i === 1 ? estiloCarpeta(m.nombre) : null;
      const b = h('button', { type: 'button', class: 'prog-miga' + (ult ? ' actual' : ''), 'aria-current': ult ? 'page' : null, style: st ? `--c:${st.color}` : null, onclick: () => { if (!ult) ir(S.migas.slice(0, i + 1)); } },
        i === 0 ? '🏠 Programaciones' : (st ? `${st.ico} ` : '') + m.nombre);
      return i ? [h('span', { class: 'prog-sep', 'aria-hidden': 'true' }, '›'), b] : [b];
    }));
    clear(barraEl, migasEl, h('div', { class: 'prog-herr' }, buscador, btnVista('cuadricula', '▦', 'Ver en cuadrícula'), btnVista('lista', '☰', 'Ver en lista')));
  }

  async function cargar(id, forzar) {
    if (!forzar && S.cache.has(id)) return S.cache.get(id);
    const r = await od.progListar(id);
    const items = (r.items || []).slice().sort(orden);
    S.cache.set(id, items);
    return items;
  }
  async function cargarSubidas(forzar) {
    if (S.subidas && !forzar) return;
    const [{ data }, us] = await Promise.all([
      supabase.from('ac_prog_subidas').select('id, od_id, nombre, carpeta, carpeta_od, tamano, subido_por, created_at').order('created_at', { ascending: false }).limit(300),
      api.usuarios().catch(() => []),
    ]);
    S.subidas = data || [];
    S.nombres = new Map((us || []).map((u) => [u.id, u.nombre || u.email || '']));
  }
  const subidaDe = (id) => (S.subidas || []).find((s) => s.od_id === id);
  const quien = (s) => S.nombres?.get(s.subido_por) || 'alguien';

  async function descargar(it, boton) {
    if (boton) boton.disabled = true;
    try {
      const r = await od.progEnlace(it.id);
      const a = h('a', { href: r.url, target: '_blank', rel: 'noopener', download: r.nombre || it.nombre });
      document.body.append(a); a.click(); a.remove();
    } catch (ex) { toast(ex.message, 'error'); } finally { if (boton) boton.disabled = false; }
  }
  async function escuchar(it, caja) {
    try {
      const r = await od.progEnlace(it.id);
      clear(caja, h('audio', { controls: true, autoplay: true, src: r.url, class: 'prog-audio' }));
    } catch (ex) { toast(ex.message, 'error'); }
  }

  // ---- piezas visuales ----
  const tituloSec = (t, n) => h('h3', { class: 'prog-sec' }, t, n !== undefined ? h('span', { class: 'muted' }, ` · ${n}`) : null);
  const subtexto = (it) => [it.hijos === null || it.hijos === undefined ? '' : it.hijos === 1 ? '1 elemento' : `${it.hijos} elementos`, it.tamano ? tamano(it.tamano) : ''].filter(Boolean).join(' · ');
  function tarjetaCarpeta(it, grande) {
    const st = estiloCarpeta(grande ? it.nombre : principal() || it.nombre);
    return h('button', { type: 'button', class: 'prog-carpeta' + (grande ? ' grande' : ''), style: `--c:${st.color}`, title: it.nombre, onclick: () => abrirCarpeta(it) },
      h('span', { class: 'prog-c-ico', 'aria-hidden': 'true' }, grande ? st.ico : '📁'),
      h('span', { class: 'prog-c-nombre' }, it.nombre),
      h('span', { class: 'prog-c-sub' }, subtexto(it)));
  }
  function marcaSubida(it) {
    const s = subidaDe(it.id);
    return s ? h('span', { class: 'prog-subido', title: `Subido desde la web el ${fecha(s.created_at)}` }, `⬆ ${quien(s)}`) : null;
  }
  function tarjetaArchivo(it) {
    const t = tipoArchivo(it.nombre);
    const audio = h('div', { class: 'prog-a-audio' });
    const bDesc = h('button', { type: 'button', class: 'btn small primary', title: 'Descargar', onclick: (e) => { e.stopPropagation(); descargar(it, bDesc); } }, '⬇ Descargar');
    const vista = h('div', { class: 'prog-a-vista', style: `--t:${t.color}` }, h('span', { class: 'prog-a-ico', 'aria-hidden': 'true' }, t.ico));
    if (it.miniatura) {
      const img = h('img', { src: it.miniatura, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
      img.onerror = () => img.remove();
      vista.append(img);
    }
    return h('div', { class: 'prog-archivo', style: `--t:${t.color}`, 'data-archivo': it.nombre },
      vista,
      h('div', { class: 'prog-a-info' },
        h('div', { class: 'prog-a-nombre', title: it.nombre }, it.nombre),
        h('div', { class: 'prog-a-meta' }, h('span', { class: 'prog-tipo' }, t.etq), [tamano(it.tamano), fecha(it.modificado)].filter(Boolean).join(' · '), marcaSubida(it)),
        it.en !== undefined ? h('div', { class: 'prog-a-en small muted' }, '📁 ', it.en || 'Inicio') : null),
      h('div', { class: 'prog-a-acc' },
        esAudio(it.nombre) ? h('button', { type: 'button', class: 'btn small', title: 'Escuchar', onclick: (e) => { e.stopPropagation(); escuchar(it, audio); } }, '▶') : null,
        bDesc),
      audio);
  }
  function filaLista(it) {
    const t = it.carpeta ? { ico: '📁', etq: 'Carpeta' } : tipoArchivo(it.nombre);
    const abrir = () => (it.carpeta ? (it.en !== undefined ? abrirPorId(it.id, it.nombre) : abrirCarpeta(it)) : null);
    const bDesc = it.carpeta ? null : h('button', { type: 'button', class: 'btn small', title: 'Descargar', 'aria-label': `Descargar ${it.nombre}`, onclick: (e) => { e.stopPropagation(); descargar(it, bDesc); } }, '⬇');
    return h('tr', { class: it.carpeta ? 'prog-fila-c' : '', onclick: abrir },
      h('td', { class: 'prog-l-ico' }, t.ico),
      h('td', {}, h('span', { class: 'prog-l-nombre' }, it.nombre), it.en !== undefined ? h('span', { class: 'small muted' }, `  ·  ${it.en || 'Inicio'}`) : null, it.carpeta ? null : marcaSubida(it)),
      h('td', { class: 'small muted' }, it.carpeta ? subtexto(it) : t.etq),
      h('td', { class: 'small muted num' }, it.carpeta ? '' : tamano(it.tamano)),
      h('td', { class: 'small muted' }, fecha(it.modificado)),
      h('td', {}, bDesc));
  }
  const tablaLista = (items) => h('table', { class: 'prog-lista' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Nombre'), h('th', {}, 'Tipo'), h('th', { class: 'num' }, 'Tamaño'), h('th', {}, 'Modificado'), h('th', {}, ''))), h('tbody', {}, items.map(filaLista)));

  function recientes() {
    const lista = (S.subidas || []).slice(0, 8);
    if (!lista.length) return null;
    return h('div', { class: 'card prog-recientes' }, tituloSec('🆕 Subido recientemente desde la web'),
      h('ul', {}, lista.map((s) => h('li', {},
        h('span', { class: 'prog-r-ico', 'aria-hidden': 'true' }, tipoArchivo(s.nombre).ico),
        h('span', { class: 'prog-r-nombre' }, s.nombre),
        h('span', { class: 'small muted' }, ` · ${quien(s)} · ${fecha(s.created_at)} · `),
        h('button', { type: 'button', class: 'btn-link small', onclick: () => (s.carpeta_od ? abrirPorId(s.carpeta_od, s.carpeta) : ir(migasIni())) }, '📁 ' + (s.carpeta || 'Inicio'))))));
  }

  async function pintar(forzar) {
    const id = actual().id;
    clear(zona, h('div', { class: 'prog-cargando' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' Cargando carpetas de OneDrive…'));
    estadoTxt.textContent = '';
    try {
      if (S.q.length >= 2) {
        const res = (await od.progBuscar(id, S.q)).sort(orden);
        await cargarSubidas().catch(() => {});
        if (id !== actual().id) return;
        const carp = res.filter((x) => x.carpeta), arch = res.filter((x) => !x.carpeta);
        clear(zona, h('div', { class: 'prog-res-tit' }, `${res.length} resultado${res.length === 1 ? '' : 's'} para «${S.q}»`, h('button', { type: 'button', class: 'btn small', onclick: () => { S.q = ''; buscador.value = ''; pintar(); } }, '✕ Quitar búsqueda')),
          !res.length ? h('div', { class: 'card empty' }, 'No hay nada con ese nombre en esta carpeta.') : null,
          carp.length ? [tituloSec('Carpetas', carp.length), h('div', { class: 'prog-rejilla carpetas' }, carp.map((c) => { const b = tarjetaCarpeta(c, false); b.onclick = () => abrirPorId(c.id, c.nombre); b.append(h('span', { class: 'prog-c-sub' }, '📁 ' + (c.en || 'Inicio'))); return b; }))] : null,
          arch.length ? [tituloSec('Archivos', arch.length), S.vista === 'lista' ? tablaLista(arch) : h('div', { class: 'prog-rejilla archivos' }, arch.map(tarjetaArchivo))] : null);
        return;
      }
      const [items] = await Promise.all([cargar(id, forzar), cargarSubidas(forzar).catch(() => {})]);
      if (id !== actual().id) return; // se cambió de carpeta mientras cargaba
      const carp = items.filter((x) => x.carpeta), arch = items.filter((x) => !x.carpeta);
      const raiz = S.migas.length === 1;
      const partes = [];
      if (!items.length) partes.push(h('div', { class: 'card empty prog-vacia' }, '📭 Esta carpeta está vacía.', h('div', { class: 'small muted' }, 'Puedes subir archivos con «⬆ Subir archivos» o arrastrándolos aquí.')));
      if (S.vista === 'lista' && items.length) partes.push(tablaLista(items));
      else {
        if (carp.length) partes.push(raiz ? null : tituloSec('Carpetas', carp.length), h('div', { class: 'prog-rejilla carpetas' + (raiz ? ' principales' : '') }, carp.map((c) => tarjetaCarpeta(c, raiz))));
        if (arch.length) partes.push(tituloSec('Archivos', arch.length), h('div', { class: 'prog-rejilla archivos' }, arch.map(tarjetaArchivo)));
      }
      if (raiz) partes.push(recientes());
      clear(zona, ...partes);
      estadoTxt.textContent = raiz ? '' : `${carp.length} carpeta${carp.length === 1 ? '' : 's'} · ${arch.length} archivo${arch.length === 1 ? '' : 's'}`;
    } catch (ex) {
      if (S.migas.length > 1 && /no está en Programaciones|no es una carpeta|404/i.test(ex.message)) { toast('Esa carpeta ya no existe en OneDrive; vuelvo al inicio.', 'error'); irSin(migasIni()); return; }
      clear(zona, h('div', { class: 'card prog-error' }, h('strong', {}, '⚠ No se puede leer OneDrive. '), ex.message,
        h('div', { class: 'small muted' }, 'Si dice que no está conectado, un administrador tiene que conectarlo en Configuración › OneDrive.'),
        h('button', { type: 'button', class: 'btn small', onclick: () => pintar(true) }, '↻ Reintentar')));
    }
  }

  async function subir(files) {
    files = files.filter((f) => f && f.size !== undefined);
    if (!files.length) return;
    const grandes = files.filter((f) => f.size > 50 * 1024 * 1024);
    if (grandes.length) { toast(`Pasa de 50 MB: ${grandes.map((f) => f.name).join(', ')}. Súbelo directamente a OneDrive.`, 'error'); files = files.filter((f) => !grandes.includes(f)); if (!files.length) return; }
    const donde = S.migas.slice(1).map((m) => m.nombre).join(' › ') || 'Programaciones (inicio)';
    const ok = await confirmar({ titulo: files.length === 1 ? 'Subir archivo' : `Subir ${files.length} archivos`,
      texto: h('div', {}, h('p', {}, 'Se guardará', files.length === 1 ? '' : 'n', ' en la carpeta ', h('strong', {}, donde), ' del OneDrive de la academia:'),
        h('ul', { class: 'prog-conf-lista' }, files.slice(0, 12).map((f) => h('li', {}, `${tipoArchivo(f.name).ico} ${f.name} (${tamano(f.size)})`)), files.length > 12 ? h('li', {}, `… y ${files.length - 12} más`) : null),
        h('p', { class: 'muted' }, 'No se sobrescribe nada: si ya hay un archivo con el mismo nombre, se guarda con otro nombre.')),
      ok: '⬆ Subir' });
    if (!ok) return;
    const id = actual().id; let hechos = 0; const errores = [];
    for (const [i, f] of files.entries()) {
      estadoTxt.textContent = `Subiendo ${i + 1} de ${files.length}: ${f.name}…`;
      try { await od.progSubir(id, f); hechos++; } catch (ex) { errores.push(`${f.name}: ${ex.message}`); }
    }
    estadoTxt.textContent = '';
    if (hechos) toast(`${hechos} archivo${hechos === 1 ? '' : 's'} subido${hechos === 1 ? '' : 's'} a OneDrive.`);
    if (errores.length) toast(errores.join(' · '), 'error');
    S.cache.delete(id); S.subidas = null;
    pintar();
  }
  async function nuevaCarpeta() {
    const nombre = (prompt('Nombre de la carpeta nueva:') || '').trim();
    if (!nombre) return;
    const donde = S.migas.slice(1).map((m) => m.nombre).join(' › ') || 'Programaciones (inicio)';
    if (!await confirmar({ titulo: 'Crear carpeta', texto: `Se creará «${nombre}» dentro de ${donde}, en OneDrive.`, ok: 'Crear' })) return;
    try { await od.progCarpeta(actual().id, nombre); toast('Carpeta creada.'); S.cache.delete(actual().id); pintar(); } catch (ex) { toast(ex.message, 'error'); }
  }

  // arrastrar archivos desde el ordenador (siempre se confirma antes de subir)
  zona.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); zona.classList.add('soltar'); } });
  zona.addEventListener('dragleave', (e) => { if (e.target === zona) zona.classList.remove('soltar'); });
  zona.addEventListener('drop', (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); zona.classList.remove('soltar'); subir([...e.dataTransfer.files]); });

  barra();
  clear(view,
    cabecera('📚 Programaciones y recursos', 'Las carpetas compartidas de OneDrive: abrir, descargar y subir archivos',
      h('button', { type: 'button', class: 'btn primary', onclick: () => input.click() }, '⬆ Subir archivos'),
      editor ? h('button', { type: 'button', class: 'btn', onclick: nuevaCarpeta }, '＋ Carpeta') : null,
      h('button', { type: 'button', class: 'btn', title: 'Volver a leer de OneDrive', onclick: () => pintar(true) }, '↻'),
      input),
    barraEl, estadoTxt, zona);
  pintar();
}
