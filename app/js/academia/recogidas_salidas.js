// Autorizaciones de salida de menores: para los niños a los que no vienen a buscar sus padres (los recoge otra persona o salen solos).
// Listado y agenda (semana y mes), con el documento firmado enlazado a la carpeta de OneDrive.
import { h, clear, toast, confirmar, fmtFecha, normalizar } from '../ui.js';
import * as api from './api.js';
import { campo, txt, area, fecha, sel, drawer, tabla, pill, nombreAlumno, hhmm, DIAS_CORTO, guardarBoton, buscadorAlumno } from './kit.js';
import { leerV, guardarV } from '../vista.js';
import { vistaAgenda } from './recogidas_agenda.js';
import { claseAlumno, claseDe, botonCarpeta } from './recogidas_util.js';
import { refrescarCarpeta, avisoRefresco } from './carpeta_casar.js';

const TIPOS = [['persona', 'La recoge otra persona'], ['sola', 'Sale solo']];
const tipoTxt = (t) => (TIPOS.find(([k]) => k === t) || [0, t])[1];
const diasTxt = (dias) => (dias || []).slice().sort().map((d) => DIAS_CORTO[d]).join(' ');
const esMenor = (fnac) => { if (!fnac) return true; const n = new Date(`${fnac}T00:00:00`); const hoy = new Date(); let e = hoy.getFullYear() - n.getFullYear(); if (hoy < new Date(hoy.getFullYear(), n.getMonth(), n.getDate())) e--; return e < 18; };
const estado = { q: '', tipo: '', sinFirma: false, archivadas: false };

