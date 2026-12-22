// Emparejar los gastos que se envían a la gestoría con sus facturas en OneDrive (carpetas «AAAA nT / Gastos MIMAG…») para moverlas a «!Enviados FISCONTAL».
// Lógica pura (sin DOM ni red) para poder probarla en node.
import { num, normalizar } from './ui.js';
import { fechaGasto, enviado } from './gestoria-datos.js';

export const trimestreDeFecha = (iso) => `${iso.slice(0, 4)} ${Math.ceil(Number(iso.slice(5, 7)) / 3)}T`;
const alnum = (s) => normalizar(String(s || '')).replace(/[^a-z0-9]+/g, '');
// palabras de la empresa para comprobar el nombre del archivo; incluye las iniciales («My English House» -> «meh»)
const palabras = (s) => { const t = normalizar(String(s || '')).split(/[^a-z0-9]+/).filter(Boolean); return [...t.filter((w) => w.length >= 3), ...(t.length > 1 ? [t.map((w) => w[0]).join('')] : [])]; };
// formas en que puede aparecer el nº de factura en el nombre del archivo: completo o sin el año delante («2026014303» -> «014303»);
// los números solo se aceptan si no continúan con otro dígito (así «26063» no sale de «1260631»), y se toleran ceros delante («026063»)
const variantes = (nr) => [...new Set([nr, /^(20\d\d)(\d{5,})$/.test(nr) ? nr.slice(4) : null].filter((v) => v && v.length >= 5))];
const contiene = (clave, nr) => variantes(nr).some((v) => new RegExp(`${/^\d/.test(v) ? '(?<![0-9])0*' : ''}${v}${/\d$/.test(v) ? '(?![0-9])' : ''}`).test(clave));

