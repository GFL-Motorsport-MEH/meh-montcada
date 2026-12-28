// Supabase simulado para probar el módulo Academia (sin red). Un solo usuario admin ya con sesión.
const hoy = new Date().toISOString().slice(0, 10);
const ADMIN = { id: 'u-admin', email: 'admin@test.es', nombre: 'Admin Prueba', rol: window.__ROL || 'admin', centro_id: window.__CENTRO_PERFIL || null, activo: true, debe_cambiar_password: false, created_at: hoy };
const CURSOS = [{ id: 'c1', nombre: '2025.26', fecha_inicio: '2025-09-01', fecha_fin: '2026-08-31' }, { id: 'c2', nombre: '2026.27', fecha_inicio: '2026-09-01', fecha_fin: '2027-08-31' }, { id: 'c3', nombre: '2027.28', fecha_inicio: '2027-09-01', fecha_fin: '2028-08-31' }];
const L = (lista, ...vals) => vals.map((valor, i) => ({ id: `l-${lista}-${i}`, lista, valor, orden: i }));
const ACAD = ['ac_alumnos', 'ac_pagos', 'ac_remesas', 'ac_seguimiento', 'ac_tutorias', 'ac_bajas', 'ac_grupos', 'ac_calendario', 'ac_recogidas', 'ac_tareas', 'ac_biblioteca', 'ac_documentos', 'ac_fichas', 'ac_programaciones', 'ac_formularios', 'ac_portal'];
const P = (rol, permiso, alcance, editar) => ({ rol, permiso, alcance, editar });
const TR = ['tr_contrato', 'tr_horas'];
const ROLES_DB = [{ rol: 'admin', nombre: 'Administrador', descripcion: 'Todo', orden: 0 }, { rol: 'direccion', nombre: 'Dirección', descripcion: '', orden: 1 }, { rol: 'coordinacion', nombre: 'Coordinación', descripcion: '', orden: 2 }, { rol: 'profesora', nombre: 'Profesora', descripcion: '', orden: 3 }, { rol: 'escaner', nombre: 'Solo escáner', descripcion: '', orden: 4 }];
const PERMISOS_DB = [
  P('direccion', 'ac_resumen', 'todo', false), ...ACAD.map((k) => P('direccion', k, 'todo', true)), ...TR.map((k) => P('direccion', k, 'todo', true)), P('direccion', 'escaner', 'todo', true),
  P('coordinacion', 'ac_resumen', 'todo', false), ...ACAD.filter((k) => !['ac_pagos', 'ac_remesas'].includes(k)).map((k) => P('coordinacion', k, 'todo', true)), ...TR.map((k) => P('coordinacion', k, 'propio', false)),
  P('profesora', 'ac_grupos', 'propio', false), P('profesora', 'ac_calendario', 'todo', false), P('profesora', 'ac_tutorias', 'propio', true), P('profesora', 'ac_seguimiento', 'propio', true), P('profesora', 'ac_biblioteca', 'todo', true), P('profesora', 'ac_documentos', 'todo', false), P('profesora', 'ac_fichas', 'propio', true), P('profesora', 'ac_portal', 'propio', false), ...TR.map((k) => P('profesora', k, 'propio', false)),
  P('escaner', 'escaner', 'todo', true),
];
const AL = ['al_ficha', 'al_notas', 'al_tareas', 'al_informes', 'al_comunicaciones', 'al_documentos', 'al_actividades', 'al_studyclub', 'al_teens', 'al_business', 'al_ofertas'];
PERMISOS_DB.push(...AL.map((k) => P('direccion', k, 'todo', true)), ...AL.map((k) => P('coordinacion', k, 'todo', true)),
  P('profesora', 'al_ficha', 'propio', false), P('profesora', 'al_studyclub', 'todo', false), P('profesora', 'al_ofertas', 'todo', false), P('profesora', 'al_notas', 'propio', true), P('profesora', 'al_tareas', 'propio', true), P('profesora', 'al_informes', 'propio', true), P('profesora', 'al_comunicaciones', 'propio', true), P('profesora', 'al_actividades', 'todo', false), P('profesora', 'al_teens', 'todo', true), P('profesora', 'al_business', 'propio', true));
