"""Facturas subidas a OneDrive: van a la carpeta de gastos de SU centro dentro del trimestre (no a «Gastos MIMAG»).
Usa un Supabase simulado:  python3 test/test_carpeta_centro.py
"""
import json, re, subprocess, sys, time, pathlib, tempfile
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
URL = "http://127.0.0.1:8777/"
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
TMP = pathlib.Path(tempfile.mkdtemp())
fx = {"cursos": [{"id": "cu1", "nombre": "2026.27", "fecha_inicio": "2026-09-01", "fecha_fin": "2027-08-31", "activo": True}],
      "categorias": [], "subcategorias": [], "gastos": [], "ingresos": [], "facturacion": [],
      "profiles": [{"id": "00000000-0000-0000-0000-00000000aaaa", "nombre": "Admin", "email": "admin@example.com", "rol": "admin", "activo": True, "created_at": "2026-11-05T10:00:00Z"}],
      "centros": [{"id": "cm", "nombre": "MONTCADA", "principal": True, "activo": True, "orden": 0}, {"id": "ca", "nombre": "ALCANTARILLA", "principal": False, "activo": True, "orden": 1}],
      "cuentas_bancarias": [], "movimientos_banco": [], "movimiento_gastos": [], "extractos": [], "gestoria_envios": [], "gestoria_notas": [], "listas": [], "empresas": [], "plantillas_gasto": [], "parametros": [], "tarifas": []}
(TMP / "fx.json").write_text(json.dumps(fx), encoding="utf-8")
srv = subprocess.Popen([sys.executable, "-m", "http.server", "8777", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
errores, ok = [], 0
def check(c, msg):
    global ok
    if not c: raise AssertionError(msg)
    ok += 1; print("  ok:", msg)
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page()
        page.route(SUPA, lambda r: r.fulfill(path=str(TEST / "mock-supabase.js"), content_type="application/javascript"))
        page.route("**/__fixtures.json", lambda r: r.fulfill(path=str(TMP / "fx.json"), content_type="application/json"))
        page.route(re.compile(r"https://fonts\.(googleapis|gstatic)\.com/.*"), lambda r: r.abort())
        page.on("pageerror", lambda e: errores.append(str(e)))
        page.goto(URL)
        page.get_by_label("Email").fill("admin@example.com"); page.get_by_label("Contraseña").fill("secreto123")
        page.get_by_role("button", name="Entrar").click()
        page.wait_for_timeout(1500)
        carp = lambda fecha, centro: page.evaluate("async ([f, c]) => (await import('./js/factura-archivo.js')).carpetaFacturaOD({ fecha_factura: f }, c)", [fecha, centro])
        check(carp("2026-12-01", "MONTCADA") == "2026 4T/Gastos MIMAG Montcada", "4T Montcada -> su carpeta")
        check(carp("2026-12-01", "ALCANTARILLA") == "2026 4T/Gastos MIMAG ALCANTARILLA", "4T Alcantarilla -> su carpeta")
        check(carp("2026-09-10", "MONTCADA") == "2026 3T/Gastos MIMAG", "3T (solo hay «Gastos MIMAG») -> la general")
        check(carp("2026-09-10", "ALCANTARILLA") == "2026 3T/Gastos MIMAG Alcantarilla", "3T Alcantarilla conserva su nombre")
        check(carp("2026-12-01", "") == "2026 4T/Gastos MIMAG", "sin centro -> la general")
        check(not errores, f"sin errores de página: {errores}")
        b.close()
    print(f"carpeta por centro: {ok} comprobaciones OK")
finally:
    srv.terminate()
