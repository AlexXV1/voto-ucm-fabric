"""
Prueba de interfaz: crear una cuenta de votación con verificación del correo institucional.
Lee el código desde la bandeja local (Mailpit), igual que lo haría el estudiante.

Uso:  python frontend/e2e/prueba_cuenta.py [--rut 21222333-6 --correo vicente.lagos.demo@alumnos.ucm.cl]
Capturas: evidencias/cuentas/
"""
import argparse
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

RAIZ = Path(__file__).resolve().parents[2]
BASE = "http://127.0.0.1:5173"
MAILPIT = "http://localhost:8025"
SALIDA = RAIZ / "evidencias" / "cuentas"


def ultimo_codigo(correo: str) -> str | None:
    q = urllib.parse.quote(f"to:{correo}")
    with urllib.request.urlopen(f"{MAILPIT}/api/v1/search?query={q}") as r:
        mensajes = json.load(r).get("messages", [])
    if not mensajes:
        return None
    with urllib.request.urlopen(f"{MAILPIT}/api/v1/message/{mensajes[0]['ID']}") as r:
        texto = json.load(r)["Text"]
    m = re.search(r"\b(\d{6})\b", texto)
    return m.group(1) if m else None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--rut", default="21222333-6")
    ap.add_argument("--correo", default="vicente.lagos.demo@alumnos.ucm.cl")
    ap.add_argument("--clave", default="Mi-clave-segura-2026")
    a = ap.parse_args()
    SALIDA.mkdir(parents=True, exist_ok=True)
    sello = time.strftime("%Y%m%d-%H%M%S")
    ok = []

    with sync_playwright() as p:
        nav = p.chromium.launch(headless=True)
        pag = nav.new_page(viewport={"width": 1280, "height": 900})
        pag.goto(BASE + "/cuenta")
        pag.wait_for_load_state("networkidle")
        pag.get_by_label("RUT", exact=True).fill(a.rut)
        pag.get_by_label("Correo institucional", exact=True).fill(a.correo)
        pag.get_by_label("Clave nueva", exact=True).fill(a.clave)
        pag.get_by_label("Repita la clave", exact=True).fill(a.clave)
        pag.screenshot(path=str(SALIDA / f"{sello}-01-formulario.png"), full_page=True)
        pag.get_by_role("button", name="Enviar código a mi correo").click()
        expect(pag.get_by_label("Código de 6 dígitos")).to_be_visible(timeout=15000)
        ok.append(("formulario enviado; se pide el código", True))
        pag.screenshot(path=str(SALIDA / f"{sello}-02-pide-codigo.png"), full_page=True)

        codigo = None
        for _ in range(10):
            codigo = ultimo_codigo(a.correo)
            if codigo:
                break
            time.sleep(0.5)
        ok.append(("el correo con el código llegó a la bandeja", codigo is not None))

        bandeja = nav.new_page(viewport={"width": 1280, "height": 800})
        bandeja.goto(MAILPIT)
        bandeja.wait_for_load_state("networkidle")
        bandeja.get_by_text("Su código de verificación de Voto UCM").first.click()
        bandeja.wait_for_timeout(1000)
        bandeja.screenshot(path=str(SALIDA / f"{sello}-03-correo-recibido.png"))

        pag.get_by_label("Código de 6 dígitos").fill(codigo or "")
        pag.get_by_role("button", name="Activar cuenta").click()
        expect(pag.locator(".veredicto-si")).to_be_visible(timeout=15000)
        ok.append(("cuenta activada en la interfaz", "Cuenta activada" in pag.locator(".veredicto-si h2").inner_text()))
        pag.screenshot(path=str(SALIDA / f"{sello}-04-cuenta-activada.png"), full_page=True)

        movil = nav.new_page(viewport={"width": 390, "height": 844})
        movil.goto(BASE + "/cuenta")
        movil.wait_for_load_state("networkidle")
        ok.append(("sin desplazamiento horizontal en móvil", movil.evaluate("document.documentElement.scrollWidth") <= 390))
        nav.close()

    for nombre, resultado in ok:
        print(f"{'OK ' if resultado else 'FALLA'} {nombre}")
    fallas = [n for n, r in ok if not r]
    print(f"{len(ok) - len(fallas)}/{len(ok)} comprobaciones correctas. Capturas en {SALIDA.relative_to(RAIZ)}")
    return 1 if fallas else 0


if __name__ == "__main__":
    sys.exit(main())
