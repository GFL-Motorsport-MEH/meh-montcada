"""Roles y permisos: navegación según rol y matriz editable de Usuarios (Supabase simulado).
Uso:  python3 test/test_roles.py
"""
import re, subprocess, sys, time, pathlib
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB, TEST = ROOT / "app", ROOT / "test"
URL = "http://127.0.0.1:8767/"
SUPA = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm"
srv = subprocess.Popen([sys.executable, "-m", "http.server", "8767", "--bind", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
ok, errores = 0, []
def check(c, m):
    global ok
    if not c: raise AssertionError(m)
    ok += 1; print("  ok:", m)

def abrir(b, rol, ruta="academia"):
    page = b.new_page(viewport={"width": 1280, "height": 900})
    page.add_init_script(f"window.__ROL = '{rol}'")
    page.route(SUPA, lambda r: r.fulfill(path=str(TEST / "mock-supabase-academia.js"), content_type="application/javascript"))
    page.route(re.compile(r"https://cdn\.jsdelivr\.net/npm/xlsx@.*"), lambda r: r.fulfill(path=str(TEST / "mock-xlsx.js"), content_type="application/javascript"))
    page.route(re.compile(r"https://fonts\.(googleapis|gstatic)\.com/.*"), lambda r: r.abort())
    page.on("pageerror", lambda e: errores.append(str(e)))
    page.goto(URL + "#/" + ruta)
    page.wait_for_timeout(1500)
    return page
def tabs(page): return [t.strip() for t in page.locator(".tabs .tab, .subtabs .subtab").all_inner_texts()]  # pestañas y sub-pestañas de Ingresos

try:
    with sync_playwright() as p:
        try: b = p.chromium.launch()
        except Exception: b = p.chromium.launch(executable_path="/usr/bin/google-chrome")

        print("1. profesora: solo sus pestañas")
        pg = abrir(b, "profesora", "ac_pagos")
        t = tabs(pg); print("  ", t)
        for quiere in ["Horarios", "Calendario", "Tutorías", "Seguimiento", "Stocks"]:  # Grupos está dentro de Horarios; «Biblioteca y Mascotas» se llama ahora Stocks
            check(any(quiere in x for x in t), f"profesora ve {quiere}")
        for no in ["Pagos", "Remesas", "Alumnos", "Bajas", "Recogidas", "Tareas"]:
            check(not any(x.startswith(no) for x in t), f"profesora NO ve {no}")
        check([m.split("\n")[0].strip() for m in pg.locator(".modulos .modulo").all_inner_texts()] == ["Academia", "Teachers", "Alumnos"], "profesora ve los módulos Academia, Teachers y Alumnos (no Facturación)")
        pg.close()

        print("1b. profesora: módulo Teachers con su página principal y sin lo del equipo")
        pg = abrir(b, "profesora", "tr_portal")
        t = tabs(pg); print("  ", t)
        check(t == ["Mi portal", "Fichar", "Contrato y horario", "Documentos", "Configuración"], "profesora ve Mi portal, Fichar, Contrato y horario y Documentos (sin Bolsa de horas ni Equipo)")
        check(pg.evaluate("location.hash") == "#/tr_portal", "la profesora entra directamente en su página principal")
        pg.evaluate("window.location.hash = '#/tr_fichar'"); pg.wait_for_timeout(600)
        check(pg.locator(".banner.error").count() == 0 and pg.locator(".tr-subtabs").count() == 0 and "Avisos de horario" not in pg.locator("main").inner_text(), "Fichar de la profesora: solo lo suyo (sin Panel del equipo ni Cuadrante)")
        check(pg.locator(".tr-jornada").count() == 1 and pg.get_by_role("button", name="▶ Iniciar fichaje").count() == 1, "Fichar de la profesora: botón de iniciar fichaje")
        pg.evaluate("window.location.hash = '#/tr_portal'"); pg.wait_for_timeout(600)
        check(pg.locator("main").inner_text().count("Hola") >= 1 and pg.locator(".banner.error").count() == 0, "Mi portal de la profesora carga sin errores")
        pg.evaluate("window.location.hash = '#/tr_equipo'"); pg.wait_for_timeout(500)
        check(pg.evaluate("document.body.dataset.modulo") == "trabajadores" and pg.locator(".tabs .tab[aria-current=page]").first.inner_text().strip() == "Mi portal", "el enlace antiguo a Equipo lleva a Mi portal")
        # escenario: grupos hoy, alumnos (uno cumple años hoy), contrato y horas extra
        pg.evaluate("""() => { const m = window.__mock.db; const hoy = new Date(); const iso = (d) => d.toISOString().slice(0, 10); const dw = (hoy.getDay() + 6) % 7 + 1;
          const curso = m.cursos.find((c) => c.fecha_inicio <= iso(hoy) && iso(hoy) <= c.fecha_fin) || m.cursos.at(-1); const dd = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
          m.ac_profesoras.push({ id: 'prof-t', nombre: 'Admin Prueba', color: '#4f7cff', activa: true, orden: 1, profile_id: 'u-admin' });
          m.ac_grupos.push({ id: 'gt1', curso_id: curso.id, nombre: 'KIDS 1', nivel: 'Kids', profesora_id: 'prof-t', activo: true, capacidad: 8, miembros: [] },
                           { id: 'gt2', curso_id: curso.id, nombre: 'TEENS A2', nivel: 'A2', profesora_id: 'prof-t', activo: true, capacidad: 8});
          m.ac_sesiones.push({ id: 'st1', grupo_id: 'gt1', dia: dw, hora_inicio: '17:00', hora_fin: '18:00' }, { id: 'st2', grupo_id: 'gt2', dia: dw, hora_inicio: '18:00', hora_fin: '19:30' });
          const nac = (y) => `${y}-${iso(hoy).slice(5)}`;
          m.ac_alumnos.push({ id: 'a1', num: 1, nombre: 'Lucía', apellidos: 'Pérez Gil', estado: 'inscrito', fecha_nacimiento: nac(2016) }, { id: 'a2', num: 2, nombre: 'Hugo', apellidos: 'Martín Soler', estado: 'inscrito', fecha_nacimiento: '2015-03-02' }, { id: 'a3', num: 3, nombre: 'Marta', apellidos: 'Ruiz Vega', estado: 'inscrito', fecha_nacimiento: '2011-09-20' });
          m.ac_alumno_grupo.push({ id: 'm1', alumno_id: 'a1', grupo_id: 'gt1' }, { id: 'm2', alumno_id: 'a2', grupo_id: 'gt1' }, { id: 'm3', alumno_id: 'a3', grupo_id: 'gt2' });
          m.tr_contratos.push({ id: 'ct1', profile_id: 'u-admin', tipo: 'indefinido', jornada: 'parcial', horas_semana: 20, fecha_inicio: '2026-09-01', pendiente_validar: false });
          m.tr_horas.push({ id: 'h1', profile_id: 'u-admin', fecha: dd(-3), tipo: 'extra', horas: 3, concepto: 'Reunión de padres' });
          return import('/js/academia/api.js').then((x) => x.invalidar()); }""")
        pg.evaluate("window.dispatchEvent(new Event('hashchange'))"); pg.wait_for_timeout(1200)
        txt = pg.locator("main").inner_text()
        check(pg.locator("[data-t=portada]").count() == 1 and pg.locator("[data-t=calendario]").count() == 1 and pg.locator("[data-t=grupos-dia]").count() == 1 and pg.locator("[data-t=cumples]").count() == 1 and pg.locator("[data-t=talleres]").count() == 1 and pg.locator("[data-t=bolsa]").count() == 1 and pg.locator(".banner.error").count() == 0, "página principal: fichaje, calendario, horario del día, grupos, cumpleaños, talleres y bolsa de horas")
        dia_ok = pg.evaluate("(new Date().getDay() + 6) % 7") < 5
        if dia_ok: check("KIDS 1" in txt and "Lucía" in txt, "grupos del día y cumpleaños de sus alumnos de hoy")
        pg.set_viewport_size({"width": 1280, "height": 1500}); pg.wait_for_timeout(300)
        pg.screenshot(path=str(TEST / "shots" / "tr_portada_profesora.png"), full_page=True)
        pg.close()

        print("2. coordinación: academia sin pagos ni remesas")
        pg = abrir(b, "coordinacion")
        t = tabs(pg); print("  ", t)
        check(any("Alumnos" in x for x in t) and any("Bajas" in x for x in t), "coordinación ve Alumnos y Bajas")
        check(not any(x.startswith("Pagos") or x.startswith("Remesas") for x in t), "coordinación NO ve Pagos ni Remesas")
        pg.close()

        print("3. dirección: academia con pagos y remesas")
        pg = abrir(b, "direccion", "ac_pagos")
        t = tabs(pg)
        check(any(x.startswith("Pagos") for x in t) and any(x.startswith("Remesas") for x in t) and any("Escáner" in x for x in t), "dirección ve Pagos, Remesas y Escáner")
        check(not any(x.startswith("Balance") or x.startswith("Gastos") for x in t), "dirección NO ve Balance ni Gastos")
        pg.close()
        pg = abrir(b, "direccion", "tr_portal")
        check(tabs(pg)[:2] == ["Mi portal", "Fichar"] and "Equipo" not in tabs(pg), "dirección: Mi portal y Fichar, sin pestañas Equipo ni Bolsa de horas")
        pg.close()

        print("4. administrador: matriz editable")
        pg = abrir(b, "admin", "usuarios")
        expect(pg.get_by_role("heading", name="Usuarios y permisos")).to_be_visible(timeout=8000)
        pg.get_by_role("button", name="Permisos de los roles").click()
        expect(pg.locator("table.pr-matriz").first).to_be_visible(timeout=5000)
        check(pg.locator("table.pr-matriz").first.locator("th.pr-rol").count() == 5, "5 columnas: admin + 4 roles")
        check(pg.get_by_text("lo suyo", exact=False).count() == 0, "sin «lo suyo» en la pantalla de permisos")
        dc = pg.locator("#datos-compartidos")
        expect(dc).to_be_attached(timeout=5000)
        check(dc.get_attribute("open") is None, "datos compartidos: plegado")
        dc.locator("summary").click()
        fila_al = dc.locator("tr[data-dominio='alumnos']")
        check("Autorizaciones" in fila_al.inner_text() and "Grupos" in fila_al.inner_text(), "datos compartidos: quién ve los alumnos")
        check("su propio permiso" in dc.locator("tr[data-dominio='cuotas']").inner_text(), "datos compartidos: sin lista de edición = su propio permiso")
        sel = pg.get_by_role("button", name="Pagos · Coordinación")
        check(sel.inner_text().strip() == "—", "coordinación sin acceso a Pagos")
        sel.click()
        menu = pg.locator(".pn-menu")
        expect(menu).to_be_visible(timeout=3000)
        check(menu.locator("button").count() == 3, "menú con Sin acceso / Ver / Editar")
        menu.get_by_role("menuitemradio", name="Ver").click()
        check("Ver" in sel.inner_text() and "cambiado" in (sel.get_attribute("class") or ""), "la casilla muestra Ver y queda marcada como cambiada")
        g = pg.get_by_role("button", name="Grupos · Profesora")
        check("👤" in g.inner_text(), "Grupos de la profesora: solo asignados (👤)")
        g.click(); expect(pg.locator(".pn-menu")).to_be_visible(timeout=3000)
        check(pg.locator(".pn-menu button").count() == 5, "menú de alcance: 5 opciones (asignados y todo)")
        pg.wait_for_timeout(100); pg.keyboard.press("Escape"); pg.wait_for_timeout(150); check(pg.locator(".pn-menu").count() == 0, "Escape cierra el menú")
        check(pg.get_by_role("button", name="Guardar cambios (1)").is_enabled(), "cambio pendiente de guardar")
        pg.get_by_role("button", name="Guardar cambios (1)").click()
        pg.get_by_role("button", name="Guardar", exact=True).click()
        pg.wait_for_timeout(500)
        fila = [f for f in pg.evaluate("window.__mock.db.rol_permisos") if f["rol"] == "coordinacion" and f["permiso"] == "ac_pagos"]
        check(len(fila) == 1 and fila[0]["alcance"] == "todo" and fila[0]["editar"] is False, "permiso guardado en rol_permisos")
        pg.close()

        print("5. administrador: usuarios sin email, email, bloquear y eliminar")
        pg = abrir(b, "admin", "usuarios")
        expect(pg.get_by_role("heading", name="Usuarios y permisos")).to_be_visible(timeout=8000)
        check(pg.get_by_text("Sin dinero").count() == 0, "ya no existe la casilla «Sin dinero»")
        pg.get_by_label("Nombre del usuario nuevo").fill("Aroa Egea")
        pg.get_by_label("Rol del usuario nuevo").select_option("profesora")
        check(pg.get_by_label("Es profesora: crear su ficha").is_checked(), "rol profesora marca crear ficha")
        pg.get_by_role("button", name="Crear usuario").click()
        expect(pg.locator(".toast").last).to_contain_text("Ficha de profesora creada")
        fi = pg.evaluate("window.__mock.db.ac_profesoras.filter(f => f.nombre === 'Aroa Egea')")
        check(len(fi) == 1 and fi[0]["profile_id"] == pg.evaluate("window.__mock.db.profiles.find(p => p.nombre === 'Aroa Egea').id"), "la ficha se crea vinculada al usuario")
        expect(pg.locator(".toast").last).to_contain_text("Creado sin acceso")
        llamada = pg.evaluate("window.__mock.calls.filter(c => c.fn === 'admin-usuarios').at(-1).body")
        check(llamada["email"] == "" and "password" not in llamada, "alta sin email: sin email y sin contraseña")
        fila = lambda: pg.locator("table.tabla-usuarios tbody tr").filter(has=pg.locator("input[aria-label*='aroa' i]"))
        expect(fila().get_by_text("Sin acceso")).to_be_visible()
        check(fila().get_by_role("button", name="Nueva contraseña").count() == 0, "sin email no hay «Nueva contraseña»")
        fila().get_by_label(re.compile("^Email de")).fill("aroa@example.com")
        fila().get_by_role("button", name="Guardar").click()
        expect(pg.locator(".dialog .pass-provisional")).to_be_visible()
        llamada = pg.evaluate("window.__mock.calls.filter(c => c.fn === 'admin-usuarios').at(-1).body")
        check(llamada["accion"] == "email" and llamada["email"] == "aroa@example.com" and len(llamada["password"]) >= 12, "ponerle email crea el acceso con contraseña provisional")
        pg.locator(".dialog").get_by_role("button", name="Hecho").click()
        expect(fila().get_by_text("Activo", exact=True)).to_be_visible()
        fila().get_by_label(re.compile("^Email de")).fill("aroa.egea@example.com")
        fila().get_by_role("button", name="Guardar").click()
        pg.locator(".dialog").get_by_role("button", name="Cambiar email").click()
        expect(pg.locator(".toast").last).to_contain_text("Email cambiado")
        check(pg.evaluate("window.__mock.db.profiles.find(p => p.nombre === 'Aroa Egea').email") == "aroa.egea@example.com", "cambiar el email")
        fila().get_by_role("button", name="Bloquear").click()
        pg.locator(".dialog").get_by_role("button", name="Bloquear").click()
        expect(pg.locator(".toast").last).to_contain_text("Acceso bloqueado")
        expect(fila().get_by_text("Bloqueado")).to_be_visible()
        fila().get_by_role("button", name="Desbloquear").click()
        expect(pg.locator(".toast").last).to_contain_text("Acceso desbloqueado")
        fila().get_by_role("button", name="Eliminar").click()
        pg.locator(".dialog").get_by_role("button", name="Eliminar para siempre").click()
        pg.wait_for_timeout(400)
        check(pg.evaluate("window.__mock.db.profiles.some(p => p.nombre === 'Aroa Egea')") is False, "eliminar el usuario")
        pg.get_by_label("Nombre del usuario nuevo").fill("Paula Alcala")
        pg.get_by_label("Rol del usuario nuevo").select_option("coordinacion")
        pg.get_by_role("button", name="Crear usuario").click()
        fp = pg.locator("table.tabla-usuarios tbody tr").filter(has=pg.locator("input[aria-label*='paula' i]"))
        expect(fp.get_by_role("button", name="Crear ficha")).to_be_visible()
        check(fp.get_by_text("Sin ficha: no verá nada suyo").count() == 0, "coordinación puede tener ficha de profesora, sin el aviso de «no verá nada»")
        fp.get_by_role("button", name="Crear ficha").click(); pg.wait_for_timeout(500)
        hc = fp.get_by_label(re.compile("^Horas de contrato de")); hc.fill("20"); hc.dispatch_event("change"); pg.wait_for_timeout(400)
        check(pg.evaluate("window.__mock.db.ac_profesoras.some(p => p.horas_semana == 20)") and fp.get_by_label(re.compile(" da clase$")).is_checked(), "ficha de profesora en Usuarios: color, horas de contrato y «da clase»")
        yo_fila = pg.locator("table.tabla-usuarios tbody tr").first
        check(yo_fila.get_by_role("button", name="Eliminar").count() == 0 and yo_fila.get_by_role("button", name="Bloquear").count() == 0, "uno mismo no puede bloquearse ni eliminarse")
        pg.close()

        print("6. centro: usuarios limitados a un centro")
        pg = abrir(b, "admin", "usuarios")
        expect(pg.get_by_role("heading", name="Usuarios y permisos")).to_be_visible(timeout=8000)
        check(pg.get_by_label("Centro", exact=True).count() == 1, "admin ve el selector de centro de la cabecera")
        pg.get_by_label("Nombre del usuario nuevo").fill("Lola Centro")
        pg.get_by_label("Rol del usuario nuevo").select_option("profesora")
        pg.get_by_label("Centro del usuario nuevo").select_option("ce2")
        pg.get_by_role("button", name="Crear usuario").click()
        pg.wait_for_timeout(500)
        llamada = pg.evaluate("window.__mock.calls.filter(c => c.fn === 'admin-usuarios').at(-1).body")
        check(llamada["centro_id"] == "ce2", "el alta manda el centro elegido")
        fl = pg.locator("table.tabla-usuarios tbody tr").filter(has=pg.locator("input[aria-label*='lola' i]"))
        check(fl.get_by_label(re.compile("^Centro de")).input_value() == "ce2", "la fila muestra su centro")
        check(pg.evaluate("window.__mock.db.ac_profesoras.find(f => f.nombre === 'Lola Centro').centro_id") == "ce2", "su ficha de profesora nace en ese centro")
        fl.get_by_label(re.compile("^Centro de")).select_option("")
        fl.get_by_role("button", name="Guardar").click()
        pg.wait_for_timeout(400)
        check(pg.evaluate("window.__mock.db.profiles.find(p => p.nombre === 'Lola Centro').centro_id") is None, "se puede volver a «Todos los centros»")
        pg.close()

        print("7. centro: datos separados y cabecera fija")
        pg = abrir(b, "admin", "academia")
        pg.evaluate("""() => { const d = window.__mock.db; d.ac_alumnos.push({ id: 'al-m', num: 9001, apellidos: 'Montcada', nombre: 'Ana', estado: 'inscrito', centro_id: 'ce1' }, { id: 'al-a', num: 9002, apellidos: 'Alcantarilla', nombre: 'Bea', estado: 'inscrito', centro_id: 'ce2' }); }""")
        cuenta = lambda: pg.evaluate("import('./js/academia/api.js').then(m => { m.invalidar(); return m.alumnos(); }).then(l => l.map(a => a.id).filter(i => i.startsWith('al-')).sort().join())")
        check(cuenta() == "al-a,al-m", "sin centro elegido se ven los alumnos de todos")
        pg.get_by_label("Centro", exact=True).select_option("ce2")
        check(cuenta() == "al-a", "al cambiar a Alcantarilla no salen los de Montcada")
        pg.get_by_label("Centro", exact=True).select_option("ce1")
        check(cuenta() == "al-m", "en Montcada solo salen los de Montcada")
        pg.close()
        pg = b.new_page(viewport={"width": 1280, "height": 900})
        pg.add_init_script("window.__ROL = 'coordinacion'; window.__CENTRO_PERFIL = 'ce2'")
        pg.route(SUPA, lambda r: r.fulfill(path=str(TEST / "mock-supabase-academia.js"), content_type="application/javascript"))
        pg.route(re.compile(r"https://cdn\.jsdelivr\.net/npm/xlsx@.*"), lambda r: r.fulfill(path=str(TEST / "mock-xlsx.js"), content_type="application/javascript"))
        pg.route(re.compile(r"https://fonts\.(googleapis|gstatic)\.com/.*"), lambda r: r.abort())
        pg.on("pageerror", lambda e: errores.append(str(e)))
        pg.goto(URL + "#/academia")
        pg.wait_for_timeout(1500)
        check(pg.get_by_label("Centro", exact=True).count() == 0, "limitado a un centro: no hay selector")
        check(pg.locator(".header-controls .pill", has_text="Alcantarilla").count() == 1, "limitado a un centro: ve su centro fijo")
        check(pg.evaluate("window.__mock.db.centros.length") == 2, "hay dos centros")
        pg.close()
        check(not errores, f"sin errores de página: {errores[:2]}")
finally:
    srv.terminate()
print(f"\nTODO OK ({ok} comprobaciones)")
