// Configuración › Avisos por email: el resumen diario de cada persona (formaciones y eventos, tutorías y reuniones).
// El envío lo hace la función «avisos-email» (programada cada hora de lunes a viernes); aquí se activa, se elige la hora
// y se puede ver cómo sería el email o mandarse una prueba. Administración activa y revisa el de todo el equipo.
import { h, clear, toast, fmtFechaHora } from '../ui.js';
import { supabase } from '../db.js';
import { drawer } from '../academia/kit.js';

const TIPOS = [['formaciones', 'Formaciones y eventos (asignados, por confirmar asistencia y del calendario del equipo)'], ['citas', 'Tutorías y reuniones (hoy y mañana)']];
const HORAS = [6, 7, 8, 9, 10, 12, 14, 16, 18, 20];
const ok = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };
const llamar = async (cuerpo) => { const { data, error } = await supabase.functions.invoke('avisos-email', { body: cuerpo }); if (error) throw new Error(error.message || 'No responde el servicio de avisos'); if (data?.error) throw new Error(data.error); return data; };

function verEmail(userId, nombre) {
  const d = drawer({ titulo: `Email de hoy${nombre ? ' · ' + nombre : ''}`, ancho: 680 });
  d.cuerpo.append(h('p', { class: 'small muted' }, 'Cargando…'));
  llamar({ accion: 'vista_previa', user_id: userId }).then((r) => {
    clear(d.cuerpo,
      !r.clave_configurada ? h('div', { class: 'banner warn' }, 'Todavía no se envía nada: falta conectar el servicio de correo (Resend). Esto es solo cómo quedaría.') : null,
      r.vacio ? h('div', { class: 'banner' }, 'Hoy no hay nada que contar: ese día no se enviaría el email.') : null,
      h('div', { class: 'small muted' }, `Asunto: ${r.asunto}`),
      h('iframe', { title: 'Vista previa del email', sandbox: '', srcdoc: r.html, style: 'width:100%; height:60vh; border:1px solid #e3e6ea; border-radius:8px; background:#fff' }));
  }).catch((ex) => clear(d.cuerpo, h('div', { class: 'banner error' }, ex.message)));
  d.pie.append(h('span'), h('button', { class: 'btn', type: 'button', onclick: () => d.cerrar() }, 'Cerrar'));
}

