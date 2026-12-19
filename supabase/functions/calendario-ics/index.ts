import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

// Calendario .ics suscribible por capa (equipo / familias): festivos, vacaciones, fun days, camps, eventos, formaciones e hitos…
// Los cumpleaños de los alumnos NO salen aquí nunca (son datos de menores).
// GET ?t=<token>  -> solo las marcas cuya audiencia llega a esa capa. Las marcas «interno» no salen nunca.
// Sin verificación JWT: el token (uuid aleatorio) es el secreto; se puede quitar desde la app.

const NOMBRE: Record<string, string> = { festivo: 'Festivo', inicio_clases: 'Comienzo de clases', fun_day: 'Fun Day', storytime: 'Storytime', camp: 'Camp', tematica: 'Fecha temática', vacaciones: 'Vacaciones', sin_clase: 'Festivo', evento: 'Evento' };
const NOMBRE_EV: Record<string, string> = { formacion: 'Formación', evento: 'Evento', hito: 'Hito' };
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (l: string) => { const out: string[] = []; let s = l; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); } out.push(s); return out.join('\r\n'); };
const ymd = (f: string) => f.replace(/-/g, '');
const hhmmss = (t: string) => t.replace(/:/g, '').slice(0, 6).padEnd(6, '0');
// una hora más tarde (tope 23:59:59) para eventos con hora de inicio pero sin hora de fin
const masUnaHora = (t: string) => { const h = Number(t.slice(0, 2)); return h >= 23 ? '235959' : String(h + 1).padStart(2, '0') + t.slice(3, 5).padEnd(2, '0') + '00'; };
const mas1 = (f: string) => { const d = new Date(f + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get('t') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response('Not found', { status: 404 });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: feed } = await sb.from('ac_calendario_feeds').select('nombre,audiencia,centro_id').eq('token', token).maybeSingle();
  if (!feed) return new Response('Not found', { status: 404 });
  const audiencias = feed.audiencia === 'equipo' ? ['equipo', 'familias'] : ['familias'];
  const desde = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  // calendario por centro (0188): un enlace de un centro enseña lo suyo y lo común; uno sin centro, todo
  const porCentro = (q: any) => (feed.centro_id ? q.or(`centro_id.is.null,centro_id.eq.${feed.centro_id}`) : q);
  const { data } = await porCentro(sb.from('ac_calendario_marcas').select('fecha,tipo,nombre').in('audiencia', audiencias)).gte('fecha', desde).order('tipo').order('nombre').order('fecha').limit(5000);
  const { data: eventos } = await porCentro(sb.from('ac_calendario_eventos').select('id,tipo,titulo,fecha,fecha_fin,hora_inicio,hora_fin,lugar,descripcion').in('audiencia', audiencias)).gte('fecha', desde).order('fecha').limit(2000);
  // días naturales seguidos con el mismo tipo y nombre -> un solo evento
  const tramos: { desde: string; hasta: string; tipo: string; nombre: string }[] = [];
  for (const m of data ?? []) {
    const t = tramos[tramos.length - 1]; const nom = m.nombre ?? '';
    if (t && t.tipo === m.tipo && t.nombre === nom && (mas1(t.hasta) === m.fecha || t.hasta === m.fecha)) t.hasta = m.fecha; // mismo día en los dos centros -> una vez
    else tramos.push({ desde: m.fecha, hasta: m.fecha, tipo: m.tipo, nombre: nom });
  }
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//My English House//Calendario//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    fold('X-WR-CALNAME:' + esc('My English House · ' + feed.nombre)), 'X-WR-TIMEZONE:Europe/Madrid', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  for (const t of tramos) {
    const titulo = t.nombre || NOMBRE[t.tipo] || t.tipo;
    L.push('BEGIN:VEVENT', `UID:${t.tipo}-${ymd(t.desde)}-${ymd(t.hasta)}-${encodeURIComponent(t.nombre).slice(0, 40)}@calendario.myenglishhouse`, `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${ymd(t.desde)}`, `DTEND;VALUE=DATE:${ymd(mas1(t.hasta))}`, fold('SUMMARY:' + esc(titulo)), fold('DESCRIPTION:' + esc(NOMBRE[t.tipo] || t.tipo)), 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  for (const e of eventos ?? []) { // formaciones, eventos e hitos: pueden llevar hora, lugar y descripción
    const fin = e.fecha_fin ?? e.fecha;
    const L2 = ['BEGIN:VEVENT', `UID:ev-${e.id}@calendario.myenglishhouse`, `DTSTAMP:${now}`];
    if (e.hora_inicio) {
      const ini = hhmmss(e.hora_inicio); const fh = e.hora_fin ? hhmmss(e.hora_fin) : masUnaHora(e.hora_inicio);
      L2.push(`DTSTART;TZID=Europe/Madrid:${ymd(e.fecha)}T${ini}`, `DTEND;TZID=Europe/Madrid:${ymd(fin)}T${fh}`);
    } else L2.push(`DTSTART;VALUE=DATE:${ymd(e.fecha)}`, `DTEND;VALUE=DATE:${ymd(mas1(fin))}`);
    L2.push(fold('SUMMARY:' + esc(e.titulo)));
    const desc = [NOMBRE_EV[e.tipo] ?? e.tipo, e.descripcion].filter(Boolean).join('\n');
    L2.push(fold('DESCRIPTION:' + esc(desc)));
    if (e.lugar) L2.push(fold('LOCATION:' + esc(e.lugar)));
    L2.push('TRANSP:TRANSPARENT', 'END:VEVENT');
    L.push(...L2);
  }
  L.push('END:VCALENDAR');
  return new Response(L.join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'public, max-age=900', 'Content-Disposition': 'inline; filename="calendario-meh.ics"' } });
});
