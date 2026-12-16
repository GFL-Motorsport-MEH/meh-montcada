// Colegios de referencia por localidad y sus días sin cole. Capa informativa del calendario (no sale en los enlaces públicos).
import { h, clear, toast, confirmar } from '../ui.js';
import { supabase } from '../db.js';
import { campo, sel, txt, fecha, drawer } from './kit.js';

export const cortoCole = (n) => String(n || '').replace(/^(Escola|Col·legi|Colegio|CEIP|CEI)\s+/i, '').trim();
const largoF = (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export async function cargarColegios(ini, fin) {
  try {
    const [c, d] = await Promise.all([
      supabase.from('ac_colegios_ref').select('*').order('localidad').order('orden'),
      supabase.from('ac_colegio_dias').select('*').order('fecha'),
    ]);
    if (c.error || d.error) return { colegios: [], dias: [] }; // sin migración o sin permiso: el calendario sigue funcionando
    return { colegios: c.data || [], dias: (d.data || []).filter((x) => x.fecha >= ini && x.fecha <= fin) };
  } catch { return { colegios: [], dias: [] }; }
}

export function gestionarColegios({ colegios, ini, fin, alCerrar }) {
  const dr = drawer({ titulo: 'Colegios de referencia', ancho: 600 });
  const caja = h('div');
  let lista = colegios.map((x) => ({ ...x }));
  let dias = [];
  const recarga = async () => {
    const r = await cargarColegios(ini, fin); lista = r.colegios; dias = r.dias; pintar();
  };
  const err = (r) => { if (r.error) { toast(r.error.message, 'error'); return true; } return false; };
  function pintar() {
    clear(caja, lista.map((c) => {
      const mios = dias.filter((x) => x.colegio_id === c.id);
      const desde = fecha(''); const hasta = fecha(''); const motivo = txt('', { placeholder: 'Lliure disposició, festa local…' });
      return h('div', { class: 'form-section' },
        h('div', { class: 'ac-fila' }, h('strong', {}, c.nombre), h('span', { class: 'muted small' }, c.localidad),
          c.web ? h('a', { class: 'small', href: c.web, target: '_blank', rel: 'noopener noreferrer' }, 'web del colegio ↗') : null,
          h('button', { class: 'btn small ghost', type: 'button', onclick: async () => { if (!await confirmar({ titulo: 'Quitar colegio', texto: `Se quita «${c.nombre}» y sus días sin cole.`, ok: 'Quitar' })) return; if (!err(await supabase.from('ac_colegios_ref').delete().eq('id', c.id))) recarga(); } }, 'Quitar')),
        mios.length ? h('div', { class: 'small' }, mios.map((x) => h('span', { class: 'ac-chip' }, `${largoF(x.fecha)}${x.motivo ? ' · ' + x.motivo : ''} `,
          h('button', { class: 'btn small ghost', type: 'button', title: 'Quitar este día', onclick: async () => { if (!err(await supabase.from('ac_colegio_dias').delete().eq('id', x.id))) recarga(); } }, '×'), ' '))) : h('div', { class: 'small muted' }, 'Sin días sin cole este curso.'),
        h('div', { class: 'ac-fila' }, campo('Desde', desde), campo('Hasta (opcional)', hasta), campo('Motivo', motivo),
          h('button', { class: 'btn small', type: 'button', onclick: async () => {
            const a = desde.value; const b = hasta.value || a;
            if (!a || b < a) { toast('Indica el día (o un «Hasta» posterior al «Desde»).', 'error'); return; }
            const filas = []; for (let f = a, n = 0; f <= b && n < 60; n++) { const dsem = (new Date(`${f}T00:00:00Z`).getUTCDay() + 6) % 7; if (b === a || dsem < 5) filas.push({ colegio_id: c.id, fecha: f, motivo: motivo.value.trim() || null }); const t = new Date(`${f}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); f = t.toISOString().slice(0, 10); }
            if (!err(await supabase.from('ac_colegio_dias').upsert(filas, { onConflict: 'colegio_id,fecha' }))) { toast('Días guardados'); recarga(); }
          } }, 'Añadir días')));
    }));
  }
  const nombre = txt('', { placeholder: 'Nombre del colegio' }); const loc = txt('', { placeholder: 'Localidad' }); const web = txt('', { placeholder: 'https://… (calendario del colegio, opcional)' });
  dr.cuerpo.append(h('p', { class: 'small muted' }, 'Apunta aquí los días sin cole de cada colegio (lliure disposició, festa local…) mirando el calendario que publica cada centro. Salen marcados en el calendario como información interna: no aparecen en los enlaces para familias.'), caja,
    h('div', { class: 'form-section' }, h('h3', {}, 'Añadir un colegio'), campo('Nombre', nombre, { full: true }), campo('Localidad', loc), campo('Web', web),
      h('button', { class: 'btn primary small', type: 'button', onclick: async () => { if (!nombre.value.trim() || !loc.value.trim()) { toast('Pon el nombre y la localidad.', 'error'); return; } if (!err(await supabase.from('ac_colegios_ref').insert({ nombre: nombre.value.trim(), localidad: loc.value.trim(), web: web.value.trim() || null, orden: lista.length + 1 }))) { nombre.value = ''; recarga(); } } }, 'Añadir colegio')));
  dr.pie.append(h('span'), h('button', { class: 'btn', type: 'button', onclick: () => { dr.cerrar(); alCerrar(); } }, 'Cerrar'));
  recarga();
}
