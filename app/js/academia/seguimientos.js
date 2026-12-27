// Seguimientos de alumnos: se abre un seguimiento a un alumno y se le van añadiendo comentarios en distintas fechas.
// Puede tener una periodicidad (cada N días/semanas/meses) y una persona responsable. Ahora solo se guarda y se muestra cuándo toca revisar;
// más adelante «proxima» alimentará el calendario de esa persona y el aviso/correo del día.
import { h, clear, toast, confirmar, fmtFecha, hoyISO } from '../ui.js';
import * as api from './api.js';
import { botonesFichas } from './documentos.js';
import { campo, txt, area, fecha, sel, drawer, pill, numero, nombreAlumno, guardarBoton, buscadorAlumno } from './kit.js';

export const UNIDADES = [['dias', 'días'], ['semanas', 'semanas'], ['meses', 'meses']];
export const TIPOS_COMENTARIO = ['nota', 'llamada', 'familia', 'incidencia', 'pago', 'progreso', 'tutoría'];

// «2026-12-10» + 2 semanas → «2026-12-24» (los meses se ajustan al último día si hace falta: 31 ene + 1 mes = 28 feb)
export function sumarPeriodo(iso, n, unidad) {
  if (!iso || !n || !(Number(n) > 0)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const f = new Date(y, m - 1, d);
  if (unidad === 'meses') { const dia = f.getDate(); f.setDate(1); f.setMonth(f.getMonth() + Number(n)); f.setDate(Math.min(dia, new Date(f.getFullYear(), f.getMonth() + 1, 0).getDate())); }
  else f.setDate(f.getDate() + Number(n) * (unidad === 'semanas' ? 7 : 1));
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
}
export function periodoTexto(s) {
  if (!s.periodo_valor) return 'Sin periodicidad';
  const u = { dias: ['día', 'días'], semanas: ['semana', 'semanas'], meses: ['mes', 'meses'] }[s.periodo_unidad] || ['', ''];
  return `Cada ${s.periodo_valor === 1 ? '' : s.periodo_valor + ' '}${u[s.periodo_valor === 1 ? 0 : 1]}`;
}
export const tocaRevisar = (s, hoy = hoyISO()) => s.estado === 'abierto' && !!s.proxima && s.proxima <= hoy;

// pastilla de la próxima revisión
export function pillProxima(s) {
  if (s.estado === 'cerrado') return pill('Archivado', 'off');
  if (!s.proxima) return h('span', { class: 'muted' }, '—');
  return pill(`${tocaRevisar(s) ? '⏰ Toca revisar · ' : ''}${fmtFecha(s.proxima)}`, tocaRevisar(s) ? 'warn' : 'ok');
}

// prefill (desde una tutoría): { titulo, primero, tipo, tutoria_id, fecha, profesora_id } — el primer comentario queda enlazado a la tutoría
export async function abrirSeguimiento(seg, { alumnos, ctx, recargar, alumno = null, prefill = null }) {
  const editor = ctx.edita('ac_seguimiento') || ctx.edita('ac_alumnos');
  const yo = ctx.state?.perfil || {};
  const usuarios = await api.usuarios().catch(() => []);
  const d = drawer({ titulo: seg ? `Seguimiento · ${nombreAlumno(seg.alumno || alumnos.find((a) => a.id === seg.alumno_id) || {})}` : 'Abrir seguimiento', ancho: 620 });
  const opcionesResp = [['', 'Sin responsable'], ...usuarios.map((u) => [u.id, u.nombre || u.email])];
  const aviso = h('p', { class: 'small muted' }, 'Con periodicidad y responsable, más adelante se añadirá al calendario de esa persona y se le avisará por correo el día que toque.');

  // ---------- alta ----------
  if (!seg) {
    const buscador = alumno ? null : buscadorAlumno(alumnos);
    const titulo = txt(prefill?.titulo || '', { placeholder: 'Motivo del seguimiento (p. ej. Adaptación al grupo, Notas bajas…)' });
    const resp = sel(opcionesResp, yo.id || '');
    const n = numero('', { step: '1', min: '1', placeholder: 'sin repetir', style: 'width:110px' });
    const unidad = sel(UNIDADES, 'semanas');
    const prox = fecha('');
    const recalcular = () => { prox.value = sumarPeriodo(hoyISO(), n.value, unidad.value) || ''; };
    n.addEventListener('input', recalcular); unidad.addEventListener('change', recalcular);
    const primero = area(prefill?.primero || '', { rows: 3, placeholder: 'Primer comentario (opcional)' });
    d.cuerpo.append(h('div', { class: 'form-section' },
      campo('Alumno', alumno ? h('strong', {}, nombreAlumno(alumno)) : buscador, { full: true, req: true }),
      campo('Motivo', titulo, { full: true, req: true }), campo('Responsable del seguimiento', resp),
      campo('Repetir cada', h('span', { class: 'ac-fila' }, n, unidad)), campo('Próxima revisión', prox),
      campo('Primer comentario', primero, { full: true }), h('div', { class: 'full' }, aviso)));
    d.pie.append(h('span'), guardarBoton('Abrir seguimiento', async () => {
      const a = alumno || buscador.getAlumno(); if (!a) { toast('Elige un alumno de la lista.', 'error'); return; }
      if (!titulo.value.trim()) { toast('Escribe el motivo del seguimiento.', 'error'); return; }
      try {
        const per = Number(n.value) > 0;
        const s = await api.ins('ac_seguimientos', { alumno_id: a.id, titulo: titulo.value.trim(), responsable_id: resp.value || null, periodo_valor: per ? Number(n.value) : null, periodo_unidad: per ? unidad.value : null,
          proxima: prox.value || null, ultima_revision: primero.value.trim() ? hoyISO() : null });
        if (primero.value.trim()) {
          await api.ins('ac_anotaciones', { alumno_id: a.id, seguimiento_id: s.id, tipo: prefill?.tipo || 'nota', texto: primero.value.trim(), fecha: prefill?.fecha || hoyISO(), ...(prefill?.tutoria_id ? { tutoria_id: prefill.tutoria_id, profesora_id: prefill.profesora_id || null } : {}) });
          if (per) await api.upd('ac_seguimientos', s.id, { proxima: sumarPeriodo(hoyISO(), Number(n.value), unidad.value) });
        }
        toast('Seguimiento abierto'); d.cerrar(); recargar();
      } catch (ex) { toast(ex.message, 'error'); }
    }));
    return;
  }

  // ---------- seguimiento abierto ----------
  const al = seg.alumno || alumnos.find((a) => a.id === seg.alumno_id) || {};
  const cuerpo = h('div');
  d.cuerpo.append(cuerpo);
  async function guardar(parche) {
    try { Object.assign(seg, await api.upd('ac_seguimientos', seg.id, parche)); recargar(); return true; } catch (ex) { toast(ex.message, 'error'); return false; }
  }
  async function pintar() {
    const coment = (await api.anotaciones(seg.alumno_id)).filter((c) => c.seguimiento_id === seg.id).sort((x, y) => (y.fecha + y.created_at).localeCompare(x.fecha + x.created_at));
    const cerrado = seg.estado === 'cerrado';
    const titulo = txt(seg.titulo, { disabled: !editor });
    titulo.addEventListener('change', () => { if (titulo.value.trim()) guardar({ titulo: titulo.value.trim() }); else titulo.value = seg.titulo; });
    const resp = sel(opcionesResp, seg.responsable_id || '', { disabled: !editor });
    resp.addEventListener('change', () => guardar({ responsable_id: resp.value || null }));
    const n = numero(seg.periodo_valor ?? '', { step: '1', min: '1', placeholder: 'sin repetir', style: 'width:110px', disabled: !editor });
    const unidad = sel(UNIDADES, seg.periodo_unidad || 'semanas', { disabled: !editor });
    const prox = fecha(seg.proxima, { disabled: !editor || cerrado });
    const cambiarPeriodo = async () => {
      const per = Number(n.value) > 0;
      const base = seg.ultima_revision || hoyISO();
      const ok = await guardar({ periodo_valor: per ? Number(n.value) : null, periodo_unidad: per ? unidad.value : null, proxima: cerrado ? null : (per ? sumarPeriodo(base, Number(n.value), unidad.value) : null) });
      if (ok) pintar();
    };
    n.addEventListener('change', cambiarPeriodo); unidad.addEventListener('change', () => { if (Number(n.value) > 0) cambiarPeriodo(); });
    prox.addEventListener('change', () => guardar({ proxima: prox.value || null }));

    const fec = fecha(hoyISO()); const tipo = sel(TIPOS_COMENTARIO, 'nota'); const texto = area('', { rows: 3, placeholder: 'Escribe un comentario…' });
    const anadir = guardarBoton('Añadir comentario', async () => {
      if (!texto.value.trim()) { toast('Escribe el comentario.', 'error'); return; }
      try {
        await api.ins('ac_anotaciones', { alumno_id: seg.alumno_id, seguimiento_id: seg.id, tipo: tipo.value, texto: texto.value.trim(), fecha: fec.value || hoyISO(), profesora_id: null });
        // cada comentario cuenta como revisión: la próxima se cuenta desde su fecha
        const base = fec.value || hoyISO();
        if (!cerrado) await guardar({ ultima_revision: !seg.ultima_revision || base > seg.ultima_revision ? base : seg.ultima_revision, ...(seg.periodo_valor ? { proxima: sumarPeriodo(base > hoyISO() ? base : (base < (seg.ultima_revision || '') ? seg.ultima_revision : base), seg.periodo_valor, seg.periodo_unidad) } : {}) });
        toast('Comentario añadido'); pintar();
      } catch (ex) { toast(ex.message, 'error'); }
    });
    clear(cuerpo,
      h('div', { class: 'form-section' },
        campo('Motivo', titulo, { full: true }), campo('Responsable del seguimiento', resp),
        campo('Estado', h('div', {}, pill(cerrado ? 'Archivado' : 'Abierto', cerrado ? 'off' : 'ok'), ' ', seg.ultima_revision ? h('span', { class: 'muted small' }, `última revisión ${fmtFecha(seg.ultima_revision)}`) : null)),
        campo('Repetir cada', h('span', { class: 'ac-fila' }, n, unidad)), campo('Próxima revisión', prox),
        h('div', { class: 'full' }, aviso)),
      h('div', { class: 'form-section' }, h('h3', {}, `Comentarios (${coment.length})`),
        editor && !cerrado ? h('div', { class: 'ac-nueva-nota full' }, texto, h('div', { class: 'ac-fila' }, fec, tipo, anadir)) : null,
        h('div', { class: 'full' }, coment.length ? coment.map((c) => h('div', { class: 'ac-nota' },
          h('div', { class: 'small muted' }, `${fmtFecha(c.fecha)} · `, pill(c.tipo), c.profesora ? ` · ${c.profesora.nombre}` : ''), h('div', {}, c.texto),
          editor ? h('button', { class: 'btn small ghost', type: 'button', onclick: async () => {
            if (!await confirmar({ titulo: 'Borrar comentario', texto: '¿Seguro?', ok: 'Borrar', peligro: true })) return;
            try { await api.del('ac_anotaciones', c.id); pintar(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
          } }, '✕') : null)) : h('div', { class: 'muted small' }, 'Todavía no hay comentarios.'))));
    const fichasBox = h('span', { class: 'ac-fila', style: 'gap:6px' });
    botonesFichas(ctx, 'seguimiento', { alumno_id: seg.alumno_id || al.id || null, seguimiento_id: seg.id }, { recargar }).then((bs) => clear(fichasBox, bs)).catch(() => {});
    clear(d.pie,
      editor ? h('button', { class: 'btn danger', type: 'button', onclick: async () => {
        if (!await confirmar({ titulo: 'Borrar seguimiento', texto: 'Se borra el seguimiento con todos sus comentarios.', ok: 'Borrar', peligro: true })) return;
        try { await api.del('ac_seguimientos', seg.id); toast('Seguimiento borrado'); d.cerrar(); recargar(); } catch (ex) { toast(ex.message, 'error'); }
      } }, 'Borrar') : h('span'),
      h('div', { class: 'ac-fila' }, fichasBox,
        editor ? h('button', { class: 'btn', type: 'button', onclick: async () => {
          if (!cerrado && !await confirmar({ titulo: 'Archivar seguimiento', texto: `Se archiva el seguimiento${seg.titulo ? ` «${seg.titulo}»` : ''}${al.id ? ` de ${nombreAlumno(al)}` : ''} y deja de avisar. Se puede desarchivar después.`, ok: 'Archivar seguimiento' })) return;
          const ok = cerrado
            ? await guardar({ estado: 'abierto', cerrado_at: null, proxima: seg.periodo_valor ? sumarPeriodo(hoyISO(), seg.periodo_valor, seg.periodo_unidad) : null })
            : await guardar({ estado: 'cerrado', cerrado_at: new Date().toISOString(), proxima: null });
          if (ok) pintar();
        } }, cerrado ? 'Desarchivar seguimiento' : 'Archivar seguimiento') : null,
        h('button', { class: 'btn', type: 'button', onclick: d.cerrar }, 'Cerrar panel')));
  }
  pintar();
  void al; // (al: alumno del seguimiento)
}

// ---------- dentro de la ficha del alumno ----------
export async function pintarSeguimientosAlumno(el, alumno, ctx, onCambio) {
  const editor = ctx.edita('ac_seguimiento') || ctx.edita('ac_alumnos');
  const [segs, anot] = await Promise.all([api.seguimientos(), api.anotaciones(alumno.id)]);
  const mios = segs.filter((s) => s.alumno_id === alumno.id).sort((a, b) => (a.estado === b.estado ? (b.created_at || '').localeCompare(a.created_at || '') : a.estado === 'abierto' ? -1 : 1));
  const recargar = () => { api.invalidar(); onCambio?.(); pintarSeguimientosAlumno(el, alumno, ctx, onCambio); };
  clear(el, mios.length ? mios.map((s) => h('div', { class: 'ac-fila', style: s.estado === 'cerrado' ? 'opacity:.6' : '' },
    h('button', { class: 'btn small ghost', type: 'button', onclick: () => abrirSeguimiento(s, { alumnos: [alumno], ctx, recargar }) }, `📌 ${s.titulo}`),
    pill(periodoTexto(s), 'off'), pillProxima(s), h('span', { class: 'muted small' }, `${anot.filter((c) => c.seguimiento_id === s.id).length} comentarios`)))
    : h('div', { class: 'muted small' }, 'Sin seguimientos abiertos.'),
  editor ? h('div', { class: 'ac-fila' }, h('button', { class: 'btn small', type: 'button', onclick: () => abrirSeguimiento(null, { alumnos: [alumno], alumno, ctx, recargar }) }, '+ Abrir seguimiento')) : null);
}
