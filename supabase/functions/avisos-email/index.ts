import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

// Avisos por email (resumen diario al equipo). Empieza con:
//  · Formaciones y eventos: los asignados a la persona en los próximos 7 días, los que tiene que confirmar que asistió
//    y lo del calendario del equipo de hoy y mañana.
//  · Tutorías y reuniones: las tutorías de la profesora de hoy y mañana, y las reuniones de hoy y mañana que le tocan.
// Un solo email por persona y día, y solo si hay algo. Solo a quien tenga el resumen activado (avisos_config).
//
// Llamadas:
//  · Programada (pg_cron cada hora, lunes a viernes): cabecera x-avisos-secreto. Envía a quien tenga su hora ahora (Madrid).
//  · Desde la app (JWT del usuario): { accion: 'vista_previa' | 'probar', user_id? (solo admin) }.
// Envío con Resend (secreto RESEND_API_KEY). Remitente: AVISOS_REMITENTE (si no, el de pruebas de Resend).
// Sin clave no se envía nada: queda en avisos_log como «no enviado».

const URL_APP = Deno.env.get('APP_URL') || 'https://meh-montcada.netlify.app';
const REMITENTE = Deno.env.get('AVISOS_REMITENTE') || 'My English House <onboarding@resend.dev>';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const NOMBRE_EV: Record<string, string> = { formacion: 'Formación', evento: 'Evento', hito: 'Hito' };
const NOMBRE_REU: Record<string, string> = { coordinacion: 'Reunión de coordinación', profesoras: 'Reunión de profesoras', otra: 'Reunión' };
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hhmm = (t?: string | null) => (t ? t.slice(0, 5) : '');

// fecha y hora de Madrid
function ahoraMadrid() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) % 24, finde: p.weekday === 'Sat' || p.weekday === 'Sun' };
}
const sumar = (f: string, n: number) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fechaLarga = (f: string) => { const d = new Date(f + 'T12:00:00Z'); return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; };
const cuando = (f: string, hoy: string) => (f === hoy ? 'Hoy' : f === sumar(hoy, 1) ? 'Mañana' : fechaLarga(f).replace(/^./, (c) => c.toUpperCase()));

type Linea = { titulo: string; detalle?: string; destacado?: boolean };
type Bloque = { titulo: string; lineas: Linea[]; nota?: string };

