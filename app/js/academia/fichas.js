// Fichas rellenables de los protocolos: se dibujan a partir de la definición de texto (fichas-dsl.js), se guardan en ac_fichas,
// se firman (profesora con su firma guardada; familia en papel → «pendiente de escanear») y se imprimen.
import { h, clear, cargando, toast, confirmar, fmtFecha, hoyISO, normalizar } from '../ui.js';
import * as api from './api.js';
import { campo, txt, area, sel, drawer, cabecera, pill, guardarBoton, refrescar, buscadorAlumno, nombreAlumno, tabla } from './kit.js';
import { parsearFicha, pideFirmaFamilia, ROLES_FIRMA } from './fichas-dsl.js';
import { firmaURL, subirFirma } from '../alumnos/api.js';
import { prepararFirma } from '../alumnos/business-firma.js';
import { verDocumento, vistaPrevia } from '../visor-factura.js';

export const ESTADOS = [['borrador', 'Borrador'], ['enviada', 'Enviada'], ['revisada', 'Revisada'], ['cerrada', 'Cerrada']];
export const FIRMA_FAMILIA = { no_requiere: '', pendiente_imprimir: 'Pendiente de imprimir y firmar', pendiente_escanear: 'Pendiente de escanear la hoja firmada', firmada: 'Hoja firmada subida' };
export const MODULOS = { tutorias: ['Tutorías', '#/ac_tutorias'], seguimiento: ['Seguimiento', '#/ac_seguimiento'], alumnos: ['Alumnos', '#/ac_alumnos'], notas: ['Alumnos › Notas', '#/al_notas'], informes: ['Alumnos › Informes', '#/al_informes'],
  trabajadores: ['Teachers', '#/tr_portal'], talleres: ['Talleres', '#/ac_tareas'], agenda: ['Agenda', '#/ac_tareas'], alergias: ['Alergias', '#/ac_alumnos'], autorizaciones: ['Autorizaciones', '#/ac_recogidas'], studyclub: ['Study Club', '#/al_studyclub'], cambio_curso: ['Cambio de curso', '#/ac_cambio_curso'] };

