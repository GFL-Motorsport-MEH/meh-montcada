// Función PÚBLICA (verify_jwt = false) de las pruebas de nivel online (ALUMNOS · Business). La usa forms/prueba.html.
//  GET  ?t=<token>                       -> preguntas SIN las respuestas correctas
//  POST {t, respuestas, redaccion}       -> corrige en el servidor y guarda (una sola entrega); nunca devuelve la nota
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type P = { id: string; q: string; ops: string[]; k: number };
type Def = { uoe: P[]; read: { titulo: string; texto: string[]; preguntas: P[] }; listen: { titulo: string; guion: string; preguntas: P[] }[]; writing: string; speaking: string[] };
const sinK = (l: P[]) => l.map(({ id, q, ops }) => ({ id, q, ops }));

Deno.serve(async (req) => {
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'GET' && req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try {
    let body: { t?: string; respuestas?: Record<string, unknown>; redaccion?: unknown } = {};
    if (req.method === 'POST') { const raw = await req.text(); if (raw.length > 30000) return json({ error: 'Solicitud demasiado grande' }, 413); body = JSON.parse(raw); }
    const t = String((req.method === 'GET' ? new URL(req.url).searchParams.get('t') : body.t) || '');
    if (!UUID.test(t)) return json({ error: 'El enlace no es válido.' }, 404);
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: i } = await sb.from('al_business_intentos').select('id,business_id,estado,alumno_id,prueba:al_business_pruebas(titulo,definicion)').eq('token', t).maybeSingle();
    const prueba = i?.prueba as unknown as { titulo: string; definicion: Def } | null;
    if (!i || !prueba) return json({ error: 'El enlace no es válido o la prueba ya no está disponible.' }, 404);
    if (i.estado !== 'pendiente') return json({ entregada: true });
    const d = prueba.definicion;
    if (req.method === 'GET') {
      const { data: a } = await sb.from('ac_alumnos').select('nombre').eq('id', i.alumno_id).maybeSingle();
      return json({ titulo: prueba.titulo, nombre: a?.nombre || '', uoe: sinK(d.uoe), read: { ...d.read, preguntas: sinK(d.read.preguntas) },
        listen: d.listen.map((l) => ({ titulo: l.titulo, guion: l.guion, preguntas: sinK(l.preguntas) })), writing: d.writing });
    }
    const resp: Record<string, number> = {};
    const corrige = (l: P[]) => l.reduce((n, p) => {
      const v = body.respuestas?.[p.id];
      if (Number.isInteger(v) && (v as number) >= 0 && (v as number) < p.ops.length) { resp[p.id] = v as number; return n + (v === p.k ? 1 : 0); }
      return n;
    }, 0);
    const puntos = { uoe: corrige(d.uoe), read: corrige(d.read.preguntas), listen: corrige(d.listen.flatMap((l) => l.preguntas)) };
    const redaccion = typeof body.redaccion === 'string' ? body.redaccion.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, 4000) : '';
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
    const { data: ok, error } = await sb.from('al_business_intentos').update({ respuestas: resp, redaccion, puntos, estado: 'entregada', fecha: hoy, entregada_at: new Date().toISOString() })
      .eq('id', i.id).eq('estado', 'pendiente').select('id');
    if (error) return json({ error: 'No se ha podido guardar. Vuelve a intentarlo.' }, 500);
    if (ok?.length) await sb.from('al_business').update({ updated_at: new Date().toISOString() }).eq('id', i.business_id); // refresca la app en vivo
    return json({ ok: true });
  } catch (_e) {
    return json({ error: 'Solicitud no válida.' }, 400);
  }
});
