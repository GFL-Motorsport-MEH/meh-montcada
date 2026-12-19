// Colegios de referencia por localidad y sus días sin cole. Capa informativa del calendario (no sale en los enlaces públicos).
import { h, clear, toast, confirmar } from '../ui.js';
import { supabase } from '../db.js';
import { campo, sel, txt, fecha, drawer, selCentro, etiquetaCentro } from './kit.js';
import * as api from './api.js';

export const cortoCole = (n) => String(n || '').replace(/^(Escola|Col·legi|Colegio|CEIP|CEI)\s+/i, '').trim();
const largoF = (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export async function cargarColegios(ini, fin) {
  try {
    const [c, d] = await Promise.all([
      (api.centroActual() ? supabase.from('ac_colegios_ref').select('*').or(`centro_id.is.null,centro_id.eq.${api.centroActual()}`) : supabase.from('ac_colegios_ref').select('*')).order('localidad').order('orden'),
      supabase.from('ac_colegio_dias').select('*').order('fecha'),
    ]);
    if (c.error || d.error) return { colegios: [], dias: [] }; // sin migración o sin permiso: el calendario sigue funcionando
    const ids = new Set((c.data || []).map((x) => x.id)); // los días, solo de los colegios del centro elegido (0188)
    return { colegios: c.data || [], dias: (d.data || []).filter((x) => x.fecha >= ini && x.fecha <= fin && ids.has(x.colegio_id)) };
  } catch { return { colegios: [], dias: [] }; }
}

// días seguidos (saltando fines de semana) con el mismo motivo y estado -> un tramo
export function tramosCole(dias) {
  const sig = (f) => { const d = new Date(`${f}T00:00:00Z`); do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6); return d.toISOString().slice(0, 10); };
  const out = [];
  for (const x of [...dias].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    const t = out[out.length - 1];
    if (t && t.motivo === (x.motivo || '') && t.estado === x.estado && sig(t.hasta) === x.fecha) { t.hasta = x.fecha; t.ids.push(x.id); }
    else out.push({ desde: x.fecha, hasta: x.fecha, motivo: x.motivo || '', estado: x.estado || 'validado', fuente: x.fuente, ids: [x.id] });
  }
  return out;
}

