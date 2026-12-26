"""Nóminas del escáner: cada PDF separado va a la carpeta de la profesora (OneDrive) y a su espacio del software, a la vez que se crean los gastos.
Usa un Supabase simulado:  python3 test/test_carpeta_centro.py
"""
import json, re, subprocess, sys, time, pathlib, tempfile
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
URL = "http://127.0.0.1:8778/"
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
TMP = pathlib.Path(tempfile.mkdtemp())
fx = {"cursos": [{"id": "cu1", "nombre": "2026.27", "fecha_inicio": "2026-09-01", "fecha_fin": "2027-08-31", "activo": True}],
      "categorias": [{"id": "ct", "nombre": "Trabajadores", "orden": 1}], "subcategorias": [{"id": "sn", "categoria_id": "ct", "nombre": "Nominas", "orden": 1}, {"id": "ss", "categoria_id": "ct", "nombre": "Seguridad Social", "orden": 2}, {"id": "si", "categoria_id": "ct", "nombre": "IRPF Trabajadores", "orden": 3}], "gastos": [], "ingresos": [], "facturacion": [],
      "profiles": [{"id": "00000000-0000-0000-0000-00000000aaaa", "nombre": "Admin", "email": "admin@example.com", "rol": "admin", "activo": True, "created_at": "2026-11-05T10:00:00Z"}, {"id": "p-paula", "nombre": "Paula Alcala", "email": "paula@example.com", "rol": "empleado", "activo": True, "created_at": "2026-11-05T10:00:00Z"}, {"id": "p-mar", "nombre": "Mar Moreno", "email": "mar@example.com", "rol": "empleado", "activo": True, "created_at": "2026-11-05T10:00:00Z"}],
      "centros": [{"id": "cm", "nombre": "MONTCADA", "principal": True, "activo": True, "orden": 0}, {"id": "ca", "nombre": "ALCANTARILLA", "principal": False, "activo": True, "orden": 1}],
      "cuentas_bancarias": [], "movimientos_banco": [], "movimiento_gastos": [], "extractos": [], "gestoria_envios": [], "gestoria_notas": [], "listas": [], "empresas": [], "plantillas_gasto": [], "parametros": [], "tarifas": []}
