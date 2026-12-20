#!/usr/bin/env python3
"""
A imagen y semejanza — servidor local del archivo de inspiraciones.

Sirve la web (carpeta «web») en http://localhost:8787 y guarda todo lo que
añades en la carpeta «archivo» de este mismo equipo:

    archivo/datos.json        la lista de cosas guardadas (títulos, notas, enlaces…)
    archivo/medios/           las imágenes, videos y audios (si copias un archivo aquí a mano,
                              aparece solo en la web la próxima vez que la abras; si lo
                              borras de aquí, desaparece de la web y queda anotado en la papelera)
    archivo/papelera/         lo que eliminas (por si te arrepientes)

Solo usa la biblioteca estándar de Python 3, no hay que instalar nada.
Solo escucha en 127.0.0.1: nadie fuera de este computador puede verlo.
"""

import json
import mimetypes
import os
import re
import secrets
import shutil
import sys
import threading
import unicodedata
import urllib.parse
import urllib.request
import webbrowser
from datetime import datetime
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

RAIZ = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(RAIZ, "web")
DATOS = os.path.join(RAIZ, "archivo")
MEDIOS = os.path.join(DATOS, "medios")
PAPELERA = os.path.join(DATOS, "papelera")
BD = os.path.join(DATOS, "datos.json")
PUERTO = 8787
FIRMA = "a-imagen-y-semejanza"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
      "(KHTML, like Gecko) Version/17.0 Safari/605.1.15")

for tipo, ext in [("image/webp", ".webp"), ("image/avif", ".avif"), ("image/heic", ".heic"),
                  ("audio/mp4", ".m4a"), ("audio/flac", ".flac"), ("audio/ogg", ".ogg"),
                  ("audio/wav", ".wav"), ("audio/mpeg", ".mp3"), ("video/mp4", ".mp4"),
                  ("video/quicktime", ".mov"), ("video/webm", ".webm"), ("font/ttf", ".ttf"),
                  ("text/javascript", ".js")]:
    mimetypes.add_type(tipo, ext)

CAMPOS = {"tipo", "titulo", "credito", "nota", "etiquetas", "enlace", "archivo", "mime",
          "portada", "ancho", "alto", "texto", "sitio"}
TIPOS = {"imagen", "musica", "video", "texto", "enlace"}

cerrojo = threading.Lock()


# ---------------------------------------------------------------- datos

def leer():
    if not os.path.exists(BD):
        return []
    with open(BD, encoding="utf-8") as f:
        return json.load(f).get("items", [])


def escribir(items):
    tmp = BD + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"version": 1, "items": items}, f, ensure_ascii=False, indent=2)
    if os.path.exists(BD):
        shutil.copy2(BD, os.path.join(DATOS, "datos.anterior.json"))
    os.replace(tmp, BD)


def nuevo_id():
    return datetime.now().strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(3)


def nombre_medio_valido(nombre):
    """Un nombre de archivo suelto dentro de medios/ (acentos y espacios valen; carpetas no)."""
    return (isinstance(nombre, str) and 0 < len(nombre) < 256 and not nombre.startswith(".")
            and not any(c in nombre for c in "/\\\x00"))


def ruta_medio_valida(valor):
    return isinstance(valor, str) and valor.startswith("medios/") and nombre_medio_valido(valor[len("medios/"):])


# Los nombres que pone el propio servidor a lo que se sube o a las portadas de los enlaces
# (20261220-165131-c5358e.jpg). Si uno de esos no está en la lista, es lo que quedó de una
# subida que no se guardó: no se convierte en tarjeta.
NOMBRE_DEL_SERVIDOR = re.compile(r"\d{8}-\d{6}-[0-9a-f]{6}\.[a-z0-9]{1,5}")
HORAS_PARA_APARTAR = 12


def usados_en(items):
    nfc = lambda s: unicodedata.normalize("NFC", s)
    return {nfc(os.path.basename(i[c])) for i in items for c in ("archivo", "portada")
            if isinstance(i.get(c), str)}


def apartar_sobrantes(items):
    """Lleva a papelera/ lo que quedó de subidas que no se guardaron, cuando ya pasaron
    unas horas (para no tocar algo que se está subiendo justo ahora)."""
    usados = usados_en(items)
    limite = datetime.now().timestamp() - HORAS_PARA_APARTAR * 3600
    for nombre in os.listdir(MEDIOS):
        ruta = os.path.join(MEDIOS, nombre)
        if (NOMBRE_DEL_SERVIDOR.fullmatch(nombre) and nombre not in usados
                and os.path.isfile(ruta) and os.path.getmtime(ruta) < limite):
            os.makedirs(PAPELERA, exist_ok=True)
            os.replace(ruta, os.path.join(PAPELERA, nombre))


