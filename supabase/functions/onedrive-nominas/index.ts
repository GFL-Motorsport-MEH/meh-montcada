// Guarda las nóminas ya separadas en la carpeta de cada profesora de OneDrive (…/1. Trabajadores/<persona>/Nominas/<curso>/).
// Función aparte y pequeña: usa la misma conexión de OneDrive (tabla onedrive_conexion) y la carpeta enlazada «teachers.documentos».
// Acciones (POST con sesión de la app; hace falta poder editar el portal de trabajadores: perm_edita_todo('ac_portal')):
//   carpetas -> { base, personas:[{nombre, antigua}] }   carpetas de personas (solo lectura)
//   docs_listar -> { personas:[{nombre, archivos:[{id,nombre,tamano,modificado,ruta}]}] }  archivos de la carpeta de cada persona (solo lectura, hasta 3 niveles)
//   subir (multipart: persona, curso «2026-27», nombre, file, antigua?) -> { id, nombre, ruta, existe }  nunca sobrescribe: si ya existe devuelve el existente
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const ORIGENES = ['https://meh-montcada.netlify.app', 'https://prueba--meh-montcada.netlify.app', 'http://127.0.0.1:8765', 'http://localhost:8765'];
const TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'Files.ReadWrite offline_access User.Read';
const BASE_DEF = 'MEH/0. Gestoria/1. Trabajadores';
const URL_ = Deno.env.get('SUPABASE_URL')!;
const CID = Deno.env.get('MS_CLIENT_ID') || '';
const SECRET = Deno.env.get('MS_CLIENT_SECRET') || '';
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const ruta = (...p: string[]) => p.map((x) => encodeURIComponent(x)).join('/');
const limpio = (s: string) => s.normalize('NFC').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 150) || 'nomina.pdf';
const cors = (req: Request) => {
  const o = req.headers.get('origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGENES.includes(o) ? o : ORIGENES[0], 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin' };
};

async function tokenMs(): Promise<string> {
  const { data } = await admin.from('onedrive_conexion').select('refresh_token').eq('id', 1).maybeSingle();
  if (!data?.refresh_token) throw new Error('OneDrive no está conectado todavía.');
  const r = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ client_id: CID, client_secret: SECRET, grant_type: 'refresh_token', refresh_token: data.refresh_token, scope: SCOPE }) });
  const j = await r.json();
  if (!r.ok) throw new Error('Microsoft ha rechazado la conexión: ' + (j.error_description || j.error));
  if (j.refresh_token) await admin.from('onedrive_conexion').update({ refresh_token: j.refresh_token, updated_at: new Date().toISOString() }).eq('id', 1);
  return j.access_token;
}
const rutaDeItem = (it: any) => { let p = String(it?.parentReference?.path || ''); try { p = decodeURIComponent(p); } catch { /* sin codificar */ } p = p.replace(/^\/drive\/root:?\/?/, ''); return (p ? p + '/' : '') + it.name; };

// carpeta enlazada «teachers.documentos»: se sigue por su identificador; si no, la ruta por defecto
async function carpetaBase(tk: string): Promise<string> {
  const { data: e } = await admin.from('od_enlaces').select('item_id, ruta, ruta_defecto').eq('clave', 'teachers.documentos').maybeSingle();
  if (e?.item_id) {
    const r = await fetch(`${GRAPH}/me/drive/items/${encodeURIComponent(e.item_id)}?select=id,name,folder,parentReference`, { headers: { Authorization: 'Bearer ' + tk } });
    if (r.ok) { const it = await r.json(); if (it.folder) return rutaDeItem(it); }
  }
  return e?.ruta || e?.ruta_defecto || BASE_DEF;
}
async function hijosCarpeta(tk: string, rutaCarpeta: string): Promise<any[]> {
  const out: any[] = []; let url: string | null = `${GRAPH}/me/drive/root:/${ruta(...rutaCarpeta.split('/'))}:/children?$top=200&$select=id,name,folder`;
  for (let i = 0; i < 5 && url; i++) {
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + tk } });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error('OneDrive respondió ' + r.status);
    const j = await r.json(); out.push(...(j.value || [])); url = j['@odata.nextLink'] || null;
  }
  return out;
}