const db = {
  roles: ROLES_DB, rol_permisos: PERMISOS_DB,
  dominios: [{ dominio: 'alumnos', nombre: 'Alumnos', descripcion: 'Fichas de los alumnos.', tablas: ['ac_alumnos'], orden: 1 }, { dominio: 'cuotas', nombre: 'Cuotas y remesas', descripcion: null, tablas: ['ac_cuotas'], orden: 2 }],
  perm_dominios: [{ dominio: 'alumnos', accion: 've', permiso: 'ac_alumnos' }, { dominio: 'alumnos', accion: 've', permiso: 'ac_recogidas' }, { dominio: 'alumnos', accion: 'propio', permiso: 'ac_grupos' }, { dominio: 'alumnos', accion: 'edita', permiso: 'ac_alumnos' }, { dominio: 'cuotas', accion: 've', permiso: 'ac_pagos' }],
  profiles: [ADMIN], cursos: CURSOS, categorias: [], subcategorias: [], centros: [{ id: 'ce1', nombre: 'MONTCADA', principal: true, activo: true, orden: 0 }, { id: 'ce2', nombre: 'ALCANTARILLA', principal: false, activo: true, orden: 1 }], gastos: [], listas: [], empresas: [],
  ac_listas: [...L('modalidad', 'Babies', 'Kids', 'Teens', 'Adults'), ...L('metodo_pago', 'Domiciliacion', 'Efectivo'), ...L('motivo_baja', 'Incompatibilidad horaria', 'Otros'), ...L('categoria_documento', 'Protocolo', 'Familias'), ...L('situacion_contacto', 'POSIBLE ALUMNO', 'EN ESPERA', 'APUNTADO'), ...L('como_conocio', 'Colegio', 'Instagram', 'Correo'), { id: 'l-cc-fam', lista: 'como_conocio', valor: 'Familia de un alumno', orden: 9, pide_alumno: true }, ...[['BABIES', 0, 3], ['KIDS', 4, 11], ['TEENS', 12, 17], ['ADULTS', 18, 120]].map(([valor, edad_min, edad_max], i) => ({ id: `l-nc-${i}`, lista: 'nivel_contacto', valor, orden: i, edad_min, edad_max })), ...L('nivel_contacto', 'LEVEL 1'), ...L('descuento', 'Hermanos')],
  ac_fichas: [], ac_wp_alumnos: [], ac_wp_movimientos: [], ac_wp_registro: [], ac_wp_packs: [], ac_cambios_software: [{ id: 'cs1', fecha: '2026-12-27', modulo: 'academia', pestana: 'Recogidas', texto: 'Traspasar autorizaciones a otro curso', created_at: '2026-12-27T11:00:00Z' }, { id: 'cs2', fecha: '2026-12-27', modulo: 'academia', pestana: 'Alumnos', texto: 'Ficha: sección Recogidas y salidas', created_at: '2026-12-27T11:01:00Z' }, { id: 'cs3', fecha: '2026-12-27', modulo: 'academia', pestana: 'Recogidas', texto: 'Agenda sin cortar días', created_at: '2026-12-27T11:02:00Z' }], ac_cambios_leidos: [], ac_autorizaciones_salida: [], ac_enlaces_carpeta: [], ac_plantillas: [{ id: 'pl1', ambito: 'salidas', titulo: 'Autorización de salida de menores', ruta: 'plantillas/base-1.pdf', nombre_archivo: 'salida.pdf', orden: 1, activa: true, texto: '# AUTORIZACIÓN DE SALIDA\nYo, {{responsable}}, del alumno/a {{alumno}}, en {{centro.nombre}}:\n[{{marca_sola}}] Sale solo\nDías: {{dias}}\n@firma Firma' }], ac_formularios: [], ac_form_familias: [{ clave: 'Camps', nombre: 'Camps', orden: 1 }, { clave: 'Fun Days', nombre: 'Fun Days', orden: 2 }, { clave: 'Encuestas', nombre: 'Encuestas', orden: 3 }, { clave: 'Gestión académica', nombre: 'Gestión académica', orden: 4 }, { clave: 'Level test', nombre: 'Level test', orden: 5 }, { clave: 'Business Reports', nombre: 'Business Reports', orden: 6 }, { clave: 'Intensivos', nombre: 'Intensivos', orden: 7 }, { clave: 'Prematrículas', nombre: 'Prematrículas', orden: 8 }], ac_formulario_gastos: [], gastos: [], ac_colegios_ref: [], ac_colegio_dias: [], ac_calendario_feeds: [], ac_talleres_plan: [], ac_taller_materiales: [], ac_talleres_config: [], ac_taller_notas: [], ac_talleres_revisar: [], ac_taller_compras: [], ac_taller_fichas: [], ac_lecciones_plan: [], ac_formulario_respuestas: [], ac_responsables: [], ac_responsables_priv: [], ac_vinculos: [], ac_profesoras: [], ac_aulas: [], ac_grupo_pendientes: [], ac_profesora_bloqueos: [], ac_aula_usos: [], ac_evento_asignados: [], ac_horario_borradores: [], avisos_config: [], avisos_log: [], avisos_reglas: [], avisos_cola: [], ac_alumnos: [], ac_inscripciones: [], ac_grupos: [], ac_sesiones: [], ac_alumno_grupo: [], ac_remesas: [], ac_remesas_lista: [], ac_domiciliaciones: [], ac_domiciliaciones_priv: [], ac_domiciliacion_notas: [], ac_cuota_cambios: [], ac_remesa_cambios: [], ac_alumno_docs: [], ac_seguimientos: [], ac_remesa_envios: [], ac_remesa_envio_resumen: [], ac_remesa_envio_lineas: [], ac_cuotas: [], ac_wp_precios: [], ac_bajas: [], ac_contactos: [], ac_tutorias: [], ac_anotaciones: [], ac_tareas: [], ac_tareas_compartir: [], ac_tareas_grupos: [], ac_reunion_plantilla: [], ac_mejoras_software: [], ac_reuniones: [], ac_reunion_temas: [], ac_documentos: [], ac_prestamos: [], ac_biblioteca_items: [], ac_merch_movimientos: [], ac_recogidas: [], ac_recogidas_pagos: [], ac_autorizados: [], ac_autorizados_priv: [], ac_calendario_dias: [], ac_calendario_marcas: [], ac_calendario_eventos: [], ac_descuentos: [], ac_cuotas_tarifa: [], ac_nivel_historial: [], ac_portal_docs: [], tr_contratos: [], tr_horario: [], tr_horas: [], tr_fichajes: [], tr_horario_avisos: [], ui_preferencias: [], ui_orden_tablas: [],
};
const DEFAULTS = {
  ac_alumnos: { estado: 'inscrito', autoriza_rrss: false }, ac_cuotas: { estado: 'pendiente', concepto: 'mensualidad', mes: '', importe: 0 }, ac_grupos: { activo: true, capacidad: 8 },
  ac_mejoras_software: { estado: 'pend' },
  ac_tareas: { hecha: false, items: [], prioridad: 0, estado: 'pend', area: 'aca', comentarios: [] }, ac_documentos: { version: 1, estado: 'vigente', contenido: '', tipo: 'informativo', orden: 0, confidencial: false }, ac_fichas: { datos: {}, estado: 'borrador', firmas: [], firma_familia: 'no_requiere' }, ac_profesoras: { activa: true, color: '#4f7cff' }, ac_aulas: { activa: true }, ac_profesora_bloqueos: { tipo: 'no_disponible' }, ac_calendario_eventos: { pide_asistencia: false, en_tareas: true, reunion_id: null },
  ac_recogidas_pagos: { importe: 10, metodo: "efectivo", traspasado_at: null }, ac_recogidas: { activa: true, dias: [], sale_solo: false, autorizacion_firmada: false }, ac_autorizaciones_salida: { activa: true, dias: [], tipo: 'persona', firmada: false }, ac_inscripciones: { cuota_mensual: 0, welcome_pack: 0, activa: true }, ac_remesas: { estado: 'borrador' }, ac_tutorias: { estado: 'pendiente', formato: 'presencial', fecha: hoy }, ac_anotaciones: { tipo: 'nota', fecha: hoy }, ac_seguimientos: { estado: 'abierto' },
  ac_contactos: { situacion: 'POSIBLE ALUMNO', cursos_intensivos: false, mananas: false }, ac_bajas: { fecha_baja: hoy }, ac_alumno_grupo: {},
};
// relaciones embebidas: alias -> [tabla destino, columna, 'uno'|'muchos']  (columna = FK en la tabla que se lee o en la destino)
const REL = {
  ac_alumnos: { responsable: ['ac_responsables', 'responsable_id', 'uno'] },
  ac_grupos: { sesiones: ['ac_sesiones', 'grupo_id', 'muchos'], miembros: ['ac_alumno_grupo', 'grupo_id', 'muchos'], pendientes: ['ac_grupo_pendientes', 'grupo_id', 'muchos'] },
  ac_bajas: { alumno: ['ac_alumnos', 'alumno_id', 'uno'] },
  ac_remesa_envios: { resumen: ['ac_remesa_envio_resumen', 'envio_id', 'muchos'] },
  ac_recogidas: { alumno: ['ac_alumnos', 'alumno_id', 'uno'] }, ac_recogidas_pagos: { alumno: ['ac_alumnos', 'alumno_id', 'uno'] },
  ac_prestamos: { alumno: ['ac_alumnos', 'alumno_id', 'uno'] },
  ac_merch_movimientos: { alumno: ['ac_alumnos', 'alumno_id', 'uno'] },
  ac_formulario_respuestas: { alumno: ['ac_alumnos', 'alumno_id', 'uno'] }, ac_tutorias: { alumno: ['ac_alumnos', 'alumno_id', 'uno'], profesora: ['ac_profesoras', 'profesora_id', 'uno'] },
  ac_anotaciones: { alumno: ['ac_alumnos', 'alumno_id', 'uno'], profesora: ['ac_profesoras', 'profesora_id', 'uno'] },
  ac_seguimientos: { alumno: ['ac_alumnos', 'alumno_id', 'uno'] },
};
Object.assign(db, { al_studyclub_config: [{ id: 1, dias: [1, 2, 3, 4], hora_inicio: '20:10:00', hora_fin: '20:40:00', plazas: 6, profesora_id: null, semanas_adelante: 8 }], al_studyclub_sesiones: [], al_studyclub_reservas: [], al_studyclub_ics: [], al_evaluaciones: [], al_tareas_extra: [], al_informes: [], al_mensajes: [], al_documentos_familia: [], al_actividades: [], al_actividad_inscritos: [], al_teens_grupos: [], al_teens_alumnos: [], al_teens_notas: [], al_teens_config: [], al_business: [], al_business_pruebas: [], al_business_intentos: [], al_business_sesiones: [] });
REL.al_studyclub_sesiones = { profesora: ['ac_profesoras', 'profesora_id', 'uno'] };
for (const t of ['al_evaluaciones', 'al_tareas_extra', 'al_informes']) REL[t] = { profesora: ['ac_profesoras', 'profesora_id', 'uno'] };
let session = { user: { id: ADMIN.id, email: ADMIN.email }, access_token: 'x' };
const listeners = [];
let nextId = 1;
window.__mock = { db, calls: [] };
if (typeof window.__SEED === 'function') window.__SEED(); // datos de partida que pone cada prueba (antes de que la app lea nada)

