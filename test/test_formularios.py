"""Prueba de la web pública de formularios (páginas, condicionales, nota) y del editor visual de la app.
Uso:  python3 test/test_formularios.py
"""
import json, re, subprocess, sys, time, pathlib, base64
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
TEST = ROOT / "test"
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
(pathlib.Path("/tmp") / "logo-test.png").write_bytes(PNG)
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
srvs = [subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"], cwd=ROOT / d, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for port, d in [(8771, "app"), (8772, "forms")]]
time.sleep(0.8)
ok = 0; errores = []
def check(cond, msg):
    global ok
    if not cond: raise AssertionError(msg)
    ok += 1; print("  ok:", msg)

DEF = {"slug": "pre", "titulo": "Prematrícula", "descripcion": "Lee **esto** y [pulsa aquí](https://example.com/info)\n\n- uno\n- dos", "imagen_cabecera": "https://img.test/logo.png",
       "config": {"color": "#d97706", "cabecera": "logo", "boton": "Reservar plaza"}, "campos": [
    {"id": "email", "tipo": "email", "etiqueta": "Correo", "requerido": True},
    {"id": "curso", "tipo": "radio", "etiqueta": "Curso", "requerido": True, "opciones": ["KIDS", "TEENS"]},
    {"id": "sec_k", "tipo": "seccion", "etiqueta": "Horarios KIDS", "ayuda": "Elige **días**", "si": {"campo": "curso", "op": "es", "valor": "KIDS"}},
    {"id": "dias", "tipo": "casillas", "etiqueta": "Días", "requerido": True, "opciones": ["Lunes", "Martes"]},
    {"id": "sec_t", "tipo": "seccion", "etiqueta": "Horarios TEENS", "si": {"campo": "curso", "op": "es", "valor": "TEENS"}},
    {"id": "nivel", "tipo": "select", "etiqueta": "Nivel", "requerido": True, "opciones": ["B1", "B2"]},
    {"id": "sec_f", "tipo": "seccion", "etiqueta": "Valoración"},
    {"id": "txt", "tipo": "info", "etiqueta": "Aviso", "ayuda": "Pago antes del **11 de mayo**."},
    {"id": "gusta", "tipo": "escala", "etiqueta": "Valora", "min": 1, "max": 5, "etiq_min": "Mal", "etiq_max": "Genial"},
    {"id": "porque", "tipo": "texto", "etiqueta": "¿Por qué?", "requerido": True, "si": {"campo": "gusta", "op": "es", "valor": "1|2"}},
]}
posts = []
def fn(route):
    r = route.request
    h = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json"}
    if r.method == "OPTIONS": return route.fulfill(status=204, headers=h)
    if r.method == "GET":
        if "slug=pre" in r.url: return route.fulfill(status=200, headers=h, body=json.dumps(DEF))
        return route.fulfill(status=404, headers=h, body=json.dumps({"error": "No existe"}))
    posts.append(json.loads(r.post_data)); route.fulfill(status=200, headers=h, body=json.dumps({"ok": True, "mensaje": "¡Plaza reservada!", "nota": {"puntos": 3, "max": 4}}))

try:
    with sync_playwright() as p:
        try: b = p.chromium.launch()
        except Exception: b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
        # ---------------- web pública ----------------
        pub = b.new_page(viewport={"width": 420, "height": 800})
        pub.route(re.compile(r"https://dpnacxuavulpyyaobuev\.supabase\.co/functions/v1/formulario.*"), fn)
        pub.route("https://img.test/**", lambda r: r.fulfill(body=PNG, content_type="image/png"))
        pub.on("pageerror", lambda e: errores.append(str(e)))
        print("1. web pública: páginas y condicionales")
        pub.goto("http://127.0.0.1:8772/?f=pre"); expect(pub.locator("h1")).to_have_text("Prematrícula", timeout=8000)
        check(pub.locator("img.cabecera.logo").count() == 1, "cabecera con logo")
        check(pub.locator(".sub strong").inner_text() == "esto" and pub.locator(".sub a").get_attribute("href") == "https://example.com/info" and pub.locator(".sub li").count() == 2, "texto con negrita, enlace y lista")
        check(pub.evaluate("getComputedStyle(document.querySelector('.fp-raiz')).getPropertyValue('--acento').trim()") == "#d97706", "color de acento")
        check(pub.get_by_text("Paso 1 de 2").count() == 1, "empieza en el paso 1 de 2 (las ramas Kids/Teens aún no cuentan)")
        pub.get_by_role("button", name="Siguiente").click()
        check("Completa: Correo" in pub.locator(".error").inner_text(), "obligatoria: avisa y no avanza")
        pub.get_by_label("Correo").fill("a@b.es"); pub.get_by_label("KIDS").check()
        pub.get_by_role("button", name="Siguiente").click()
        check(pub.get_by_role("heading", name="Horarios KIDS").is_visible() and pub.locator(".pagina:visible .md strong").inner_text() == "días", "rama KIDS: página con su título y texto")
        check(pub.get_by_text("Horarios TEENS").count() == 1 and not pub.get_by_text("Horarios TEENS").is_visible(), "la página TEENS queda oculta")
        check(pub.get_by_text("Paso 2 de 3").count() == 1, "al elegir KIDS el contador pasa a 3 pasos (solo cuenta las páginas que se ven)")
        pub.get_by_role("button", name="Atrás").click(); check(pub.get_by_label("Correo").is_visible(), "Atrás vuelve a la primera página")
        pub.get_by_role("button", name="Siguiente").click()
        pub.get_by_role("button", name="Siguiente").click(); check("Completa: Días" in pub.locator(".error").inner_text(), "obligatoria de la página KIDS")
        pub.get_by_label("Martes").check(); pub.get_by_role("button", name="Siguiente").click()
        check(pub.get_by_text("Pago antes del").is_visible() and pub.get_by_role("button", name="Reservar plaza").is_visible(), "última página: texto informativo y botón personalizado")
        check(not pub.get_by_label("¿Por qué?").is_visible(), "«¿Por qué?» oculta mientras no se valore bajo")
        pub.locator(".esc", has_text="2").click(); check(pub.get_by_label("¿Por qué?").is_visible(), "valorando 2 aparece «¿Por qué?»")
        pub.get_by_role("button", name="Reservar plaza").click(); check("Completa: ¿Por qué?" in pub.locator(".error").inner_text(), "la pregunta condicional visible es obligatoria")
        pub.locator(".esc", has_text="5").click(); check(not pub.get_by_label("¿Por qué?").is_visible(), "valorando 5 vuelve a ocultarse")
        pub.get_by_role("button", name="Reservar plaza").click(); pub.wait_for_timeout(400)
        check(len(posts) == 1 and posts[0]["datos"] == {"email": "a@b.es", "curso": "KIDS", "dias": ["Martes"], "gusta": 5}, f"se envía solo lo visible: {posts[0]['datos'] if posts else None}")
        check("¡Plaza reservada!" in pub.locator(".ok").inner_text() and "Tu nota: 3 / 4" in pub.locator(".ok").inner_text(), "mensaje final y nota")
        pub.goto("http://127.0.0.1:8772/?f=nada"); expect(pub.locator("h1")).to_have_text("Formulario no disponible", timeout=8000)
        check(True, "formulario inexistente: mensaje amable")
        pub.close()

        # ---------------- editor en la app ----------------
        page = b.new_page(viewport={"width": 1400, "height": 900})
        page.route(SUPA, lambda r: r.fulfill(path=str(TEST / "mock-supabase-academia.js"), content_type="application/javascript"))
        page.route(re.compile(r"https://fonts\.(googleapis|gstatic)\.com/.*"), lambda r: r.abort())
        page.route("https://img.test/**", lambda r: r.fulfill(body=PNG, content_type="image/png"))
        page.route(re.compile(r"https://calendar\.google\.com/.*"), lambda r: r.abort())
        page.on("console", lambda m: errores.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
        page.on("pageerror", lambda e: errores.append(str(e)))
        page.on("dialog", lambda d: d.accept("https://ejemplo.es/folleto"))
        db = lambda t: page.evaluate("t => window.__mock.db[t]", t)
        print("2. editor visual")
        page.goto("http://127.0.0.1:8771/#/ac_formularios"); page.wait_for_timeout(1500)
        check(page.locator(".fm-carpeta").count() >= 1, "la primera pantalla son las familias")
        page.locator(".fm-carpeta[data-familia='*']").click(); page.wait_for_timeout(300)
        page.get_by_role("button", name="+ Nuevo formulario").click(); page.locator(".fe-plantilla", has_text="en blanco").click(); page.wait_for_timeout(300)
        ajustes = page.locator(".fe-card").first
        ajustes.locator(".field", has_text="Título").locator("input").first.fill("Campamento de verano")
        check(ajustes.locator(".field", has_text="Dirección").locator("input").input_value() == "campamento-de-verano", "la dirección web se propone desde el título")
        with page.expect_file_chooser() as fc: page.get_by_role("button", name="Subir imagen / logo").click()
        fc.value.set_files("/tmp/logo-test.png"); page.wait_for_timeout(500)
        check(page.locator(".fe-mini img").count() == 1 and page.locator(".fe-previa img.cabecera").count() == 1, "la imagen de cabecera se sube y sale en la vista previa")
        ajustes.locator(".field", has_text="Texto de presentación").locator("textarea").fill("Verano **2026**")
        page.wait_for_timeout(400); check(page.locator(".fe-previa .sub strong").inner_text() == "2026", "la vista previa muestra la presentación con formato en vivo")
        P = page.locator(".fe-paleta")
        P.get_by_role("button", name="Correo electrónico").click(); page.locator(".fe-cuerpo .field", has_text="Pregunta").locator("input").first.fill("Correo de contacto")
        page.locator(".fe-cuerpo .fe-chk", has_text="Obligatoria").locator("input").check()
        P.get_by_role("button", name="Una opción (botones)").click(); page.locator(".fe-cuerpo .field", has_text="Pregunta").locator("input").first.fill("¿Eres alumno?")
        page.locator(".fe-cuerpo .field", has_text="Opciones").locator("textarea").fill("Sí\nNo")
        P.get_by_role("button", name="Varias opciones").click(); page.locator(".fe-cuerpo .field", has_text="Pregunta").locator("input").first.fill("Semanas")
        page.locator(".fe-cuerpo .field", has_text="Opciones").locator("textarea").fill("Semana 1\nDÍAS ESPORÁDICOS")
        P.get_by_role("button", name="Texto corto").click(); page.locator(".fe-cuerpo .field", has_text="Pregunta").locator("input").first.fill("Especifica los días")
        page.locator(".fe-cond .fe-chk input").first.check()
        cond = page.locator(".fe-cond")
        cond.locator("select").first.select_option(label="Semanas"); cond.locator(".fe-opts label", has_text="ESPOR").locator("input").check()
        page.wait_for_timeout(400)
        check(page.locator(".fe-previa").get_by_text("Especifica los días").count() == 1 and not page.locator(".fe-previa").get_by_text("Especifica los días").is_visible(), "vista previa: la pregunta condicional está oculta")
        page.locator(".fe-previa label", has_text="ESPORÁDICOS").locator("input").check(); check(page.locator(".fe-previa").get_by_text("Especifica los días").is_visible(), "vista previa: aparece al marcar «días esporádicos»")
        P.get_by_role("button", name="Nueva página").click(); page.locator(".fe-cuerpo .field", has_text="Título de la página").locator("input").fill("Extras")
        P.get_by_role("button", name="Texto informativo").click()
        ta = page.locator(".fe-cuerpo .field", has_text="Texto (admite").locator("textarea"); ta.fill("Precio")
        ta.select_text(); page.locator(".fe-cuerpo .fe-barra").get_by_role("button", name="N", exact=True).click()
        check(ta.input_value() == "**Precio**", "la barra de formato pone negrita")
        page.locator(".fe-cuerpo .fe-barra").get_by_role("button", name="Enlace").click(); check("](https://ejemplo.es/folleto)" in ta.input_value(), "la barra inserta enlaces")
        n_antes = page.locator(".fe-bloque").count()
        page.locator(".fe-bloque", has_text="¿Eres alumno?").locator(".fe-acc button[title=Subir]").click(); page.wait_for_timeout(200)
        check(page.locator(".fe-t").all_inner_texts()[:2] == ["¿Eres alumno?", "Correo de contacto"] and n_antes == 6, "la flecha ↑ sube un bloque")
        page.locator(".fe-bloque", has_text="¿Eres alumno?").locator(".fe-acc button[title=Bajar]").click(); page.wait_for_timeout(200)
        check(page.locator(".fe-t").all_inner_texts()[:2] == ["Correo de contacto", "¿Eres alumno?"], "la flecha ↓ lo devuelve a su sitio")
        aj = page.locator(".fe-card").first
        aj.locator(".field", has_text="Familia").locator("select").select_option("Camps")
        aj.locator(".field", has_text="Año").locator("input").fill("2026")
        aj.locator(".fe-chk", has_text="Avisarme por correo").locator("input").check()
        aj.locator(".field", has_text="Enviar el aviso a").locator("input").fill("a@b.es; mal-correo")
        page.get_by_role("button", name="Guardar formulario").click(); page.wait_for_timeout(500)
        check(len([x for x in db("ac_formularios") if x["slug"] == "campamento-de-verano"]) == 0, "aviso por correo: un correo mal escrito impide guardar")
        aj.locator(".field", has_text="Enviar el aviso a").locator("input").fill("a@b.es, C@D.es ; a@b.es")
        page.get_by_role("button", name="Guardar formulario").click(); page.wait_for_timeout(700)
        f = [x for x in db("ac_formularios") if x["slug"] == "campamento-de-verano"][0]
        ids = [c["id"] for c in f["campos"]]
        check(ids[:4] == ["correo_de_contacto", "eres_alumno", "semanas", "especifica_los_dias"] and ids[4] == "extras" and f["imagen_cabecera"].startswith("https://img.test/") and f["campos"][0]["requerido"] is True, f"se guarda con ids estables {ids}")
        esp = [c for c in f["campos"] if c["id"] == "especifica_los_dias"][0]
        check(esp["si"] == {"campo": "semanas", "op": "es", "valor": "DÍAS ESPORÁDICOS"}, "se guarda la condición")
        check([c["tipo"] for c in f["campos"]][-2:] == ["seccion", "info"] and f["campos"][-1]["ayuda"].startswith("[**Precio**]"), "secciones y textos informativos se guardan")
        check(f["anio"] == 2026, "se guarda el año de la edición")
        check(f["familia"] == "Camps" and f["aviso_correo"] is True and f["aviso_a"] == "a@b.es, c@d.es", "se guardan la familia y el aviso por correo (destinatarios limpios, sin repetir)")

        print("3. test con corrección y plantillas")
        page.locator(".fm-card[data-form='campamento-de-verano']").click(); page.wait_for_timeout(400)
        page.get_by_role("button", name="Duplicar").click(); page.wait_for_timeout(300)
        check(page.locator(".fe-card").first.locator(".field", has_text="Título").locator("input").first.input_value() == "Copia de Campamento de verano", "duplicar abre una copia con otro título")
        page.locator(".fe-card").first.locator(".fe-chk", has_text="plantilla").locator("input").check()
        page.locator(".fe-card").first.locator(".fe-chk", has_text="test con corrección").locator("input").check()
        page.locator(".fe-bloque", has_text="¿Eres alumno?").locator(".fe-head").click(); page.wait_for_timeout(200)
        page.locator(".fe-corr select").select_option("No")
        page.locator(".fe-card").first.locator(".field", has_text="Dirección").locator("input").fill("plantilla-campamento")
        page.get_by_role("button", name="Guardar formulario").click(); page.wait_for_timeout(700)
        pl = [x for x in db("ac_formularios") if x["slug"] == "plantilla-campamento"][0]
        check(pl["plantilla"] is True and pl["config"].get("test") is True and [c for c in pl["campos"] if c["id"] == "eres_alumno"][0]["correcta"] == "No", "plantilla con respuesta correcta guardada")
        page.get_by_role("button", name="← Formularios").click(); page.wait_for_timeout(300)
        page.get_by_role("button", name="+ Nuevo formulario").click(); page.wait_for_timeout(300)
        check(page.locator(".fe-plantilla", has_text="Copia de Campamento").count() == 1 and "con corrección" in page.locator(".fe-plantilla", has_text="Copia de Campamento").inner_text(), "las plantillas se ofrecen al crear un formulario")
        page.locator(".fe-plantilla", has_text="Copia de Campamento").click(); page.wait_for_timeout(300)
        check(page.locator(".fe-bloque").count() == 6 and page.locator(".fe-card").first.locator(".field", has_text="Dirección").locator("input").input_value().startswith("copia-de-campamento"), "crear desde plantilla copia los bloques y propone una dirección nueva")
        page.get_by_role("button", name="← Volver").click(); page.wait_for_timeout(300)
        check(page.get_by_role("button", name="+ Nuevo formulario").count() == 1, "volver (con cambios sin guardar pide confirmar y sale)")

        print("4. respuestas con nota")
        page.evaluate("""() => { const m = window.__mock.db; const f = m.ac_formularios.find((x) => x.slug === 'plantilla-campamento'); f.plantilla = false;
          m.ac_formulario_respuestas.push({ id: 'rq1', formulario_id: f.id, created_at: '2026-11-19T10:00:00Z', estado: 'nueva', puntuacion: 0, puntuacion_max: 1, datos: { correo_de_contacto: 'x@y.es', eres_alumno: 'Sí' } }); sessionStorage.setItem('ac_form_abierto', f.id); }""")
        page.evaluate("async () => { (await import('/js/academia/api.js')).invalidar(); window.dispatchEvent(new Event('hashchange')); }"); page.wait_for_timeout(900)
        check("0 / 1" in page.locator("table tbody tr").first.inner_text(), "la lista muestra la columna Nota")
        page.locator("table tbody tr").first.click(); page.wait_for_timeout(400)
        check("Nota: 0 / 1" in page.locator(".drawer").inner_text() and "✗ (correcta: No)" in page.locator(".drawer").inner_text(), "la ficha marca los fallos y la respuesta correcta")
        check("Respuestas correctas: 0 de 1" in page.locator(".drawer").inner_text(), "la ficha dice cuántas acertó de cuántas")
        page.keyboard.press("Escape"); page.wait_for_timeout(200)
        check(page.locator("thead", has_text="CORRECTAS").count() + page.locator("thead", has_text="Correctas").count() >= 1, "la lista tiene la columna Correctas")
        # balance económico: se quita y se pone por formulario
        check(page.locator(".fm-resumen", has_text="Balance").count() == 1, "por defecto lleva balance")
        page.get_by_role("button", name="💶 Con balance").click(); page.locator(".overlay, .modal, [role=dialog]").last.get_by_role("button", name="Quitar balance").click(); page.wait_for_timeout(500)
        check(page.locator(".fm-resumen", has_text="Balance").count() == 0 and page.get_by_role("button", name="💶 Sin balance").count() == 1, "sin balance no se ven ingresos, gastos ni balance")
        check([x["config"].get("balance") for x in db("ac_formularios") if x["slug"] == "plantilla-campamento"] == [False], "se guarda en el formulario")
        page.get_by_role("button", name="💶 Sin balance").click(); page.locator(".overlay, .modal, [role=dialog]").last.get_by_role("button", name="Poner balance").click(); page.wait_for_timeout(500)
        check(page.locator(".fm-resumen", has_text="Balance").count() == 1, "y se vuelve a poner")
        print("5. plantillas guardadas en la base de datos (copias de Google)"); page.keyboard.press("Escape")
        TEST_CAMPOS = [{"id": "nombre", "tipo": "texto", "etiqueta": "Nombre", "requerido": True},
                       {"id": "q1", "tipo": "radio", "etiqueta": "I ___ here", "opciones": ["am", "is"], "correcta": "am", "puntos": 1},
                       {"id": "q2", "tipo": "radio", "etiqueta": "She ___ here", "opciones": ["am", "is"], "correcta": "is", "puntos": 1}]
        page.evaluate("""([pre, test]) => { const m = window.__mock.db;
          m.ac_formularios.push({ id: 'pl-pre', slug: 'base-prematriculas', titulo: 'PREMATRICULAS BASE', familia: 'Prematrículas', tipo: 'generico', plantilla: true, activo: false, config: {}, campos: pre,
            columnas: [{ id: 'pago', etiqueta: 'Pago', tipo: 'casilla', pago: true }, { id: 'importe', etiqueta: 'WP', tipo: 'importe' }] });
          m.ac_formularios.push({ id: 'pl-test', slug: 'base-b2-test', titulo: 'LEVEL TEST BASE', familia: 'Level test', tipo: 'generico', plantilla: true, activo: false, config: { test: true }, campos: test, columnas: [] }); }""", [DEF["campos"], TEST_CAMPOS])
        guardadas = {}
        for titulo, n in [("PREMATRICULAS BASE", len(DEF["campos"])), ("LEVEL TEST BASE", 3)]:
            page.evaluate("async () => { (await import('/js/academia/api.js')).invalidar(); sessionStorage.removeItem('ac_form_abierto'); window.location.hash = '#/ac_formularios'; window.dispatchEvent(new Event('hashchange')); }")
            page.wait_for_timeout(700)
            page.get_by_role("button", name="+ Nuevo formulario").click(); page.wait_for_timeout(300)
            if titulo.startswith("PREMAT"):
                check(page.locator(".drawer h3", has_text="Prematrículas").count() == 1 and page.locator(".drawer h3", has_text="Level test").count() == 1, "al crear, las plantillas salen agrupadas por familia")
            page.locator(".fe-plantilla", has_text=titulo).first.click(); page.wait_for_timeout(500)
            slug = page.locator(".fe-card").first.locator(".field", has_text="Dirección").locator("input").input_value()
            check(page.locator(".fe-bloque").count() == n and page.locator(".fe-card").first.locator(".field", has_text="Título").locator("input").first.input_value() == titulo, f"plantilla «{titulo}»: se abre con sus {n} bloques y su título")
            page.get_by_role("button", name="Guardar formulario").click(); page.wait_for_timeout(700)
            f = [x for x in db("ac_formularios") if x["slug"] == slug and not x.get("plantilla")]
            check(len(f) == 1, f"plantilla «{titulo}»: se guarda como formulario nuevo ({slug})")
            guardadas[titulo] = f[0]
        check(any(c["tipo"] == "seccion" and c.get("si") for c in guardadas["PREMATRICULAS BASE"]["campos"]) and len(guardadas["PREMATRICULAS BASE"]["columnas"]) == 2, "Prematrículas: conserva las páginas condicionales y las columnas propias")
        check(guardadas["LEVEL TEST BASE"]["config"].get("test") is True and guardadas["LEVEL TEST BASE"]["campos"][1]["correcta"] == "am", "Level test: conserva la corrección")

        print("6. cuadrícula, columnas propias, colores y cobros")
        page.evaluate("""() => { const m = window.__mock.db;
          m.ac_formularios.push({ id: 'fd1', slug: 'halloween-26', titulo: 'HALLOWEEN FUN DAY!', familia: 'Fun Days', anio: 2026, tipo: 'generico', plantilla: false, activo: true, config: {},
            campos: [{ id: 'alumno', tipo: 'texto', etiqueta: 'Nombre alumno' }],
            columnas: [{ id: 'importe', etiqueta: 'Importe', tipo: 'importe', defecto: 20 }, { id: 'pagado', etiqueta: 'Pagado', tipo: 'casilla', pago: true, color: 'verde' },
                       { id: 'metodo', etiqueta: 'Método de pago', tipo: 'opciones', opciones: ['Tarjeta', 'Efectivo'] }, { id: 'no_viene', etiqueta: 'No viene', tipo: 'casilla', color: 'gris' }] });
          m.ac_formulario_respuestas.push(
            { id: 'h1', formulario_id: 'fd1', created_at: '2026-10-20T10:00:00Z', estado: 'nueva', datos: { alumno: 'Ana' }, extra: { pagado: true } },
            { id: 'h2', formulario_id: 'fd1', created_at: '2026-10-21T10:00:00Z', estado: 'nueva', datos: { alumno: 'Bea' }, extra: {} },
            { id: 'h3', formulario_id: 'fd1', created_at: '2026-10-22T10:00:00Z', estado: 'nueva', datos: { alumno: 'Carla' }, extra: { no_viene: true, importe: 0 } }); }""")
        page.evaluate("async () => { (await import('/js/academia/api.js')).invalidar(); sessionStorage.removeItem('ac_form_abierto'); sessionStorage.setItem('ac_form_fam', '*'); sessionStorage.setItem('ac_form_anio', ''); window.dispatchEvent(new Event('hashchange')); }"); page.wait_for_timeout(900)
        card = page.locator(".fm-card[data-form='halloween-26']")
        txt = card.inner_text()
        check(card.count() == 1 and "🔔 3" in txt and "📝 3" in txt and "20" in txt and "€" in txt, "tarjeta: nuevas, total de respuestas y cobrado (" + txt.replace("\n", " ") + ")")
        page.locator(".filters select").first.select_option("Level test"); page.wait_for_timeout(300)
        check(page.locator(".fm-card[data-form='halloween-26']").count() == 0 and page.locator(".fm-card").count() >= 1, "el filtro de familia filtra las tarjetas")
        page.locator(".filters select").first.select_option("*"); page.wait_for_timeout(300)
        page.locator(".fm-card[data-form='halloween-26']").click(); page.wait_for_timeout(500)
        filas = page.locator("table tbody tr")
        clases = [filas.nth(k).get_attribute("class") or "" for k in range(filas.count())]
        check(page.locator(".filters select").first.input_value() == "" and all("fm-nueva" in c for c in clases), "por defecto se ven todas las respuestas y las nuevas salen resaltadas")
        check(filas.count() == 3 and sum("fm-verde" in c for c in clases) == 1 and sum("fm-amarillo" in c for c in clases) == 1 and sum("fm-gris" in c for c in clases) == 1, "las filas se colorean: pagado verde, pendiente amarillo, no viene gris")
        fila_bea = page.locator("table tbody tr", has_text="Bea")
        fila_bea.locator("input[type=checkbox]").first.check(); page.wait_for_timeout(400)
        r2 = [x for x in db("ac_formulario_respuestas") if x["id"] == "h2"][0]
        check(r2["extra"].get("pagado") is True and "fm-verde" in (fila_bea.get_attribute("class") or "") and "Cobrado 40" in page.locator(".fm-resumen").inner_text(), "marcar «Pagado» guarda, pinta la fila y suma al cobrado")
        check(page.locator(".drawer").count() == 0, "tocar una casilla no abre la ficha")
        fila_bea.locator("select").select_option("Efectivo"); page.wait_for_timeout(300)
        fila_bea.locator("input[type=number]").fill("25"); fila_bea.locator("input[type=number]").dispatch_event("change"); page.wait_for_timeout(400)
        r2 = [x for x in db("ac_formulario_respuestas") if x["id"] == "h2"][0]
        check(r2["extra"].get("metodo") == "Efectivo" and r2["extra"].get("importe") == 25 and "Cobrado 45" in page.locator(".fm-resumen").inner_text(), "método de pago e importe se guardan en la respuesta")
        page.get_by_role("button", name="Qué columnas ver").click(); page.wait_for_timeout(300)
        page.locator(".drawer").get_by_role("button", name="Ninguna").click()
        page.locator(".drawer").get_by_role("button", name="Aplicar").click(); page.wait_for_timeout(500)
        fd = [x for x in db("ac_formularios") if x["id"] == "fd1"][0]
        check(fd["config"].get("lista") == [] and page.locator("table thead th", has_text="Nombre alumno").count() == 0, "«Qué columnas ver»: se pueden ocultar las preguntas y se guarda en el formulario")
        page.get_by_role("button", name="Qué columnas ver").click(); page.wait_for_timeout(300)
        page.locator(".drawer label", has_text="Nombre alumno").locator("input").check()
        page.locator(".drawer").get_by_role("button", name="Aplicar").click(); page.wait_for_timeout(500)
        check(page.locator("table thead th", has_text="Nombre alumno").count() == 1, "«Qué columnas ver»: la pregunta elegida vuelve a salir")
        page.get_by_role("button", name="Columnas propias").click(); page.wait_for_timeout(300)
        page.locator(".drawer").get_by_role("button", name="+ Texto").click()
        page.locator(".drawer .fm-col").last.locator("input[type=text]").first.fill("Talla camiseta")
        page.locator(".drawer").get_by_role("button", name="Guardar columnas").click(); page.wait_for_timeout(600)
        fd = [x for x in db("ac_formularios") if x["id"] == "fd1"][0]
        check(len(fd["columnas"]) == 5 and fd["columnas"][-1]["etiqueta"] == "Talla camiseta" and fd["columnas"][-1]["tipo"] == "texto", "se añaden columnas nuevas desde «Columnas»")
        check(page.locator("table thead th", has_text="Talla camiseta").count() == 1, "la columna nueva aparece en la lista")
        print("6a. gastos de la actividad y balance")
        page.locator(".view-head button, button", has_text="🧾 Gastos").first.click(); page.wait_for_timeout(300)
        page.locator(".drawer input[aria-label='Concepto del gasto']").fill("Caramelos y disfraces")
        page.locator(".drawer input[aria-label='Proveedor']").fill("Mercadona")
        page.locator(".drawer input[aria-label='Importe del gasto']").fill("12,5"); page.locator(".drawer").get_by_role("button", name="Añadir gasto").click(); page.wait_for_timeout(400)
        g = db("ac_formulario_gastos")
        check(len(g) == 1 and g[0]["formulario_id"] == "fd1" and g[0]["importe"] == 12.5 and g[0]["proveedor"] == "Mercadona", "se añade un gasto a la actividad")
        check("12,50" in page.locator(".drawer .fm-gtab tfoot").inner_text(), "el panel suma los gastos")
        page.locator(".drawer input[aria-label='Concepto del gasto']").fill("Monitores"); page.locator(".drawer input[aria-label='Importe del gasto']").fill("0"); page.locator(".drawer").get_by_role("button", name="Añadir gasto").click(); page.wait_for_timeout(300)
        check(page.evaluate("() => { const b = document.querySelector('.drawer-body'), t = document.querySelector('.drawer .fm-gtab'); return t.getBoundingClientRect().right <= b.getBoundingClientRect().right + 1 && b.scrollWidth <= b.clientWidth + 1; }"), "la tabla de gastos se ve entera, sin cortarse por la derecha")
        page.keyboard.press("Escape"); page.wait_for_timeout(400)
        # gasto enlazado con Gastos: enseña el concepto de la factura y la abre
        page.evaluate("""() => { window.__mock.db.gastos.push({ id: 'gx1', empresa: 'Party Fiesta SL', concepto: 'Globos y decoración Halloween', factura_nr: 'F-77', fecha_factura: '2026-10-28', cantidad: 0, link_factura: 'https://example.com/fra-77.pdf' }); }""")
        page.locator(".view-head button, button", has_text="🧾 Gastos").first.click(); page.wait_for_timeout(300)
        page.locator(".drawer input[aria-label='Buscar en Gastos']").fill("Globos"); page.wait_for_selector(".drawer .fm-gres")
        page.locator(".drawer .fm-gres", has_text="Party Fiesta SL").click()
        page.locator(".drawer").get_by_role("button", name="Añadir gasto").click(); page.wait_for_selector(".drawer .fm-gvinc-txt")
        check("Globos y decoración Halloween" in page.locator(".drawer .fm-gvinc-txt").inner_text() and "F-77" in page.locator(".drawer .fm-gvinc-txt").inner_text(), "el gasto enlazado enseña el concepto de la factura")
        page.context.route("https://example.com/**", lambda r: r.fulfill(status=200, content_type="text/plain", body="factura"))
        with page.context.expect_page() as pop:
            page.locator(".drawer").get_by_role("button", name=re.compile("Abrir la factura")).click()
        pop.value.wait_for_url(re.compile("fra-77"), timeout=5000); check("fra-77.pdf" in pop.value.url, "📄 Factura abre la factura enlazada")
        pop.value.close()
        page.keyboard.press("Escape"); page.wait_for_timeout(400)
        # quien no es el propietario: solo facturas con el mismo importe y nunca nóminas
        page.evaluate("""() => { window.__mock.propietario = false; window.__mock.db.gastos.push({ id: 'gn1', tipo: 'Nomina', empresa: 'Laura Profe', concepto: 'Nómina noviembre', cantidad: 45, fecha_factura: '2026-11-30' }, { id: 'gx2', tipo: 'Factura', empresa: 'Disfraces SL', concepto: 'Pelucas', cantidad: 45, fecha_factura: '2026-10-20', factura_nr: 'D-9', link_factura: '' }, { id: 'gx3', tipo: 'Factura', empresa: 'Disfraces SL', concepto: 'Capas', cantidad: 30, fecha_factura: '2026-10-21' }); }""")
        page.locator(".view-head button, button", has_text="🧾 Gastos").first.click(); page.wait_for_timeout(500)
        page.locator(".drawer input[aria-label='Buscar en Gastos']").fill("Disfraces"); page.wait_for_timeout(600)
        check(page.locator(".drawer .fm-gres").count() == 0 and "importe" in page.locator(".drawer .fm-gbus").inner_text(), "sin importe no sale ninguna factura (no propietario)")
        page.locator(".drawer input[aria-label='Importe del gasto']").fill("45"); page.locator(".drawer input[aria-label='Buscar en Gastos']").fill(""); page.locator(".drawer input[aria-label='Buscar en Gastos']").focus(); page.wait_for_timeout(600)
        txt = page.locator(".drawer .fm-gbus").inner_text()
        check(page.locator(".drawer .fm-gres").count() == 1 and "Pelucas" in txt and "Nómina" not in txt and "Laura" not in txt and "Capas" not in txt, "con el importe salen solo las facturas de ese importe y nunca las nóminas: " + txt)
        page.keyboard.press("Escape"); page.wait_for_timeout(300)
        page.evaluate("window.__mock.propietario = true")
        page.keyboard.press("Escape"); page.wait_for_timeout(400)
        res = page.locator(".fm-resumen").inner_text()
        check("Gastos 12,50" in res and "Balance 32,50" in res, "las respuestas enseñan gastos y balance (cobrado − gastos)")
        page.get_by_role("button", name="← Formularios").click(); page.wait_for_timeout(400)
        check(page.locator(".fm-rejilla").count() == 1, "«← Formularios» vuelve a la cuadrícula")
        card = page.locator(".fm-card[data-form='halloween-26']")
        check("12,50" in card.locator(".fm-b.gasto").inner_text() and "32,50" in card.locator(".fm-b.bal").inner_text(), "la tarjeta del formulario enseña gastos y balance")
        print("6b. plantilla -> sus ediciones -> respuestas")
        check(page.locator(".fm-card[data-form='prematriculas-base']").count() == 0 and page.locator(".fm-card[data-form='base-prematriculas']").count() == 1, "la cuadrícula agrupa: la edición no sale suelta, sale su plantilla")
        check("1 edición" in page.locator(".fm-card[data-form='base-prematriculas']").inner_text(), "la tarjeta de la plantilla cuenta sus ediciones")
        page.locator(".fm-card[data-form='base-prematriculas']").click(); page.wait_for_timeout(400)
        check(page.locator("table tbody tr").count() == 1 and "PREMATRICULAS BASE" in page.locator("table tbody tr").first.inner_text(), "al abrir la plantilla se listan sus ediciones")
        check(page.locator("table thead th", has_text="Gastos").count() == 1 and page.locator("table thead th", has_text="Balance").count() == 1 and "Balance" in page.locator(".fm-resumen-pl").inner_text(), "la plantilla enseña gastos y balance de sus ediciones")
        page.locator("table tbody tr").first.click(); page.wait_for_timeout(400)
        check(page.get_by_role("button", name="← PREMATRICULAS BASE").count() == 1, "desde la edición se vuelve a su plantilla")
        page.get_by_role("button", name="← PREMATRICULAS BASE").click(); page.wait_for_timeout(300)
        page.get_by_role("button", name="← Formularios").click(); page.wait_for_timeout(300)
        # subcapas: la flecha ← del navegador vuelve a la pantalla anterior; pinchar otra vez la pestaña, a las familias
        page.locator(".fm-card[data-form]").first.click(); page.wait_for_timeout(300)
        check(page.get_by_role("button", name=re.compile("^← ")).count() >= 1 and page.get_by_role("button", name="+ Nuevo formulario").count() == 0, "dentro de un formulario")
        page.go_back(); page.wait_for_timeout(400)
        check(page.get_by_role("button", name="+ Nuevo formulario").count() == 1 and "ac_formularios" in page.url, "la flecha ← del navegador vuelve a la lista sin salir de Formularios")
        page.locator(".fm-card[data-form]").first.click(); page.wait_for_timeout(300)
        page.locator("nav.tabs a.tab[href='#/ac_formularios']").click(); page.wait_for_timeout(400)
        check(page.locator(".fm-carpeta").count() >= 1, "pinchar otra vez la pestaña Formularios vuelve a las familias")
        # cambiar el nombre de una carpeta (solo el nombre: los formularios no se mueven) y de una plantilla
        antes = sorted((x["slug"], x.get("familia")) for x in db("ac_formularios"))
        page.get_by_role("button", name="✎ Cambiar nombres").click(); page.wait_for_timeout(200)
        page.locator(".drawer").last.locator(".field", has_text="Camps").locator("input").fill("Campamentos")
        page.locator(".drawer").last.get_by_role("button", name="Guardar").click(); page.wait_for_timeout(500)
        check(page.locator(".fm-carpeta", has_text="Campamentos").count() == 1 and page.locator(".fm-carpeta[data-familia='Camps']").count() == 1, "la carpeta se ve con el nombre nuevo")
        check(sorted((x["slug"], x.get("familia")) for x in db("ac_formularios")) == antes and [x["nombre"] for x in db("ac_form_familias") if x["clave"] == "Camps"] == ["Campamentos"], "los formularios siguen en su carpeta (no se toca ninguno)")
        page.locator(".fm-carpeta[data-familia='*']").click(); page.wait_for_timeout(300)
        slug_pl = page.locator(".fm-card.plantilla").first.get_attribute("data-form")
        page.locator(".fm-card.plantilla").first.click(); page.wait_for_timeout(300)
        page.get_by_role("button", name="✎ Cambiar nombre").click(); page.wait_for_timeout(200)
        page.locator(".drawer").last.locator("input").first.fill("Campamento (base)")
        page.locator(".drawer").last.get_by_role("button", name="Guardar").click(); page.wait_for_timeout(500)
        check([x["titulo"] for x in db("ac_formularios") if x["slug"] == slug_pl] == ["Campamento (base)"] and page.locator("h2, h1", has_text="Campamento (base)").count() >= 1, "la plantilla cambia de nombre")
        page.locator("nav.tabs a.tab[href='#/ac_formularios']").click(); page.wait_for_timeout(300)
        print("7. formularios por centro, plantillas compartidas")
        vis = page.evaluate("""async () => { const api = await import('/js/academia/api.js'); const m = window.__mock.db;
          m.ac_formularios.push({ id: 'fc-mont', slug: 'camp-mont', titulo: 'Camp Montcada', centro_id: 'c-mont', plantilla: false, activo: true, campos: [], columnas: [] },
                                { id: 'fc-alc', slug: 'camp-alc', titulo: 'Camp Alcantarilla', centro_id: 'c-alc', plantilla: false, activo: true, campos: [], columnas: [] },
                                { id: 'fc-pl', slug: 'base-x', titulo: 'Plantilla X', centro_id: null, plantilla: true, activo: false, campos: [], columnas: [] });
          const ver = async (c) => { api.setCentro(c, 'c-mont'); api.invalidar(); return (await api.formularios()).map((f) => f.slug).filter((x) => ['camp-mont', 'camp-alc', 'base-x'].includes(x)).sort(); };
          const r = { alc: await ver('c-alc'), mont: await ver('c-mont') }; api.setCentro('', null); api.invalidar(); return r; }""")
        check(vis["alc"] == ["base-x", "camp-alc"] and vis["mont"] == ["base-x", "camp-mont"], f"cada centro ve sus formularios y todas las plantillas: {vis}")
        pub = b.new_page(viewport={"width": 420, "height": 800})
        pub.route(re.compile(r"https://dpnacxuavulpyyaobuev\.supabase\.co/functions/v1/formulario.*"), fn)
        pub.route("https://img.test/**", lambda r: r.fulfill(body=PNG, content_type="image/png"))
        pub.on("pageerror", lambda e: errores.append(str(e)))
        for titulo, f in guardadas.items():
            DEF.clear(); DEF.update({"slug": "pre", "titulo": f["titulo"], "descripcion": f["descripcion"], "imagen_cabecera": f["imagen_cabecera"], "config": f["config"], "campos": f["campos"]})
            pub.goto("http://127.0.0.1:8772/?f=pre"); expect(pub.locator("h1")).to_have_text(f["titulo"], timeout=8000)
            check(pub.locator("input, select, textarea").count() >= 3, f"la web pública pinta «{titulo}»")
        pub.close()
        check(not errores, "sin errores de consola: " + "; ".join(errores[:3]))
        b.close()
    print(f"\nTODO OK ({ok} comprobaciones)")
except Exception as ex:
    print("\nFALLO:", ex); print("errores:", errores[:5]); sys.exit(1)
finally:
    for s in srvs: s.terminate()
