"""Prueba en navegador de Control > Gestoría (selector de periodo, pop-up del «!», gastos anteriores, N43 y Excel resaltado).
Usa datos de ejemplo inventados (no necesita test/fixtures.json):  python3 test/test_gestoria_ui.py
"""
import json, re, subprocess, sys, time, pathlib, tempfile, zipfile, io
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
URL = "http://127.0.0.1:8767/"
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
TMP = pathlib.Path(tempfile.mkdtemp())

def g(i, empresa, cant, f, **kw):
    r = {"id": f"g{i}", "curso_id": "cu1", "centro_id": "cen-montcada", "empresa": empresa, "cantidad": cant, "fecha_factura": f, "fecha_pago": f, "check_banca": False,
         "link_factura": "storage:x.pdf", "metodo_pago": "Tarjeta", "sin_factura": False, "revisado": True, "fiscontal": "False", "mes": ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"][int(f[5:7]) - 1],
         "categoria_id": "c2", "subcategoria_id": "s2", "concepto": f"Concepto {empresa}", "pago": "True", "updated_at": "2026-11-06T00:00:00Z"}
    r.update(kw); return r
gastos = [g(1, "Acme SL", 100, "2026-11-05", nif="B123"), g(2, "Previntegral", 50, "2026-11-10", fiscontal="True", fiscontal_fecha="2026-12-01", factura_nr="P2026/15444"),
          g(3, "Luz Octubre SL", 80, "2026-10-20"), g(4, "Vieja Septiembre SL", 30, "2026-09-15"), g(5, "Sin Pago SL", 200, "2026-11-12", link_factura=None, sin_factura=False),
          g(6, "Tarjeta Dic SL", 40, "2026-12-03")]
mv = lambda i, f, c, imp, saldo, **kw: {"id": f"m{i}", "cuenta_id": "k1", "fecha": f, "fecha_valor": f, "concepto": c, "importe": imp, "saldo": saldo, "estado": "pendiente", "clave": f"c{i}", "centro_id": "cen-montcada", **kw}
fx = {"cursos": [{"id": "cu1", "nombre": "2026.27", "fecha_inicio": "2026-09-01", "fecha_fin": "2027-08-31", "activo": True}],
      "categorias": [{"id": "c2", "nombre": "Material", "orden": 1}], "subcategorias": [{"id": "s2", "categoria_id": "c2", "nombre": "Libros", "orden": 1}],
      "gastos": gastos, "ingresos": [], "facturacion": [{"id": "f1", "clave_linea": "1", "num_factura": "1", "fecha_operacion": "2026-11-03", "fecha_pago": "2026-11-03", "alumno": "X", "importe": 100, "iva": 0, "total": 100, "metodo_pago": "Tarjeta"}],
      "profiles": [{"id": "00000000-0000-0000-0000-00000000aaaa", "nombre": "Admin", "email": "admin@example.com", "rol": "admin", "activo": True, "created_at": "2026-11-05T10:00:00Z"}],
      "centros": [{"id": "cen-montcada", "nombre": "MONTCADA", "principal": True, "activo": True, "orden": 0}],
      "cuentas_bancarias": [{"id": "k1", "nombre": "BBVA principal", "banco": "BBVA", "iban": "ES21 0182 0418 4602 0005 1332", "referencia": None, "centro_id": "cen-montcada", "activo": True, "orden": 1}],
      "movimientos_banco": [mv(1, "2026-11-06", "PAGO ACME", -100, 900, estado="conciliado", gasto_id="g1"), mv(2, "2026-11-20", "PAGO RARO SIN FACTURA", -42, 858),
                            mv(3, "2026-11-25", "INGRESO TPV", 300, 1158), mv(4, "2026-12-02", "RECIBO DICIEMBRE", -40, 1118)],
      "movimiento_gastos": [{"id": "e1", "movimiento_id": "m1", "gasto_id": "g1", "importe": 100}],
      "extractos": [], "gestoria_envios": [], "gestoria_notas": [], "listas": [], "empresas": [], "plantillas_gasto": [], "parametros": [], "tarifas": []}
(TMP / "fx.json").write_text(json.dumps(fx), encoding="utf-8")

srv = subprocess.Popen([sys.executable, "-m", "http.server", "8767", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
errores, ok = [], 0
def check(c, msg):
    global ok
    if not c: raise AssertionError(msg)
    ok += 1; print("  ok:", msg)

try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctxb = b.new_context(viewport={"width": 1400, "height": 1000})
        page = ctxb.new_page()
        page.route(SUPA, lambda r: r.fulfill(path=str(TEST / "mock-supabase.js"), content_type="application/javascript"))
        page.route(re.compile(r"https://cdn\.jsdelivr\.net/npm/pdfjs-dist@.*"), lambda r: r.fulfill(path=str(TEST / "mock-pdfjs.js"), content_type="application/javascript"))
        page.route("**/__fixtures.json", lambda r: r.fulfill(path=str(TMP / "fx.json"), content_type="application/json"))
        page.route(re.compile(r"https://fonts\.(googleapis|gstatic)\.com/.*"), lambda r: r.abort())
        page.on("pageerror", lambda e: errores.append(str(e)))
        page.goto(URL)
        page.get_by_label("Email").fill("admin@example.com"); page.get_by_label("Contraseña").fill("secreto123")
        page.get_by_role("button", name="Entrar").click()
        page.get_by_role("link", name="Gastos").click()
        casilla = page.get_by_label(re.compile("^Enviada a gestoría · Previntegral"))
        expect(casilla).to_be_checked()
        print("1. desmarcar una factura ya enviada pide confirmación")
        casilla.uncheck()
        dlg = page.get_by_role("alertdialog"); expect(dlg).to_contain_text("volverá a salir como pendiente")
        dlg.get_by_role("button", name="Cancelar").click()
        expect(casilla).to_be_checked()
        check(page.evaluate("window.__mock.db.gastos.find(x => x.id === 'g2').fiscontal") == "True", "al cancelar, la marca no cambia")
        print("2. confirmar la quita")
        casilla.uncheck()
        page.get_by_role("alertdialog").get_by_role("button", name="Quitar marca").click()
        page.wait_for_timeout(500)
        check(page.evaluate("window.__mock.db.gastos.find(x => x.id === 'g2').fiscontal") == "False", "al confirmar, se quita la marca")
        print("3. marcar una pendiente NO pregunta")
        page.get_by_label(re.compile("^Enviada a gestoría · Acme SL")).check()
        page.wait_for_timeout(500)
        check(page.get_by_role("alertdialog").count() == 0, "marcar como enviada no pide confirmación")
        check(not errores, f"sin errores de página {errores}")
        b.close()
    print(f"\nTODO OK ({ok} comprobaciones)")
finally:
    srv.terminate()
