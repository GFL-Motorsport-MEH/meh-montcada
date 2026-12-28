// TEACHERS · Ficha de la profesora (panel lateral, como la del alumno): contrato (validar o editar), horario, horas extra por validar,
// bolsa de horas, sueldo estimado y su configuración, y documentos. Se abre pinchando su nombre en Mi portal, en Fichar y en el cuadrante.
import { guardarV } from '../vista.js';
import { h, clear, cargando, toast, confirmar, fmtFecha, hoyISO } from '../ui.js';
import * as api from './api.js';
import * as ac from '../academia/api.js';
import { drawer, campo, sel, txt, fecha, numero, nombreCentro, refrescar, pill } from '../academia/kit.js';
import { formContrato } from './contrato.js';
import { abrir } from './documentos.js';
import { horasDeContrato, NOM_CONTRATO, TIPOS_HORAS, NOM_HORAS, fmtHoras, claseSaldo, vigente, semana, horasHorario, comoFranjas, nombreUsuario, horasFichaje, NOM_FICHAJE, mesSuma, finDeMes, nombreMes, estimarSueldo, eur, saldos } from './util.js';

const NOM_DOC = { nomina: 'Nómina', contrato: 'Contrato', certificado: 'Certificado', otro: 'Otro' };
const NOM_ROL = { admin: 'Administración', direccion: 'Dirección', coordinacion: 'Coordinación', profesora: 'Profesora' };
const quiet = (p, v = []) => Promise.resolve(p).catch(() => v);
const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));

