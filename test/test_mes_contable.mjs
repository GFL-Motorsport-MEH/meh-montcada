// Julio y agosto pertenecen siempre al curso siguiente (julio 2026 → curso 2026.27), igual que en Balance.
import assert from 'node:assert/strict';
import { anioContable, cursoContable, fechaEnMes, mesContable } from '../app/js/gastos-ops.js';
const cursos = [{ id: 'a', nombre: '2025.26', fecha_inicio: '2025-09-01', fecha_fin: '2026-08-31' }, { id: 'b', nombre: '2026.27', fecha_inicio: '2026-09-01', fecha_fin: '2027-08-31' }];
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log('  ok:', m); };
ok(anioContable(2026, 'julio') === 2026 && anioContable(2026, 'agosto') === 2026, 'julio y agosto del curso 2026.27 son de 2026');
ok(anioContable(2026, 'septiembre') === 2026 && anioContable(2026, 'diciembre') === 2026 && anioContable(2026, 'enero') === 2027 && anioContable(2026, 'junio') === 2027, 'sep-dic 2026 y ene-jun 2027');
ok(cursoContable(cursos, '2026-07-31')?.id === 'b' && cursoContable(cursos, '2026-08-31')?.id === 'b', 'un gasto del 31/07/2026 o del 31/08/2026 va al curso 2026.27');
ok(cursoContable(cursos, '2026-06-30')?.id === 'a' && cursoContable(cursos, '2026-09-01')?.id === 'b' && cursoContable(cursos, '2027-03-10')?.id === 'b', 'el resto de fechas, por las fechas del curso');
ok(fechaEnMes(cursos[1], 'julio', 31) === '2026-07-31' && fechaEnMes(cursos[1], 'enero', 15) === '2027-01-15', 'fecha de un mes del curso (plantillas, FactCheck)');
ok(mesContable('2026-08-26', 'WELCOME PACK') === 'septiembre' && mesContable('2026-07-15', 'Welcome Pack') === 'septiembre', 'Welcome Pack de julio y agosto → septiembre');
ok(mesContable('2026-10-05', 'WELCOME PACK') === 'octubre' && mesContable('2026-06-25', 'WELCOME PACK') === 'junio' && mesContable('2026-08-31', 'IMPUESTOS') === 'agosto', 'los demás meses y categorías, su mes');
console.log(`\nTODO OK (${n} comprobaciones)`);