// ---------- dibujo de la ficha (editable o solo lectura) ----------
// Devuelve { el, leer() }: leer() da los datos tal como están ahora.
export function dibujarFicha(def, datos0, { editable = true, alumnos = [], profes = [] } = {}) {
  const datos = JSON.parse(JSON.stringify(datos0 || {}));
  const lectores = [];
  const raiz = h('div', { class: 'fi-ficha' + (editable ? '' : ' fi-solo') });
  const celda = (it, valor, poner, { compacto = false } = {}) => {
    let el;
    if (!editable) {
      const v = Array.isArray(valor) ? valor.join(', ') : (it.tipo === 'fecha' && valor ? fmtFecha(valor) : valor);
      return h('span', { class: 'fi-valor' }, v || h('span', { class: 'muted' }, '—'));
    }
    switch (it.tipo) {
      case 'area': el = area(valor, { rows: compacto ? 2 : 3 }); el.oninput = () => poner(el.value); break;
      case 'fecha': el = h('input', { type: 'date', value: valor || '' }); el.onchange = () => poner(el.value); break;
      case 'hora': el = h('input', { type: 'time', value: valor || '' }); el.onchange = () => poner(el.value); break;
      case 'numero': el = h('input', { type: 'text', inputmode: 'decimal', value: valor ?? '' }); el.oninput = () => poner(el.value); break;
      case 'opcion': el = sel(it.opciones, valor || '', { vacio: '—' }); el.onchange = () => poner(el.value); break;
      case 'profesora': el = sel(profes.map((p) => p.nombre), valor || '', { vacio: '—' }); el.onchange = () => poner(el.value); break;
      case 'alumno': { el = buscadorAlumno(alumnos, { valorId: undefined }); if (valor) el.input.value = valor; el.input.onchange = () => { const a = el.getAlumno(); poner(a ? nombreAlumno(a) : el.input.value.trim()); }; break; }
      case 'casillas': {
        const marcadas = new Set(Array.isArray(valor) ? valor : []);
        el = h('div', { class: 'fi-casillas' }, it.opciones.map((o) => { const c = h('input', { type: 'checkbox', checked: marcadas.has(o) }); c.onchange = () => { c.checked ? marcadas.add(o) : marcadas.delete(o); poner(it.opciones.filter((x) => marcadas.has(x))); }; return h('label', { class: 'fi-op' }, c, ' ', o); }));
        break;
      }
      default: el = txt(valor || ''); el.oninput = () => poner(el.value);
    }
    return el;
  };
  for (const s of def.secciones) {
    const caja = h('div', { class: 'fi-seccion' }, s.titulo ? h('h4', {}, s.titulo) : null);
    for (const it of s.items) {
      if (it.tipo === 'nota') { caja.append(h('p', { class: 'fi-nota small muted' }, it.texto)); continue; }
      if (it.tipo === 'criterios') {
        const val = datos[it.k] || (datos[it.k] = {});
        const filas = it.items.map((x) => {
          const v = val[x.k] || (val[x.k] = { v: '', n: '' });
          const opts = h('span', { class: 'fi-escala' }, it.escala.map((e) => {
            if (!editable) return v.v === e ? h('strong', { class: 'fi-sel' }, e) : h('span', { class: 'muted' }, e);
            const r = h('input', { type: 'radio', name: `fi-${it.k}-${x.k}`, checked: v.v === e }); r.onchange = () => { v.v = e; };
            r.onclick = () => { if (v.v === e && r.checked && r._ya) { r.checked = false; v.v = ''; r._ya = false; } else { r._ya = true; } };
            return h('label', { class: 'fi-op' }, r, ' ', e);
          }));
          return h('tr', {}, h('td', {}, x.texto), h('td', { class: 'fi-esc' }, opts), h('td', {}, celda({ tipo: 'texto' }, v.n, (n) => { v.n = n; })));
        });
        caja.append(h('div', { class: 'fi-campo' }, h('label', { class: 'fi-et' }, it.etiqueta), h('div', { class: 'table-wrap' }, h('table', { class: 'data ac-compacta fi-tabla' }, h('thead', {}, h('tr', {}, h('th', {}, 'Indicador'), h('th', {}, `Valoración (${it.escala.join(' · ')})`), h('th', {}, 'Evidencia / notas'))), h('tbody', {}, filas)))));
        lectores.push(() => { datos[it.k] = val; });
        continue;
      }
      if (it.tipo === 'tabla') {
        let filas = Array.isArray(datos[it.k]) && datos[it.k].length ? datos[it.k] : Array.from({ length: it.filas }, () => ({}));
        datos[it.k] = filas;
        const cuerpo = h('tbody');
        const pintar = () => {
          clear(cuerpo, filas.map((f, i) => h('tr', {}, it.cols.map((c) => h('td', {}, celda(c, f[c.k], (v) => { f[c.k] = v; }, { compacto: true }))),
            editable ? h('td', {}, h('button', { class: 'btn ghost small', type: 'button', title: 'Quitar fila', onclick: () => { filas.splice(i, 1); datos[it.k] = filas; pintar(); } }, '✕')) : null)));
        };
        pintar();
        caja.append(h('div', { class: 'fi-campo' }, h('label', { class: 'fi-et' }, it.etiqueta),
          h('div', { class: 'table-wrap' }, h('table', { class: 'data ac-compacta fi-tabla' }, h('thead', {}, h('tr', {}, it.cols.map((c) => h('th', {}, c.etiqueta)), editable ? h('th', {}) : null)), cuerpo)),
          editable ? h('button', { class: 'btn small', type: 'button', onclick: () => { filas.push({}); pintar(); } }, '+ Añadir fila') : null));
        lectores.push(() => { datos[it.k] = filas; });
        continue;
      }
      const poner = (v) => { datos[it.k] = v; };
      caja.append(h('div', { class: 'fi-campo' + (['area', 'casillas'].includes(it.tipo) ? ' fi-ancho' : '') }, h('label', { class: 'fi-et' }, it.etiqueta), celda(it, datos[it.k], poner)));
    }
    raiz.append(caja);
  }
  return { el: raiz, leer: () => { lectores.forEach((f) => f()); return JSON.parse(JSON.stringify(datos)); } };
}

