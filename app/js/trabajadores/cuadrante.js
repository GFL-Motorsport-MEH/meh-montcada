// TEACHERS · Fichar › Cuadrante anual de horas extra (solo coordinación y dirección): meses en columnas y profesoras en filas.
// Aquí se apuntan y confirman las horas extra de cada una (se pagan a mes vencido), con comentarios, el botón «enviado a gestoría» de cada mes
// y la comparación con lo que sale del fichaje (1to1 y sustituciones).
import { leerV, guardarV } from '../vista.js';
import { h, clear, cargando, toast, fmtFecha, hoyISO } from '../ui.js';
import * as api from './api.js';
import { cabecera, drawer, campo, area } from '../academia/kit.js';
import { fmtHoras, nombreUsuario, horasFichaje } from './util.js';
import { abrirFicha } from './ficha.js';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const NOMBRE_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

export async function renderCuadrante(view, ctx) {
  clear(view, cargando());
  const yo = ctx.state.perfil; const hoy = hoyISO();
  const gestionaEnvio = ctx.ve('tr_contrato') && ctx.edita('tr_contrato');
  let anio = Number(leerV('trab.cuad.anio', hoy.slice(0, 4)));
  const [usuarios, profes, filas, envios, extra] = await Promise.all([api.usuarios().catch(() => []), api.profesoras().catch(() => []), api.extrasMes(anio).catch(() => []), api.extrasEnvio(anio).catch(() => []), api.fichajesExtra(`${anio}-01-01`, `${anio}-12-31`).catch(() => [])]);
  const ids = new Set([...profes.filter((p) => p.activa !== false && p.profile_id).map((p) => p.profile_id), ...filas.map((f) => f.profile_id), ...extra.map((f) => f.profile_id)]);
  const personas = usuarios.filter((u) => u.activo !== false && ids.has(u.id)).sort((a, b) => nombreUsuario(a).localeCompare(nombreUsuario(b), 'es'));
  const mesISO = (i) => `${anio}-${String(i + 1).padStart(2, '0')}-01`;
  const fila = (pid, i) => filas.find((f) => f.profile_id === pid && f.mes === mesISO(i));
  const envio = (i) => envios.find((e) => e.mes === mesISO(i));
  const ficha = (pid, i) => r2(extra.filter((f) => f.profile_id === pid && f.fecha.slice(0, 7) === mesISO(i).slice(0, 7)).reduce((s, f) => s + horasFichaje(f), 0));

  async function guardar(pid, i, parche) {
    const f = fila(pid, i) || { profile_id: pid, mes: mesISO(i), horas: 0, comentario: null, confirmado: false };
    const nueva = await api.guardarExtrasMes({ profile_id: pid, mes: mesISO(i), horas: f.horas, comentario: f.comentario, confirmado: f.confirmado, confirmado_por: f.confirmado_por || null, confirmado_el: f.confirmado_el || null, ...parche });
    const k = filas.findIndex((x) => x.profile_id === pid && x.mes === mesISO(i)); if (k >= 0) filas[k] = nueva; else filas.push(nueva);
    return nueva;
  }
  function detalle(p, i) {
    const f = fila(p.id, i); const enviado = envio(i)?.enviado; const fi = ficha(p.id, i);
    const d = drawer({ titulo: `${nombreUsuario(p)} · ${NOMBRE_MES[i]} ${anio}`, ancho: 440 });
    const horas = h('input', { type: 'number', step: '0.5', min: '0', value: f ? f.horas : '', placeholder: String(fi), disabled: enviado, 'aria-label': 'Horas extra apuntadas' });
    const com = area(f?.comentario || '', { rows: 4, placeholder: 'Por ejemplo: 2 h de la reunión de padres, 1 h de sustitución de Mar', disabled: enviado });
    const lista = extra.filter((x) => x.profile_id === p.id && x.fecha.slice(0, 7) === mesISO(i).slice(0, 7));
    d.cuerpo.append(h('div', { class: 'form-section' }, campo('Horas extra apuntadas (las que se pagan)', horas, { full: true }), campo('Comentario', com, { full: true })),
      h('div', { class: 'card tr-card' }, h('h3', {}, 'Lo que sale del fichaje'), h('div', { class: 'tr-saldo' }, fmtHoras(fi)),
        lista.length ? h('ul', { class: 'tr-lista' }, lista.map((x) => h('li', {}, h('span', {}, `${fmtFecha(x.fecha)} · ${x.hora_inicio.slice(0, 5)}–${x.hora_fin.slice(0, 5)}`), h('span', { class: 'pill' }, x.tipo === 'uno_a_uno' ? '1to1' : 'Sustitución')))) : h('div', { class: 'muted' }, 'Sin 1to1 ni sustituciones fichadas ese mes.'),
        h('button', { class: 'btn small', type: 'button', disabled: enviado, onclick: () => { horas.value = fi; } }, 'Copiar las horas del fichaje')),
      f?.confirmado ? h('p', { class: 'small muted' }, `Confirmado${f.confirmado_el ? ` el ${fmtFecha(f.confirmado_el.slice(0, 10))}` : ''}.`) : null,
      enviado ? h('div', { class: 'banner warn', role: 'status' }, 'Este mes ya está enviado a gestoría: quita el «enviado» para cambiar algo.') : null);
    const guarda = (conf) => async (e) => {
      const n = horas.value === '' ? 0 : Number(String(horas.value).replace(',', '.')); if (Number.isNaN(n) || n < 0) { toast('Las horas tienen que ser un número positivo.', 'error'); return; }
      e.target.disabled = true;
      try { await guardar(p.id, i, { horas: n, comentario: com.value.trim() || null, ...(conf ? { confirmado: true, confirmado_por: yo.id, confirmado_el: new Date().toISOString() } : { confirmado: false, confirmado_por: null, confirmado_el: null }) }); toast(conf ? 'Confirmado' : 'Guardado'); d.cerrar(); renderCuadrante(view, ctx); } catch (ex) { toast(ex.message, 'error'); e.target.disabled = false; }
    };
    if (!enviado) d.pie.append(h('button', { class: 'btn primary', type: 'button', onclick: guarda(true) }, 'Guardar y confirmar'), h('button', { class: 'btn', type: 'button', onclick: guarda(false) }, 'Guardar sin confirmar'));
    d.pie.append(h('button', { class: 'btn ghost', type: 'button', onclick: d.cerrar }, 'Cerrar'));
  }

  const celda = (p, i) => {
    const f = fila(p.id, i); const enviado = envio(i)?.enviado; const fi = ficha(p.id, i); const futuro = mesISO(i) > hoy;
    const dif = f ? r2(f.horas - fi) : null;
    const input = h('input', { type: 'number', step: '0.5', min: '0', class: 'tr-cuad-in', value: f ? f.horas : '', placeholder: fi ? String(fi) : '', disabled: enviado, 'aria-label': `${nombreUsuario(p)} ${NOMBRE_MES[i]}`,
      onchange: async (e) => { const n = e.target.value === '' ? 0 : Number(String(e.target.value).replace(',', '.')); if (Number.isNaN(n) || n < 0) { toast('Pon un número de horas válido.', 'error'); return; }
        try { await guardar(p.id, i, { horas: n, confirmado: false, confirmado_por: null, confirmado_el: null }); toast('Apuntado: falta confirmarlo'); renderCuadrante(view, ctx); } catch (ex) { toast(ex.message, 'error'); } } });
    return h('td', { class: 'tr-cuad-td' + (f?.confirmado ? ' conf' : '') + (enviado ? ' env' : '') + (futuro ? ' futuro' : '') },
      h('div', { class: 'tr-cuad-celda' }, input, h('button', { class: 'tr-cuad-ver', type: 'button', title: f?.comentario ? `Comentario: ${f.comentario}` : 'Comentario y detalle', onclick: () => detalle(p, i) }, f?.comentario ? '💬' : '⋯')),
      h('div', { class: 'tr-cuad-pie small' }, h('span', { class: 'muted', title: 'Lo que sale del fichaje (1to1 y sustituciones)' }, `Fichaje ${fmtHoras(fi)}`),
        f ? (f.confirmado ? h('span', { class: 'pill ok', title: 'Confirmado' }, '✔') : h('span', { class: 'pill warn', title: 'Apuntado, falta confirmar' }, '·')) : null,
        f && dif ? h('span', { class: 'pill ' + (dif > 0 ? 'warn' : 'off'), title: 'Diferencia con el fichaje' }, `${dif > 0 ? '+' : '−'}${Math.abs(dif)}`) : null));
  };

  const totalPersona = (p) => r2(MESES.reduce((s, _, i) => s + Number(fila(p.id, i)?.horas || 0), 0));
  const totalMes = (i) => r2(personas.reduce((s, p) => s + Number(fila(p.id, i)?.horas || 0), 0));
  const fichaMes = (i) => r2(personas.reduce((s, p) => s + ficha(p.id, i), 0));
  const sinConfirmar = (i) => personas.filter((p) => { const f = fila(p.id, i); return f && !f.confirmado && Number(f.horas) > 0; }).length;
  const cuerpo = h('table', { class: 'tr-cuadrante' },
    h('thead', {}, h('tr', {}, h('th', { class: 'tr-cuad-nom' }, 'Profesora'), MESES.map((m, i) => h('th', { class: envio(i)?.enviado ? 'env' : '' }, m, h('div', { class: 'small muted' }, `cobra en ${NOMBRE_MES[(i + 1) % 12].slice(0, 3)}`))), h('th', {}, 'Año'))),
    h('tbody', {}, personas.map((p) => h('tr', {}, h('th', { class: 'tr-cuad-nom' }, h('button', { class: 'link-btn', type: 'button', onclick: () => abrirFicha(ctx, p.id) }, nombreUsuario(p))), MESES.map((_, i) => celda(p, i)), h('td', { class: 'tr-cuad-tot' }, h('strong', {}, fmtHoras(totalPersona(p))))))),
    h('tfoot', {}, h('tr', {}, h('th', { class: 'tr-cuad-nom' }, 'Total apuntado'), MESES.map((_, i) => h('td', {}, h('strong', {}, fmtHoras(totalMes(i))), h('div', { class: 'small muted' }, `Fichaje ${fmtHoras(fichaMes(i))}`), sinConfirmar(i) ? h('div', { class: 'small' }, h('span', { class: 'pill warn' }, `${sinConfirmar(i)} sin confirmar`)) : null)), h('td', {}, h('strong', {}, fmtHoras(MESES.reduce((s, _, i) => s + totalMes(i), 0))))),
      h('tr', { class: 'tr-cuad-envio' }, h('th', { class: 'tr-cuad-nom' }, 'Enviado a gestoría'), MESES.map((_, i) => { const e = envio(i);
        return h('td', {}, gestionaEnvio ? h('button', { class: 'btn small' + (e?.enviado ? ' primary' : ' ghost'), type: 'button', title: e?.enviado ? `Enviado${e.enviado_el ? ' el ' + fmtFecha(e.enviado_el.slice(0, 10)) : ''}. Pulsa para quitarlo` : 'Marcar como enviado a gestoría', 'aria-pressed': e?.enviado ? 'true' : 'false',
          onclick: async () => { try { await api.guardarEnvio({ mes: mesISO(i), enviado: !e?.enviado, enviado_por: !e?.enviado ? yo.id : null, enviado_el: !e?.enviado ? new Date().toISOString() : null }); toast(!e?.enviado ? 'Marcado como enviado a gestoría' : 'Quitado el «enviado»'); renderCuadrante(view, ctx); } catch (ex) { toast(ex.message, 'error'); } } }, e?.enviado ? '✔ Enviado' : 'Enviar')
          : e?.enviado ? h('span', { class: 'pill ok' }, '✔ Enviado') : h('span', { class: 'muted' }, '—'), e?.enviado && e.enviado_el ? h('div', { class: 'small muted' }, fmtFecha(e.enviado_el.slice(0, 10))) : null); }), h('td', {}))));
  const cambiaAnio = (n) => { anio += n; guardarV('trab.cuad.anio', String(anio)); renderCuadrante(view, ctx); };
  clear(view, h('div', { style: 'display:flex; flex-direction:column; gap:12px', 'data-t': 'cuadrante' },
    cabecera('Cuadrante anual de horas extra', 'Apunta y confirma las horas extra de cada profesora mes a mes. Se pagan a mes vencido: en diciembre se cobran las de noviembre.',
      h('button', { class: 'btn ghost', type: 'button', onclick: () => cambiaAnio(-1), 'aria-label': 'Año anterior' }, '‹'), h('strong', { style: 'padding:0 8px' }, String(anio)), h('button', { class: 'btn ghost', type: 'button', onclick: () => cambiaAnio(1), 'aria-label': 'Año siguiente' }, '›')),
    h('div', { class: 'card' }, personas.length ? h('div', { class: 'tr-cuad-scroll' }, cuerpo) : h('div', { class: 'muted' }, 'No hay profesoras todavía.'),
      h('p', { class: 'small muted', style: 'margin-top:8px' }, 'En cada celda: las horas apuntadas (arriba, se escriben a mano; en gris, lo que sale del fichaje). ✔ = confirmadas · «·» = apuntadas, falta confirmar · el número con signo es la diferencia con el fichaje. Con «⋯» o 💬 abres el comentario y el detalle. Un mes enviado a gestoría queda bloqueado.'))));
}
