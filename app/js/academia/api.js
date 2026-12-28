// Acceso a datos del módulo Academia (tablas ac_*). Una pequeña caché de 60 s evita repetir consultas al cambiar de pestaña;
// cualquier escritura la vacía entera.
import { supabase, traducirError } from '../db.js';
import { limpiarNombres, normalizar } from '../ui.js';
import * as od from '../onedrive.js';
import { registrarPersonas } from '../personas.js';

const PAGE = 1000;

// ---------- centro ----------
// Cada dato de Academia es de un centro. El centro activo (el elegido arriba, o el fijo de un usuario limitado a un centro) filtra las lecturas
// y se estampa en lo que se crea. Vacío = todos los centros. Lo que cuelga de un alumno, una reunión o una persona hereda su centro.
// (La base de datos aplica lo mismo a los usuarios con centro fijo: esto es para que el resto vea solo el centro elegido.)
let centroActivo = '';
let centroPrincipal = null;
const RAIZ = new Set(['al_ofertas', 'al_teens_grupos', 'al_teens_alumnos', 'al_teens_notas', 'al_teens_config', 'al_actividades', 'ac_alumnos', 'ac_grupos', 'ac_aulas', 'ac_profesoras', 'ac_tareas', 'ac_reuniones', 'ac_documentos', 'ac_biblioteca_items', 'ac_remesas', 'ac_responsables', 'ac_wp_alumnos', 'ac_wp_movimientos', 'ac_wp_registro', 'ac_wp_packs']);
// calendario por centro (0188): marcas, eventos, colegios y enlaces son de un centro o comunes (centro_id vacío).
// Con un centro elegido se ve lo suyo y lo común; lo nuevo se crea en el centro elegido (o común con «Todos los centros»), salvo que se diga otro.
const COMUNES = new Set(['ac_calendario_marcas', 'ac_calendario_eventos', 'ac_colegios_ref', 'ac_calendario_feeds']);
let listaCentros = [];
export const centrosLista = () => listaCentros;
export function setCentro(id, principalId, centros) {
  if (centros) listaCentros = centros.filter((c) => c.activo !== false);
  const nuevo = id || '';
  const cambia = nuevo !== centroActivo;
  centroActivo = nuevo; centroPrincipal = principalId || null;
  if (cambia) invalidar();
}
const conCentro = (tabla, f) => conCentro0(tabla, limpiarNombres(tabla, f));
const conCentro0 = (tabla, f) => ((RAIZ.has(tabla) || COMUNES.has(tabla)) && centroActivo && f.centro_id === undefined ? { ...f, centro_id: centroActivo } : f);
// filas que cuelgan de un alumno (campo alumno_id): solo las de los alumnos del centro activo; las sueltas (sin alumno) son del principal
async function delCentro(filas, campo = 'alumno_id') {
  if (!centroActivo) return filas;
  const ids = new Set((await alumnos()).map((a) => a.id));
  return filas.filter((f) => (f[campo] ? ids.has(f[campo]) : centroActivo === centroPrincipal));
}
// filas que cuelgan de una persona (profile_id): las de quienes trabajan en el centro activo (o en todos)
export async function delCentroPersonas(filas) {
  if (!centroActivo) return filas;
  const ids = new Set((await usuarios().catch(() => null))?.map((u) => u.id) || []);
  return ids.size ? filas.filter((f) => ids.has(f.profile_id)) : filas;
}
const chk = ({ data, error }) => { if (error) throw new Error(traducirError(error)); return data; };

// Lee todas las filas: la primera página y, si viene llena, las siguientes de 4 en 4 en paralelo (antes una a una).
async function all(tabla, cols = '*', build) {
  const pag = async (from) => {
    let q = supabase.from(tabla).select(cols);
    if (centroActivo && RAIZ.has(tabla)) q = centroActivo === centroPrincipal ? q.or(`centro_id.is.null,centro_id.eq.${centroActivo}`) : q.eq('centro_id', centroActivo);
    else if (centroActivo && COMUNES.has(tabla)) q = q.or(`centro_id.is.null,centro_id.eq.${centroActivo}`);
    if (build) q = build(q);
    return chk(await q.order('id').range(from, from + PAGE - 1));
  };
  const out = await pag(0);
  if (out.length < PAGE) return out;
  const LOTE = 4;
  for (let n = 1; ; n += LOTE) {
    const lotes = await Promise.all(Array.from({ length: LOTE }, (_, i) => pag((n + i) * PAGE)));
    for (const rows of lotes) out.push(...rows);
    if (lotes[LOTE - 1].length < PAGE) break;
    if (lotes.some((r) => r.length < PAGE)) break;
  }
  return out;
}