// ---------- imprimir ----------
export async function imprimirFicha(doc, reg, def, { alumnos, profes }) {
  const { el } = dibujarFicha(def, reg.datos, { editable: false, alumnos, profes });
  const firmasEl = h('div', { class: 'fi-firmas' });
  for (const f of def.firmas) {
    const hecha = (reg.firmas || []).find((x) => x.k === f.k);
    let img = null;
    if (hecha && f.rol !== 'familia') { try { const u = hecha.firma_id ? await firmaURL(hecha.firma_id) : null; if (u) img = h('img', { src: u, alt: 'Firma', style: 'max-height:60px' }); } catch { /* sin imagen */ } }
    firmasEl.append(h('div', { class: 'fi-firma' }, h('div', { class: 'fi-firma-caja' }, img || null), h('div', { class: 'small' }, f.etiqueta, hecha ? ` · ${hecha.nombre} · ${fmtFecha(hecha.fecha)}` : f.rol === 'familia' ? ' (firma en papel)' : ' · fecha: ____ / ____ / ______')));
  }
  const caja = h('div', { id: 'ficha-impresion' }, h('div', { class: 'fi-cab' }, h('strong', {}, 'MY ENGLISH HOUSE · MONTCADA'), h('div', {}, doc.titulo), reg.titulo ? h('div', { class: 'small' }, reg.titulo) : null), el, def.firmas.length ? firmasEl : null);
  document.body.append(caja); document.body.classList.add('imprimir-ficha');
  const limpiar = () => { document.body.classList.remove('imprimir-ficha'); caja.remove(); window.removeEventListener('afterprint', limpiar); };
  window.addEventListener('afterprint', limpiar);
  setTimeout(() => { window.print(); setTimeout(limpiar, 500); }, 50);
}