(TMP / "fx.json").write_text(json.dumps(fx), encoding="utf-8")
srv = subprocess.Popen([sys.executable, "-m", "http.server", "8778", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
        page.route(re.compile(r"https://cdn\.jsdelivr\.net/npm/pdfjs-dist@.*"), lambda r: r.fulfill(path=str(TEST / "mock-pdfjs.js"), content_type="application/javascript"))
        page.route("**/__fixtures.json", lambda r: r.fulfill(path=str(TMP / "fx.json"), content_type="application/json"))
        page.route(re.compile(r"https://fonts\.(googleapis|gstatic)\.com/.*"), lambda r: r.abort())
        page.on("pageerror", lambda e: errores.append(str(e)))
        page.goto(URL)
        page.get_by_label("Email").fill("admin@example.com"); page.get_by_label("Contraseña").fill("secreto123")
        page.get_by_role("button", name="Entrar").click()
        page.wait_for_timeout(1500)
        page.evaluate("""window.__textoFactura = 'RECIBO INDIVIDUAL DE SALARIOS\\nEmpresa: MIMAG ENGLISH SL  CIF: B22652960\\nTrabajador: ALCALA PEREZ, PAULA   DNI 12345678Z\\nPeriodo de liquidación: del 01/12/2026 al 31/12/2026\\nI. DEVENGOS\\nSalario base 1.900,00\\nTOTAL DEVENGADO 1.900,00\\nII. DEDUCCIONES\\n1. Aportación del trabajador a las cotizaciones de la Seguridad Social\\nContingencias comunes 4,70 % 89,30\\nTOTAL APORTACIONES 123,12\\n2. Impuesto sobre la Renta de las Personas Físicas (IRPF)\\nBase sujeta a retención 1.900,00 Tipo 11,83 % 224,84\\nTOTAL A DEDUCIR 347,96\\nLÍQUIDO A PERCIBIR 1.552,04\\nAportación de la empresa\\nContingencias comunes 23,60 % 448,40\\nTotal aportación empresa 589,62'""")
        page.get_by_role("link", name="Escáner", exact=True).click()
        f = TMP / "nomina.pdf"; f.write_bytes(b"%PDF-1.4 nomina de prueba")
        page.locator(".zona-escaner").wait_for()
        page.locator("main input[type=file]").first.set_input_files(str(f))
        page.locator("table.escaner-tabla").wait_for()
        page.wait_for_timeout(700)
        carp = page.get_by_label("Carpeta de la profesora en OneDrive")
        check(carp.locator("option:checked").inner_text() == "Paula Alcala", "propone la carpeta de la profesora por su nombre")
        check(page.get_by_label("Guardar en la carpeta de la profesora (OneDrive)").is_checked(), "casilla de OneDrive marcada")
        check(page.get_by_label("Espacio de la profesora en el software").locator("option:checked").inner_text() == "Paula Alcala", "propone su espacio en el software")
        txt = page.locator("table.escaner-tabla").inner_text()
        check("Paula Alcala Perez - 04 Diciembre - 2026.pdf" in txt and "Nominas / 2026-27" in txt, "se ve el nombre del archivo y la carpeta de destino")
        page.get_by_role("button", name=re.compile("Crear los gastos")).click()
        page.wait_for_timeout(1500)
        m = page.evaluate("() => ({ od: window.__mock.nominasOD, docs: window.__mock.db.ac_portal_docs || [], gastos: window.__mock.db.gastos.map((g) => g.concepto) })")
        check(len(m["od"]) == 1 and m["od"][0]["persona"] == "Paula Alcala" and m["od"][0]["curso"] == "2026-27" and m["od"][0]["nombre"] == "Paula Alcala Perez - 04 Diciembre - 2026.pdf", f"sube a OneDrive a la carpeta de la profesora ({m['od']})")
        check(len(m["docs"]) == 1 and m["docs"][0]["profile_id"] == "p-paula" and m["docs"][0]["tipo"] == "nomina" and m["docs"][0]["ruta"] == "od:od-nom-1" and m["docs"][0]["periodo"] == "Diciembre - 2026", f"crea el documento en su espacio ({m['docs']})")
        check(len(m["gastos"]) == 3, f"y a la vez crea los 3 gastos ({m['gastos']})")
        # segunda vez con la misma nómina: no duplica en su espacio
        page.get_by_role("link", name="Escáner", exact=True).click()
        page.locator(".zona-escaner").wait_for()
        page.locator("main input[type=file]").first.set_input_files(str(f))
        page.locator("table.escaner-tabla").wait_for(); page.wait_for_timeout(700)
        page.get_by_role("button", name=re.compile("Crear los gastos")).click(); page.wait_for_timeout(1200)
        d2 = page.evaluate("() => (window.__mock.db.ac_portal_docs || []).length")
        check(d2 == 1, f"no duplica el documento en el espacio ({d2})")
        # OneDrive caído: se avisa, la nómina va a su espacio y los gastos se crean igualmente
        page.evaluate("() => { window.__mock.nominasSinOD = true; }")
        page.get_by_role("link", name="Escáner", exact=True).click()
        page.locator(".zona-escaner").wait_for()
        page.locator("main input[type=file]").first.set_input_files(str(f))
        page.locator("table.escaner-tabla").wait_for(); page.wait_for_timeout(700)
        check(page.get_by_label("Guardar en la carpeta de la profesora (OneDrive)").is_disabled(), "sin OneDrive la casilla queda desactivada y se explica")
        check(not errores, f"sin errores de página: {errores}")
        b.close()
    print(f"nóminas a carpeta y espacio: {ok} comprobaciones OK")
finally:
    srv.terminate()
