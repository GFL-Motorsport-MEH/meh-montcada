// TEACHERS · Mi portal. Dirección (ve el contrato de todos): la vista general del equipo, con su ficha lateral y los ajustes de sueldos.
// El resto del equipo: su página principal (fichaje, calendario, horario, grupos del día, cumpleaños, talleres y bolsa de horas).
// Dirección puede ver la página de cualquier profesora «como ella» (guarda la persona en trab.vercomo).
import { clear, cargando } from '../ui.js';
import { leerV, guardarV } from '../vista.js';
import { refrescar } from '../academia/kit.js';
import { renderGeneral } from './general.js';
import { renderPortada } from './portada.js';

export async function renderPortal(view, ctx) {
  clear(view, cargando());
  if (ctx.ve('tr_contrato')) {
    const como = leerV('trab.vercomo', '');
    if (como) { await renderPortada(view, ctx, { persona: como, volver: () => { guardarV('trab.vercomo', ''); refrescar(); } }); return; }
    clear(view, await renderGeneral(ctx)); return;
  }
  await renderPortada(view, ctx);
}
