// Conversor de los formularios de Google de la academia a plantillas de la app (16-dic-2026).
// Se ejecuta UNA vez en el navegador, en docs.google.com con la sesión de la academia abierta: lee cada formulario
// (público o, si está cerrado o es un test, los datos del editor guardados en localStorage '__meh_ed'), lo convierte al formato
// de campos de la app y lo envía a la función temporal «importar-plantillas», que lo guarda como plantilla desactivada.
// Se deja en el repositorio como referencia de cómo se hizo la copia.
(async (TOKEN, URL_FN) => {
  const ED = JSON.parse(localStorage.getItem('__meh_ed') || '{}');
  const PAGO = [
    { id: 'importe', etiqueta: 'Importe', tipo: 'importe' },
    { id: 'pagado', etiqueta: 'Pagado', tipo: 'casilla', pago: true, color: 'verde' },
    { id: 'metodo', etiqueta: 'Método de pago', tipo: 'opciones', opciones: ['Tarjeta', 'Efectivo', 'Transferencia', 'Bizum'] },
    { id: 'notas', etiqueta: 'Notas', tipo: 'texto' },
  ];
  const NOTAS = [{ id: 'notas', etiqueta: 'Notas', tipo: 'texto' }];
  const FORMS = [
    ['base-christmas-camp', 'Camps', 'https://docs.google.com/forms/d/e/1FAIpQLSdEMwtE06NTScY_poINqizCgBeXqHX13ZSclQXmfLtgkxHqsw/viewform', PAGO],
    ['base-summer-camp', 'Camps', 'https://docs.google.com/forms/d/e/1FAIpQLSeBbK4ySMKCqHEV8wsn9AGjSj9I9qZt1-dMExYNQO7pnkXYVg/viewform', [...PAGO.slice(0, 3), { id: 'ficha', etiqueta: 'Ficha de inscripción', tipo: 'casilla' }, PAGO[3]]],
    ['base-easter-camp', 'Camps', 'https://docs.google.com/forms/d/e/1FAIpQLSca8K5wiFUiexoCDo-l5TTHpuIbs3cqT4a75-PvDx5c8TVvaQ/viewform', PAGO],
    ['base-halloween-fun-day', 'Fun Days', 'ED:Halloween', PAGO],
    ['base-christmas-fun-day', 'Fun Days', 'https://docs.google.com/forms/d/e/1FAIpQLScFQFHC0hAcAlyxo6mevtJog_CIwtNe8GZIHzyd1CHvh_hfKw/viewform', PAGO],
    ['base-carnival-fun-day', 'Fun Days', 'https://docs.google.com/forms/d/e/1FAIpQLSdeTs9ucF18O0nug9FYp8mEyOgeLDbCdckll-fGRbmu74EXuA/viewform', [...PAGO.slice(0, 3), { id: 'no_viene', etiqueta: 'No viene', tipo: 'casilla', color: 'gris' }, PAGO[3]]],
    ['base-welcome-fun-day', 'Fun Days', 'ED:Welcome', NOTAS],
    ['base-storytime', 'Fun Days', 'https://docs.google.com/forms/d/e/1FAIpQLSdU1hfNC1aKEE0uNrzUCoi8zQoW71EH-tclpEIp-WlTbQHM9A/viewform', PAGO],
    ['base-escape-room', 'Fun Days', 'https://docs.google.com/forms/d/e/1FAIpQLSelti4MDLaDlq9ghGgVr7u0fxCUXSrBcIjxK3RjcRTLZCktyQ/viewform', PAGO],
    ['base-intensivo-christmas', 'Intensivos', 'https://docs.google.com/forms/d/e/1FAIpQLSevUzznKGRYitqgcBTRs4TbmZiKa4zl8jaVuE74auHGvWtrXQ/viewform', PAGO],
    ['base-intensivo-summer', 'Intensivos', 'https://docs.google.com/forms/d/e/1FAIpQLSfLsI4_F3qQITFTfqqNlJ4wjVqdM2CJiJjWfegbh1LNlFHJBg/viewform', PAGO],
    ['base-prematriculas', 'Prematrículas', 'https://docs.google.com/forms/d/e/1FAIpQLSc-wXw4Hc4xpSnbI_jbPfHkYLC8dD4YuNs87ptEoVLs8SojJg/viewform', [
      { id: 'pago', etiqueta: 'Pago', tipo: 'casilla', pago: true },
      { id: 'importe', etiqueta: 'WP', tipo: 'importe' },
      { id: 'ficha', etiqueta: 'Ficha', tipo: 'casilla' },
      { id: 'confirm', etiqueta: 'Confirm', tipo: 'casilla', color: 'verde' },
      { id: 'no_se_apunta', etiqueta: 'No se apunta', tipo: 'casilla', color: 'gris' },
      { id: 'problem', etiqueta: 'Problem', tipo: 'casilla', color: 'rojo' },
      { id: 'curso', etiqueta: 'Kids/Teens/Adults', tipo: 'opciones', opciones: ['BABIES', 'KIDS', 'TEENS', 'ADULTS'] },
      { id: 'level', etiqueta: 'Level', tipo: 'opciones', opciones: ['L1', 'L2', 'L3', 'L4', 'L5', 'Teens A2', 'Teens B1', 'Teens B2', 'Adults A2', 'Adults B1', 'Adults B2'] },
      { id: 'comments', etiqueta: 'Comments', tipo: 'texto' },
    ]],
    ['base-extraescolares', 'Prematrículas', 'https://docs.google.com/forms/d/e/1FAIpQLSdQSoPcVn9iSsmY2N7NzKXreO67SI9lnW0OfpmNGMRWJgdBSQ/viewform', NOTAS],
    ['base-encuesta-familias', 'Encuestas', 'https://docs.google.com/forms/d/e/1FAIpQLSfUiWdLpcirx5blC9kOjzShorI_9sRAulUq1_8mI-WWuHL_cw/viewform', []],
    ['base-encuesta-equipo', 'Encuestas', 'https://docs.google.com/forms/d/e/1FAIpQLSdtZLp9rvBAnY4QYuJOQesv5WLMeLFCcb1sdqOoy87nr9OtqA/viewform', []],
    ['base-business-test', 'Level test', 'ED:Business', [{ id: 'grupo', etiqueta: 'Grupo', tipo: 'texto' }, ...NOTAS]],
    ['base-b2-test', 'Level test', 'ED:B2', [{ id: 'grupo', etiqueta: 'Grupo', tipo: 'texto' }, ...NOTAS]],
  ];
  const SIN_CORREO_GOOGLE = ['base-encuesta-familias', 'base-encuesta-equipo']; // las encuestas no recogían el correo
  const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'campo';
  const idSemantico = (t, tipo) => {
    const s = slug(t);
    if (/correo|^mail/.test(s)) return 'email';
    if (/telef|telf/.test(s)) return 'telefono';
    if (/(nombre|nom|nomnbre).*(alumn|del_alumno)|^nombre_del_alumno|nom_complet_de_l_alumne|^nombr_alumno/.test(s)) return 'alumno';
    if (/(nombre|nom).*(adulto|pare|tutor)|^nombre_del_adulto/.test(s)) return 'adulto';
    if (/nacimiento|naixement/.test(s)) return tipo === 'fecha' ? 'fecha_nacimiento' : 'anio_nacimiento';
    if (/alerg|aerlg/.test(s)) return 'alergias';
    if (/redes|rrss/.test(s)) return 'redes';
    if (/alumn.*(my_english|nuestra_academia)|^actualmente_es_alumno|^es_alumno/.test(s)) return 'es_alumno';
    if (/^nombre_y_apellidos/.test(s)) return 'nombre';
    return s;
  };
  async function datosForm(src) {
    if (src.startsWith('ED:')) return { d1: ED[src.slice(3)].d14, html: '' };
    const html = await (await fetch(src, { credentials: 'include' })).text();
    const m = html.match(/FB_PUBLIC_LOAD_DATA_ = (\[.*?\]);\s*<\/script>/s);
    return { d1: JSON.parse(m[1])[1], html };
  }
  async function imagenB64(url) {
    const blob = await (await fetch(url, { credentials: 'include' })).blob();
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 1400 / bmp.width);
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.85));
    const bytes = new Uint8Array(await b.arrayBuffer()); let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function convertir(d1, html, conCorreo) {
    const imgs = [...new Set([...html.matchAll(/https:\/\/docs\.google\.com\/forms-images-rt\/[A-Za-z0-9_-]+/g)].map((m) => m[0]))];
    let nImg = 0;
    const usados = new Set(); const uid = (b) => { let id = b, n = 2; while (usados.has(id)) id = `${b}_${n++}`; usados.add(id); return id; };
    const campos = []; const destinos = {}; // sección de Google -> [{campo, opcion}]
    const items = d1[1] || [];
    const hayCorreo = items.some((q) => [0].includes(q[3]) && /correo|mail/i.test(q[1] || ''));
    if (conCorreo && !hayCorreo) campos.push({ id: uid('email'), tipo: 'email', etiqueta: 'Correo electrónico', requerido: true, google: ['Dirección de correo electrónico'] });
    const secPorGoogle = {};
    for (const q of items) {
      const [gid, titulo, desc, tipoG, entradas] = q;
      const t = (titulo || '').trim(); const ayuda = (desc || '').trim();
      const e = (entradas || [])[0] || [];
      const ops = (e[1] || []).map((o) => o[0]).filter((x) => x !== '' && x != null);
      const otro = (e[1] || []).some((o) => o[4] === 1);
      const req = e[2] === 1;
      const base = (tipo, extra = {}) => { const id = uid(idSemantico(t, tipo)); const c = { id, tipo, etiqueta: t, ...(req ? { requerido: true } : {}), ...(ayuda ? { ayuda } : {}), google: [t], ...extra }; campos.push(c); return c; };
      switch (tipoG) {
        case 0: { const s = slug(t); base(/correo|^mail/.test(s) ? 'email' : /telef|telf/.test(s) ? 'telefono' : 'texto'); break; }
        case 1: base('textarea'); break;
        case 2: case 3: case 4: {
          const c = base(tipoG === 2 ? 'radio' : tipoG === 3 ? 'select' : 'casillas', { opciones: [...ops, ...(otro ? ['Otro'] : [])] });
          for (const o of e[1] || []) if (o[2] && o[2] > 0) (destinos[o[2]] = destinos[o[2]] || []).push({ campo: c.id, opcion: o[0] });
          break;
        }
        case 5: { const n = ops.map(Number).filter((x) => !isNaN(x)); base('escala', { min: Math.min(...n), max: Math.max(...n), ...(e[3] ? { etiquetas: e[3] } : {}) }); break; }
        case 7: base('rejilla', { filas: (entradas || []).map((x) => (x[3] || [])[0]).filter(Boolean), columnas: ops }); break;
        case 9: base('fecha'); break;
        case 10: base('texto'); break;
        case 6: campos.push({ id: uid(slug(t) || 'texto'), tipo: 'info', etiqueta: t, ayuda }); break;
        case 8: { const c = { id: uid('pag_' + slug(t)), tipo: 'seccion', etiqueta: t, ...(ayuda ? { ayuda } : {}) }; campos.push(c); secPorGoogle[gid] = c; break; }
        case 11: { const url = imgs[nImg++]; if (url) campos.push({ id: uid('imagen'), tipo: 'imagen', etiqueta: t, _src: url }); break; }
        case 12: campos.push({ id: uid('video'), tipo: 'info', etiqueta: t || 'Vídeo', ayuda: ayuda || '(Aquí había un vídeo en el formulario de Google: añade el enlace.)' }); break;
        default: break;
      }
      // test: respuesta correcta y puntos
      const k = e[9];
      const c = campos[campos.length - 1];
      if (k && k[1] && c && ['radio', 'select', 'casillas', 'texto'].includes(c.tipo)) {
        const ok = k[1].map((a) => a[0]);
        c.correcta = c.tipo === 'casillas' ? ok : ok.join('|');
        c.puntos = typeof k[0] === 'number' ? k[0] : 1;
      }
    }
    // «ir a la sección según la respuesta» -> la sección se muestra solo si se eligió esa opción
    for (const [gid, l] of Object.entries(destinos)) {
      const sec = secPorGoogle[gid]; if (!sec) continue;
      const c0 = l[0].campo;
      if (l.every((x) => x.campo === c0)) sec.si = { campo: c0, op: 'es', valor: l.map((x) => x.opcion).join('|') };
    }
    return campos;
  }
  const forms = [];
  for (const [slugF, familia, src, columnas] of FORMS) {
    const { d1, html } = await datosForm(src);
    const campos = convertir(d1, html, !SIN_CORREO_GOOGLE.includes(slugF));
    for (const c of campos) if (c._src) { c._b64 = await imagenB64(c._src); delete c._src; }
    const esTest = campos.some((c) => c.correcta !== undefined);
    forms.push({ slug: slugF, familia, titulo: (d1[8] || '').trim() || slugF, descripcion: (d1[0] || '').trim() || null,
      mensaje_final: ((d1[2] || [])[0] || '').trim() || null, campos, columnas, config: { cabecera: 'banner', ...(esTest ? { test: true } : {}) } });
  }
  const res = [];
  for (const f of forms) {
    const r = await fetch(URL_FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN, forms: [f] }) });
    res.push(`${f.slug}: ${r.status} ${(await r.text()).slice(0, 200)} · ${f.campos.length} bloques`);
  }
  return res.join('\n');
});