export async function seccionAvisos(ctx) {
  const yo = ctx.state.perfil;
  const caja = h('div', { class: 'card aj-card' }, h('h3', { class: 'sub-titulo' }, 'Avisos por email'), h('p', { class: 'small muted' }, 'Cargando…'));
  const pintar = async () => {
    let confs = []; let gente = []; let log = [];
    try {
      confs = ok(await supabase.from('avisos_config').select('*'));
      log = ok(await supabase.from('avisos_log').select('user_id,tipo,ok,detalle,enviado_el').order('enviado_el', { ascending: false }).range(0, 299));
      if (ctx.esAdmin()) gente = ok(await supabase.from('profiles').select('id,nombre,email,activo,rol').eq('activo', true).order('nombre'));
    } catch (ex) { clear(caja, h('h3', { class: 'sub-titulo' }, 'Avisos por email'), h('div', { class: 'banner error' }, ex.message)); return; }
    const confDe = (id) => confs.find((c) => c.user_id === id);
    const guardar = async (id, parche) => {
      const c = confDe(id);
      try {
        const fila = c ? { ...parche, updated_at: new Date().toISOString() } : { user_id: id, resumen_diario: false, ...parche };
        if (c) ok(await supabase.from('avisos_config').update(fila).eq('user_id', id)); else ok(await supabase.from('avisos_config').insert(fila));
        toast('Guardado'); pintar();
      } catch (ex) { toast(ex.message, 'error'); }
    };
    const mia = confDe(yo.id);
    const activo = !!mia?.resumen_diario; const tipos = mia?.tipos || {};
    const ultimo = (id) => log.find((l) => l.user_id === id);
    const u0 = ultimo(yo.id);
    const mio = h('div', {},
      h('div', { class: 'aj-linea' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: activo, onchange: (e) => guardar(yo.id, { resumen_diario: e.target.checked }) }), ' Recibir mi resumen diario por email')),
      h('div', { class: 'aj-linea' }, h('label', {}, 'Enviar a '), h('input', { type: 'email', value: mia?.email || '', placeholder: yo.email || 'tu email', 'aria-label': 'Email para los avisos', onchange: (e) => guardar(yo.id, { email: e.target.value.trim() || null }) }),
        h('label', {}, ' a las '), h('select', { 'aria-label': 'Hora del resumen', onchange: (e) => guardar(yo.id, { hora_resumen: Number(e.target.value) }) }, HORAS.map((x) => h('option', { value: x, selected: (mia?.hora_resumen ?? 8) === x }, `${x}:00`)))),
      h('div', { class: 'aj-linea' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: mia?.solo_laborables ?? true, onchange: (e) => guardar(yo.id, { solo_laborables: e.target.checked }) }), ' Solo días laborables (no fines de semana ni festivos)')),
      h('div', { class: 'aj-linea small' }, 'Qué incluye:', TIPOS.map(([k, t]) => h('label', { class: 'check', style: 'display:block; margin-left:12px' }, h('input', { type: 'checkbox', checked: tipos[k] !== false, onchange: (e) => guardar(yo.id, { tipos: { ...tipos, [k]: e.target.checked } }) }), ' ', t))),
      h('div', { class: 'aj-linea' },
        h('button', { class: 'btn small', type: 'button', onclick: () => verEmail(yo.id) }, 'Ver cómo sería mi email de hoy'),
        h('button', { class: 'btn small ghost', type: 'button', onclick: async (e) => { e.target.disabled = true; try { const r = await llamar({ accion: 'probar' }); toast(r.ok ? 'Prueba enviada: mira tu correo' : r.detalle, r.ok ? 'ok' : 'error'); pintar(); } catch (ex) { toast(ex.message, 'error'); } e.target.disabled = false; } }, 'Enviarme una prueba')),
      h('p', { class: 'small muted' }, 'Solo se envía si ese día hay algo que contar. ', u0 ? `Último: ${fmtFechaHora(u0.enviado_el)} · ${u0.ok ? 'enviado' : 'no enviado'} (${u0.detalle || u0.tipo})` : 'Aún no se ha enviado ninguno.'));
    const equipo = ctx.esAdmin() ? h('div', {}, h('h4', {}, 'Equipo'), h('p', { class: 'small muted' }, 'Activa el resumen a cada persona. Empezamos por el equipo; las familias irán más adelante.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, h('thead', {}, h('tr', {}, ['Persona', 'Resumen', 'Email', 'Hora', 'Último envío', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, gente.map((p) => { const c = confDe(p.id); const u = ultimo(p.id);
          return h('tr', {}, h('td', {}, p.nombre || p.email),
            h('td', {}, h('input', { type: 'checkbox', checked: !!c?.resumen_diario, 'aria-label': `Resumen diario de ${p.nombre}`, onchange: (e) => guardar(p.id, { resumen_diario: e.target.checked }) })),
            h('td', { class: 'small' }, c?.email || p.email || h('span', { class: 'muted' }, 'sin email')),
            h('td', {}, `${c?.hora_resumen ?? 8}:00`),
            h('td', { class: 'small' }, u ? `${fmtFechaHora(u.enviado_el)} · ${u.ok ? '✓' : '✗ ' + (u.detalle || '')}` : '—'),
            h('td', {}, h('button', { class: 'btn small ghost', type: 'button', onclick: () => verEmail(p.id, p.nombre) }, 'Ver')));
        }))))) : null;
    clear(caja, h('h3', { class: 'sub-titulo' }, 'Avisos por email'),
      h('p', { class: 'small muted' }, 'Un email al día con tus formaciones y eventos, lo que tienes que confirmar y tus tutorías y reuniones. Pronto: más avisos y recordatorios.'), mio, equipo);
  };
  await pintar();
  return caja;
}