export async function vistaSalidas({ curso, editor, alumnos }) {
  const verDoc = (r) => import('../visor-factura.js').then((m) => m.verDocumento(String(r.enlace).startsWith('od:') ? { url: async () => (await import('../onedrive.js')).enlace('ac_autorizaciones_salida', r.id) } : { url: async () => r.enlace }, `Autorización de salida · ${nombreAlumno(r.alumno)}`)).catch((ex) => toast(ex.message, 'error'));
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
      { t: 'Documento', s: (r) => (r.enlace ? 'sí' : 'no'), v: (r) => (r.enlace ? h('button', { type: 'button', class: 'btn small', onclick: (e) => { e.stopPropagation(); verDoc(r); }, title: 'Abrir el documento firmado' }, '📄 Ver') : h('span', { class: 'muted' }, '—')) },
      { t: 'Notas', s: (r) => r.observaciones || '', v: (r) => r.observaciones || '' },
    ];
    clear(cuerpo, tabla(cols, filas, { onClick: (r) => abrir(r), vacio: lista.length ? 'No hay autorizaciones con este filtro.' : 'Todavía no hay autorizaciones de salida. Usa «+ Nueva autorización».' }));
  }

  async function abrir(r) {
    const d = drawer({ titulo: r ? `Autorización de salida · ${nombreAlumno(r.alumno)}` : 'Nueva autorización de salida', ancho: 600 });
    const checks = [1, 2, 3, 4, 5].map((n) => h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: (r?.dias || []).includes(n), disabled: !editor }), ` ${DIAS_CORTO[n]}`));
    const F = { al: buscadorAlumno(alumnos, { valorId: r?.alumno?.id }), tipo: sel(TIPOS, r?.tipo || 'persona'), persona: txt(r?.persona, { placeholder: 'Nombre y apellidos de quien lo recoge' }), parentesco: txt(r?.parentesco, { placeholder: 'Parentesco (abuela, tío, canguro…)' }),
      tel: txt(r?.telefono, { placeholder: 'Teléfono' }), hora: h('input', { type: 'time', value: hhmm(r?.hora) }), firmada: h('input', { type: 'checkbox', checked: !!r?.firmada }), ffirma: fecha(r?.fecha_firma),
      enlace: txt(r?.enlace, { placeholder: 'https://… (documento firmado en OneDrive)' }), obs: area(r?.observaciones) };
    if (!editor) Object.values(F).forEach((c) => { if (c.disabled !== undefined) c.disabled = true; });
    const personaCampos = [campo('Persona que lo recoge', F.persona, { full: true }), campo('Parentesco', F.parentesco), campo('Teléfono', F.tel)];
    const pintaTipo = () => personaCampos.forEach((c) => { c.hidden = F.tipo.value === 'sola'; });
    F.tipo.addEventListener('change', pintaTipo);
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Alumno (menor de edad)', F.al, { full: true, req: true }), campo('Quién lo recoge', F.tipo), ...personaCampos,
      campo('Días', h('div', { class: 'ac-fila' }, checks)), campo('Hora de salida', F.hora),
      h('label', { class: 'check' }, F.firmada, ' Autorización firmada'), campo('Fecha de la firma', F.ffirma),
      campo('Enlace al documento', F.enlace, { full: true }), campo('Observaciones', F.obs, { full: true })));
    pintaTipo();
    const guardar = guardarBoton('Guardar', async () => {
      const al = F.al.getAlumno() || (r ? alumnos.find((x) => x.id === r.alumno_id) : null);
      if (!al) { toast('Elige un alumno de la lista.', 'error'); return; }
      if (!esMenor(al.fecha_nacimiento)) { toast('Estas autorizaciones son para menores de edad: este alumno ya tiene 18 años.', 'error'); return; }
      const sola = F.tipo.value === 'sola';
      if (!sola && !F.persona.value.trim()) { toast('Escribe quién lo recoge.', 'error'); return; }
      const enlace = F.enlace.value.trim();
      if (enlace && !/^(https?:\/\/|od:)/i.test(enlace)) { toast('El enlace al documento debe empezar por https://', 'error'); return; }
      const fila = { alumno_id: al.id, curso_id: curso.id, tipo: F.tipo.value, persona: sola ? null : F.persona.value.trim(), parentesco: sola ? null : F.parentesco.value.trim() || null, telefono: sola ? null : F.tel.value.trim() || null,
        dias: checks.map((c, i) => (c.querySelector('input').checked ? i + 1 : 0)).filter(Boolean), hora: F.hora.value || null, firmada: F.firmada.checked, fecha_firma: F.ffirma.value || null, enlace: enlace || null, observaciones: F.obs.value.trim() || null };
      try { r ? await api.upd('ac_autorizaciones_salida', r.id, fila) : await api.ins('ac_autorizaciones_salida', fila); toast('Autorización guardada'); d.cerrar(); recargar(); } catch (ex) { toast('No se ha guardado: ' + ex.message, 'error'); }
    });
    guardar.disabled = !editor;
    const cambiar = async (activa) => { try { await api.upd('ac_autorizaciones_salida', r.id, { activa }); toast(activa ? 'Autorización reactivada' : 'Autorización archivada'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } };
    const pie = r && editor ? (r.activa
      ? h('button', { class: 'btn', type: 'button', title: 'Deja de salir en el listado y la agenda; se puede reactivar', onclick: async () => { if (await confirmar({ titulo: 'Archivar autorización', texto: `${nombreAlumno(r.alumno)} dejará de salir en el listado y en la agenda. Puedes reactivarla cuando quieras.`, ok: 'Archivar' })) await cambiar(false); } }, 'Archivar')
      : h('span', { class: 'ac-fila' }, h('button', { class: 'btn', type: 'button', onclick: () => cambiar(true) }, 'Reactivar'),
        h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (await confirmar({ titulo: 'Eliminar definitivamente', texto: nombreAlumno(r.alumno), ok: 'Eliminar', peligro: true })) { try { await api.del('ac_autorizaciones_salida', r.id); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); } } } }, 'Eliminar definitivamente'))) : h('span');
    d.pie.append(pie, guardar);
  }

  pintar();
  return caja;
}
