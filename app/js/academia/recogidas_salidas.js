// Autorizaciones de salida de menores: para los niños a los que no vienen a buscar sus padres (los recoge otra persona o salen solos).
// Listado y agenda (semana y mes), con el documento firmado enlazado a la carpeta de OneDrive.
import { h, clear, toast, confirmar, fmtFecha, normalizar } from '../ui.js';
import * as api from './api.js';
import { campo, txt, area, fecha, sel, drawer, tabla, pill, nombreAlumno, hhmm, DIAS_CORTO, guardarBoton, buscadorAlumno } from './kit.js';
import { leerV, guardarV } from '../vista.js';
import { vistaAgenda } from './recogidas_agenda.js';
import { claseAlumno, claseDe, botonCarpeta } from './recogidas_util.js';
import { refrescarCarpeta, avisoRefresco } from './carpeta_casar.js';
import { crearCarpetaAlumno, botonTraspaso, abrirTraspaso } from './recogidas_traspaso.js';

const TIPOS = [['persona', 'La recoge otra persona'], ['sola', 'Sale solo']];
const tipoTxt = (t) => (TIPOS.find(([k]) => k === t) || [0, t])[1];
const diasTxt = (dias) => (dias || []).slice().sort().map((d) => DIAS_CORTO[d]).join(' ');
const esMenor = (fnac) => { if (!fnac) return true; const n = new Date(`${fnac}T00:00:00`); const hoy = new Date(); let e = hoy.getFullYear() - n.getFullYear(); if (hoy < new Date(hoy.getFullYear(), n.getMonth(), n.getDate())) e--; return e < 18; };
const estado = { q: '', tipo: '', sinFirma: false, archivadas: false };

