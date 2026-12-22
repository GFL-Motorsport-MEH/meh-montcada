"""Prueba de Configuración › OneDrive › Carpetas que usa la app (od_enlaces) y de las fichas por centro con un Supabase simulado (sin red ni datos reales).
Uso:  python3 test/test_od_enlaces.py
"""
import json, re, subprocess, sys, time, pathlib, tempfile
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
SHOTS = TEST / "shots"; SHOTS.mkdir(exist_ok=True)
URL = "http://127.0.0.1:8772/"
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
XLSX = re.compile(r"https://cdn\.jsdelivr\.net/npm/xlsx@.*")

srv = subprocess.Popen([sys.executable, "-m", "http.server", "8772", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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

        print("carpetas enlazadas")
        page.goto(URL + "#/ac_alumnos")
        page.wait_for_timeout(1200)
        page.evaluate("""() => { const d = window.__mock.db; d.od_enlaces = [
          { clave: 'gestoria.facturas', modulo: 'Facturación', titulo: 'Facturas y nóminas', descripcion: 'Escáner y envío', uso: 'en_uso', ruta_defecto: 'MEH/0. Gestoria/Facturas & Nominas', item_id: 'ge', ruta: 'MEH/0. Gestoria', estado: 'ok', orden: 10 },
          { clave: 'academia.fichas.montcada', modulo: 'Alumnos', titulo: 'Fichas de inscripción · Montcada', descripcion: null, uso: 'en_uso', ruta_defecto: 'MEH/x', item_id: 'perdida', ruta: 'MEH/vieja', estado: 'no_encontrada', orden: 20 },
          { clave: 'academia.protocolos', modulo: 'Academia', titulo: 'Protocolos', descripcion: 'Para el futuro', uso: 'futuro', ruta_defecto: null, item_id: null, ruta: null, estado: null, orden: 30 } ];
          localStorage.setItem('meh.config.sec', 'onedrive'); }""")
        ir(page, "config")
        if page.locator(".seg-btn", has_text="OneDrive").count(): page.locator(".seg-btn", has_text="OneDrive").click(); page.wait_for_timeout(600)
        caja = page.locator(".od-enlaces")
        expect(caja).to_be_visible(timeout=6000)
        check(caja.locator("tr[data-clave]").count() == 3, "3 huecos en la tabla")
        check(caja.locator("tr[data-clave='academia.protocolos']").get_by_text("Preparada").count() == 1, "hueco futuro marcado como Preparada")
        check("Fichas de inscripción" in caja.locator(".banner.warn").inner_text(), "aviso de la carpeta en uso que no se encuentra")
        check(caja.locator("tr[data-clave='academia.fichas.montcada'] .pill.error").count() == 1, "estado ⚠ No se encuentra")
        caja.locator("tr[data-clave='academia.fichas.montcada']").get_by_role("button", name="Cambiar…").click()
        dr = page.locator(".drawer")
        expect(dr.get_by_role("button", name=re.compile("0. MEH Montcada|1. Gestion Academica")).first).to_be_visible(timeout=4000)
        dr.get_by_role("button", name=re.compile("1. Gestion Academica")).click(); page.wait_for_timeout(300)
        dr.get_by_role("button", name=re.compile("0. MEH Montcada")).click(); page.wait_for_timeout(300)
        dr.get_by_role("button", name=re.compile("Fichas de inscripcion")).click(); page.wait_for_timeout(300)
        check("Fichas de inscripcion" in dr.inner_text(), "el selector entra hasta la carpeta")
        dr.get_by_role("button", name="Enlazar esta carpeta").click(); page.wait_for_timeout(600)
        e = [x for x in db(page, "od_enlaces") if x["clave"] == "academia.fichas.montcada"][0]
        check(e["item_id"] == "fi" and e["estado"] == "ok", "carpeta enlazada por identificador")
        check(caja.locator("tr[data-clave='academia.fichas.montcada'] .pill.ok").count() == 1 and caja.locator(".banner.warn").count() == 0, "la tabla se repinta enlazada y sin aviso")
        # enlazar y quitar un hueco futuro
        caja.locator("tr[data-clave='academia.protocolos']").get_by_role("button", name="Elegir carpeta…").click()
        dr = page.locator(".drawer"); expect(dr.get_by_role("button", name=re.compile("0. Gestoria"))).to_be_visible(timeout=4000)
        dr.get_by_role("button", name=re.compile("0. Gestoria")).click(); page.wait_for_timeout(300)
        dr.get_by_role("button", name="Enlazar esta carpeta").click(); page.wait_for_timeout(600)
        check([x for x in db(page, "od_enlaces") if x["clave"] == "academia.protocolos"][0]["item_id"] == "ge", "hueco futuro enlazado")
        caja.locator("tr[data-clave='academia.protocolos']").get_by_role("button", name="Quitar").click(); page.wait_for_timeout(300)
        page.locator(".modal-center").get_by_role("button", name="Quitar enlace").click(); page.wait_for_timeout(600)
        check([x for x in db(page, "od_enlaces") if x["clave"] == "academia.protocolos"][0]["item_id"] is None, "quitar enlace deja el hueco vacío")
        check(caja.locator("tr[data-clave='gestoria.facturas']").get_by_role("button", name="Quitar").count() == 0, "las carpetas en uso no se pueden dejar sin enlace")
        # preparar un hueco nuevo
        caja.locator("summary", has_text="Preparar una carpeta").click()
        caja.get_by_label("Módulo").select_option("Marketing")
        caja.get_by_label("Para qué").fill("Fotos de eventos")
        caja.get_by_role("button", name="Preparar", exact=True).click(); page.wait_for_timeout(700)
        nuevo = [x for x in db(page, "od_enlaces") if x["clave"] == "marketing.fotos_de_eventos"]
        check(len(nuevo) == 1 and nuevo[0]["uso"] == "futuro", "hueco nuevo creado como futuro")
        caja.get_by_role("button", name="Comprobar todas").click(); page.wait_for_timeout(800)
        check(caja.locator("tr[data-clave]").count() == 4, "comprobar todas repinta la tabla")
        page.screenshot(path=str(SHOTS / "od_enlaces.png"), full_page=True)

        print("fichas por centro")
        r = page.evaluate("() => import('/js/academia/fichas_inscripcion.js').then((m) => m.sincronizarFichas({ centroActual: () => ({ nombre: 'MONTCADA' }), state: { cursos: [] } })).then(() => 'ok', (e) => e.message)")
        check(page.evaluate("() => window.__mock.fichasPedidas") == ["montcada"], f"las fichas se piden por centro 'montcada' ({r})")

        check(not [e for e in errores if "favicon" not in e and "ERR_FAILED" not in e], "sin errores en consola: " + "; ".join(errores[:3]))
    print(f"\nOK: {ok} comprobaciones")
finally:
    srv.terminate()
