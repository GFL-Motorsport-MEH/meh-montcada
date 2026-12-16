// TEMPORAL (16-dic-2026): importa las respuestas de los Excel de Google de cada formulario como una EDICIÓN de su plantilla.
// Recibe { token, plantilla, slug, anio, activo, cab, filas, grupos? } desde el navegador (con la sesión de Google de la academia),
// crea/actualiza el formulario (copia de la plantilla, centro principal) y sustituye sus respuestas de origen Google.
// Protegida con un código de un solo uso; se sustituye por una versión que responde 410 al terminar.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const TOKEN = '176ca753-fb78-4845-becd-2618959ab898';
type Campo = { id: string; tipo: string; etiqueta: string; opciones?: string[]; google?: string[] };
const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const sinPunt = (s: unknown) => norm(s).replace(/[:¿?¡!'’.]+/g, '').trim();
const dinero = (s: string) => { const t = s.replace(/[€\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); const n = Number(t); return Number.isFinite(n) && t !== '' ? n : null; };
const si = (s: string) => /^(si|sí|true|x|pagado|ok|yes)$/i.test(s.trim());
// fecha y hora de Madrid -> ISO (horario de verano: último domingo de marzo a último domingo de octubre)
function isoMadrid(s: string): string | null {
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/); if (!m) return null;
  const [d, mo, y, h, mi, se] = [+m[1], +m[2], +m[3], +(m[4] || 12), +(m[5] || 0), +(m[6] || 0)];
  const ultDom = (mes: number) => { const x = new Date(Date.UTC(y, mes, 0)); return x.getUTCDate() - x.getUTCDay(); };
  const verano = (mo > 3 && mo < 10) || (mo === 3 && d >= ultDom(3)) || (mo === 10 && d < ultDom(10));
  return new Date(Date.UTC(y, mo - 1, d, h - (verano ? 2 : 1), mi, se)).toISOString();
}
const fechaISO = (s: string) => { const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s; };
const METODOS: Record<string, string> = { tarjeta: 'Tarjeta', tartjeta: 'Tarjeta', efectivo: 'Efectivo', transferencia: 'Transferencia', bizum: 'Bizum' };

Deno.serve(async (req) => {
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const b = await req.json();
    if (b.token !== TOKEN) return json({ error: 'no' }, 403);
    if (!/^base-[a-z0-9-]+$/.test(b.plantilla) || !/^[a-z0-9-]{3,50}$/.test(b.slug)) return json({ error: 'formato' }, 400);
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: pl } = await sb.from('ac_formularios').select('*').eq('slug', b.plantilla).eq('plantilla', true).maybeSingle();
    if (!pl) return json({ error: 'sin plantilla' }, 404);
    const { data: principal } = await sb.rpc('centro_principal');
    const fila = { slug: b.slug, titulo: pl.titulo, descripcion: pl.descripcion, mensaje_final: pl.mensaje_final, familia: pl.familia, campos: pl.campos, columnas: pl.columnas,
      config: pl.config, imagen_cabecera: pl.imagen_cabecera, tipo: pl.tipo, plantilla: false, activo: !!b.activo, anio: b.anio || null, plantilla_id: pl.id, centro_id: principal || null };
    const { data: f, error: e1 } = await sb.from('ac_formularios').upsert(fila, { onConflict: 'slug' }).select('id').single();
    if (e1) return json({ error: e1.message }, 500);

    const cab: string[] = b.cab || []; const filas: string[][] = b.filas || [];
    const ncab = cab.map(sinPunt);
    const campos = (pl.campos as Campo[]).filter((c) => !['info', 'imagen', 'seccion'].includes(c.tipo));
    const iDe = (etq: string[]) => { for (const e of etq) { const k = ncab.indexOf(sinPunt(e)); if (k >= 0) return k; } return -1; };
    const map = campos.map((c) => ({ c, i: iDe([...(c.google || []), c.etiqueta]) }));
    const iF = ncab.findIndex((x) => x === 'marca temporal');
    const iMail = ncab.findIndex((x) => x === 'direccion de correo electronico');
    const iPts = ncab.findIndex((x) => x === 'puntuacion');
    const idsCol = new Set(((pl.columnas || []) as { id: string }[]).map((c) => c.id));
    // columnas añadidas a mano en los Excel -> columnas propias de la respuesta
    const REGLAS: [RegExp, (v: string, ex: Record<string, unknown>) => void][] = [
      [/^pagado$/, (v, ex) => { const n = dinero(v); if (n !== null) { ex.importe ??= n; ex.pagado = true; } else if (/no viene/i.test(v)) ex.no_viene = true; else ex.pagado = si(v); }],
      [/^pago$/, (v, ex) => { ex.pago = si(v); }],
      [/^(total|coste|cantidad|total a pagar|wp)$/, (v, ex) => { const n = dinero(v); if (n !== null) ex.importe = n; }],
      [/^metodo( de)? pago$/, (v, ex) => { const k = norm(v); if (k) ex.metodo = METODOS[k] || v.trim(); }],
      [/^ficha( inscripcion)?$/, (v, ex) => { ex.ficha = si(v); }],
      [/^confirm$/, (v, ex) => { ex.confirm = si(v); }],
      [/^no se apunta$/, (v, ex) => { ex.no_se_apunta = si(v); }],
      [/^problem$/, (v, ex) => { ex.problem = si(v); }],
      [/^kids\/teens\/adults$/, (v, ex) => { if (v.trim()) ex.curso = v.trim(); }],
      [/^level$/, (v, ex) => { if (v.trim()) ex.level = v.trim(); }],
      [/^comments$/, (v, ex) => { if (v.trim()) ex.comments = v.trim(); }],
    ];
    const extraCols = ncab.map((x) => REGLAS.find(([re]) => re.test(x))?.[1] || null);
    const grupos = new Map(((b.grupos || []) as { mail: string; grupo: string; resultado: string }[]).map((g) => [norm(g.mail), g]));
    const ahora = new Date().toISOString();
    const resp = []; const refs = new Map<string, number>();
    for (const r of filas) {
      const v = (i: number) => (i >= 0 && r[i] != null ? String(r[i]).trim() : '');
      const creado = iF >= 0 ? isoMadrid(v(iF)) : null; if (!creado) continue;
      const datos: Record<string, unknown> = {};
      for (const { c, i } of map) {
        let x = v(i);
        if (!x && c.id === 'email' && iMail >= 0) x = v(iMail);
        if (!x) continue;
        if (c.tipo === 'casillas') { const ops = (c.opciones || []).filter((o) => x.includes(o)); datos[c.id] = ops.length ? ops : x.split(/,\s+/); }
        else if (c.tipo === 'radio' || c.tipo === 'select') datos[c.id] = (c.opciones || []).find((o) => norm(o) === norm(x)) || x;
        else if (c.tipo === 'fecha') datos[c.id] = fechaISO(x);
        else if (c.tipo === 'numero' || c.tipo === 'escala') datos[c.id] = Number(x.replace(',', '.')) || x;
        else if (c.tipo === 'email') datos[c.id] = x.toLowerCase();
        else datos[c.id] = x;
      }
      const ex: Record<string, unknown> = {};
      extraCols.forEach((fn, i) => { const x = v(i); if (fn && x) fn(x, ex); });
      if (idsCol.has('pagado') && ex.pagado === undefined && ex.metodo) ex.pagado = true; // Easter: si consta el método de pago, está pagado
      const mail = norm(datos.email || v(iMail));
      const g = grupos.get(mail); if (g) { if (g.grupo) ex.grupo = g.grupo; if (g.resultado) ex.notas = `Resultado: ${g.resultado}`; }
      const extra = Object.fromEntries(Object.entries(ex).filter(([k]) => idsCol.has(k)));
      const pts = v(iPts).match(/^(\d+(?:[.,]\d+)?)\s*\/\s*(\d+)/);
      resp.push({ formulario_id: f.id, created_at: creado, datos, extra, origen: 'google', origen_ref: (() => { const base = `google:${creado}|${mail}`; const n = (refs.get(base) || 0) + 1; refs.set(base, n); return n > 1 ? `${base}#${n}` : base; })(),
        estado: b.activo ? 'nueva' : 'procesada', visto_at: ahora, ...(pts ? { puntuacion: Number(pts[1].replace(',', '.')), puntuacion_max: Number(pts[2]) } : {}) });
    }
    await sb.from('ac_formulario_respuestas').delete().eq('formulario_id', f.id).eq('origen', 'google');
    for (let i = 0; i < resp.length; i += 200) { const { error } = await sb.from('ac_formulario_respuestas').insert(resp.slice(i, i + 200)); if (error) return json({ error: error.message, hechas: i }, 500); }
    const sinCampo = map.filter((x) => x.i < 0).map((x) => x.c.id);
    return json({ ok: true, slug: b.slug, respuestas: resp.length, campos_sin_columna: sinCampo, columnas_extra: extraCols.filter(Boolean).length });
  } catch (e) { return json({ error: String(e) }, 400); }
});
