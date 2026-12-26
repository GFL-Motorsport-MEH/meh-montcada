// Sustituto de @supabase/supabase-js para pruebas locales (sin red).
// Implementa solo lo que usa la app. Los usuarios salen de fixtures.json
// (profiles) y todos tienen la contraseña "secreto123".
const fx = await (await fetch('/__fixtures.json')).json();
const db = { ...fx };
db.movimiento_gastos ||= [];   // enlaces movimiento <-> gasto (conciliación)
const USERS = Object.fromEntries(fx.profiles.map((p) => [p.email, p.id]));
const PAGE_MAX = 1000;
let session = JSON.parse(sessionStorage.getItem('mock.session') || 'null');
const listeners = [];
const emit = (ev) => listeners.forEach((cb) => cb(ev, session));
let nextId = 1;
window.__mock = { db, calls: [] };
window.__claveFact = (r) => [r.id_crm ?? '', r.num_recibo ?? '', r.num_factura ?? '', r.descripcion ?? '', r.importe == null || r.importe === '' ? '' : Number(r.importe).toFixed(2)].join('|');

class Q {
  constructor(table) { this.t = table; this.filters = []; this.orders = []; this.op = 'select'; }
  select(cols, opts) { if (this.op === 'select') this.op = 'select'; this.ret = true; this.countOpt = opts && opts.count; this.head = opts && opts.head; return this; }
  eq(c, v) { this.filters.push([c, v]); return this; }
  in(c, vs) { this.filters.push([c, { in: vs }]); return this; }
  gte(c, v) { this.filters.push([c, { gte: v }]); return this; }
  lte(c, v) { this.filters.push([c, { lte: v }]); return this; }
  limit(n) { this.lim = n; return this; }
  order(c, o = {}) { this.orders.push([c, o.ascending !== false]); return this; }
  range(a, b) { this.rng = [a, b]; return this; }
  maybeSingle() { this.single_ = 'maybe'; return this; }
  single() { this.single_ = 'one'; return this; }
  insert(obj) { this.op = 'insert'; this.payload = obj; return this; }
  update(obj) { this.op = 'update'; this.payload = obj; return this; }
  upsert(obj, opts = {}) { this.op = 'upsert'; this.payload = obj; this.upOpts = opts; return this; }
  delete(opts) { this.op = 'delete'; this.countOpt = opts && opts.count; return this; }
  then(res, rej) { return Promise.resolve().then(() => this.exec()).then(res, rej); }
  exec() {
    window.__mock.calls.push({ t: this.t, op: this.op, filters: this.filters });
    if (!session) return { data: null, error: { message: 'permission denied' } };
    const yo = db.profiles.find((p) => p.id === session.user.id);
    const habil = yo && yo.activo;
    const escaner = habil && yo.rol === 'escaner';
    const activo = habil && !escaner; // ve todo
    const editor = activo && ['admin', 'empleado'].includes(yo.rol);
    const admin = activo && yo.rol === 'admin';
    let rows = db[this.t] ||= [];
    const match = (r) => this.filters.every(([c, v]) => (v && v.in ? v.in.includes(r[c]) : v && v.gte !== undefined ? (r[c] ?? '') >= v.gte : v && v.lte !== undefined ? (r[c] ?? '') <= v.lte : r[c] === v));
    const MAESTRAS = ['cursos', 'categorias', 'subcategorias', 'centros', 'listas'];
    if (escaner && MAESTRAS.includes(this.t)) { /* las ve */ }
    else if (escaner && this.t === 'gastos') rows = rows.filter((r) => r.created_by === yo.id && r.revisado === false);
    else if (this.t !== 'profiles' && !activo) rows = [];
    if (this.t === 'auditoria' && !admin) rows = [];
    if (this.t === 'profiles' && !admin) rows = rows.filter((r) => r.id === session.user.id);
    if (this.op === 'insert') {
      const okEscaner = escaner && this.t === 'gastos';
      if (!editor && !okEscaner) return { data: null, error: { message: 'new row violates row-level security policy' } };
      const rows = [].concat(this.payload).map((p) => {
        const r = { id: 'nuevo-' + (nextId++), updated_at: new Date().toISOString(), ...(this.t === 'gastos' ? { revisado: true, created_by: yo.id } : {}), ...p };
        if (okEscaner) Object.assign(r, { revisado: false, check_banca: false, fiscontal: 'False', created_by: yo.id });
        return r;
      });
      db[this.t].push(...rows);
      return { data: this.single_ ? rows[0] : rows, error: null };
    }
    if (this.op === 'upsert') {
      if (!editor) return { data: null, error: { message: 'new row violates row-level security policy' } };
      const col = this.upOpts.onConflict;
      const clave = (r) => (this.t === 'facturacion' && col === 'clave_linea' ? window.__claveFact(r) : col.split(',').map((c) => r[c.trim()]).join('|'));
      const existentes = new Set(db[this.t].map(clave));
      const nuevos = [];
      for (const p of [].concat(this.payload)) {
        if (existentes.has(clave(p))) {
          if (!this.upOpts.ignoreDuplicates) { const r = db[this.t].find((x) => clave(x) === clave(p)); Object.assign(r, p); nuevos.push(r); }
          continue;
        }
        const row = { id: 'nuevo-' + (nextId++), ...p };
        if (this.t === 'facturacion') row.clave_linea = window.__claveFact(row);
        existentes.add(clave(row)); db[this.t].push(row); nuevos.push(row);
      }
      return { data: this.single_ ? nuevos[0] || null : nuevos, error: null };
    }
    if (this.op === 'update') {
      if (!editor && this.t !== 'profiles') return { data: null, error: { message: 'new row violates row-level security policy' } };
      const t = rows.filter(match);
      if (this.t === 'profiles' && !admin) return { data: null, error: { message: 'row-level security' } };
      t.forEach((r) => Object.assign(r, this.payload, { updated_at: new Date().toISOString() }));
      return { data: this.single_ ? t[0] || null : t, error: this.single_ === 'one' && !t.length ? { message: 'JSON object requested, multiple (or no) rows returned' } : null };
    }
    if (this.op === 'delete') {
      if (!(admin || (activo && this.t === 'plantillas_gasto'))) return { data: null, error: null, count: 0 };
      const before = db[this.t].length;
      db[this.t] = db[this.t].filter((r) => !match(r));
      return { data: null, error: null, count: before - db[this.t].length };
    }
    let out = rows.filter(match);
    for (const [c, asc] of [...this.orders].reverse()) {
      out = [...out].sort((a, b) => { const x = a[c] ?? '', y = b[c] ?? ''; return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1); });
    }
    const [a, b] = this.rng || [0, PAGE_MAX - 1];
    out = out.slice(a, Math.min(b, a + PAGE_MAX - 1) + 1);
    if (this.lim) out = out.slice(0, this.lim);
    out = out.map((r) => ({ ...r })); // copias, como el servidor real
    if (this.single_) return { data: out[0] || null, error: null };
    if (this.head) return { data: null, count: out.length, error: null };
    return { data: out, error: null, count: out.length };
  }
}