export async function abrirFicha(ctx, profileId) {
  const yo = ctx.state.perfil; const hoy = hoyISO(); const mes = hoy.slice(0, 7);
  const veTodos = ctx.ve('tr_contrato'); const gestiona = veTodos && ctx.edita('tr_contrato'); const gestionaH = ctx.ve('tr_horas') && ctx.edita('tr_horas');
  const d = drawer({ titulo: 'Ficha de la profesora', ancho: 620, onCerrar: () => refrescar() });
  clear(d.cuerpo, cargando());
  async function pintar() {
    const eq = await quiet(api.usuarios()); const u = eq.find((x) => x.id === profileId) || (profileId === yo.id ? yo : { id: profileId, nombre: 'Esta persona' });
    const [horario, contratos, movs, docs, fich, tarifas, pagos] = await Promise.all([quiet(api.horarioDe(profileId)), quiet(api.contratos()), ctx.veAlgo('tr_horas') ? quiet(api.horas()) : [], ctx.veAlgo('ac_portal') ? quiet(api.portalDocs()) : [],
      quiet(api.fichajes(`${mesSuma(mes, -1)}-01`, finDeMes(mes))), veTodos ? quiet(api.tarifas(), {}) : {}, veTodos ? quiet(api.pagos()) : []]);
    const cs = contratos.filter((c) => c.profile_id === profileId); const vig = vigente(cs, hoy);
    const mios = fich.filter((f) => f.profile_id === profileId); const extrasMes = (ym) => mios.filter((f) => f.tipo !== 'horario' && f.fecha.slice(0, 7) === ym);
    const pend = mios.filter((f) => f.tipo !== 'horario' && !f.validado_el);
    const hh = horasHorario(horario); const pago = pagos.find((p) => p.profile_id === profileId) || null;
    const centro = ac.centrosLista().find((c) => c.id === u.centro_id);
    const hoyBloque = (titulo, ...cont) => h('section', { class: 'tr-ficha-bloque' }, h('h4', {}, titulo), ...cont);
    const volver = () => pintar();

    const cab = h('div', { class: 'tr-ficha-cab' }, h('span', { class: 'tr-avatar grande', style: u.color ? `background:${u.color}` : '' }, nombreUsuario(u).split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase()),
      h('div', {}, h('h3', {}, nombreUsuario(u)), h('div', { class: 'small muted' }, [NOM_ROL[u.rol] || u.rol, centro ? nombreCentro(centro) : null, u.email].filter(Boolean).join(' · '))),
      veTodos && profileId !== yo.id ? h('button', { class: 'btn', type: 'button', onclick: () => { guardarV('trab.vercomo', profileId); d.cerrar(); location.hash = '#/tr_portal'; refrescar(); } }, 'Ver su página como profesora') : null);

    const contrato = hoyBloque('Contrato', cs.length ? h('ul', { class: 'tr-lista' }, cs.map((c) => h('li', {}, h('span', {}, h('strong', {}, NOM_CONTRATO[c.tipo] || c.tipo), h('span', { class: 'muted' }, ` · ${c.jornada === 'completa' ? 'completa' : 'parcial'}${c === vig || (c.pendiente_validar && hh.contrato > 0) ? ` · ${fmtHoras(horasDeContrato(c, hh))}/sem` : c.horas_semana != null ? ` · ${fmtHoras(c.horas_semana)}/sem` : ''} · desde ${fmtFecha(c.fecha_inicio)}${c.fecha_fin ? ` hasta ${fmtFecha(c.fecha_fin)}` : ''}`)),
      h('span', {}, c.pendiente_validar ? pill('Pendiente de validar', 'warn') : c === vig ? pill('En vigor', 'ok') : pill('Otro', 'off'),
        gestiona && c.pendiente_validar ? h('button', { class: 'btn small primary', type: 'button', style: 'margin-left:6px', title: 'Confirmo que los datos coinciden con el contrato firmado', onclick: async () => { try { await api.upd('tr_contratos', c.id, { pendiente_validar: false, validado_por: yo.id, validado_el: new Date().toISOString() }); toast('Contrato validado'); volver(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Validar') : null,
        gestiona ? h('button', { class: 'btn small', type: 'button', style: 'margin-left:4px', onclick: () => { d.cerrar(); formContrato(c, profileId, [u]); } }, 'Editar') : null)))) : h('div', { class: 'muted' }, 'No hay contratos registrados.'),
      gestiona ? h('div', { style: 'margin-top:6px' }, h('button', { class: 'btn small', type: 'button', onclick: () => { d.cerrar(); formContrato(null, profileId, [u]); } }, '+ Nuevo contrato')) : null);

    const fr = comoFranjas(horario.filter((f) => f.tipo !== 'uno_a_uno'));
    const horarioB = hoyBloque(`Horario · ${fmtHoras(hh.contrato)} de contrato a la semana${hh.uno ? ` + ${fmtHoras(hh.uno)} de 1to1` : ''}`, fr.length ? semana(fr) : h('div', { class: 'muted' }, 'Sin horario en Academia › Horarios.'),
      pago?.horario_fijo ? h('p', { class: 'small muted' }, 'Su horario es el de jornada fija de «Contrato y horario», no el de Academia.') : null);

    const extra = hoyBloque('Horas extra', h('div', { class: 'tr-totales' }, h('span', {}, `${nombreMes(mesSuma(mes, -1)).split(' ')[0]}: `, h('strong', {}, fmtHoras(extrasMes(mesSuma(mes, -1)).reduce((s, f) => s + horasFichaje(f), 0)))), h('span', {}, `${nombreMes(mes).split(' ')[0]}: `, h('strong', {}, fmtHoras(extrasMes(mes).reduce((s, f) => s + horasFichaje(f), 0))))),
      mios.some((f) => f.tipo !== 'horario') ? h('ul', { class: 'tr-lista' }, mios.filter((f) => f.tipo !== 'horario').slice(-12).reverse().map((f) => h('li', {}, h('span', {}, `${fmtFecha(f.fecha)} · ${f.hora_inicio.slice(0, 5)}–${f.hora_fin.slice(0, 5)} · ${NOM_FICHAJE[f.tipo]}`, f.motivo ? h('span', { class: 'muted' }, ` · ${f.motivo}`) : null),
        f.validado_el ? pill('Validado', 'ok') : gestiona ? h('button', { class: 'btn small primary', type: 'button', onclick: async () => { try { await api.upd('tr_fichajes', f.id, { validado_por: yo.id, validado_el: new Date().toISOString() }); toast('Horas validadas'); volver(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Validar') : pill('Por validar', 'warn'))))
        : h('div', { class: 'muted' }, 'Sin 1to1 ni sustituciones fichadas estos dos meses.'),
      pend.length > 1 && gestiona ? h('div', { style: 'margin-top:6px' }, h('button', { class: 'btn small', type: 'button', onclick: async () => { try { for (const f of pend) await api.upd('tr_fichajes', f.id, { validado_por: yo.id, validado_el: new Date().toISOString() }); toast(`${pend.length} fichajes validados`); volver(); } catch (ex) { toast(ex.message, 'error'); } } }, `Validar las ${pend.length} pendientes`)) : null);

    const sal = saldos(movs.filter((m) => m.profile_id === profileId)).get(profileId) || 0; const mm = movs.filter((m) => m.profile_id === profileId);
    const F = { fecha: fecha(hoy), tipo: sel(TIPOS_HORAS, 'extra'), horas: numero('', { placeholder: '1,5', step: '0.25' }), concepto: txt('', { placeholder: 'Reunión de padres, salida de campo…' }) };
    const bolsa = ctx.veAlgo('tr_horas') ? hoyBloque('Bolsa de horas', h('div', { class: `tr-saldo ${claseSaldo(sal)}` }, fmtHoras(sal, true)),
      mm.length ? h('ul', { class: 'tr-lista', style: 'margin-top:6px' }, mm.slice(0, 6).map((x) => h('li', {}, h('span', {}, `${fmtFecha(x.fecha)} · ${x.concepto || NOM_HORAS[x.tipo]}`), h('span', {}, h('strong', { class: claseSaldo(Number(x.horas)) }, fmtHoras(x.horas, true)),
        gestionaH ? h('button', { class: 'btn small ghost', type: 'button', onclick: async () => { if (!await confirmar({ titulo: 'Quitar movimiento', texto: `Se quitará «${fmtHoras(x.horas, true)}» del ${fmtFecha(x.fecha)}.`, ok: 'Quitar', peligro: true })) return; try { await api.del('tr_horas', x.id); toast('Movimiento quitado'); volver(); } catch (ex) { toast(ex.message, 'error'); } } }, 'Quitar') : null)))) : h('div', { class: 'muted' }, 'Sin movimientos.'),
      gestionaH ? h('details', { style: 'margin-top:8px' }, h('summary', {}, 'Apuntar horas a la bolsa'), h('div', { class: 'form-section' }, campo('Fecha', F.fecha), campo('Tipo', F.tipo), campo('Horas (en «ajuste» o «saldo inicial», con − si restan)', F.horas), campo('Concepto', F.concepto),
        h('button', { class: 'btn primary', type: 'button', onclick: async (e) => { let n = num(F.horas.value); if (!n || !F.fecha.value) { toast('Pon la fecha y un número de horas distinto de cero.', 'error'); return; }
          if (F.tipo.value === 'extra') n = Math.abs(n); else if (F.tipo.value === 'compensacion') n = -Math.abs(n); e.target.disabled = true;
          try { await api.ins('tr_horas', { profile_id: profileId, fecha: F.fecha.value, tipo: F.tipo.value, horas: n, concepto: F.concepto.value.trim() || null }); toast('Movimiento guardado'); volver(); } catch (ex) { toast(ex.message, 'error'); e.target.disabled = false; } } }, 'Añadir movimiento'))) : null) : null;

    let sueldo = null;
    if (veTodos) {
      const semanal = horasDeContrato(vig, hh); const ex = extrasMes(mesSuma(mes, -1)).reduce((s, f) => s + horasFichaje(f), 0);
      const est = estimarSueldo({ pago, tarifas, semanal, extras: ex });
      const P = { modo: sel([['hora', 'Por horas (tarifa por hora)'], ['fijo', 'Sueldo fijo (no va por horas)']], pago?.modo || 'hora'), bh: numero(pago?.bruto_hora ?? '', { step: '0.01', placeholder: tarifas?.bruto_hora != null ? `general ${tarifas.bruto_hora}` : 'general' }), nh: numero(pago?.neto_hora ?? '', { step: '0.01', placeholder: tarifas?.neto_hora != null ? `general ${tarifas.neto_hora}` : 'general' }),
        fb: numero(pago?.fijo_bruto ?? '', { step: '1', placeholder: 'bruto al mes' }), fn: numero(pago?.fijo_neto ?? '', { step: '1', placeholder: 'neto al mes' }), hf: h('input', { type: 'checkbox', checked: !!pago?.horario_fijo }) };
      sueldo = hoyBloque(`Nómina estimada de ${nombreMes(mes).split(' ')[0]} (con las extras de ${nombreMes(mesSuma(mes, -1)).split(' ')[0]})`, h('div', { class: 'tr-sueldo' }, h('div', {}, h('div', { class: 'tr-saldo' }, est.configurado ? eur(est.bruto) : '—'), h('div', { class: 'small muted' }, 'Bruto')), h('div', {}, h('div', { class: 'tr-saldo' }, est.configurado ? eur(est.neto) : '—'), h('div', { class: 'small muted' }, 'Neto'))),
        h('p', { class: 'small muted' }, est.configurado ? `Cálculo: ${est.formula}.` : 'Configura abajo la tarifa (general en Mi portal o la suya) o su sueldo fijo.'),
        gestiona ? h('details', {}, h('summary', {}, 'Configurar sueldo'), h('div', { class: 'form-section' }, campo('Cómo cobra', P.modo, { full: true }), campo('Bruto por hora (vacío = general)', P.bh), campo('Neto por hora (vacío = general)', P.nh), campo('Sueldo fijo bruto al mes', P.fb), campo('Sueldo fijo neto al mes', P.fn),
          h('label', { class: 'check', style: 'grid-column: 1 / -1' }, P.hf, ' Su horario es el de jornada fija de «Contrato y horario» (no el de Academia)'),
          h('button', { class: 'btn primary', type: 'button', onclick: async (e) => { e.target.disabled = true; try { await api.guardarPago({ profile_id: profileId, modo: P.modo.value, bruto_hora: num(P.bh.value), neto_hora: num(P.nh.value), fijo_bruto: num(P.fb.value), fijo_neto: num(P.fn.value), horario_fijo: P.hf.checked }); toast('Sueldo guardado'); volver(); } catch (ex) { toast(ex.message, 'error'); e.target.disabled = false; } } }, 'Guardar'))) : null);
    }
    const dd = docs.filter((x) => x.profile_id === profileId).slice(0, 6);
    const documentos = ctx.veAlgo('ac_portal') ? hoyBloque('Documentos', dd.length ? h('ul', { class: 'tr-lista' }, dd.map((x) => h('li', {}, h('span', {}, h('strong', {}, x.titulo), h('span', { class: 'muted' }, ` · ${NOM_DOC[x.tipo] || x.tipo}${x.periodo ? ' · ' + x.periodo : ''}`)), h('button', { class: 'btn small', type: 'button', onclick: () => abrir(x.ruta, x.titulo) }, 'Abrir')))) : h('div', { class: 'muted' }, 'Sin documentos.')) : null;
    clear(d.cuerpo, cab, contrato, horarioB, extra, bolsa, sueldo, documentos);
  }
  await pintar();
}