// Caché «sirve lo que hay y refresca por detrás»: los datos se entregan al instante y, si tienen más de TTL, se renuevan en segundo plano.
// Cualquier escritura propia la vacía entera. Pasados MAX_EDAD sin renovarse se espera a los datos nuevos.
const cache = new Map();
const TTL = 30000;
const MAX_EDAD = 600000;
function cargar(key, fn) {
  const p = fn();
  const e = { t: Date.now(), p, fn, listo: false };
  cache.set(key, e);
  p.then(() => { e.listo = true; }, () => { if (cache.get(key) === e) cache.delete(key); });
  return e;
}
function memo(key, fn) {
  const c = cache.get(key);
  if (c) {
    const edad = Date.now() - c.t;
    if (edad < TTL || !c.listo) return c.p;
    if (edad < MAX_EDAD) { // refresco en segundo plano; si falla se conserva lo anterior
      c.t = Date.now(); const v0 = c.v || 0;
      fn().then((v) => { if (cache.get(key) === c && (c.v || 0) === v0) c.p = Promise.resolve(v); }, () => { c.t = 0; });
      return c.p;
    }
  }
  return cargar(key, fn).p;
}
export const invalidar = () => cache.clear();
// Invalidación fina: una escritura solo afecta a las lecturas de su tabla (y a las que la incluyen), no a toda la caché.
const CLAVES = {
  ac_remesas_lista: /^rlista$/, ac_domiciliaciones: /^domis$/, ac_domiciliacion_notas: /^dnotas$/, ac_cuota_cambios: /^ccamb/, ac_remesa_cambios: /^rcamb/, ac_remesa_envios: /^renv/, ac_remesa_envio_resumen: /^renv/, ac_remesa_envio_lineas: /^renvl/,
  ac_cuotas: /^cuo/, ac_inscripciones: /^ins/, ac_wp_precios: /^wpp/, ac_remesas: /^rem/,
  ac_grupos: /^(grupos|ag|gruposTodos)/, ac_sesiones: /^grupos/, ac_alumno_grupo: /^(grupos|ag|gruposTodos)/,
  ac_recogidas: /^rec/, ac_recogidas_pagos: /^rpag/, ac_autorizaciones_salida: /^asal/, ac_enlaces_carpeta: /^enlcarp/, ac_tareas: /^tareas$/, ac_prestamos: /^prestamos$/, ac_contactos: /^contactos$/,
  ac_cuotas_tarifa: /^cuotasTarifa$/, ac_descuentos: /^(descuentos|listas)$/, ac_listas: /^listas/, ac_autorizados: /^autorizados$/, ac_autorizados_priv: /^$/,
  ac_anotaciones: /^anot/, ac_reuniones: /^reuniones$/, ac_reunion_temas: /^temas$/, ac_mejoras_software: /^mejoras$/, ac_cambios_software: /^cambiosSw$/, ac_cambios_leidos: /^cambiosLeidos$/, ac_wp_alumnos: /^wpAl/, ac_wp_movimientos: /^wpMov/, ac_wp_registro: /^wpReg/, ac_wp_packs: /^wpPacks/, ac_portal_docs: /^portalDocs$/, ac_documentos: /^documentos$/, ac_fichas: /^fichas/, ac_alumno_docs: /^adocs/, ac_seguimientos: /^segs/,
  ac_biblioteca_items: /^(bibitems|merchmov)$/, ac_merch_movimientos: /^(merchmov|bibitems)$/, ac_bajas: /^bajas$/, ac_tutorias: /^tutorias$/, ac_formularios: /^formularios$/, ac_formulario_respuestas: /^formresp/, ac_nivel_historial: /^nivelHistorial$/, ac_calendario_marcas: /^cal/, ac_calendario_eventos: /^cal/, ac_evento_asignados: /^evAsig$/,
  ac_profesoras: /^profesoras$/, ac_aulas: /^aulas$/, ac_vinculos: /^vinculos$/, ac_responsables: /^(responsables|alumnos)$/,
  ac_alumnos: /^(alumnos|bajas|prestamos|merchmov|tutorias|anot|rec|rpag|ag)/,
  al_actividades: /^alact$/, al_ofertas: /^alof$/,
  ac_formulario_gastos: /^formgastos$/,
  ac_grupo_pendientes: /^grupos/, ac_profesora_bloqueos: /^bloqueos$/, ac_aula_usos: /^aulaUsos/,
  al_teens_grupos: /^teens$/, al_teens_alumnos: /^teens$/, al_teens_notas: /^teens$/, al_teens_config: /^teens$/,
};
// tablas cuyas filas se parchean en la propia caché sin volver a descargar nada (la fila ya viene completa de la escritura)
const PARCHEABLES = new Set(['ac_cuotas', 'ac_inscripciones', 'ac_wp_precios', 'ac_remesas', 'ac_recogidas_pagos']);
function tocar(tabla, ids, cambio) { // cambio: fila completa devuelta por la base de datos, o parche a mezclar
  const re = CLAVES[tabla];
  if (!re || !PARCHEABLES.has(tabla) || !ids?.length) return invalidarTabla(tabla);
  const set = new Set(ids);
  for (const [key, c] of cache) {
    if (!re.test(key)) continue;
    if (!c.listo) { cache.delete(key); continue; }
    c.v = (c.v || 0) + 1; // un refresco que empezó antes de este cambio ya no puede pisarlo
    c.p = c.p.then((filas) => (Array.isArray(filas) ? filas.map((f) => (set.has(f.id) ? { ...f, ...cambio } : f)) : filas));
    c.t = Date.now();
  }
}
export function invalidarTabla(tabla) {
  const re = CLAVES[tabla];
  if (!re) return invalidar(); // tabla sin reglas: lo seguro es vaciar todo
  for (const key of [...cache.keys()]) if (re.test(key)) cache.delete(key);
}
// Renueva por detrás todo lo que la app ya ha descargado (se llama cada pocos minutos mientras está abierta).
export function refrescarTodo() {
  for (const [key, c] of cache) {
    if (!c.listo || Date.now() - c.t < TTL) continue;
    c.t = Date.now(); const v0 = c.v || 0;
    c.fn().then((v) => { if (cache.get(key) === c && (c.v || 0) === v0) c.p = Promise.resolve(v); }, () => { c.t = 0; });
  }
}