class Q {
  constructor(t) { this.t = t; this.f = []; this.orders = []; this.op = 'select'; }
  select(cols, opts) { this.cols = cols || '*'; this.ret = true; if (opts?.count) this.cnt = true; return this; }
  eq(c, v) { this.f.push((r) => r[c] === v); return this; }
  is(c, v) { this.f.push((r) => (r[c] ?? null) === v); return this; }
  neq(c, v) { this.f.push((r) => r[c] !== v); return this; }
  gte(c, v) { this.f.push((r) => r[c] != null && r[c] >= v); return this; }
  lte(c, v) { this.f.push((r) => r[c] != null && r[c] <= v); return this; }
  or(txt) { // «col.is.null», «col.eq.valor» y «col.ilike.%texto%»
    const ps = String(txt).split(',').map((x) => { const [c, op, ...v] = x.split('.'); return [c, op, v.join('.')]; });
    const like = (val, pat) => String(val ?? '').toLowerCase().includes(String(pat).replace(/%/g, '').toLowerCase());
    this.f.push((r) => ps.some(([c, op, v]) => (op === 'is' ? (r[c] ?? null) === null : op === 'ilike' ? like(r[c], v) : r[c] === v)));
    return this;
  }
  in(c, vs) { this.f.push((r) => vs.includes(r[c])); return this; }
  order(c, o = {}) { this.orders.push([c, o.ascending !== false]); return this; }
  limit(n) { this.rng = [0, n - 1]; return this; }
  range(a, b) { this.rng = [a, b]; return this; }
  maybeSingle() { this.single_ = 'maybe'; return this; }
  single() { this.single_ = 'one'; return this; }
  insert(o) { this.op = 'insert'; this.payload = o; return this; }
  update(o) { this.op = 'update'; this.payload = o; return this; }
  upsert(o, opts = {}) { this.op = 'upsert'; this.payload = o; this.up = opts; return this; }
  delete() { this.op = 'delete'; return this; }
  then(res, rej) { return Promise.resolve().then(() => this.exec()).then(res, rej); }
  embed(r) {
    const out = { ...r };
    for (const [, alias, tabla, cols] of (this.cols || '').matchAll(/(\w+):(\w+)\(([^)]*)\)/g)) {
      const rel = REL[this.t]?.[alias]; if (!rel) continue;
      const [dest, col, tipo] = rel;
      if (tipo === 'uno') { const o = db[dest].find((x) => x.id === r[col]); out[alias] = o ? { ...o } : null; }
      else out[alias] = db[dest].filter((x) => x[col] === r.id).map((x) => ({ ...x }));
    }
    return out;
  }
  aplicarDefaults(p) {
    const r = { id: 'id-' + (nextId++), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: ADMIN.id, ...(DEFAULTS[this.t] || {}), ...p };
    if (this.t === 'ac_alumnos') r.nombre_completo = `${r.nombre} ${r.apellidos}`.trim();
    return r;
  }
  exec() {
    window.__mock.calls.push({ t: this.t, op: this.op });
    if (!db[this.t]) db[this.t] = []; // tablas de Facturación que esta prueba no usa
    const match = (r) => this.f.every((fn) => fn(r));
    if (this.op === 'insert') {
      const rows = [].concat(this.payload).map((p) => this.aplicarDefaults(p));
      for (const r of rows) {
        if (this.t === 'ac_alumnos' && r.num && db.ac_alumnos.some((x) => x.num === r.num)) return { data: null, error: { message: 'duplicate key value violates unique constraint "ac_alumnos_num_uq"' } };
        if (this.t === 'ac_cuotas' && db.ac_cuotas.some((x) => ['alumno_id', 'curso_id', 'concepto', 'mes'].every((k) => x[k] === r[k]))) return { data: null, error: { message: 'duplicate key value violates unique constraint' } };
      }
      if (this.t === 'ac_merch_movimientos') { // como el trigger de la base de datos: mueve las unidades del artículo
        for (const r of rows) { const it = db.ac_biblioteca_items.find((x) => x.id === r.item_id); const d = ['entrada', 'ajuste'].includes(r.tipo) ? r.cantidad : -r.cantidad;
          if (!it || it.ejemplares + d < 0) return { data: null, error: { message: 'No hay unidades suficientes en el stock para este movimiento' } }; it.ejemplares += d; }
      }
      db[this.t].push(...rows);
      return { data: this.single_ ? rows[0] : rows, error: null };
    }
    if (this.op === 'upsert') {
      const cols = (this.up.onConflict || 'id').split(',').map((c) => c.trim()); const out = [];
      for (const p of [].concat(this.payload)) {
        const nnd = cols.includes('centro_id'); // índices «nulls not distinct» (calendario por centro, 0188): null = null
        const ex = db[this.t].find((x) => cols.every((c) => (nnd && c === 'centro_id' ? (x[c] ?? null) === (p[c] ?? null) : x[c] !== undefined && x[c] !== null && x[c] === p[c])));
        if (ex) { if (!this.up.ignoreDuplicates) { Object.assign(ex, p); if (this.t === 'ac_alumnos') ex.nombre_completo = `${ex.nombre} ${ex.apellidos}`.trim(); out.push(ex); } continue; }
        const r = this.aplicarDefaults(p); db[this.t].push(r); out.push(r);
      }
      return { data: this.single_ ? out[0] || null : out.map((r) => ({ ...r })), error: null };
    }
    if (this.op === 'update') {
      const t = db[this.t].filter(match);
      t.forEach((r) => { Object.assign(r, this.payload, { updated_at: new Date().toISOString() }); if (this.t === 'ac_alumnos') r.nombre_completo = `${r.nombre} ${r.apellidos}`.trim(); });
      return { data: this.single_ ? t[0] || null : t, error: this.single_ === 'one' && !t.length ? { message: 'no rows' } : null };
    }
    if (this.op === 'delete') {
      if (this.t === 'ac_merch_movimientos') for (const r of db[this.t].filter(match)) { const it = db.ac_biblioteca_items.find((x) => x.id === r.item_id); if (it) it.ejemplares -= ['entrada', 'ajuste'].includes(r.tipo) ? r.cantidad : -r.cantidad; }
      db[this.t] = db[this.t].filter((r) => !match(r)); return { data: null, error: null }; }
    let out = db[this.t].filter(match);
    for (const [c, asc] of [...this.orders].reverse()) out = [...out].sort((a, b) => { const x = a[c] ?? '', y = b[c] ?? ''; return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1); });
    const total = out.length;
    const [a, b] = this.rng || [0, 999]; out = out.slice(a, b + 1).map((r) => this.embed(r));
    if (this.single_) return { data: out[0] || null, error: null };
    return this.cnt ? { data: out, count: total, error: null } : { data: out, error: null };
  }
}
export function createClient() {
  return {
    from: (t) => new Q(t),
    storage: { from: (bk) => ({ async upload(ruta) { (window.__mock.uploads = window.__mock.uploads || []).push(ruta); return { data: {}, error: null }; }, async remove() { return { data: [], error: null }; }, async download(ruta) { return { data: new Blob(['%PDF-1.4 prueba ' + ruta], { type: 'application/pdf' }), error: null }; }, getPublicUrl: (r) => ({ data: { publicUrl: bk === 'formularios' ? 'https://img.test/' + r : 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' } }), async createSignedUrl() { return { data: { signedUrl: 'about:blank' }, error: null }; } }) },
    functions: {
      async invoke(fn, { body } = {}) {
        window.__mock.calls.push({ fn, body });
        const ps = db.profiles;
        if (fn === 'onedrive-organizar' && body?.accion === 'carpeta_alumno') { (window.__carpetasAlumno = window.__carpetasAlumno || []).push(body); return { data: { id: 'x', nombre: `carpeta ${body.id}`, nueva: true }, error: null }; }
        if (fn === 'onedrive-nominas' && body?.accion === 'docs_listar') return { data: { personas: window.__carpetasTr || [] }, error: null };
        if (fn === 'onedrive') {
          if (body?.accion === 'estado') return { data: { conectado: true, cuenta: 'prueba@example.com', carpeta: 'MEH Web' }, error: null };
          // «🔄 Refrescar carpeta»: archivos de una carpeta enlazada por su enlace (window.__carpetas[clave])
          if (body?.accion === 'carpeta_url_listar') return { data: { carpeta: 'MEH/1. Gestion Academica/x', archivos: (window.__carpetas || {})[body.clave] || [] }, error: null };
          // Programaciones: árbol de prueba (carpeta '' = raíz)
          const PT = window.__PROG || (window.__PROG = {
            '': [{ id: 'c-kids', nombre: 'KIDS', carpeta: true, hijos: 2 }, { id: 'c-babies', nombre: 'BABIES', carpeta: true, hijos: 0 }, { id: 'c-songs', nombre: 'SONGS MEH', carpeta: true, hijos: 1 }],
            'c-kids': [{ id: 'c-2627', nombre: '26-27', carpeta: true, hijos: 1 }, { id: 'f-rut', nombre: 'Rutinas Kids.pdf', carpeta: false, tamano: 2048000, modificado: '2026-10-01T10:00:00Z' }],
            'c-2627': [{ id: 'f-l1', nombre: 'L1 Unit 1.pptx', carpeta: false, tamano: 5242880, modificado: '2026-11-02T10:00:00Z' }],
            'c-babies': [], 'c-songs': [{ id: 'f-song', nombre: 'Hello song.mp3', carpeta: false, tamano: 3145728, modificado: '2026-09-15T10:00:00Z' }],
          });
          const padres = { 'c-kids': [], 'c-babies': [], 'c-songs': [], 'c-2627': [{ id: 'c-kids', nombre: 'KIDS' }] };
          if (body?.accion === 'prog_listar') return { data: { carpeta: body.carpeta, items: PT[body.carpeta || ''] || [] }, error: null };
          if (body?.accion === 'prog_buscar') { const q = String(body.q).toLowerCase(); const out = []; for (const [k, v] of Object.entries(PT)) for (const x of v) if (x.nombre.toLowerCase().includes(q)) out.push({ ...x, en: k === '' ? '' : k === 'c-2627' ? 'KIDS/26-27' : (PT[''].find((c) => c.id === k) || {}).nombre }); return { data: { items: out }, error: null }; }
          if (body?.accion === 'prog_ruta') { const n = Object.values(PT).flat().find((x) => x.id === body.carpeta); return { data: { migas: [...(padres[body.carpeta] || []), { id: body.carpeta, nombre: n?.nombre || '?' }] }, error: null }; }
          const todosProg = () => Object.values(PT).flat();
          if (body?.accion === 'prog_enlace' && Array.isArray(body.items)) return { data: { items: body.items.map((id) => ({ id, nombre: (todosProg().find((x) => x.id === id) || {}).nombre, url: '' })) }, error: null };
          if (body?.accion === 'prog_vista') { const n = (todosProg().find((x) => x.id === body.item) || {}).nombre || ''; (window.__mock.progVistas = window.__mock.progVistas || []).push(body.item); return { data: { nombre: n, url: '', embed: /\.(pptx?|docx?|xlsx?)$/i.test(n) ? 'about:blank#office' : null, miniatura: null }, error: null }; }
          if (body?.accion === 'prog_bytes') return { data: { nombre: 'x', base64: (window.__progB64 || {})[body.item] || btoa('contenido ' + body.item) }, error: null };
          if (body?.accion === 'prog_arbol') { const out = []; const nom = (todosProg().find((x) => x.id === body.carpeta) || {}).nombre || 'Programaciones'; const rec = (k, c) => (PT[k] || []).forEach((x) => (x.carpeta ? rec(x.id, c + x.nombre + '/') : out.push({ id: x.id, ruta: c + x.nombre, tamano: x.tamano || 0 }))); rec(body.carpeta, nom + '/'); return { data: { nombre: nom, archivos: out, incompleto: false }, error: null }; }
          if (body?.accion === 'prog_enlace') { (window.__mock.progDescargas = window.__mock.progDescargas || []).push(body.item); return { data: { url: 'about:blank#prog', nombre: 'x' }, error: null }; }
          if (body?.accion === 'prog_carpeta') { const k = body.carpeta || ''; PT[k] = PT[k] || []; const id = 'c-n' + Date.now(); PT[k].push({ id, nombre: body.nombre, carpeta: true, hijos: 0 }); PT[id] = []; return { data: { id, nombre: body.nombre }, error: null }; }
          if (typeof FormData !== 'undefined' && body instanceof FormData && body.get('accion') === 'prog_subir') { const k = body.get('carpeta') || ''; const f = body.get('file'); PT[k] = PT[k] || []; const id = 'f-n' + Date.now(); PT[k].push({ id, nombre: f.name, carpeta: false, tamano: f.size, modificado: new Date().toISOString() }); (db.ac_prog_subidas = db.ac_prog_subidas || []).push({ id: 's' + id, od_id: id, nombre: f.name, carpeta: k, carpeta_od: k, tamano: f.size, subido_por: (db.profiles[0] || {}).id, created_at: new Date().toISOString() }); return { data: { id, nombre: f.name }, error: null }; }
          // carpetas enlazadas (od_enlaces): árbol de carpetas de prueba
          const OT = { root: { id: 'root', nombre: 'OneDrive', ruta: '', padre: null, hijas: ['meh'] }, meh: { id: 'meh', nombre: 'MEH', ruta: 'MEH', padre: 'root', hijas: ['ga', 'ge'] },
            ga: { id: 'ga', nombre: '1. Gestion Academica', ruta: 'MEH/1. Gestion Academica', padre: 'meh', hijas: ['mc'] }, ge: { id: 'ge', nombre: '0. Gestoria', ruta: 'MEH/0. Gestoria', padre: 'meh', hijas: [] },
            mc: { id: 'mc', nombre: '0. MEH Montcada', ruta: 'MEH/1. Gestion Academica/0. MEH Montcada', padre: 'ga', hijas: ['fi'] }, fi: { id: 'fi', nombre: 'Fichas de inscripcion', ruta: 'MEH/1. Gestion Academica/0. MEH Montcada/Fichas de inscripcion', padre: 'mc', hijas: [] } };
          if (body?.accion === 'carpetas_hijas') { const c = body.item ? OT[body.item] : Object.values(OT).find((x) => x.ruta === (body.ruta || '')); if (!c) return { data: null, error: { message: 'no', context: { json: async () => ({ error: 'No se encuentra' }) } } };
            return { data: { carpeta: { id: c.id, nombre: c.nombre, ruta: c.ruta, padre: c.padre }, hijas: c.hijas.map((k) => ({ id: k, nombre: OT[k].nombre, hijos: OT[k].hijas.length })) }, error: null }; }
          if (body?.accion === 'enlace_poner') { const e = db.od_enlaces.find((x) => x.clave === body.clave); Object.assign(e, { item_id: body.item, ruta: OT[body.item].ruta, estado: 'ok' }); return { data: { ...e }, error: null }; }
          if (body?.accion === 'enlaces_estado') return { data: { enlaces: db.od_enlaces.map((e) => (e.item_id && !OT[e.item_id] ? { ...e, estado: 'no_encontrada' } : e)) }, error: null };
          if (body?.accion === 'fichas_listar') { (window.__mock.fichasPedidas = window.__mock.fichasPedidas || []).push(body.centro || body.carpeta); return { data: { carpetas: window.__FICHAS || [] }, error: null }; }
          if (body?.accion === 'enlace') return { data: { url: 'about:blank#od', nombre: 'ficha.pdf' }, error: null };
          if (typeof FormData !== 'undefined' && body instanceof FormData && body.get('accion') === 'subir') { window.__mock.odSubidas = (window.__mock.odSubidas || []).concat([body.get('carpeta')]); return { data: { id: 'od-sub-' + Date.now(), nombre: 'x.pdf' }, error: null }; }
          return { data: {}, error: null };
        }
        if (fn === 'avisos-email') return { data: body?.accion === 'probar' ? { ok: false, detalle: 'Sin clave de Resend: no se ha enviado (falta configurarla).' } : { asunto: 'My English House · Tu resumen', html: '<p>Formaciones y eventos</p>', vacio: false, clave_configurada: false }, error: null };
        if (fn === 'escanear-ficha') {
          if (window.__SIN_CLAVE) return { data: { error: 'sin_clave' }, error: null };
          return { data: { datos: { alumno: { apellidos: 'Pérez Gil', nombre: 'Lucía', fecha_nacimiento: '2016-03-04', colegio: 'Escola Prova', alergias: 'Frutos secos', autoriza_rrss: true, modalidad: 'Kids' }, responsable: { apellidos: 'Pérez', nombre: 'Marta', email: 'marta@test.es', telefono: '600 111 222', dni: '11111111H', iban: 'ES11 2222 3333 4444 5555 6666' }, dudas: ['teléfono dudoso'] } }, error: null };
        }
        if (body?.accion === 'crear') {
          if (body.email && ps.some((x) => x.email === body.email)) return { data: { error: 'Ya existe un usuario con ese email' }, error: null };
          const perfil = { id: 'u-' + (ps.length + 1), email: body.email || null, nombre: body.nombre, rol: body.rol, centro_id: body.centro_id || null, activo: true, debe_cambiar_password: !!body.email, created_at: hoy };
          ps.push(perfil); return { data: { perfil }, error: null };
        }
        if (body?.accion === 'email') {
          const p = ps.find((x) => x.id === body.user_id);
          if (ps.some((x) => x.id !== p.id && x.email === body.email)) return { data: { error: 'Ya existe un usuario con ese email' }, error: null };
          const nuevo = !p.email; p.email = body.email; if (nuevo) p.debe_cambiar_password = true;
          return { data: { perfil: p, acceso_nuevo: nuevo }, error: null };
        }
        if (body?.accion === 'bloquear') { const p = ps.find((x) => x.id === body.user_id); p.activo = !body.bloquear; return { data: { perfil: p }, error: null }; }
        if (body?.accion === 'borrar') { db.profiles = ps.filter((x) => x.id !== body.user_id); return { data: { ok: true }, error: null }; }
        return { data: {}, error: null };
      },
    },
    async rpc(fn, args) {
      window.__mock.calls.push({ rpc: fn, args });
      // Gastos ↔ formularios (0202): el servidor aplica la privacidad; aquí se imita (window.__mock.propietario, por defecto sí)
      const esProp = () => window.__mock.propietario !== false;
      const esNom = (t) => /^n[oó]mina/i.test(String(t || ''));
      if (fn === 'es_propietario') return { data: esProp(), error: null };
      if (fn === 'ac_wp_sincronizar') return { data: 0, error: null }; // la sincronización real la hace la base de datos
      if (fn === 'form_buscar_gastos') {
        const t = String(args.p_texto || '').toLowerCase(), imp = args.p_importe;
        const tx = (g) => !t || [g.empresa, g.concepto, g.factura_nr].some((v) => String(v || '').toLowerCase().includes(t));
        const l = (db.gastos || []).filter((g) => esProp() ? (tx(g) && (imp == null || Math.abs(Number(g.cantidad) - imp) < 0.005)) : (imp != null && imp !== 0 && Math.abs(Number(g.cantidad) - imp) < 0.005 && (!esNom(g.tipo) || /^efectivo/i.test(g.metodo_pago || '')) && tx(g)));
        return { data: (esProp() && !t && imp == null) ? [] : l.slice(0, 15), error: null };
      }
      if (fn === 'form_gastos_enlazados_seguro') {
        const out = (db.ac_formulario_gastos || []).filter((x) => x.formulario_id === args.p_formulario && x.gasto_id).map((x) => {
          const g = (db.gastos || []).find((y) => y.id === x.gasto_id); if (!g) return null;
          const vis = esProp() || !esNom(g.tipo) || x.creado_por_propietario;
          return vis ? { linea_id: x.id, gasto_id: g.id, visible: true, empresa: g.empresa, concepto: g.concepto, cantidad: g.cantidad, fecha_factura: g.fecha_factura, factura_nr: g.factura_nr, link_factura: g.link_factura } : { linea_id: x.id, gasto_id: g.id, visible: false };
        }).filter(Boolean);
        return { data: out, error: null };
      }
      if (fn === 'ac_cambiar_iban') {
        const al = db.ac_alumnos.find((x) => x.id === args.p_alumno); if (!al) return { data: null, error: null };
        const T = (t) => (db[t] = db[t] || []);
        const viejo = al.responsable_id ? (T('ac_responsables_priv').find((x) => x.responsable_id === al.responsable_id) || {}).iban : null;
        if (al.responsable_id) { const f = T('ac_responsables_priv').find((x) => x.responsable_id === al.responsable_id); if (f) f.iban = args.p_iban; else T('ac_responsables_priv').push({ responsable_id: al.responsable_id, iban: args.p_iban }); }
        for (const d of T('ac_domiciliaciones')) {
          const dueno = db.ac_alumnos.find((x) => x.id === d.alumno_id); if (!dueno) continue;
          const p = T('ac_domiciliaciones_priv').find((x) => x.domiciliacion_id === d.id);
          if (d.alumno_id === al.id || (al.responsable_id && dueno.responsable_id === al.responsable_id && (!p || !p.iban || p.iban === viejo))) { if (p) p.iban = args.p_iban; else T('ac_domiciliaciones_priv').push({ domiciliacion_id: d.id, iban: args.p_iban }); }
        }
        return { data: null, error: null };
      }
      if (fn === 'ac_generar_cuotas') {
        let n = 0;
        for (const i of db.ac_inscripciones.filter((x) => x.curso_id === args.p_curso && x.activa && Number(x.cuota_mensual) > 0)) {
          const al = db.ac_alumnos.find((a) => a.id === i.alumno_id); if (!al || al.estado !== 'inscrito') continue;
          if (db.ac_cuotas.some((c) => c.alumno_id === i.alumno_id && c.curso_id === i.curso_id && c.concepto === 'mensualidad' && c.mes === args.p_mes)) continue;
          db.ac_cuotas.push({ id: 'id-' + (nextId++), alumno_id: i.alumno_id, curso_id: i.curso_id, concepto: 'mensualidad', mes: args.p_mes, importe: i.cuota_mensual, estado: 'pendiente', metodo_pago: al.metodo_pago, created_at: new Date().toISOString() }); n++;
        }
        return { data: n, error: null };
      }
      if (fn === 'studyclub_generar') return { data: 0, error: null };
      if (fn === 'evento_aprendizajes') { const ev = db.ac_calendario_eventos.find((x) => x.id === args.p_id); if (ev) ev.aprendizajes = String(args.p_texto || '').trim() || null; return { data: null, error: null }; }
      // Teachers: horario de Academia de una persona y fichaje (misma regla que la base de datos, versión sencilla)
      if (fn === 'tr_horario_de') {
        const profs = db.ac_profesoras.filter((p) => p.profile_id === args.p_profile).map((p) => p.id);
        const ses = db.ac_sesiones.map((s) => ({ s, g: db.ac_grupos.find((g) => g.id === s.grupo_id) })).filter(({ s, g }) => g && g.activo !== false && profs.includes(s.profesora_id || g.profesora_id))
          .map(({ s, g }) => ({ dia: s.dia, hora_inicio: s.hora_inicio, hora_fin: s.hora_fin, tipo: 'clase', concepto: g.nombre, fuera: !!g.colegio }));
        const bl = db.ac_profesora_bloqueos.filter((b) => profs.includes(b.profesora_id) && b.tipo !== 'no_disponible').map((b) => ({ dia: b.dia, hora_inicio: b.hora_inicio, hora_fin: b.hora_fin, tipo: b.tipo, concepto: b.nota || b.tipo, fuera: false }));
        const fijo = (db.tr_pago || []).find((x) => x.profile_id === args.p_profile)?.horario_fijo;
        if (fijo) return { data: [...(db.tr_horario || []).filter((x) => x.profile_id === args.p_profile).map((x) => ({ dia: x.dia, hora_inicio: x.hora_inicio, hora_fin: x.hora_fin, tipo: 'jornada', concepto: x.concepto || 'Jornada', fuera: false })), ...bl.filter((b) => b.tipo === 'uno_a_uno')], error: null };
        return { data: [...ses, ...bl], error: null };
      }
      // Teachers: iniciar / parar el fichaje con hora exacta (las horas enteras del horario que cubre se copian a tr_fichajes)
      if (fn === 'tr_jornada_iniciar') {
        const yo = session?.user?.id; db.tr_jornadas = db.tr_jornadas || [];
        if (db.tr_jornadas.some((j) => j.profile_id === yo && !j.fin)) return { data: null, error: { message: 'Ya tienes un fichaje iniciado. Páralo antes de iniciar otro.' } };
        const ahora = window.__mock.ahora ? new Date(window.__mock.ahora) : new Date(); const p = (n) => String(n).padStart(2, '0');
        const j = { id: 'id-' + (nextId++), profile_id: yo, fecha: `${ahora.getFullYear()}-${p(ahora.getMonth() + 1)}-${p(ahora.getDate())}`, inicio: ahora.toISOString(), fin: null, nota: null, created_at: ahora.toISOString() };
        db.tr_jornadas.push(j); return { data: j, error: null };
      }
      if (fn === 'tr_jornada_parar') {
        const yo = session?.user?.id; const j = (db.tr_jornadas || []).find((x) => x.profile_id === yo && !x.fin);
        if (!j) return { data: null, error: { message: 'No hay ningún fichaje iniciado.' } };
        j.fin = window.__mock.fin ? new Date(window.__mock.fin).toISOString() : new Date(Date.now() + 1000).toISOString();
        return { data: j, error: null };
      }
      if (fn === 'tr_jornada_corregir') { const j = (db.tr_jornadas || []).find((x) => x.id === args.p_id); if (!j) return { data: null, error: { message: 'No existe esa jornada.' } }; j.inicio = args.p_inicio; j.fin = args.p_fin; return { data: 0, error: null }; }
      if (fn === 'tr_fichar_horario') {
        const yo = session?.user?.id; const d = new Date(args.p_fecha + 'T12:00:00Z').getUTCDay() || 7;
        const profs = db.ac_profesoras.filter((p) => p.profile_id === yo).map((p) => p.id);
        const m = (t) => { const [a, b] = t.slice(0, 5).split(':').map(Number); return Math.round((a * 60 + b) / 30) * 30; };
        const l = [...db.ac_sesiones.filter((s) => s.dia === d && profs.includes(s.profesora_id || db.ac_grupos.find((g) => g.id === s.grupo_id)?.profesora_id)), ...db.ac_profesora_bloqueos.filter((b) => b.dia === d && profs.includes(b.profesora_id) && !['no_disponible', 'uno_a_uno'].includes(b.tipo))]
          .map((x) => [m(x.hora_inicio), m(x.hora_fin)]).sort((a, b) => a[0] - b[0]);
        if (!l.length) return { data: null, error: { message: 'Ese día no tienes nada en tu horario.' } };
        const tr = []; for (const [a, b] of l) { const u = tr[tr.length - 1]; if (u && a <= u[1]) u[1] = Math.max(u[1], b); else tr.push([a, b]); }
        const hh = (n) => `${String(n / 60).padStart(2, '0')}:00:00`; const out = []; let ult = 0;
        for (const [a, b] of tr) { let i = Math.floor(a / 60) * 60; const f = i + Math.ceil((b - a) / 60) * 60; i = Math.max(i, ult); if (f <= i) continue; ult = f;
          const row = { id: 'id-' + (nextId++), profile_id: yo, fecha: args.p_fecha, hora_inicio: hh(i), hora_fin: hh(f), tipo: 'horario', motivo: null, created_at: new Date().toISOString() };
          if (args.p_solo_ver) out.push(row); else if (!db.tr_fichajes.some((x) => x.profile_id === yo && x.fecha === row.fecha && x.tipo === 'horario' && x.hora_inicio === row.hora_inicio)) { db.tr_fichajes.push(row); out.push(row); } }
        return { data: out, error: null };
      }
      if (fn === 'tr_fichar_extra') {
        if (!String(args.p_motivo || '').trim()) return { data: null, error: { message: 'Escribe el motivo.' } };
        const row = { id: 'id-' + (nextId++), profile_id: session?.user?.id, fecha: args.p_fecha, hora_inicio: args.p_ini + ':00', hora_fin: args.p_fin + ':00', tipo: args.p_tipo, motivo: args.p_motivo, created_at: new Date().toISOString() };
        db.tr_fichajes.push(row); return { data: row, error: null };
      }
      if (fn === 'ac_eliminar_alumno') {
        const al = db.ac_alumnos.find((x) => x.id === args.p_alumno); if (!al) return { data: null, error: { message: 'Ese alumno no existe.' } };
        const r = { alumno: `${al.nombre} ${al.apellidos || ''}`.trim(), matriculas: db.ac_inscripciones.filter((i) => i.alumno_id === al.id).length, grupos: 0, cuotas: db.ac_cuotas.filter((c) => c.alumno_id === al.id).length, cuotas_pagadas: 0, bajas: 0, domiciliaciones: 0, tutorias: 0, remesas_enviadas: 0 };
        if (!args.p_ver) { db.ac_alumnos.splice(db.ac_alumnos.indexOf(al), 1); for (const t of ['ac_inscripciones', 'ac_cuotas', 'ac_alumno_grupo']) db[t] = db[t].filter((x) => x.alumno_id !== al.id); }
        return { data: r, error: null };
      }
      if (fn === 'ac_matriculas_curso') return { data: db.ac_inscripciones.filter((i) => i.curso_id === args.p_curso).map((i) => ({ alumno_id: i.alumno_id })), error: null };
      if (fn === 'ac_bajas_fechas') return { data: db.ac_bajas.map((b) => ({ alumno_id: b.alumno_id, fecha_baja: b.fecha_baja })), error: null };
      if (fn === 'equipo_tareas') return { data: db.profiles.map((x) => ({ id: x.id, nombre: x.nombre, email: x.email, rol: x.rol, siglas: x.siglas, centro_id: x.centro_id || null })), error: null };
      return { data: null, error: { message: 'función desconocida' } };
    },
    auth: {
      async getUser() { return { data: { user: session ? session.user : null }, error: null }; },
      async getSession() { return { data: { session }, error: null }; },
      onAuthStateChange(cb) { listeners.push(cb); setTimeout(() => cb('INITIAL_SESSION', session)); return { data: { subscription: { unsubscribe() {} } } }; },
      async signOut() { session = null; return { error: null }; }, async signInWithPassword() { return { data: { session }, error: null }; }, async resetPasswordForEmail() { return { data: {}, error: null }; }, async updateUser() { return { data: {}, error: null }; },
    },
  };
}