export async function vistaSalidas({ curso, editor, alumnos, ctx = null }) {
  // el documento puede estar en OneDrive («od:…», enlazado desde la carpeta), ser un enlace https o un archivo subido desde aquí (Storage)
  const origenDoc = (r) => { const e = String(r.enlace || ''); return e.startsWith('od:') ? { url: async () => (await import('../onedrive.js')).enlace('ac_autorizaciones_salida', r.id) }
    : /^https?:\/\//i.test(e) ? { url: async () => e } : { bucket: 'recogidas-docs', ruta: e, nombre: `Autorización de salida · ${nombreAlumno(r.alumno)}.pdf` }; };
  const verDoc = (r) => import('../visor-factura.js').then((m) => m.verDocumento(origenDoc(r), `Autorización de salida · ${nombreAlumno(r.alumno)}`)).catch((ex) => toast(ex.message, 'error'));
  // ver / subir / cambiar el documento firmado (igual que en Recogidas y Extraescolares); subirlo marca la autorización como firmada
  const docControl = (r, despues = recargar, compacto = false) => { // compacto (tabla): sin el botón de cambiar, que está en la ficha
    const input = h('input', { type: 'file', accept: 'application/pdf,image/*', hidden: true, 'aria-label': 'Subir la autorización firmada' });
    input.addEventListener('change', async () => {
      const file = input.files[0]; input.value = ''; if (!file) return;
      if (file.size > 10 * 1024 * 1024) { toast('El archivo pasa de 10 MB.', 'error'); return; }
      try { const ruta = await api.subirDocRecogida(file, r.alumno_id, 'salida'); await api.upd('ac_autorizaciones_salida', r.id, { enlace: ruta, firmada: true, fecha_firma: r.fecha_firma || new Date().toISOString().slice(0, 10) }); toast('Autorización subida'); despues(); }
      catch (ex) { toast('No se ha subido: ' + ex.message, 'error'); }
    });
    const para = (fn) => (e) => { e.stopPropagation(); fn(); };
    return h('span', { class: 'ac-fila', onclick: (e) => e.stopPropagation(), style: 'gap:4px;flex-wrap:nowrap' }, input,
      r.enlace ? h('button', { type: 'button', class: 'btn small', onclick: para(() => verDoc(r)), title: 'Abrir el documento firmado' }, '📄 Ver') : null,
      editor && !(compacto && r.enlace) ? h('button', { type: 'button', class: r.enlace ? 'btn small ghost' : 'btn small danger', title: r.enlace ? 'Cambiar el documento' : 'Falta el documento: subir', onclick: para(() => input.click()) }, r.enlace ? '↻ Cambiar' : '📄 Falta') : (r.enlace ? null : h('span', { class: 'muted' }, '—')));
  };
  const imprimirDocs = (filas) => import('../imprimir-docs.js').then((m) => m.imprimirDocumentos(filas.filter((r) => r.enlace).sort((a, b) => nombreAlumno(a.alumno).localeCompare(nombreAlumno(b.alumno), 'es'))
    .map((r) => ({ origen: origenDoc(r), titulo: `${nombreAlumno(r.alumno)} · Autorización de salida` })), { nombre: 'autorizaciones-de-salida.pdf' })).catch((ex) => toast(ex.message, 'error'));
  const [lista, enlaces, recogidas] = await Promise.all([api.autorizacionesSalida(curso.id), api.enlacesCarpeta(), api.recogidas(curso.id).catch(() => [])]);
  const claseRec = new Map(recogidas.filter((x) => claseDe(x.observaciones)).map((x) => [x.alumno_id, claseDe(x.observaciones)])); // «Clase: 5ºA» de sus Notas en Recogidas
  let modo = leerV('salidas.modo', 'listado') === 'agenda' ? 'agenda' : 'listado';
  const caja = h('div'); const cuerpo = h('div');
  const recargar = () => { api.invalidar(); window.dispatchEvent(new Event('hashchange')); };
  const clase = (r) => claseRec.get(r.alumno_id) || claseAlumno('', r.alumno, curso.nombre).texto;
  const quien = (r) => (r.tipo === 'sola' ? 'Sale solo' : [r.persona, r.parentesco && `(${r.parentesco})`, r.telefono].filter(Boolean).join(' '));
  const visibles = () => {
    const q = normalizar(estado.q);
    return lista.filter((r) => (estado.archivadas ? !r.activa : r.activa) && (!estado.tipo || r.tipo === estado.tipo) && (!estado.sinFirma || !r.firmada) && (!q || normalizar(`${nombreAlumno(r.alumno)} ${r.persona || ''}`).includes(q)));
  };

  function pintar() {
    const filas = visibles();
    const sinFirma = lista.filter((r) => r.activa && !r.firmada).length;
    const seg = h('div', { class: 'segmented', role: 'tablist' }, [['listado', 'Listado'], ['agenda', 'Agenda']].map(([k, l]) => h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'aria-selected': String(modo === k), onclick: () => { modo = k; guardarV('salidas.modo', k); pintar(); } }, l)));
    const filtros = h('div', { class: 'ac-fila', style: 'gap:8px;flex-wrap:wrap;align-items:center' },
      h('input', { type: 'search', placeholder: 'Buscar alumno o persona…', value: estado.q, oninput: (e) => { estado.q = e.target.value; pintarCuerpo(); } }),
      sel([['', 'Todos los tipos'], ...TIPOS], estado.tipo, { onchange: (e) => { estado.tipo = e.target.value; pintarCuerpo(); } }),
      h('label', { class: 'small check' }, h('input', { type: 'checkbox', checked: estado.sinFirma, onchange: (e) => { estado.sinFirma = e.target.checked; pintarCuerpo(); } }), ' Sin firmar'),
      h('label', { class: 'small check' }, h('input', { type: 'checkbox', checked: estado.archivadas, onchange: (e) => { estado.archivadas = e.target.checked; pintarCuerpo(); } }), ' Archivadas'));
    const cabecera = h('div', { class: 'ac-fila', style: 'justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px' },
      h('div', { class: 'ac-fila', style: 'gap:10px;flex-wrap:wrap' }, seg, h('span', { class: 'small muted', id: 'sal-resumen' })),
      h('span', { class: 'ac-fila', style: 'gap:6px;flex-wrap:wrap' },
        botonCarpeta({ url: enlaces.get('salidas'), editor, titulo: 'Autorizaciones de salida', guardar: (u) => api.guardarEnlaceCarpeta('salidas', u), refrescar: async () => {
          try {
            const r = await refrescarCarpeta({ clave: 'salidas', cursoNombre: curso.nombre, filas: lista.filter((x) => x.activa).map((x) => ({ fila: x, alumno: x.alumno?.nombre ? x.alumno : (alumnos || []).find((a) => a.id === x.alumno_id) || x.alumno })), tieneDoc: (x) => x.enlace,
              guardar: (x, ruta) => api.upd('ac_autorizaciones_salida', x.id, { enlace: ruta, firmada: true }), alumnosTodos: alumnos || [] });
            await avisoRefresco(r, { titulo: 'Autorizaciones de salida: carpeta leída', queFila: 'autorización', nombre: (x) => nombreAlumno(x.alumno) });
            if (r.enlazados.length) recargar();
          } catch (ex) { toast(ex.message, 'error'); }
        } }),
        h('button', { class: 'btn small', type: 'button', title: 'Imprimir la vista activa (listado, semana o mes)', onclick: () => { document.body.classList.add('imprimir-salidas'); window.onafterprint = () => document.body.classList.remove('imprimir-salidas'); window.print(); } }, '🖨 Imprimir'),
        h('button', { class: 'btn small', type: 'button', title: 'Todos los documentos firmados que se ven con los filtros, juntos en un solo PDF', onclick: () => imprimirDocs(visibles()) }, '🖨 Documentos'),
        editor && ctx ? botonTraspaso(() => ({ tabla: 'ac_autorizaciones_salida', filas: lista.filter((x) => x.activa), curso, ctx, recargar })) : null,
        editor ? h('button', { class: 'btn primary small', type: 'button', onclick: () => abrir(null) }, '+ Nueva autorización') : null));
    clear(caja, cabecera, filtros, cuerpo);
    pintarCuerpo();
    caja.querySelector('#sal-resumen').textContent = `${lista.filter((r) => r.activa).length} activas · ${sinFirma} sin firmar`;
  }

  function pintarCuerpo() {
    const filas = visibles();
    if (modo === 'agenda') {
      clear(cuerpo, vistaAgenda({ clave: 'salidas', recs: filas.filter((r) => r.activa), nombre: nombreAlumno, clase, abrir: (r) => abrir(r) }));
      return;
    }
    const cols = [
      { t: 'Alumno', v: (r) => h('strong', {}, nombreAlumno(r.alumno)) }, { t: 'Clase', s: clase, v: clase },
      { t: 'Tipo', v: (r) => (r.tipo === 'sola' ? pill('Sale solo', 'warn') : 'Otra persona') }, { t: 'Quién recoge', s: quien, v: quien },
      { t: 'Días', v: (r) => diasTxt(r.dias) }, { t: 'Hora', v: (r) => hhmm(r.hora) },
      { t: 'Firmada', s: (r) => (r.firmada ? 'firmada' : 'falta'), v: (r) => (r.firmada ? pill(r.fecha_firma ? `firmada ${fmtFecha(r.fecha_firma)}` : 'firmada', 'ok') : pill('falta', 'bad')) },
      { t: 'Documento', s: (r) => (r.enlace ? 'sí' : 'no'), v: (r) => docControl(r, recargar, true) },
      { t: 'Notas', s: (r) => r.observaciones || '', v: (r) => r.observaciones || '' },
    ];
    clear(cuerpo, tabla(cols, filas, { onClick: (r) => abrir(r), vacio: lista.length ? 'No hay autorizaciones con este filtro.' : 'Todavía no hay autorizaciones de salida. Usa «+ Nueva autorización».' }));
  }

  async function abrir(r) {
    const d = drawer({ titulo: r ? `Autorización de salida · ${nombreAlumno(r.alumno)}` : 'Nueva autorización de salida', ancho: 600 });
    if (r && ctx) d.cuerpo.append((await import('./recogidas.js')).botonFichaAlumno(r.alumno_id, alumnos, ctx));
    const checks = [1, 2, 3, 4, 5].map((n) => h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: (r?.dias || []).includes(n), disabled: !editor }), ` ${DIAS_CORTO[n]}`));
    const F = { al: buscadorAlumno(alumnos, { valorId: r?.alumno?.id }), tipo: sel(TIPOS, r?.tipo || 'persona'), persona: txt(r?.persona, { placeholder: 'Nombre y apellidos de quien lo recoge' }), parentesco: txt(r?.parentesco, { placeholder: 'Parentesco (abuela, tío, canguro…)' }),
      tel: txt(r?.telefono, { placeholder: 'Teléfono' }), hora: h('input', { type: 'time', value: hhmm(r?.hora) }), firmada: h('input', { type: 'checkbox', checked: !!r?.firmada }), ffirma: fecha(r?.fecha_firma),
      enlace: txt(/^https?:/i.test(r?.enlace || '') ? r.enlace : '', { placeholder: 'https://… (documento firmado en OneDrive)' }), obs: area(r?.observaciones) };
    if (!editor) Object.values(F).forEach((c) => { if (c.disabled !== undefined) c.disabled = true; });
    const personaCampos = [campo('Persona que lo recoge', F.persona, { full: true }), campo('Parentesco', F.parentesco), campo('Teléfono', F.tel)];
    const pintaTipo = () => personaCampos.forEach((c) => { c.hidden = F.tipo.value === 'sola'; });
    F.tipo.addEventListener('change', pintaTipo);
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Alumno (menor de edad)', F.al, { full: true, req: true }), campo('Quién lo recoge', F.tipo), ...personaCampos,
      campo('Días', h('div', { class: 'ac-fila' }, checks)), campo('Hora de salida', F.hora),
      h('label', { class: 'check' }, F.firmada, ' Autorización firmada'), campo('Fecha de la firma', F.ffirma),
      r ? campo('Documento firmado', h('span', { class: 'ac-fila' }, docControl(r, () => { d.cerrar(); recargar(); }), r.enlace ? h('button', { class: 'btn small', type: 'button', onclick: () => imprimirDocs([r]) }, '🖨 Imprimir') : null,
        h('button', { class: 'btn small', type: 'button', title: 'La autorización en blanco ya rellena con los datos del alumno, para que la firmen', onclick: async () => {
          const pd = await import('./plantillas_doc.js'); const al = alumnos.find((x) => x.id === r.alumno_id) || r.alumno;
          const [p] = await pd.plantillasPara({ ambitos: ['salidas'], centroId: al?.centro_id });
          if (!p) { toast('No hay documento base rellenable de salida de menores (📄 Documentos base).', 'error'); return; }
          pd.imprimirPlantilla(p, [{ alumno: al, sal: r, curso }]);
        } }, '🖨 Autorización rellena')), { full: true }) : null,
      campo('Enlace al documento (opcional, si está en OneDrive)', F.enlace, { full: true }), campo('Observaciones', F.obs, { full: true })));
    pintaTipo();
    const guardar = guardarBoton('Guardar', async () => {
      const al = F.al.getAlumno() || (r ? alumnos.find((x) => x.id === r.alumno_id) : null);
      if (!al) { toast('Elige un alumno de la lista.', 'error'); return; }
      if (!esMenor(al.fecha_nacimiento)) { toast('Estas autorizaciones son para menores de edad: este alumno ya tiene 18 años.', 'error'); return; }
      const sola = F.tipo.value === 'sola';
      if (!sola && !F.persona.value.trim()) { toast('Escribe quién lo recoge.', 'error'); return; }
      const enlace = F.enlace.value.trim() || (r?.enlace && !/^https?:/i.test(r.enlace) ? r.enlace : ''); // un archivo subido o enlazado desde la carpeta se conserva
      if (enlace && enlace !== (r?.enlace || '') && !/^(https?:\/\/|od:)/i.test(enlace)) { toast('El enlace al documento debe empezar por https://', 'error'); return; }
      const fila = { alumno_id: al.id, curso_id: curso.id, tipo: F.tipo.value, persona: sola ? null : F.persona.value.trim(), parentesco: sola ? null : F.parentesco.value.trim() || null, telefono: sola ? null : F.tel.value.trim() || null,
        dias: checks.map((c, i) => (c.querySelector('input').checked ? i + 1 : 0)).filter(Boolean), hora: F.hora.value || null, firmada: F.firmada.checked, fecha_firma: F.ffirma.value || null, enlace: enlace || null, observaciones: F.obs.value.trim() || null };
      try { if (r) await api.upd('ac_autorizaciones_salida', r.id, fila); else { const n = await api.ins('ac_autorizaciones_salida', fila); crearCarpetaAlumno('ac_autorizaciones_salida', n); } toast('Autorización guardada'); d.cerrar(); recargar(); } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    });
    guardar.disabled = !editor;
    const cambiar = async (activa) => { try { await api.upd('ac_autorizaciones_salida', r.id, { activa }); toast(activa ? 'Autorización reactivada' : 'Autorización archivada'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } };
    const pie = r && editor ? (r.activa
      ? h('button', { class: 'btn', type: 'button', title: 'Deja de salir en el listado y la agenda; se puede reactivar', onclick: async () => { if (await confirmar({ titulo: 'Archivar autorización', texto: `${nombreAlumno(r.alumno)} dejará de salir en el listado y en la agenda. Puedes reactivarla cuando quieras.`, ok: 'Archivar' })) await cambiar(false); } }, 'Archivar')
      : h('span', { class: 'ac-fila' }, h('button', { class: 'btn', type: 'button', onclick: () => cambiar(true) }, 'Reactivar'),
        h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (await confirmar({ titulo: 'Eliminar definitivamente', texto: nombreAlumno(r.alumno), ok: 'Eliminar', peligro: true })) { try { await api.del('ac_autorizaciones_salida', r.id); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } } }, 'Eliminar definitivamente'))) : h('span');
    d.pie.append(pie, r && editor && ctx ? h('button', { class: 'btn', type: 'button', onclick: () => { d.cerrar(); abrirTraspaso({ tabla: 'ac_autorizaciones_salida', filas: [r], curso, ctx, recargar }); } }, '⇄ Pasar a otro curso') : h('span'),
      r && editor ? h('button', { class: 'btn', type: 'button', title: 'Crea (o encuentra) la carpeta «ID - Nombre - Level X» en OneDrive', onclick: () => crearCarpetaAlumno('ac_autorizaciones_salida', r) }, '📁 Carpeta OneDrive') : h('span'), guardar);
  }

  pintar();
  return caja;
}
