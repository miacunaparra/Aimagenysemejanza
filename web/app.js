"use strict";

/* A imagen y semejanza — archivo de inspiraciones.
   Los datos viven en este equipo (carpeta «archivo»), a través de servidor.py. */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const estado = { items: [], conectado: false };
const tablero = $("#tablero");

/* ------------------------------------------------------------ utilidades */

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// "medios/sí vivo.png" → "/medios/s%C3%AD%20vivo.png" (sirve para nombres con acentos o espacios)
// Con el servidor del archivo los medios están en /medios/…; si la web se abre de otra forma
// (por ejemplo con Live Server de VS Code) se leen directo de la carpeta ../archivo/.
let baseMedios = "/";
// NFC: los nombres con acentos se escriben igual en este equipo y en GitHub.
const ruta = (archivo) => baseMedios + String(archivo).normalize("NFC").split("/").map(encodeURIComponent).join("/");
const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
const esUrl = (t) => /^https?:\/\/\S+$/i.test(t);
const fecha = (iso) => iso ? new Date(iso).toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric" }) : "";

// Azar con semilla: cada cosa guardada tiene siempre el mismo tamaño y giro.
function azar(texto) {
  let h = 1779033703 ^ texto.length;
  for (let i = 0; i < texto.length; i++) {
    h = Math.imul(h ^ texto.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

function medir(archivo) {
  return new Promise((ok) => {
    if (!archivo || !/^(image|video)\//.test(archivo.type)) return ok({});
    const url = URL.createObjectURL(archivo);
    const fin = (d) => { URL.revokeObjectURL(url); ok(d); };
    if (archivo.type.startsWith("image/")) {
      const i = new Image();
      i.onload = () => fin({ ancho: i.naturalWidth, alto: i.naturalHeight });
      i.onerror = () => fin({});
      i.src = url;
    } else {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => fin({ ancho: v.videoWidth, alto: v.videoHeight });
      v.onerror = () => fin({});
      v.src = url;
    }
  });
}

function medirUrl(src) {
  return new Promise((ok) => {
    const i = new Image();
    i.onload = () => ok({ ancho: i.naturalWidth, alto: i.naturalHeight });
    i.onerror = () => ok({});
    i.src = src;
  });
}

function medirVideoUrl(src) {
  return new Promise((ok) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => ok({ ancho: v.videoWidth, alto: v.videoHeight });
    v.onerror = () => ok({});
    v.src = src;
  });
}

/* ------------------------------------------------------------ servidor local */

async function api(ruta, metodo = "GET", cuerpo) {
  const opciones = { method: metodo, headers: { "X-Archivo": "1" } };
  if (cuerpo !== undefined) {
    opciones.headers["Content-Type"] = "application/json";
    opciones.body = JSON.stringify(cuerpo);
  }
  const r = await fetch(ruta, opciones);
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(datos.error || `Algo falló (${r.status})`);
  return datos;
}

function subir(archivo, alAvanzar) {
  return new Promise((ok, mal) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/subir");
    x.setRequestHeader("X-Archivo", "1");
    x.setRequestHeader("X-Nombre", encodeURIComponent(archivo.name || "archivo"));
    if (archivo.type) x.setRequestHeader("Content-Type", archivo.type);
    x.upload.onprogress = (e) => e.lengthComputable && alAvanzar && alAvanzar(e.loaded / e.total);
    x.onload = () => {
      let d = {};
      try { d = JSON.parse(x.responseText); } catch { /* vacío */ }
      x.status < 300 ? ok(d) : mal(new Error(d.error || "No se pudo guardar el archivo"));
    };
    x.onerror = () => mal(new Error("No hay conexión con el archivo local"));
    x.send(archivo);
  });
}

/* ------------------------------------------------------------ enlaces de música y video */

function tipoDeEnlace(url) {
  if (/music\.youtube\.com|spotify\.com|soundcloud\.com|bandcamp\.com|music\.apple\.com|deezer\.com|tidal\.com/.test(url)) return "musica";
  if (/youtube\.com|youtu\.be|vimeo\.com|tiktok\.com/.test(url)) return "video";
  return "enlace";
}

function incrustado(url) {
  if (!url) return null;
  let m;
  if ((m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/)))
    return { src: `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0`, proporcion: "16 / 9" };
  if ((m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/)))
    return { src: `https://player.vimeo.com/video/${m[1]}?autoplay=1`, proporcion: "16 / 9" };
  if ((m = url.match(/open\.spotify\.com\/(?:intl-[\w-]+\/)?(track|album|playlist|episode|show|artist)\/(\w+)/)))
    return { src: `https://open.spotify.com/embed/${m[1]}/${m[2]}`, alto: m[1] === "track" || m[1] === "episode" ? 152 : 452 };
  if (/soundcloud\.com\//.test(url))
    return { src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&visual=true`, alto: 380 };
  return null;
}

/* ------------------------------------------------------------ tarjetas */

const esAudio = (i) => /^audio\//.test(i.mime || "");
const esVideoArchivo = (i) => /^video\//.test(i.mime || "");
const imagenDe = (i) => (/^image\//.test(i.mime || "") ? i.archivo : i.portada);
const proporcion = (i) => (i.ancho && i.alto ? `${i.ancho} / ${i.alto}` : "4 / 5");

function pieDe(item) {
  if (!item.titulo && !item.credito) return "";
  const de = item.credito ? ` <span class="de">${item.titulo ? "— " : ""}${esc(item.credito)}</span>` : "";
  return `<div class="pie">${esc(item.titulo || "")}${de}</div>`;
}

const reproductor = (id) =>
  `<div class="reproductor"><button class="play" data-sonar="${id}" aria-label="reproducir"></button>` +
  `<span class="progreso" data-progreso="${id}"><i><b></b></i></span></div>`;

function contenidoTarjeta(item) {
  const pie = pieDe(item);
  if (item.archivo && esVideoArchivo(item)) {
    return `<div class="medio" style="aspect-ratio:${proporcion(item)}">
      <video src="${esc(ruta(item.archivo))}" muted loop playsinline preload="metadata"></video>${pie}</div>`;
  }
  const imagen = imagenDe(item);
  if (imagen) {
    const play = item.archivo && esAudio(item) ? `<button class="play" data-sonar="${item.id}" aria-label="reproducir"></button>` : "";
    const insignia = !item.archivo && item.sitio ? `<span class="insignia">${esc(item.sitio)} ↗</span>` : "";
    return `<div class="medio" style="aspect-ratio:${proporcion(item)}">
      <img src="${esc(ruta(imagen))}" alt="${esc(item.titulo || "")}" loading="lazy" decoding="async">${play}${insignia}${pie}</div>`;
  }
  if (item.archivo && esAudio(item)) {
    return `<div class="ficha"><div class="etiqueta"><span>música</span></div>
      <div class="grande">${esc(item.titulo || "sin título")}</div>
      ${item.credito ? `<div class="chico">${esc(item.credito)}</div>` : ""}${reproductor(item.id)}</div>`;
  }
  if (item.tipo === "texto" || item.texto) {
    const firma = item.credito || (item.texto ? item.titulo : "");
    return `<div class="ficha"><div class="grande cita">${esc(item.texto || item.titulo || "")}</div>
      ${firma ? `<div class="chico">— ${esc(firma)}</div>` : ""}</div>`;
  }
  return `<div class="ficha"><div class="etiqueta"><span>${esc(item.sitio || "enlace")}</span><span>↗</span></div>
    <div class="grande">${esc(item.titulo || item.enlace || "")}</div>
    ${item.credito ? `<div class="chico">${esc(item.credito)}</div>` : ""}</div>`;
}

// Manillas para cambiar el tamaño y girar (solo se ven en tu archivo, en el computador).
const MANILLAS =
  `<span class="manilla manilla-giro" data-manilla="giro" title="girar (con shift, de 15° en 15°)"></span>` +
  `<span class="manilla manilla-tamano" data-manilla="tamano" title="cambiar el tamaño"></span>`;

function crearTarjeta(item) {
  const el = document.createElement("article");
  el.className = "tarjeta";
  el.tabIndex = 0;
  el.dataset.id = item.id;
  el.innerHTML = contenidoTarjeta(item) + MANILLAS;
  ponerGiro(el, item);
  return el;
}

// El giro que le diste a mano; si no, uno leve al azar (siempre el mismo para cada cosa).
function ponerGiro(el, item) {
  const r = item.pos && Number.isFinite(item.pos.r) ? item.pos.r : null;
  const giro = r ?? (azar(item.id)() - 0.5) * 3;
  el.style.setProperty("--giro", giro.toFixed(2) + "deg");
  el.classList.toggle("girada", r !== null);
  if (r !== null) el.dataset.giro = r;
  else delete el.dataset.giro;
}

/* ------------------------------------------------------------ distribución desordenada */

// Tamaños como en la referencia, en fracción del ancho de la pantalla: algunas cosas grandes,
// otras medianas, otras chicas. Los textos y enlaces sin imagen quedan medianos, para leerse.
const TAMANOS = {
  computador: { chica: [0.10, 0.13], mediana: [0.15, 0.20], grande: [0.23, 0.29], ficha: [0.14, 0.19] },
  movil: { chica: [0.27, 0.33], mediana: [0.37, 0.45], grande: [0.52, 0.62], ficha: [0.44, 0.54] },
};

// Alto de una pantalla, el mismo que usa la hoja de estilos (100vh). En el celular no cambia
// cuando la barra del navegador aparece o se esconde al bajar (innerHeight sí cambia), así que
// el reparto no salta mientras se navega.
const regla = document.createElement("div");
regla.style.cssText = "position:absolute;top:0;left:0;width:0;height:100vh;visibility:hidden;pointer-events:none";
document.body.append(regla);
const altoPantalla = () => regla.offsetHeight || innerHeight;

// Cada cosa tiene siempre el mismo tamaño (grande, mediana o chica), en cualquier pantalla.
function fraccionDe(el, tabla) {
  const r = azar(el.dataset.id + ":tamaño");
  const t = r();
  const rango = !el.querySelector(".medio") ? tabla.ficha : t < 0.3 ? tabla.chica : t < 0.72 ? tabla.mediana : tabla.grande;
  return rango[0] + r() * (rango[1] - rango[0]);
}

function anchoDe(el, ancho, movil, pos) {
  let f = fraccionDe(el, movil ? TAMANOS.movil : TAMANOS.computador);
  // si en el computador la agrandaste o achicaste, en el celular cambia en la misma proporción
  if (movil && pos) f *= pos.w / fraccionDe(el, TAMANOS.computador);
  return Math.round(Math.max(60, Math.min(ancho * f, movil ? ancho * 0.9 : 720)));
}

// Dónde está el texto dentro de cada imagen del fondo (fracciones de su ancho y alto),
// medido de los PNG: izquierda, arriba, derecha, abajo.
const TEXTO_EN_FONDO = [
  [0.067, 0.340, 0.933, 0.678],
  [0.082, 0.207, 0.918, 0.811],
  [0.055, 0.207, 0.945, 0.811],
  [0.076, 0.073, 0.924, 0.944],
  [0.048, 0.320, 0.952, 0.657],
];

// Rectángulos (en coordenadas del tablero) que ocupan los párrafos, con su margen de aire.
function zonasDeTexto(aire) {
  const caja = tablero.getBoundingClientRect();
  return $$(".fondo img").map((img, i) => {
    const r = img.getBoundingClientRect();
    const [x0, y0, x1, y1] = TEXTO_EN_FONDO[i] || [0, 0, 1, 1];
    return {
      x: r.left - caja.left + x0 * r.width,
      y: r.top - caja.top + y0 * r.height,
      w: (x1 - x0) * r.width,
      h: (y1 - y0) * r.height,
      aire,
    };
  });
}

// ¿Se tocan? (contando el aire que pide cada uno)
function choca(a, b) {
  const s = Math.max(a.aire, b.aire);
  return a.x < b.x + b.w + s && b.x < a.x + a.w + s && a.y < b.y + b.h + s && b.y < a.y + a.h + s;
}

function distancia(a, b) {
  const dx = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
  const dy = Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h));
  return Math.hypot(dx, dy);
}

function interseccion(a, b) {
  const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ix > 0 && iy > 0 ? ix * iy : 0;
}

// ¿Puede ir ahí? Nunca sobre los párrafos. Con las demás cosas: o separadas, o montadas
// solo un poco (cada una queda tapada como mucho en un 30 %, nunca por completo).
function cabe(c, zonas, puestas, op) {
  if (zonas.some((z) => choca(c, z))) return false;
  let tapadoPropio = 0;
  for (const o of puestas) {
    const ix = Math.min(c.x + c.w, o.x + o.w) - Math.max(c.x, o.x);
    const iy = Math.min(c.y + c.h, o.y + o.h) - Math.max(c.y, o.y);
    if (ix > 0 && iy > 0) {
      if (ix < 36 || iy < 36) return false; // un roce de pocos píxeles parece un error
      const area = ix * iy;
      if (o.tapado + area > op.maxTapado * o.w * o.h) return false;
      tapadoPropio += area;
    } else if (distancia(c, o) < op.separacion) {
      return false;
    }
  }
  return tapadoPropio <= op.maxTapado * c.w * c.h;
}

// Reparte las cosas al azar por toda la página, como una mesa: algunas sueltas, otras
// montadas sobre otra, algunas saliéndose un poco por el borde (como en la referencia).
function colocar(planes, zonas, ancho, alto, op) {
  const puestas = [];
  const anotar = (p, lugar) => {
    lugar.tapado = 0;
    for (const o of puestas) {
      const area = interseccion(lugar, o);
      o.tapado += area;
      lugar.tapado += area;
    }
    puestas.push(lugar);
    p.x = lugar.x;
    p.y = lugar.y;
  };

  // 1) primero lo que acomodaste a mano (en computador), tal cual lo dejaste; solo si en
  //    otra pantalla quedara sobre un párrafo, se corre lo mínimo para no tocarlo
  const fijas = op.movil ? [] : planes.filter((p) => p.pos);
  for (const p of fijas) {
    anotar(p, lejosDelTexto({ x: p.pos.x * ancho, y: p.pos.y * alto, w: p.w, h: p.h, aire: 0 }, zonas, ancho, op));
  }

  // 2) el resto se reparte solo, alrededor
  const sueltas = planes.filter((p) => !fijas.includes(p));
  for (let k = 0; k < sueltas.length; k++) {
    const p = sueltas[k];
    const r = azar(`${p.el.dataset.id}:${Math.round(ancho)}:${Math.round(alto)}`);
    const sangra = r() < 0.22;
    let lugar = null;
    // si no encuentra lugar, la achica un poco y vuelve a probar
    for (let achique = 0; achique < 5 && !lugar; achique++) {
      if (achique) {
        p.w = Math.max(100, Math.round(p.w * 0.85));
        p.el.style.width = p.w + "px";
        p.h = p.el.offsetHeight;
      }
      const xMin = sangra ? -p.w * 0.3 : op.margen;
      const xMax = sangra ? ancho - p.w * 0.7 : Math.max(op.margen, ancho - op.margen - p.w);
      const yMax = Math.max(op.arriba, alto - p.h - op.abajo);
      const prueba = (c) => (cabe(c, zonas, puestas, op) ? c : null);
      const alAzar = (yTope) => {
        const tope = Math.max(op.arriba, Math.min(yMax, yTope));
        return { x: xMin + r() * (xMax - xMin), y: op.arriba + r() * (tope - op.arriba), w: p.w, h: p.h, aire: 0 };
      };
      const junto = () => {
        const o = puestas[Math.floor(r() * puestas.length)];
        const angulo = r() * Math.PI * 2;
        const cerca = 0.62 + r() * 0.5; // menos de 1: se montan; más de 1: quedan al lado
        const x = o.x + o.w / 2 + Math.cos(angulo) * ((o.w + p.w) / 2) * cerca - p.w / 2;
        const y = o.y + o.h / 2 + Math.sin(angulo) * ((o.h + p.h) / 2) * cerca - p.h / 2;
        return { x: Math.min(xMax, Math.max(xMin, x)), y: Math.min(yMax, Math.max(op.arriba, y)), w: p.w, h: p.h, aire: 0 };
      };
      // en el celular, lo acomodado a mano queda a la misma altura de la página (el lado se
      // ajusta solo, porque la pantalla es angosta)
      const cercaDe = (yMeta, holgura) => ({
        x: xMin + r() * (xMax - xMin),
        y: Math.min(yMax, Math.max(op.arriba, yMeta + (r() - 0.5) * holgura)),
        w: p.w, h: p.h, aire: 0,
      });
      if (p.pos) for (let t = 0; t < 600 && !lugar; t++) lugar = prueba(cercaDe(p.pos.y * alto, 120 + t * 6));
      // lo más reciente cae en la primera pantalla, para verlo apenas se abre la web
      if (!lugar && p === planes[0]) for (let t = 0; t < 300 && !lugar; t++) lugar = prueba(alAzar(op.primeraPantalla - p.h - 30));
      // algunas buscan a otra y se montan un poco sobre ella
      if (!lugar && puestas.length && r() < 0.4) for (let t = 0; t < 80 && !lugar; t++) lugar = prueba(junto());
      // el resto cae en cualquier parte
      for (let t = 0; t < 600 && !lugar; t++) lugar = prueba(alAzar(Infinity));
    }
    if (!lugar) return false;
    anotar(p, lugar);
  }
  return true;
}

// Corre una tarjeta lo mínimo necesario para que no toque ningún párrafo.
function lejosDelTexto(c, zonas, ancho, op) {
  if (!zonas.some((z) => choca(c, z))) return c;
  for (let d = 12; d < 2000; d += 12) {
    for (let a = 0; a < 24; a++) {
      const angulo = (a / 24) * Math.PI * 2;
      const n = { ...c, x: c.x + Math.cos(angulo) * d, y: c.y + Math.sin(angulo) * d };
      if (n.y < op.arriba || n.x < -n.w * 0.5 || n.x > ancho - n.w * 0.5) continue;
      if (!zonas.some((z) => choca(n, z))) return n;
    }
  }
  return c;
}

function maquetar() {
  const tarjetas = $$(".tarjeta", tablero);
  const ancho = tablero.clientWidth;
  const movil = ancho < 760;
  const pantalla = altoPantalla();
  const op = {
    movil, margen: movil ? 12 : 32, arriba: movil ? 76 : 84, abajo: 60, separacion: movil ? 14 : 22, maxTapado: 0.3,
    primeraPantalla: Math.min(pantalla, innerHeight), // lo que se ve apenas se abre la web
  };
  const aireTexto = movil ? 20 : 36;
  const porId = new Map(estado.items.map((i) => [i.id, i]));

  const tamanos = () => {
    const planes = tarjetas.map((el) => {
      const pos = porId.get(el.dataset.id)?.pos || null;
      const w = pos && !movil ? Math.round(pos.w * ancho) : anchoDe(el, ancho, movil, pos);
      el.style.width = w + "px";
      return { el, w, pos };
    });
    planes.forEach((p) => (p.h = p.el.offsetHeight));
    return planes;
  };

  // alto de la página: mínimo 5 pantallas (los 5 párrafos); si hay muchas cosas, crece
  let planes = tamanos();
  const superficie = planes.reduce((s, p) => s + p.w * p.h, 0);
  let alto = Math.max(pantalla * 5, superficie / (ancho * 0.34));

  // repartir sin tocar los párrafos; si no caben, alargar la página y probar de nuevo
  let listo = false;
  for (let intento = 0; intento < 15 && !listo; intento++) {
    if (intento) planes = tamanos();
    tablero.style.height = Math.round(alto) + "px";
    tablero.style.minHeight = "0"; // el alto lo fija esto, no la hoja de estilos (500vh)
    listo = colocar(planes, zonasDeTexto(aireTexto), ancho, alto, op);
    if (!listo) alto *= 1.15;
  }

  // las más chicas quedan encima de las grandes
  [...planes].sort((a, b) => b.w * b.h - a.w * a.h).forEach((p, i) => p.el.style.setProperty("--capa", i + 1));
  for (const p of planes) {
    p.el.style.left = Math.round(p.x ?? op.margen) + "px";
    p.el.style.top = Math.round(p.y ?? op.arriba) + "px";
    ponerGiro(p.el, porId.get(p.el.dataset.id) || {});
  }
}

const obsVisible = new IntersectionObserver((entradas) => {
  let k = 0;
  for (const e of entradas) {
    if (!e.isIntersecting) continue;
    const el = e.target;
    el.style.transitionDelay = `${k++ * 70}ms`;
    el.classList.add("visible");
    setTimeout(() => (el.style.transitionDelay = ""), 1000 + k * 70);
    obsVisible.unobserve(el);
  }
}, { rootMargin: "0px 0px -30px 0px" });

const obsVideo = new IntersectionObserver((entradas) => {
  for (const e of entradas) e.isIntersecting ? e.target.play().catch(() => {}) : e.target.pause();
}, { rootMargin: "120px" });

/* ------------------------------------------------------------ pintar */

function visibles() {
  return [...estado.items].sort((a, b) => String(b.creado || "").localeCompare(String(a.creado || "")));
}

function pintar() {
  const lista = visibles();
  obsVisible.disconnect();
  obsVideo.disconnect();
  tablero.replaceChildren(...lista.map(crearTarjeta));
  maquetar();
  $$(".tarjeta", tablero).forEach((el) => obsVisible.observe(el));
  $$(".tarjeta video", tablero).forEach((v) => obsVideo.observe(v));
  sincronizarAudio();
  mensaje();
  document.body.classList.toggle("se-puede-mover", sePuedeMover());
  mostrarMezclar();
  fijarNuevas();
}

function mensaje() {
  const m = $("#mensaje");
  let texto = "";
  if (!estado.conectado && !estado.items.length) {
    texto = "Para guardar cosas en este equipo, abre la web con «Abrir archivo.command» (está en la carpeta Aimagenysemejanza).";
  } else if (!estado.items.length) {
    texto = "Tu archivo está vacío. Arrastra imágenes, música o videos a cualquier parte, pega una imagen o un enlace con ⌘V, o usa + añadir.";
  }
  m.textContent = texto;
  m.hidden = !texto;
}

/* ------------------------------------------------------------ al cambiar el tamaño de la ventana */

// El tamaño de los párrafos depende del ancho y del alto de la ventana: si cambia, se reparte
// de nuevo. En el celular y la tablet solo cuenta el ancho (al girarlos): al bajar, la barra
// del navegador cambia el alto visible y eso no debe mover nada.
const pantallaTactil = matchMedia("(hover: none) and (pointer: coarse)");
let anchoPrevio = innerWidth;
let altoPrevio = altoPantalla();
let esperaResize;
addEventListener("resize", () => {
  clearTimeout(esperaResize);
  esperaResize = setTimeout(() => {
    const alto = altoPantalla();
    const cambioAlto = !pantallaTactil.matches && Math.abs(alto - altoPrevio) > 120;
    if (innerWidth !== anchoPrevio || cambioAlto) {
      anchoPrevio = innerWidth;
      altoPrevio = alto;
      maquetar();
    }
  }, 120);
});

/* ------------------------------------------------------------ música */

const sonido = new Audio();
let sonandoId = null;

function alternarSonido(id) {
  const item = estado.items.find((i) => i.id === id);
  if (!item || !item.archivo) return;
  if (sonandoId === id) {
    sonido.paused ? sonido.play() : sonido.pause();
  } else {
    sonandoId = id;
    sonido.src = ruta(item.archivo);
    sonido.play().catch(() => {});
  }
  sincronizarAudio();
}

function sincronizarAudio() {
  $$("[data-sonar]").forEach((b) => b.classList.toggle("sonando", b.dataset.sonar === sonandoId && !sonido.paused));
  avanceAudio();
}

function avanceAudio() {
  const pct = sonido.duration ? (sonido.currentTime / sonido.duration) * 100 : 0;
  $$("[data-progreso] b").forEach((b) => {
    b.style.width = b.closest("[data-progreso]").dataset.progreso === sonandoId ? pct + "%" : "0";
  });
}

["play", "pause", "ended"].forEach((ev) => sonido.addEventListener(ev, sincronizarAudio));
sonido.addEventListener("timeupdate", avanceAudio);

document.addEventListener("click", (e) => {
  const boton = e.target.closest("[data-sonar]");
  if (boton) {
    e.stopPropagation();
    alternarSonido(boton.dataset.sonar);
    return;
  }
  const barra = e.target.closest("[data-progreso]");
  if (barra) {
    e.stopPropagation();
    if (barra.dataset.progreso === sonandoId && sonido.duration) {
      const r = barra.getBoundingClientRect();
      sonido.currentTime = ((e.clientX - r.left) / r.width) * sonido.duration;
    } else {
      alternarSonido(barra.dataset.progreso);
    }
  }
}, true);

/* ------------------------------------------------------------ detalle */

let actual = -1;

function abrirDetalle(id) {
  const lista = visibles();
  actual = lista.findIndex((i) => i.id === id);
  if (actual < 0) return;
  mostrarDetalle(lista[actual]);
  $("#detalle").hidden = false;
  document.documentElement.style.overflow = "hidden";
}

function cerrarDetalle() {
  $("#detalle").hidden = true;
  $("#detalle-medio").replaceChildren();
  document.documentElement.style.overflow = "";
}

function moverDetalle(paso) {
  const lista = visibles();
  if (!lista.length) return;
  actual = (actual + paso + lista.length) % lista.length;
  mostrarDetalle(lista[actual]);
}

function mostrarDetalle(item) {
  const medio = $("#detalle-medio");
  const embed = !item.archivo && incrustado(item.enlace);
  const imagen = imagenDe(item);
  let html = "";

  if (item.archivo && esVideoArchivo(item)) {
    html = `<video src="${esc(ruta(item.archivo))}" controls autoplay loop playsinline></video>`;
  } else if (embed) {
    const tam = embed.proporcion ? `aspect-ratio:${embed.proporcion};max-height:calc(100vh - 80px)` : `height:${embed.alto}px`;
    html = `<iframe src="${esc(embed.src)}" style="${tam}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen loading="lazy"></iframe>`;
  } else if (item.archivo && esAudio(item)) {
    html = `<div class="ficha">${imagen ? `<img class="portada-audio" src="${esc(ruta(imagen))}" alt="">` : ""}
      <div class="grande">${esc(item.titulo || "sin título")}</div>
      ${item.credito ? `<div class="chico">${esc(item.credito)}</div>` : ""}${reproductor(item.id)}</div>`;
  } else if (imagen) {
    html = `<img src="${esc(ruta(imagen))}" alt="${esc(item.titulo || "")}">`;
  } else if (item.tipo === "texto" || item.texto) {
    html = `<div class="ficha"><div class="grande cita">${esc(item.texto || item.titulo || "")}</div></div>`;
  } else {
    html = `<div class="ficha"><div class="etiqueta"><span>${esc(item.sitio || "enlace")}</span></div>
      <div class="grande">${esc(item.titulo || item.enlace || "")}</div></div>`;
  }
  medio.innerHTML = html;

  const partes = [];
  if (item.titulo) partes.push(`<h1>${esc(item.titulo)}</h1>`);
  if (item.credito) partes.push(`<div class="credito">${esc(item.credito)}</div>`);
  if (item.nota) partes.push(`<div class="nota">${esc(item.nota)}</div>`);
  if (item.etiquetas && item.etiquetas.length)
    partes.push(`<div class="etiquetas">${esc(item.etiquetas.join(", "))}</div>`);
  const datos = [];
  if (item.enlace) datos.push(`<a href="${esc(item.enlace)}" target="_blank" rel="noopener noreferrer">${esc(host(item.enlace) || item.enlace)} ↗</a>`);
  if (item.archivo) datos.push(`<a href="${esc(ruta(item.archivo))}" target="_blank">ver archivo original ↗</a>`);
  datos.push(`<span>guardado el ${esc(fecha(item.creado))}</span>`);
  partes.push(`<div class="datos">${datos.join("")}</div>`);
  $("#detalle-texto").innerHTML = partes.join("");

  $("#editar").hidden = $("#eliminar").hidden = !estado.conectado;
  $("#soltar-lugar").hidden = !(sePuedeMover() && item.pos);
  $("#detalle").dataset.id = item.id;
  sincronizarAudio();
}

$("#cerrar-detalle").onclick = cerrarDetalle;
$("#anterior").onclick = () => moverDetalle(-1);
$("#siguiente").onclick = () => moverDetalle(1);
$("#detalle").addEventListener("click", (e) => {
  if (e.target.id === "detalle" || e.target.id === "detalle-medio") cerrarDetalle();
});

$("#eliminar").onclick = async () => {
  const id = $("#detalle").dataset.id;
  const item = estado.items.find((i) => i.id === id);
  if (!item) return;
  const nombre = item.titulo ? `«${item.titulo}»` : "esto";
  if (!confirm(`¿Eliminar ${nombre} del archivo?\n\nSe moverá a la carpeta archivo/papelera de este equipo.`)) return;
  try {
    await api(`/api/items/${encodeURIComponent(id)}`, "DELETE");
    if (sonandoId === id) { sonido.pause(); sonandoId = null; }
    estado.items = estado.items.filter((i) => i.id !== id);
    cerrarDetalle();
    pintar();
  } catch (err) {
    alert(err.message);
  }
};

$("#editar").onclick = () => {
  const item = estado.items.find((i) => i.id === $("#detalle").dataset.id);
  if (item) abrirPanel({ editar: item });
};

tablero.addEventListener("click", (e) => {
  if (recienMovida) { recienMovida = false; return; } // soltar después de arrastrar no abre la tarjeta
  const t = e.target.closest(".tarjeta");
  if (t) abrirDetalle(t.dataset.id);
});

/* ------------------------------------------------------------ acomodar a mano (arrastrando) */

// Solo en tu computador, con el archivo abierto con «Abrir archivo.command», y con mouse.
const sePuedeMover = () => estado.conectado && tablero.clientWidth >= 760;
let arrastre = null;
let recienMovida = false;

function guardarPosiciones(posiciones) {
  for (const [id, pos] of Object.entries(posiciones)) {
    const item = estado.items.find((i) => i.id === id);
    if (item) { if (pos) item.pos = pos; else delete item.pos; }
  }
  mostrarMezclar();
  return api("/api/posiciones", "POST", { posiciones }).catch((err) => alert("No se pudo guardar el orden: " + err.message));
}

// La primera vez que mueves algo, todo queda fijo donde está: así nada más salta de lugar
// mientras armas tu orden. Lo nuevo que agregues después se acomoda solo en el espacio libre.
function posicionesActuales() {
  const ancho = tablero.clientWidth;
  const alto = tablero.offsetHeight;
  const posiciones = {};
  for (const el of $$(".tarjeta", tablero)) {
    const pos = { x: el.offsetLeft / ancho, y: el.offsetTop / alto, w: el.offsetWidth / ancho };
    if (el.dataset.giro !== undefined) pos.r = +el.dataset.giro;
    posiciones[el.dataset.id] = pos;
  }
  return posiciones;
}

// Si ya armaste un orden, lo que agregues después queda fijo donde cayó: así quien mire la
// web lo ve justo como tú.
function fijarNuevas() {
  if (!sePuedeMover() || !estado.items.some((i) => i.pos)) return;
  const todas = posicionesActuales();
  const nuevas = estado.items.filter((i) => !i.pos && todas[i.id]).map((i) => [i.id, todas[i.id]]);
  if (nuevas.length) guardarPosiciones(Object.fromEntries(nuevas));
}

tablero.addEventListener("pointerdown", (e) => {
  if (!sePuedeMover() || e.button !== 0 || e.pointerType === "touch") return;
  const el = e.target.closest(".tarjeta");
  if (!el || e.target.closest("[data-sonar], [data-progreso], a")) return;
  e.preventDefault();
  // se toma del medio para moverla, de una manilla para cambiar el tamaño o girarla
  const modo = e.target.closest("[data-manilla]")?.dataset.manilla || "mover";
  arrastre = {
    el, modo, x0: e.clientX, y0: e.clientY, s0: scrollY, left: el.offsetLeft, top: el.offsetTop,
    ancho0: el.offsetWidth, alto0: el.offsetHeight,
    giro0: parseFloat(el.style.getPropertyValue("--giro")) || 0, angulo0: anguloDesdeElCentro(el, e),
    movio: false, ultimo: e,
  };
});

function anguloDesdeElCentro(el, e) {
  const r = el.getBoundingClientRect();
  return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
}

function seguirArrastre(e) {
  if (!arrastre) return;
  arrastre.ultimo = e;
  const dx = e.clientX - arrastre.x0;
  const dy = e.clientY - arrastre.y0 + (scrollY - arrastre.s0);
  if (!arrastre.movio && Math.hypot(dx, dy) < 5) return;
  if (!arrastre.movio) {
    arrastre.movio = true;
    arrastre.el.classList.add(arrastre.modo === "mover" ? "arrastrando" : "ajustando");
    document.body.classList.add("moviendo", "moviendo-" + arrastre.modo);
  }
  const { el, modo } = arrastre;
  if (modo === "tamano") {
    // desde la esquina, sin deformarla: el ancho sigue al mouse y el alto se ajusta solo
    const d = (dx + dy * (arrastre.ancho0 / arrastre.alto0)) / 2;
    const ancho = Math.max(70, Math.min(tablero.clientWidth * 0.7, arrastre.ancho0 + d));
    el.style.width = Math.round(ancho) + "px";
  } else if (modo === "giro") {
    let giro = arrastre.giro0 + anguloDesdeElCentro(el, e) - arrastre.angulo0;
    giro = ((((giro + 180) % 360) + 360) % 360) - 180;
    if (e.shiftKey) giro = Math.round(giro / 15) * 15;
    else if (Math.abs(giro) < 2) giro = 0; // cerca de derecha, queda derecha
    el.style.setProperty("--giro", giro.toFixed(1) + "deg");
    el.dataset.giro = giro.toFixed(1);
    el.classList.add("girada");
  } else {
    el.style.left = arrastre.left + dx + "px";
    el.style.top = arrastre.top + dy + "px";
  }
}
addEventListener("pointermove", seguirArrastre);
addEventListener("scroll", () => arrastre && arrastre.movio && seguirArrastre(arrastre.ultimo), { passive: true });

addEventListener("pointerup", () => {
  if (!arrastre) return;
  const { el, movio, modo } = arrastre;
  arrastre = null;
  if (!movio) return;
  recienMovida = true;
  setTimeout(() => (recienMovida = false), 0);
  el.classList.remove("arrastrando", "ajustando");
  document.body.classList.remove("moviendo", "moviendo-" + modo);
  // que no quede fuera de la página
  const ancho = tablero.clientWidth;
  const alto = tablero.offsetHeight;
  el.style.left = Math.min(ancho - el.offsetWidth * 0.4, Math.max(-el.offsetWidth * 0.6, el.offsetLeft)) + "px";
  el.style.top = Math.min(alto - el.offsetHeight - 20, Math.max(84, el.offsetTop)) + "px";
  // la primera vez se fija todo; después, solo lo que se movió
  const yaHabiaOrden = estado.items.some((i) => i.pos);
  const ids = yaHabiaOrden ? [el.dataset.id] : $$(".tarjeta", tablero).map((t) => t.dataset.id);
  const elegir = (todas) => Object.fromEntries(ids.map((id) => [id, todas[id]]));
  for (const [id, pos] of Object.entries(elegir(posicionesActuales()))) {
    const item = estado.items.find((i) => i.id === id);
    if (item) item.pos = pos;
  }
  maquetar(); // si quedó sobre un párrafo, se corre lo justo…
  guardarPosiciones(elegir(posicionesActuales())); // …y se guarda donde quedó de verdad
});

// Volver a desordenar: una cosa (desde su vista grande) o todo (botón «mezclar» arriba).
function mostrarMezclar() {
  $("#mezclar").hidden = !(sePuedeMover() && estado.items.some((i) => i.pos));
}

$("#mezclar").onclick = () => {
  if (!confirm("¿Volver a desordenar todo al azar?\n\nSe pierde el orden que armaste a mano.")) return;
  guardarPosiciones(Object.fromEntries(estado.items.map((i) => [i.id, null])));
  maquetar();
};

$("#soltar-lugar").onclick = () => {
  const id = $("#detalle").dataset.id;
  const item = estado.items.find((i) => i.id === id);
  if (item) delete item.pos;
  cerrarDetalle();
  maquetar();
  // se acomoda sola en otro lugar libre; si hay un orden armado, queda fija ahí
  const hayOrden = estado.items.some((i) => i.pos);
  guardarPosiciones({ [id]: hayOrden ? posicionesActuales()[id] : null });
};
tablero.addEventListener("keydown", (e) => {
  const t = e.target.closest(".tarjeta");
  if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abrirDetalle(t.dataset.id); }
});

