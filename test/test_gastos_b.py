"""Prueba de la hoja «Gastos B» (efectivo sin factura): hoja aparte, fuera de Gastos y de la gestoría, y Balance con y sin ellos.
Usa datos de ejemplo inventados (no necesita test/fixtures.json):  python3 test/test_gastos_b.py
"""
import json, re, subprocess, sys, time, pathlib, tempfile, zipfile, io
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
URL = "http://127.0.0.1:8768/"
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
TMP = pathlib.Path(tempfile.mkdtemp())

def g(i, empresa, cant, f, **kw):
    r = {"id": f"g{i}", "curso_id": "cu1", "centro_id": "cen-montcada", "empresa": empresa, "cantidad": cant, "fecha_factura": f, "fecha_pago": f, "check_banca": False,
         "link_factura": "storage:x.pdf", "metodo_pago": "Tarjeta", "sin_factura": False, "revisado": True, "fiscontal": "False", "mes": ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"][int(f[5:7]) - 1],
         "categoria_id": "c2", "subcategoria_id": "s2", "concepto": f"Concepto {empresa}", "pago": "True", "updated_at": "2026-11-06T00:00:00Z"}
    r.update(kw); return r
gastos = [g(1, "Acme SL", 100, "2026-11-05", nif="B123"), g(2, "Previntegral", 50, "2026-11-10", fiscontal="True", fiscontal_fecha="2026-12-01", factura_nr="P2026/15444"),
          g(3, "Luz Octubre SL", 80, "2026-10-20"), g(4, "Vieja Septiembre SL", 30, "2026-09-15"), g(5, "Sin Pago SL", 200, "2026-11-12", link_factura=None, sin_factura=False),
          g(6, "Tarjeta Dic SL", 40, "2026-12-03"),
          g(7, "Paula Efectivo B", 110, "2026-11-15", metodo_pago="Efectivo", sin_factura=True, link_factura=None, tipo="Nomina"),  # Gastos B: no va a la gestoría
          g(8, "Ferreteria Caja SL", 45, "2026-11-16", metodo_pago="Efectivo")]  # efectivo CON factura: sí va
mv = lambda i, f, c, imp, saldo, **kw: {"id": f"m{i}", "cuenta_id": "k1", "fecha": f, "fecha_valor": f, "concepto": c, "importe": imp, "saldo": saldo, "estado": "pendiente", "clave": f"c{i}", "centro_id": "cen-montcada", **kw}
gastos += [g(20, "Maria Antigua B", 60, "2025-11-15", curso_id="cu0", centro_id="cen-alcantarilla", metodo_pago="Efectivo", sin_factura=True, link_factura=None, tipo="Nomina"),
           g(21, "Transfer Sin Fra SL", 300, "2026-11-18", metodo_pago="Transferencia", sin_factura=True, link_factura=None)]
fx = {"cursos": [{"id": "cu0", "nombre": "2025.26", "fecha_inicio": "2025-09-01", "fecha_fin": "2026-08-31", "activo": True}, {"id": "cu1", "nombre": "2026.27", "fecha_inicio": "2026-09-01", "fecha_fin": "2027-08-31", "activo": True}],
      "categorias": [{"id": "c2", "nombre": "Material", "orden": 1}], "subcategorias": [{"id": "s2", "categoria_id": "c2", "nombre": "Libros", "orden": 1}],
      "gastos": gastos, "ingresos": [], "facturacion": [{"id": "f1", "clave_linea": "1", "num_factura": "1", "fecha_operacion": "2026-11-03", "fecha_pago": "2026-11-03", "alumno": "X", "importe": 100, "iva": 0, "total": 100, "metodo_pago": "Tarjeta"}],
      "profiles": [{"id": "00000000-0000-0000-0000-00000000aaaa", "nombre": "Admin", "email": "admin@example.com", "rol": "admin", "activo": True, "created_at": "2026-11-05T10:00:00Z"}],
      "centros": [{"id": "cen-montcada", "nombre": "MONTCADA", "principal": True, "activo": True, "orden": 0}, {"id": "cen-alcantarilla", "nombre": "ALCANTARILLA", "principal": False, "activo": True, "orden": 1}],
      "cuentas_bancarias": [{"id": "k1", "nombre": "BBVA principal", "banco": "BBVA", "iban": "ES21 0182 0418 4602 0005 1332", "referencia": None, "centro_id": "cen-montcada", "activo": True, "orden": 1}],
      "movimientos_banco": [mv(1, "2026-11-06", "PAGO ACME", -100, 900, estado="conciliado", gasto_id="g1"), mv(2, "2026-11-20", "PAGO RARO SIN FACTURA", -42, 858),
                            mv(3, "2026-11-25", "INGRESO TPV", 300, 1158), mv(4, "2026-12-02", "RECIBO DICIEMBRE", -40, 1118)],
      "movimiento_gastos": [{"id": "e1", "movimiento_id": "m1", "gasto_id": "g1", "importe": 100}],
      "extractos": [], "gestoria_envios": [], "gestoria_notas": [], "listas": [], "empresas": [], "plantillas_gasto": [], "parametros": [], "tarifas": []}
