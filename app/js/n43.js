// Lector de extractos en formato Norma 43 (AEB/CSB 43), sin DOM.
// Devuelve una lista de cuentas (un archivo puede traer varias), cada una con su periodo, saldos y movimientos.
const fecha = (s) => (/^\d{6}$/.test(s) ? `20${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}` : null);
const importe = (s) => Number(s) / 100;

export function esN43(texto) {
  const l = String(texto || '').split(/\r?\n/).find((x) => x.trim());
  return !!l && /^11\d{18}\d{12}[12]\d{14}/.test(l);
}

export function parsearN43(texto) {
  const cuentas = [];
  let c = null, mov = null;
  for (const linea of String(texto || '').split(/\r?\n/)) {
    const t = linea.replace(/\s+$/, '');
    const reg = t.slice(0, 2);
    if (reg === '11') {
      c = { entidad: t.slice(2, 6), oficina: t.slice(6, 10), cuenta: t.slice(10, 20), desde: fecha(t.slice(20, 26)), hasta: fecha(t.slice(26, 32)),
        saldo_inicial: importe(t.slice(33, 47)) * (t[32] === '1' ? -1 : 1), divisa: t.slice(47, 50), titular: t.slice(51, 77).trim(), saldo_final: null, movimientos: [] };
      cuentas.push(c);
    } else if (reg === '22' && c) {
      const signo = t[27] === '1' ? -1 : 1;
      mov = { fecha: fecha(t.slice(10, 16)), fecha_valor: fecha(t.slice(16, 22)), concepto_comun: t.slice(22, 24), importe: signo * importe(t.slice(28, 42)),
        documento: t.slice(42, 52).trim(), referencia: `${t.slice(52, 64).trim()} ${t.slice(64, 80).trim()}`.trim(), concepto: '' };
      c.movimientos.push(mov);
    } else if (reg === '23' && mov) {
      // el banco corta el texto cada 38 caracteres aunque parta una palabra («CONS|ULTORES»): se une sin añadir espacios
      const p = linea.replace(/[\r\n]+$/, '').padEnd(80);
      mov.concepto_raw = (mov.concepto_raw || '') + p.slice(4, 42) + p.slice(42, 80);
      mov.concepto = mov.concepto_raw.replace(/\s+/g, ' ').trim();
    } else if (reg === '33' && c) {
      c.saldo_final = importe(t.slice(59, 73)) * (t[58] === '1' ? -1 : 1);
      c.total_debe = importe(t.slice(25, 39)); c.total_haber = importe(t.slice(44, 58));
      mov = null;
    }
  }
  for (const x of cuentas) for (const m of x.movimientos) { delete m.concepto_raw; if (!m.concepto) m.concepto = m.referencia || m.documento || ''; }
  return cuentas;
}

// Busca la cuenta de la app que corresponde (por los dígitos del IBAN: entidad + oficina + nº de cuenta)
export function cuentaN43(c, cuentas) {
  const dig = `${c.entidad}${c.oficina}`;
  return cuentas.find((x) => { const i = String(x.iban || '').replace(/\s/g, ''); return i && i.includes(dig) && i.endsWith(c.cuenta); })
    || cuentas.find((x) => String(x.iban || '').replace(/\s/g, '').endsWith(c.cuenta)) || null;
}

// ---------- Generar un N43 a partir de los movimientos importados en Conciliación ----------
const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v));
const r2 = (x) => Math.round(x * 100) / 100;
const ascii = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, ' ').toUpperCase().replace(/\s+/g, ' ').trim();
const campo = (s, n) => ascii(s).slice(0, n).padEnd(n);
const imp14 = (n) => String(Math.round(Math.abs(n) * 100)).padStart(14, '0');
const fecha6 = (iso) => `${iso.slice(2, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}`;

// Entidad, oficina y nº de cuenta (10 dígitos) de un IBAN español
export function cuentaDeIban(iban) {
  const m = String(iban || '').replace(/\s/g, '').toUpperCase().match(/^ES\d{2}(\d{4})(\d{4})\d{2}(\d{10})$/);
  return m ? { entidad: m[1], oficina: m[2], cuenta: m[3] } : null;
}

// Concepto común (2 dígitos) y propio (3) del registro 22 según el texto del movimiento (los códigos que usa el banco en sus propios N43)
const CONCEPTOS = [[/^COMPRA TARJ/, '12', '408'], [/^DEVOLUCION TAR/, '14', '508'], [/ABONO TPV/, '12', '409'], [/^IMP COMISION/, '17', '448'], [/COMISION/, '17', '001'],
  [/^REM\. RECIBOS/, '06', '101'], [/DEVOLUCION RECIBO|^IMP\.R\.D/, '06', '561'], [/^CARGO RECIBO|^RECIBO/, '03', '227'], [/^ABONO TRF/, '13', '813'], [/^TRANSFERENC|^TRANSFERENCIA/, '04', '016'],
  [/^TRASPASO/, '04', '401'], [/^NOMINA/, '15', '030'], [/INGR\. EFECT|INGRESO EFECTIVO/, '02', '006'], [/^AGUA/, '03', '202'], [/^ELECTRICIDAD/, '03', '209'], [/^SEGUROS|^GAS |^TELEFON/, '03', '217'], [/INTERVENCION/, '17', '577'], [/VARIOS GASTOS/, '99', '019']];
