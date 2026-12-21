// Botón «Proponer corrección» de Business: lanza la tarea de Claude que deja la propuesta del Writing.
// No usa la API de pago: gasta el uso del plan de Claude. Necesita el secreto CORRECCION_TOKEN (token del disparador API de la tarea).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const TAREA = 'trig_01PCeCnjvJqMHU4XmLxQ8mWh';
const ORIGENES = ['https://meh-montcada.netlify.app', 'https://prueba--meh-montcada.netlify.app', 'http://127.0.0.1:8765', 'http://localhost:8765'];
function cors(req: Request) {
  const o = req.headers.get('origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGENES.includes(o) ? o : ORIGENES[0], 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
}

Deno.serve(async (req) => {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...h, 'Content-Type': 'application/json' } });
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
    const { intento } = await req.json();
    // con la sesión del usuario (RLS): solo quien puede editar la prueba puede pedir la corrección
    const { data: it } = await sb.from('al_business_intentos').select('id,redaccion,propuesta').eq('id', String(intento || '')).maybeSingle();
    if (!it) return json({ error: 'No tienes acceso a esta prueba.' }, 403);
    if (!String(it.redaccion || '').trim()) return json({ error: 'No hay texto que corregir.' }, 400);
    const { data: puede } = await sb.from('al_business_intentos').update({ propuesta: it.propuesta }).eq('id', it.id).select('id');
    if (!puede?.length) return json({ error: 'No tienes permiso para corregir esta prueba.' }, 403);
    const token = Deno.env.get('CORRECCION_TOKEN');
    if (!token) return json({ error: 'Falta configurar CORRECCION_TOKEN en Supabase (Edge Functions → Secrets).' }, 503);
    // la tarea corrige los Writing sin propuesta: para repetir una, se borra la anterior
    if (it.propuesta) await sb.from('al_business_intentos').update({ propuesta: null }).eq('id', it.id);
    const r = await fetch(`https://api.anthropic.com/v1/claude_code/routines/${TAREA}/fire`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token.trim()}`, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'experimental-cc-routine-2026-04-01', 'content-type': 'application/json' },
    });
    if (!r.ok) {
      if (it.propuesta) await sb.from('al_business_intentos').update({ propuesta: it.propuesta }).eq('id', it.id);
      return json({ error: r.status === 429 ? 'Se ha alcanzado el límite de uso de Claude. Prueba más tarde.' : `No se ha podido iniciar la corrección (${r.status}).` }, 502);
    }
    return json({ ok: true });
  } catch (_e) {
    return json({ error: 'Solicitud no válida.' }, 400);
  }
});