// ---------- cajón para rellenar una ficha ----------
export async function abrirFicha({ doc, reg, ctx, vinculos = {}, recargar = () => {}, alumnos, profes, docs }) {
  alumnos = alumnos || await api.alumnos(); profes = profes || await api.profesoras();
  const def = parsearFicha(doc.ficha);
  const yo = ctx.state.perfil || {}; const miProf = ctx.miProfesora(profes); const miFirmaId = miProf?.id || null; const rolYo = ctx.rol?.() || yo.rol;
  const editor = ctx.edita('ac_fichas') || ctx.edita('ac_documentos');
  let r = reg ? { ...reg } : { documento_id: doc.id, titulo: '', datos: {}, estado: 'borrador', firmas: [], firma_familia: 'no_requiere', ...vinculos };
  const d = drawer({ titulo: doc.titulo, ancho: 860 });
  const F = dibujarFicha(def, r.datos, { editable: editor && r.estado !== 'cerrada', alumnos, profes });
  const tit = txt(r.titulo, { placeholder: 'Título para localizarla (p. ej. nombre del alumno y fecha)' });
  const estadoSel = sel(ESTADOS, r.estado);
  const pintarFirmas = h('div', { class: 'fi-bloque-firmas' });
  const aviso = h('div', { class: 'small muted' });

  async function guardar(extra = {}, { silencioso = false } = {}) {
    const datos = F.leer();
    const primerAlumno = def.secciones.flatMap((s) => s.items).find((i) => i.tipo === 'alumno');
    const nombreAl = primerAlumno ? datos[primerAlumno.k] : null;
    const al = nombreAl ? alumnos.find((a) => normalizar(nombreAlumno(a)) === normalizar(nombreAl)) : null;
    const primerProfe = def.secciones.flatMap((s) => s.items).find((i) => i.tipo === 'profesora');
    const pr = primerProfe ? profes.find((p) => p.nombre === datos[primerProfe.k]) : null;
    const fila = { documento_id: doc.id, titulo: tit.value.trim() || nombreAl || doc.titulo, datos, estado: estadoSel.value, firmas: r.firmas, firma_familia: r.firma_familia, firmado_ruta: r.firmado_ruta || null,
      alumno_id: al?.id || r.alumno_id || null, profile_id: pr?.profile_id || r.profile_id || null, tutoria_id: r.tutoria_id || null, seguimiento_id: r.seguimiento_id || null, ...extra };
    if (pideFirmaFamilia(def) && fila.estado !== 'borrador' && fila.firma_familia === 'no_requiere') fila.firma_familia = 'pendiente_imprimir';
    if (r.id) { await api.upd('ac_fichas', r.id, fila); r = { ...r, ...fila }; }
    else { const nueva = await api.ins('ac_fichas', fila); r = { ...r, ...nueva }; }
    if (!silencioso) toast('Ficha guardada');
    recargar();
  }

  async function firmar(f) {
    let url = null; try { url = miFirmaId ? await firmaURL(miFirmaId) : null; } catch { /* sin firma */ }
    if (!miFirmaId) { toast('Tu usuario no está enlazado a una profesora: pide a dirección que lo enlace para poder firmar.', 'error'); return; }
    if (!url) {
      const inp = h('input', { type: 'file', accept: 'image/png' });
      const ok = await new Promise((res) => { inp.onchange = () => res(inp.files[0] || null); inp.click(); setTimeout(() => res(null), 120000); });
      if (!ok) { toast('Para firmar hace falta tu firma en PNG (fondo transparente o blanco).', 'error'); return; }
      await subirFirma(await prepararFirma(ok), miFirmaId); toast('Tu firma se ha guardado: la podrás usar en todas las fichas.');
    }
    if (!(await confirmar({ titulo: 'Firmar con tu firma guardada', texto: `${f.etiqueta}: firmas como ${yo.nombre || 'tú'} el ${fmtFecha(hoyISO())}.`, ok: 'Firmar' }))) return;
    r.firmas = [...(r.firmas || []).filter((x) => x.k !== f.k), { k: f.k, rol: f.rol, nombre: yo.nombre || '', profile_id: yo.id, firma_id: miFirmaId, fecha: hoyISO() }];
    await guardar({}, { silencioso: true }); pintar();
  }
  const puedeFirmar = (f) => f.rol === 'profesora' ? !!rolYo : ['coordinacion', 'direccion'].includes(f.rol) ? ['coordinacion', 'direccion', 'admin'].includes(rolYo) : false;

  function pintar() {
    const filas = def.firmas.map((f) => {
      const hecha = (r.firmas || []).find((x) => x.k === f.k);
      if (f.rol === 'familia') return h('div', { class: 'fi-firma-fila' }, h('strong', {}, f.etiqueta), ' ',
        r.firma_familia === 'firmada' ? [pill('Firmada', 'ok'), ' ', r.firmado_ruta ? h('button', { class: 'btn small', type: 'button', onclick: () => verDocumento({ bucket: 'academia-fichas', ruta: r.firmado_ruta }, `${doc.titulo} (firmada)`) }, '👁 Ver hoja firmada') : null]
          : r.firma_familia === 'no_requiere' ? h('span', { class: 'small muted' }, 'Se activará al enviar la ficha: se imprime, la firman y se escanea.')
          : [pill(FIRMA_FAMILIA[r.firma_familia], 'warn'), ' ', h('button', { class: 'btn small', type: 'button', onclick: async () => { await imprimirFicha(doc, { ...r, datos: F.leer() }, def, { alumnos, profes }); if (r.firma_familia === 'pendiente_imprimir') { await guardar({ firma_familia: 'pendiente_escanear' }, { silencioso: true }); pintar(); } } }, '🖨 Imprimir para firmar')]);
      return h('div', { class: 'fi-firma-fila' }, h('strong', {}, f.etiqueta), ` (${ROLES_FIRMA[f.rol]}) `, hecha ? [pill(`Firmada · ${hecha.nombre} · ${fmtFecha(hecha.fecha)}`, 'ok'), editor ? h('button', { class: 'btn ghost small', type: 'button', onclick: async () => { r.firmas = r.firmas.filter((x) => x.k !== f.k); await guardar({}, { silencioso: true }); pintar(); } }, 'Quitar firma') : null]
        : puedeFirmar(f) && editor ? h('button', { class: 'btn small', type: 'button', onclick: () => firmar(f).catch((e) => toast(e.message, 'error')) }, '✍ Firmar con mi firma') : h('span', { class: 'small muted' }, 'Pendiente'));
    });
    clear(pintarFirmas, def.firmas.length ? [h('h4', {}, 'Firmas'), filas] : null);
    clear(aviso, r.firma_familia === 'pendiente_escanear' ? 'Esta ficha espera la hoja firmada escaneada.' : '');
    const pie = [];
    if (r.firma_familia === 'pendiente_escanear' && r.id && editor) {
      const inp = h('input', { type: 'file', accept: 'application/pdf,image/*' }); inp.style.display = 'none';
      inp.onchange = async () => { const fl = inp.files[0]; if (!fl) return; try { const ruta = await api.subirFichaFirmada(r.id, fl); r.firmado_ruta = ruta; await guardar({ firma_familia: 'firmada', firmado_ruta: ruta }, { silencioso: true }); toast('Hoja firmada guardada'); pintar(); } catch (e) { toast(e.message, 'error'); } };
      pie.push(inp, h('button', { class: 'btn', type: 'button', onclick: () => inp.click() }, '📎 Subir hoja firmada escaneada'));
    }
    clear(d.pie, h('div', { class: 'ac-fila', style: 'gap:8px;flex-wrap:wrap;width:100%' },
      h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cerrar'),
      h('button', { class: 'btn', type: 'button', onclick: () => imprimirFicha(doc, { ...r, datos: F.leer(), titulo: tit.value }, def, { alumnos, profes }) }, '🖨 Imprimir / PDF'), ...pie,
      editor && r.id && (ctx.esAdmin() || ctx.edita('ac_fichas')) && (r.estado === 'borrador' || ctx.esAdmin()) ? h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (await confirmar({ titulo: 'Borrar ficha', texto: r.titulo || doc.titulo, ok: 'Borrar', peligro: true })) { try { await api.del('ac_fichas', r.id); toast('Ficha borrada'); d.cerrar(); recargar(); } catch (e) { toast(e.message, 'error'); } } } }, 'Borrar') : null,
      editor ? guardarBoton('Guardar', async () => { try { await guardar(); pintar(); } catch (e) { toast(e.message, 'error'); } }) : null));
  }
  clear(d.cuerpo, [
    def.errores.length ? h('div', { class: 'card small', style: 'color:#b45309' }, def.errores.join(' ')) : null,
    h('div', { class: 'form-section' }, campo('Título', tit, { full: true }), campo('Estado', estadoSel)),
    r.firma_familia === 'pendiente_escanear' ? h('div', { class: 'card small' }, '⚠ Pendiente de escanear la hoja firmada por la familia.') : null,
    F.el, pintarFirmas, aviso]);
  pintar();
}