async function contenido(sb: ReturnType<typeof createClient>, perfil: { id: string; nombre: string; rol: string }, tipos: Record<string, boolean>, hoy: string) {
  const bloques: Bloque[] = [];
  const manana = sumar(hoy, 1); const semana = sumar(hoy, 7);
  if (tipos.formaciones !== false) {
    const { data: asig } = await sb.from('ac_evento_asignados').select('asistio, evento:ac_calendario_eventos(id,tipo,titulo,fecha,fecha_fin,hora_inicio,hora_fin,lugar,pide_asistencia)').eq('profile_id', perfil.id);
    const mios = (asig ?? []).filter((a: any) => a.evento);
    const proximos = mios.filter((a: any) => a.evento.fecha >= hoy && a.evento.fecha <= semana).sort((a: any, b: any) => a.evento.fecha.localeCompare(b.evento.fecha));
    const confirmar = mios.filter((a: any) => a.evento.pide_asistencia && a.asistio !== true && a.evento.fecha < hoy && a.evento.fecha >= sumar(hoy, -60));
    const ids = new Set(mios.map((a: any) => a.evento.id));
    const { data: equipo } = await sb.from('ac_calendario_eventos').select('id,tipo,titulo,fecha,hora_inicio,hora_fin,lugar').in('audiencia', ['equipo', 'familias']).gte('fecha', hoy).lte('fecha', manana).is('reunion_id', null).order('fecha');
    const lineas: Linea[] = [];
    for (const a of proximos as any[]) { const e = a.evento; lineas.push({ titulo: `${cuando(e.fecha, hoy)} · ${NOMBRE_EV[e.tipo] || 'Evento'}: ${e.titulo}`, detalle: [hhmm(e.hora_inicio) && `${hhmm(e.hora_inicio)}${e.hora_fin ? '–' + hhmm(e.hora_fin) : ''}`, e.lugar, e.pide_asistencia ? 'después marca «He asistido»' : ''].filter(Boolean).join(' · '), destacado: e.fecha === hoy }); }
    for (const e of (equipo ?? []) as any[]) if (!ids.has(e.id)) lineas.push({ titulo: `${cuando(e.fecha, hoy)} · ${NOMBRE_EV[e.tipo] || 'Evento'}: ${e.titulo}`, detalle: [hhmm(e.hora_inicio), e.lugar].filter(Boolean).join(' · '), destacado: e.fecha === hoy });
    if (lineas.length) bloques.push({ titulo: 'Formaciones y eventos', lineas });
    if (confirmar.length) bloques.push({ titulo: 'Falta que confirmes tu asistencia', nota: 'Entra en Tareas o en el Calendario y pulsa «He asistido».', lineas: (confirmar as any[]).map((a) => ({ titulo: `${a.evento.titulo}`, detalle: fechaLarga(a.evento.fecha) })) });
  }
  if (tipos.citas !== false) {
    const lineas: Linea[] = [];
    const { data: fichas } = await sb.from('ac_profesoras').select('id').eq('profile_id', perfil.id);
    const profIds = (fichas ?? []).map((f: any) => f.id);
    if (profIds.length) {
      const { data: tut } = await sb.from('ac_tutorias').select('fecha,hora,formato,motivo,estado,alumno:ac_alumnos(nombre,apellidos)').in('profesora_id', profIds).gte('fecha', hoy).lte('fecha', manana).order('fecha').order('hora');
      for (const t of (tut ?? []) as any[]) {
        if (['hecha', 'cancelada', 'anulada'].includes(String(t.estado || '').toLowerCase())) continue;
        lineas.push({ titulo: `${cuando(t.fecha, hoy)}${t.hora ? ' ' + hhmm(t.hora) : ''} · Tutoría de ${[t.alumno?.nombre, t.alumno?.apellidos].filter(Boolean).join(' ') || 'un alumno'}`, detalle: [t.formato, t.motivo ? String(t.motivo).slice(0, 140) : ''].filter(Boolean).join(' · '), destacado: t.fecha === hoy });
      }
    }
    // reuniones: coordinación y «otras» → dirección y coordinación; profesoras → además, quien da clase
    const direccion = ['admin', 'direccion', 'coordinacion'].includes(perfil.rol);
    const tiposReu = [...(direccion ? ['coordinacion', 'otra', 'profesoras'] : []), ...(profIds.length ? ['profesoras'] : [])];
    if (tiposReu.length) {
      const { data: reu } = await sb.from('ac_reuniones').select('id,tipo,fecha,titulo').in('tipo', [...new Set(tiposReu)]).gte('fecha', hoy).lte('fecha', manana).order('fecha');
      for (const r of (reu ?? []) as any[]) lineas.push({ titulo: `${cuando(r.fecha, hoy)} · ${NOMBRE_REU[r.tipo] || 'Reunión'}${r.titulo ? ': ' + r.titulo : ''}`, destacado: r.fecha === hoy });
    }
    if (lineas.length) bloques.push({ titulo: 'Tutorías y reuniones', lineas });
  }
  return bloques;
}

