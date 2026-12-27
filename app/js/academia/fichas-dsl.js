// Definición de una ficha rellenable en texto sencillo (se guarda en ac_documentos.ficha y se edita desde la app).
//   ## Título de la sección          → nueva sección
//   > Texto                           → nota o instrucción (no se rellena)
//   Etiqueta | texto                  → una línea  (también: area, fecha, hora, numero, alumno, profesora)
//   Etiqueta | opcion: A; B; C        → una opción de varias
//   Etiqueta | casillas: A; B; C      → varias opciones
//   Etiqueta | criterios: 3; 2; 1; NO → cada «- indicador» de las líneas siguientes lleva esa escala y un comentario
//   - Indicador
//   Etiqueta | tabla: Col; Col2@fecha; Col3@opcion(A,B)   → filas que se añaden (tabla(3): empieza con 3 filas)
//   @firma Etiqueta | profesora|coordinacion|direccion|familia
// Todo lo que no se reconozca se muestra como texto de una línea, así que una ficha nunca se rompe.
export const TIPOS_SIMPLES = ['texto', 'area', 'fecha', 'hora', 'numero', 'alumno', 'profesora'];
export const ROLES_FIRMA = { profesora: 'Profesora', coordinacion: 'Coordinación', direccion: 'Dirección', familia: 'Familia / alumno (se imprime y se firma en papel)' };

export function slug(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'campo'; }
const partir = (s) => String(s || '').split(';').map((x) => x.trim()).filter(Boolean);

export function parsearFicha(texto) {
  const secciones = []; const firmas = []; const usadas = new Set(); const errores = [];
  const clave = (et) => { let k = slug(et); let n = 2; const base = k; while (usadas.has(k)) k = `${base}_${n++}`; usadas.add(k); return k; };
  let sec = null; let ultimo = null;
  const asegura = () => { if (!sec) { sec = { titulo: '', items: [] }; secciones.push(sec); } return sec; };
  String(texto || '').split('\n').forEach((crudo, i) => {
    const l = crudo.trim(); if (!l) return;
    let m;
    if ((m = l.match(/^#{1,3}\s+(.*)/))) { sec = { titulo: m[1].trim(), items: [] }; secciones.push(sec); ultimo = null; return; }
    if ((m = l.match(/^>\s?(.*)/))) { asegura().items.push({ tipo: 'nota', texto: m[1] }); ultimo = null; return; }
    if ((m = l.match(/^@firma\s+(.*)/i))) {
      const [et, rol] = m[1].split('|').map((x) => x.trim());
      const r = ROLES_FIRMA[(rol || '').toLowerCase()] ? rol.toLowerCase() : 'profesora';
      if (rol && !ROLES_FIRMA[(rol || '').toLowerCase()]) errores.push(`Línea ${i + 1}: rol de firma «${rol}» no reconocido (se usa profesora).`);
      firmas.push({ k: clave('firma ' + et), etiqueta: et || ROLES_FIRMA[r], rol: r }); ultimo = null; return;
    }
    if ((m = l.match(/^[-•]\s+(.*)/)) && ultimo && ultimo.tipo === 'criterios') { ultimo.items.push({ k: clave(`${ultimo.etiqueta} ${m[1]}`), texto: m[1] }); return; }
    const partes = l.split('|'); const etiqueta = partes[0].trim(); const def = (partes.slice(1).join('|') || 'texto').trim();
    const [tipoCrudo, ...resto] = def.split(':'); const args = resto.join(':').trim();
    const tipoNombre = tipoCrudo.trim().toLowerCase(); const mt = tipoNombre.match(/^(\w+)(?:\((\d+)\))?$/);
    const tipo = mt ? mt[1] : 'texto';
    const it = { k: clave(etiqueta), etiqueta, tipo: 'texto' };
    if (TIPOS_SIMPLES.includes(tipo)) it.tipo = tipo;
    else if (tipo === 'opcion' || tipo === 'casillas') { it.tipo = tipo; it.opciones = partir(args); if (!it.opciones.length) { it.tipo = 'texto'; errores.push(`Línea ${i + 1}: «${etiqueta}» no tiene opciones.`); } }
    else if (tipo === 'criterios') { it.tipo = 'criterios'; it.escala = partir(args); if (!it.escala.length) it.escala = ['3', '2', '1', 'NO']; it.items = []; }
    else if (tipo === 'tabla') {
      it.tipo = 'tabla'; it.filas = mt[2] ? Math.min(30, +mt[2]) : 1;
      it.cols = partir(args).map((c) => { const [n, t] = c.split('@'); const mo = (t || '').match(/^opcion\((.*)\)$/); return { k: slug(n), etiqueta: n.trim(), tipo: mo ? 'opcion' : (TIPOS_SIMPLES.includes((t || '').trim()) ? t.trim() : 'texto'), opciones: mo ? mo[1].split(',').map((x) => x.trim()) : undefined }; });
      if (!it.cols.length) { it.tipo = 'texto'; errores.push(`Línea ${i + 1}: «${etiqueta}» no tiene columnas.`); }
    } else if (tipoNombre && tipoNombre !== 'texto') errores.push(`Línea ${i + 1}: tipo «${tipoCrudo.trim()}» no reconocido (se usa texto).`);
    asegura().items.push(it); ultimo = it;
  });
  return { secciones, firmas, errores };
}

// ¿la ficha pide firma de la familia? → hay que imprimirla y escanear la hoja firmada
export const pideFirmaFamilia = (def) => (def?.firmas || []).some((f) => f.rol === 'familia');
// campos con respuesta (para contar lo rellenado)
export function camposDe(def) { return (def?.secciones || []).flatMap((s) => s.items.filter((i) => i.tipo !== 'nota')); }