// ---------- listado de fichas rellenadas ----------
export async function renderFichasRellenadas(cont, ctx, { docs, alumnos, profes, filtroFirma = false, recargar }) {
  clear(cont, cargando());
  const fichas = await api.fichas();
  const porDoc = new Map(docs.map((d) => [d.id, d]));
  const filas = fichas.filter((f) => porDoc.has(f.documento_id) && (!filtroFirma || f.firma_familia === 'pendiente_escanear' || f.firma_familia === 'pendiente_imprimir'))
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  clear(cont, tabla([
    { t: 'Ficha', v: (f) => f.titulo || '—' }, { t: 'Protocolo', v: (f) => porDoc.get(f.documento_id)?.titulo || '' },
    { t: 'Alumno', v: (f) => { const a = alumnos.find((x) => x.id === f.alumno_id); return a ? nombreAlumno(a) : ''; } },
    { t: 'Estado', v: (f) => ESTADOS.find(([k]) => k === f.estado)?.[1] || f.estado },
    { t: 'Firma familia', v: (f) => FIRMA_FAMILIA[f.firma_familia] || '' }, { t: 'Actualizada', v: (f) => fmtFecha(f.updated_at) }], filas, { vacio: filtroFirma ? 'No hay hojas pendientes de escanear.' : 'Todavía no se ha rellenado ninguna ficha.',
    onClick: (f) => abrirFicha({ doc: porDoc.get(f.documento_id), reg: f, ctx, alumnos, profes, docs, recargar }) }));
}