(TMP / "fx.json").write_text(json.dumps(fx), encoding="utf-8")

srv = subprocess.Popen([sys.executable, "-m", "http.server", "8768", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
errores, ok = [], 0
def check(c, msg):
    global ok
    if not c: raise AssertionError(msg)
    ok += 1; print("  ok:", msg)

try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctxb = b.new_context(viewport={"width": 1280, "height": 1000}, accept_downloads=True)
        page = ctxb.new_page()
        page.route(SUPA, lambda r: r.fulfill(path=str(TEST / "mock-supabase.js"), content_type="application/javascript"))
        page.route(re.compile(r"https://cdn\.jsdelivr\.net/npm/pdfjs-dist@.*"), lambda r: r.fulfill(path=str(TEST / "mock-pdfjs.js"), content_type="application/javascript"))
        page.route("**/__fixtures.json", lambda r: r.fulfill(path=str(TMP / "fx.json"), content_type="application/json"))
        page.route(re.compile(r"https://fonts\.(googleapis|gstatic)\.com/.*"), lambda r: r.abort())
        page.on("console", lambda m: errores.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errores.append(str(e)))
        page.add_init_script("try { localStorage.setItem('meh.curso', 'cu1'); } catch (e) {}")
        page.goto(URL)
        page.get_by_label("Email").fill("admin@example.com"); page.get_by_label("Contraseña").fill("secreto123")
        page.get_by_role("button", name="Entrar").click()

        print("1. hoja de Gastos sin los pagos en efectivo sin factura")
        page.get_by_role("link", name="Gastos", exact=True).click()
        expect(page.get_by_role("heading", name=re.compile("Gastos ·"))).to_be_visible(timeout=10000)
        page.wait_for_timeout(500)
        t = " ".join(page.locator(".table-wrap").first.locator("input, textarea").evaluate_all("els => els.map((e) => e.value)")) + page.locator(".table-wrap").first.inner_text()
        check("Paula Efectivo B" not in t, "el pago en efectivo sin factura no está en la hoja de Gastos")
        check("Ferreteria Caja SL" in t and "Transfer Sin Fra SL" in t, "el efectivo con factura y la transferencia sin factura sí están")
        check(page.get_by_role("tab", name=re.compile("Gastos B")).count() == 1 and page.locator(".tabs .tab", has_text="Gastos B").count() == 0, "Gastos B es una ventana dentro de Gastos, no otra pestaña")

        print("2. ventana Gastos B: misma hoja, solo los del curso activo")
        page.get_by_role("tab", name=re.compile("Gastos B")).click()
        expect(page.get_by_role("heading", name=re.compile("Gastos B ·"))).to_be_visible(timeout=10000)
        page.wait_for_timeout(500)
        check(page.locator(".tabs .tab[aria-current=page]").inner_text().startswith("Gastos"), "la pestaña Gastos sigue marcada")
        tb = " ".join(page.locator(".table-wrap").first.locator("input, textarea").evaluate_all("els => els.map((e) => e.value)")) + page.locator(".table-wrap").first.inner_text()
        check("Paula Efectivo B" in tb, "sale el pago en efectivo sin factura del curso activo")
        check("Maria Antigua B" not in tb, "el de otro curso no (solo el curso activo)")
        check("Ferreteria Caja SL" not in tb and "Transfer Sin Fra SL" not in tb and "Acme SL" not in tb, "solo los que son efectivo Y sin factura")
        check(page.locator("table.grid-gastos, .table-wrap table").first.locator("thead tr").count() >= 2, "misma tabla que Gastos (con fila de filtros)")
        check("110,00" in page.locator(".section-head .count").first.inner_text(), "total de la ventana")
        page.screenshot(path=str(TEST / "shots" / "gastos_b.png"), full_page=True)

        print("3. Balance con y sin gastos B")
        page.get_by_role("link", name="Balance", exact=True).click(); page.wait_for_timeout(800)
        page.get_by_role("tab", name=re.compile("Por subcategor|Subcategor")).first.click() if page.get_by_role("tab", name=re.compile("Subcategor")).count() else None
        page.wait_for_timeout(400)
        con = page.locator(".balance-cuerpo").inner_text()
        chk = page.get_by_label("Sin gastos B (efectivo sin factura)")
        check(chk.count() == 1 and not chk.is_checked(), "por defecto el balance incluye los gastos B")
        chk.check(); page.wait_for_timeout(600)
        sin = page.locator(".balance-cuerpo").inner_text()
        check("sin gastos B" in sin and con != sin, "con la opción, el balance se ve sin los gastos B")
        page.get_by_label("Sin gastos B (efectivo sin factura)").uncheck(); page.wait_for_timeout(400)
        check(page.locator(".balance-cuerpo").inner_text() == con, "y se vuelve a ver con ellos")

        check(not [e for e in errores if "ERR_FAILED" not in e], f"sin errores en la consola {errores[:3]}")
        print(f"\nTODO OK ({ok} comprobaciones)")
except Exception as ex:
    print("\nFALLO:", ex); print("errores consola:", errores[:5]); sys.exit(1)
finally:
    srv.terminate()
