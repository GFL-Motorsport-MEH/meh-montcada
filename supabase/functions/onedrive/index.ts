// Puente con OneDrive (cuenta Microsoft personal, Microsoft 365 Familia). La web nunca habla con Microsoft: lo hace esta función,
// que guarda el token de renovación (tabla onedrive_conexion, solo accesible con la clave de servicio) y comprueba permisos.
// Acciones (POST con sesión de la app):
//   estado   -> { conectado, cuenta }
//   iniciar  (solo admin) -> { url } para iniciar sesión en Microsoft una vez y autorizar la conexión
//   subir    (multipart: area, carpeta, file) -> { id, nombre }          area: portal | gastos | academia
//   enlace   (tabla, id) -> { url }  enlace temporal de descarga; la fila se lee con la sesión del usuario (así rige su RLS)
//   quitar   (area, item) -> { ok }   solo archivos dentro de la carpeta de la web
//   facturas_listar (trimestres:['2026 3T']) -> carpetas «Gastos…» de cada trimestre con sus archivos (solo lectura)
//   facturas_mover  (items:[{id}]) -> mueve cada archivo a «!Enviados FISCONTAL» de su misma carpeta de gastos (nada fuera de FACTURAS)
//   carpetas_trimestre (trimestre:'2026 4T') -> { carpetas:[nombres] } carpetas del trimestre (para elegir la del centro)
//   subir_factura (multipart: carpeta «AAAA nT/Gastos …», nombre?, file) -> { id, nombre }  guarda en Facturas & Nominas con el nombre original
//   renombrar_factura (item, nombre) -> renombra un archivo de Facturas & Nominas
//   enlace_factura / descargar_factura (item) -> enlace temporal / bytes en base64; solo archivos de Facturas & Nominas
//   carpeta_url_listar (clave de ac_enlaces_carpeta) -> { carpeta, archivos:[{id,nombre,tamano,modificado,ruta}] }  archivos de una carpeta enlazada por su enlace de OneDrive (solo «1. Gestion Academica», solo lectura, 2 niveles)
//   fichas_listar (carpeta:'1. MEH Montcada') -> archivos de «MEH\1. Gestion Academica\<carpeta>\Fichas de Inscripcion\<AAAA-AA>» (solo lectura; el enlace se pide con «enlace» sobre ac_alumno_docs)
//   prog_listar (carpeta id) / prog_buscar (carpeta, q) / prog_ruta (carpeta) / prog_enlace (item) -> carpeta «MEH/1. Gestion Academica/1. Programaciones & recursos» (permiso ac_programaciones: ver)
//   prog_enlace (item | items[]) / prog_arbol (carpeta) / prog_vista (item) / prog_bytes (item): visor y descargas (varios, carpetas en ZIP)
//   prog_subir (multipart: carpeta, file) -> sube SIN sobrescribir (si el nombre existe, OneDrive lo renombra) y apunta la subida en ac_prog_subidas (basta con ver)
//   prog_carpeta (carpeta, nombre) -> crea una carpeta (permiso ac_programaciones: editar). Nada se borra ni se renombra desde la web.
//   enlaces_estado / carpetas_hijas (item | ruta) / enlace_poner (clave, item) -> solo admin: carpetas enlazadas (od_enlaces), ver Configuración › OneDrive
//   explorar (solo desde el servidor, cabecera x-avisos-secreto; ruta dentro de «MEH/», profundidad 1-4) -> { lista } solo lectura
// GET ?code&state: vuelta de Microsoft tras autorizar (sin sesión; el «state» va firmado y caduca a los 10 min).
// Secretos: MS_CLIENT_ID, MS_CLIENT_SECRET. Opcional: ONEDRIVE_CARPETA (por defecto «MEH Web»), ONEDRIVE_FACTURAS (por defecto «MEH/0. Gestoria/Facturas & Nominas»).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const ORIGENES = ['https://meh-montcada.netlify.app', 'https://prueba--meh-montcada.netlify.app', 'http://127.0.0.1:8765', 'http://localhost:8765'];
const SCOPE = 'Files.ReadWrite offline_access User.Read';
// segunda conexión, solo para ENVIAR correo (avisos por email) desde la cuenta del centro (p. ej. montcada@…): fila id = 2 de onedrive_conexion.
// La usa la función avisos-email. Se conecta con «iniciar» y proposito: 'correo'.
const SCOPE_CORREO = 'Mail.Send offline_access User.Read';
const TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const MAX_BYTES = 25 * 1024 * 1024;
// quién puede subir/quitar en cada área (función de permisos de la base de datos + permiso)
const AREAS: Record<string, [string, string]> = { portal: ['perm_edita_todo', 'ac_portal'], gastos: ['perm_edita', 'fact'], academia: ['perm_edita', 'ac_alumnos'] };
// de qué tabla/columna se lee el identificador del archivo («od:<id>») al pedir un enlace
// carpeta de facturas de la gestoría (en el OneDrive de la persona, fuera de la carpeta de la web): solo se lista y se mueve DENTRO de ella
const FACTURAS_DEF = Deno.env.get('ONEDRIVE_FACTURAS') || 'MEH/0. Gestoria/Facturas & Nominas';
let FACTURAS = FACTURAS_DEF; // se sustituye en cada petición por la carpeta enlazada «gestoria.facturas» (od_enlaces) // se puede cambiar con el secreto ONEDRIVE_FACTURAS si se vuelve a renombrar
const ENVIADOS = '!Enviados FISCONTAL'; // nombre con el que se crea SOLO si no existe ya una carpeta equivalente
// carpeta ya existente de enviados, con el nombre que le haya puesto la persona: «!Enviado Fiscontal», «!Enviadas FISCONTAL», «!Enviados FISCONTAL»…
const esEnviados = (n: string) => /^!?\s*enviad[oa]s?\s+fiscontal\s*$/i.test(n);
const esCarpetaGastos = (n: string) => /^Gastos/i.test(n) && !/maria/i.test(n); // «Gastos Maria» (no desgravables) no se toca
const TABLAS: Record<string, string> = { ac_portal_docs: 'ruta', gastos: 'link_factura', ac_alumno_docs: 'ruta', ac_autorizaciones_salida: 'enlace', ac_recogidas: 'doc_autorizacion', ac_plantillas: 'ruta' };
// fichas de inscripción de los alumnos: carpeta que ya existe en el OneDrive de la persona (solo se lista)
const GESTION = 'MEH/1. Gestion Academica';
const FICHAS = 'Fichas de Inscripcion';
// programaciones y recursos de las profesoras: carpeta que ya existe en el OneDrive de la persona
const PROG_DEF = Deno.env.get('ONEDRIVE_PROGRAMACIONES') || 'MEH/1. Gestion Academica/1. Programaciones & recursos';
let PROG = PROG_DEF; // carpeta enlazada «academia.programaciones»
const PROG_MAX = 50 * 1024 * 1024;