def importar_sueltos(items):
    """Registra las imágenes, videos y audios que se copiaron a mano en archivo/medios."""
    nfc = lambda s: unicodedata.normalize("NFC", s)
    usados = usados_en(items)
    nuevos = []
    for nombre in sorted(os.listdir(MEDIOS)):
        ruta = os.path.join(MEDIOS, nombre)
        if (not nombre_medio_valido(nombre) or nombre.endswith((".parcial", ".tmp"))
                or nfc(nombre) in usados or NOMBRE_DEL_SERVIDOR.fullmatch(nombre)
                or not os.path.isfile(ruta)):
            continue
        mime = mimetypes.guess_type(nombre)[0] or ""
        tipo = ("imagen" if mime.startswith("image/") else "video" if mime.startswith("video/")
                else "musica" if mime.startswith("audio/") else None)
        if not tipo:
            continue
        nuevos.append({
            "tipo": tipo,
            "titulo": "" if tipo == "imagen" else os.path.splitext(nombre)[0],
            "archivo": "medios/" + nfc(nombre),
            "mime": mime,
            "id": nuevo_id(),
            "creado": datetime.now().isoformat(timespec="seconds"),
        })
    return nuevos


def quitar_perdidos(items):
    """Saca de la lista lo que tiene su archivo en medios/ pero ese archivo ya no está (se borró
    a mano). Sus datos quedan anotados en papelera/papelera.json. Devuelve (quedan, perdidos)."""
    quedan, perdidos = [], []
    for item in items:
        valor = item.get("archivo")
        if valor and ruta_medio_valida(valor) and not os.path.isfile(os.path.join(DATOS, valor)):
            perdidos.append(item)
        else:
            quedan.append(item)
    if perdidos:
        anotar_en_papelera(perdidos)
    return quedan, perdidos


def anotar_en_papelera(borrados):
    lista_papelera = os.path.join(PAPELERA, "papelera.json")
    previos = []
    if os.path.exists(lista_papelera):
        with open(lista_papelera, encoding="utf-8") as f:
            previos = json.load(f)
    ahora = datetime.now().isoformat(timespec="seconds")
    for borrado in borrados:
        borrado["eliminado"] = ahora
        previos.append(borrado)
    with open(lista_papelera, "w", encoding="utf-8") as f:
        json.dump(previos, f, ensure_ascii=False, indent=2)


def posicion_valida(pos):
    """Lugar elegido a mano: x, y y ancho como fracciones de la página, y el giro en grados
    si se lo diste (r). None si no vale (y entonces se suelta)."""
    if not isinstance(pos, dict):
        return None
    try:
        x, y, w = float(pos["x"]), float(pos["y"]), float(pos["w"])
        r = float(pos.get("r") or 0)
    except (KeyError, TypeError, ValueError):
        return None
    if not (-1 <= x <= 2 and 0 <= y <= 1 and 0 < w <= 1.5 and -180 <= r <= 180):
        return None
    limpia = {"x": round(x, 5), "y": round(y, 5), "w": round(w, 5)}
    if "r" in pos and pos["r"] is not None:
        limpia["r"] = round(r, 1)
    return limpia


def limpiar(datos):
    item = {}
    for clave, valor in datos.items():
        if clave not in CAMPOS:
            continue
        if clave in ("archivo", "portada"):
            if valor and not ruta_medio_valida(valor):
                continue
        if clave == "tipo" and valor not in TIPOS:
            continue
        if clave in ("ancho", "alto"):
            try:
                valor = int(valor)
            except (TypeError, ValueError):
                continue
        if clave == "etiquetas":
            if isinstance(valor, str):
                valor = [e.strip() for e in valor.split(",")]
            valor = [str(e).strip() for e in (valor or []) if str(e).strip()]
        item[clave] = valor
    return item


def guardar_bytes(datos, ext):
    nombre = nuevo_id() + ext
    with open(os.path.join(MEDIOS, nombre), "wb") as f:
        f.write(datos)
    return "medios/" + nombre


def extension(nombre, tipo_mime):
    ext = os.path.splitext(nombre or "")[1].lower()
    if re.fullmatch(r"\.[a-z0-9]{1,5}", ext):
        return ext
    return mimetypes.guess_extension((tipo_mime or "").split(";")[0].strip()) or ".bin"


