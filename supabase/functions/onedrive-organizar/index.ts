// Ordena archivos dentro de «MEH/1. Gestion Academica/0. MEH Montcada/Autorizaciones» (carpetas por alumno, renombrar DNI).
// SOLO desde el servidor (pg_net con el secreto del Vault, cabecera x-avisos-secreto). Nunca borra nada y no sale de esa carpeta.
// Acciones (POST JSON):
//   carpeta { padre, nombre } -> { id, nombre, nueva }   crea la subcarpeta (o devuelve la que ya existe con ese nombre)
//   mover   { item, padre, nombre? } -> { id, nombre }   mueve (y renombra) un archivo; si el nombre existe, OneDrive lo renombra
//   copiar  { item, padre, nombre? } -> { ok }           copia un archivo (para el DNI de hermanos)
//   hijos   { item } -> { lista }                        contenido de una carpeta
//   lote    { carpetas:[{ padre, nombre, archivos:[{ item, accion:'mover'|'copiar', nombre? }] }] } -> { resultados }  en orden, uno detrás de otro
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'Files.ReadWrite offline_access User.Read';
const BASE = 'MEH/1. Gestion Academica/0. MEH Montcada/Autorizaciones';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

let tk = '';
async function token() {
  if (tk) return tk;
  const { data } = await admin.from('onedrive_conexion').select('refresh_token').eq('id', 1).maybeSingle();
  if (!data?.refresh_token) throw new Error('OneDrive no está conectado.');
  const r = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ client_id: Deno.env.get('MS_CLIENT_ID') || '', client_secret: Deno.env.get('MS_CLIENT_SECRET') || '', grant_type: 'refresh_token', refresh_token: data.refresh_token, scope: SCOPE }) });
  const j = await r.json();
  if (!r.ok) throw new Error('Microsoft: ' + (j.error_description || j.error));
  if (j.refresh_token) await admin.from('onedrive_conexion').update({ refresh_token: j.refresh_token, updated_at: new Date().toISOString() }).eq('id', 1);
  return (tk = j.access_token);
}
async function graph(path: string, init: RequestInit = {}) {
  const r = await fetch(GRAPH + path, { ...init, headers: { Authorization: 'Bearer ' + await token(), ...(init.headers || {}) } });
  if (!r.ok && r.status !== 202 && r.status !== 204) throw new Error('OneDrive ' + r.status + ': ' + (await r.text()).slice(0, 200));
  return r;
}
const rutaDe = (it: any) => { let p = String(it?.parentReference?.path || ''); try { p = decodeURIComponent(p); } catch { /* */ } p = p.replace(/^\/drive\/root:?\/?/, ''); return (p ? p + '/' : '') + it.name; };
// el elemento tiene que estar dentro de BASE (o ser BASE)
async function dentro(id: string) {
  if (!/^[\w!\-]+$/.test(id)) throw new Error('Identificador no válido.');
  const it = await (await graph(`/me/drive/items/${encodeURIComponent(id)}?select=id,name,folder,file,parentReference`)).json();
  const r = rutaDe(it);
  if (r !== BASE && !r.startsWith(BASE + '/')) throw new Error('Fuera de Autorizaciones: ' + r);
  return it;
}
const limpio = (s: string) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 200);

async function crearCarpeta(padre: string, nombreCrudo: string) {
  const p = await dentro(padre); if (!p.folder) throw new Error('El padre no es carpeta.');
  const nombre = limpio(nombreCrudo); if (!nombre) throw new Error('Nombre vacío.');
  const j = await (await graph(`/me/drive/items/${encodeURIComponent(p.id)}/children?$top=500&$select=id,name,folder`)).json();
  const ya = (j.value || []).find((x: any) => x.folder && x.name.toLowerCase() === nombre.toLowerCase());
  if (ya) return { id: ya.id, nombre: ya.name, nueva: false };
  const it = await (await graph(`/me/drive/items/${encodeURIComponent(p.id)}/children`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nombre, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }) })).json();
  return { id: it.id, nombre: it.name, nueva: true };
}
async function moverCopiar(accion: string, item: string, padre: string, nombre?: string) {
  const f = await dentro(item); if (!f.file) throw new Error('No es un archivo.');
  const p = await dentro(padre); if (!p.folder) throw new Error('El destino no es carpeta.');
  const cuerpo: any = { parentReference: { id: p.id } }; if (nombre) cuerpo.name = limpio(nombre);
  if (accion === 'mover') {
    const it = await (await graph(`/me/drive/items/${encodeURIComponent(f.id)}?@microsoft.graph.conflictBehavior=rename`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();
    return { id: it.id, nombre: it.name };
  }
  await graph(`/me/drive/items/${encodeURIComponent(f.id)}/copy?@microsoft.graph.conflictBehavior=rename`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  return { copiado: true };
}

Deno.serve(async (req) => {
  try {
    const secreto = req.headers.get('x-avisos-secreto');
    if (!secreto) return json({ error: 'no autorizado' }, 401);
    const { data: vale } = await admin.rpc('avisos_comprobar_secreto', { p: secreto });
    if (!vale) return json({ error: 'no autorizado' }, 401);
    const b = await req.json().catch(() => ({}));
    if (b.accion === 'lote') {
      const resultados: any[] = [];
      for (const c of (Array.isArray(b.carpetas) ? b.carpetas : []).slice(0, 60)) {
        const r: any = { carpeta: c.nombre, archivos: [] };
        try {
          const car = await crearCarpeta(String(c.padre), String(c.nombre)); r.id = car.id; r.nueva = car.nueva;
          for (const a of c.archivos || []) {
            try { r.archivos.push({ item: a.item, ...(await moverCopiar(a.accion === 'copiar' ? 'copiar' : 'mover', String(a.item), car.id, a.nombre)) }); }
            catch (e) { r.archivos.push({ item: a.item, error: String((e as Error).message || e) }); }
          }
        } catch (e) { r.error = String((e as Error).message || e); }
        resultados.push(r);
      }
      return json({ resultados });
    }
    if (b.accion === 'hijos') {
      const c = await dentro(String(b.item)); if (!c.folder) return json({ error: 'No es carpeta.' }, 400);
      const j = await (await graph(`/me/drive/items/${encodeURIComponent(c.id)}/children?$top=500&$select=id,name,folder,file`)).json();
      return json({ lista: (j.value || []).map((x: any) => ({ id: x.id, nombre: x.name, carpeta: !!x.folder })) });
    }
    if (b.accion === 'carpeta') return json(await crearCarpeta(String(b.padre), String(b.nombre)));
    if (b.accion === 'mover' || b.accion === 'copiar') return json(await moverCopiar(b.accion, String(b.item), String(b.padre), b.nombre));
    return json({ error: 'Acción no reconocida.' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