/* ------------------------------------------------------------ panel añadir / editar */

const form = $("#formulario");
const panel = { modo: "archivo", archivo: null, portada: null, previa: null, cargandoPrevia: null, editando: null, urlVista: null };

function elegirModo(modo) {
  panel.modo = modo;
  $$("#pestanas button").forEach((b) => b.classList.toggle("activo", b.dataset.modo === modo));
  $$(".modo").forEach((m) => (m.hidden = m.dataset.modo !== modo));
  if (modo === "texto") $("#tipo").value = "texto";
  if (modo === "enlace" && !$("#enlace").value) $("#tipo").value = "enlace";
  if (modo === "archivo") $("#tipo").value = panel.archivo ? tipoDeArchivo(panel.archivo) : "imagen";
}

function tipoDeArchivo(a) {
  if (/^audio\//.test(a.type)) return "musica";
  if (/^video\//.test(a.type)) return "video";
  return "imagen";
}

function limpiarPanel() {
  form.reset();
  if (panel.urlVista) URL.revokeObjectURL(panel.urlVista);
  Object.assign(panel, { archivo: null, portada: null, previa: null, cargandoPrevia: null, editando: null, urlVista: null });
  $("#zona").classList.remove("lleno");
  $("#zona-vista").replaceChildren();
  $("#vista-enlace").replaceChildren();
  $("#vista-edicion").replaceChildren();
  $("#vista-edicion").hidden = true;
  $("#campo-portada").hidden = true;
  $("#pestanas").hidden = false;
  $("#panel-titulo").textContent = "Añadir al archivo";
  ponerEstado("");
}

function ponerEstado(texto, error = false) {
  const e = $("#estado");
  e.textContent = texto;
  e.classList.toggle("error", error);
}

function abrirPanel({ modo = "archivo", archivo = null, url = "", texto = "", editar = null } = {}) {
  if (!estado.conectado) { mensaje(); scrollTo({ top: 0, behavior: "smooth" }); return; }
  limpiarPanel();
  $("#panel").hidden = false;
  document.documentElement.style.overflow = "hidden";

  if (editar) {
    panel.editando = editar;
    $("#panel-titulo").textContent = "Editar";
    $("#pestanas").hidden = true;
    const modoEd = editar.tipo === "texto" || editar.texto ? "texto" : editar.enlace && !editar.archivo ? "enlace" : null;
    $$(".modo").forEach((m) => (m.hidden = m.dataset.modo !== modoEd));
    if (modoEd === "texto") $("#texto").value = editar.texto || "";
    if (modoEd === "enlace") $("#enlace").value = editar.enlace || "";
    const img = imagenDe(editar);
    if (img) {
      $("#vista-edicion").innerHTML = `<img src="${esc(ruta(img))}" alt="">`;
      $("#vista-edicion").hidden = false;
    }
    $("#titulo").value = editar.titulo || "";
    $("#credito").value = editar.credito || "";
    $("#nota").value = editar.nota || "";
    $("#etiquetas").value = (editar.etiquetas || []).join(", ");
    $("#tipo").value = editar.tipo || "imagen";
    panel.modo = modoEd || "archivo";
    setTimeout(() => $("#titulo").focus(), 50);
    return;
  }

  elegirModo(modo);
  if (archivo) ponerArchivo(archivo);
  if (url) { $("#enlace").value = url; buscarVistaPrevia(); }
  if (texto) { $("#texto").value = texto; }
  setTimeout(() => (modo === "enlace" && !url ? $("#enlace") : modo === "texto" && !texto ? $("#texto") : $("#titulo")).focus(), 50);
}

function cerrarPanel() {
  limpiarPanel();
  $("#panel").hidden = true;
  if ($("#detalle").hidden) document.documentElement.style.overflow = "";
}

function ponerArchivo(archivo) {
  if (!/^(image|video|audio)\//.test(archivo.type)) {
    ponerEstado("Por ahora el archivo guarda imágenes, videos y audio.", true);
    return;
  }
  elegirModo("archivo");
  panel.archivo = archivo;
  if (panel.urlVista) URL.revokeObjectURL(panel.urlVista);
  panel.urlVista = URL.createObjectURL(archivo);
  const vista = $("#zona-vista");
  const nombre = `<small>${esc(archivo.name || "imagen pegada")}</small>`;
  if (archivo.type.startsWith("image/")) vista.innerHTML = `<img src="${panel.urlVista}" alt="">${nombre}`;
  else if (archivo.type.startsWith("video/")) vista.innerHTML = `<video src="${panel.urlVista}" muted autoplay loop playsinline></video>${nombre}`;
  else vista.innerHTML = `<audio src="${panel.urlVista}" controls></audio>${nombre}`;
  $("#zona").classList.add("lleno");
  const tipo = tipoDeArchivo(archivo);
  $("#tipo").value = tipo;
  $("#campo-portada").hidden = tipo !== "musica";
  if (tipo !== "imagen" && !$("#titulo").value && archivo.name) {
    $("#titulo").value = archivo.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
  }
  ponerEstado("");
}

let esperaEnlace;
function buscarVistaPrevia() {
  clearTimeout(esperaEnlace);
  if (panel.editando) return;
  const url = $("#enlace").value.trim();
  if (!esUrl(url) || (panel.previa && panel.previa.enlace === url)) return;
  $("#tipo").value = tipoDeEnlace(url);
  ponerEstado("buscando vista previa…");
  const promesa = api("/api/vista-previa", "POST", { url })
    .then(async (res) => {
      if ($("#enlace").value.trim() !== url) return;
      if (res.portada) Object.assign(res, await medirUrl(ruta(res.portada)));
      panel.previa = res;
      if (res.es_imagen) $("#tipo").value = "imagen";
      if (res.titulo && !$("#titulo").value) $("#titulo").value = res.titulo;
      if (res.credito && !$("#credito").value) $("#credito").value = res.credito;
      $("#vista-enlace").innerHTML =
        (res.portada ? `<img src="${esc(ruta(res.portada))}" alt="">` : "") +
        `<span>${esc(res.titulo || res.sitio || "")}${res.descripcion ? `<br>${esc(res.descripcion.slice(0, 140))}` : ""}</span>`;
      ponerEstado(res.portada || res.titulo ? "" : "no encontré vista previa, igual se puede guardar");
    })
    .catch((err) => ponerEstado(err.message, true))
    .finally(() => { if (panel.cargandoPrevia === promesa) panel.cargandoPrevia = null; });
  panel.cargandoPrevia = promesa;
}

$("#enlace").addEventListener("input", () => {
  clearTimeout(esperaEnlace);
  esperaEnlace = setTimeout(buscarVistaPrevia, 500);
});
$("#enlace").addEventListener("change", buscarVistaPrevia);

$("#archivo").addEventListener("change", (e) => e.target.files[0] && ponerArchivo(e.target.files[0]));
$("#portada").addEventListener("change", (e) => (panel.portada = e.target.files[0] || null));
$$("#pestanas button").forEach((b) => (b.onclick = () => elegirModo(b.dataset.modo)));
$("#abrir-panel").onclick = () => abrirPanel();
$("#cerrar-panel").onclick = cerrarPanel;
$("#panel").addEventListener("mousedown", (e) => { if (e.target.id === "panel") cerrarPanel(); });

const zona = $("#zona");
zona.addEventListener("dragover", (e) => { e.preventDefault(); zona.classList.add("encima"); });
zona.addEventListener("dragleave", () => zona.classList.remove("encima"));

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = $("#guardar");
  boton.disabled = true;
  ponerEstado("guardando…");
  try {
    const datos = {
      titulo: $("#titulo").value.trim(),
      credito: $("#credito").value.trim(),
      nota: $("#nota").value.trim(),
      etiquetas: $("#etiquetas").value.split(",").map((t) => t.trim()).filter(Boolean),
      tipo: $("#tipo").value,
    };
    let item;

    if (panel.editando) {
      if (panel.modo === "texto") datos.texto = $("#texto").value.trim();
      if (panel.modo === "enlace") datos.enlace = $("#enlace").value.trim();
      item = await api(`/api/items/${encodeURIComponent(panel.editando.id)}`, "PUT", datos);
      estado.items = estado.items.map((i) => (i.id === item.id ? item : i));
      cerrarPanel();
      pintar();
      if (!$("#detalle").hidden) mostrarDetalle(item);
      return;
    }

    if (panel.modo === "archivo") {
      if (!panel.archivo) throw new Error("Primero elige o arrastra un archivo.");
      const medidas = await medir(panel.archivo);
      const subido = await subir(panel.archivo, (p) => ponerEstado(`subiendo ${Math.round(p * 100)}%`));
      Object.assign(datos, subido, medidas);
      if (panel.portada) {
        const medidasPortada = await medir(panel.portada);
        const portada = await subir(panel.portada);
        datos.portada = portada.archivo;
        Object.assign(datos, medidasPortada);
      }
    } else if (panel.modo === "enlace") {
      const url = $("#enlace").value.trim();
      if (!esUrl(url)) throw new Error("Escribe un enlace que empiece con https://");
      if (!panel.previa || panel.previa.enlace !== url) buscarVistaPrevia();
      if (panel.cargandoPrevia) await panel.cargandoPrevia;
      const p = panel.previa && panel.previa.enlace === url ? panel.previa : {};
      datos.enlace = url;
      datos.sitio = p.sitio || host(url);
      if (p.portada) {
        if (p.es_imagen) { datos.archivo = p.portada; datos.mime = p.mime || "image/jpeg"; }
        else datos.portada = p.portada;
        if (p.ancho) { datos.ancho = p.ancho; datos.alto = p.alto; }
      }
    } else {
      datos.texto = $("#texto").value.trim();
      if (!datos.texto) throw new Error("Escribe el texto que quieres guardar.");
    }

    item = await api("/api/items", "POST", datos);
    estado.items.push(item);
    cerrarPanel();
    pintar();
    scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) {
    ponerEstado(err.message, true);
  } finally {
    boton.disabled = false;
  }
});