export const claveCentro = (nombre) => {
  const n = normalizar(nombre || '');
  return /alcantarilla/.test(n) ? 'alcantarilla' : /montcada/.test(n) ? 'montcada' : n.replace(/\b(my english house|meh|mimag|english)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
};
// carpetas: nombres que hay en el trimestre. Lógica pura (sin red) para poder probarla.
export function elegirCarpetaGastos(carpetas, nombreCentro) {
  const gastos = (carpetas || []).filter((n) => /^gastos/i.test(n) && !/maria/i.test(n));
  const clave = claveCentro(nombreCentro);
  if (clave) {
    const propia = gastos.filter((n) => normalizar(n).includes(clave)).sort((a, b) => a.length - b.length || a.localeCompare(b));
    if (propia.length) return propia[0];
  }
  const general = gastos.find((n) => normalizar(n).trim() === 'gastos mimag');
  if (clave === 'alcantarilla') return 'Gastos MIMAG Alcantarilla';
  if (clave === 'montcada') return general || 'Gastos MIMAG Montcada';
  return general || 'Gastos MIMAG';
}

// carpeta que corresponde al centro del gasto (si no se sabe, vale cualquiera de gastos que no sea «Maria»)
const carpetaDeCentro = (nombreCentro) => (/alcantarilla/i.test(nombreCentro || '') ? /alcantarilla/i : /^(?!.*alcantarilla)/i);

// Trimestres de carpeta que hay que mirar para estos gastos (por fecha de factura; si la factura es de otro trimestre, también el del pago)
export function trimestresDe(gastos) {
  const t = new Set();
  for (const g of gastos) { const f = fechaGasto(g); if (f) t.add(trimestreDeFecha(f)); if (g.fecha_pago) t.add(trimestreDeFecha(g.fecha_pago)); if (g.fecha_factura) t.add(trimestreDeFecha(g.fecha_factura)); }
  return [...t].sort();
}

// ¿Es un gasto del que se espera una factura en PDF? (sueldos, cuotas, comisiones del banco… no tienen)
export const esperaFactura = (g) => !g.sin_factura && num(g.cantidad) !== 0 && alnum(g.factura_nr).length >= 5 && /\d/.test(g.factura_nr || '') && !/^(sueldos?|nomina|autonomo|prestamo|welcome|extraescolares|gestoria|presentacion)/i.test(String(g.factura_nr).trim());

// gastos: los del envío (ya marcados como enviados); carpetas: respuesta de facturas_listar; centroDe(g) -> nombre del centro
// Devuelve { seguros: [{ gasto(s), archivo, carpeta }], dudosos: [{ gasto, archivos, motivo }], sinArchivo: [gasto], yaMovidas }.
export function emparejarFacturas(gastos, carpetas, centroDe = () => '') {
  const archivos = carpetas.filter((c) => c.archivos).flatMap((c) => c.archivos.map((a) => ({ ...a, trimestre: c.trimestre, carpeta: c.carpeta, carpeta_id: c.carpeta_id, clave: alnum(a.nombre) })));
  const seguros = new Map(), dudosos = [], sinArchivo = [], sinEsperar = [];
  for (const g of gastos) {
    // facturas subidas desde la web a OneDrive: el enlace dice exactamente cuál es
    const od = String(g.link_factura || '').startsWith('od:') ? g.link_factura.slice(3) : null;
    if (od) { const a = archivos.find((x) => x.id === od); if (a) { addSeguro(seguros, a, g, 'enlace exacto'); continue; } }
    if (!esperaFactura(g)) { sinEsperar.push(g); continue; }
    const nr = alnum(g.factura_nr), f = fechaGasto(g);
    const trims = new Set([f && trimestreDeFecha(f), g.fecha_pago && trimestreDeFecha(g.fecha_pago), g.fecha_factura && trimestreDeFecha(g.fecha_factura)].filter(Boolean));
    const reCarpeta = carpetaDeCentro(centroDe(g));
    let cand = archivos.filter((a) => trims.has(a.trimestre) && reCarpeta.test(a.carpeta) && contiene(a.clave, nr));
    if (!cand.length) cand = archivos.filter((a) => trims.has(a.trimestre) && contiene(a.clave, nr)); // factura puesta en la carpeta del otro centro
    if (cand.length === 1) {
      // se comprueba que la empresa también aparece en el nombre (evita que «26794» coincida por casualidad con otra cosa)
      const emp = palabras(g.empresa);
      const coincide = !emp.length || emp.some((w) => cand[0].clave.includes(w)) || !(/^\d+$/.test(nr) && nr.length < 9);
      if (coincide) addSeguro(seguros, cand[0], g, 'nº de factura'); else dudosos.push({ gasto: g, archivos: cand, motivo: 'El nº de factura coincide pero la empresa no aparece en el nombre' });
    } else if (cand.length > 1) dudosos.push({ gasto: g, archivos: cand, motivo: 'Hay varios archivos con ese nº de factura (duplicado, corregida, errónea…)' });
    else sinArchivo.push(g);
  }
  // un archivo que dos gastos reclaman a la vez (p. ej. el mismo nº con dos importes) se mueve una sola vez; si lo reclaman gastos de distinta empresa, es dudoso
  const lista = [];
  for (const { archivo, gastos: gs, motivo } of seguros.values()) {
    if (new Set(gs.map((x) => alnum(x.empresa))).size > 1) dudosos.push({ gasto: gs[0], archivos: [archivo], motivo: 'Varios gastos de empresas distintas apuntan al mismo archivo' });
    else lista.push({ archivo, gastos: gs, motivo });
  }
  // dos archivos con el mismo contenido/tamaño y nombre casi igual en la misma carpeta (copias): si uno es seguro y hay copia, se avisa
  return { seguros: lista, dudosos, sinArchivo, sinEsperar };
}
function addSeguro(m, archivo, g, motivo) { const e = m.get(archivo.id) || { archivo, gastos: [], motivo }; e.gastos.push(g); m.set(archivo.id, e); }

// Nombre original de una factura guardada en la app: el almacén la guarda como «<carpeta>/<marca de tiempo>-<nombre original>»
export const nombreOriginalApp = (link) => { const n = String(link || '').replace(/^storage:/, '').split('/').pop() || ''; try { return decodeURIComponent(n.replace(/^\d{10,}-/, '')); } catch { return n.replace(/^\d{10,}-/, ''); } };

// Facturas guardadas solo en la app -> su archivo en OneDrive. Primero por el mismo nombre de archivo (en la carpeta del trimestre) y,
// si no, por nº de factura y empresa. Devuelve { seguros: [{ archivo, gastos }], dudosos, sinArchivo }.
export function emparejarAlmacenadas(gastos, carpetas, centroDe = () => '') {
  const archivos = carpetas.filter((c) => c.archivos).flatMap((c) => c.archivos.map((a) => ({ ...a, trimestre: c.trimestre, carpeta: c.carpeta, carpeta_id: c.carpeta_id, clave: alnum(a.nombre) })));
  const porNombre = new Map(), resto = [], dudosos = [];
  for (const g of gastos) {
    const nom = alnum(nombreOriginalApp(g.link_factura)), f = fechaGasto(g);
    const trims = new Set([f && trimestreDeFecha(f), g.fecha_pago && trimestreDeFecha(g.fecha_pago), g.fecha_factura && trimestreDeFecha(g.fecha_factura)].filter(Boolean));
    const cand = nom.length >= 6 ? archivos.filter((a) => trims.has(a.trimestre) && a.clave === nom) : [];
    if (cand.length === 1) { const e = porNombre.get(cand[0].id) || { archivo: cand[0], gastos: [], motivo: 'mismo nombre de archivo' }; e.gastos.push(g); porNombre.set(cand[0].id, e); }
    else if (cand.length > 1) dudosos.push({ gasto: g, archivos: cand, motivo: 'Hay varios archivos con ese nombre' });
    else resto.push(g);
  }
  const r = emparejarFacturas(resto, carpetas, centroDe);
  return { seguros: [...porNombre.values(), ...r.seguros], dudosos: [...dudosos, ...r.dudosos], sinArchivo: [...r.sinArchivo, ...r.sinEsperar] };
}

// Doble seguridad: cruza la MARCA «enviado a gestoría» de cada gasto con DÓNDE está su archivo (dentro o fuera de «!Enviado Fiscontal»).
// carpetas: respuesta de facturas_listar con con_enviados. Solo cuenta lo que se empareja con seguridad (mismas reglas que al mover).
//  - marcadaFuera: gasto marcado como enviado cuyo archivo sigue FUERA de la carpeta de enviados (solo en carpetas que ya tienen carpeta de enviados)
//  - dentroSinMarca: archivo que YA está en la carpeta de enviados pero algún gasto suyo NO está marcado como enviado
export function cruzarMarcas(gastos, carpetas, centroDe = () => '') {
  const todas = carpetas.filter((c) => c.archivos).map((c) => ({ ...c, archivos: [...c.archivos.map((a) => ({ ...a, enEnviados: false })), ...(c.archivos_enviados || []).map((a) => ({ ...a, enEnviados: true }))] }));
  const conCarpeta = new Set(todas.filter((c) => c.enviados).map((c) => c.carpeta_id));
  const r = emparejarFacturas(gastos, todas, centroDe);
  const marcadaFuera = [], dentroSinMarca = [];
  for (const { archivo, gastos: gs } of r.seguros) {
    if (archivo.enEnviados) { const sin = gs.filter((g) => !enviado(g)); if (sin.length) dentroSinMarca.push({ archivo, gastos: sin }); }
    else if (conCarpeta.has(archivo.carpeta_id)) { const si = gs.filter((g) => enviado(g)); if (si.length) marcadaFuera.push({ archivo, gastos: si }); }
  }
  return { marcadaFuera, dentroSinMarca, dudosos: r.dudosos };
}
