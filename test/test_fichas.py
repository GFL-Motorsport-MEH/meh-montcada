"""Protocolos: informativos, fichas rellenables, firmas y hoja pendiente de escanear (Supabase simulado).
Uso:  python3 test/test_fichas.py
"""
import re, subprocess, sys, time, pathlib
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
URL = "http://127.0.0.1:8769/"
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
srv = subprocess.Popen([sys.executable, "-m", "http.server", "8769", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
ok, errores = 0, []
def check(c, m):
    global ok
    if not c: raise AssertionError(m)
    ok += 1; print("  ok:", m)
def db(page, t): return page.evaluate("t => window.__mock.db[t]", t)

FICHA = """## Datos
Alumno | alumno
Motivo | opcion: A; B
Hecho | criterios: 3; 2; 1; NO
- Uno
- Dos
Acuerdos | tabla(2): Actuación; Plazo@fecha
@firma Firma profesora | profesora
@firma Firma familia | familia
"""
SEMILLA = """() => { const m = window.__mock.db;
  m.ac_profesoras.push({ id: 'p1', nombre: 'Mar Franco', activa: true, orden: 0, profile_id: 'u-admin', siglas: 'MF' });
  m.ac_alumnos.push({ id: 'a1', num: 1, nombre: 'Ana', apellidos: 'García', estado: 'inscrito', nivel: 'LEVEL 2', modalidad: 'Kids' });
  m.ac_documentos.push({ id: 'd1', titulo: 'Protocolo X', categoria: 'Evaluación', contenido: '# Hola\\n\\n| a | b |\\n| 1 | 2 |', version: 1, estado: 'vigente', tipo: 'informativo', orden: 1, confidencial: false, modulo: 'tutorias', created_at: '2026-12-01', updated_at: '2026-12-01' },
    { id: 'd2', titulo: 'Ficha de prueba', categoria: 'Evaluación', contenido: 'Instrucciones', version: 1, estado: 'vigente', tipo: 'ficha', orden: 2, confidencial: false, modulo: 'tutorias', ficha_de: 'd1', ficha: %s, created_at: '2026-12-01', updated_at: '2026-12-01' });
}""" % __import__("json").dumps(FICHA)

def ir(page, ruta):
    page.evaluate("r => { window.location.hash = '#/' + r }", ruta)
    page.wait_for_timeout(450)
    expect(page.locator(".loading")).to_have_count(0, timeout=8000)

def abrir(b, rol="admin"):
    page = b.new_page(viewport={"width": 1280, "height": 900})
    page.add_init_script(f"window.__ROL = '{rol}'; window.__SEED = {SEMILLA}")
    page.route(SUPA, lambda r: r.fulfill(path=str(TEST / "mock-supabase-academia.js"), content_type="application/javascript"))
    page.route(re.compile(r"https://fonts\.(googleapis|gstatic)\.com/.*"), lambda r: r.abort())
    page.on("pageerror", lambda e: errores.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(URL + "#/ac_documentos"); page.wait_for_timeout(1500)
    return page

try:
    with sync_playwright() as p:
        try: b = p.chromium.launch()
        except Exception: b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
        print("1. lista de protocolos")
        pg = abrir(b)
        check(pg.locator(".ac-doc-item").count() == 2 and "📝" in pg.locator("main").inner_text(), "se ven el protocolo y su ficha")
        pg.locator(".ac-doc-item", has_text="Protocolo X").click(); pg.wait_for_timeout(300)
        check(pg.locator(".drawer table.data").count() >= 1 and "Ficha de prueba" in pg.locator(".drawer").inner_text(), "el protocolo muestra su tabla y las fichas que cuelgan de él")
        pg.keyboard.press("Escape")
        print("2. rellenar una ficha")
        pg.locator(".ac-doc-fila", has_text="Ficha de prueba").get_by_role("button", name="Rellenar").click(); pg.wait_for_timeout(500)
        d = pg.locator(".drawer")
        if 0: print("DBG", d.locator(".fi-ficha").count(), d.locator("input[type=radio]").count(), d.get_by_role("button", name="+ Añadir fila").count(), errores[:2], d.inner_text()[:300].replace("\n"," | "))
        check(d.locator(".fi-ficha").count() == 1 and d.locator("input[type=radio]").count() == 8 and d.get_by_role("button", name="+ Añadir fila").count() == 1, "la ficha se dibuja: criterios, tabla y firmas")
        d.locator(".buscador-alumno input").fill("García, Ana · nº 1"); d.locator(".buscador-alumno input").dispatch_event("change")
        d.locator(".fi-escala label").first.click()
        d.locator("table.fi-tabla").nth(1).locator("input[type=text]").first.fill("Llamar a la familia")
        d.get_by_role("button", name="Guardar").click(); pg.wait_for_timeout(600)
        fs = db(pg, "ac_fichas")
        check(len(fs) == 1 and fs[0]["alumno_id"] == "a1" and fs[0]["datos"]["hecho"]["hecho_uno"]["v"] == "3" and fs[0]["datos"]["acuerdos"][0]["actuacion"] == "Llamar a la familia", f"se guarda con alumno y respuestas {fs[0] if fs else None}")
        print("3. circuito de la firma de la familia")
        d.locator("select").first.select_option("enviada")
        d.get_by_role("button", name="Guardar").click(); pg.wait_for_timeout(600)
        check(db(pg, "ac_fichas")[0]["firma_familia"] == "pendiente_imprimir", "al enviarla queda pendiente de imprimir y firmar")
        pg.keyboard.press("Escape"); ir(pg, "ac_documentos")
        pg.get_by_role("button", name=re.compile("Hojas pendientes de escanear")).click(); pg.wait_for_timeout(500)
        check(pg.locator("main table.data tbody tr").count() == 1, "aparece en «Hojas pendientes de escanear»")
        pg.locator("main table.data tbody tr").first.click(); pg.wait_for_timeout(400)
        check(pg.locator(".drawer").get_by_role("button", name="🖨 Imprimir para firmar").count() == 1, "ofrece imprimir para firmar")
        pg.close()
        print("4. profesora: ve informativos y fichas, no edita protocolos")
        pg = abrir(b, "profesora")
        check(pg.get_by_role("button", name="+ Protocolo").count() == 0 and pg.locator(".ac-doc-item").count() == 2, "la profesora lee pero no crea protocolos")
    check(not errores, f"sin errores de JavaScript: {errores[:3]}")
    print(f"\nTODO OK ({ok} comprobaciones)")
finally:
    srv.terminate()
