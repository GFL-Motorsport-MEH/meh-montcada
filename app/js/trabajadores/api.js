// Acceso a datos del módulo TRABAJADORES (tablas tr_*). Los documentos (nóminas, contratos firmados…) reutilizan lo de ac_portal_docs.
// Son pocos datos (equipo de la academia): se leen enteros en cada pantalla, sin caché.
import { supabase, traducirError } from '../db.js';
import * as ac from '../academia/api.js';

export const { portalDocs, subirPortal, urlPortal, quitarArchivoPortal, usuarios } = ac;
const chk = ({ data, error }) => { if (error) throw new Error(traducirError(error)); return data; };

export const contratos = async () => chk(await supabase.from('tr_contratos').select('*').order('fecha_inicio', { ascending: false }));
export const horario = async () => chk(await supabase.from('tr_horario').select('*').order('dia').order('hora_inicio'));
export const horas = async () => chk(await supabase.from('tr_horas').select('*').order('fecha', { ascending: false }).order('created_at', { ascending: false }));

export const ins = async (tabla, fila) => chk(await supabase.from(tabla).insert(fila).select().single());
export const upd = async (tabla, id, parche) => chk(await supabase.from(tabla).update(parche).eq('id', id).select().single());
export const del = async (tabla, id) => { chk(await supabase.from(tabla).delete().eq('id', id)); };
// quitar un documento del portal también vacía la caché de Academia
export const delDocumento = async (d) => { await ac.del('ac_portal_docs', d.id); await ac.quitarArchivoPortal(d.ruta); };
export const insDocumento = (fila) => ac.ins('ac_portal_docs', fila);
export const updDocumento = (id, parche) => ac.upd('ac_portal_docs', id, parche);

// ---- horario de contrato (sale de Academia › Horarios › Por profesora) y fichaje ----
const rpc = async (fn, args) => chk(await supabase.rpc(fn, args));
export const horarioDe = (profileId, fecha = null) => rpc('tr_horario_de', { p_profile: profileId, ...(fecha ? { p_fecha: fecha } : {}) });
export const ficharHorario = (fecha, soloVer = false) => rpc('tr_fichar_horario', { p_fecha: fecha, p_solo_ver: soloVer });
export const ficharExtra = (fecha, ini, fin, tipo, motivo) => rpc('tr_fichar_extra', { p_fecha: fecha, p_ini: ini, p_fin: fin, p_tipo: tipo, p_motivo: motivo });
// Supabase devuelve como mucho 1000 filas por consulta: se piden por páginas (un mes de todo el equipo pasa de 1000 horas fichadas)
const paginado = async (build) => { const out = []; for (let d = 0; ; d += 1000) { const r = chk(await build().range(d, d + 999)); out.push(...r); if (r.length < 1000) return out; } };
export const fichajes = (desde, hasta) => paginado(() => supabase.from('tr_fichajes').select('*').gte('fecha', desde).lte('fecha', hasta).order('fecha').order('hora_inicio').order('id'));
export const fichajesExtra = (desde, hasta) => paginado(() => supabase.from('tr_fichajes').select('profile_id,fecha,hora_inicio,hora_fin,tipo').neq('tipo', 'horario').gte('fecha', desde).lte('fecha', hasta).order('fecha').order('id'));
export const avisosHorario = async () => chk(await supabase.from('tr_horario_avisos').select('*').order('created_at', { ascending: false }).range(0, 199));

// ---- fichaje con hora exacta (iniciar / parar) ----
export const iniciarJornada = () => rpc('tr_jornada_iniciar');
export const pararJornada = () => rpc('tr_jornada_parar');
export const corregirJornada = (id, inicio, fin, nota) => rpc('tr_jornada_corregir', { p_id: id, p_inicio: inicio, p_fin: fin, p_nota: nota || null });
export const jornadas = async (desde, hasta) => chk(await supabase.from('tr_jornadas').select('*').gte('fecha', desde).lte('fecha', hasta).order('inicio'));
export const jornadasAbiertas = async () => chk(await supabase.from('tr_jornadas').select('*').is('fin', null).order('inicio'));
export const primerFichaje = async () => { const r = chk(await supabase.from('tr_fichajes').select('fecha').order('fecha').limit(1)); return r[0]?.fecha || null; };
export const fichajesPendientes = async () => chk(await supabase.from('tr_fichajes').select('*').neq('tipo', 'horario').is('validado_el', null).order('fecha', { ascending: false }).range(0, 199));

// ---- cuadrante anual de horas extra (solo coordinación y dirección) ----
export const extrasMes = async (anio) => chk(await supabase.from('tr_extras_mes').select('*').gte('mes', `${anio}-01-01`).lte('mes', `${anio}-12-01`));
export const extrasEnvio = async (anio) => chk(await supabase.from('tr_extras_envio').select('*').gte('mes', `${anio}-01-01`).lte('mes', `${anio}-12-01`));
export const guardarExtrasMes = async (fila) => chk(await supabase.from('tr_extras_mes').upsert({ ...fila, updated_at: new Date().toISOString() }, { onConflict: 'profile_id,mes' }).select().single());
export const guardarEnvio = async (fila) => chk(await supabase.from('tr_extras_envio').upsert(fila, { onConflict: 'mes' }).select().single());

// ---- sueldos y regla ×1,5 (solo quien ve «todo» en Contrato y horario) ----
export const tarifas = async () => { const r = chk(await supabase.from('tr_tarifas').select('*').eq('id', 1)); return r[0] || { id: 1, bruto_hora: null, neto_hora: null }; };
export const guardarTarifas = async (p) => chk(await supabase.from('tr_tarifas').upsert({ id: 1, ...p, updated_at: new Date().toISOString() }, { onConflict: 'id' }).select().single());
export const pagos = async () => chk(await supabase.from('tr_pago').select('*'));
export const guardarPago = async (fila) => chk(await supabase.from('tr_pago').upsert({ ...fila, updated_at: new Date().toISOString() }, { onConflict: 'profile_id' }).select().single());
export const reglaX15 = async () => chk(await supabase.from('tr_regla_x15').select('*'));
export const guardarRegla = async (clave, aplica) => chk(await supabase.from('tr_regla_x15').upsert({ clave, aplica, updated_at: new Date().toISOString() }, { onConflict: 'clave' }).select().single());
export const quitarRegla = async (clave) => { chk(await supabase.from('tr_regla_x15').delete().eq('clave', clave)); };

// ---- datos de Academia para la página principal de la profesora ----
export const { grupos, alumnos, profesoras, calendarioDias } = ac;
export const planTalleresDia = async (cursoId, fecha) => chk(await supabase.from('ac_talleres_plan').select('*').eq('curso_id', cursoId).eq('fecha', fecha));
export const fichasTaller = async () => chk(await supabase.from('ac_taller_fichas').select('id,edicion,nivel,unidad,taller,nombre'));
export const configTalleres = async (cursoId) => { const r = chk(await supabase.from('ac_talleres_config').select('edicion,config').eq('curso_id', cursoId)); return r[0] || null; };
export const aulas = ac.aulas;