// ---------- lecturas ----------
// listas con id, color y orden (para los desplegables de colores y su editor): { lista: [{ id, valor, color, orden }] }
export const listasColor = () => memo('listasColor', async () => {
  const o = {};
  for (const x of (await all('ac_listas')).sort((a, b) => a.orden - b.orden || a.valor.localeCompare(b.valor))) (o[x.lista] ||= []).push({ id: x.id, valor: x.valor, color: x.color || null, orden: x.orden, edad_min: x.edad_min ?? null, edad_max: x.edad_max ?? null, pide_alumno: !!x.pide_alumno });
  return o;
});
// cambia un texto de contacto en todos los contactos que lo usan (al renombrar un valor de lista)
export async function renombrarEnContactos(columna, viejo, nuevo) {
  chk(await supabase.from('ac_contactos').update({ [columna]: nuevo }).eq(columna, viejo));
  invalidarTabla('ac_contactos');
}
export async function contarEnContactos(columna, valor) {
  const r = await supabase.from('ac_contactos').select('id', { count: 'exact', head: true }).eq(columna, valor);
  return r.count || 0;
}
export const listas = () => memo('listas', async () => {
  const o = {};
  for (const x of (await all('ac_listas')).sort((a, b) => a.orden - b.orden)) (o[x.lista] ||= []).push(x.valor);
  // los descuentos se configuran en Configuración > Cuotas y descuentos: si hay, esos nombres sustituyen a los de la lista
  const d = await all('ac_descuentos').catch(() => []);
  if (d.length) o.descuento = d.filter((x) => x.activo).sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre)).map((x) => x.nombre);
  return o;
});
export const alumnos = () => memo('alumnos', () => all('ac_alumnos', '*, responsable:ac_responsables(id,apellidos,nombre,email,telefono)'));
export const vinculos = () => memo('vinculos', async () => delCentro(await all('ac_vinculos')));
export const profesoras = () => memo('profesoras', () => all('ac_profesoras').then((l) => l.sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre))));
export const aulas = () => memo('aulas', () => all('ac_aulas').then((l) => l.sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre))));
export const grupos = (curso) => memo('grupos' + curso, () => all('ac_grupos', '*, sesiones:ac_sesiones(*), miembros:ac_alumno_grupo(id,alumno_id,fecha_alta,fecha_baja,dias), pendientes:ac_grupo_pendientes(*)', (q) => q.eq('curso_id', curso)));
export const gruposDeAlumnos = (curso) => memo('ag' + curso, async () => {
  const gs = await grupos(curso);
  const m = new Map();
  for (const g of gs) for (const x of g.miembros) if (!x.fecha_baja) (m.get(x.alumno_id) || m.set(x.alumno_id, []).get(x.alumno_id)).push(g);
  return m;
});
export const bloqueos = () => memo('bloqueos', () => all('ac_profesora_bloqueos'));
export const aulaUsos = (curso) => memo('aulaUsos' + curso, () => all('ac_aula_usos', '*', (q) => q.eq('curso_id', curso))); // uso de aulas como el Excel
export const calendarioDias = (curso) => memo('cal' + curso, () => all('ac_calendario_marcas', '*', (q) => q.eq('curso_id', curso)));
export const eventoAsignados = () => memo('evAsig', () => all('ac_evento_asignados')); // a quién se asigna cada formación / evento y si ha asistido
export const calendarioEventos = (curso) => memo('cal-ev' + curso, () => all('ac_calendario_eventos', '*', (q) => q.eq('curso_id', curso)));
export const inscripciones = (curso) => memo('ins' + curso, async () => delCentro(await all('ac_inscripciones', '*', (q) => q.eq('curso_id', curso))));
export const cuotas = (curso) => memo('cuo' + curso, async () => delCentro(await all('ac_cuotas', '*', (q) => q.eq('curso_id', curso))));
export const wpPrecios = (curso) => memo('wpp' + curso, () => all('ac_wp_precios', '*', (q) => q.eq('curso_id', curso)));
export const remesas = (curso) => memo('rem' + curso, () => all('ac_remesas', '*', (q) => q.eq('curso_id', curso)).then((l) => l.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))));
export const remesasLista = () => memo('rlista', () => all('ac_remesas_lista').then((l) => l.sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es', { numeric: true }))));
export const domiciliaciones = () => memo('domis', () => all('ac_domiciliaciones'));
export const domiNotas = () => memo('dnotas', () => all('ac_domiciliacion_notas').then((l) => l.sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))));
export const remesaCambios = (curso) => memo('rcamb' + curso, () => all('ac_remesa_cambios', '*', (q) => q.eq('curso_id', curso)).then((l) => l.sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))));
// sin caché: son pocas filas y el resaltado de cuota cambiada tiene que ser el de ahora mismo
export const cuotaCambios = (curso) => all('ac_cuota_cambios', '*', (q) => q.eq('curso_id', curso));
export const remesaEnvios = (curso) => memo('renv' + curso, () => all('ac_remesa_envios', '*, resumen:ac_remesa_envio_resumen(*)', (q) => q.eq('curso_id', curso)));
export const remesaEnvioLineas = (envio) => memo('renvl' + envio, () => all('ac_remesa_envio_lineas', '*', (q) => q.eq('envio_id', envio)));
export const bajas = () => memo('bajas', async () => delCentro(await all('ac_bajas', '*, alumno:ac_alumnos(id,num,apellidos,nombre,nivel,modalidad,estado)')));
export const contactos = () => memo('contactos', async () => delCentro(await all('ac_contactos')));
export const tutorias = () => memo('tutorias', async () => delCentro(await all('ac_tutorias', '*, alumno:ac_alumnos(id,apellidos,nombre), profesora:ac_profesoras(id,nombre)')));
// formularios por centro: los del centro elegido (sin centro = principal) y todas las plantillas, que son compartidas
export const centroActual = () => centroActivo || null;
const formDelCentro = (f) => f.plantilla || !centroActivo || (f.centro_id ? f.centro_id === centroActivo : centroActivo === centroPrincipal);
export const formularios = () => memo('formularios', () => all('ac_formularios').then((l) => l.filter(formDelCentro).sort((a, b) => a.titulo.localeCompare(b.titulo))));
// respuestas de formularios nuevas y sin abrir (aviso de la parte superior)
export async function contarFormNuevas() {
  let q = supabase.from('ac_formulario_respuestas').select('id', { count: 'exact', head: true }).eq('estado', 'nueva').is('visto_at', null);
  if (centroActivo) { const ids = (await formularios().catch(() => [])).filter((f) => !f.plantilla).map((f) => f.id); if (!ids.length) return 0; q = q.in('formulario_id', ids); }
  const { count, error } = await q;
  return error ? 0 : count || 0;
}
export const formRespuestas = (formId) => memo('formresp' + formId, () => all('ac_formulario_respuestas', '*, alumno:ac_alumnos(id,apellidos,nombre)', (q) => q.eq('formulario_id', formId)));
export const anotaciones = (alumnoId) => memo('anot' + (alumnoId || ''), async () => delCentro(await all('ac_anotaciones', '*, alumno:ac_alumnos(id,apellidos,nombre), profesora:ac_profesoras(id,nombre)', alumnoId ? (q) => q.eq('alumno_id', alumnoId) : undefined)));
// el responsable se resuelve con la lista de usuarios (ac_seguimientos tiene dos claves a profiles: responsable y creador, y el «embed» sería ambiguo)
export const seguimientos = () => memo('segs', async () => {
  const [filas, us] = await Promise.all([all('ac_seguimientos', '*, alumno:ac_alumnos(id,apellidos,nombre)'), usuarios().catch(() => [])]);
  const por = new Map(us.map((u) => [u.id, u]));
  return (await delCentro(filas)).map((x) => ({ ...x, responsable: por.get(x.responsable_id) ? { id: x.responsable_id, nombre: por.get(x.responsable_id).nombre } : null }));
});
// «Seguimiento general» del alumno: el hilo donde caen las anotaciones que no son de un seguimiento concreto (p. ej. las tutorías hechas)
export const TITULO_GENERAL = 'Seguimiento general';
export async function hiloGeneral(alumno_id) {
  const hilo = (await seguimientos()).find((x) => x.alumno_id === alumno_id && x.titulo === TITULO_GENERAL);
  return hilo || ins('ac_seguimientos', { alumno_id, titulo: TITULO_GENERAL });
}
export const prestamos = () => memo('prestamos', async () => delCentro(await all('ac_prestamos', '*, alumno:ac_alumnos(id,apellidos,nombre)')));
export const bibItems = () => memo('bibitems', () => all('ac_biblioteca_items'));
export const merchMovs = () => memo('merchmov', () => all('ac_merch_movimientos', '*, alumno:ac_alumnos(id,apellidos,nombre)'));
export const recogidas = (curso) => memo('rec' + curso, async () => delCentro(await all('ac_recogidas', '*, alumno:ac_alumnos(id,apellidos,nombre,intolerancias,colegio,nivel,fecha_nacimiento)', (q) => q.eq('curso_id', curso))));
// documentos base en blanco para imprimir (Autorizaciones › «📄 Documentos base»)
export const plantillas = () => memo('plantillas', async () => chk(await supabase.from('ac_plantillas').select('*').eq('activa', true).order('orden').order('titulo')));
export const autorizacionesSalida = (curso) => memo('asal' + curso, async () => delCentro(await all('ac_autorizaciones_salida', '*, alumno:ac_alumnos(id,apellidos,nombre,colegio,nivel,fecha_nacimiento)', (q) => q.eq('curso_id', curso))));
// enlaces a carpetas de OneDrive (clave → url): extraescolares por centro y autorizaciones de salida
// cada centro tiene sus carpetas: la clave se guarda como «salidas--montcada», «extra_fedac--alcantarilla»… («Todos los centros» = el principal)
export const centroCarpetas = () => { const c = listaCentros.find((x) => x.id === centroActivo) || listaCentros.find((x) => x.principal) || listaCentros[0]; return normalizar(c?.nombre || 'montcada').replace(/[^a-z0-9]+/g, '_'); };
export const claveCarpeta = (clave) => `${clave}--${centroCarpetas()}`;
export const enlacesCarpeta = () => memo('enlcarp' + centroCarpetas(), async () => { const suf = `--${centroCarpetas()}`; return new Map(chk(await supabase.from('ac_enlaces_carpeta').select('clave,url')).filter((x) => x.clave.endsWith(suf)).map((x) => [x.clave.slice(0, -suf.length), x.url])); });
export async function guardarEnlaceCarpeta(clave, url) { chk(await supabase.from('ac_enlaces_carpeta').upsert({ clave: claveCarpeta(clave), url: url || null }, { onConflict: 'clave' })); invalidarTabla('ac_enlaces_carpeta'); }
export const recogidasPagos = (curso) => memo('rpag' + curso, async () => delCentro(await all('ac_recogidas_pagos', '*, alumno:ac_alumnos(id,apellidos,nombre)', (q) => q.eq('curso_id', curso))));
export const autorizados = () => memo('autorizados', async () => (await delCentro(await all('ac_autorizados'))).sort((a, b) => a.orden - b.orden));
export const autorizadosPriv = (ids) => (ids?.length ? supabase.from('ac_autorizados_priv').select('*').in('autorizado_id', ids).then(chk) : Promise.resolve([]));
export const tareas = () => memo('tareas', () => all('ac_tareas'));
export const reuniones = () => memo('reuniones', () => all('ac_reuniones'));
export const mejoras = () => memo('mejoras', () => all('ac_mejoras_software'));
// Welcome Packs (Stocks): pack de cada alumno, stock por nivel y comentarios/cambios
export const wpAlumnos = (curso) => memo('wpAl' + curso, () => all('ac_wp_alumnos', '*', (q) => q.eq('curso_id', curso)));
export const wpMovimientos = (curso) => memo('wpMov' + curso, () => all('ac_wp_movimientos', '*', (q) => q.eq('curso_id', curso)));
export const wpPacks = (curso) => memo('wpPacks' + curso, () => all('ac_wp_packs', '*', (q) => q.eq('curso_id', curso)));
export const wpRegistro = (curso) => memo('wpReg' + curso, () => all('ac_wp_registro', '*', (q) => q.eq('curso_id', curso)));
export const cambiosSoftware = () => memo('cambiosSw', () => all('ac_cambios_software'));
// «leído» de cada usuario (RLS: cada uno solo ve y toca los suyos)
export const cambiosLeidos = () => memo('cambiosLeidos', () => all('ac_cambios_leidos'));
export const marcarCambiosLeidos = (ids, uid) => insMany('ac_cambios_leidos', ids.map((cambio_id) => ({ cambio_id, user_id: uid })), { onConflict: 'cambio_id,user_id', ignorar: true });
export async function desmarcarCambioLeido(id, uid) { chk(await supabase.from('ac_cambios_leidos').delete().eq('cambio_id', id).eq('user_id', uid)); invalidarTabla('ac_cambios_leidos'); }
export const temas = () => memo('temas', async () => {
  const t = await all('ac_reunion_temas');
  if (!centroActivo) return t;
  const r = new Set((await reuniones()).map((x) => x.id));
  return t.filter((x) => r.has(x.reunion_id));
});
export const documentos = () => memo('documentos', () => all('ac_documentos'));
export const fichas = () => memo('fichas', () => all('ac_fichas'));
// hoja firmada escaneada (bucket privado academia-fichas)
export async function subirFichaFirmada(fichaId, file) {
  const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ruta = `${fichaId}/firmada-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('academia-fichas').upload(ruta, file, { upsert: true, contentType: file.type || undefined });
  if (error) throw new Error(traducirError(error));
  return ruta;
}
// compañeros de equipo (para asignar tareas): lo devuelve una función del servidor porque un usuario normal solo puede leer su propio perfil
export const usuarios = () => memo('usuarios', async () => {
  const [lista, colores] = await Promise.all([supabase.rpc('equipo_tareas').then(chk), supabase.rpc('equipo_colores').then(({ data }) => data || [], () => [])]);
  const col = new Map(colores.map((c) => [c.id, c.color]));
  const out = lista.filter((u) => !centroActivo || !u.centro_id || u.centro_id === centroActivo).map((u) => ({ ...u, color: col.get(u.id) || null }));
  registrarPersonas(out);
  return out;
});
// DNI / IBAN: solo los devuelve la base de datos a quien tiene el permiso de Pagos
export const privadosDomi = (ids) => (ids?.length ? supabase.from('ac_domiciliaciones_priv').select('*').in('domiciliacion_id', ids).then(chk) : Promise.resolve([]));
export async function guardarIbanDomi(domiciliacion_id, iban) { chk(await supabase.from('ac_domiciliaciones_priv').upsert({ domiciliacion_id, iban }, { onConflict: 'domiciliacion_id' })); }
// cambia el IBAN en la ficha del responsable y en las domiciliaciones del alumno (y hermanos con el anterior); queda en ac_iban_historial
export async function cambiarIban(alumno_id, iban) { chk(await supabase.rpc('ac_cambiar_iban', { p_alumno: alumno_id, p_iban: iban })); }
export const historialIban = (alumno_id) => supabase.from('ac_iban_historial').select('*, quien:profiles(nombre)').eq('alumno_id', alumno_id).order('at', { ascending: false }).then(chk);
export const privados = (ids) => (ids?.length ? supabase.from('ac_responsables_priv').select('*').in('responsable_id', ids).then(chk) : Promise.resolve([]));

// ---------- escrituras ----------
export async function ins(tabla, fila) { const r = chk(await supabase.from(tabla).insert(conCentro(tabla, fila)).select().single()); invalidarTabla(tabla); return r; }
export async function insMany(tabla, filas, { lote = 200, onConflict, ignorar = false } = {}) {
  const out = [];
  for (let i = 0; i < filas.length; i += lote) {
    const trozo = filas.slice(i, i + lote).map((f) => conCentro(tabla, f));
    const q = onConflict ? supabase.from(tabla).upsert(trozo, { onConflict, ignoreDuplicates: ignorar }) : supabase.from(tabla).insert(trozo);
    const r = chk(await q.select());
    out.push(...(r || []));
  }
  invalidarTabla(tabla);
  return out;
}
export async function upd(tabla, id, parche) {
  const r = chk(await supabase.from(tabla).update(limpiarNombres(tabla, parche)).eq('id', id).select().single()); tocar(tabla, [id], r);
  return r;
}
export async function del(tabla, id) { chk(await supabase.from(tabla).delete().eq('id', id)); invalidarTabla(tabla); }
export async function delMany(tabla, ids, lote = 100) { for (let i = 0; i < ids.length; i += lote) chk(await supabase.from(tabla).delete().in('id', ids.slice(i, i + lote))); invalidarTabla(tabla); }
export async function delWhere(tabla, col, valor) { chk(await supabase.from(tabla).delete().eq(col, valor)); invalidarTabla(tabla); }
export async function guardarPrivados(responsable_id, datos) {
  chk(await supabase.from('ac_responsables_priv').upsert(limpiarNombres('ac_responsables_priv', { responsable_id, ...datos }), { onConflict: 'responsable_id' }));
}
// Mensualidades de un alumno que aún no se han pagado, desde un mes del curso (incluido) en adelante: pone ese importe.
// Sirve para propagar un cambio de cuota (Pagos y listado de Remesas leen de aquí) y para dejar a 0 las de un alumno de baja.
export const MESES_CURSO = ['septiembre', 'octubre', 'noviembre', 'diciembre', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto'];
const MESES_CAL = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const mesDeFecha = (iso) => MESES_CAL[Number(String(iso).slice(5, 7)) - 1];
export async function cuotasDesde(alumno_id, curso_id, desdeMes, importe, comentario) {
  const i0 = MESES_CURSO.indexOf(desdeMes); if (i0 < 0) return 0;
  const parche = { importe }; if (comentario) parche.comentario = comentario;
  const r = chk(await supabase.from('ac_cuotas').update(parche).eq('alumno_id', alumno_id).eq('curso_id', curso_id).eq('concepto', 'mensualidad').eq('estado', 'pendiente').in('mes', MESES_CURSO.slice(i0)).select('id'));
  invalidarTabla('ac_cuotas'); return (r || []).length;
}
// mes del próximo pago: el siguiente al de la última remesa enviada del curso (o el mes en curso si aún no se ha enviado ninguna)
export async function mesProximoPago(curso_id) {
  const envios = await remesaEnvios(curso_id).catch(() => []);
  const u = [...envios].sort((a, b) => (b.enviado_el || '').localeCompare(a.enviado_el || ''))[0];
  const hoy = new Date(); const mesHoy = MESES_CAL[hoy.getMonth()];
  if (!u || MESES_CAL.indexOf(u.mes) < 0) return mesHoy;
  return MESES_CAL[(MESES_CAL.indexOf(u.mes) + 1) % 12];
}
// Tras enviar la remesa de un mes, la base del mes siguiente es lo enviado: las mensualidades pendientes del mes siguiente que nadie ha tocado
// a mano (sin «updated_by») se igualan al importe mensual enviado. Las que alguien cambió a mano (Pagos, ficha) se respetan.
export async function alinearMesSiguiente(curso_id, mesEnviado, items) {
  const sig = MESES_CAL[(MESES_CAL.indexOf(mesEnviado) + 1) % 12];
  if (!MESES_CURSO.includes(sig) || sig === 'septiembre') return { mes: sig, n: 0 };
  const porImporte = new Map();
  for (const it of items) { if (!(it.importe > 0)) continue; const k = it.importe.toFixed(2); (porImporte.get(k) || porImporte.set(k, []).get(k)).push(it.alumno_id); }
  let n = 0;
  for (const [imp, ids] of porImporte) for (let i = 0; i < ids.length; i += 100) {
    const r = chk(await supabase.from('ac_cuotas').update({ importe: Number(imp) }).eq('curso_id', curso_id).eq('concepto', 'mensualidad').eq('mes', sig).eq('estado', 'pendiente').is('updated_by', null)
      .neq('importe', Number(imp)).in('alumno_id', ids.slice(i, i + 100)).select('id'));
    n += (r || []).length;
  }
  invalidarTabla('ac_cuotas'); return { mes: sig, n };
}
export async function generarCuotas(curso, mes) { const r = chk(await supabase.rpc('ac_generar_cuotas', { p_curso: curso, p_mes: mes })); invalidarTabla('ac_cuotas'); return r; }
export async function updMany(tabla, ids, parche, lote = 100) {
  for (let i = 0; i < ids.length; i += lote) chk(await supabase.from(tabla).update(limpiarNombres(tabla, parche)).in('id', ids.slice(i, i + lote)));
  tocar(tabla, ids, parche);
}
export const descuentos = () => memo('descuentos', () => all('ac_descuentos').then((l) => l.sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre))));
export const cuotasTarifa = () => memo('cuotasTarifa', () => all('ac_cuotas_tarifa').then((l) => l.sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre))));
// todos los grupos de todos los cursos con sus miembros (historial de niveles de cada alumno)
export const gruposTodos = () => memo('gruposTodos', () => all('ac_grupos', 'id,nombre,nivel,curso_id,miembros:ac_alumno_grupo(alumno_id,fecha_alta,fecha_baja)'));
export const nivelHistorial = () => memo('nivelHistorial', async () => delCentro(await all('ac_nivel_historial')));
export const portalDocs = () => memo('portalDocs', async () => (await delCentroPersonas(await all('ac_portal_docs'))).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')));
// archivos del portal del trabajador (bucket privado «trabajadores»; ruta = <id del usuario>/<fecha>-<nombre>)
export async function subirPortal(profileId, file) {
  // con OneDrive conectado, el archivo va allí («od:<id>» en la columna ruta); si no, a Supabase Storage
  if ((await od.estado()).conectado) return od.subir('portal', profileId, file);
  const limpio = file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\-]+/g, '_');
  const ruta = `${profileId}/${Date.now()}-${limpio}`;
  const { error } = await supabase.storage.from('trabajadores').upload(ruta, file, { contentType: file.type || 'application/pdf', upsert: false });
  if (error) throw new Error(traducirError(error));
  return ruta;
}
export async function urlPortal(ruta) {
  if (od.esOD(ruta)) { // la fila se busca con la sesión del usuario: si no la ve, no hay enlace
    const { data } = await supabase.from('ac_portal_docs').select('id').eq('ruta', ruta).maybeSingle();
    if (!data) throw new Error('No tienes acceso a este documento.');
    return od.enlace('ac_portal_docs', data.id);
  }
  const { data, error } = await supabase.storage.from('trabajadores').createSignedUrl(ruta, 600);
  if (error) throw new Error(traducirError(error));
  return data.signedUrl;
}
export async function quitarArchivoPortal(ruta) {
  if (od.esOD(ruta)) { await od.quitar('portal', ruta).catch(() => {}); return; }
  await supabase.storage.from('trabajadores').remove([ruta]); }
// documentos de los alumnos (fichas de inscripción, autorizaciones…). alumno_id null = archivo de la carpeta aún sin relacionar
export const alumnoDocs = () => memo('adocs', async () => delCentro(await all('ac_alumno_docs'), 'alumno_id').then((l) => l.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true }))));
// subir un documento: con OneDrive conectado va a MEH Web/academia/alumnos/<num>; si no, al bucket privado «alumnos-docs»
export async function subirDocAlumno(alumno, file) {
  if ((await od.estado()).conectado) return od.subir('academia', `alumnos/${Math.trunc(Number(alumno.num) || 0)} ${nombreCorto(alumno)}`, file);
  const limpio = file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\-]+/g, '_').slice(-80);
  const ruta = `${alumno.id}/${Date.now()}-${limpio}`;
  const { error } = await supabase.storage.from('alumnos-docs').upload(ruta, file, { contentType: file.type || 'application/pdf', upsert: false });
  if (error) throw new Error(traducirError(error));
  return ruta;
}
const nombreCorto = (a) => `${a.nombre || ''} ${a.apellidos || ''}`.trim().replace(/[^\w ñÑáéíóúÁÉÍÓÚüÜçÇ]+/g, '').slice(0, 40);
export async function urlDocAlumno(doc) {
  if (od.esOD(doc.ruta)) return od.enlace('ac_alumno_docs', doc.id);
  const { data, error } = await supabase.storage.from('alumnos-docs').createSignedUrl(doc.ruta, 600);
  if (error) throw new Error(traducirError(error));
  return data.signedUrl;
}
// quita el registro; el archivo solo se borra si lo subió la web (los de la carpeta de fichas de OneDrive no se tocan nunca)
export async function quitarDocAlumno(doc) {
  if (doc.origen === 'subida') { if (od.esOD(doc.ruta)) await od.quitar('academia', doc.ruta).catch(() => {}); else await supabase.storage.from('alumnos-docs').remove([doc.ruta]); }
  await del('ac_alumno_docs', doc.id);
}
export const responsables = () => memo('responsables', () => all('ac_responsables'));
// actividades del módulo Alumnos (salidas, talleres…): tabla de centro, por eso se lee desde aquí
export const alOfertas = () => memo('alof', () => all('al_ofertas'));
export const alActividades = () => memo('alact', () => all('al_actividades').then((l) => l.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')))));

// TEENS Championship (módulo Alumnos): grupos, alumnos, notas en bruto y configuración de pesos/totales
export const alTeens = () => memo('teens', async () => { const [grupos, alumnos, notas, config] = await Promise.all([all('al_teens_grupos'), all('al_teens_alumnos'), all('al_teens_notas'), all('al_teens_config')]); return { grupos, alumnos, notas, config }; });

// lee una foto o PDF de una ficha de inscripción (función del servidor «escanear-ficha»); no guarda nada
export async function escanearFicha(imagen, tipo) {
  const { data, error } = await supabase.functions.invoke('escanear-ficha', { body: { imagen, tipo } });
  let det = data;
  if (error) { try { det = await error.context.json(); } catch { det = { error: error.message }; } }
  if (!det || det.error) { const e = new Error(det?.error === 'sin_clave' ? 'La lectura de fichas aún no está activada (falta la clave del servicio).' : det?.error || 'No se ha podido leer la ficha'); e.sinClave = det?.error === 'sin_clave'; throw e; }
  return det.datos;
}

// ---------- Recogidas: documentos de los padres (bucket privado) ----------
const NOMBRE_SEGURO = (n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\-]+/g, '_').slice(-80);
export async function subirDocRecogida(file, alumnoId, tipo) {
  const ruta = `${alumnoId}/${tipo}-${Date.now()}-${NOMBRE_SEGURO(file.name)}`;
  const { error } = await supabase.storage.from('recogidas-docs').upload(ruta, file, { contentType: file.type || 'application/pdf', upsert: false });
  if (error) throw new Error(traducirError(error));
  return ruta;
}
export async function urlDocRecogida(ruta) {
  const { data, error } = await supabase.storage.from('recogidas-docs').createSignedUrl(ruta, 600);
  if (error) throw new Error(traducirError(error));
  return data.signedUrl;
}

// Precarga en segundo plano tras entrar: lo que usan Alumnos, Pagos, Remesas, Horarios… del curso para que al cambiar de pestaña ya esté descargado.
export function precargar(curso) {
  if (!curso) return;
  const t = [listas, alumnos, vinculos, profesoras, aulas, cuotasTarifa, () => grupos(curso), () => inscripciones(curso), () => cuotas(curso), () => wpPrecios(curso), () => remesas(curso)];
  let i = 0;
  const siguiente = () => { const f = t[i++]; if (!f) return; Promise.resolve().then(f).catch(() => {}).finally(() => setTimeout(siguiente, 30)); };
  siguiente(); siguiente(); // dos en paralelo para no saturar la conexión
}

// lectura genérica de una tabla (sin caché), para módulos que guardan sus propias tablas (p. ej. borradores de horario)
export const filas = (tabla, cols = '*', build) => all(tabla, cols, build);

// Agenda: quién puede ver (y editar) las tareas de quién, además de las suyas (ver 0175)
export const tareasCompartir = () => memo('tareas_compartir', () => all('ac_tareas_compartir'));
// llamada a una función de la base de datos (RPC)
export const rpc = (fn, args) => supabase.rpc(fn, args).then(chk);
// Agenda: grupos para asignar tareas y puntos fijos de las reuniones (0177)
export const tareasGrupos = () => memo('tareas_grupos', () => all('ac_tareas_grupos'));
export const reunionPlantilla = () => memo('reunion_plantilla', () => all('ac_reunion_plantilla'));
// gastos de los formularios (0183) y búsqueda de gastos ya registrados en Gastos para enlazarlos
export const formGastos = () => memo('formgastos', () => all('ac_formulario_gastos'));
// Gastos ↔ formularios (0202): todo pasa por funciones del servidor que aplican la privacidad.
//   El propietario (Gustavo) busca libremente. Los demás solo ven gastos con el MISMO importe y nunca nóminas.
//   Los datos de una nómina enlazada solo salen si la enlazó el propietario.
// sin caché: si alguien cierra sesión y entra otra persona en la misma pestaña, no debe heredar la respuesta
export const esPropietario = () => supabase.rpc('es_propietario').then(({ data }) => data === true, () => false);
export async function buscarGastos(texto, importe) {
  const t = String(texto || '').trim();
  const imp = importe === '' || importe === null || importe === undefined || Number.isNaN(Number(importe)) ? null : Number(importe);
  if (t.length < 2 && imp === null) return [];
  const { data, error } = await supabase.rpc('form_buscar_gastos', { p_texto: t || null, p_importe: imp });
  if (error) throw new Error(traducirError(error));
  return data || [];
}
export async function gastosEnlazadosForm(formularioId) {
  const { data, error } = await supabase.rpc('form_gastos_enlazados_seguro', { p_formulario: formularioId });
  if (error) throw new Error(traducirError(error));
  return data || [];
}

// Resumen de Alumnos para quien no puede leer ac_inscripciones (cuotas) ni ac_bajas: solo qué alumnos están matriculados
// en el curso y las fechas de baja (0185), para contar matriculados, matrículas, bajas y el cuadre.
export const matriculasCurso = (curso) => memo('matr' + curso, async () => delCentro(chk(await supabase.rpc('ac_matriculas_curso', { p_curso: curso }))));
export const bajasFechas = () => memo('bajasf', async () => delCentro(chk(await supabase.rpc('ac_bajas_fechas'))));

// Eliminar un alumno del todo (0186, solo administración). ver = true: solo cuenta lo que se borraría.
export async function eliminarAlumno(id, ver = true) { const r = chk(await supabase.rpc('ac_eliminar_alumno', { p_alumno: id, p_ver: ver })); if (!ver) invalidar(); return r; }
