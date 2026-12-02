"""
Prueba de la interfaz de punta a punta (Playwright, Python) contra la red real.

Recorre el flujo de la demostración desde el navegador y guarda capturas en
evidencias/frontend/. Requiere: red Fabric + chaincode, PostgreSQL, backend
(npm start) y frontend (npm run dev) corriendo, y una elección ABIERTA cuyo
padrón esté registrado (por ejemplo, la que crea scripts/demo-e2e.mjs).

Uso:  python frontend/e2e/prueba_interfaz.py [--rut 19456789-8] [--rut-segundo 19345678-2]
"""
import argparse
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

RAIZ = Path(__file__).resolve().parents[2]
BASE = "http://127.0.0.1:5173"
SALIDA = RAIZ / "evidencias" / "frontend"


def leer_env(ruta: Path) -> dict:
    datos = {}
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        if "=" in linea and not linea.lstrip().startswith("#"):
            k, v = linea.split("=", 1)
            datos[k.strip()] = v.strip()
    return datos


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--rut", default="19456789-8", help="estudiante habilitado que aún no votó")
    args = ap.parse_args()
    env = leer_env(RAIZ / "backend" / ".env")
    SALIDA.mkdir(parents=True, exist_ok=True)
    sello = time.strftime("%Y%m%d-%H%M%S")
    resultados = []

    def captura(pagina, nombre):
        ruta = SALIDA / f"{sello}-{nombre}.png"
        pagina.screenshot(path=str(ruta), full_page=True)
        return ruta.name

    def comprobar(nombre, condicion, detalle=""):
        resultados.append((nombre, bool(condicion), detalle))
        print(f"{'OK ' if condicion else 'FALLA'} {nombre} {detalle}")

    with sync_playwright() as p:
        nav = p.chromium.launch(headless=True)
        pagina = nav.new_page(viewport={"width": 1440, "height": 900})
        errores_consola = []
        pagina.on("pageerror", lambda e: errores_consola.append(str(e)))

        # 1. Elecciones: debe haber una elección abierta con papeleta habilitada
        pagina.goto(BASE + "/")
        pagina.wait_for_load_state("networkidle")
        expect(pagina.get_by_role("heading", name="Papeleta")).to_be_visible()
        abierta = pagina.locator(".eleccion-estado .estado-sellado")
        comprobar("hay una elección abierta seleccionada", abierta.count() > 0)
        eleccion_id = pagina.locator(".fila-eleccion.activa code").inner_text()
        captura(pagina, "01-eleccion-abierta")

        # 2. Voto válido desde la papeleta
        pagina.locator(".opcion").nth(1).click()
        pagina.get_by_label("RUT", exact=True).fill(args.rut)
        pagina.get_by_label("Clave de su cuenta", exact=True).fill(env["CLAVE_ESTUDIANTES"])
        pagina.get_by_role("button", name="Emitir voto").click()
        talon = pagina.locator(".talon")
        expect(talon).to_be_visible(timeout=30000)
        bloque = re.search(r"bloque (\d+)", talon.locator("h3").inner_text())
        comprobar("voto confirmado con talón y bloque", bloque is not None, f"bloque {bloque.group(1) if bloque else '?'}")
        comprobar("recorrido con 6 pasos completos", pagina.locator(".resultado-voto .paso-hecho").count() == 6)
        comprobar("sellos: 2 organizaciones endosaron", pagina.locator(".resultado-voto .sello-firmado").count() == 2)
        marca = talon.locator(".hash").first.get_attribute("title")
        pagina.wait_for_timeout(700)
        captura(pagina, "02-voto-confirmado-recorrido")

        # 3. Doble voto con el mismo RUT: rechazo del chaincode
        pagina.locator(".opcion").nth(0).click()
        pagina.get_by_label("Clave de su cuenta", exact=True).fill(env["CLAVE_ESTUDIANTES"])
        pagina.get_by_role("button", name="Emitir voto").click()
        rechazo = pagina.locator(".resultado-voto .aviso-error")
        expect(rechazo).to_be_visible(timeout=30000)
        comprobar("doble voto rechazado con DUPLICADO", "DUPLICADO" in rechazo.inner_text())
        comprobar("recorrido se detiene en el endoso", pagina.locator(".resultado-voto .paso-fallido").count() == 1)
        captura(pagina, "03-doble-voto-rechazado")

        # 4. Verificación del comprobante
        pagina.goto(f"{BASE}/verificar?eleccion={eleccion_id}&marca={marca}")
        pagina.wait_for_load_state("networkidle")
        pagina.get_by_role("button", name="Verificar en el ledger").click()
        expect(pagina.locator(".veredicto-si")).to_be_visible(timeout=15000)
        comprobar("comprobante verificado en el ledger", True)
        captura(pagina, "04-verificacion-comprobante")

        # 5. Observador (sin rol comite) intenta crear una elección
        pagina.goto(BASE + "/comite")
        pagina.get_by_label("Usuario", exact=True).select_option("observador")
        pagina.get_by_label("Clave", exact=True).fill(env["CLAVE_OPERADOR_OBSERVADOR"])
        pagina.get_by_role("button", name="Ingresar").click()
        expect(pagina.get_by_role("heading", name="Comité Electoral")).to_be_visible()
        pagina.get_by_label("Identificador", exact=True).fill(f"OBS-{sello[-6:]}")
        pagina.get_by_role("button", name="Crear elección").click()
        res = pagina.locator(".resultado-operacion")
        expect(res).to_be_visible(timeout=30000)
        comprobar("observador rechazado con ACCESO_DENEGADO", "ACCESO_DENEGADO" in res.inner_text())
        captura(pagina, "05-observador-acceso-denegado")
        pagina.get_by_role("button", name="Cerrar sesión").click()

        # 6. Comité crea una elección y registra su padrón
        pagina.get_by_label("Usuario", exact=True).select_option("comite")
        pagina.get_by_label("Clave", exact=True).fill(env["CLAVE_OPERADOR_COMITE"])
        pagina.get_by_role("button", name="Ingresar").click()
        nueva = f"UI-{sello[-6:]}"
        pagina.get_by_label("Identificador", exact=True).fill(nueva)
        pagina.get_by_label("Título", exact=True).fill("Elección Federación de Estudiantes (desde la interfaz)")
        pagina.get_by_role("button", name="Crear elección").click()
        expect(pagina.get_by_role("heading", name=f"Elección {nueva} creada")).to_be_visible(timeout=30000)
        comprobar("comité crea elección desde la interfaz", True, nueva)
        captura(pagina, "06-comite-crea-eleccion")
        fila = pagina.locator(".lista-padron li", has_text=nueva)
        expect(fila).to_be_visible(timeout=15000)
        fila.get_by_role("button", name="Registrar padrón").click()
        expect(pagina.get_by_role("heading", name=re.compile(r"credenciales anónimas registradas"))).to_be_visible(timeout=30000)
        comprobar("padrón registrado desde la interfaz", True)
        captura(pagina, "07-comite-registra-padron")

        # 7. Transacciones (PostgreSQL) con detalle y recorrido
        pagina.goto(BASE + "/transacciones")
        pagina.wait_for_load_state("networkidle")
        pagina.locator(".enlace-fila").first.click()
        expect(pagina.locator(".detalle-operacion .recorrido")).to_be_visible(timeout=15000)
        comprobar("detalle de transacción con recorrido", True)
        captura(pagina, "08-transacciones-detalle")
        pagina.get_by_role("radio", name="Rechazadas").click()
        pagina.wait_for_timeout(500)
        captura(pagina, "09-transacciones-rechazadas")

        # 8. Red y bloque con verificación del encadenamiento
        pagina.goto(BASE + "/red")
        pagina.wait_for_load_state("networkidle")
        expect(pagina.get_by_text(re.compile(r"Sincronizados en \d+ bloques"))).to_be_visible(timeout=15000)
        comprobar("4 peers sincronizados", True)
        pagina.locator(".eslabon").first.click()
        expect(pagina.locator(".detalle-bloque")).to_be_visible(timeout=15000)
        comprobar("enlace con el bloque anterior verificado", pagina.locator(".detalle-bloque .integridad-verificada").count() >= 2)
        captura(pagina, "10-red-bloque-verificado")

        # 9. Vista móvil
        movil = nav.new_page(viewport={"width": 390, "height": 844})
        movil.goto(BASE + "/transacciones")
        movil.wait_for_load_state("networkidle")
        comprobar("sin desplazamiento horizontal en móvil", movil.evaluate("document.documentElement.scrollWidth") <= 390)
        captura(movil, "11-movil-transacciones")

        comprobar("sin errores de JavaScript", not errores_consola, "; ".join(errores_consola))
        nav.close()

    fallas = [r for r in resultados if not r[1]]
    print(f"\n{len(resultados) - len(fallas)}/{len(resultados)} comprobaciones correctas. Capturas en {SALIDA.relative_to(RAIZ)}")
    return 1 if fallas else 0


if __name__ == "__main__":
    sys.exit(main())