/* ------------------------------------------------------------ arrastrar y pegar en cualquier parte */

function entregar({ archivo, url, texto }) {
  if (!estado.conectado) return mensaje();
  if (!$("#panel").hidden && panel.editando) return;
  if ($("#panel").hidden) return abrirPanel(archivo ? { archivo } : url ? { modo: "enlace", url } : { modo: "texto", texto });
  if (archivo) ponerArchivo(archivo);
  else if (url) { elegirModo("enlace"); $("#enlace").value = url; buscarVistaPrevia(); }
  else if (texto) { elegirModo("texto"); $("#texto").value = texto; }
}

const traeAlgo = (e) => [...(e.dataTransfer?.types || [])].some((t) => t === "Files" || t === "text/uri-list");
let profundidad = 0;

addEventListener("dragenter", (e) => {
  if (!traeAlgo(e)) return;
  e.preventDefault();
  profundidad++;
  if ($("#panel").hidden) $("#soltar").hidden = false;
});
addEventListener("dragover", (e) => { if (traeAlgo(e)) e.preventDefault(); });
addEventListener("dragleave", () => {
  profundidad = Math.max(0, profundidad - 1);
  if (!profundidad) $("#soltar").hidden = true;
});
addEventListener("drop", (e) => {
  if (!traeAlgo(e)) return;
  e.preventDefault();
  profundidad = 0;
  $("#soltar").hidden = true;
  zona.classList.remove("encima");
  const archivo = e.dataTransfer.files[0];
  if (archivo) return entregar({ archivo });
  const url = (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain")).split("\n")[0].trim();
  if (esUrl(url)) entregar({ url });
});

addEventListener("paste", (e) => {
  const archivo = [...(e.clipboardData?.files || [])][0];
  if (archivo) { e.preventDefault(); return entregar({ archivo }); }
  if (e.target.closest("input, textarea")) return;
  const t = (e.clipboardData?.getData("text/plain") || "").trim();
  if (!t) return;
  e.preventDefault();
  esUrl(t) ? entregar({ url: t }) : entregar({ texto: t });
});

addEventListener("keydown", (e) => {
  const escribiendo = e.target.closest("input, textarea, select");
  if (e.key === "Escape") {
    if (!$("#panel").hidden) cerrarPanel();
    else if (!$("#detalle").hidden) cerrarDetalle();
    return;
  }
  if (!$("#detalle").hidden && !escribiendo && $("#panel").hidden) {
    if (e.key === "ArrowRight") moverDetalle(1);
    if (e.key === "ArrowLeft") moverDetalle(-1);
  }
});

/* ------------------------------------------------------------ el nombre lleva de vuelta arriba */

$("#marca").addEventListener("click", (e) => {
  e.preventDefault();
  scrollTo({ top: 0, behavior: "smooth" });
});

/* ------------------------------------------------------------ inicio */

// Las fotos o videos copiados a mano en archivo/medios llegan sin medidas: se miden una vez
// y se guardan, para mostrarlos completos (sin recortes).
async function completarMedidas() {
  const faltan = estado.items.filter((i) => !i.ancho && ((i.archivo && esVideoArchivo(i)) || imagenDe(i)));
  await Promise.all(faltan.map(async (i) => {
    const medidas = i.archivo && esVideoArchivo(i) ? await medirVideoUrl(ruta(i.archivo)) : await medirUrl(ruta(imagenDe(i)));
    if (!medidas.ancho) return;
    Object.assign(i, medidas);
    if (estado.conectado) await api(`/api/items/${encodeURIComponent(i.id)}`, "PUT", medidas).catch(() => {});
  }));
}

// Sin el servidor del archivo (Live Server, doble clic en el HTML…) igual se muestra lo guardado,
// leyendo archivo/datos.json directamente. Solo para mirar: añadir y editar necesitan el servidor.
// La web publicada lleva la carpeta «archivo» al lado de index.html; en este equipo, con
// Live Server, está un nivel más arriba (web/../archivo).
async function leerSinServidor() {
  for (const base of ["archivo/", "../archivo/"]) {
    try {
      const r = await fetch(base + "datos.json", { cache: "no-store" });
      if (!r.ok) continue;
      estado.items = (await r.json()).items || [];
      baseMedios = base;
      break;
    } catch { /* abierta como archivo suelto: el navegador no deja leer la carpeta */ }
  }
  if (baseMedios !== "/" && enEsteEquipo) estado.items.push(...(await sueltosSinServidor()));
}

// ¿Se está mirando desde este computador (Live Server) o es una visita en la web publicada?
const enEsteEquipo = ["localhost", "127.0.0.1", "[::1]", ""].includes(location.hostname);

const TIPOS_POR_EXTENSION = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
  avif: "image/avif", heic: "image/heic", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime",
  webm: "video/webm", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg",
  flac: "audio/flac", aac: "audio/aac",
};