const cors = (req: Request) => {
  const o = req.headers.get('origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGENES.includes(o) ? o : ORIGENES[0], 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin' };
};

const URL_ = Deno.env.get('SUPABASE_URL')!;
const REDIRECT = `${URL_}/functions/v1/onedrive`;
const CID = Deno.env.get('MS_CLIENT_ID') || '';
const SECRET = Deno.env.get('MS_CLIENT_SECRET') || '';
const RAIZ_DEF = Deno.env.get('ONEDRIVE_CARPETA') || 'MEH Web';
let RAIZ = RAIZ_DEF; // carpeta enlazada «web.subidas»
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function firmar(txt: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(txt)));
}
const limpio = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\- ]+/g, '_').replace(/\.{2,}/g, '.').trim().slice(0, 120) || 'archivo';
const ruta = (...p: string[]) => p.map((x) => encodeURIComponent(x)).join('/');

let cache: { t: string; exp: number } | null = null;
async function tokenMs(): Promise<string> {
  if (cache && cache.exp > Date.now() + 60000) return cache.t;
  const { data } = await admin.from('onedrive_conexion').select('refresh_token').eq('id', 1).maybeSingle();
  if (!data?.refresh_token) throw new Error('OneDrive no está conectado todavía.');
  const r = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ client_id: CID, client_secret: SECRET, grant_type: 'refresh_token', refresh_token: data.refresh_token, scope: SCOPE }) });
  const j = await r.json();
  if (!r.ok) throw new Error('Microsoft ha rechazado la conexión: ' + (j.error_description || j.error) + '. Hay que volver a conectar OneDrive.');
  if (j.refresh_token) await admin.from('onedrive_conexion').update({ refresh_token: j.refresh_token, updated_at: new Date().toISOString() }).eq('id', 1);
  cache = { t: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 };
  return cache.t;
}
async function graph(path: string, init: RequestInit = {}) {
  const r = await fetch(GRAPH + path, { ...init, headers: { Authorization: 'Bearer ' + await tokenMs(), ...(init.headers || {}) } });
  if (!r.ok && r.status !== 204) throw new Error('OneDrive respondió ' + r.status + ': ' + (await r.text()).slice(0, 200));
  return r;
}

// ---- carpetas enlazadas (tabla od_enlaces): cada uso de la app apunta a una carpeta por su IDENTIFICADOR, así un renombre o un
// cambio de sitio en OneDrive no rompe nada. Sin carpeta enlazada se busca su ruta por defecto y, si existe, se enlaza sola.
const rutaDeItem = (it: any) => { let p = String(it?.parentReference?.path || ''); try { p = decodeURIComponent(p); } catch { /* sin codificar */ } p = p.replace(/^\/drive\/root:?\/?/, ''); return (p ? p + '/' : '') + it.name; };
const enlCache = new Map<string, { ruta: string; t: number }>();
async function comprobarEnlace(e: any) {
  const ahora = new Date().toISOString();
  const tk = await tokenMs();
  const pedir = (path: string) => fetch(GRAPH + path, { headers: { Authorization: 'Bearer ' + tk } });
  let r: Response | null = null; let auto = false;
  if (e.item_id) r = await pedir(`/me/drive/items/${encodeURIComponent(e.item_id)}?select=id,name,folder,parentReference,webUrl`);
  else if (e.ruta_defecto) { r = await pedir(`/me/drive/root:/${ruta(...String(e.ruta_defecto).split('/'))}?select=id,name,folder,parentReference,webUrl`); auto = true; }
  if (!r) return { ...e, estado: null, web: null };
  if (r.ok) {
    const it = await r.json();
    if (!it.folder) { await admin.from('od_enlaces').update({ estado: 'no_encontrada', comprobado: ahora }).eq('clave', e.clave); return { ...e, estado: 'no_encontrada', web: null }; }
    const fila = { item_id: it.id, ruta: rutaDeItem(it), estado: 'ok', comprobado: ahora };
    await admin.from('od_enlaces').update(fila).eq('clave', e.clave);
    return { ...e, ...fila, web: it.webUrl || null, auto };
  }
  if (r.status === 404 || r.status === 400) {
    if (e.item_id) await admin.from('od_enlaces').update({ estado: 'no_encontrada', comprobado: ahora }).eq('clave', e.clave);
    return { ...e, estado: e.item_id ? 'no_encontrada' : null, web: null };
  }
  throw new Error('OneDrive respondió ' + r.status + ': ' + (await r.text()).slice(0, 160));
}
// ruta actual de la carpeta de un uso; si no se puede comprobar, la última conocida o la de por defecto
async function rutaEnlazada(clave: string, defecto: string): Promise<string> {
  const c = enlCache.get(clave); if (c && Date.now() - c.t < 300000) return c.ruta;
  const { data: e } = await admin.from('od_enlaces').select('clave, item_id, ruta, ruta_defecto, estado').eq('clave', clave).maybeSingle();
  let r = e?.ruta || e?.ruta_defecto || defecto;
  if (e) { try { const x = await comprobarEnlace(e); if (x.estado === 'ok') r = x.ruta; } catch { /* sin conexión con Microsoft: se sigue con la conocida */ } }
  if (r) enlCache.set(clave, { ruta: r, t: Date.now() });
  return r;
}