export const conceptosDe = (m) => {
  const t = ascii(m.concepto);
  const c = CONCEPTOS.find(([re]) => re.test(t));
  return { comun: /^\d\d$/.test(m.concepto_comun || '') ? m.concepto_comun : c ? c[1] : '99', propio: c ? c[2] : '000' };
};

// Encadena un grupo de movimientos del mismo día por su saldo (cada saldo = saldo anterior + importe) para conocer el orden real
function encadenar(grupo, saldo0) {
  const resto = [...grupo], salida = [];
  let s = saldo0;
  while (resto.length) {
    const i = resto.findIndex((m) => Math.abs(num(m.saldo) - (s + num(m.importe))) < 0.005);
    if (i < 0) return null;
    const [m] = resto.splice(i, 1); salida.push(m); s = num(m.saldo);
  }
  return salida;
}

// Ordena los movimientos por fecha (y dentro del día, por la cadena de saldos si el banco los dio) y deduce el saldo inicial.
// saldo_inicial es null si no se puede saber (movimientos sin columna de saldo y sin saldo inicial conocido).
export function ordenarConSaldos(movs, saldoInicial = null) {
  const porDia = new Map();
  for (const m of [...movs].sort((a, b) => a.fecha.localeCompare(b.fecha))) { if (!porDia.has(m.fecha)) porDia.set(m.fecha, []); porDia.get(m.fecha).push(m); }
  let saldo = saldoInicial === null || saldoInicial === undefined ? null : r2(num(saldoInicial)), ini = saldo, exacto = true;
  const orden = [];
  for (const grupo of porDia.values()) {
    const conSaldo = grupo.every((m) => m.saldo !== null && m.saldo !== undefined && m.saldo !== '');
    const total = r2(grupo.reduce((s, m) => s + num(m.importe), 0));
    let hecho = null;
    if (conSaldo) {
      const cands = saldo !== null ? [saldo] : [...new Set(grupo.map((m) => r2(num(m.saldo) - num(m.importe))))];
      for (const c of cands) { const r = encadenar(grupo, c); if (r) { hecho = { r, c }; break; } }
    }
    if (hecho) { if (saldo === null) ini = hecho.c; orden.push(...hecho.r); saldo = num(hecho.r[hecho.r.length - 1].saldo); }
    else { orden.push(...grupo); exacto = false; if (saldo !== null) saldo = r2(saldo + total); }
  }
  return { ordenados: orden, saldo_inicial: ini, exacto: exacto && ini !== null };
}

// Texto del N43 (una cuenta). `saldoInicial` (opcional) manda sobre el que se deduzca de los saldos de los movimientos.
// Devuelve { texto, saldo_inicial, saldo_final, movimientos, fiable, total_debe, total_haber }; `fiable` = el saldo inicial es real, no un 0 supuesto.
export function generarN43({ cuenta, movimientos, desde, hasta, saldoInicial = null, titular = '' }) {
  const c = cuentaDeIban(cuenta.iban);
  if (!c) throw new Error(`La cuenta «${cuenta.nombre}» no tiene un IBAN español válido: añádelo en Control > Conciliación bancaria.`);
  const movs = movimientos.filter((m) => m.fecha >= desde && m.fecha <= hasta);
  const ord = ordenarConSaldos(movs, saldoInicial);
  const ini = ord.saldo_inicial ?? 0;
  const debe = r2(movs.filter((m) => num(m.importe) < 0).reduce((s, m) => s - num(m.importe), 0));
  const haber = r2(movs.filter((m) => num(m.importe) > 0).reduce((s, m) => s + num(m.importe), 0));
  const fin = r2(ini + haber - debe);
  const cab = `${c.entidad}${c.oficina}${c.cuenta}`;
  const lineas = [`11${cab}${fecha6(desde)}${fecha6(hasta)}${ini < 0 ? '1' : '2'}${imp14(ini)}978${'3'}${campo(titular || cuenta.nombre, 26)}   `];
  for (const m of ord.ordenados) {
    const imp = num(m.importe);
    const cc = conceptosDe(m);
    lineas.push(`22    ${c.oficina}${fecha6(m.fecha)}${fecha6(m.fecha_valor || m.fecha)}${cc.comun}${cc.propio}${imp < 0 ? '1' : '2'}${imp14(imp)}${'0'.repeat(10)}${campo('', 12)}${campo('', 16)}`);
    // el texto se corta cada 38 caracteres (sin respetar palabras), igual que en los N43 del banco; hasta 5 registros 23 de 2 x 38
    const txt = ascii(m.concepto).slice(0, 380);
    for (let k = 0; k * 76 < txt.length; k++) lineas.push(`23${String(k + 1).padStart(2, '0')}${txt.slice(k * 76, k * 76 + 38).padEnd(38)}${txt.slice(k * 76 + 38, k * 76 + 76).padEnd(38)}`);
  }
  lineas.push(`33${cab}${String(movs.filter((m) => num(m.importe) < 0).length).padStart(5, '0')}${imp14(debe)}${String(movs.filter((m) => num(m.importe) > 0).length).padStart(5, '0')}${imp14(haber)}${fin < 0 ? '1' : '2'}${imp14(fin)}978    `);
  lineas.push(`88${'9'.repeat(18)}${String(lineas.length).padStart(6, '0')}${' '.repeat(54)}`); // nº de registros anteriores al 88, como en los N43 del banco
  return { texto: lineas.join('\r\n') + '\r\n', saldo_inicial: ini, saldo_final: fin, movimientos: movs.length, fiable: ord.saldo_inicial !== null, total_debe: debe, total_haber: haber };
}