// Archivos copiados a mano en archivo/medios que aún no están registrados: Live Server muestra
// la lista de la carpeta, así que se leen de ahí y se muestran (se registran de verdad la
// próxima vez que se abra la web con «Abrir archivo.command»).
async function sueltosSinServidor() {
  try {
    const r = await fetch(baseMedios + "medios/", { cache: "no-store" });
    if (!r.ok || !/html/.test(r.headers.get("content-type") || "")) return [];
    const pagina = new DOMParser().parseFromString(await r.text(), "text/html");
    const nfc = (s) => s.normalize("NFC");
    const usados = new Set(estado.items.flatMap((i) => [i.archivo, i.portada]).filter(Boolean).map((a) => nfc(a.split("/").pop())));
    const nombres = new Set([...pagina.querySelectorAll("a[href]")].map((a) => {
      try { return decodeURIComponent(a.getAttribute("href").split(/[?#]/)[0].split("/").pop()); } catch { return ""; }
    }));
    const ahora = new Date().toISOString();
    return [...nombres]
      .filter((n) => n && !n.startsWith(".") && !usados.has(nfc(n)))
      .map((n) => {
        const mime = TIPOS_POR_EXTENSION[(n.split(".").pop() || "").toLowerCase()];
        if (!mime) return null;
        const tipo = mime.startsWith("image/") ? "imagen" : mime.startsWith("video/") ? "video" : "musica";
        return { id: "suelto-" + n, tipo, archivo: "medios/" + n, mime, titulo: tipo === "imagen" ? "" : n.replace(/\.[^.]+$/, ""), creado: ahora };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function iniciar() {
  try {
    const { items } = await api("/api/items");
    estado.items = items || [];
    estado.conectado = true;
  } catch {
    estado.conectado = false;
    await leerSinServidor();
  }
  $("#abrir-panel").hidden = !estado.conectado;
  $("#solo-mirar").hidden = estado.conectado || !estado.items.length || !enEsteEquipo;
  await completarMedidas();
  pintar();
  document.fonts?.ready.then(maquetar);
}

iniciar();
