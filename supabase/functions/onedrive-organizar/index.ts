// Ordena archivos dentro de «MEH/1. Gestion Academica/0. MEH Montcada/Autorizaciones» (carpetas por alumno, renombrar DNI).
// Desde el servidor (pg_net con el secreto del Vault, cabecera x-avisos-secreto) o, solo la acción carpeta_alumno, desde la app con
// la sesión de quien edita Autorizaciones. Nunca borra nada y no sale de esa carpeta.
//   carpeta_alumno { tabla: 'ac_recogidas'|'ac_autorizaciones_salida', id } -> { id, nombre, ruta, nueva }  (desde la app)
//     crea «Recogidas/<2026-27>/<COLEGIO>/<TARDE|EXTRAESCOLARES>/ID - Nombre - Level X» o «Salida menores sin acompañamiento/<2026-27>/ID - …»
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
const ORIGENES = ['https://meh-montcada.netlify.app', 'https://prueba--meh-montcada.netlify.app', 'http://127.0.0.1:8765', 'http://localhost:8765'];
let CORS: Record<string, string> = {};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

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

// ruta de carpetas (las crea si no existen) a partir de BASE
async function asegurarRuta(partes: string[]) {
  let actual = await (await graph(`/me/drive/root:/${BASE.split('/').map(encodeURIComponent).join('/')}?select=id,name,folder,parentReference`)).json();
  for (const p of partes) actual = await crearCarpeta(actual.id, p);
  return actual;
}
const quitarTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
async function carpetaAlumno(usuario: any, tabla: string, id: string) {
  if (!['ac_recogidas', 'ac_autorizaciones_salida'].includes(tabla) || !/^[0-9a-f-]{36}$/.test(id)) throw new Error('Petición no válida.');
  const { data: fila } = await usuario.from(tabla).select('*').eq('id', id).maybeSingle(); // RLS: tiene que poder ver la fila
  if (!fila) throw new Error('No se encuentra el registro.');
  const { data: al } = await admin.from('ac_alumnos').select('num,nombre,apellidos,nivel,centro_id').eq('id', fila.alumno_id).maybeSingle();
  const { data: cur } = await admin.from('cursos').select('nombre').eq('id', fila.curso_id).maybeSingle();
  const { data: cen } = al?.centro_id ? await admin.from('centros').select('nombre').eq('id', al.centro_id).maybeSingle() : { data: null };
  if (cen && quitarTildes(String(cen.nombre)).toUpperCase() !== 'MONTCADA') return { omitido: 'Este centro todavía no tiene carpeta de autorizaciones en OneDrive.' };
  const m = String(cur?.nombre || '').match(/(20\d{2})\D(\d{2})/); if (!m) throw new Error('Curso sin año.');
  const anio = `${m[1]}-${m[2]}`;
  const lv = String(al?.nivel || '').replace(/^level\s*/i, '').trim();
  const nombre = `${al?.num ?? ''} - ${`${al?.nombre || ''} ${al?.apellidos || ''}`.trim()}${lv ? ` - Level ${lv}` : ''}`.replace(/^ - /, '');
  const partes = tabla === 'ac_autorizaciones_salida' ? ['Salida menores sin acompañamiento', anio]
    : ['Recogidas', anio, String(fila.centro || 'SIN COLEGIO').toUpperCase(), fila.servicio === 'extraescolar' ? 'EXTRAESCOLARES' : 'TARDE'];
  const padre = await asegurarRuta(partes);
  const c = await crearCarpeta(padre.id, nombre);
  return { ...c, ruta: [...partes, c.nombre].join('/') };
}

Deno.serve(async (req) => {
  const o = req.headers.get('origin') || '';
  CORS = { 'Access-Control-Allow-Origin': ORIGENES.includes(o) ? o : ORIGENES[0], 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const secreto = req.headers.get('x-avisos-secreto');
    if (!secreto) { // desde la app: solo carpeta_alumno, con sesión y permiso de editar Autorizaciones
      const auth = req.headers.get('Authorization') || '';
      const usuario = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
      const { data: quien } = await usuario.auth.getUser();
      if (!quien?.user) return json({ error: 'Sin sesión.' }, 401);
      const { data: puede } = await usuario.rpc('perm_edita_todo', { p: 'ac_recogidas' });
      if (puede !== true) return json({ error: 'No tienes permiso.' }, 403);
      const b = await req.json().catch(() => ({}));
      if (b.accion !== 'carpeta_alumno') return json({ error: 'Acción no reconocida.' }, 400);
      return json(await carpetaAlumno(usuario, String(b.tabla), String(b.id)));
    }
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