function armar(nombre: string, bloques: Bloque[], hoy: string) {
  const asunto = `My English House · Tu resumen del ${fechaLarga(hoy)}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1d2433">
<div style="max-width:600px;margin:0 auto;padding:20px">
<div style="background:#fff;border-radius:10px;padding:20px 22px;border:1px solid #e3e6ea">
<p style="margin:0 0 4px;font-size:13px;color:#667">My English House</p>
<h1 style="margin:0 0 14px;font-size:20px">Hola${nombre ? ', ' + esc(nombre.split(' ')[0]) : ''} 👋</h1>
<p style="margin:0 0 16px;font-size:14px">Esto es lo que tienes para ${esc(fechaLarga(hoy))} y los próximos días:</p>
${bloques.map((b) => `<h2 style="font-size:15px;margin:18px 0 6px;color:#3d4a6b">${esc(b.titulo)}</h2>
${b.nota ? `<p style="margin:0 0 6px;font-size:13px;color:#667">${esc(b.nota)}</p>` : ''}
<ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.5">${b.lineas.map((l) => `<li style="margin:0 0 4px">${l.destacado ? '<b>' : ''}${esc(l.titulo)}${l.destacado ? '</b>' : ''}${l.detalle ? `<br><span style="color:#667;font-size:13px">${esc(l.detalle)}</span>` : ''}</li>`).join('')}</ul>`).join('')}
<p style="margin:22px 0 0"><a href="${URL_APP}" style="background:#3d7bd9;color:#fff;text-decoration:none;padding:9px 14px;border-radius:6px;font-size:14px">Abrir la app</a></p>
</div>
<p style="font-size:11px;color:#889;margin:12px 4px">Recibes este resumen porque lo tienes activado en Configuración › Avisos por email. Puedes cambiarlo o quitarlo allí.</p>
</div></body></html>`;
  const texto = [`Hola${nombre ? ', ' + nombre.split(' ')[0] : ''}.`, `Esto es lo que tienes para ${fechaLarga(hoy)}:`, '',
    ...bloques.flatMap((b) => [b.titulo.toUpperCase(), ...(b.nota ? [b.nota] : []), ...b.lineas.map((l) => `- ${l.titulo}${l.detalle ? ` (${l.detalle})` : ''}`), '']), `Abrir la app: ${URL_APP}`].join('\n');
  return { asunto, html, texto };
}

async function enviar(to: string, asunto: string, html: string, texto: string) {
  const clave = Deno.env.get('RESEND_API_KEY');
  if (!clave) return { ok: false, detalle: 'Sin clave de Resend: no se ha enviado (falta configurarla).' };
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: REMITENTE, to: [to], subject: asunto, html, text: texto }) });
  const cuerpo = await r.text();
  return r.ok ? { ok: true, detalle: `Enviado a ${to}` } : { ok: false, detalle: `Resend ${r.status}: ${cuerpo.slice(0, 300)}` };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { fecha: hoy, hora, finde } = ahoraMadrid();

  // ---- programada (pg_cron) ----
  const secreto = req.headers.get('x-avisos-secreto');
  if (secreto) {
    const { data: vale } = await sb.rpc('avisos_comprobar_secreto', { p: secreto });
    if (!vale) return json({ error: 'no autorizado' }, 401);
    const { data: festivo } = await sb.from('ac_calendario_marcas').select('id').eq('fecha', hoy).in('tipo', ['festivo', 'vacaciones']).limit(1);
    const { data: confs } = await sb.from('avisos_config').select('*').eq('resumen_diario', true);
    const res: unknown[] = [];
    for (const c of (confs ?? []) as any[]) {
      if ((c.hora_resumen ?? 8) !== hora) continue;
      if ((c.solo_laborables ?? true) && (finde || (festivo ?? []).length)) continue;
      const clave = `resumen:${hoy}`;
      const { data: ya } = await sb.from('avisos_log').select('id').eq('user_id', c.user_id).eq('clave', clave).eq('ok', true).limit(1);
      if ((ya ?? []).length) continue;
      const { data: p } = await sb.from('profiles').select('id,nombre,rol,email,activo').eq('id', c.user_id).maybeSingle();
      const to = c.email || p?.email;
      if (!p?.activo || !to) continue;
      const bloques = await contenido(sb, p, c.tipos || {}, hoy);
      if (!bloques.length) continue; // nada que contar: no se manda
      const m = armar(p.nombre, bloques, hoy);
      const r = await enviar(to, m.asunto, m.html, m.texto);
      await sb.from('avisos_log').insert({ user_id: c.user_id, tipo: 'resumen', clave, ok: r.ok, detalle: r.detalle });
      res.push({ user: c.user_id, ...r });
    }
    return json({ hoy, hora, enviados: res });
  }

  // ---- desde la app ----
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await sb.auth.getUser(token);
  if (!u?.user) return json({ error: 'Hay que entrar en la app' }, 401);
  const { data: yo } = await sb.from('profiles').select('id,nombre,rol,email,activo').eq('id', u.user.id).maybeSingle();
  if (!yo?.activo) return json({ error: 'Usuario no activo' }, 403);
  const body = await req.json().catch(() => ({}));
  const otro = body.user_id && body.user_id !== yo.id;
  if (otro && yo.rol !== 'admin') return json({ error: 'Solo administración puede ver el de otra persona' }, 403);
  const { data: p } = otro ? await sb.from('profiles').select('id,nombre,rol,email,activo').eq('id', body.user_id).maybeSingle() : { data: yo };
  if (!p) return json({ error: 'No existe' }, 404);
  const { data: c } = await sb.from('avisos_config').select('*').eq('user_id', p.id).maybeSingle();
  const tipos = { ...(c?.tipos || {}), ...(body.tipos || {}) };
  const bloques = await contenido(sb, p, tipos, hoy);
  const m = armar(p.nombre, bloques.length ? bloques : [{ titulo: 'Nada pendiente', lineas: [{ titulo: 'Hoy no hay formaciones, eventos, tutorías ni reuniones. Este día no se enviaría el email.' }] }], hoy);
  if (body.accion === 'probar') {
    const to = c?.email || p.email;
    if (!to) return json({ error: 'No hay email al que enviar' }, 400);
    const r = await enviar(to, '[Prueba] ' + m.asunto, m.html, m.texto);
    await sb.from('avisos_log').insert({ user_id: p.id, tipo: 'prueba', clave: `prueba:${Date.now()}`, ok: r.ok, detalle: r.detalle });
    return json({ ...r, vacio: !bloques.length });
  }
  return json({ asunto: m.asunto, html: m.html, vacio: !bloques.length, clave_configurada: !!Deno.env.get('RESEND_API_KEY'), remitente: REMITENTE });
});