# ---------------------------------------------------------------- vista previa de enlaces

class LectorMeta(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta = {}
        self.titulo = ""
        self._en_titulo = False

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "meta":
            clave = (a.get("property") or a.get("name") or "").lower()
            if clave and "content" in a and clave not in self.meta:
                self.meta[clave] = a["content"].strip()
        elif tag == "title":
            self._en_titulo = True

    def handle_endtag(self, tag):
        if tag == "title":
            self._en_titulo = False

    def handle_data(self, data):
        if self._en_titulo and len(self.titulo) < 300:
            self.titulo += data


def id_youtube(url):
    m = re.search(r"(?:youtube\.com/(?:watch\?(?:.*&)?v=|shorts/|embed/)|youtu\.be/)([A-Za-z0-9_-]{6,})", url)
    return m.group(1) if m else None


def descargar_imagen(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=10) as r:
        tipo = r.headers.get("Content-Type", "")
        if not tipo.startswith("image/"):
            return None
        datos = r.read(25 * 1024 * 1024)
    return guardar_bytes(datos, extension(urllib.parse.urlparse(url).path, tipo))


# Sitios que entregan título, autor e imagen de cada enlace en su formato oficial (oEmbed).
# Spotify, por ejemplo, no pone esos datos en su página si no se abre en un navegador.
OEMBED = [
    (r"(^|\.)spotify\.com$", "https://open.spotify.com/oembed?url={}"),
    (r"(^|\.)(youtube\.com|youtu\.be)$", "https://www.youtube.com/oembed?format=json&url={}"),
    (r"(^|\.)vimeo\.com$", "https://vimeo.com/api/oembed.json?url={}"),
    (r"(^|\.)soundcloud\.com$", "https://soundcloud.com/oembed?format=json&url={}"),
]


def leer_oembed(url, host):
    for patron, plantilla in OEMBED:
        if re.search(patron, host):
            req = urllib.request.Request(plantilla.format(urllib.parse.quote(url, safe="")),
                                         headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=10) as r:
                datos = json.loads(r.read(200_000).decode("utf-8"))
            return datos if isinstance(datos, dict) else None
    return None


def vista_previa(url):
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    sitio = host.replace("www.", "")
    res = {"enlace": url, "sitio": sitio}
    imagen = None
    try:
        oembed = leer_oembed(url, host)
    except Exception:
        oembed = None
    if oembed and oembed.get("title"):
        res["titulo"] = str(oembed["title"]).strip()
        res["credito"] = str(oembed.get("author_name") or "").strip()
        yt = id_youtube(url)
        for candidata in filter(None, [oembed.get("thumbnail_url"), yt and f"https://i.ytimg.com/vi/{yt}/hqdefault.jpg"]):
            try:
                portada = descargar_imagen(candidata)
            except Exception:
                continue
            if portada:
                res["portada"] = portada
                break
        return res
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "es,en;q=0.8"})
        with urllib.request.urlopen(req, timeout=10) as r:
            tipo = r.headers.get("Content-Type", "")
            if tipo.startswith("image/"):
                res["portada"] = guardar_bytes(r.read(25 * 1024 * 1024),
                                               extension(urllib.parse.urlparse(url).path, tipo))
                res["es_imagen"] = True
                res["mime"] = tipo.split(";")[0].strip()
                return res
            texto = r.read(1_000_000).decode(r.headers.get_content_charset() or "utf-8", "replace")
        lector = LectorMeta()
        lector.feed(texto)
        m = lector.meta
        res["titulo"] = (m.get("og:title") or m.get("twitter:title") or lector.titulo).strip()
        res["credito"] = (m.get("og:site_name") or "").strip()
        res["descripcion"] = (m.get("og:description") or m.get("description") or "").strip()[:400]
        imagen = m.get("og:image") or m.get("og:image:url") or m.get("twitter:image")
        if imagen:
            imagen = urllib.parse.urljoin(url, imagen)
    except Exception as e:  # sin internet, sitio que bloquea, etc.
        res["aviso"] = str(e)
    yt = id_youtube(url)
    if yt and not imagen:
        imagen = f"https://i.ytimg.com/vi/{yt}/hqdefault.jpg"
    if imagen:
        try:
            portada = descargar_imagen(imagen)
            if portada:
                res["portada"] = portada
        except Exception:
            pass
    return res


# ---------------------------------------------------------------- servidor

