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
      !r.clave_configurada ? h('div', { class: 'banner warn' }, 'Todavía no se envía nada: falta conectar el correo del centro. Esto es solo cómo quedaría.') : null,
      r.vacio ? h('div', { class: 'banner' }, 'Hoy no hay nada que contar: ese día no se enviaría el email.') : null,
      h('div', { class: 'small muted' }, `Asunto: ${r.asunto}`),
      h('iframe', { title: 'Vista previa del email', sandbox: '', srcdoc: r.html, style: 'width:100%; height:60vh; border:1px solid #e3e6ea; border-radius:8px; background:#fff' }));
  }).catch((ex) => clear(d.cuerpo, h('div', { class: 'banner error' }, ex.message)));
  d.pie.append(h('span'), h('button', { class: 'btn', type: 'button', onclick: () => d.cerrar() }, 'Cerrar'));
}

// ---- reglas de aviso (qué pasa → a quién → cuándo → con qué texto) ----
// Cada evento con sus {{campos}} disponibles. Para añadir uno: trigger que llame a avisos_evento('nombre', datos, afectado) y una línea aquí.
export const EVENTOS = {
  formulario_respuesta: { nombre: 'Nueva respuesta de un formulario', campos: ['formulario', 'nombre', 'email', 'fecha', 'origen'], filtro: 'formulario' },
  tutoria_solicitud: { nombre: 'Nueva solicitud de tutoría (familias)', campos: ['alumno', 'adulto', 'email', 'tema', 'fecha'] },
  evento_asignado: { nombre: 'Formación o evento asignado a alguien', campos: ['titulo', 'tipo', 'fecha', 'hora', 'lugar'], afectado: 'La persona asignada' },
  horario_incorrecto: { nombre: 'Una profesora avisa de que su horario no es correcto (Teachers)', campos: ['persona', 'texto', 'fecha'], afectado: 'La persona que avisa' },
};
const ROLES = [['admin', 'Administración'], ['direccion', 'Dirección'], ['coordinacion', 'Coordinación'], ['profesora', 'Profesoras']];