Deno.serve(async (req) => {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...h, 'Content-Type': 'application/json' } });
  try {
    if (!CID || !SECRET) return json({ error: 'Faltan MS_CLIENT_ID / MS_CLIENT_SECRET en los secretos de la función.' }, 500);
    const u = new URL(req.url);

    // vuelta de Microsoft tras autorizar
    if (req.method === 'GET') {
      const code = u.searchParams.get('code'); const state = u.searchParams.get('state') || '';
      const [cuerpo, firma] = state.split('.');
      const html = (m: string) => new Response(`<meta charset=utf-8><p style="font:16px sans-serif;padding:2rem">${m}</p>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      if (u.searchParams.get('error')) return html('Microsoft ha cancelado la autorización: ' + (u.searchParams.get('error_description') || u.searchParams.get('error')).replace(/[<>&]/g, ''));
      if (!code || !cuerpo || firma !== await firmar(cuerpo)) return html('Enlace no válido.');
      const { volver, ts, proposito } = JSON.parse(atob(cuerpo.replace(/-/g, '+').replace(/_/g, '/')));
      const esCorreo = proposito === 'correo';
      if (Date.now() - ts > 600000 || !ORIGENES.includes(volver)) return html('El enlace ha caducado. Vuelve a pulsar «Conectar OneDrive» en la web.');
      const r = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ client_id: CID, client_secret: SECRET, grant_type: 'authorization_code', code, redirect_uri: REDIRECT, scope: esCorreo ? SCOPE_CORREO : SCOPE }) });
      const j = await r.json();
      if (!r.ok || !j.refresh_token) return html('No se ha podido conectar: ' + String(j.error_description || j.error || 'sin token de renovación').replace(/[<>&]/g, ''));
      const yo = await (await fetch(GRAPH + '/me', { headers: { Authorization: 'Bearer ' + j.access_token } })).json();
      await admin.from('onedrive_conexion').upsert({ id: esCorreo ? 2 : 1, refresh_token: j.refresh_token, cuenta: yo.mail || yo.userPrincipalName || yo.displayName || null, updated_at: new Date().toISOString() });
      cache = null;
      if (esCorreo) return Response.redirect(`${volver}/#/ajustes?correo=ok`, 302);
      return Response.redirect(`${volver}/#/config?onedrive=ok`, 302);
    }

    // llamada del servidor (pg_net con el secreto del Vault, la misma cabecera que los avisos): explorar carpetas de «MEH/» en solo lectura
    const secreto = req.headers.get('x-avisos-secreto');
    if (secreto) {
      const { data: vale } = await admin.rpc('avisos_comprobar_secreto', { p: secreto });
      if (!vale) return json({ error: 'no autorizado' }, 401);
      const b = await req.json().catch(() => ({}));
      if (b.accion !== 'explorar') return json({ error: 'Acción no reconocida.' }, 400);
      const base = String(b.ruta || '').replace(/^\/+|\/+$/g, '');
      if (!/^MEH(\/|$)/.test(base) || base.includes('..')) return json({ error: 'Solo se explora dentro de MEH/.' }, 400);
      const prof = Math.min(Math.max(Number(b.profundidad) || 1, 1), 4);
      const hijos = async (dir: string) => { const out: any[] = []; let url: string | null = `/me/drive/${dir}/children?$top=200&$select=id,name,size,folder,file,lastModifiedDateTime`; for (let i = 0; i < 10 && url; i++) { const j = await (await graph(url)).json(); out.push(...(j.value || [])); url = j['@odata.nextLink'] ? String(j['@odata.nextLink']).replace(GRAPH, '') : null; } return out; };
      const lista: any[] = [];
      const recorrer = async (dir: string, camino: string, n: number) => {
        for (const x of await hijos(dir)) {
          lista.push({ ruta: camino + '/' + x.name, id: x.id, carpeta: !!x.folder, tamano: x.size, modificado: x.lastModifiedDateTime });
          if (x.folder && n < prof && lista.length < 3000) await recorrer(`items/${encodeURIComponent(x.id)}`, camino + '/' + x.name, n + 1);
        }
      };
      await recorrer(`root:/${ruta(...base.split('/'))}:`, base, 1);
      return json({ lista });
    }

    // el resto exige sesión de la app
    const auth = req.headers.get('Authorization') || '';
    const usuario = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: quien } = await usuario.auth.getUser();
    if (!quien?.user) return json({ error: 'Sin sesión.' }, 401);
    const { data: perfil } = await admin.from('profiles').select('activo, rol').eq('id', quien.user.id).maybeSingle();
    if (!perfil?.activo) return json({ error: 'Usuario sin acceso.' }, 403);
    const puede = async (area: string) => { const a = AREAS[area]; if (!a) return false; const { data } = await usuario.rpc(a[0], { p: a[1] }); return data === true; };

    // el rol «Solo escáner» (permiso escaner con editar) también puede subir/renombrar/buscar facturas en OneDrive
    const puedeFacturas = async () => (await puede('gastos')) || ((await usuario.rpc('perm_edita', { p: 'escaner' })).data === true);
    const puedeVer = async () => { const { data } = await usuario.rpc('perm_ve', { p: 'fact' }); return data === true; }; // abrir facturas: basta con poder ver los gastos
    const ct = req.headers.get('content-type') || '';
    const form = ct.includes('multipart/form-data') ? await req.formData() : null;
    const body = form ? Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')) : await req.json().catch(() => ({}));
    const accion = body.accion;
    // carpetas enlazadas que necesita esta acción
    if (/factura/.test(String(accion || ''))) FACTURAS = await rutaEnlazada('gestoria.facturas', FACTURAS_DEF);
    if (String(accion || '').startsWith('prog_')) PROG = await rutaEnlazada('academia.programaciones', PROG_DEF);
    if (['estado', 'subir', 'quitar', 'enlace'].includes(accion)) RAIZ = await rutaEnlazada('web.subidas', RAIZ_DEF);

    // ---- Configuración › OneDrive › Carpetas (solo administradores): comprobar, explorar y enlazar. Solo se lee OneDrive y se
    // guarda el identificador de la carpeta en od_enlaces: nunca se mueve, renombra ni borra nada.
    if (['enlaces_estado', 'carpetas_hijas', 'enlace_poner'].includes(accion)) {
      if (perfil.rol !== 'admin') return json({ error: 'Solo administradores.' }, 403);
      if (accion === 'enlaces_estado') {
        const { data: filas, error } = await admin.from('od_enlaces').select('*').order('orden');
        if (error) return json({ error: error.message }, 500);
        const out: any[] = [];
        for (const e of filas || []) { try { out.push(await comprobarEnlace(e)); } catch (ex) { out.push({ ...e, error: (ex as Error).message }); } }
        enlCache.clear();
        return json({ enlaces: out });
      }
      if (accion === 'carpetas_hijas') { // subcarpetas de una carpeta (item) o de una ruta ('' = raíz del OneDrive)
        const id = String(body.item || '');
        if (id && !/^[\w!\-]+$/.test(id)) return json({ error: 'Identificador no válido.' }, 400);
        const base = id ? `items/${encodeURIComponent(id)}` : (body.ruta ? `root:/${ruta(...String(body.ruta).split('/').filter(Boolean))}:` : 'root');
        const yo = await (await graph(`/me/drive/${base}?select=id,name,folder,parentReference,webUrl`)).json();
        const hijas: any[] = []; let url: string | null = `/me/drive/items/${encodeURIComponent(yo.id)}/children?$top=200&$select=id,name,folder,size`;
        for (let i = 0; i < 10 && url; i++) { const j = await (await graph(url)).json(); hijas.push(...(j.value || [])); url = j['@odata.nextLink'] ? String(j['@odata.nextLink']).replace(GRAPH, '') : null; }
        const raiz = !yo.parentReference?.path;
        return json({ carpeta: { id: yo.id, nombre: raiz ? 'OneDrive' : yo.name, ruta: raiz ? '' : rutaDeItem(yo), padre: raiz ? null : yo.parentReference?.id || null, web: yo.webUrl || null },
          hijas: hijas.filter((x) => x.folder).map((x) => ({ id: x.id, nombre: x.name, hijos: x.folder.childCount ?? null, tamano: x.size ?? null })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })) });
      }
      if (accion === 'enlace_poner') {
        const clave = String(body.clave || ''); const id = String(body.item || '');
        if (!/^[a-z0-9][a-z0-9_.\-]{1,60}$/.test(clave) || !/^[\w!\-]+$/.test(id)) return json({ error: 'Petición no válida.' }, 400);
        const it = await (await graph(`/me/drive/items/${encodeURIComponent(id)}?select=id,name,folder,parentReference,webUrl`)).json();
        if (!it.folder) return json({ error: 'Eso no es una carpeta.' }, 400);
        const fila = { item_id: it.id, ruta: rutaDeItem(it), estado: 'ok', comprobado: new Date().toISOString(), updated_at: new Date().toISOString(), updated_by: quien.user.id };
        const { error } = await admin.from('od_enlaces').update(fila).eq('clave', clave);
        if (error) return json({ error: error.message }, 500);
        enlCache.clear();
        return json({ ...fila, web: it.webUrl || null });
      }
    }

    if (accion === 'estado') {
      const { data } = await admin.from('onedrive_conexion').select('cuenta, updated_at').eq('id', 1).maybeSingle();
      return json({ conectado: !!data, cuenta: data?.cuenta || null, carpeta: RAIZ });
    }
    if (accion === 'iniciar') {
      if (perfil.rol !== 'admin') return json({ error: 'Solo un administrador puede conectar OneDrive.' }, 403);
      const volver = String(body.volver || '');
      if (!ORIGENES.includes(volver)) return json({ error: 'Origen no permitido.' }, 400);
      const cuerpo = btoa(JSON.stringify({ volver, ts: Date.now(), proposito: body.proposito === 'correo' ? 'correo' : 'onedrive' })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const state = cuerpo + '.' + await firmar(cuerpo);
      const q = new URLSearchParams({ client_id: CID, response_type: 'code', redirect_uri: REDIRECT, response_mode: 'query', scope: body.proposito === 'correo' ? SCOPE_CORREO : SCOPE, state, prompt: 'select_account' });
      return json({ url: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?' + q });
    }
    if (accion === 'subir') {
      const f = form?.get('file');
      if (!(f instanceof File)) return json({ error: 'Falta el archivo.' }, 400);
      if (!await puede(body.area)) return json({ error: 'No tienes permiso para subir aquí.' }, 403);
      if (f.size > MAX_BYTES) return json({ error: 'El archivo pasa de 25 MB.' }, 400);
      const carpeta = String(body.carpeta || '').split('/').map(limpio).filter(Boolean);
      const nombre = Date.now() + '-' + limpio(f.name);
      const r = await graph(`/me/drive/root:/${ruta(RAIZ, body.area, ...carpeta, nombre)}:/content?@microsoft.graph.conflictBehavior=rename`, { method: 'PUT', body: await f.arrayBuffer(), headers: { 'Content-Type': f.type || 'application/octet-stream' } });
      const it = await r.json();
      return json({ id: it.id, nombre: it.name });
    }
    if (accion === 'enlace') {
      const col = TABLAS[body.tabla];
      if (!col || !body.id) return json({ error: 'Petición no válida.' }, 400);
      const { data: fila } = await usuario.from(body.tabla).select(col).eq('id', body.id).maybeSingle(); // RLS: solo si el usuario ve esa fila
      const v = String(fila?.[col] || '');
      if (!v.startsWith('od:')) return json({ error: 'No hay archivo en OneDrive para este registro.' }, 404);
      const it = await (await graph(`/me/drive/items/${encodeURIComponent(v.slice(3))}?select=id,name,webUrl,parentReference`)).json();
      if (['ac_alumno_docs', 'ac_autorizaciones_salida', 'ac_recogidas', 'ac_plantillas'].includes(body.tabla)) { // documentos de alumnos: solo archivos de la carpeta de la web o de «1. Gestion Academica» (nunca el resto del OneDrive)
        let p = String(it.parentReference?.path || ''); try { p = decodeURIComponent(p); } catch { /* ya viene sin codificar */ }
        if (!p.includes(`/drive/root:/${GESTION}/`) && !p.includes(`/drive/root:/${RAIZ}`)) return json({ error: 'Ese archivo no está en las carpetas de la academia.' }, 403);
      }
      const dl = await (await graph(`/me/drive/items/${encodeURIComponent(v.slice(3))}?select=@microsoft.graph.downloadUrl`)).json();
      return json({ url: dl['@microsoft.graph.downloadUrl'] || it.webUrl, nombre: it.name });
    }
    if (accion === 'quitar') {
      if (!await puede(body.area)) return json({ error: 'No tienes permiso para quitar archivos aquí.' }, 403);
      const id = String(body.item || '').replace(/^od:/, '');
      if (!/^[\w!\-]+$/.test(id)) return json({ error: 'Identificador no válido.' }, 400);
      // solo se puede quitar lo que está dentro de la carpeta de la app: nunca el resto del OneDrive
      const it = await (await graph(`/me/drive/items/${encodeURIComponent(id)}?select=id,parentReference`)).json();
      if (!String(it.parentReference?.path || '').includes(`/drive/root:/${RAIZ}`)) return json({ error: 'Ese archivo no está en la carpeta de la web.' }, 403);
      await graph(`/me/drive/items/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return json({ ok: true });
    }
    // ---- facturas de gastos: OneDrive es el almacén (OneDrive\MEH\0. Gestoria\Facturas & Nominas\<AAAA nT>\<Gastos…>) ----
    const dentroDeFacturas = async (id: string) => {
      if (!/^[\w!\-]+$/.test(id)) throw new Error('Identificador no válido.');
      const f = await (await graph(`/me/drive/items/${encodeURIComponent(id)}?select=id,name,file,size,parentReference`)).json();
      let p = String(f.parentReference?.path || ''); try { p = decodeURIComponent(p); } catch { /* ya viene sin codificar */ }
      if (!f.file || !p.includes(`/drive/root:/${FACTURAS}/`)) throw new Error('Ese archivo no está en la carpeta de facturas.');
      return f;
    };
    if (accion === 'subir_factura') {
      const f = form?.get('file');
      if (!(f instanceof File)) return json({ error: 'Falta el archivo.' }, 400);
      if (!await puedeFacturas()) return json({ error: 'No tienes permiso para subir facturas.' }, 403);
      if (f.size > MAX_BYTES) return json({ error: 'El archivo pasa de 25 MB.' }, 400);
      const [trim, ent, ...resto] = String(body.carpeta || '').split('/').map((x) => x.trim());
      if (resto.length || !/^\d{4} [1-4]T$/.test(trim || '') || !/^(Gastos|Nominas)[\w .&\-]{0,40}$/i.test(ent || '')) return json({ error: 'Carpeta no válida: debe ser «AAAA nT/Gastos …» o «AAAA nT/Nominas».' }, 400);
      const nombre = limpio(String(body.nombre || f.name));
      const r = await graph(`/me/drive/root:/${ruta(...FACTURAS.split('/'), trim, ent, nombre)}:/content?@microsoft.graph.conflictBehavior=rename`, { method: 'PUT', body: await f.arrayBuffer(), headers: { 'Content-Type': f.type || 'application/octet-stream' } });
      const it = await r.json();
      return json({ id: it.id, nombre: it.name });
    }
    if (accion === 'enlace_factura') { // enlace temporal para abrir una factura por su identificador
      if (!(await puede('gastos') || await puedeVer())) return json({ error: 'No tienes permiso.' }, 403);
      const id = String(body.item || '').replace(/^od:/, '');
      const f = await dentroDeFacturas(id);
      const dl = await (await graph(`/me/drive/items/${encodeURIComponent(id)}?select=@microsoft.graph.downloadUrl,webUrl`)).json();
      return json({ url: dl['@microsoft.graph.downloadUrl'] || dl.webUrl, nombre: f.name });
    }
    if (accion === 'renombrar_factura') { // renombra un archivo que ya está en Facturas & Nominas (el enlace por identificador no cambia)
      if (!await puedeFacturas()) return json({ error: 'No tienes permiso.' }, 403);
      const id = String(body.item || '').replace(/^od:/, '');
      const f = await dentroDeFacturas(id);
      const ext = (String(f.name).match(/\.\w{1,5}$/) || [''])[0];
      let nombre = limpio(String(body.nombre || '')); if (ext && !nombre.toLowerCase().endsWith(ext.toLowerCase())) nombre += ext;
      if (nombre === f.name) return json({ id, nombre });
      const r = await (await graph(`/me/drive/items/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nombre }) })).json();
      return json({ id, nombre: r.name });
    }
    if (accion === 'descargar_factura') { // bytes de la factura (para el ZIP de la gestoría), en base64
      if (!(await puede('gastos') || await puedeVer())) return json({ error: 'No tienes permiso.' }, 403);
      const id = String(body.item || '').replace(/^od:/, '');
      const f = await dentroDeFacturas(id);
      if ((f.size || 0) > MAX_BYTES) return json({ error: 'El archivo pasa de 25 MB.' }, 400);
      const bytes = new Uint8Array(await (await graph(`/me/drive/items/${encodeURIComponent(id)}/content`)).arrayBuffer());
      let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return json({ nombre: f.name, base64: btoa(bin) });
    }
    if (accion === 'carpetas_trimestre') { // nombres de las carpetas de un trimestre («Gastos MIMAG Montcada», «Gastos MIMAG ALCANTARILLA»…): la web elige la del centro
      if (!await puedeFacturas()) return json({ error: 'No tienes permiso.' }, 403);
      const t = String(body.trimestre || '');
      if (!/^\d{4} [1-4]T$/.test(t)) return json({ error: 'Trimestre no válido.' }, 400);
      try {
        const j = await (await graph(`/me/drive/root:/${ruta(...FACTURAS.split('/'), t)}:/children?$top=200&$select=name,folder`)).json();
        return json({ carpetas: (j.value || []).filter((x: any) => x.folder).map((x: any) => String(x.name)) });
      } catch { return json({ carpetas: [] }); } // el trimestre aún no tiene carpeta
    }
    if (accion === 'facturas_listar') {
      if (!await puedeFacturas()) return json({ error: 'No tienes permiso.' }, 403);
      const trims = (Array.isArray(body.trimestres) ? body.trimestres : []).map(String).filter((t) => /^\d{4} [1-4]T$/.test(t)).slice(0, 8);
      const hijos = async (base: string) => { const out: any[] = []; let url: string | null = `/me/drive/${base}/children?$top=200&$select=id,name,size,folder,file`; for (let i = 0; i < 6 && url; i++) { const j = await (await graph(url)).json(); out.push(...(j.value || [])); url = j['@odata.nextLink'] ? String(j['@odata.nextLink']).replace(GRAPH, '') : null; } return out; };
      const carpetas: any[] = [];
      for (const t of trims) {
        let sub: any[];
        try { sub = await hijos(`root:/${ruta(...FACTURAS.split('/'), t)}:`); } catch (e) { carpetas.push({ trimestre: t, error: (e as Error).message }); continue; }
        // con_maria (solo para BUSCAR si una factura ya está guardada): incluye también «Gastos Maria»; mover/enviar sigue sin tocarla
        for (const c of sub.filter((x) => x.folder && (esCarpetaGastos(x.name) || (body.con_maria && /^Gastos/i.test(x.name))))) {
          const dentro = await hijos(`items/${encodeURIComponent(c.id)}`);
          const envF = dentro.find((x) => x.folder && esEnviados(x.name));
          // con_enviados (solo lectura): también los archivos que YA están dentro de la carpeta de enviados, para cruzarlos con las marcas de la app
          const enEnv = body.con_enviados && envF ? (await hijos(`items/${encodeURIComponent(envF.id)}`)).filter((x) => x.file).map((x) => ({ id: x.id, nombre: x.name, tamano: x.size })) : undefined;
          carpetas.push({ trimestre: t, carpeta: c.name, carpeta_id: c.id, enviados: !!envF, archivos: dentro.filter((x) => x.file).map((x) => ({ id: x.id, nombre: x.name, tamano: x.size })), ...(enEnv ? { archivos_enviados: enEnv } : {}) });
        }
      }
      return json({ carpetas });
    }
    if (accion === 'carpeta_url_listar') { // botón «Refrescar carpeta»: lee la carpeta cuyo enlace está guardado en ac_enlaces_carpeta (la fila se lee con la sesión del usuario)
      const clave = String(body.clave || '');
      if (!/^[a-z0-9_\-]{2,40}$/.test(clave)) return json({ error: 'Carpeta no válida.' }, 400);
      const { data: fila } = await usuario.from('ac_enlaces_carpeta').select('url').eq('clave', clave).maybeSingle();
      const url = String(fila?.url || '');
      if (!/^https:\/\//i.test(url)) return json({ error: 'Esta carpeta no tiene enlace de OneDrive guardado.' }, 404);
      const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(url))).replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
      let carpeta: any;
      try { carpeta = await (await graph(`/shares/u!${b64}/driveItem?select=id,name,folder,parentReference`)).json(); } catch (e) { return json({ error: 'No se puede abrir el enlace de la carpeta: ' + (e as Error).message }, 404); }
      if (!carpeta?.folder) return json({ error: 'El enlace no es de una carpeta.' }, 400);
      try { carpeta = await (await graph(`/me/drive/items/${encodeURIComponent(carpeta.id)}?select=id,name,folder,parentReference`)).json(); } catch { return json({ error: 'Esa carpeta no está en el OneDrive de la academia.' }, 403); }
      const rutaC = rutaDeItem(carpeta);
      if (!(rutaC + '/').startsWith(GESTION + '/')) return json({ error: 'Solo se pueden leer carpetas de «1. Gestion Academica».' }, 403);
      const archivos: any[] = [];
      const recorrer = async (id: string, rel: string, nivel: number) => {
        let u: string | null = `/me/drive/items/${encodeURIComponent(id)}/children?$top=200&$select=id,name,size,folder,file,lastModifiedDateTime`;
        for (let i = 0; i < 10 && u; i++) {
          const j = await (await graph(u)).json();
          for (const it of j.value || []) {
            if (it.file) archivos.push({ id: it.id, nombre: it.name, tamano: it.size, modificado: it.lastModifiedDateTime, ruta: rel });
            else if (it.folder && nivel < 2 && !it.name.startsWith('!')) await recorrer(it.id, rel ? rel + '/' + it.name : it.name, nivel + 1);
          }
          u = j['@odata.nextLink'] ? String(j['@odata.nextLink']).replace(GRAPH, '') : null;
        }
      };
      await recorrer(carpeta.id, '', 1);
      return json({ carpeta: rutaC, archivos });
    }
    if (accion === 'fichas_listar') {
      const { data: ve } = await usuario.rpc('perm_ve', { p: 'ac_alumnos' });
      if (ve !== true) return json({ error: 'No tienes permiso.' }, 403);
      // nuevo: { centro: 'montcada' } -> carpeta enlazada «academia.fichas.<centro>»; antiguo: { carpeta: '1. MEH Montcada' }
      const claveCentro = String(body.centro || '').toLowerCase();
      if (claveCentro && !/^[a-z0-9_\-]{2,30}$/.test(claveCentro)) return json({ error: 'Centro no válido.' }, 400);
      const centro = String(body.carpeta || '').trim();
      if (!claveCentro && (!/^\d{1,2}(\.\d)?\. [\w .\-]{2,40}$/.test(centro) || centro.includes('..'))) return json({ error: 'Carpeta del centro no válida.' }, 400);
      const hijos = async (base: string) => { const out: any[] = []; let url: string | null = `/me/drive/${base}/children?$top=200&$select=id,name,size,folder,file,lastModifiedDateTime`; for (let i = 0; i < 12 && url; i++) { const j = await (await graph(url)).json(); out.push(...(j.value || [])); url = j['@odata.nextLink'] ? String(j['@odata.nextLink']).replace(GRAPH, '') : null; } return out; };
      let cursos: any[];
      const baseFichas = claveCentro ? await rutaEnlazada('academia.fichas.' + claveCentro, '') : [GESTION, centro, FICHAS].join('/');
      if (!baseFichas) return json({ error: 'La carpeta de fichas de este centro no está enlazada: enlázala en Configuración › OneDrive › Carpetas.' }, 404);
      try { cursos = await hijos(`root:/${ruta(...baseFichas.split('/'))}:`); } catch (e) { return json({ error: `No se encuentra la carpeta de fichas «${baseFichas}» en OneDrive (enlázala en Configuración › OneDrive › Carpetas): ` + (e as Error).message }, 404); }
      const carpetas: any[] = [];
      for (const c of cursos.filter((x) => x.folder && /^\d{4}-\d{2}$/.test(x.name))) {
        const dentro = await hijos(`items/${encodeURIComponent(c.id)}`);
        carpetas.push({ curso: c.name, archivos: dentro.filter((x) => x.file).map((x) => ({ id: x.id, nombre: x.name, tamano: x.size, modificado: x.lastModifiedDateTime })) });
      }
      return json({ carpetas });
    }
    if (accion === 'facturas_mover') {
      if (!await puede('gastos')) return json({ error: 'No tienes permiso.' }, 403);
      const items = (Array.isArray(body.items) ? body.items : []).slice(0, 300);
      const enviadosDe = new Map<string, string>(); // carpeta de gastos -> id de «!Enviados FISCONTAL»
      const resultados: any[] = [];
      for (const it of items) {
        const id = String(it?.id || '');
        if (!/^[\w!\-]+$/.test(id)) { resultados.push({ id, ok: false, error: 'Identificador no válido.' }); continue; }
        try {
          const f = await (await graph(`/me/drive/items/${encodeURIComponent(id)}?select=id,name,file,parentReference`)).json();
          const pr = f.parentReference || {}; let p = String(pr.path || ''); try { p = decodeURIComponent(p); } catch { /* ya viene sin codificar */ }
          const seg = p.split('/').pop() || '';
          const dentro = p.includes(`/drive/root:/${FACTURAS}/`) && esCarpetaGastos(seg);
          if (!f.file || !dentro) { resultados.push({ id, ok: false, error: 'Ese archivo no está en una carpeta de gastos de FACTURAS.' }); continue; }
          let destino = enviadosDe.get(pr.id);
          if (!destino) {
            const lista = await (await graph(`/me/drive/items/${encodeURIComponent(pr.id)}/children?$top=200&$select=id,name,folder`)).json();
            destino = (lista.value || []).find((x: any) => x.folder && esEnviados(x.name))?.id; // reutiliza la que ya existe; solo crea una si no hay ninguna
            if (!destino) destino = (await (await graph(`/me/drive/items/${encodeURIComponent(pr.id)}/children`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: ENVIADOS, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }) })).json()).id;
            enviadosDe.set(pr.id, destino!);
          }
          await graph(`/me/drive/items/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parentReference: { id: destino } }) });
          resultados.push({ id, ok: true, nombre: f.name });
        } catch (e) { resultados.push({ id, ok: false, error: (e as Error).message }); }
      }
      return json({ resultados });
    }
    // ---- programaciones y recursos (solo dentro de PROG; se navega por identificador de carpeta) ----
    if (String(accion || '').startsWith('prog_')) {
      const { data: ve } = await usuario.rpc('perm_ve', { p: 'ac_programaciones' });
      if (ve !== true) return json({ error: 'No tienes permiso para ver Programaciones.' }, 403);
      const RAIZ_PROG = '/drive/root:/' + PROG;
      // ruta de la carpeta padre relativa a PROG ('' = la raíz), o null si está fuera
      const rel = (pr: any) => { let p = String(pr?.path || ''); try { p = decodeURIComponent(p); } catch { /* sin codificar */ } if (p === RAIZ_PROG) return ''; if (p.startsWith(RAIZ_PROG + '/')) return p.slice(RAIZ_PROG.length + 1); return null; };
      const forma = (x: any) => ({ id: x.id, nombre: x.name, carpeta: !!x.folder, hijos: x.folder?.childCount ?? null, tamano: x.size ?? null, modificado: x.lastModifiedDateTime || null, mime: x.file?.mimeType || null, miniatura: x.thumbnails?.[0]?.medium?.url || null });
      const oculto = (n: string) => /^(\.ds_store|thumbs\.db|desktop\.ini|icon\r?)$/i.test(n) || n.startsWith('~$') || n.startsWith('._');
      const hijos = async (dir: string, conMini: boolean) => {
        const sel = '$top=200&$select=id,name,size,folder,file,lastModifiedDateTime' + (conMini ? '&$expand=thumbnails' : '');
        const out: any[] = []; let url: string | null = `/me/drive/${dir}/children?${sel}`;
        for (let i = 0; i < 10 && url; i++) { const j = await (await graph(url)).json(); out.push(...(j.value || [])); url = j['@odata.nextLink'] ? String(j['@odata.nextLink']).replace(GRAPH, '') : null; }
        return out;
      };
      let raizId = '';
      const idRaiz = async () => raizId || (raizId = (await (await graph(`/me/drive/root:/${ruta(...PROG.split('/'))}?select=id`)).json()).id);
      // comprueba que un elemento (archivo o carpeta) está dentro de PROG; devuelve el elemento y la ruta de su carpeta
      const dentro = async (id: string) => {
        if (!/^[\w!\-]+$/.test(id)) throw new Error('Identificador no válido.');
        const f = await (await graph(`/me/drive/items/${encodeURIComponent(id)}?select=id,name,size,file,folder,parentReference`)).json();
        if (f.id === await idRaiz()) return { f, ruta: '', raiz: true };
        const r = rel(f.parentReference); if (r === null) throw new Error('Eso no está en Programaciones.');
        return { f, ruta: r ? r + '/' + f.name : f.name, raiz: false };
      };
      const carpetaDe = async (id: unknown) => { const v = String(id || ''); if (!v) return { id: await idRaiz(), ruta: '' }; const d = await dentro(v); if (!d.f.folder) throw new Error('No es una carpeta.'); return { id: d.f.id, ruta: d.ruta }; };
      const nombreSeguro = (n: string, max: number) => String(n || '').replace(/[\\/:*?"<>|#%]+/g, '_').replace(/^[.\s]+/, '').trim().slice(0, max);

      if (accion === 'prog_listar') {
        const c = await carpetaDe(body.carpeta);
        let lista: any[];
        try { lista = await hijos(`items/${encodeURIComponent(c.id)}`, true); } catch { lista = await hijos(`items/${encodeURIComponent(c.id)}`, false); }
        return json({ carpeta: c.id, ruta: c.ruta, items: lista.filter((x) => !oculto(x.name)).map(forma) });
      }
      if (accion === 'prog_buscar') {
        const c = await carpetaDe(body.carpeta);
        const q = String(body.q || '').trim().slice(0, 80);
        if (q.length < 2) return json({ items: [] });
        const j = await (await graph(`/me/drive/items/${encodeURIComponent(c.id)}/search(q='${encodeURIComponent(q.replace(/'/g, "''"))}')?$top=80&$select=id,name,size,folder,file,lastModifiedDateTime,parentReference`)).json();
        const items: any[] = [];
        for (const x of (j.value || []).slice(0, 80)) {
          if (oculto(x.name)) continue;
          let r = rel(x.parentReference);
          if (r === null && !x.parentReference?.path) { try { const d = await dentro(x.id); r = d.raiz ? null : d.ruta.split('/').slice(0, -1).join('/'); } catch { r = null; } }
          if (r === null) continue;
          if (c.ruta && !(r === c.ruta || r.startsWith(c.ruta + '/'))) continue;
          items.push({ ...forma(x), en: r, padre: x.parentReference?.id || null });
        }
        return json({ items });
      }
      if (accion === 'prog_ruta') { // migas de pan de una carpeta: [{id, nombre}] desde la raíz (para abrir una carpeta desde la búsqueda o las subidas)
        const c = await carpetaDe(body.carpeta);
        const migas: any[] = []; let id = c.id;
        for (let i = 0; i < 12 && id !== await idRaiz(); i++) { const f = await (await graph(`/me/drive/items/${encodeURIComponent(id)}?select=id,name,parentReference`)).json(); migas.unshift({ id: f.id, nombre: f.name }); id = f.parentReference?.id; if (!id) break; }
        return json({ migas });
      }
      const enlace = async (id: string) => (await (await graph(`/me/drive/items/${encodeURIComponent(id)}?select=@microsoft.graph.downloadUrl,webUrl`)).json())['@microsoft.graph.downloadUrl'];
      if (accion === 'prog_enlace') {
        if (Array.isArray(body.items)) { // varios a la vez (selección múltiple): [{ id, nombre, tamano, url }]
          const out: any[] = [];
          for (const id of body.items.slice(0, 200).map(String)) {
            try { const { f } = await dentro(id); if (f.file) out.push({ id: f.id, nombre: f.name, tamano: f.size, url: await enlace(f.id) }); } catch (e) { out.push({ id, error: (e as Error).message }); }
          }
          return json({ items: out });
        }
        const { f } = await dentro(String(body.item || ''));
        if (!f.file) return json({ error: 'No es un archivo.' }, 400);
        return json({ url: await enlace(f.id), nombre: f.name });
      }
      if (accion === 'prog_arbol') { // todos los archivos de una carpeta y sus subcarpetas (para descargarla en ZIP); máx. 1000 archivos y 6 niveles
        const c = await carpetaDe(body.carpeta);
        const raizNombre = c.ruta.split('/').pop() || 'Programaciones';
        const archivos: any[] = []; let parado = false;
        const recorrer = async (id: string, camino: string, n: number) => {
          for (const x of await hijos(`items/${encodeURIComponent(id)}`, false)) {
            if (oculto(x.name)) continue;
            if (archivos.length >= 1000) { parado = true; return; }
            if (x.folder) { if (n < 6) await recorrer(x.id, camino + x.name + '/', n + 1); else parado = true; }
            else archivos.push({ id: x.id, ruta: camino + x.name, tamano: x.size ?? 0 });
          }
        };
        await recorrer(c.id, raizNombre + '/', 1);
        return json({ nombre: raizNombre, archivos, incompleto: parado });
      }
      if (accion === 'prog_vista') { // datos para el visor: enlace de descarga, vista de Office incrustada (si la hay) y miniatura grande
        const { f } = await dentro(String(body.item || ''));
        if (!f.file) return json({ error: 'No es un archivo.' }, 400);
        const url = await enlace(f.id);
        let embed: string | null = null, mini: string | null = null;
        if (/\.(docx?|xlsx?|xlsm|pptx?|ppsx?|odt|ods|odp|rtf)$/i.test(f.name)) {
          try { embed = (await (await graph(`/me/drive/items/${encodeURIComponent(f.id)}/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json()).getUrl || null; } catch { embed = null; }
          if (!embed && url) embed = 'https://view.officeapps.live.com/op/embed.aspx?src=' + encodeURIComponent(url); // visor web de Office con el enlace temporal
        }
        try { mini = (await (await graph(`/me/drive/items/${encodeURIComponent(f.id)}/thumbnails/0/large`)).json()).url || null; } catch { mini = null; }
        return json({ nombre: f.name, tamano: f.size, mime: f.file?.mimeType || null, url, embed, miniatura: mini });
      }
      if (accion === 'prog_bytes') { // plan B si el navegador no puede bajar el enlace directo: bytes en base64 (máx. 25 MB)
        const { f } = await dentro(String(body.item || ''));
        if (!f.file) return json({ error: 'No es un archivo.' }, 400);
        if ((f.size || 0) > MAX_BYTES) return json({ error: 'El archivo pasa de 25 MB.' }, 400);
        const bytes = new Uint8Array(await (await graph(`/me/drive/items/${encodeURIComponent(f.id)}/content`)).arrayBuffer());
        let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return json({ nombre: f.name, mime: f.file?.mimeType || null, base64: btoa(bin) });
      }
      if (accion === 'prog_subir') {
        const file = form?.get('file');
        if (!(file instanceof File)) return json({ error: 'Falta el archivo.' }, 400);
        if (file.size > PROG_MAX) return json({ error: 'El archivo pasa de 50 MB.' }, 400);
        const c = await carpetaDe(body.carpeta);
        const nombre = nombreSeguro(file.name, 150) || 'archivo';
        // nunca sobrescribe: si ya existe uno con ese nombre, OneDrive le añade « 1», « 2»…
        const it = await (await graph(`/me/drive/items/${encodeURIComponent(c.id)}:/${encodeURIComponent(nombre)}:/content?@microsoft.graph.conflictBehavior=rename`, { method: 'PUT', body: await file.arrayBuffer(), headers: { 'Content-Type': file.type || 'application/octet-stream' } })).json();
        await admin.from('ac_prog_subidas').insert({ od_id: it.id, nombre: it.name, carpeta: c.ruta, carpeta_od: c.id, tamano: it.size ?? file.size, subido_por: quien.user.id });
        return json({ id: it.id, nombre: it.name });
      }
      if (accion === 'prog_carpeta') {
        const { data: ed } = await usuario.rpc('perm_edita', { p: 'ac_programaciones' });
        if (ed !== true) return json({ error: 'Solo quien edita Programaciones puede crear carpetas.' }, 403);
        const c = await carpetaDe(body.carpeta);
        const nombre = nombreSeguro(String(body.nombre || ''), 100);
        if (!nombre) return json({ error: 'Nombre de carpeta no válido.' }, 400);
        const it = await (await graph(`/me/drive/items/${encodeURIComponent(c.id)}/children`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nombre, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }) })).json();
        return json({ id: it.id, nombre: it.name });
      }
      return json({ error: 'Acción no reconocida.' }, 400);
    }
    return json({ error: 'Acción no reconocida.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});

