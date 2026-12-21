"""ALUMNOS · Business con Supabase y servidor simulados.  Uso: python3 test/test_business_ui.py"""
import json, subprocess, sys, time, pathlib, re
exec(compile(open(pathlib.Path(__file__).parent / 'test_alumnos.py').read().split("try:\n    with sync_playwright")[0].replace('8768', '8779'), 'base', 'exec'))
defi = json.loads(re.search(r"\$j\$(.*?)\$j\$", (ROOT / "supabase/migrations/0196_business_pruebas.sql").read_text(), re.S).group(1))
EXTRA = """; const m2 = window.__mock.db;
  m2.al_business.push({ id: 'b1', alumno_id: 'a1', empresa: 'ACME', inicio: '2026-09-07', anios: 2, sesiones_anio: 70, min_fundae: 75, min_empresa: 85, valoraciones: {}, hojas: [] });
  m2.al_business_pruebas.push({ id: 'pz', clave: 'b2-inicial', titulo: 'Prueba inicial B2', activa: true, definicion: %s });
  const d = %s;
  const radio = (area) => (q) => ({ id: q.id, tipo: 'radio', area, etiqueta: q.q, opciones: q.ops, correcta: q.ops[q.k], puntos: 1 });
  const campos = [{ id: 'sec_uoe', tipo: 'seccion', etiqueta: 'Part 1' }, ...d.uoe.map(radio('uoe')), { id: 'sec_read', tipo: 'seccion', etiqueta: 'Part 2 · Reading' }, ...d.read.preguntas.map(radio('read')), { id: 'sec_writing', tipo: 'seccion', etiqueta: 'Part 3' }, { id: 'writing', tipo: 'textarea', etiqueta: 'Writing', ayuda: d.writing }];
  m2.ac_formularios.push({ id: 'fb1', slug: 'b2-initial-test', titulo: 'B2 - Initial test', familia: 'Business Reports', activo: true, config: { business: 'b2-inicial' }, campos });
  const datos = { nombre: 'Ana García', empresa: 'ACME', email: 'ana@x.es', writing: 'Dear client', u1: d.uoe[0].ops[d.uoe[0].k], u2: d.uoe[1].ops[(d.uoe[1].k + 1) %% 4] };
  m2.ac_formulario_respuestas.push({ id: 'r1', formulario_id: 'fb1', datos, estado: 'nueva', alumno_id: null, created_at: '2026-09-10T10:00:00Z' });
  m2.al_business_intentos.push({ id: 'i1', business_id: 'b1', alumno_id: 'a1', prueba_id: 'pz', anio: 1, momento: 'inicial', token: 't1', estado: 'pendiente', puntos: { listen: 4 }, rubricas: {} });
  m2.al_business_sesiones.push({ id: 'z1', business_id: 'b1', alumno_id: 'a1', fecha: '2026-09-07', crm: true, firmada: null }, { id: 'z2', business_id: 'b1', alumno_id: 'a1', fecha: '2026-09-09', crm: false, firmada: null });
}""" % (json.dumps(defi), json.dumps(defi))
SEMILLA = SEMILLA.rstrip()[:-1] + EXTRA
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = abrir(b, ruta="al_business")
        pg.get_by_text("ACME").click(); pg.wait_for_timeout(700)
        main = pg.locator("main")
        check("Informe inicial · Ana García" in main.inner_text(), "abre el informe")
        check("50 %" in pg.locator(".bs-tile").nth(3).inner_text(), "asistencia 50 %")
        pg.get_by_role("button", name="Vincular respuesta").first.click(); pg.wait_for_timeout(500)
        pg.locator(".drawer button", has_text="Vincular").click(); pg.wait_for_timeout(900)
        i1 = db(pg, "al_business_intentos")[0]; r1 = [x for x in db(pg, "ac_formulario_respuestas") if x["id"] == "r1"][0]
        check(i1["respuesta_id"] == "r1" and i1["estado"] == "entregada" and i1["puntos"] == {"listen": 4, "uoe": 1, "read": 0}, f"vincula y corrige sola {i1['puntos']}")
        check(r1["alumno_id"] == "a1" and r1["estado"] == "procesada", "marca la respuesta como procesada")
        pg.get_by_role("button", name="Corregir").click()
        check("claude.ai/scheduled-task/" in pg.locator(".drawer").get_by_role("link", name="Proponer corrección").get_attribute("href"), "botón que abre la tarea de corrección")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
        pg.evaluate("window.__mock.db.al_business_intentos[0].propuesta = { writing: [3,2,2,2], comentario: 'Correcto', correccion: 'Dear client.' }")
        pg.get_by_text("← Todos").click(); pg.wait_for_timeout(600); pg.get_by_text("ACME").first.click(); pg.wait_for_timeout(700)
        pg.get_by_role("button", name="Corregir").click()
        pg.get_by_role("button", name="Usar esta corrección").click()
        check(pg.get_by_label("Texto corregido").input_value() == "Dear client.", "aplica la corrección propuesta")
        pg.get_by_role("button", name="Usar esta nota").click()
        check(pg.locator(".drawer select").nth(0).input_value() == "3", "aplica la nota propuesta")
        pg.get_by_label("Texto corregido").fill("Dear client,")
        sels = pg.locator(".drawer select")
        for i, v in enumerate([3, 2, 2, 2, 3, 3, 2, 2]): sels.nth(i).select_option(str(v))
        pg.locator(".drawer button", has_text="Guardar").click(); pg.wait_for_timeout(800)
        i1 = db(pg, "al_business_intentos")[0]
        check(i1["estado"] == "corregida" and i1["puntos"]["writing"] == 9 and i1["puntos"]["speaking"] == 10, f"guarda la corrección {i1['puntos']}")
        check(pg.locator(".bs-tile").nth(0).inner_text().count("%") >= 1, "el nivel inicial se actualiza solo")
        check(pg.locator(".bs-graf").first.locator("circle").count() == 1, "el gráfico se dibuja")
        check(pg.locator(".bs-mini").count() == 5 and pg.locator(".bs-mini circle").count() == 5, "un gráfico pequeño por apartado")
        pg.locator("details.bs-dias summary").click(); pg.get_by_label("Firma 2026-09-07").select_option("si"); pg.wait_for_timeout(600)
        check(db(pg, "al_business_sesiones")[0]["firmada"] is True, "guarda la firma")
        pg.get_by_label("Mínimo exigido por la empresa").fill("90"); pg.get_by_label("Mínimo exigido por la empresa").press("Tab"); pg.wait_for_timeout(700)
        check(db(pg, "al_business")[0]["min_empresa"] == 90 and "empresa 90 %" in main.inner_text(), "mínimo editable")
        check(db(pg, "al_business_intentos")[0]["correccion"] == "Dear client,", "guarda la corrección escrita")
        pg.get_by_role("button", name="Resultados").first.click()
        pg.get_by_role("button", name="Ver examen respondido").click(); pg.wait_for_timeout(500)
        t = main.inner_text(); check("✓ Correcta" in t and "✗ Incorrecta" in t and "Texto corregido" in t, "examen corregido")
        pg.get_by_role("button", name="← Volver").click(); pg.wait_for_timeout(700)
        check("B2 - Initial test" in main.inner_text() and main.get_by_role("button", name="Copiar enlace", exact=True).count() == 1, "enlace único por prueba")
        check(main.get_by_role("button", name="Copiar enlace · B2 - Initial test").count() == 1, "enlace en el seguimiento del alumno")
        pg.locator("input[aria-label='Subir sello y firma de dirección']").set_input_files("/home/claude/out/Sello y firma MEH.png"); pg.wait_for_timeout(2500)
        check(any("sello-firma.png" in u for u in pg.evaluate("window.__mock.uploads || []")), "sube el sello y firma")
        pg.evaluate("window.__mock.db.al_business[0].docente_id = 'p1'"); pg.get_by_text("← Todos").click(); pg.wait_for_timeout(700)
        check("Firmas del profesorado" in main.inner_text(), "lista de firmas del profesorado")
        pg.locator("input[aria-label='Subir firma']").first.set_input_files("/home/claude/out/Sello y firma MEH.png"); pg.wait_for_timeout(2500)
        check(any("docente-" in u for u in pg.evaluate("window.__mock.uploads || []")), "sube la firma de una profesora")
        pg.get_by_text("ACME").first.click(); pg.wait_for_timeout(900)
        check(pg.locator(".bs-trim select").count() == 0, "valoración trimestral sin notas")
        pg.get_by_label("Participación año 1 t1").fill("Muy buena"); pg.get_by_label("Participación año 1 t1").press("Tab"); pg.wait_for_timeout(500)
        check(db(pg, "al_business")[0]["valoraciones"]["1-t1"]["participacion"] == "Muy buena", "guarda el comentario trimestral")
        check(main.locator("tr.al-noimp").count() == 3 and main.locator("details.bs-dias").count() == 1, "pendientes y detalle diario fuera de la impresión")
        main.get_by_role("button", name="Desvincular").click(); pg.wait_for_timeout(400)
        pg.get_by_role("button", name="Desvincular").last.click(); pg.wait_for_timeout(900)
        i1 = db(pg, "al_business_intentos")[0]; r1 = [x for x in db(pg, "ac_formulario_respuestas") if x["id"] == "r1"][0]
        check(i1["respuesta_id"] is None and i1["estado"] == "pendiente" and i1["puntos"] == {} and r1["alumno_id"] is None and r1["estado"] == "nueva", "desvincula")
        pg.get_by_role("button", name="Vincular respuesta").first.click(); pg.wait_for_timeout(500)
        pg.locator(".drawer button", has_text="Vincular").click(); pg.wait_for_timeout(900)
        check(db(pg, "al_business_intentos")[0]["respuesta_id"] == "r1", "vuelve a vincular")
        for n in ["Inicial", "Trimestre 1", "Trimestre 2", "Final"]: check(main.locator(".bs-informes button", has_text=n).count() == 1, f"anual: informe {n}")
        main.locator(".bs-informes button", has_text="Final").click(); pg.wait_for_timeout(600)
        check("Informe final · Ana García" in main.inner_text(), "informe final")
        pg.get_by_label("Valoración final").fill("Gran curso."); pg.get_by_label("Valoración final").press("Tab"); pg.wait_for_timeout(500)
        check(db(pg, "al_business")[0]["valoracion_final"] == "Gran curso.", "guarda el resumen del curso")
        main.get_by_role("button", name="Datos").click(); pg.wait_for_timeout(400)
        pg.locator(".drawer select").nth(1).select_option("periodo"); pg.get_by_label("Fin del curso").fill("2026-12-18")
        pg.locator(".drawer button", has_text="Guardar").click(); pg.wait_for_timeout(900)
        check(db(pg, "al_business")[0]["tipo"] == "periodo" and db(pg, "al_business")[0]["fin"] == "2026-12-18", "guarda tipo y fin")
        check(main.locator(".bs-informes button").count() == 2, "periodo: solo inicial y final")
        pg.screenshot(path="/tmp/business.png", full_page=True)
        pg.emulate_media(media="print"); pg.evaluate("document.body.classList.add('bs-imp')"); pg.pdf(path="/tmp/business.pdf", format="A4", margin={"top": "12mm", "bottom": "12mm", "left": "10mm", "right": "10mm"})

        check(not errores, f"sin errores de página {errores}")
    print(f"\n{ok} comprobaciones OK")
finally:
    srv.terminate()
