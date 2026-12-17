// Motor del calendario de talleres (sin pantalla: se usa en talleres.js y en las pruebas).
// Reglas (Excel «Calendario TALLERES 2026-27»):
// - Cada semana tiene 2 bloques: lunes–martes y miércoles–viernes. Cada bloque, cada nivel hace un taller; una unidad = 5 bloques.
// - Cada nivel empieza todas sus unidades por el mismo taller («taller base») y sigue el orden Arts → Cooking → Drama → Science → Writers.
//   Como cada nivel tiene una base distinta y todos van al mismo paso, nunca coinciden dos niveles en la misma aula.
// - Un festivo da el taller por hecho: el bloque cuenta aunque no haya clase. Vacaciones y camps (pausas) paran la rotación:
//   un bloque sin ningún día de clase y con algún día de pausa no cuenta.
// - Halloween (/H) y Christmas (/C) son unidades de 5 bloques que se intercalan: empiezan en la fecha indicada (por el taller base),
//   la unidad normal se queda en pausa y al acabar sigue donde estaba. Los números de las unidades especiales se saltan
//   (L1: …11, 12/H, 13/C, 14, 15).
export const ORDEN = ['arts', 'cooking', 'drama', 'science', 'writers'];
const aF = (s) => new Date(`${s}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
export const sumar = (s, n) => { const d = aF(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const dsem = (s) => (aF(s).getUTCDay() + 6) % 7; // 0 = lunes
export const lunesDe = (s) => sumar(s, -dsem(s));
export const esEspecial = (u) => /\/[HC]$/i.test(String(u || '').trim());
const PAUSA = ['vacaciones', 'camp'];
const FIESTA = ['festivo', 'sin_clase'];

// tipo de cada día: 'clase' | 'festivo' (cuenta como hecho) | 'pausa' (no cuenta) | null (fin de semana o fuera del curso)
export function clasificador(cfg, marcas) {
  const pausa = new Set(marcas.filter((m) => PAUSA.includes(m.tipo)).map((m) => m.fecha));
  const fiesta = new Set(marcas.filter((m) => FIESTA.includes(m.tipo)).map((m) => m.fecha));
  const rangos = cfg.pausas || [];
  return (f) => {
    if (!cfg.inicio || !cfg.fin || f < cfg.inicio || f > cfg.fin || dsem(f) > 4) return null;
    if (pausa.has(f) || rangos.some((p) => f >= p.desde && f <= p.hasta)) return 'pausa';
    if (fiesta.has(f)) return 'festivo';
    return 'clase';
  };
}

export function bloques(cfg, tipo) {
  const out = [];
  if (!cfg.inicio || !cfg.fin) return out;
  for (let lunes = lunesDe(cfg.inicio); lunes <= cfg.fin; lunes = sumar(lunes, 7)) {
    for (const [a, b] of [[0, 1], [2, 4]]) {
      const dias = [];
      for (let i = a; i <= b; i++) { const f = sumar(lunes, i); const t = tipo(f); if (t) dias.push([f, t]); }
      if (!dias.length) continue;
      const clase = dias.filter((d) => d[1] === 'clase').map((d) => d[0]);
      const consume = clase.length > 0 || (!dias.some((d) => d[1] === 'pausa') && dias.some((d) => d[1] === 'festivo'));
      out.push({ desde: dias[0][0], hasta: dias.at(-1)[0], dias: dias.map((d) => d[0]), clase, consume, festivos: dias.filter((d) => d[1] === 'festivo').map((d) => d[0]) });
    }
  }
  return out;
}

const numerosEspeciales = (nc) => new Set([nc.h, nc.c].map((x) => parseInt(x, 10)).filter((n) => !Number.isNaN(n)));
export function siguienteUnidad(nc, n) { const esp = numerosEspeciales(nc); let x = n + 1; while (esp.has(x)) x++; return x; }
const baseDe = (nc) => Math.max(0, ORDEN.indexOf(nc.taller));
export const posDe = (nc, taller) => (ORDEN.indexOf(taller) - baseDe(nc) + 5) % 5;
// bloque (índice) en que empieza cada unidad especial: el primero que cuenta y acaba en la fecha indicada o después
export function iniciosEspeciales(cfg, bl, nc) {
  return [[nc.h, cfg.halloween], [nc.c, cfg.christmas]].filter(([l, f]) => l && f).map(([l, f]) => ({ l, f, i: bl.findIndex((b) => b.consume && b.hasta >= f) }));
}

// filas {fecha, nivel, taller, unidad} de un nivel desde el bloque «desde» con el «estado» dado (por defecto, el de inicio)
// asignacion (opcional): Map que se rellena con bloque → { taller, unidad } (también los bloques de festivo, sin filas)
export function generarNivel(cfg, bl, nc, { desde = 0, estado, asignacion } = {}) {
  const base = baseDe(nc);
  const st = estado ? { reg: { ...estado.reg }, esp: estado.esp ? { ...estado.esp } : null, hechos: new Set(estado.hechos || []) }
    : { reg: { u: Number(nc.unidad) || 1, pos: 0 }, esp: null, hechos: new Set() };
  const esps = iniciosEspeciales(cfg, bl, nc);
  const filas = [];
  for (let i = desde; i < bl.length; i++) {
    const b = bl[i]; if (!b.consume) continue;
    if (!st.esp) { const e = esps.find((x) => x.i === i && !st.hechos.has(x.l)); if (e) st.esp = { l: e.l, pos: 0 }; }
    const cur = st.esp || st.reg;
    const taller = ORDEN[(base + cur.pos) % 5]; const unidad = st.esp ? st.esp.l : String(st.reg.u);
    for (const f of b.clase) filas.push({ fecha: f, nivel: nc.nivel, taller, unidad, bloque: i });
    asignacion?.set(i, { taller, unidad });
    cur.pos++;
    if (cur.pos >= 5) { if (st.esp) { st.hechos.add(st.esp.l); st.esp = null; } else { st.reg.u = siguienteUnidad(nc, st.reg.u); st.reg.pos = 0; } }
  }
  return filas;
}

// extraescolar en un colegio (Elvira): cada nivel va un día fijo de la semana y hace el taller y la unidad del bloque lunes–martes
// de esa semana en la academia (aunque ese bloque haya sido festivo); si ese bloque no contó (vacaciones), el del propio día.
// asignaciones: Map nivel → Map bloque → {taller, unidad} (de generarNivel). sinCole: fechas sin cole en ese colegio.
// moverFestivo: si el día cae en festivo, pasa al día siguiente si es del mismo bloque y hay clase.
export function generarExtraescolar(cfg, bl, tipo, asignaciones, ex, sinCole = new Set()) {
  const out = [];
  const bloqueDe = (f) => bl.findIndex((b) => b.dias.includes(f));
  const desde = ex.desde || cfg.inicio; const hasta = ex.hasta || cfg.fin;
  for (const nv of ex.niveles || []) {
    if (nv.dia == null || nv.dia === '') continue;
    const asig = asignaciones.get(Number(nv.nivel)); if (!asig) continue;
    for (let lunes = lunesDe(desde); lunes <= hasta; lunes = sumar(lunes, 7)) {
      let f = sumar(lunes, Number(nv.dia));
      if (f < desde || f > hasta) continue;
      if (tipo(f) === 'festivo' && ex.moverFestivo) { const g = sumar(f, 1); if (bloqueDe(g) === bloqueDe(f) && tipo(g) === 'clase') f = g; }
      if (tipo(f) !== 'clase' || sinCole.has(f)) continue;
      const lm = bloqueDe(lunes) >= 0 ? bloqueDe(lunes) : bloqueDe(sumar(lunes, 1));
      const a = (lm >= 0 && asig.get(lm)) || asig.get(bloqueDe(f));
      if (a) out.push({ fecha: f, nivel: Number(nv.nivel), taller: a.taller, unidad: a.unidad });
    }
  }
  return out;
}

// un cambio a mano en un día: el nivel pasa a «taller»/«unidad» desde esa fecha y la rotación sigue desde ahí hasta el final.
// plan: filas actuales de ese nivel (academia). Devuelve { filas (nuevas, desde la fecha), error }.
export function recalcularDesde(cfg, bl, nc, plan, fecha, taller, unidad, { asignacion } = {}) {
  const bi = bl.findIndex((b) => b.dias.includes(fecha) || b.desde > fecha);
  if (bi < 0) return { error: 'Esa fecha está fuera del curso de talleres.' };
  unidad = String(unidad || '').trim();
  const pos = posDe(nc, taller);
  const esps = iniciosEspeciales(cfg, bl, nc);
  const hechos = esps.filter((e) => e.i >= 0 && e.i < bi).map((e) => e.l);
  let estado;
  if (esEspecial(unidad)) {
    const prev = plan.filter((r) => r.fecha < fecha && !esEspecial(r.unidad) && r.unidad).sort((a, b) => a.fecha.localeCompare(b.fecha)).at(-1);
    let reg = { u: Number(nc.unidad) || 1, pos: 0 };
    if (prev) { const p = posDe(nc, prev.taller) + 1; reg = p >= 5 ? { u: siguienteUnidad(nc, Number(prev.unidad)), pos: 0 } : { u: Number(prev.unidad), pos: p }; }
    estado = { reg, esp: { l: unidad, pos }, hechos: hechos.filter((l) => l !== unidad) };
  } else {
    const u = Number(unidad);
    if (!Number.isInteger(u) || u < 1) return { error: 'Para recalcular, la unidad tiene que ser un número (o una unidad especial /H o /C).' };
    estado = { reg: { u, pos }, esp: null, hechos };
  }
  const filas = generarNivel(cfg, bl, nc, { desde: bi, estado, asignacion }).filter((r) => r.fecha >= fecha);
  return { filas };
}

// diferencias entre lo que hay y lo nuevo (desde una fecha): qué se cambia, qué se añade y qué se quita
export function diferencias(actual, nuevas) {
  const a = new Map(actual.map((r) => [r.fecha, r])); const n = new Map(nuevas.map((r) => [r.fecha, r]));
  const cambian = []; const nuevos = []; const quitar = [];
  for (const r of nuevas) { const x = a.get(r.fecha); if (!x) nuevos.push(r); else if (x.taller !== r.taller || String(x.unidad || '') !== String(r.unidad || '')) cambian.push({ antes: x, despues: r }); }
  for (const x of actual) if (!n.has(x.fecha)) quitar.push(x);
  return { cambian, nuevos, quitar };
}

// pausas propuestas a partir de las marcas del calendario: de cada vacación o camp hasta el día antes del siguiente «comienzo de clases»
export function pausasDesdeMarcas(marcas, inicio, fin) {
  const p = [...new Set(marcas.filter((m) => PAUSA.includes(m.tipo)).map((m) => m.fecha))].filter((f) => f >= inicio && f <= fin).sort();
  const vuelta = marcas.filter((m) => m.tipo === 'inicio_clases').map((m) => m.fecha).sort();
  const dif = (a, b) => (aF(b) - aF(a)) / 864e5;
  const out = [];
  for (const f of p) {
    if (out.length && f <= out.at(-1).hasta) continue;
    const v = vuelta.find((x) => x > f);
    let hasta;
    if (v && dif(f, v) <= 25) hasta = sumar(v, -1);
    else { hasta = f; for (const g of p) if (g > hasta && dif(hasta, g) <= 4) hasta = g; }
    out.push({ desde: f, hasta: hasta < fin ? hasta : fin });
  }
  const mes = (f) => Number(f.slice(5, 7));
  return out.map((x) => ({ ...x, nombre: mes(x.desde) === 12 || mes(x.desde) === 1 ? 'Navidad' : mes(x.desde) === 3 || mes(x.desde) === 4 ? 'Semana Santa' : 'Vacaciones' }));
}
