#!/usr/bin/env python3
"""Mantiene en app/index.html la lista <link rel="modulepreload"> con todos los módulos que main.js importa (directa o indirectamente).
Sin esta lista el navegador descubre los módulos de uno en uno, según los lee (una «cascada» de ~115 peticiones: ~4 s al abrir la app);
con ella los pide todos a la vez. Los que se cargan bajo demanda (import('...')) no entran.
Uso:  python3 scripts/gen_modulepreload.py          (reescribe index.html)
      python3 scripts/gen_modulepreload.py --check  (solo comprueba que está al día; sale con 1 si no)"""
import pathlib, re, sys

APP = pathlib.Path(__file__).resolve().parent.parent / "app"
IMP = re.compile(r"""(?:^|[;\s}])(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"](\.{1,2}/[^'"]+)['"]""", re.M)
INI, FIN = "<!-- modulepreload:inicio (scripts/gen_modulepreload.py) -->", "<!-- modulepreload:fin -->"

def grafo():
    vistos, cola = [], ["js/main.js"]
    while cola:
        rel = cola.pop(0)
        if rel in vistos: continue
        vistos.append(rel)
        src = (APP / rel).read_text(encoding="utf-8")
        for m in IMP.finditer(src):
            dest = (pathlib.PurePosixPath(rel).parent / m.group(1))
            partes = []
            for p in dest.parts:
                if p == "..": partes.pop()
                elif p != ".": partes.append(p)
            cola.append("/".join(partes))
    return sorted(vistos)

def bloque():
    return INI + "\n" + "\n".join(f'  <link rel="modulepreload" href="/{r}">' for r in grafo()) + "\n  " + FIN

idx = APP / "index.html"
html = idx.read_text(encoding="utf-8")
if INI in html:
    nuevo = re.sub(re.escape(INI) + r".*?" + re.escape(FIN), lambda _: bloque(), html, flags=re.S)
else:
    nuevo = html.replace('  <script type="module" src="/js/main.js"></script>', "  " + bloque() + '\n  <script type="module" src="/js/main.js"></script>')
if "--check" in sys.argv:
    if nuevo != html: print("index.html: la lista de modulepreload está desactualizada → python3 scripts/gen_modulepreload.py"); sys.exit(1)
    print(f"modulepreload al día ({len(grafo())} módulos)"); sys.exit(0)
idx.write_text(nuevo, encoding="utf-8"); print(f"index.html actualizado: {len(grafo())} módulos")
