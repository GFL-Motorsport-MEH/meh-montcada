// Cliente de OneDrive: la web habla solo con la función «onedrive» de Supabase, que es la que tiene las credenciales de Microsoft.
import { supabase } from './db.js';

async function invocar(cuerpo) {
  const { data, error } = await supabase.functions.invoke('onedrive', { body: cuerpo });
  let det = data;
  if (error) { try { det = await error.context.json(); } catch { det = { error: error.message }; } }
  if (!det || det.error) throw new Error(det?.error || 'OneDrive no responde.');
  return det;
}
let estadoCache = null;
export async function estado(forzar = false) {
  if (!estadoCache || forzar) estadoCache = invocar({ accion: 'estado' }).catch(() => ({ conectado: false }));
  return estadoCache;
}
export async function conectar() {
  const { url } = await invocar({ accion: 'iniciar', volver: window.location.origin });
  window.location.href = url;
}
// area: portal | gastos | academia. Devuelve «od:<id>» para guardarlo en la columna del archivo.
export async function subir(area, carpeta, file) {
  const f = new FormData();
  f.append('accion', 'subir'); f.append('area', area); f.append('carpeta', carpeta || ''); f.append('file', file, file.name);
  const { data, error } = await supabase.functions.invoke('onedrive', { body: f });
  let det = data;
  if (error) { try { det = await error.context.json(); } catch { det = { error: error.message }; } }
  if (!det || det.error) throw new Error(det?.error || 'No se ha podido subir a OneDrive.');
  return 'od:' + det.id;
}
// Facturas de la gestoría (OneDrive\\MEH\\Gestoria\\Facturas & Nominas\\<AAAA nT>\\Gastos…): listar (solo lectura) y mover a «!Enviados FISCONTAL»
export const listarFacturas = (trimestres, conMaria = false, conEnviados = false) => invocar({ accion: 'facturas_listar', trimestres, ...(conMaria ? { con_maria: true } : {}), ...(conEnviados ? { con_enviados: true } : {}) }).then((r) => r.carpetas || []);
export const moverFacturas = (ids) => invocar({ accion: 'facturas_mover', items: ids.map((id) => ({ id })) }).then((r) => r.resultados || []);
// Facturas de gastos: OneDrive\MEH\Gestoria\Facturas & Nominas\<AAAA nT>\<Gastos…>. carpeta = «AAAA nT/Gastos MIMAG». Devuelve «od:<id>».
export async function subirFacturaOD(file, carpeta, nombre) {
  const f = new FormData();
  f.append('accion', 'subir_factura'); f.append('carpeta', carpeta); f.append('nombre', nombre || file.name); f.append('file', file, file.name);
  const { data, error } = await supabase.functions.invoke('onedrive', { body: f });
  let det = data;
  if (error) { try { det = await error.context.json(); } catch { det = { error: error.message }; } }
  if (!det || det.error) throw new Error(det?.error || 'No se ha podido subir la factura a OneDrive.');
  return 'od:' + det.id;
}
// nombres de las carpetas de un trimestre («AAAA nT»), para elegir la de gastos del centro
export async function carpetasTrimestre(trimestre) {
  try { return (await invocar({ accion: 'carpetas_trimestre', trimestre })).carpetas || []; }
  catch { // función sin la acción nueva: los nombres salen de la lista de carpetas de gastos del trimestre
    return [...new Set((await listarFacturas([trimestre])).filter((c) => c.carpeta).map((c) => c.carpeta))];
  }
}
export const renombrarFacturaOD = (item, nombre) => invocar({ accion: 'renombrar_factura', item, nombre }).then((r) => r.nombre);
// ¿Está ya este archivo en OneDrive (guardado a mano por el usuario)? Se busca en las carpetas de gastos del trimestre por nombre (y tamaño si coincide).
export async function buscarFacturaOD(file, trimestre) {
  const carpetas = await listarFacturas([trimestre], true); // también «Gastos Maria»: si ya la guardaste ahí, se enlaza en vez de subir otra copia
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9.]+/g, '');
  const todos = carpetas.filter((c) => c.archivos).flatMap((c) => c.archivos.map((a) => ({ ...a, carpeta: c.carpeta })));
  const mismo = todos.filter((a) => norm(a.nombre) === norm(file.name));
  const porTam = mismo.filter((a) => a.tamano === file.size);
  const c = porTam.length ? porTam : mismo;
  return c.length === 1 ? c[0] : null;
}
export const enlaceFactura = (item) => invocar({ accion: 'enlace_factura', item }).then((r) => r.url);
// bytes de una factura de OneDrive (para el ZIP de la gestoría): { nombre, datos: ArrayBuffer }
export async function descargarFactura(item) {
  const r = await invocar({ accion: 'descargar_factura', item });
  const bin = atob(r.base64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return { nombre: r.nombre, datos: u.buffer };
}
export const enlace = (tabla, id) => invocar({ accion: 'enlace', tabla, id }).then((r) => r.url);
export const quitar = (area, item) => invocar({ accion: 'quitar', area, item });
// archivos de la carpeta de fichas de inscripción de un centro ('montcada'): la carpeta enlazada «academia.fichas.<centro>» de
// Configuración › OneDrive › Carpetas → [{ curso:'2026-27', archivos:[{id,nombre,tamano,modificado}] }]
export const listarFichas = (centro) => invocar({ accion: 'fichas_listar', centro }).then((r) => r.carpetas || []);

// ---- Carpetas enlazadas (tabla od_enlaces, solo administradores): qué carpeta de OneDrive usa cada parte de la app.
// Se enlazan por identificador, así que renombrar o mover la carpeta en OneDrive no rompe nada.
export async function enlaces() {
  const { data, error } = await supabase.from('od_enlaces').select('*').order('orden');
  if (error) throw new Error(error.message);
  return data || [];
}
export const enlacesComprobar = () => invocar({ accion: 'enlaces_estado' }).then((r) => r.enlaces || []); // comprueba todas y enlaza solas las que encuentra por su ruta
export const carpetasHijas = (item, ruta) => invocar({ accion: 'carpetas_hijas', item: item || '', ruta: ruta || '' });
export const enlacePoner = (clave, item) => invocar({ accion: 'enlace_poner', clave, item });
export async function enlaceQuitar(clave) {
  const { error } = await supabase.from('od_enlaces').update({ item_id: null, ruta: null, estado: null, comprobado: null, updated_at: new Date().toISOString() }).eq('clave', clave);
  if (error) throw new Error(error.message);
}
export const claveEnlace = (modulo, titulo) => `${modulo}.${titulo}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9.]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
export async function enlaceCrear({ modulo, titulo, descripcion }) {
  const fila = { clave: claveEnlace(modulo, titulo), modulo, titulo, descripcion: descripcion || null, uso: 'futuro', orden: 500 };
  const { error } = await supabase.from('od_enlaces').insert(fila);
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? 'Ya hay un hueco con ese nombre en ese módulo.' : error.message);
  return fila;
}
export const esOD = (v) => typeof v === 'string' && v.startsWith('od:');

// fecha de caducidad del secreto de la app de Microsoft (solo administradores)
export async function caducidad() {
  const { data } = await supabase.from('onedrive_ajustes').select('secreto_caduca').maybeSingle();
  return data?.secreto_caduca || null;
}
export async function guardarCaducidad(fecha) {
  const { error } = await supabase.from('onedrive_ajustes').upsert({ id: 1, secreto_caduca: fecha || null, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw new Error(error.message);
}
export const diasHasta = (iso) => (iso ? Math.ceil((new Date(iso + 'T00:00:00') - new Date()) / 86400000) : null);

// Mapa de solo lectura de todo el OneDrive (nombres, tamaños y fechas) para diseñar la estructura de carpetas. Solo administradores.
export async function mapear(reiniciar, progreso) {
  let primera = reiniciar;
  for (let i = 0; i < 60; i++) {
    const { data, error } = await supabase.functions.invoke('onedrive-mapa', { body: { reiniciar: primera } });
    primera = false;
    let det = data;
    if (error) { try { det = await error.context.json(); } catch { det = { error: error.message }; } }
    if (!det || det.error) throw new Error(det?.error || 'No se ha podido recorrer OneDrive.');
    if (progreso) progreso(det.total || 0, !!det.listo);
    if (det.listo) return det.total;
  }
  throw new Error('El recorrido es muy largo; vuelve a pulsar para continuar donde se quedó.');
}

// Programaciones y recursos (OneDrive\MEH\1. Gestion Academica\1. Programaciones & recursos). Se navega por identificador de carpeta ('' = raíz).
export const progListar = (carpeta) => invocar({ accion: 'prog_listar', carpeta: carpeta || '' });
export const progBuscar = (carpeta, q) => invocar({ accion: 'prog_buscar', carpeta: carpeta || '', q }).then((r) => r.items || []);
export const progRuta = (carpeta) => invocar({ accion: 'prog_ruta', carpeta }).then((r) => r.migas || []);
export const progEnlace = (item) => invocar({ accion: 'prog_enlace', item });
export const progCarpeta = (carpeta, nombre) => invocar({ accion: 'prog_carpeta', carpeta: carpeta || '', nombre });
export async function progSubir(carpeta, file) {
  const f = new FormData();
  f.append('accion', 'prog_subir'); f.append('carpeta', carpeta || ''); f.append('file', file, file.name);
  const { data, error } = await supabase.functions.invoke('onedrive', { body: f });
  let det = data;
  if (error) { try { det = await error.context.json(); } catch { det = { error: error.message }; } }
  if (!det || det.error) throw new Error(det?.error || 'No se ha podido subir a OneDrive.');
  return det;
}
export const progEnlaces = (items) => invocar({ accion: 'prog_enlace', items }).then((r) => r.items || []);
export const progArbol = (carpeta) => invocar({ accion: 'prog_arbol', carpeta });
export const progVista = (item) => invocar({ accion: 'prog_vista', item });
export const progBytes = (item) => invocar({ accion: 'prog_bytes', item });

// Nóminas separadas → carpeta de cada trabajadora (función «onedrive-nominas», aparte de la principal)
async function invocarNominas(cuerpo) {
  const { data, error } = await supabase.functions.invoke('onedrive-nominas', { body: cuerpo });
  let det = data;
  if (error) { try { det = await error.context.json(); } catch { det = { error: error.message }; } }
  if (!det || det.error) throw new Error(det?.error || 'OneDrive no responde.');
  return det;
}
export const carpetasNominas = () => invocarNominas({ accion: 'carpetas' });
// devuelve { id, nombre, ruta, existe }; nunca sobrescribe y no crea carpetas de personas nuevas
export function subirNomina(file, { persona, antigua = false, curso, nombre }) {
  const f = new FormData();
  f.append('accion', 'subir'); f.append('persona', persona); f.append('antigua', antigua ? 'true' : 'false'); f.append('curso', curso); f.append('nombre', nombre); f.append('file', file, nombre);
  return invocarNominas(f);
}

// ---- botón «🔄 Refrescar carpeta»: volver a leer una carpeta enlazada para encontrar archivos nuevos o cambiados ----
// carpeta guardada por su enlace en ac_enlaces_carpeta (Recogidas › Autorizaciones de salida, Extraescolares…) → { carpeta, archivos:[{id,nombre,tamano,modificado,ruta}] }
export const listarCarpetaEnlace = (clave) => invocar({ accion: 'carpeta_url_listar', clave });
// carpetas de cada trabajadora (Teachers › Documentos) → { personas:[{ nombre, archivos:[{id,nombre,tamano,modificado,ruta}] }] }
export const listarDocsTrabajadores = () => invocarNominas({ accion: 'docs_listar' });

// Carpeta «ID - Nombre - Level X» del alumno en Autorizaciones (Recogidas / Salida menores) — función «onedrive-organizar»
export async function carpetaAlumno(tabla, id) {
  const { data, error } = await supabase.functions.invoke('onedrive-organizar', { body: { accion: 'carpeta_alumno', tabla, id } });
  let det = data;
  if (error) { try { det = await error.context.json(); } catch { det = { error: error.message }; } }
  if (!det || det.error) throw new Error(det?.error || 'OneDrive no responde.');
  return det;
}
