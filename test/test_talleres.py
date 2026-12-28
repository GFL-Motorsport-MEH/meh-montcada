import os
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
        # ficha del taller: nombre, nota, materiales en lista (cantidad, material, dónde, tipo, comprado), enlace y foto; todo editable
        dr.locator("input[aria-label='Nombre del taller']").fill("Finger Paint"); dr.locator("input[aria-label='Nombre del taller']").dispatch_event("change"); page.wait_for_timeout(400)
        check(any(f["nombre"] == "Finger Paint" and f["edicion"] == 2 and f["nivel"] == 1 and f["unidad"] == "1" for f in db(page, "ac_taller_fichas")), "ficha: nombre del taller guardado (edición + nivel + unidad + taller)")
        dr.locator("summary", has_text="Añadir nota").click(); dr.locator(".ac-tall-add select").first.select_option("cuidado"); dr.locator(".ac-tall-add textarea").fill("Cuidado con la pintura de dedos")
        dr.get_by_role("button", name="Añadir nota").click(); page.wait_for_timeout(400)
        dr.locator("input[aria-label='Cantidad nueva']").fill("10"); dr.locator("input[aria-label='Material nuevo']").fill("Cartulinas"); dr.locator("input[aria-label='Lugar nuevo']").fill("Papelería")
        dr.locator("button[aria-label='Añadir material']").click(); page.wait_for_timeout(400)
        fila = dr.locator(".ac-tall-mats tbody tr:not(.nueva)").first
        fila.locator("input[type=checkbox]").check(); page.wait_for_timeout(400)
        dr.locator(".ac-tall-mats tbody tr:not(.nueva)").first.locator("input[aria-label='Dónde se compra']").fill("Amazon"); dr.locator(".ac-tall-mats tbody tr:not(.nueva)").first.locator("input[aria-label='Dónde se compra']").dispatch_event("change"); page.wait_for_timeout(400)
        check(any(n["tipo"] == "cuidado" and n["edicion"] == 2 and n["nivel"] == 1 and n["unidad"] == "1" for n in db(page, "ac_taller_notas")), "notas de un taller (unidad + taller + nivel + edición)")
        check(any(m["material"] == "Cartulinas" and m["cantidad"] == "10" and m["lugar"] == "Amazon" and m["edicion"] == 2 for m in db(page, "ac_taller_materiales")) and len(db(page, "ac_taller_compras")) == 1, "materiales en lista con cantidad y lugar (editable) y marcar comprado")
        dr.locator(".ac-tall-notas textarea").first.fill("Cuidado con la pintura de dedos (bata)"); dr.locator(".ac-tall-notas textarea").first.dispatch_event("change"); page.wait_for_timeout(400)
        check(any(n["texto"] == "Cuidado con la pintura de dedos (bata)" for n in db(page, "ac_taller_notas")), "las notas se editan")
        dr.get_by_role("button", name=re.compile("Enlace")).click(); dr.locator("input[aria-label='Enlace']").fill("youtube.com/watch?v=abc"); dr.locator("input[aria-label='Texto del enlace']").fill("Vídeo")
        dr.locator(".ac-tall-add.fila").get_by_role("button", name="Añadir").click(); page.wait_for_timeout(400)
        import zlib, struct
        def _png(w=30, h=20):
            ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
            raw = b"".join(b"\x00" + b"\xe0\x70\x9a" * w for _ in range(h))
            return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")
        fpng = SHOTS.parent / "taller.png"; fpng.write_bytes(_png())
        dr.locator("input[aria-label='Añadir fotos del taller']").set_input_files(str(fpng)); page.wait_for_timeout(900)
        fi = next(f for f in db(page, "ac_taller_fichas") if f["nombre"] == "Finger Paint")
        check(fi["enlaces"] == [{"url": "https://youtube.com/watch?v=abc", "texto": "Vídeo"}] and len(fi["fotos"]) == 1 and dr.locator(".ac-tall-foto img").count() == 1, "enlace y foto (con miniatura)")
        page.screenshot(path=str(SHOTS / "ac_talleres_ficha.png"), full_page=True)
        dr.get_by_role("button", name="Cerrar", exact=True).last.click(); page.wait_for_timeout(400)
        # alergias en Cooking: un alumno de Level 3 con alergia, en un grupo Kids que tiene clase el día del taller de cooking
        coc = sorted([x for x in db(page, "ac_talleres_plan") if x["variante"] == "academia" and x["nivel"] == 3 and x["taller"] == "cooking"], key=lambda x: x["fecha"])[0]
        dia = _dt.date.fromisoformat(coc["fecha"]).weekday() + 1
        page.evaluate("""([dia, cid]) => { const d = window.__mock.db;
          d.ac_alumnos.push({ id: 'alg1', nombre: 'Lucía', apellidos: 'Prueba', estado: 'inscrito', intolerancias: 'Gluten' }, { id: 'alg2', nombre: 'Pau', apellidos: 'Sano', estado: 'inscrito', intolerancias: 'No tiene' });
          d.ac_grupos.push({ id: 'gk3', curso_id: cid, nombre: 'KIDS L3', modalidad: 'Kids', nivel: 'Level 3', activo: true });
          d.ac_sesiones.push({ id: 'sk3', grupo_id: 'gk3', dia, hora_inicio: '17:00', hora_fin: '18:00' });
          d.ac_alumno_grupo.push({ id: 'ag1', grupo_id: 'gk3', alumno_id: 'alg1', fecha_alta: '2020-01-01', fecha_baja: null, dias: null }, { id: 'ag2', grupo_id: 'gk3', alumno_id: 'alg2', fecha_alta: '2020-01-01', fecha_baja: null, dias: null }); }""", [dia, coc["curso_id"]])
        page.evaluate("() => import('/js/academia/api.js').then((m) => m.invalidar())")
        page.get_by_role("tab", name="Calendario", exact=True).click() if page.get_by_role("tab", name="Calendario", exact=True).count() else None
        page.get_by_role("tab", name="🎨 Talleres").click(); page.wait_for_timeout(800)
        page.get_by_role("tab", name="Level 3", exact=True).click(); page.wait_for_timeout(500)
        cel = page.locator(f".ac-tall-d[data-fecha='{coc['fecha']}']")
        check(cel.locator(".ac-tall-al").count() == 1, "el día de Cooking con alergias se marca con ⚠")
        cel.click(); page.wait_for_timeout(500)
        dr = page.locator(".drawer").last
        txt = dr.locator(".ac-tall-alerg").inner_text()
        check("Lucía Prueba (Gluten)" in txt and "Pau" not in txt and dr.locator(".ac-tall-receta").count() == 0 and dr.locator(".ac-tall-pack").count() == 0, "ficha de Cooking: alergias de los alumnos de ese día (sin «No tiene»), sin receta y sin pack")
        dr.get_by_role("button", name="Cerrar", exact=True).last.click(); page.wait_for_timeout(400)
        lunC = _dt.date.fromisoformat(coc["fecha"]) - _dt.timedelta(days=_dt.date.fromisoformat(coc["fecha"]).weekday())
        page.locator("button[data-g='reunion']").click(); page.wait_for_timeout(400)
        page.locator(".ac-tall-reunion input[type=date]").fill(lunC.isoformat()); page.locator(".ac-tall-reunion input[type=date]").dispatch_event("change"); page.wait_for_timeout(500)
        check("Lucía Prueba (Gluten)" in page.locator(".ac-tall-alerg-sem").inner_text(), "vista semanal: alergias de Cooking de la semana")
        page.screenshot(path=str(SHOTS / "ac_talleres_semana.png"), full_page=True)
        page.locator("button[data-g='reunion']").click(); page.wait_for_timeout(400)
        page.locator(".ac-tall-reunion input[type=date]").fill(lun.isoformat()); page.locator(".ac-tall-reunion input[type=date]").dispatch_event("change"); page.wait_for_timeout(500)
        check(page.locator(".ac-tall-grupo").count() == 10 and "Cartulinas" in page.locator(".ac-tall-compra input.ac-comp-mat").evaluate_all("els => els.map(e => e.value).join(' ')"), "semana: los talleres de la semana elegida con su ficha y la lista de la compra")
        check(page.locator(".ac-tall-semnivel").count() >= 1 and page.locator(".ac-comp-sug tbody.ac-comp-sec").count() >= 1, "semana: talleres por nivel y lista de la compra por taller")
        secs = page.locator(".ac-comp-sug tbody.ac-comp-sec")
        check(secs.count() == 2 and page.locator(".ac-comp-taller").count() == 0, "una sola lista: los talleres con algo que comprar (y «Otros»)")
        sec = secs.first
        sec.locator("input.ac-comp-n").fill("3"); sec.locator("input.ac-comp-n").dispatch_event("change"); page.wait_for_timeout(300)
        fila = page.locator(".ac-comp-sug tbody.ac-comp-sec").first.locator("tr").nth(1)
        check(fila.locator("input.ac-comp-total").input_value() == "30", "al poner los grupos, el total se calcula al lado (10 × 3)")
        fila.locator("input.ac-comp-num").first.fill("12"); fila.locator("input.ac-comp-num").first.dispatch_event("change"); page.wait_for_timeout(300)
        fila = page.locator(".ac-comp-sug tbody.ac-comp-sec").first.locator("tr").nth(1)
        check(fila.locator("input.ac-comp-total").input_value() == "36", "y se actualiza al cambiar la cantidad para 1 grupo (12 × 3)")
        check(any(m["material"] == "Cartulinas" and m["cantidad"] == "10" for m in db(page, "ac_taller_materiales")), "cambiar la lista de la semana no cambia los materiales del taller")
        fila.locator("input.ac-comp-total").fill("40"); fila.locator("input.ac-comp-total").dispatch_event("change"); page.wait_for_timeout(300)
        fila = page.locator(".ac-comp-sug tbody.ac-comp-sec").first.locator("tr").nth(1)
        fila.locator("input.ac-comp-lug").fill("Papelería"); fila.locator("input.ac-comp-lug").dispatch_event("change"); page.wait_for_timeout(300)
        page.locator("input[aria-label='Añadir a la lista de la compra']").fill("Pilas AA"); page.locator("button[aria-label='Añadir a otros']").click(); page.wait_for_timeout(300)
        opciones = page.locator(".ac-comp-sug select").first.locator("option").all_inner_texts()
        check(opciones == ["unidades", "g", "kg", "L", "ml"], "unidades: solo unidades, g, kg, L y ml")
        fila = page.locator(".ac-comp-sug tbody.ac-comp-sec").first.locator("tr").nth(1)
        check(fila.locator("input.ac-comp-total").input_value() == "40" and fila.locator("input.ac-comp-lug").input_value() == "Papelería" and page.locator(".ac-comp-sug input[value='Pilas AA'], .ac-comp-sug .ac-comp-mat").count() >= 1, "el total y dónde se pueden cambiar a mano y se recuerdan")
        page.screenshot(path=str(SHOTS / "ac_talleres_reunion.png"), full_page=True)
        # listado de todos los talleres (sin días): filtros y ficha
        page.locator("button[data-g='listado']").click(); page.wait_for_timeout(400)
        check(page.locator(".ac-lis-card").count() >= 1, "listado: todos los talleres de la edición, sin calendario (tarjetas)")
        page.screenshot(path=str(SHOTS / "ac_talleres_listado.png"), full_page=True)
        page.locator(".ac-tall-listado").locator("..").locator("input[type=search]").fill("Cartulinas"); page.wait_for_timeout(300)
        n1 = page.locator(".ac-lis-card").count()
        check(n1 >= 1 and n1 < page.evaluate("() => 9999"), "el buscador encuentra por material")
        page.locator(".ac-lis-card").first.click(); page.wait_for_timeout(400)
        check(page.locator(".drawer").last.locator(".ac-tall-ficha").count() == 1, "clic en el listado abre la ficha del taller")
        page.locator(".drawer").last.get_by_role("button", name="Cerrar", exact=True).last.click(); page.wait_for_timeout(300)
        page.locator(".ac-tall-listado").locator("..").locator("input[type=search]").fill(""); page.wait_for_timeout(200)
        # la semana de «Talleres» y la de «Parrilla semanal» van juntas
        page.locator("button[data-g='reunion']").click(); page.wait_for_timeout(300)
        page.get_by_role("button", name="Siguiente →").click(); page.wait_for_timeout(300)
        sem = page.locator(".ac-tall-semana").inner_text()
        page.locator("button[data-g='parrilla']").click(); page.wait_for_timeout(300)
        check(page.locator(".ac-tall-semana").inner_text() == sem, "Parrilla semanal enseña la misma semana que Talleres")
        page.locator(".ac-par-tabla .ac-tall-chip").first.hover(); page.wait_for_timeout(200)
        check(page.locator(".ac-tall-pop .ac-tall-prev").count() == 1, "parrilla: al pasar el ratón se ve la ficha del taller")
        page.mouse.move(0, 0); page.wait_for_timeout(100)
        page.get_by_role("button", name="← Anterior").click(); page.wait_for_timeout(300)
        sem2 = page.locator(".ac-tall-semana").inner_text()
        page.locator("button[data-g='reunion']").click(); page.wait_for_timeout(300)
        check(page.locator(".ac-tall-semana").inner_text() == sem2 and sem2 != sem, "y al moverse en la parrilla también se mueve Talleres")
        # días de taller (viernes y extraescolares)
        page.get_by_role("button", name=re.compile("Días de taller")).click(); page.wait_for_timeout(300)
        dr = page.locator(".drawer").last
        dr.locator("select").first.select_option("1"); dr.get_by_role("button", name="Guardar").click(); page.wait_for_timeout(400)
        cfg = db(page, "ac_talleres_config")[0]["config"]["dias"]
        check(cfg["viernes"] == 1 and any(e["nombre"] == "Elvira" and e["dia"] == "1" for e in cfg["extra"]) and any(e["nombre"] == "Mas Rampinyó" and e["dia"] == "normal" for e in cfg["extra"]), "días de taller: viernes y extraescolares configurables")
        # imprimir solo la lista de la compra
        page.locator("button[data-g='reunion']").click(); page.wait_for_timeout(300)
        page.evaluate("() => { window.print = () => {}; }")
        page.get_by_role("button", name="🖨 Imprimir lista de la compra").click(); page.wait_for_timeout(300)
        check(page.evaluate("() => document.body.classList.contains('imp-compra')"), "imprimir la lista de la compra")
        if os.environ.get("PDF"): page.pdf(path=str(SHOTS / "talleres_compra.pdf"), format="A4", print_background=True)
        page.evaluate("() => window.dispatchEvent(new Event('afterprint'))"); page.wait_for_timeout(200)
        page.evaluate("() => document.body.classList.add('imp-talleres', 'imp-talleres-vista')")
        if os.environ.get("PDF"): page.pdf(path=str(SHOTS / "talleres_semana.pdf"), format="A4", landscape=True, print_background=True)
        page.evaluate("() => document.body.classList.remove('imp-talleres', 'imp-talleres-vista')")
        # cosas a revisar
        page.get_by_role("button", name=re.compile("Cosas a revisar")).click(); page.wait_for_timeout(400)
        dr = page.locator(".drawer").last
        dr.locator("input[aria-label='Nueva cosa a revisar']").fill("Revisar el pack de L2 u2"); dr.get_by_role("button", name="Añadir").click(); page.wait_for_timeout(400)
        check([x["texto"] for x in db(page, "ac_talleres_revisar")] == ["Revisar el pack de L2 u2"] and "Pendientes (1)" in dr.inner_text(), "cosas a revisar: se añade a la lista")
        dr.locator(".ac-revisar-fila input[type=checkbox]").first.check(); page.wait_for_timeout(400)
        check(db(page, "ac_talleres_revisar")[0]["hecho"] is True and "Revisadas (1)" in dr.inner_text(), "y se marca como revisada")
        dr.get_by_role("button", name="Cerrar", exact=True).last.click(); page.wait_for_timeout(300)
        page.locator("button[data-g='kids']").click(); page.wait_for_timeout(300)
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