export function gestionarColegios({ colegios, ini, fin, alCerrar }) {
  const dr = drawer({ titulo: 'Colegios de referencia', ancho: 640 });
  const caja = h('div');
  let lista = colegios.map((x) => ({ ...x }));
  let dias = [];
  const recarga = async () => {
    const r = await cargarColegios(ini, fin); lista = r.colegios; dias = r.dias; pintar();
  };
  const err = (r) => { if (r.error) { toast(r.error.message, 'error'); return true; } return false; };
  const validar = async (ids) => { if (!err(await supabase.from('ac_colegio_dias').update({ estado: 'validado' }).in('id', ids))) recarga(); };
  const quitar = async (ids) => { if (!err(await supabase.from('ac_colegio_dias').delete().in('id', ids))) recarga(); };
  const txtTramo = (t) => (t.desde === t.hasta ? largoF(t.desde) : `${largoF(t.desde)} → ${largoF(t.hasta)} (${t.ids.length} días)`);
  function pintar() {
    clear(caja, lista.map((c) => {
      const mios = dias.filter((x) => x.colegio_id === c.id);
      const tramos = tramosCole(mios); const prop = tramos.filter((t) => t.estado === 'propuesto'); const val = tramos.filter((t) => t.estado !== 'propuesto');
      const desde = fecha(''); const hasta = fecha(''); const motivo = txt('', { placeholder: 'Lliure disposició, festa local…' });
      const fila = (t) => h('div', { class: 'ac-cole-tramo' + (t.estado === 'propuesto' ? ' propuesto' : '') },
        h('span', {}, h('b', {}, txtTramo(t)), t.motivo ? ` · ${t.motivo}` : ''),
        h('span', { class: 'ac-cole-acc' },
          t.estado === 'propuesto' ? h('button', { class: 'btn small', type: 'button', title: 'Confirmar que ese colegio no tiene clase', onclick: () => validar(t.ids) }, '✓ Validar') : h('span', { class: 'pill ok' }, 'validado'),
          h('button', { class: 'btn small ghost', type: 'button', title: t.estado === 'propuesto' ? 'Descartar la propuesta' : 'Quitar estos días', onclick: () => quitar(t.ids) }, '✕')));
      return h('div', { class: 'form-section' },
        h('div', { class: 'ac-fila' }, h('strong', {}, c.nombre), etiquetaCentro(c.centro_id), h('span', { class: 'muted small' }, c.localidad),
          c.web ? h('a', { class: 'small', href: c.web, target: '_blank', rel: 'noopener noreferrer' }, 'web del colegio ↗') : null,
          h('button', { class: 'btn small ghost', type: 'button', onclick: async () => { if (!await confirmar({ titulo: 'Quitar colegio', texto: `Se quita «${c.nombre}» y sus días sin cole.`, ok: 'Quitar' })) return; if (!err(await supabase.from('ac_colegios_ref').delete().eq('id', c.id))) recarga(); } }, 'Quitar colegio')),
        prop.length ? h('div', { class: 'full' },
          h('div', { class: 'ac-fila' }, h('span', { class: 'small' }, `🟡 ${prop.reduce((n, t) => n + t.ids.length, 0)} días propuestos por validar`),
            h('button', { class: 'btn small primary', type: 'button', onclick: () => validar(prop.flatMap((t) => t.ids)) }, '✓ Validar todos')),
          prop[0].fuente ? h('div', { class: 'small muted' }, `Fuente: ${prop[0].fuente}. Revisa con el calendario del propio colegio.`) : null,
          prop.map(fila)) : null,
        val.length ? h('div', { class: 'full' }, h('div', { class: 'small muted' }, 'Validados (salen en el calendario):'), val.map(fila)) : (prop.length ? null : h('div', { class: 'small muted' }, 'Sin días sin cole este curso.')),
        h('div', { class: 'ac-fila' }, campo('Desde', desde), campo('Hasta (opcional)', hasta), campo('Motivo', motivo),
          h('button', { class: 'btn small', type: 'button', onclick: async () => {
            const a = desde.value; const b = hasta.value || a;
            if (!a || b < a) { toast('Indica el día (o un «Hasta» posterior al «Desde»).', 'error'); return; }
            const filas = []; for (let f = a, n = 0; f <= b && n < 60; n++) { const dsem = (new Date(`${f}T00:00:00Z`).getUTCDay() + 6) % 7; if (b === a || dsem < 5) filas.push({ colegio_id: c.id, fecha: f, motivo: motivo.value.trim() || null, estado: 'validado' }); const t = new Date(`${f}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); f = t.toISOString().slice(0, 10); }
            if (!err(await supabase.from('ac_colegio_dias').upsert(filas, { onConflict: 'colegio_id,fecha' }))) { toast('Días guardados'); recarga(); }
          } }, 'Añadir días')));
    }));
  }
  const cenC = selCentro();
  const nombre = txt('', { placeholder: 'Nombre del colegio' }); const loc = txt('', { placeholder: 'Localidad' }); const web = txt('', { placeholder: 'https://… (calendario del colegio, opcional)' });
  dr.cuerpo.append(h('p', { class: 'small muted' }, 'Días sin cole de los colegios de referencia (festivos, vacaciones escolares, lliure disposició, festa local…). La app propone los del calendario escolar oficial: valídalos (o descártalos) y solo los validados salen marcados en el calendario. Es información interna: no sale en los enlaces para familias.'), caja,
    h('div', { class: 'form-section' }, h('h3', {}, 'Añadir un colegio'), campo('Nombre', nombre, { full: true }), campo('Localidad', loc), campo('Web', web), ...(api.centrosLista().length > 1 ? [campo('Centro', cenC)] : []),
      h('button', { class: 'btn primary small', type: 'button', onclick: async () => { if (!nombre.value.trim() || !loc.value.trim()) { toast('Pon el nombre y la localidad.', 'error'); return; } if (!err(await supabase.from('ac_colegios_ref').insert({ nombre: nombre.value.trim(), localidad: loc.value.trim(), web: web.value.trim() || null, orden: lista.length + 1, centro_id: cenC.value || null }))) { nombre.value = ''; recarga(); } } }, 'Añadir colegio')));
  dr.pie.append(h('span'), h('button', { class: 'btn', type: 'button', onclick: () => { dr.cerrar(); alCerrar(); } }, 'Cerrar'));
  recarga();
}
