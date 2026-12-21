"""ALUMNOS · Business y prueba online con Supabase y servidor simulados.  Uso: python3 test/test_business_ui.py"""
import json, subprocess, sys, time, pathlib, re
exec(compile(open(pathlib.Path(__file__).parent / 'test_alumnos.py').read().split("try:\n    with sync_playwright")[0].replace('8768', '8779'), 'base', 'exec'))
defi = json.loads(re.search(r"\$j\$(.*?)\$j\$", (ROOT / "supabase/migrations/0196_business_pruebas.sql").read_text(), re.S).group(1))
srv2 = subprocess.Popen([sys.executable, "-m", "http.server", "8780", "--bind", "127.0.0.1"], cwd=ROOT / "forms", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
EXTRA = """; const m2 = window.__mock.db;
  m2.al_business.push({ id: 'b1', alumno_id: 'a1', empresa: 'ACME', inicio: '2026-09-07', anios: 2, sesiones_anio: 70, min_fundae: 75, min_empresa: 85, valoraciones: {}, hojas: [] });
  m2.al_business_pruebas.push({ id: 'pz', clave: 'b2-inicial', titulo: 'Prueba inicial B2', activa: true, definicion: %s });
  m2.al_business_intentos.push({ id: 'i1', business_id: 'b1', alumno_id: 'a1', prueba_id: 'pz', anio: 1, momento: 'inicial', token: 't1', estado: 'entregada', redaccion: 'Dear client', puntos: { uoe: 11, read: 5, listen: 4 }, respuestas: { u1: 2, u2: 3 }, rubricas: {}, propuesta: { writing: [3, 2, 2, 2], comentario: 'Correcto' } });
  m2.al_business_sesiones.push({ id: 'z1', business_id: 'b1', alumno_id: 'a1', fecha: '2026-09-07', crm: true, firmada: null }, { id: 'z2', business_id: 'b1', alumno_id: 'a1', fecha: '2026-09-09', crm: false, firmada: null });
}""" % json.dumps(defi)
SEMILLA = SEMILLA.rstrip()[:-1] + EXTRA
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = abrir(b, ruta="al_business")
        pg.get_by_text("ACME").click(); pg.wait_for_timeout(700)
        main = pg.locator("main")
        check("Informe de progreso · Ana García" in main.inner_text(), "abre el informe")
        check("50 %" in pg.locator(".bs-tile").nth(3).inner_text(), "asistencia 50 %")
        pg.get_by_role("button", name="Corregir").click()
        pg.get_by_role("button", name="Usar esta nota").click()
        check(pg.locator(".drawer select").nth(0).input_value() == "3", "aplica la nota propuesta")
        pg.get_by_label("Texto corregido").fill("Dear client,")
        sels = pg.locator(".drawer select")
        for i, v in enumerate([3, 2, 2, 2, 3, 3, 2, 2]): sels.nth(i).select_option(str(v))
        pg.locator(".drawer button", has_text="Guardar").click(); pg.wait_for_timeout(800)
        i1 = db(pg, "al_business_intentos")[0]
        check(i1["estado"] == "corregida" and i1["puntos"]["writing"] == 9 and i1["puntos"]["speaking"] == 10, f"guarda la corrección {i1['puntos']}")
        check("53 %" in pg.locator(".bs-tile").nth(0).inner_text(), "el nivel inicial se actualiza solo")
        check(pg.locator(".bs-graf circle").count() == 1, "el gráfico se dibuja")
        pg.get_by_label("Firma 2026-09-07").select_option("si"); pg.wait_for_timeout(600)
        check(db(pg, "al_business_sesiones")[0]["firmada"] is True, "guarda la firma")
        pg.get_by_label("Mínimo exigido por la empresa").fill("90"); pg.get_by_label("Mínimo exigido por la empresa").press("Tab"); pg.wait_for_timeout(700)
        check(db(pg, "al_business")[0]["min_empresa"] == 90 and "empresa 90 %" in main.inner_text(), "mínimo editable")
        check(db(pg, "al_business_intentos")[0]["correccion"] == "Dear client,", "guarda la corrección escrita")
        pg.get_by_role("button", name="Resultados").first.click()
        pg.get_by_role("button", name="Ver examen respondido").click(); pg.wait_for_timeout(500)
        t = main.inner_text(); check("✓ Correcta" in t and "✗ Incorrecta" in t and "Texto corregido" in t, "examen corregido")
        pg.get_by_role("button", name="← Volver").click(); pg.wait_for_timeout(700)
        pg.get_by_role("button", name="Editar").click()
        pg.get_by_label("Enunciado u1", exact=True).fill("Nueva pregunta"); pg.get_by_label("Correcta u1 B").check()
        pg.locator(".drawer button", has_text="Guardar").click(); pg.wait_for_timeout(800)
        u1 = db(pg, "al_business_pruebas")[0]["definicion"]["uoe"][0]
        check(u1["q"] == "Nueva pregunta" and u1["k"] == 1, f"edita la prueba {u1}")
        pg.get_by_role("button", name="Vista previa").last.click(); pg.wait_for_timeout(500)
        check("Nueva pregunta" in main.inner_text(), "vista previa")
        pg.emulate_media(media="print"); pg.evaluate("document.body.classList.add('bs-imp')"); pg.pdf(path="/tmp/examen.pdf", format="A4", margin={"top": "12mm", "bottom": "12mm", "left": "12mm", "right": "12mm"})
        pg.emulate_media(media="screen"); pg.evaluate("document.body.classList.remove('bs-imp')")
        pg.get_by_role("button", name="← Volver").click(); pg.wait_for_timeout(700)
        pg.locator("input[type=file][accept='.png']").set_input_files("/home/claude/out/Sello y firma MEH.png"); pg.wait_for_timeout(900)
        check(any("sello-firma.png" in u for u in pg.evaluate("window.__mock.uploads || []")), "sube el sello y firma")
        pg.screenshot(path="/tmp/business.png", full_page=True)
        pg.emulate_media(media="print"); pg.evaluate("document.body.classList.add('bs-imp')"); pg.pdf(path="/tmp/business.pdf", format="A4", margin={"top": "12mm", "bottom": "12mm", "left": "10mm", "right": "10mm"})

        print("prueba online")
        q = b.new_page(viewport={"width": 420, "height": 900})
        enviados = []
        publica = {"titulo": "Prueba inicial", "nombre": "Ana", "writing": defi["writing"], "uoe": defi["uoe"], "read": defi["read"], "listen": defi["listen"]}
        def fn(r):
            if r.request.method == "POST": enviados.append(r.request.post_data_json); r.fulfill(json={"ok": True}, headers={"Access-Control-Allow-Origin": "*"})
            else: r.fulfill(json=publica, headers={"Access-Control-Allow-Origin": "*"})
        q.route("**/functions/v1/prueba-nivel*", fn)
        q.on("pageerror", lambda e: errores.append(str(e)))
        q.goto("http://127.0.0.1:8780/prueba.html?t=abc"); q.wait_for_timeout(900)
        check(q.locator("fieldset").count() == 28 and "Listening" not in q.locator("h2").all_inner_texts().__str__(), "28 preguntas, sin listening")
        q.locator("fieldset").nth(0).locator("input").nth(1).check(); q.locator("textarea").fill("Hello there client")
        q.screenshot(path="/tmp/prueba.png")
        q.get_by_role("button", name="Send my test").click(); q.get_by_role("button", name="Send my test").click(); q.wait_for_timeout(700)
        check(enviados and enviados[0]["respuestas"] == {"u1": 1} and "Thank you" in q.inner_text("body"), "envía las respuestas")
        check(not errores, f"sin errores de página {errores}")
    print(f"\n{ok} comprobaciones OK")
finally:
    srv.terminate(); srv2.terminate()
