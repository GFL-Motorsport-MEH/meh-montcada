"""Prueba de STOCKS → Merchandising (y el cambio de nombre de Biblioteca y Mascotas) con un Supabase simulado (sin red ni datos reales).
Uso:  python3 test/test_stocks_merch.py
"""
import json, re, subprocess, sys, time, pathlib, tempfile
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
SHOTS = TEST / "shots"; SHOTS.mkdir(exist_ok=True)
URL = "http://127.0.0.1:8769/"
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
XLSX = re.compile(r"https://cdn\.jsdelivr\.net/npm/xlsx@.*")

srv = subprocess.Popen([sys.executable, "-m", "http.server", "8769", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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

        print("stocks")
        page.goto(URL + "#/ac_alumnos")
        page.wait_for_timeout(1200)
        page.evaluate("""() => { const d = window.__mock.db;
          d.ac_biblioteca_items.push({ id: '11111111-1111-1111-1111-111111111111', tipo: 'libro', titulo: 'Gruffalo', ejemplares: 2, activo: true },
            { id: '22222222-2222-2222-2222-222222222222', tipo: 'merch', titulo: 'Camera MEH', ejemplares: 0, precio: 18, puntos: 90, coste: 12.4, proximamente: false },
            { id: '33333333-3333-3333-3333-333333333333', tipo: 'merch', titulo: 'Lunch box', ejemplares: 3, precio: 13.5, puntos: 2.8, coste: null, proximamente: false },
            { id: '44444444-4444-4444-4444-444444444444', tipo: 'merch', titulo: 'MEH Kids watch', ejemplares: 0, precio: null, puntos: null, coste: null, proximamente: true }); }""")
        page.evaluate("() => import('/js/academia/api.js').then((m) => m.invalidar())")
        check(page.locator(".tab", has_text="Stocks").count() >= 1 and page.locator(".tab", has_text="Biblioteca y Mascotas").count() == 0, "la pestaña se llama Stocks")
        ir(page, "ac_biblioteca")
        check(page.get_by_role("heading", name="Stocks").count() >= 1, "cabecera Stocks")
        page.get_by_role("button", name=re.compile(r"^Libros y mascotas \(1\)")).click(); page.wait_for_timeout(500)
        check(page.locator(".bib-card").count() == 1, "libros y mascotas no muestra el merchandising")
        page.get_by_role("button", name=re.compile(r"^Merchandising \(3\)")).click(); page.wait_for_timeout(500)
        check(page.locator(".merch-card").count() == 3, "merchandising: 3 artículos")
        txt = page.locator(".merch-card", has_text="Camera MEH").inner_text()
        txt = " ".join(txt.split()); check("PVP 18 €" in txt and "90 pts" in txt and "0 uds" in txt, "tarjeta con PVP, puntos y unidades")
        check(page.locator(".merch-card", has_text="Lunch box").locator(".pill.warn").count() == 1, "avisa de puntos raros (Lunch box 2,8)")
        check(page.locator(".merch-card", has_text="MEH Kids watch").locator(".merch-prox").count() == 1, "próximamente marcado")
        check(page.locator(".merch-card", has_text="Camera MEH").locator(".merch-coste").inner_text() == "15 €" and "Margen 3 €" in txt and "Nos cuesta" not in txt, "coste con IVA en rojo y margen, sin texto de más")
        # entrada de 5 cámaras desde la ficha del artículo
        page.locator(".merch-card", has_text="Camera MEH").click(); page.wait_for_timeout(400)
        dr = page.locator(".drawer").last
        check(dr.locator(".merch-uds-n").inner_text() == "0", "las unidades se ven pero no se escriben a mano")
        dr.get_by_role("button", name="Entrada", exact=True).click(); page.wait_for_timeout(400)
        dr = page.locator(".drawer").last
        dr.locator("label.field", has_text="Unidades").locator("input").fill("5"); dr.locator("label.field", has_text="Unidades").locator("input").dispatch_event("input")
        check("Quedarán 5" in dr.locator(".merch-quedan").inner_text(), "el formulario dice cuántas quedarán")
        dr.get_by_role("button", name="Guardar").click(); page.wait_for_timeout(900)
        cam = next(x for x in db(page, "ac_biblioteca_items") if x["titulo"] == "Camera MEH")
        check(cam["ejemplares"] == 5, "entrada: suben las unidades")
        # canje de 2 cámaras por un alumno (los puntos se calculan solos)
        al = page.evaluate("() => { const a = window.__mock.db.ac_alumnos[0]; return a ? a.apellidos + ', ' + a.nombre : null }")
        page.get_by_role("button", name="★ Canje de puntos").click(); page.wait_for_timeout(400)
        dr = page.locator(".drawer").last
        dr.locator("label.field", has_text="Artículo").locator("select").select_option(label="Camera MEH (5 uds)")
        dr.locator("label.field", has_text="Unidades").locator("input").fill("2"); dr.locator("label.field", has_text="Unidades").locator("input").dispatch_event("input")
        check(dr.locator("label.field", has_text="Puntos gastados").locator("input").input_value() == "180", "canje: puntos = 2 × 90")
        if al: dr.locator(".buscador-alumno input").fill(al)
        else: dr.get_by_placeholder("Si no está en la lista").fill("Pepito Pérez")
        dr.get_by_role("button", name="Guardar").click(); page.wait_for_timeout(900)
        mov = [m for m in db(page, "ac_merch_movimientos") if m["tipo"] == "canje"]
        check(len(mov) == 1 and float(mov[0]["puntos"]) == 180 and mov[0]["cantidad"] == 2 and (mov[0]["alumno_id"] or mov[0]["alumno_texto"]), "canje apuntado con alumno y puntos")
        check(next(x for x in db(page, "ac_biblioteca_items") if x["titulo"] == "Camera MEH")["ejemplares"] == 3, "canje: bajan las unidades")
        # no deja vender más de lo que hay
        page.get_by_role("button", name="€ Venta").click(); page.wait_for_timeout(400)
        dr = page.locator(".drawer").last
        dr.locator("label.field", has_text="Artículo").locator("select").select_option(label="Camera MEH (3 uds)")
        dr.locator("label.field", has_text="Unidades").locator("input").fill("9"); dr.locator("label.field", has_text="Unidades").locator("input").dispatch_event("input")
        check("No hay unidades suficientes" in dr.locator(".merch-quedan").inner_text(), "avisa si no hay unidades suficientes")
        dr.get_by_role("button", name="Guardar").click(); page.wait_for_timeout(600)
        check(len([m for m in db(page, "ac_merch_movimientos") if m["tipo"] == "venta"]) == 0, "y no guarda la venta")
        page.keyboard.press("Escape"); page.wait_for_timeout(300)
        if page.locator(".drawer").count(): page.locator(".drawer").last.locator("button", has_text="×").first.click(); page.wait_for_timeout(300)
        # vista de ventas y canjes
        page.get_by_role("button", name=re.compile(r"^Ventas y canjes")).click(); page.wait_for_timeout(500)
        check(page.locator(".merch-por-alumno").count() == 1 and "180" in page.locator(".merch-por-alumno").inner_text(), "puntos gastados por alumno")
        page.screenshot(path=str(SHOTS / "stocks_merch_movs.png"), full_page=True)
        page.get_by_role("button", name="Catálogo").click(); page.wait_for_timeout(400)
        page.get_by_role("button", name="+ Añadir artículo").click(); page.wait_for_timeout(400)
        dr = page.locator(".drawer").last
        dr.locator("label.field", has_text="Nombre").locator("input").fill("Gorra MEH")
        dr.locator("label.field", has_text="Precio de venta").locator("input").fill("10")
        dr.locator("label.field", has_text="Puntos que cuesta").locator("input").fill("50")
        dr.get_by_role("button", name="Guardar").click(); page.wait_for_timeout(800)
        check(any(x["titulo"] == "Gorra MEH" and x["tipo"] == "merch" and float(x["puntos"]) == 50 for x in db(page, "ac_biblioteca_items")), "añadir artículo nuevo")
        page.screenshot(path=str(SHOTS / "stocks_merch.png"), full_page=True)
        print(f"\nOK ({ok} comprobaciones)")
finally:
    srv.terminate()
    if errores: print("errores consola:", errores[:5])
