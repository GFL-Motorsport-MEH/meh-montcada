// Las plantillas de la academia (copias exactas de sus formularios de Google, 16-dic-2026) viven en la base de datos como
// formularios con «plantilla» marcada (slug base-…), así se pueden editar desde la app. Aquí ya no hay plantillas de serie.
// Familias (carpetas) de formularios: ordenan y filtran la lista. ac_formularios.familia guarda la CLAVE (no cambia nunca;
// Business la usa); el nombre que se ve vive en ac_form_familias (0201) y se cambia desde Formularios › «Cambiar nombres».
import { supabase } from '../db.js';
export let FAMILIAS = ['Camps', 'Fun Days', 'Encuestas', 'Gestión académica', 'Level test', 'Business Reports', 'Intensivos', 'Prematrículas'];
let NOMBRES = new Map();
export const nomFam = (clave) => (clave ? NOMBRES.get(clave) || clave : '');
export async function cargarFamilias() {
  const { data, error } = await supabase.from('ac_form_familias').select('clave,nombre,orden').order('orden');
  if (error || !data?.length) return; // sin tabla o sin permiso: se quedan las de siempre con su clave como nombre
  FAMILIAS = data.map((x) => x.clave); NOMBRES = new Map(data.map((x) => [x.clave, x.nombre]));
}
export async function renombrarFamilia(clave, nombre) {
  const { error } = await supabase.from('ac_form_familias').update({ nombre, updated_at: new Date().toISOString() }).eq('clave', clave);
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? `Ya hay otra carpeta que se llama «${nombre}»` : error.message);
  NOMBRES.set(clave, nombre);
}

export const PLANTILLAS = [];
