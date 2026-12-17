"""Prueba del calendario de TALLERES (Calendario → Talleres) con un Supabase simulado (sin red ni datos reales).
Uso:  python3 test/test_talleres.py
"""
import json, re, subprocess, sys, time, pathlib, tempfile
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
SHOTS = TEST / "shots"; SHOTS.mkdir(exist_ok=True)
URL = "http://127.0.0.1:8767/"
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
XLSX = re.compile(r"https://cdn\.jsdelivr\.net/npm/xlsx@.*")

srv = subprocess.Popen([sys.executable, "-m", "http.server", "8767", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
errores, ok = [], 0
def check(cond, msg):
    global ok
    if not cond: raise AssertionError(msg)
    ok += 1; print("  ok:", msg)
def db(page, tabla): return page.evaluate("t => window.__mock.db[t]", tabla)
def ir(page, ruta):
    page.evaluate("r => { window.location.hash = '#/' + r }", ruta)
    page.wait_for_timeout(350)
    expect(page.locator(".loading")).to_have_count(0, timeout=8000)

try:
    with sync_playwright() as p:
        try: b = p.chromium.launch()
        except Exception: b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
        page = b.new_page(viewport={"width": 1280, "height": 900})
        page.route(SUPA, lambda r: r.fulfill(path=str(TEST / "mock-supabase-academia.js"), content_type="application/javascript"))
        page.route(XLSX, lambda r: r.fulfill(path=str(TEST / "mock-xlsx.js"), content_type="application/javascript"))
        page.route(re.compile(r"https://calendar\.google\.com/.*"), lambda r: r.abort())
        page.route(re.compile(r"https://fonts\.(googleapis|gstatic)\.com/.*"), lambda r: r.abort())
        page.on("console", lambda m: errores.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errores.append(str(e)))
        page.on("dialog", lambda d: d.accept())

        print("talleres")
        page.goto(URL + "#/ac_calendario")
        expect(page.get_by_role("heading", name=re.compile("Calendario ·"))).to_be_visible(timeout=10000)
        page.wait_for_timeout(500)
        # talleres: generar con el asistente, ficha de un taller (notas + lista de la compra), reunión y cambio que recalcula lo que viene detrás
        import datetime as _dt
        ycur = int(re.search(r"(\d{4})\.\d{2}", page.locator(".section-head h2").first.inner_text()).group(1))
        lun = _dt.date(ycur, 9, 1) + _dt.timedelta(days=(7 - _dt.date(ycur, 9, 1).weekday()) % 7 + 7)  # 2º lunes de septiembre
        page.evaluate("""([f, y]) => { const d = window.__mock.db; const c = d.cursos.find((x) => x.nombre.startsWith(String(y)));
          d.ac_calendario_marcas.push({ id: 'ic1', curso_id: c.id, fecha: f, tipo: 'inicio_clases', nombre: 'Inicio' }, { id: 'fe1', curso_id: c.id, fecha: (y + 1) + '-01-01', tipo: 'festivo', nombre: 'Año Nuevo' },
            ...[0, 1, 2, 3, 4, 7, 8, 9, 10, 11, 14, 15, 16].map((i) => { const g = new Date(Date.UTC(y, 11, 21 + i)); return { id: 'v' + i, curso_id: c.id, fecha: g.toISOString().slice(0, 10), tipo: 'vacaciones', nombre: 'Navidad' }; })); }""", [lun.isoformat(), ycur])
        page.evaluate("() => import('/js/academia/api.js').then((m) => m.invalidar())")
        page.get_by_role("tab", name="🎨 Talleres").click(); page.wait_for_timeout(700)
        check(page.locator(".banner", has_text="todavía no tiene calendario de talleres").count() == 1, "talleres: si el curso no tiene calendario, se ofrece generarlo")
        page.get_by_role("button", name="⚙️ Generar calendario de talleres").click(); page.wait_for_timeout(500)
        dr = page.locator(".drawer").last
        check(dr.locator("label.field", has_text="Comienzo de las clases").locator("input").input_value() == lun.isoformat(), "el asistente coge el comienzo de clases del calendario")
        dr.locator("label.field", has_text="Edición de libros").locator("select").select_option("2")
        hal = _dt.date(ycur, 10, 14); xmas = _dt.date(ycur, 12, 2)
        hal = hal + _dt.timedelta(days=(2 - hal.weekday()) % 7); xmas = xmas + _dt.timedelta(days=(2 - xmas.weekday()) % 7)  # miércoles
        todos = dr.locator(".ac-fila.small", has_text="Poner a todos").locator("input[type=date]")
        for i, v in enumerate([hal, hal + _dt.timedelta(days=16), xmas, xmas + _dt.timedelta(days=16)]):
            todos.nth(i).fill(v.isoformat()); todos.nth(i).dispatch_event("change")
        check(dr.locator(".ac-tall-esp tbody tr").count() == 5 and dr.locator(".ac-tall-esp tbody tr").nth(4).locator("input[type=date]").first.input_value() == hal.isoformat(), "Halloween y Christmas: inicio, taller y fin por nivel (con «poner a todos»)")
        dr.locator(".ac-tall-esp tbody tr").nth(1).locator("input[type=date]").nth(1).fill((hal + _dt.timedelta(days=6)).isoformat())  # L2: Halloween más corto
        dr.locator(".ac-tall-esp tbody tr").nth(1).locator("select").first.select_option("arts")  # y empieza en Arts
        page.get_by_role("button", name="👁 Vista previa").click(); page.wait_for_timeout(400)
        check(dr.locator(".ac-tall-prev tbody tr").count() == 5 and "veces coinciden dos niveles" in dr.locator(".ac-tall-prev").inner_text(), "vista previa: los 5 niveles y aviso de aulas repetidas (L2 empieza Halloween en Arts como L1)")
        page.get_by_role("button", name="Generar", exact=True).click(); page.wait_for_timeout(400)
        page.locator(".overlay.modal-center").get_by_role("button", name="Seguir").click(); page.wait_for_timeout(1500)
        pl = [x for x in db(page, "ac_talleres_plan") if x["variante"] == "academia"]
        check(len(pl) > 500, "se genera la rotación de los 5 niveles")
        check(any(x["unidad"].endswith("/H") for x in pl) and any(x["unidad"].endswith("/C") for x in pl), "con unidades de Halloween y Christmas")
        h2 = sorted([x for x in pl if x["nivel"] == 2 and x["unidad"].endswith("/H")], key=lambda x: x["fecha"])
        h1 = [x for x in pl if x["nivel"] == 1 and x["unidad"].endswith("/H")]
        check(h2 and h2[0]["taller"] == "arts" and h2[-1]["fecha"] <= (hal + _dt.timedelta(days=6)).isoformat() and len(h1) > len(h2), "cada nivel con sus fechas y su taller de inicio en Halloween")
        check(not [x for x in db(page, "ac_talleres_plan") if x["variante"] != "academia"], "Elvira no se genera si no se marca (se hace a mano)")
        check([c["edicion"] for c in db(page, "ac_talleres_config")] == [2], "se guarda la configuración con la edición")
        for ancho in (1750, 1280):
            page.set_viewport_size({"width": ancho, "height": 900}); page.wait_for_timeout(300)
            mes = page.locator(".ac-tall-mes").first; caja = mes.bounding_box(); l5 = mes.locator("thead th").last.bounding_box()
            fila = [round(b["y"]) for b in [x.bounding_box() for x in page.locator(".ac-tall-mes").all()[:4]]]
            check(l5["x"] + l5["width"] <= caja["x"] + caja["width"] + 1 and mes.locator("thead th").last.inner_text().strip() == "L5", f"a {ancho}px se ven los 5 niveles en cada mes")
            if ancho == 1750:
                check(fila[0] == fila[1] == fila[2] and fila[3] > fila[0], "3 meses por fila")
                page.screenshot(path=str(SHOTS / "ac_talleres_todos.png"))
        page.get_by_role("tab", name="Level 1", exact=True).click(); page.wait_for_timeout(500)
        page.locator(".ac-tall-unidades button.ac-tall-chip").first.click(); page.wait_for_timeout(400)
        dr = page.locator(".drawer").last
        dr.locator("summary", has_text="Añadir nota").click(); dr.locator(".ac-tall-add select").first.select_option("cuidado"); dr.locator(".ac-tall-add textarea").fill("Cuidado con la pintura de dedos")
        dr.get_by_role("button", name="Añadir nota").click(); page.wait_for_timeout(400)
        dr.locator("summary", has_text="Añadir a la lista").click(); dr.locator(".ac-tall-add.fila input[type=text]").first.fill("Cartulinas"); dr.get_by_role("button", name="Añadir", exact=True).click(); page.wait_for_timeout(400)
        dr.locator(".ac-tall-mat-l input[type=checkbox]").first.check(); page.wait_for_timeout(400)
        check(any(n["tipo"] == "cuidado" and n["edicion"] == 2 and n["nivel"] == 1 and n["unidad"] == "1" for n in db(page, "ac_taller_notas")), "notas de un taller (unidad + taller + nivel + edición)")
        check(any(m["material"] == "Cartulinas" and m["edicion"] == 2 for m in db(page, "ac_taller_materiales")) and len(db(page, "ac_taller_compras")) == 1, "lista de la compra del taller y marcar comprado")
        dr.get_by_role("button", name="Cerrar", exact=True).last.click(); page.wait_for_timeout(400)
        page.get_by_role("tab", name="📋 Reunión").click(); page.wait_for_timeout(400)
        page.locator(".ac-tall-reunion input[type=date]").fill(lun.isoformat()); page.locator(".ac-tall-reunion input[type=date]").dispatch_event("change"); page.wait_for_timeout(500)
        check(page.locator(".ac-tall-grupo").count() == 10 and "Cartulinas" in page.locator(".ac-tall-compra").inner_text(), "reunión: los talleres de la semana elegida con notas y lista de la compra")
        page.screenshot(path=str(SHOTS / "ac_talleres_reunion.png"), full_page=True)
        page.get_by_role("tab", name="Level 2", exact=True).click(); page.wait_for_timeout(500)
        f2 = (lun + _dt.timedelta(days=21)).isoformat()
        antes = next(x for x in db(page, "ac_talleres_plan") if x["nivel"] == 2 and x["fecha"] == f2 and x["variante"] == "academia")
        otro = next(t for t in ["arts", "cooking", "drama", "science", "writers"] if t != antes["taller"])
        page.locator(f".ac-tall-d[data-fecha='{f2}']").click(); page.wait_for_timeout(400)
        page.get_by_role("button", name=re.compile("Cambiar el")).click(); page.wait_for_timeout(400)
        dr = page.locator(".drawer").last
        dr.locator("select").first.select_option(otro); dr.locator("input[name=tall-modo][value=detras]").check()
        dr.get_by_role("button", name="Guardar").click(); page.wait_for_timeout(500)
        rv = page.locator(".drawer").last
        check(rv.locator(".ac-tall-choques").count() == 1, "al recalcular avisa de los días con el aula ocupada por otro nivel")
        rv.get_by_role("button", name="Aplicar el cambio").click(); page.wait_for_timeout(300)
        page.locator(".overlay.modal-center").get_by_role("button", name="Sí, cambiar").click(); page.wait_for_timeout(1200)
        l2 = sorted([x for x in db(page, "ac_talleres_plan") if x["nivel"] == 2 and x["variante"] == "academia" and x["fecha"] >= f2], key=lambda x: x["fecha"])
        check(l2[0]["taller"] == otro and l2[0]["unidad"] == antes["unidad"], "el día cambia de taller")
        check(len({x["taller"] for x in l2[:12]}) >= 3, "y la rotación de detrás se recalcula (doble confirmación)")
        page.screenshot(path=str(SHOTS / "ac_talleres.png"), full_page=True)
        print(f"\nOK ({ok} comprobaciones)")
finally:
    srv.terminate()
    if errores: print("errores consola:", errores[:5])
