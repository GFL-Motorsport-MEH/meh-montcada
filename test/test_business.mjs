import assert from 'node:assert/strict';
import * as c from '../app/js/alumnos/business-calc.js';
const p = c.porcentajes({ puntos: { uoe: 11, read: 5, listen: 4, writing: 9, speaking: 10 } });
assert.deepEqual(p, { uoe: 55, read: 63, listen: 50, writing: 45, speaking: 50, global: 53 });
assert.equal(c.porcentajes({ puntos: { uoe: 11 } }).global, null);
const o = c.objetivos(p);
assert.deepEqual(o.uoe, { meta: 75, hito: 65 });
assert.deepEqual(c.objetivos({ uoe: 90 }).uoe, { meta: 95, hito: 93 });
assert.equal(c.momentosDe(2).length, 7);
assert.deepEqual(c.momentosDe(1).map((m) => m.corto), ['Inicial', 'T1', 'T2', 'Final']);
assert.deepEqual(c.momentosDe(1, 'periodo').map((m) => m.momento), ['inicial', 'final']);
assert.equal(c.aniosDe({ inicio: '2026-09-07' }), 1); assert.equal(c.aniosDe({ inicio: '2026-09-07', fin: '2028-06-20' }), 2);
assert.equal(c.corteDe({ inicio: '2026-09-07' }, { anio: 1, momento: 't1' }), '2026-12-31'); assert.equal(c.corteDe({ inicio: '2026-09-07' }, { anio: 1, momento: 't2' }), '2027-03-31');
const b = { inicio: '2026-09-07', sesiones_anio: 70, min_fundae: 75, min_empresa: 85 };
const marcas = ['2026-10-12', '2026-12-07'].map((fecha) => ({ fecha, tipo: 'festivo' }));
const f = c.fechasDeClase('2026-09-07', '2026-12-18', [1, 3], marcas);
assert.equal(f.length, 28);
const r = c.resumenAsistencia(f.map((fecha, i) => ({ fecha, crm: i < 14 ? i < 11 : null, firmada: null })), b, null, '2026-12-21');
assert.equal(r.crm.registradas, 14); assert.equal(r.crm.asistidas, 11); assert.equal(r.sinRegistro, 14);
assert.equal(r.maxFaltasFundae, 17); assert.equal(r.maxFaltasEmpresa, 10);
assert.deepEqual(c.leerCRM([['numero_referencia', 'fecha_asistencia', 'asistencia'], [124, '02/11/2026', 'No presentó'], [124, '07/09/2026', 'Si presentó'], [9, '07/09/2026', 'Si presentó']], 124),
  [{ fecha: '2026-11-02', asiste: false }, { fecha: '2026-09-07', asiste: true }]);
{ const { notasDeRespuesta } = await import('../app/js/alumnos/business-calc.js');
  const c = [{ id: 'a', tipo: 'radio', area: 'uoe', correcta: 'x', puntos: 1 }, { id: 'b', tipo: 'radio', area: 'uoe', correcta: 'y', puntos: 1 }, { id: 's', tipo: 'seccion', etiqueta: 'Reading' }, { id: 'c', tipo: 'radio', correcta: 'z' }];
  const n = notasDeRespuesta(c, { a: 'x', b: 'no', c: 'z' });
  if (n.uoe !== 10 || n.read !== 8) throw new Error('notas de formulario ' + JSON.stringify(n)); }
console.log('business-calc OK');
