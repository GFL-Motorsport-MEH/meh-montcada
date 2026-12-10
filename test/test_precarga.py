"""Comprueba que la lista de modulepreload de app/index.html está al día (si falta un módulo, la app vuelve a cargar en cascada)."""
import subprocess, sys, pathlib
r = subprocess.run([sys.executable, str(pathlib.Path(__file__).resolve().parent.parent / "scripts" / "gen_modulepreload.py"), "--check"], capture_output=True, text=True)
print(r.stdout.strip() or r.stderr.strip()); sys.exit(r.returncode)
