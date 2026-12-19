"""Prueba en el MÓVIL: añadir puntos a una reunión de la Agenda (botón ＋ y tecla Enter) y el escáner con fotos de varias páginas con un Supabase simulado (sin red ni datos reales).
Uso:  python3 test/test_movil.py
"""
import json, re, subprocess, sys, time, pathlib, tempfile
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
SHOTS = TEST / "shots"; SHOTS.mkdir(exist_ok=True)
URL = "http://127.0.0.1:8770/"
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
XLSX = re.compile(r"https://cdn\.jsdelivr\.net/npm/xlsx@.*")

srv = subprocess.Popen([sys.executable, "-m", "http.server", "8770", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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

        page.set_viewport_size({"width": 390, "height": 844})
        print("agenda: puntos de reunión en el móvil")
        page.goto(URL + "#/ac_tareas"); page.wait_for_timeout(1500)
        page.locator(".ac-cum-barra button", has_text="Reunión").click(); page.wait_for_timeout(300)
        page.locator("input[aria-label='Título de la reunión']").fill("Reunión móvil")
        page.locator(".ac-ag-ficha button", has_text="Crear reunión").click(); page.wait_for_timeout(700)
        inp = page.locator(".ac-ag-det input[aria-label='Nuevo tema']")
        check(inp.get_attribute("enterkeyhint") == "done", "el teclado del móvil muestra «Hecho» (envía Enter, no salta al campo siguiente)")
        check(page.locator(".ac-ag-det button[aria-label='Añadir tema']").is_visible(), "hay botón ＋ para añadir el punto")
        inp.fill("Punto con el botón"); page.locator(".ac-ag-det button[aria-label='Añadir tema']").click(); page.wait_for_timeout(600)
        check(any(t["texto"] == "Punto con el botón" for t in db(page, "ac_reunion_temas")), "se añade el punto con el botón ＋")
        page.locator(".ac-ag-det input[aria-label='Nuevo tema']").fill("Punto con Enter"); page.keyboard.press("Enter"); page.wait_for_timeout(600)
        check(any(t["texto"] == "Punto con Enter" for t in db(page, "ac_reunion_temas")), "y también con Enter")
        page.screenshot(path=str(SHOTS / "movil_reunion.png"), full_page=True)

        print("escáner: fotos de varias páginas")
        page.route(re.compile(r"https://cdn\.jsdelivr\.net/npm/tesseract\.js@.*"), lambda r: r.fulfill(path=str(TEST / "mock-tesseract.js"), content_type="application/javascript"))
        page.route(re.compile(r"https://cdn\.jsdelivr\.net/npm/pdf-lib@.*"), lambda r: r.fulfill(path=str(TEST / "mock-pdflib.js"), content_type="application/javascript"))
        import base64
        import zlib, struct
        def _png(w=40, h=56):
            ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
            raw = b"".join(b"\x00" + b"\xff\xff\xff" * w for _ in range(h))
            return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")
        png = _png()
        f1 = SHOTS.parent / "pag1.png"; f2 = SHOTS.parent / "pag2.png"; f1.write_bytes(png); f2.write_bytes(png)
        page.evaluate("""() => { window.__ocrTextos = ['VODAFONE ESPAÑA S.A.U.\\nCIF A80907397\\nCliente: MIMAG ENGLISH SL B22652960\\nNº Factura: FOTO-1\\nFecha factura: 01/12/2026',
          'Base imponible 10,00 €\\nIVA 21% 2,10 €\\nTotal factura 12,10 €']; }""")
        ir(page, "ac_remesas"); ir(page, "escaner"); page.locator(".zona-escaner").wait_for()
        check(page.get_by_role("button", name="Hacer foto").is_visible(), "en el móvil se ve «Hacer foto» (abre la cámara)")
        check(page.locator("input[aria-label='Foto de la factura']").get_attribute("capture") == "environment", "la foto usa la cámara trasera")
        page.locator("input[aria-label='Foto de la factura']").set_input_files(str(f1)); page.wait_for_timeout(400)
        check(page.locator(".escaner-pag").count() == 1 and page.get_by_role("button", name="📷 Añadir otra página").is_visible(), "tras la foto deja añadir otra página")
        page.locator("input[aria-label='Foto de otra página']").set_input_files(str(f2)); page.wait_for_timeout(400)
        check(page.locator(".escaner-pag").count() == 2, "dos páginas")
        page.screenshot(path=str(SHOTS / "movil_escaner_paginas.png"), full_page=True)
        page.get_by_role("button", name="Leer la factura (2 páginas)").click()
        try: page.locator("table.escaner-tabla").wait_for(timeout=15000)
        except Exception: print(page.locator("main").inner_text()[:800]); print(errores); raise
        txt = page.locator("main").inner_text()
        check(page.evaluate("() => window.__pdfPaginas") == 2, "las 2 fotos se juntan en un PDF de 2 páginas")
        check("FOTO-1" in page.locator("main").evaluate("m => [...m.querySelectorAll('input')].map(i => i.value).join(' ')") and "12,1" in page.locator("main").evaluate("m => [...m.querySelectorAll('input')].map(i => i.value).join(' ')"), "lee el número (pág. 1) y el total (pág. 2)")
        page.screenshot(path=str(SHOTS / "movil_escaner_leido.png"), full_page=True)
        print(f"\nOK ({ok} comprobaciones)")
finally:
    srv.terminate()
    if errores: print("errores consola:", errores[:5])