Deno.serve(async (req) => {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...h, 'Content-Type': 'application/json' } });
  try {
    if (!CID || !SECRET) return json({ error: 'Faltan MS_CLIENT_ID / MS_CLIENT_SECRET.' }, 500);
    const auth = req.headers.get('Authorization') || '';
    const usuario = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: quien } = await usuario.auth.getUser();
    if (!quien?.user) return json({ error: 'Sin sesión.' }, 401);
    const { data: perfil } = await admin.from('profiles').select('activo').eq('id', quien.user.id).maybeSingle();
    if (!perfil?.activo) return json({ error: 'Usuario sin acceso.' }, 403);
    const { data: puede } = await usuario.rpc('perm_edita_todo', { p: 'ac_portal' });
    if (puede !== true) return json({ error: 'No tienes permiso para guardar nóminas en las carpetas de las trabajadoras.' }, 403);

    const ct = req.headers.get('content-type') || '';
    const form = ct.includes('multipart/form-data') ? await req.formData() : null;
    const body: any = form ? Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')) : await req.json().catch(() => ({}));
    const tk = await tokenMs();
    const base = await carpetaBase(tk);
    const personasDe = async () => {
      const a = (await hijosCarpeta(tk, base)).filter((x) => x.folder && !x.name.startsWith('!') && !/^\d+\./.test(x.name)).map((x) => ({ nombre: x.name, antigua: false }));
      const v = (await hijosCarpeta(tk, base + '/!Old')).filter((x) => x.folder).map((x) => ({ nombre: x.name, antigua: true }));
      return [...a, ...v];
    };

    if (body.accion === 'carpetas') return json({ base, personas: await personasDe() });

    if (body.accion === 'docs_listar') { // botón «Refrescar carpetas» de Teachers › Documentos: solo lee
      const hijos = async (id: string) => { const out: any[] = []; let url: string | null = `${GRAPH}/me/drive/items/${encodeURIComponent(id)}/children?$top=200&$select=id,name,size,folder,file,lastModifiedDateTime`;
        for (let i = 0; i < 10 && url; i++) { const r = await fetch(url, { headers: { Authorization: 'Bearer ' + tk } }); if (!r.ok) throw new Error('OneDrive respondió ' + r.status); const j = await r.json(); out.push(...(j.value || [])); url = j['@odata.nextLink'] || null; }
        return out; };
      const raiz = (await hijosCarpeta(tk, base)).filter((x) => x.folder && !x.name.startsWith('!') && !/^\d+\./.test(x.name));
      const personas: any[] = [];
      for (const p of raiz) {
        const archivos: any[] = [];
        const recorrer = async (id: string, rel: string, nivel: number) => {
          for (const it of await hijos(id)) {
            if (it.file) archivos.push({ id: it.id, nombre: it.name, tamano: it.size, modificado: it.lastModifiedDateTime, ruta: rel });
            else if (it.folder && nivel < 3 && !it.name.startsWith('!')) await recorrer(it.id, rel ? rel + '/' + it.name : it.name, nivel + 1);
          }
        };
        await recorrer(p.id, '', 1);
        personas.push({ nombre: p.name, archivos });
      }
      return json({ base, personas });
    }

    if (body.accion === 'subir') {
      const f = form?.get('file');
      if (!(f instanceof File)) return json({ error: 'Falta el archivo.' }, 400);
      if (f.size > 25 * 1024 * 1024) return json({ error: 'El archivo pasa de 25 MB.' }, 400);
      if (!/^\d{4}-\d{2}$/.test(String(body.curso || ''))) return json({ error: 'Curso no válido (2026-27).' }, 400);
      const antigua = body.antigua === 'true' || body.antigua === true;
      const persona = String(body.persona || '');
      if (!(await personasDe()).some((p) => p.nombre === persona && p.antigua === antigua)) return json({ error: 'Esa carpeta de persona no existe en Trabajadores: no se crea ninguna nueva.' }, 400);
      const nombre = limpio(String(body.nombre || f.name));
      const dir = [...base.split('/'), ...(antigua ? ['!Old'] : []), persona, 'Nominas', String(body.curso)];
      const destino = `${GRAPH}/me/drive/root:/${ruta(...dir, nombre)}`;
      const ya = await fetch(destino + '?select=id,name', { headers: { Authorization: 'Bearer ' + tk } });
      if (ya.ok) { const it = await ya.json(); return json({ id: it.id, nombre: it.name, ruta: dir.join('/') + '/' + it.name, existe: true }); }
      const r = await fetch(destino + ':/content?@microsoft.graph.conflictBehavior=fail', { method: 'PUT', body: await f.arrayBuffer(), headers: { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/pdf' } });
      if (!r.ok) throw new Error('OneDrive respondió ' + r.status + ': ' + (await r.text()).slice(0, 160));
      const it = await r.json();
      return json({ id: it.id, nombre: it.name, ruta: dir.join('/') + '/' + it.name, existe: false });
    }
    return json({ error: 'Acción no reconocida.' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