export function createClient() {
  return {
    from: (t) => new Q(t),
    storage: {
      from: (bucket) => ({
        async upload(path, file) { (window.__mock.subidas ||= []).push({ bucket, path, name: file.name, size: file.size }); (window.__mock.archivos ||= {})[`${bucket}/${path}`] = file; return { data: { path }, error: null }; },
        async download(path) { const f = (window.__mock.archivos || {})[`${bucket}/${path}`]; return f ? { data: f, error: null } : { data: new Blob([`%PDF-1.4 prueba ${path}`], { type: 'application/pdf' }), error: null }; },
        async createSignedUrl(path) { return { data: { signedUrl: `about:blank#${bucket}/${path}` }, error: null }; },
      }),
    },
    functions: {
      async invoke(nombre, { body }) {
        window.__mock.calls.push({ fn: nombre, body });
        const yo = session && db.profiles.find((p) => p.id === session.user.id);
        if (nombre === 'onedrive-nominas') {
          if (window.__mock.nominasSinOD) return { data: { error: 'OneDrive no responde (prueba)' }, error: null };
          if (body.accion === 'carpetas') return { data: { base: 'MEH/0. Gestoria/1. Trabajadores', personas: ['Ana Lopez Garcia', 'Aroa Egea Mimbrero', 'Fabiana Leal', 'Mar Franco Morales', 'Mar Moreno', 'Maria Gomez Peñafiel', 'Maria Lopez', 'Paula Alcala'].map((n) => ({ nombre: n, antigua: false })).concat([{ nombre: 'Nuria Ruiperez', antigua: true }]) }, error: null };
          if (body instanceof FormData && body.get('accion') === 'subir') { const f = body.get('file'); (window.__mock.nominasOD ||= []).push({ persona: body.get('persona'), antigua: body.get('antigua'), curso: body.get('curso'), nombre: body.get('nombre'), size: f.size }); return { data: { id: 'od-nom-' + window.__mock.nominasOD.length, nombre: body.get('nombre'), ruta: 'x', existe: false }, error: null }; }
        }
        if (nombre === 'onedrive') {
          if (body.accion === 'estado') return { data: { conectado: true, cuenta: 'prueba@example.com', carpeta: 'MEH Web' }, error: null };
          if (body.accion === 'facturas_listar') return { data: { carpetas: [{ trimestre: '2026 4T', carpeta: 'Gastos MIMAG', carpeta_id: 'cM', enviados: false, archivos: [{ id: 'od-prev', nombre: 'Previntegral_Factura P2026-15444.pdf' }, { id: 'od-dup', nombre: 'Copia dudosa.pdf' }] }] }, error: null };
          if (body.accion === 'carpetas_trimestre') return { data: { carpetas: body.trimestre === '2026 4T' ? ['Gastos MIMAG', 'Gastos MIMAG Montcada', 'Gastos MIMAG ALCANTARILLA', 'Gastos Maria', '!Enviados FISCONTAL'] : ['Gastos MIMAG', 'Gastos Maria'] }, error: null };
          if (body.accion === 'facturas_mover') return { data: { resultados: body.items.map((i) => ({ id: i.id, ok: true })) }, error: null };
        }
        if (!(yo && yo.activo && yo.rol === 'admin')) return { data: { error: 'Solo un administrador puede gestionar usuarios' }, error: null };
        if (body.accion === 'crear') {
          if (body.email && db.profiles.some((p) => p.email === body.email)) return { data: { error: 'Ya existe un usuario con ese email' }, error: null };
          const perfil = { id: 'u-' + (nextId++), email: body.email || null, nombre: body.nombre, rol: body.rol, activo: true, debe_cambiar_password: !!body.email, created_at: new Date().toISOString() };
          db.profiles.push(perfil); if (body.email) USERS[body.email] = perfil.id;
          return { data: { perfil }, error: null };
        }
        if (body.accion === 'email') {
          const p = db.profiles.find((x) => x.id === body.user_id);
          if (db.profiles.some((x) => x.id !== p.id && x.email === body.email)) return { data: { error: 'Ya existe un usuario con ese email' }, error: null };
          const nuevo = !p.email; p.email = body.email; USERS[body.email] = p.id;
          if (nuevo) p.debe_cambiar_password = true;
          return { data: { perfil: p, acceso_nuevo: nuevo }, error: null };
        }
        if (body.accion === 'bloquear') {
          const p = db.profiles.find((x) => x.id === body.user_id); p.activo = !body.bloquear;
          return { data: { perfil: p }, error: null };
        }
        if (body.accion === 'borrar') {
          db.profiles = db.profiles.filter((x) => x.id !== body.user_id);
          return { data: { ok: true }, error: null };
        }
        if (body.accion === 'password') { const p = db.profiles.find((x) => x.id === body.user_id); p.debe_cambiar_password = true; return { data: { ok: true }, error: null }; }
        return { data: { error: 'Acción desconocida' }, error: null };
      },
    },
    async rpc(fn, args) {
      window.__mock.calls.push({ rpc: fn, args });
      const yo = session && db.profiles.find((p) => p.id === session.user.id);
      const norm = (x) => (x || '').toLowerCase().trim();
      if (fn === 'perm_edita_todo') return { data: !window.__mock.sinPermisoPortal, error: null };
      if (fn === 'equipo_tareas') return { data: db.profiles.filter((p) => p.activo).map((p) => ({ id: p.id, nombre: p.nombre, centro_id: null })), error: null };
      if (fn === 'equipo_colores') return { data: [], error: null };
      if (fn === 'factcheck_facturacion') return { data: [{ periodo: '2026-10', metodo_pago: 'Tarjeta', total: 300 }, { periodo: '2026-11', metodo_pago: 'Transferencia', total: 150 }], error: null };
      if (fn === 'factcheck_banco') return { data: [{ periodo: '2026-10', centro_id: null, total: 300 }, { periodo: '2026-11', centro_id: null, total: 140 }], error: null };
      if (fn === 'factcheck_banco_metodo') return { data: [{ periodo: '2026-10', centro_id: null, metodo: 'tpv', total: 300 }], error: null };
      if (fn === 'password_cambiada') { yo.debe_cambiar_password = false; return { data: null, error: null }; }
      if (fn === 'escaner_empresas') return { data: (db.empresas || []).map((e) => ({ id: e.id, nombre_comercial: e.nombre_comercial, razon_social: e.razon_social || null, cif: e.cif || null, iban: e.iban || null })), error: null };
      if (fn === 'escaner_proveedores') {
        const m = new Map(); for (const g of db.gastos) if (g.empresa && !m.has(norm(g.empresa))) m.set(norm(g.empresa), { nombre: g.empresa.trim(), nif: g.nif || null });
        for (const g of db.gastos) { const x = m.get(norm(g.empresa)); if (x && !x.nif && g.nif) x.nif = g.nif; }
        return { data: [...m.values()], error: null };
      }
      if (fn === 'escaner_sugerencia') {
        const l = db.gastos.filter((g) => norm(g.empresa) === norm(args.p_empresa) || (args.p_nif && g.nif === args.p_nif)).sort((a, b) => (b.fecha_factura || '').localeCompare(a.fecha_factura || ''));
        return { data: l.slice(0, 1), error: null };
      }
      if (fn === 'escaner_duplicado') {
        const l = db.gastos.filter((g) => norm(g.empresa) === norm(args.p_empresa) && ((args.p_numero && norm(g.factura_nr) === norm(args.p_numero)) || (args.p_fecha && g.fecha_factura === args.p_fecha && Math.abs(Number(g.cantidad) - args.p_importe) < 0.01)));
        return { data: l.slice(0, 1), error: null };
      }
      if (!(yo && yo.activo && yo.rol === 'admin')) return { data: null, error: { message: 'Solo un administrador puede cambiar las listas' } };
      if (fn === 'auditoria_restaurar') {
        const r = (db.auditoria || []).find((x) => x.id === args.p_id);
        const fila = db[r.tabla].find((x) => String(x.id) === r.registro_id);
        if (r.accion === 'UPDATE' && fila) { Object.assign(fila, r.antes); return { data: 'Valores anteriores repuestos', error: null }; }
        if (r.accion === 'DELETE') { db[r.tabla].push({ ...r.antes }); return { data: 'Registro recuperado', error: null }; }
        return { data: 'Nada que restaurar', error: null };
      }
      if (fn === 'renombrar_valor_lista') {
        const { p_lista: l, p_anterior: a, p_nuevo: n } = args;
        let c = 0;
        db.gastos.forEach((g) => { if (g[l] === a) { g[l] = n; c++; } });
        const existe = db.listas.some((x) => x.lista === l && x.valor.toLowerCase() === n.toLowerCase() && x.valor.toLowerCase() !== a.toLowerCase());
        if (existe) db.listas = db.listas.filter((x) => !(x.lista === l && x.valor === a));
        else db.listas.forEach((x) => { if (x.lista === l && x.valor === a) x.valor = n; });
        return { data: c, error: null };
      }
      return { data: null, error: { message: 'función desconocida' } };
    },
    auth: {
      async getUser() { return { data: { user: session ? session.user : null }, error: null }; },
      async getSession() { return { data: { session }, error: null }; },
      onAuthStateChange(cb) { listeners.push(cb); setTimeout(() => cb('INITIAL_SESSION', session)); return { data: { subscription: { unsubscribe() {} } } }; },
      async signInWithPassword({ email, password }) {
        await new Promise((r) => setTimeout(r, 120));
        if (!USERS[email] || password !== 'secreto123') return { data: {}, error: { message: 'Invalid login credentials' } };
        session = { user: { id: USERS[email], email }, access_token: 'x' };
        sessionStorage.setItem('mock.session', JSON.stringify(session));
        emit('SIGNED_IN');
        return { data: { session }, error: null };
      },
      async signOut() { session = null; sessionStorage.removeItem('mock.session'); emit('SIGNED_OUT'); return { error: null }; },
      async resetPasswordForEmail() { return { data: {}, error: null }; },
      async updateUser() { return { data: {}, error: null }; },
    },
  };
}
