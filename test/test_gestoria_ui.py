"""Prueba en navegador de Control > Gestoría (selector de periodo, pop-up del «!», gastos anteriores, N43 y Excel resaltado).
Usa datos de ejemplo inventados (no necesita test/fixtures.json):  python3 test/test_gestoria_ui.py
"""
import json, re, subprocess, sys, time, pathlib, tempfile, zipfile, io
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
URL = "http://127.0.0.1:8766/"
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

srv = subprocess.Popen([sys.executable, "-m", "http.server", "8766", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
        page.add_init_script("try { localStorage.setItem('meh.control', 'gestoria'); } catch (e) {}")  # abre Control directamente en Gestoría
        page.goto(URL)
        page.get_by_label("Email").fill("admin@example.com"); page.get_by_label("Contraseña").fill("secreto123")
        page.get_by_role("button", name="Entrar").click()
        page.get_by_role("link", name="Control", exact=True).click()
        page.get_by_label("Mes del envío").fill("2026-11"); page.get_by_label("Mes del envío").dispatch_event("change")
        expect(page.locator(".checklist")).to_contain_text("PDF de BBVA principal: se genera")

        print("1. gastos no enviados y aviso de anteriores al trimestre")
        expect(page.locator(".gestoria-grid h3").first).to_have_text("Envío de Noviembre 2026")
        txt = page.locator(".checklist").inner_text()
        check("1 gastos del periodo ya se enviaron antes" in txt, "avisa de los gastos ya enviados que no se incluyen")
        check("1 gastos sin enviar de antes del trimestre en curso (0 incluidos)" in txt, "avisa de los anteriores al trimestre en curso")
        check("N43 de BBVA principal: se genera con los 3 movimientos" in txt, "el N43 se generará con los movimientos importados")

        print("1b. mover facturas a !Enviados FISCONTAL")
        page.get_by_role("button", name="Mover facturas a !Enviados FISCONTAL").click()
        dlg = page.get_by_role("alertdialog"); expect(dlg).to_contain_text("Previntegral_Factura P2026-15444.pdf")
        check("2026 4T" in dlg.inner_text() and "Gastos MIMAG" in dlg.inner_text(), "el diálogo enseña trimestre y carpeta")
        check("Copia dudosa.pdf" not in dlg.inner_text().split("No se mueven")[0], "lo dudoso no está marcado para mover")
        dlg.get_by_role("button", name="Mover los marcados").click()
        page.wait_for_timeout(500)
        movs = page.evaluate("window.__mock.calls.filter(c => c.body && c.body.accion === 'facturas_mover')")
        print("1c. doble seguridad: comprobar marcas y archivos (solo lectura)")
        page.get_by_role("button", name="Comprobar marcas y archivos").click()
        dlg = page.get_by_role("alertdialog"); expect(dlg).to_contain_text("Esta comprobación no cambia nada", timeout=8000)
        check(page.evaluate("window.__mock.calls.some(c => c.body && c.body.accion === 'facturas_listar' && c.body.con_enviados === true)"), "pide también lo que ya está en la carpeta de enviados")
        dlg.get_by_role("button", name="Cerrar").click()
        check(len(movs) == 1 and movs[0]["body"]["items"] == [{"id": "od-prev"}], f"solo se mueve la factura segura: {movs}")

        print("2. pop-up del icono !")
        ico = page.locator(".checklist li.aviso", has_text="de antes del trimestre").locator(".chk-ico")
        ico.hover()
        expect(page.locator(".popup-detalle.visible")).to_be_visible(timeout=3000)
        check("Vieja Septiembre SL" in page.locator(".popup-detalle").inner_text(), "el pop-up lista el gasto anterior")
        (TEST / "shots").mkdir(exist_ok=True); page.screenshot(path=str(TEST / "shots" / "gestoria_popup.png"))
        page.mouse.move(5, 5); page.wait_for_timeout(500)
        check(not page.locator(".popup-detalle.visible").count(), "el pop-up se cierra al quitar el ratón")
        page.locator(".checklist li.aviso", has_text="sin pago en el banco").locator(".chk-ico").hover()
        expect(page.locator(".popup-detalle.visible")).to_contain_text("Sin Pago SL", timeout=3000)
        check(True, "pop-up de gastos sin pago en el banco")
        page.mouse.move(5, 5)

        print("3. confirmar gastos anteriores al trimestre")
        page.get_by_role("button", name="Revisar…").click()
        dlg = page.get_by_role("alertdialog"); expect(dlg).to_contain_text("Vieja Septiembre SL")
        dlg.get_by_role("checkbox").first.check(); dlg.get_by_role("button", name="Aplicar a los marcados").click()
        expect(page.locator(".checklist")).to_contain_text("(1 incluidos)")
        check(True, "el gasto anterior entra solo tras confirmarlo")

        print("4. varios meses y trimestre")
        page.get_by_role("button", name="Varios meses").click()
        page.get_by_role("button", name="oct", exact=True).click()
        expect(page.locator(".sel-resumen")).to_have_text("Octubre, noviembre 2026")
        page.get_by_role("button", name="Trimestre", exact=True).click()
        page.get_by_role("button", name="T4", exact=True).click()
        expect(page.locator(".sel-resumen")).to_have_text("T4 2026 (octubre–diciembre)")
        expect(page.locator(".gestoria-grid h3").first).to_have_text("Envío de T4 2026 (octubre–diciembre)")
        check("1 gastos sin enviar de antes del trimestre en curso (0 incluidos)" in page.locator(".checklist").inner_text(), "al cambiar de periodo hay que volver a confirmar los anteriores")

        print("5. N43 generado")
        with page.expect_download() as dl:
            page.get_by_role("button", name="Generar N43").click()
        f43 = TMP / "gen.n43"; dl.value.save_as(str(f43))
        check(dl.value.suggested_filename == "N43 BBVA principal 2026-10-01 a 2026-12-31.n43", f"nombre del N43: {dl.value.suggested_filename}")
        t43 = f43.read_bytes().decode("latin-1"); lineas = [x for x in t43.split("\r\n") if x]
        print("   N43:", [ (len(x), x[:40]) for x in lineas[:3] ])
        check(all(len(x) == 80 for x in lineas) and lineas[0].startswith("11018204180200051332261001261231"), "N43 válido: registros de 80 caracteres y cabecera de la cuenta")
        check(sum(1 for x in lineas if x.startswith("22")) == 4, "los 4 movimientos del trimestre")

        print("6. paquete ZIP del trimestre")
        with page.expect_download() as dl:
            page.get_by_role("button", name="Descargar paquete (ZIP)").click()
            d2 = page.get_by_role("alertdialog")
            if d2.count(): d2.get_by_role("button", name="Descargar igualmente").click()
        zp = TMP / "p.zip"; dl.value.save_as(str(zp)); z = zipfile.ZipFile(zp); nom = z.namelist()
        print("   ", sorted(nom))
        check(dl.value.suggested_filename == "Gestoria 2026-T4.zip", "nombre del ZIP del trimestre")
        for esperado in ["Resumen gestoria 2026-T4.xlsx", "Gastos 2026-T4.xlsx", "Ingresos 2026-T4.xlsx", "Conciliacion bancaria 2026-T4.xlsx", "Balance 2026-T4.xlsx", "LEEME.txt"]:
            check(any(n.endswith(esperado) for n in nom), f"el ZIP trae {esperado}")
        check(any("Banco/" in n and n.endswith("(generado).n43") for n in nom), "el ZIP trae el N43 generado")
        check(any("Banco/" in n and n.endswith("(generado).pdf") for n in nom), "el ZIP trae el PDF generado")
        bx = [n for n in nom if "Banco/Banco " in n and n.endswith(".xlsx")]
        check(len(bx) >= 1, f"Excel del banco por cuenta: {bx}")
        import openpyxl as _ox
        wbb = _ox.load_workbook(io.BytesIO(z.read(bx[0])))
        fb = [r[0].value for r in wbb["Movimientos"].iter_rows(min_row=2) if r[0].value and str(r[0].value)[:2] == "20"]
        check(len(fb) == 4 and fb == sorted(fb), f"el Excel del banco trae los 4 movimientos en orden cronológico {fb}")
        ctrl = [c.value for c in wbb["Control"][2]]
        check(ctrl[2] == 4 and ctrl[-1] == "Sí", f"hoja Control cuadra con el N43 {ctrl}")
        check(any(n.endswith("Facturas gastos 2026-T4.zip") for n in nom), "el ZIP trae el ZIP de facturas de gastos")
        fcx = [n for n in nom if n.endswith("Ingresos 2026-T4.xlsx")]
        check(len(fcx) == 1, f"el ZIP trae el FactCheck: {fcx}")
        if fcx:
            wf = _ox.load_workbook(io.BytesIO(z.read(fcx[0])))
            check(wf.sheetnames == ["Resumen", "Facturas emitidas", "Comparación mensual", "Comparación trimestral"], f"hojas del FactCheck del trimestre: {wf.sheetnames}")
            print("    ", [[c.value for c in r][:6] for r in wf["Comparación trimestral"].iter_rows()]); print("     resumen:", [[c.value for c in r][:5] for r in wf["Resumen"].iter_rows(max_row=8)])
            check(wf["Comparación mensual"].max_row == 5 and "Comparación Banco vs Facturación vs Pagos reales" in str(wf["Comparación mensual"]["A1"].value), "mensual: título + cabecera + 3 meses")
        print("    FactCheck:", fcx, [l for l in z.read([n for n in nom if n.endswith("LEEME.txt")][0]).decode().split("\r\n") if "FactCheck" in l])
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(z.read([n for n in nom if n.endswith("Conciliacion bancaria 2026-T4.xlsx")][0])))
        ws = wb["Gasto - Pago"]
        filas = {str(r[0].value): (r[0].fill.fgColor.rgb if r[0].fill.fill_type else None) for r in ws.iter_rows(min_row=2)}
        print("   ", filas)
        check(any(k.startswith("FALTA FACTURA") and v == "FFFFEB9C" for k, v in filas.items()), "pago sin factura resaltado en amarillo")
        check(any(k.startswith("FALTA PAGO") and v == "FFFFC7CE" for k, v in filas.items()), "gasto sin pago resaltado en rojo")
        gx = openpyxl.load_workbook(io.BytesIO(z.read([n for n in nom if n.endswith("Gastos 2026-T4.xlsx")][0]))).active
        emp = [r[1].value for r in gx.iter_rows(min_row=2) if r[1].value]
        check("Previntegral" not in emp, "el gasto ya enviado no está en el listado")
        check("Acme SL" in emp and "Luz Octubre SL" in emp and "Tarjeta Dic SL" in emp, "los gastos sin enviar de los 3 meses sí")
        check("Vieja Septiembre SL" not in emp, "el anterior al trimestre no está (hay que confirmarlo de nuevo)")
        check("Paula Efectivo B" not in emp and "Ferreteria Caja SL" in emp, "los Gastos B (efectivo sin factura) no van a la gestoría; el efectivo con factura sí")
        leeme = z.read([n for n in nom if n.endswith("LEEME.txt")][0]).decode("utf-8")
        check("T4 2026" in leeme and "Gasto - Pago" in leeme, "LEEME del trimestre")

        print("7. marcar enviado varios meses")
        page.get_by_role("button", name="Marcar como enviado").click()
        page.get_by_role("alertdialog").get_by_role("button", name=re.compile("^Marcar enviado")).click()
        expect(page.get_by_role("alertdialog")).to_contain_text("Mover facturas", timeout=8000)  # tras marcar se ofrece mover las facturas de OneDrive
        envs = page.evaluate("window.__mock.db.gestoria_envios.map(e => e.periodo).sort()")
        check(envs == ["2026-10", "2026-11", "2026-12"], f"un envío por cada mes del trimestre {envs}")
        check(page.evaluate("window.__mock.db.gastos.filter(x => ['g1','g3','g6'].includes(x.id)).every(x => x.fiscontal === 'True')"), "los gastos enviados quedan marcados")
        check(page.evaluate("window.__mock.db.gastos.find(x => x.id === 'g5').fiscontal !== 'True'"), "el gasto sin factura NO se marca como enviado")
        check(page.evaluate("window.__mock.db.gastos.find(x => x.id === 'g4').fiscontal") == "False", "el gasto anterior no confirmado sigue sin enviar")
        expect(page.locator(".gestoria-grid .pill").first).to_have_text(re.compile("Enviado"))
        page.screenshot(path=str(TEST / "shots" / "gestoria_ui.png"), full_page=True) if (TEST / "shots").exists() else None
        # (las fuentes de Google se bloquean a propósito: por eso se ignora «Failed to load resource»)
        # tras marcar como enviado se ofrece mover las facturas de OneDrive: se cierra
        dlg = page.get_by_role("alertdialog")
        expect(dlg).to_contain_text("Mover facturas")
        dlg.get_by_role("button", name="Cancelar").click()
        check(True, "tras marcar como enviado se ofrece mover las facturas de OneDrive")
        print("8. marcar los anteriores como ya enviados sin enviarlos")
        page.get_by_role("button", name="Revisar…").click()
        dlg = page.get_by_role("alertdialog")
        dlg.get_by_role("combobox").select_option("enviados")
        dlg.get_by_role("checkbox").first.check()
        dlg.get_by_role("button", name="Aplicar a los marcados").click()
        expect(page.locator(".checklist")).to_contain_text("Sin gastos sin enviar de trimestres anteriores")
        check(True, "los anteriores marcados como ya enviados dejan de avisar")
        check(not [e for e in errores if "favicon" not in e and "Failed to load resource" not in e], f"sin errores en la consola {errores}")
        b.close()
    print(f"\nTODO OK ({ok} comprobaciones)")
finally:
    srv.terminate()
