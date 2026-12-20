#!/usr/bin/env python3
"""
Arma la carpeta «para-publicar»: una copia de la web solo para mirar, lista para subir a
internet (por ejemplo arrastrándola a Netlify). Lleva tu orden, tus fotos, videos y notas,
pero nada para editar: quien la visite solo puede mirar.

No lleva la papelera, las copias de respaldo ni los archivos sueltos sin registrar.
Cada vez que cambies algo en tu archivo, vuelve a ejecutar esto y sube la carpeta de nuevo.
"""

import json
import os
import shutil
import sys

RAIZ = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(RAIZ, "web")
DATOS = os.path.join(RAIZ, "archivo")
SALIDA = os.path.join(RAIZ, "para-publicar")
MARCA = ".hecha-por-publicar"
IGNORAR = shutil.ignore_patterns(".DS_Store", "*.tmp")


def tamano(ruta):
    total = 0
    for base, _, archivos in os.walk(ruta):
        total += sum(os.path.getsize(os.path.join(base, a)) for a in archivos)
    return total


def main():
    # la carpeta se rehace entera, pero solo si la hizo este mismo script
    if os.path.exists(SALIDA):
        if not os.path.exists(os.path.join(SALIDA, MARCA)):
            print(f"Ya existe una carpeta «para-publicar» que no hizo este script: {SALIDA}")
            print("Muévela o cámbiale el nombre y vuelve a intentarlo.")
            sys.exit(1)
        shutil.rmtree(SALIDA)

    shutil.copytree(WEB, SALIDA, ignore=IGNORAR)
    open(os.path.join(SALIDA, MARCA), "w").close()
    open(os.path.join(SALIDA, ".nojekyll"), "w").close()  # por si se sube a GitHub Pages

    with open(os.path.join(DATOS, "datos.json"), encoding="utf-8") as f:
        items = json.load(f).get("items", [])

    os.makedirs(os.path.join(SALIDA, "archivo", "medios"))
    publicadas, faltan = [], []
    for item in items:
        ok = True
        for clave in ("archivo", "portada"):
            valor = item.get(clave)
            if not valor:
                continue
            origen = os.path.join(DATOS, valor)
            if os.path.isfile(origen):
                shutil.copy2(origen, os.path.join(SALIDA, "archivo", valor))
            else:
                ok = False
                faltan.append(valor)
        if ok:
            publicadas.append(item)

    with open(os.path.join(SALIDA, "archivo", "datos.json"), "w", encoding="utf-8") as f:
        json.dump({"version": 1, "items": publicadas}, f, ensure_ascii=False, indent=2)

    print()
    print("  Lista la carpeta para publicar:")
    print(f"  {SALIDA}")
    print(f"  {len(publicadas)} cosas · {tamano(SALIDA) / 1024 / 1024:.1f} MB")
    if faltan:
        print(f"  (se omitieron {len(faltan)} cosas cuyo archivo ya no está en archivo/medios)")
    grandes = [i["archivo"] for i in publicadas if i.get("archivo")
               and os.path.getsize(os.path.join(DATOS, i["archivo"])) > 25 * 1024 * 1024]
    if grandes:
        print("  Archivos de más de 25 MB (algunos sitios no los aceptan; Netlify sí):")
        for g in grandes:
            print("   -", g)
    print()
    print("  Para ponerla en internet, arrastra esa carpeta a tu sitio en Netlify")
    print("  (pestaña «Deploys»). Quien tenga el enlace podrá mirar, pero no editar.")
    print()


if __name__ == "__main__":
    main()
