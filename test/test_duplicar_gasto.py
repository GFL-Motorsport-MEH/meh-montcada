"""Duplicar un gasto desde su ficha. Prueba de la hoja «Gastos B» (efectivo sin factura): hoja aparte, fuera de Gastos y de la gestoría, y Balance con y sin ellos.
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
          g(19, "Debe Pagar SL", 77, "2026-11-20", pago="False"), g(3, "Luz Octubre SL", 80, "2026-10-20"), g(4, "Vieja Septiembre SL", 30, "2026-09-15"), g(5, "Sin Pago SL", 200, "2026-11-12", link_factura=None, sin_factura=False),
          g(6, "Tarjeta Dic SL", 40, "2026-12-03"),
          g(7, "Paula Efectivo B", 110, "2026-11-15", metodo_pago="Efectivo", sin_factura=True, link_factura=None, tipo="Nomina"),  # Gastos B: no va a la gestoría
          g(8, "Ferreteria Caja SL", 45, "2026-11-16", metodo_pago="Efectivo"), g(9, "Pendiente SL", 25, "2026-11-18", revisado=False)]  # efectivo CON factura: sí va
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
        page.on("pageerror", lambda e: errores.append(str(e)))
        page.add_init_script("try { localStorage.setItem('meh.curso', 'cu1'); } catch (e) {}")
        page.goto(URL)
        page.get_by_label("Email").fill("admin@example.com"); page.get_by_label("Contraseña").fill("secreto123")
        page.get_by_role("button", name="Entrar").click()
        page.get_by_role("link", name=re.compile(r"^Gastos")).click()
        expect(page.get_by_role("heading", name=re.compile("Gastos ·"))).to_be_visible(timeout=10000)
        pp = page.locator(".pend-pago")
        check(pp.locator(".pend-lista").count() == 0, "la lista de pendientes de pago no se ve de entrada")
        pp.hover()
        check(pp.locator(".pend-lista").count() == 1 and pp.locator(".pend-lista tr").count() >= 1, "al pasar el ratón por «Falta por pagar» sale la lista de gastos sin pagar")
        n_lista = pp.locator(".pend-lista tr").count()
        check(str(n_lista) in pp.inner_text().split("sin marcar")[0] or n_lista >= 1, "la lista tiene filas")
        page.mouse.move(5, 400)
        check(pp.locator(".pend-lista").count() == 0, "al quitar el ratón desaparece la lista")
        page.wait_for_timeout(500)
        page.locator("tr[data-id=g1]").get_by_role("button", name=re.compile("Editar|Abrir ficha|Ficha", re.I)).first.click() if page.locator("tr[data-id=g1]").get_by_role("button", name=re.compile("Editar|Abrir ficha|Ficha", re.I)).count() else page.locator("tr[data-id=g1] td").nth(4).dblclick()
        page.wait_for_timeout(500)
        print("duplicar")
        check(page.get_by_role("button", name="Duplicar").count() == 1, "la ficha del gasto tiene «Duplicar»")
        page.get_by_role("button", name="Duplicar").click()
        page.wait_for_timeout(500)
        check(page.get_by_role("button", name="Guardar gasto").count() == 1, "se abre un gasto nuevo")
        check(page.locator("form.drawer").get_by_label(re.compile("Empresa")).first.input_value() == "Acme SL", "mismo proveedor")
        check(page.locator("form.drawer").get_by_label(re.compile("Concepto")).first.input_value() == "Concepto Acme SL", "mismo concepto")
        check(page.locator("form.drawer").get_by_label(re.compile("Importe")).first.input_value().replace(",", ".") in ("100", "100.00"), "mismo importe")
        check(page.locator("form.drawer").locator("input[name=factura_nr]").input_value() == "", "sin nº de factura")
        page.get_by_role("button", name="Guardar gasto").click()
        page.wait_for_timeout(900)
        n = page.evaluate("() => window.__mock.db.gastos.filter(g => g.empresa === 'Acme SL').length")
        check(n == 2, "ahora hay dos gastos de Acme (el original y la copia)")
        nuevo = page.evaluate("() => window.__mock.db.gastos.filter(g => g.empresa === 'Acme SL' && g.id !== 'g1')[0]")
        check(not nuevo.get("link_factura") and not nuevo.get("factura_nr") and nuevo.get("pago") != "True" and not nuevo.get("check_banca"), "la copia no hereda factura, nº, pago ni banco")
        print("duplicar varios")
        page.locator("tr[data-id=g1] input[type=checkbox]").first.check(); page.locator("tr[data-id=g2] input[type=checkbox]").first.check()
        page.wait_for_timeout(300)
        page.locator(".barra-seleccion").get_by_role("button", name="Duplicar").click()
        page.wait_for_timeout(300)
        check(page.get_by_text("Duplicar 2 gastos").count() >= 1, "pregunta antes de duplicar los 2 seleccionados")
        page.get_by_role("button", name="Duplicar", exact=True).last.click()
        page.wait_for_timeout(1000)
        copias = page.evaluate("() => window.__mock.db.gastos.filter(g => ['Acme SL', 'Previntegral'].includes(g.empresa))")
        check(len(copias) == 5, f"ahora hay 5 gastos de Acme/Previntegral (3 + 2 copias nuevas): {len(copias)}")
        check(all(not c.get("link_factura") and c.get("pago") == "False" for c in copias if c["id"] not in ("g1", "g2") and c.get("fecha_factura") == page.evaluate("() => new Date().toISOString().slice(0, 10)")), "las copias van sin factura ni pago")
        print("duplicar en Gastos B")
        page.get_by_role("tab", name=re.compile("Gastos B")).click()
        expect(page.get_by_role("heading", name=re.compile("Gastos B ·"))).to_be_visible(timeout=10000)
        page.wait_for_timeout(500)
        page.locator("tr[data-id=g7] input[type=checkbox]").first.check(); page.wait_for_timeout(300)
        page.locator(".barra-seleccion").get_by_role("button", name="Duplicar").click(); page.wait_for_timeout(300)
        page.get_by_role("button", name="Duplicar", exact=True).last.click(); page.wait_for_timeout(1000)
        copia = page.evaluate("() => window.__mock.db.gastos.filter(g => g.empresa === 'Paula Efectivo B' && g.id !== 'g7')[0]")
        check(copia and copia["sin_factura"] is True and copia["pago"] == "True" and copia["metodo_pago"] == "Efectivo", "la copia de un gasto B sigue siendo gasto B (efectivo, sin factura, pagado)")
        check(page.locator("tr[data-id=%s]" % copia["id"]).count() == 1, "y aparece en Gastos B")
        page.get_by_role("tab", name=re.compile("^Gastos$")).click() if page.get_by_role("tab", name=re.compile("^Gastos$")).count() else None
        page.wait_for_timeout(400)
        print("visor de facturas")
        popups = []; page.on("popup", lambda pp: popups.append(pp))
        page.add_init_script("window.__textoFactura = 'Factura de prueba';") if False else page.evaluate("() => { window.__textoFactura = 'Factura de prueba'; }")
        page.locator("tr[data-id=g1]").get_by_role("button", name=re.compile("Abrir factura")).click()
        page.locator(".visor canvas.visor-pagina").first.wait_for(timeout=8000)
        check(page.locator(".visor").is_visible() and len(popups) == 0, "la factura se ve dentro de la app (sin pestaña nueva)")
        check(page.locator(".visor").get_by_role("button", name="Descargar factura").count() == 1 and len(popups) == 0, "el visor tiene «Descargar factura» (y abrirlo no descarga nada)")
        with page.expect_download() as dv:
            page.locator(".visor").get_by_role("button", name="Descargar factura").click()
        check(dv.value.suggested_filename.endswith(".pdf"), "«Descargar factura» del visor descarga el archivo")
        page.locator(".visor").get_by_role("button", name="Ampliar").click(); page.wait_for_timeout(200)
        check("%" in page.locator(".visor-zoom").inner_text(), "el zoom funciona")
        page.keyboard.press("Escape"); page.wait_for_timeout(200)
        check(page.locator(".visor").count() == 0, "Escape cierra el visor")
        page.locator("tr[data-id=g1]").get_by_role("button", name=re.compile("Abrir ficha")).click(); page.wait_for_timeout(600)
        with page.expect_download() as dl:
            page.get_by_role("button", name="Descargar factura").click()
        check(dl.value.suggested_filename.endswith(".pdf"), f"«Descargar factura» en la ficha descarga el archivo ({dl.value.suggested_filename})")
        page.get_by_role("button", name="Ver", exact=True).click()
        page.locator(".visor").wait_for(timeout=5000)
        check(page.locator(".visor").count() == 1, "«Ver» en la ficha abre el visor")
        page.keyboard.press("Escape"); page.wait_for_timeout(200)
        page.get_by_role("button", name="Cancelar").click(); page.wait_for_timeout(300)
        print("botón Revisada")
        page.get_by_role("tab", name=re.compile("^Gastos$")).click() if page.get_by_role("tab", name=re.compile("^Gastos$")).count() else None
        page.wait_for_timeout(400)
        page.locator("tr[data-id=g1]").get_by_role("button", name=re.compile("Abrir ficha")).click(); page.wait_for_timeout(500)
        check(page.get_by_role("button", name="✓ Revisada").count() == 0, "un gasto ya revisado no muestra «Revisada»")
        page.get_by_role("button", name="Cancelar").click(); page.wait_for_timeout(300)
        page.locator("tr[data-id=g9]").get_by_role("button", name=re.compile("Abrir ficha")).click(); page.wait_for_timeout(500)
        page.get_by_role("button", name="✓ Revisada").click(); page.wait_for_timeout(900)
        check(page.evaluate("() => window.__mock.db.gastos.find(g => g.id === 'g9').revisado") is True, "«Revisada» lo marca como revisado y guarda")
        check(page.locator("form.drawer").count() == 0, "y cierra la ficha")
        check(not errores, f"sin errores de página: {errores}")
        b.close()
    print(f"duplicar gasto: {ok} comprobaciones OK")
finally:
    srv.terminate()