function editarRegla(r, { gente, formularios, alGuardar }) {
  const d = drawer({ titulo: r ? `Aviso · ${r.nombre}` : 'Nuevo aviso', ancho: 620 });
  const dest = { usuarios: [], roles: [], emails: [], afectado: false, ...(r?.destinatarios || {}) };
  const F = {
    nombre: h('input', { type: 'text', value: r?.nombre || '', placeholder: 'p. ej. Respuestas de la prematrícula a coordinación' }),
    evento: h('select', {}, Object.entries(EVENTOS).map(([k, e]) => h('option', { value: k, selected: (r?.evento || 'formulario_respuesta') === k }, e.nombre))),
    modo: h('select', {}, h('option', { value: 'al_momento', selected: (r?.modo || 'al_momento') === 'al_momento' }, 'Al momento (se revisa cada 5 minutos)'), h('option', { value: 'resumen', selected: r?.modo === 'resumen' }, 'Dentro del resumen diario de cada persona')),
    asunto: h('input', { type: 'text', value: r?.asunto || '' }),
    cuerpo: h('textarea', { rows: 5 }, r?.cuerpo || ''),
    emails: h('input', { type: 'text', value: (dest.emails || []).join(', '), placeholder: 'otros emails, separados por comas' }),
    activo: h('input', { type: 'checkbox', checked: r ? r.activo : true }),
  };
  const zona = h('div');
  const pintarZona = () => {
    const ev = EVENTOS[F.evento.value];
    const selForm = ev.filtro === 'formulario' ? h('select', { 'aria-label': 'Qué formulario' }, h('option', { value: '' }, 'Todos los formularios'), formularios.map((f) => h('option', { value: f.id, selected: r?.filtro?.formulario_id === f.id }, f.titulo))) : null;
    zona.filtro = selForm;
    zona.afectado = ev.afectado ? h('input', { type: 'checkbox', checked: !!dest.afectado }) : null;
    zona.roles = ROLES.map(([k, t]) => h('label', { class: 'check small', style: 'margin-right:10px' }, h('input', { type: 'checkbox', value: k, checked: (dest.roles || []).includes(k) }), ' ', t));
    zona.usuarios = gente.map((p) => h('label', { class: 'check small', style: 'display:inline-block; width:48%' }, h('input', { type: 'checkbox', value: p.id, checked: (dest.usuarios || []).includes(p.id) }), ' ', p.nombre || p.email));
    clear(zona,
      selForm ? h('label', { class: 'field full' }, h('span', {}, 'Qué formulario'), selForm) : null,
      h('div', { class: 'full' }, h('strong', { class: 'small' }, 'A quién le llega'),
        zona.afectado ? h('div', {}, h('label', { class: 'check small' }, zona.afectado, ' ', ev.afectado)) : null,
        h('div', {}, zona.roles), h('details', { open: (dest.usuarios || []).length > 0 }, h('summary', { class: 'small' }, 'Personas concretas'), h('div', {}, zona.usuarios))),
      h('p', { class: 'small muted full' }, 'Campos que puedes usar en el asunto y el texto: ', ev.campos.map((c) => h('code', { style: 'margin-right:6px' }, `{{${c}}}`))));
  };
  F.evento.onchange = pintarZona; pintarZona();
  d.cuerpo.append(h('div', { class: 'form-grid' },
    h('label', { class: 'field full' }, h('span', {}, 'Nombre del aviso'), F.nombre),
    h('label', { class: 'field full' }, h('span', {}, 'Cuando pase esto'), F.evento),
    zona,
    h('label', { class: 'field full' }, h('span', {}, 'Emails sueltos (opcional)'), F.emails),
    h('label', { class: 'field full' }, h('span', {}, 'Cuándo se envía'), F.modo),
    h('label', { class: 'field full' }, h('span', {}, 'Asunto (vacío = automático)'), F.asunto),
    h('label', { class: 'field full' }, h('span', {}, 'Texto (vacío = todos los datos)'), F.cuerpo),
    h('label', { class: 'check full' }, F.activo, ' Activo')));
  const guardar = async () => {
    const marcados = (l) => (l || []).filter((x) => x.querySelector('input').checked).map((x) => x.querySelector('input').value);
    const fila = { nombre: F.nombre.value.trim() || EVENTOS[F.evento.value].nombre, evento: F.evento.value, modo: F.modo.value, activo: F.activo.checked,
      asunto: F.asunto.value.trim() || null, cuerpo: F.cuerpo.value.trim() || null,
      filtro: zona.filtro?.value ? { formulario_id: zona.filtro.value } : {},
      destinatarios: { roles: marcados(zona.roles), usuarios: marcados(zona.usuarios), emails: F.emails.value.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)), afectado: !!zona.afectado?.checked } };
    if (!fila.destinatarios.roles.length && !fila.destinatarios.usuarios.length && !fila.destinatarios.emails.length && !fila.destinatarios.afectado) { toast('Elige a quién le llega.', 'error'); return; }
    try { if (r) ok(await supabase.from('avisos_reglas').update(fila).eq('id', r.id)); else ok(await supabase.from('avisos_reglas').insert(fila)); toast('Aviso guardado'); d.cerrar(); alGuardar(); } catch (ex) { toast(ex.message, 'error'); }
  };
  d.pie.append(r ? h('button', { class: 'btn ghost danger', type: 'button', onclick: async () => { if (!confirm(`¿Borrar el aviso «${r.nombre}»?`)) return; try { ok(await supabase.from('avisos_reglas').delete().eq('id', r.id)); d.cerrar(); alGuardar(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Borrar') : h('span'),
    h('button', { class: 'btn primary', type: 'button', onclick: guardar }, 'Guardar'));
}

export async function seccionAvisos(ctx, { soloMio = false } = {}) {
  const yo = ctx.state.perfil;
  const caja = h('div', { class: 'card aj-card' }, h('h3', { class: 'sub-titulo' }, 'Avisos por email'), h('p', { class: 'small muted' }, 'Cargando…'));
  const pintar = async () => {
    let confs = []; let gente = []; let log = [];
    try {
      confs = ok(await supabase.from('avisos_config').select('*'));
      log = ok(await supabase.from('avisos_log').select('user_id,tipo,ok,detalle,enviado_el').order('enviado_el', { ascending: false }).range(0, 299));
      if (ctx.esAdmin()) gente = ok(await supabase.from('profiles').select('id,nombre,email,activo,rol').eq('activo', true).order('nombre'));
    } catch (ex) { clear(caja, h('h3', { class: 'sub-titulo' }, 'Avisos por email'), h('div', { class: 'banner error' }, ex.message)); return; }
    let estado = null; let reglas = []; let formularios = []; let cola = [];
    try { estado = await llamar({ accion: 'estado' }); } catch { estado = null; }
    if (ctx.esAdmin()) {
      try {
        reglas = ok(await supabase.from('avisos_reglas').select('*').order('created_at'));
        formularios = ok(await supabase.from('ac_formularios').select('id,titulo,plantilla').order('titulo')).filter((f) => !f.plantilla);
        cola = ok(await supabase.from('avisos_cola').select('evento,email,user_id,ok,detalle,creado_at,enviado_at').order('creado_at', { ascending: false }).range(0, 19));
      } catch { /* sin tablas de reglas todavía */ }
    }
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
    const enviarAhora = async (btn, p, email) => {
      if (!confirm(`¿Enviar ahora el resumen a ${p.nombre || email} (${email})?`)) return;
      btn.disabled = true;
      try {
        let r = await llamar({ accion: 'enviar_ahora', user_id: p.id });
        if (r.vacio && !r.ok) { if (!confirm(`${p.nombre || email} no tiene nada pendiente (ni formaciones, eventos, tutorías ni reuniones). ¿Se lo envío igualmente?`)) { btn.disabled = false; return; } r = await llamar({ accion: 'enviar_ahora', user_id: p.id, aunque_vacio: true }); }
        toast(r.ok ? `Resumen enviado a ${email}` : r.detalle, r.ok ? 'ok' : 'error'); pintar();
      } catch (ex) { toast(ex.message, 'error'); btn.disabled = false; }
    };
    const equipo = ctx.esAdmin() ? h('div', {}, h('h4', {}, 'Equipo'), h('p', { class: 'small muted' }, 'Activa el resumen diario a cada persona. Con «Enviar ahora» le mandas su resumen en el momento que quieras, aparte del diario.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, h('thead', {}, h('tr', {}, ['Persona', 'Resumen', 'Email', 'Hora', 'Último envío', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, gente.map((p) => { const c = confDe(p.id); const u = ultimo(p.id);
          return h('tr', {}, h('td', {}, p.nombre || p.email),
            h('td', {}, h('input', { type: 'checkbox', checked: !!c?.resumen_diario, 'aria-label': `Resumen diario de ${p.nombre}`, onchange: (e) => guardar(p.id, { resumen_diario: e.target.checked }) })),
            h('td', { class: 'small' }, c?.email || p.email || h('span', { class: 'muted' }, 'sin email')),
            h('td', {}, `${c?.hora_resumen ?? 8}:00`),
            h('td', { class: 'small' }, u ? `${fmtFechaHora(u.enviado_el)} · ${u.ok ? '✓' : '✗ ' + (u.detalle || '')}` : '—'),
            h('td', { style: 'white-space:nowrap' }, h('button', { class: 'btn small ghost', type: 'button', onclick: () => verEmail(p.id, p.nombre) }, 'Ver'), ' ',
              h('button', { class: 'btn small', type: 'button', disabled: !(c?.email || p.email), title: 'Le manda ahora su resumen, aparte del diario', onclick: (e) => enviarAhora(e.target, p, c?.email || p.email) }, 'Enviar ahora')));
        }))))) : null;
    const conectarCorreo = async () => {
      try { const { data, error } = await supabase.functions.invoke('onedrive', { body: { accion: 'iniciar', proposito: 'correo', volver: window.location.origin } }); if (error || data?.error) throw new Error(data?.error || error.message); window.location.href = data.url; } catch (ex) { toast('No se puede conectar: ' + ex.message, 'error'); }
    };
    const envio = h('div', { class: 'aj-linea ac-correo-envio' },
      estado?.gmail ? h('span', {}, '✓ Se envía desde ', h('strong', {}, estado.gmail), ' (Gmail)', estado.responder_a ? ` · las respuestas van a ${estado.responder_a}` : '', '.')
        : estado?.gmail_incompleto ? h('span', { class: 'aviso-texto' }, 'Gmail a medias: faltan GMAIL_USUARIO o GMAIL_CLAVE_APP en los secretos de Supabase.')
        : estado?.microsoft ? h('span', {}, '✓ Se envía desde ', h('strong', {}, estado.microsoft), ' (cuenta de Microsoft).')
        : estado?.resend ? h('span', {}, '✓ Se envía con Resend.')
        : h('span', { class: 'aviso-texto' }, 'Todavía no sale ningún email: falta conectar la cuenta de correo del centro.'),
      ctx.esAdmin() ? h('button', { class: 'btn small', type: 'button', title: 'Inicia sesión con la cuenta de Microsoft del centro (p. ej. montcada@myenglishhouseacademy.com) y acepta «Enviar correo como tú»', onclick: conectarCorreo }, estado?.microsoft ? 'Cambiar la cuenta de correo' : 'Conectar una cuenta de Microsoft') : null);
    const nomEv = (k) => EVENTOS[k]?.nombre || k;
    const aQuien = (r) => { const d = r.destinatarios || {}; return [d.afectado ? 'la persona afectada' : '', ...(d.roles || []).map((x) => (ROLES.find((y) => y[0] === x) || [, x])[1]), (d.usuarios || []).length ? `${d.usuarios.length} persona(s)` : '', ...(d.emails || [])].filter(Boolean).join(', '); };
    const reglasCaja = ctx.esAdmin() ? h('div', {}, h('h4', {}, 'Avisos automáticos'),
      h('p', { class: 'small muted' }, 'Qué pasa → a quién le llega → cuándo → con qué texto. Añade los que quieras; los formularios con «Avisar por correo a…» también avisan por aquí.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, h('thead', {}, h('tr', {}, ['', 'Aviso', 'Cuando pase', 'A quién', 'Cuándo', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, reglas.map((r) => h('tr', {},
          h('td', {}, h('input', { type: 'checkbox', checked: r.activo, 'aria-label': `Activar ${r.nombre}`, onchange: async (e) => { try { ok(await supabase.from('avisos_reglas').update({ activo: e.target.checked }).eq('id', r.id)); toast(e.target.checked ? 'Aviso activado' : 'Aviso apagado'); } catch (ex) { toast(ex.message, 'error'); } } })),
          h('td', {}, h('strong', {}, r.nombre)), h('td', { class: 'small' }, nomEv(r.evento)), h('td', { class: 'small' }, aQuien(r)), h('td', { class: 'small' }, r.modo === 'resumen' ? 'En el resumen diario' : 'Al momento'),
          h('td', {}, h('button', { class: 'btn small ghost', type: 'button', onclick: () => editarRegla(r, { gente, formularios, alGuardar: pintar }) }, 'Editar'),
            h('button', { class: 'btn small ghost', type: 'button', title: 'Te envía a ti un ejemplo de este aviso', onclick: async () => { try { const x = await llamar({ accion: 'probar_regla', regla_id: r.id }); toast(x.ok ? 'Ejemplo enviado a tu correo' : x.detalle, x.ok ? 'ok' : 'error'); } catch (ex) { toast(ex.message, 'error'); } } }, 'Probar'))))))),
      h('button', { class: 'btn small', type: 'button', style: 'margin-top:6px', onclick: () => editarRegla(null, { gente, formularios, alGuardar: pintar }) }, '+ Nuevo aviso'),
      cola.length ? h('details', { style: 'margin-top:8px' }, h('summary', { class: 'small' }, 'Últimos avisos'), h('ul', { class: 'small' }, cola.map((c) => h('li', {}, `${fmtFechaHora(c.creado_at)} · ${nomEv(c.evento)} → ${c.email || (gente.find((p) => p.id === c.user_id)?.nombre) || ''} · ${c.enviado_at ? (c.ok ? 'enviado' : 'no enviado: ' + (c.detalle || '')) : c.detalle ? 'reintentando: ' + c.detalle : 'pendiente'}`)))) : null) : null;
    if (soloMio) { clear(caja, h('h3', { class: 'sub-titulo' }, 'Mi resumen diario por email'), mio); return; }
    clear(caja, h('h3', { class: 'sub-titulo' }, 'Avisos por email'), envio,
      h('h4', {}, 'Mi resumen diario'), h('p', { class: 'small muted' }, 'Un email al día con tus formaciones y eventos, lo que tienes que confirmar, tus tutorías y reuniones y los avisos que vayan «en el resumen».'), mio, equipo, reglasCaja);
  };
  await pintar();
  return caja;
}