class Manejador(SimpleHTTPRequestHandler):
    server_version = "archivo/1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB, **kwargs)

    def log_message(self, formato, *args):
        pass

    # -- seguridad: solo este equipo, y solo la propia web puede escribir
    def _host_ok(self):
        puerto = self.server.server_address[1]
        return self.headers.get("Host", "") in (f"localhost:{puerto}", f"127.0.0.1:{puerto}")

    def _escritura_ok(self):
        puerto = self.server.server_address[1]
        origen = self.headers.get("Origin")
        if origen and origen not in (f"http://localhost:{puerto}", f"http://127.0.0.1:{puerto}"):
            return False
        return self._host_ok() and self.headers.get("X-Archivo") == "1"

    def _json(self, obj, codigo=200):
        cuerpo = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(cuerpo)

    def _cuerpo_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0:
            return {}
        return json.loads(self.rfile.read(n).decode("utf-8") or "{}")

    def _ruta(self):
        return urllib.parse.urlparse(self.path).path

    # -- lectura
    def do_GET(self):
        if not self._host_ok():
            return self.send_error(403)
        ruta = self._ruta()
        if ruta == "/api/ping":
            return self._json({"ok": True, "app": FIRMA})
        if ruta == "/api/items":
            with cerrojo:
                items, perdidos = quitar_perdidos(leer())
                apartar_sobrantes(items)
                nuevos = importar_sueltos(items)
                if nuevos or perdidos:
                    items.extend(nuevos)
                    escribir(items)
                return self._json({"items": items})
        if ruta.startswith("/medios/"):
            return self._enviar_medio(ruta[len("/medios/"):])
        if ruta.startswith("/api/"):
            return self.send_error(404)
        return super().do_GET()

    def do_HEAD(self):
        if not self._host_ok():
            return self.send_error(403)
        ruta = self._ruta()
        if ruta.startswith("/medios/"):
            return self._enviar_medio(ruta[len("/medios/"):], solo_cabecera=True)
        return super().do_HEAD()

    def end_headers(self):
        ruta = self._ruta()
        if ruta.endswith((".html", ".js", ".css")) or ruta == "/":
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _enviar_medio(self, nombre, solo_cabecera=False):
        nombre = urllib.parse.unquote(nombre)
        if not nombre_medio_valido(nombre):
            return self.send_error(404)
        ruta = os.path.join(MEDIOS, nombre)
        if not os.path.isfile(ruta):
            return self.send_error(404)
        tam = os.path.getsize(ruta)
        tipo = mimetypes.guess_type(ruta)[0] or "application/octet-stream"
        ini, fin, parcial = 0, tam - 1, False
        m = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", "").strip())
        if m and tam > 0 and (m.group(1) or m.group(2)):
            a, b = m.groups()
            if a == "":
                ini = max(0, tam - int(b))
            else:
                ini = int(a)
                fin = min(int(b), tam - 1) if b else tam - 1
            if ini > fin or ini >= tam:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{tam}")
                self.end_headers()
                return
            parcial = True
        self.send_response(206 if parcial else 200)
        self.send_header("Content-Type", tipo)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(max(0, fin - ini + 1)))
        self.send_header("Cache-Control", "private, max-age=31536000, immutable")
        if parcial:
            self.send_header("Content-Range", f"bytes {ini}-{fin}/{tam}")
        self.end_headers()
        if solo_cabecera:
            return
        with open(ruta, "rb") as f:
            f.seek(ini)
            quedan = fin - ini + 1
            while quedan > 0:
                trozo = f.read(min(1 << 16, quedan))
                if not trozo:
                    break
                try:
                    self.wfile.write(trozo)
                except (BrokenPipeError, ConnectionResetError):
                    return
                quedan -= len(trozo)

    # -- escritura
    def do_POST(self):
        if not self._escritura_ok():
            return self.send_error(403)
        ruta = self._ruta()
        try:
            if ruta == "/api/subir":
                return self._subir()
            if ruta == "/api/items":
                item = limpiar(self._cuerpo_json())
                item["id"] = nuevo_id()
                item["creado"] = datetime.now().isoformat(timespec="seconds")
                with cerrojo:
                    items = leer()
                    items.append(item)
                    escribir(items)
                return self._json(item, 201)
            if ruta == "/api/vista-previa":
                url = (self._cuerpo_json().get("url") or "").strip()
                if not re.match(r"https?://", url):
                    return self._json({"error": "El enlace debe empezar con http:// o https://"}, 400)
                return self._json(vista_previa(url))
            if ruta == "/api/posiciones":
                # el orden armado a mano: {id: {x, y, w, r}} (fracciones de la página y giro), o null para soltarla
                pedidas = self._cuerpo_json().get("posiciones") or {}
                if not isinstance(pedidas, dict):
                    raise ValueError
                with cerrojo:
                    items = leer()
                    for item in items:
                        if item.get("id") in pedidas:
                            pos = posicion_valida(pedidas[item["id"]])
                            if pos:
                                item["pos"] = pos
                            else:
                                item.pop("pos", None)
                    escribir(items)
                return self._json({"ok": True})
        except (ValueError, json.JSONDecodeError):
            return self._json({"error": "Datos no válidos"}, 400)
        return self.send_error(404)

    def _subir(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0:
            return self._json({"error": "Archivo vacío"}, 400)
        tipo = self.headers.get("Content-Type", "")
        nombre_original = urllib.parse.unquote(self.headers.get("X-Nombre", ""))
        nombre = nuevo_id() + extension(nombre_original, tipo)
        destino = os.path.join(MEDIOS, nombre)
        parcial = destino + ".parcial"
        quedan = n
        with open(parcial, "wb") as f:
            while quedan > 0:
                trozo = self.rfile.read(min(1 << 20, quedan))
                if not trozo:
                    break
                f.write(trozo)
                quedan -= len(trozo)
        if quedan > 0:
            os.remove(parcial)
            return self._json({"error": "La subida se cortó"}, 400)
        os.replace(parcial, destino)
        return self._json({"archivo": "medios/" + nombre,
                           "mime": mimetypes.guess_type(destino)[0] or tipo})

    def _id_de_ruta(self):
        m = re.fullmatch(r"/api/items/([A-Za-z0-9-]+)", self._ruta())
        return m.group(1) if m else None

    def do_PUT(self):
        if not self._escritura_ok():
            return self.send_error(403)
        id_ = self._id_de_ruta()
        if not id_:
            return self.send_error(404)
        try:
            cambios = limpiar(self._cuerpo_json())
        except (ValueError, json.JSONDecodeError):
            return self._json({"error": "Datos no válidos"}, 400)
        with cerrojo:
            items = leer()
            for item in items:
                if item.get("id") == id_:
                    item.update(cambios)
                    item["editado"] = datetime.now().isoformat(timespec="seconds")
                    escribir(items)
                    return self._json(item)
        return self._json({"error": "No existe"}, 404)

    def do_DELETE(self):
        if not self._escritura_ok():
            return self.send_error(403)
        id_ = self._id_de_ruta()
        if not id_:
            return self.send_error(404)
        with cerrojo:
            items = leer()
            quedan = [i for i in items if i.get("id") != id_]
            if len(quedan) == len(items):
                return self._json({"error": "No existe"}, 404)
            borrado = next(i for i in items if i.get("id") == id_)
            # nada se pierde: el archivo y sus datos van a la papelera
            for clave in ("archivo", "portada"):
                valor = borrado.get(clave)
                if valor and ruta_medio_valida(valor):
                    origen = os.path.join(DATOS, valor)
                    if os.path.isfile(origen):
                        shutil.move(origen, os.path.join(PAPELERA, os.path.basename(valor)))
            anotar_en_papelera([borrado])
            escribir(quedan)
        return self._json({"ok": True})


def main():
    os.makedirs(MEDIOS, exist_ok=True)
    os.makedirs(PAPELERA, exist_ok=True)
    if not os.path.exists(BD):
        escribir([])

    servidor = None
    for puerto in range(PUERTO, PUERTO + 20):
        try:
            servidor = ThreadingHTTPServer(("127.0.0.1", puerto), Manejador)
            break
        except OSError:
            try:  # ¿ya estaba abierto en esta dirección?
                with urllib.request.urlopen(f"http://localhost:{puerto}/api/ping", timeout=1) as r:
                    if json.load(r).get("app") == FIRMA:
                        print(f"El archivo ya estaba abierto en http://localhost:{puerto}")
                        webbrowser.open(f"http://localhost:{puerto}")
                        return
            except Exception:
                pass
    if servidor is None:
        print("No encontré un puerto libre.")
        sys.exit(1)

    url = f"http://localhost:{servidor.server_address[1]}"
    print()
    print("  A imagen y semejanza")
    print(f"  Abierto en {url}")
    print(f"  Tus cosas se guardan en {DATOS}")
    print("  Deja esta ventana abierta mientras usas la web. Para cerrarla: ctrl + C")
    print()
    if "--sin-navegador" not in sys.argv:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print("\n  Archivo cerrado.")


if __name__ == "__main__":
    main()
