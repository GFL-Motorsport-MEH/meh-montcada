"""Ejecuta solo una parte de test/test_academia.py (con su preparación) en lugar de las 300 comprobaciones.
Uso:  python3 test/test_academia_solo.py remesas          (un grupo)
      python3 test/test_academia_solo.py 8b 12c2          (secciones sueltas, más las de preparación del grupo «base»)
      python3 test/test_academia_solo.py --lista          (muestra los grupos y las secciones)
El script completo no se toca: este lo lee, envuelve cada sección «N. título» en un «if» y ejecuta solo las elegidas.
Antes de publicar se sigue lanzando el completo: python3 test/test_academia.py"""
import pathlib, re, sys

ORIGEN = pathlib.Path(__file__).resolve().parent / "test_academia.py"
BASE = ["1", "3", "4", "5"]  # arranque, profesora, aula, grupo y alumno nuevo: lo que casi todo lo demás necesita
GRUPOS = {
    "alumnos": BASE + ["6", "6b"],
    "pagos": BASE + ["7", "7b", "7c", "7d"],
    "fichas": BASE + ["6c"],
    "remesas": BASE + ["7", "8", "8b"],
    "calendario": BASE + ["9", "9b", "9c", "9d"],
    "tutorias": BASE + ["10", "10b"],
    "tareas": BASE + ["11"],
    "importar": BASE + ["12", "12b", "12b2", "12c", "12c2", "12d", "12e"],
    "seguimiento": BASE + ["12b", "12b2", "12c"],
    "trabajadores": BASE + ["12f"],
}
fuente = ORIGEN.read_text(encoding="utf-8")
lineas = fuente.split("\n")
INI = re.compile(r'^        print\("(\d+[a-z]?\d?)\. ')
marcas = [(i, INI.match(l).group(1)) for i, l in enumerate(lineas) if INI.match(l)]
ids = [m[1] for m in marcas]

args = sys.argv[1:]
if not args or args[0] in ("-h", "--help", "--lista"):
    print(__doc__); print("Grupos:", ", ".join(f"{k} = {' '.join(v)}" for k, v in GRUPOS.items())); print("Secciones:", " ".join(dict.fromkeys(ids))); sys.exit(0)
quiero = set(["1"])
for a in args:
    if a in GRUPOS: quiero.update(GRUPOS[a])
    else:
        quiero.update(BASE); quiero.add(a)
if not quiero <= set(ids): sys.exit(f"Sección desconocida: {sorted(quiero - set(ids))}. Usa --lista")

fin = next(i for i in range(marcas[-1][0], len(lineas)) if lineas[i].startswith("        b.close()"))
salida = lineas[:marcas[0][0]]
for n, (ini, ident) in enumerate(marcas):
    fin_n = marcas[n + 1][0] if n + 1 < len(marcas) else fin
    bloque = lineas[ini:fin_n]
    salida.append(f"        if {ident!r} in __QUIERO:")
    salida += [("    " + l if l.strip() else l) for l in bloque]
salida += lineas[fin:]
codigo = "\n".join(salida).replace('print(f"\\nTODO OK ({ok} comprobaciones)")', 'print(f"\\nTODO OK ({ok} comprobaciones, solo: {sorted(__QUIERO)})")')
sys.argv = [str(ORIGEN)]
exec(compile("__QUIERO = %r\n" % (set(quiero),) + codigo, str(ORIGEN), "exec"), {"__name__": "__main__", "__file__": str(ORIGEN)})
