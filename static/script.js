
const API = "/api/libros";

const rejilla = document.getElementById("rejilla-fichas");
const mensajeVacio = document.getElementById("mensaje-vacio");
const tituloResultados = document.getElementById("titulo-resultados");
const conteoResultados = document.getElementById("conteo-resultados");
const inputTexto = document.getElementById("input-texto");

const subPalabraClave = document.getElementById("sub-palabra-clave");
const subPremio = document.getElementById("sub-premio");
const subTexto = document.getElementById("sub-texto");
const resultadoConteoPremio = document.getElementById("resultado-conteo-premio");

const listaGeneros = document.getElementById("lista-generos");
const generosCargando = document.getElementById("generos-cargando");
const botonGeneroTodos = document.getElementById("genero-todos");

const listaIdiomas = document.getElementById("lista-idiomas");
const idiomasCargando = document.getElementById("idiomas-cargando");
const botonIdiomaTodos = document.getElementById("idioma-todos");

// Pestaña activa del cajón de consultas: "todos" | "palabra-clave" | "premio"
let consultaActiva = "todos";

// Selección múltiple de facetas: un libro pasa el filtro de género si tiene
// AL MENOS UNO de los géneros seleccionados (OR dentro de la faceta), y lo
// mismo para idiomas. Ambas facetas se combinan entre sí con AND.
const generosActivos = new Set();
const idiomasActivos = new Set();

// ---------------------------------------------------------------------------
// Estado de conexión
// ---------------------------------------------------------------------------
async function verificarConexion() {
  const punto = document.getElementById("punto-estado");
  const texto = document.getElementById("texto-estado");
  try {
    const res = await fetch("/api/salud");
    const data = await res.json();
    if (data.estado === "ok") {
      punto.classList.add("ok");
      texto.textContent = "Conectado a MongoDB Atlas";
    } else {
      throw new Error(data.detalle || "Error desconocido");
    }
  } catch (err) {
    punto.classList.add("error");
    texto.textContent = "Sin conexión a la base de datos";
  }
}

// ---------------------------------------------------------------------------
// Render de fichas
// ---------------------------------------------------------------------------
function crearEtiquetas(lista, clase) {
  return lista.map((v) => `<span class="etiqueta ${clase}">${escapar(v)}</span>`).join("");
}

function escapar(texto) {
  const div = document.createElement("div");
  div.textContent = texto ?? "";
  return div.innerHTML;
}

function renderFichas(libros) {
  rejilla.innerHTML = "";
  conteoResultados.textContent = `Resultados encontrados: ${libros.length}`;

  if (libros.length === 0) {
    rejilla.appendChild(mensajeVacio);
    mensajeVacio.textContent = "No se encontraron libros con este criterio.";
    mensajeVacio.hidden = false;
    return;
  }
  mensajeVacio.hidden = true;

  libros.forEach((libro) => {
    const car = libro.caracteristicas_editoriales || {};
    const codigo = `BIB-${libro._id.slice(-6).toUpperCase()}`;

    const ficha = document.createElement("article");
    ficha.className = "ficha-libro";
    ficha.innerHTML = `
      <div class="ficha-libro__codigo">
        <span>${codigo}</span>
        <span>${libro.anio_publicacion ?? "s.f."}</span>
      </div>
      <h3 class="ficha-libro__titulo">${escapar(libro.titulo)}</h3>
      <p class="ficha-libro__autores">${escapar((libro.autores || []).join(", ")) || "Autor desconocido"}</p>
      <div class="ficha-libro__meta">
        ${crearEtiquetas(libro.generos || [], "etiqueta--genero")}
        ${crearEtiquetas(libro.idiomas || [], "etiqueta--idioma")}
        ${crearEtiquetas(libro.premios || [], "etiqueta--premio")}
      </div>
      ${
        (libro.palabras_clave || []).length
          ? `<p class="ficha-libro__palabras"><b>Palabras clave:</b> ${escapar(libro.palabras_clave.join(", "))}</p>`
          : ""
      }
      ${
        car.editorial || car.paginas || car.formato
          ? `<p class="ficha-libro__editorial">${escapar(car.editorial || "")}${car.paginas ? ` · ${car.paginas} pág.` : ""}${car.formato ? ` · ${escapar(car.formato)}` : ""}</p>`
          : ""
      }
      <div class="ficha-libro__acciones">
        <button class="accion-editar" data-id="${libro._id}">Editar</button>
        <button class="accion-eliminar" data-id="${libro._id}">Eliminar</button>
      </div>
    `;
    rejilla.appendChild(ficha);
  });

  document.querySelectorAll(".accion-editar").forEach((btn) =>
    btn.addEventListener("click", () => abrirModalEdicion(btn.dataset.id))
  );
  document.querySelectorAll(".accion-eliminar").forEach((btn) =>
    btn.addEventListener("click", () => eliminarLibro(btn.dataset.id))
  );
}

function mostrarError(mensaje) {
  rejilla.innerHTML = "";
  rejilla.appendChild(mensajeVacio);
  mensajeVacio.textContent = mensaje;
  mensajeVacio.hidden = false;
  conteoResultados.textContent = "";
}

async function obtenerJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Error ${res.status} al consultar ${url}`);
  return res.json();
}

// ---------------------------------------------------------------------------
// Consulta base según la pestaña activa (texto / palabra clave / premio)
// ---------------------------------------------------------------------------
async function obtenerLibrosBase() {
  switch (consultaActiva) {
    case "palabra-clave": {
      const palabra = document.getElementById("input-palabra-clave").value.trim();
      return palabra
        ? obtenerJSON(`${API}/palabra-clave/${encodeURIComponent(palabra)}`)
        : obtenerJSON(API);
    }
    case "premio": {
      const premio = document.getElementById("input-premio").value.trim();
      return premio
        ? obtenerJSON(`${API}/premio/${encodeURIComponent(premio)}`)
        : obtenerJSON(API);
    }
    default: {
      const texto = inputTexto.value.trim();
      return texto ? obtenerJSON(`${API}?q=${encodeURIComponent(texto)}`) : obtenerJSON(API);
    }
  }
}

// Aplica los filtros de género e idioma (selección múltiple) sobre una lista
// de libros ya traída del backend.
function aplicarFiltrosFacetas(lista) {
  if (generosActivos.size === 0 && idiomasActivos.size === 0) return lista;

  const generosBuscados = [...generosActivos].map((g) => g.toLowerCase());
  const idiomasBuscados = [...idiomasActivos].map((i) => i.toLowerCase());

  return lista.filter((libro) => {
    const generosLibro = (libro.generos || []).map((g) => g.toLowerCase());
    const idiomasLibro = (libro.idiomas || []).map((i) => i.toLowerCase());

    const pasaGenero =
      generosBuscados.length === 0 || generosBuscados.some((g) => generosLibro.includes(g));
    const pasaIdioma =
      idiomasBuscados.length === 0 || idiomasBuscados.some((i) => idiomasLibro.includes(i));

    return pasaGenero && pasaIdioma;
  });
}

function construirTitulo() {
  let base;
  switch (consultaActiva) {
    case "palabra-clave": {
      const palabra = document.getElementById("input-palabra-clave").value.trim();
      base = palabra ? `Palabra clave: "${palabra}"` : "Todos los libros";
      break;
    }
    case "premio": {
      const premio = document.getElementById("input-premio").value.trim();
      base = premio ? `Libros con premios similares a: "${premio}"` : "Todos los libros";
      break;
    }
    default:
      base = "Todos los libros";
  }

  const partesFiltro = [];
  if (generosActivos.size) partesFiltro.push(`Género: ${[...generosActivos].join(", ")}`);
  if (idiomasActivos.size) partesFiltro.push(`Idioma: ${[...idiomasActivos].join(", ")}`);

  return partesFiltro.length ? `${base} · ${partesFiltro.join(" · ")}` : base;
}

// Punto central: vuelve a traer la consulta base activa, le aplica los
// filtros de género/idioma seleccionados y renderiza el resultado.
async function actualizarResultados() {
  tituloResultados.textContent = construirTitulo();
  try {
    const base = await obtenerLibrosBase();
    renderFichas(aplicarFiltrosFacetas(base));
  } catch (err) {
    mostrarError("No se pudo cargar el catálogo. Intenta nuevamente.");
  }
}

// ---------------------------------------------------------------------------
// Sidebar de géneros e idiomas (selección múltiple)
// ---------------------------------------------------------------------------
async function cargarGeneros() {
  try {
    const res = await fetch("/api/generos");
    const generos = await res.json();
    renderListaGeneros(generos);
  } catch (err) {
    generosCargando.textContent = "No se pudieron cargar los géneros.";
  }
}

function renderListaGeneros(generos) {
  listaGeneros.querySelectorAll(".genero-item:not(#genero-todos)").forEach((el) => el.remove());
  generosCargando.remove();

  generos.forEach(({ genero, total }) => {
    const btn = document.createElement("button");
    btn.className = "genero-item" + (generosActivos.has(genero) ? " genero-item--activo" : "");
    btn.dataset.genero = genero;
    btn.innerHTML = `<span>${escapar(genero)}</span><span class="genero-item__conteo">${total}</span>`;
    btn.addEventListener("click", () => alternarGenero(genero, btn));
    listaGeneros.appendChild(btn);
  });

  actualizarBotonTodos(botonGeneroTodos, generosActivos);
}

async function cargarIdiomas() {
  try {
    const res = await fetch("/api/idiomas");
    const idiomas = await res.json();
    renderListaIdiomas(idiomas);
  } catch (err) {
    idiomasCargando.textContent = "No se pudieron cargar los idiomas.";
  }
}

function renderListaIdiomas(idiomas) {
  listaIdiomas.querySelectorAll(".genero-item:not(#idioma-todos)").forEach((el) => el.remove());
  idiomasCargando.remove();

  idiomas.forEach(({ idioma, total }) => {
    const btn = document.createElement("button");
    btn.className = "genero-item" + (idiomasActivos.has(idioma) ? " genero-item--activo" : "");
    btn.dataset.idioma = idioma;
    btn.innerHTML = `<span>${escapar(idioma)}</span><span class="genero-item__conteo">${total}</span>`;
    btn.addEventListener("click", () => alternarIdioma(idioma, btn));
    listaIdiomas.appendChild(btn);
  });

  actualizarBotonTodos(botonIdiomaTodos, idiomasActivos);
}

function actualizarBotonTodos(botonTodos, conjuntoActivo) {
  botonTodos.classList.toggle("genero-item--activo", conjuntoActivo.size === 0);
}

// Agrega/quita un género del conjunto activo (toggle) y refresca resultados.
function alternarGenero(genero, btnEl) {
  if (generosActivos.has(genero)) {
    generosActivos.delete(genero);
    btnEl.classList.remove("genero-item--activo");
  } else {
    generosActivos.add(genero);
    btnEl.classList.add("genero-item--activo");
  }
  actualizarBotonTodos(botonGeneroTodos, generosActivos);
  actualizarResultados();
}

function alternarIdioma(idioma, btnEl) {
  if (idiomasActivos.has(idioma)) {
    idiomasActivos.delete(idioma);
    btnEl.classList.remove("genero-item--activo");
  } else {
    idiomasActivos.add(idioma);
    btnEl.classList.add("genero-item--activo");
  }
  actualizarBotonTodos(botonIdiomaTodos, idiomasActivos);
  actualizarResultados();
}

botonGeneroTodos.addEventListener("click", () => {
  generosActivos.clear();
  listaGeneros.querySelectorAll(".genero-item").forEach((b) => b.classList.remove("genero-item--activo"));
  botonGeneroTodos.classList.add("genero-item--activo");
  actualizarResultados();
});

botonIdiomaTodos.addEventListener("click", () => {
  idiomasActivos.clear();
  listaIdiomas.querySelectorAll(".genero-item").forEach((b) => b.classList.remove("genero-item--activo"));
  botonIdiomaTodos.classList.add("genero-item--activo");
  actualizarResultados();
});

// ---------------------------------------------------------------------------
// Navegación entre "fichas de consulta" (texto / palabra clave / premio)
// ---------------------------------------------------------------------------
function actualizarSubformularios() {
  subPalabraClave.hidden = consultaActiva !== "palabra-clave";
  subPremio.hidden = consultaActiva !== "premio";
  subTexto.hidden = consultaActiva !== "todos";
}

function activarPestana(nombre) {
  document.querySelectorAll(".ficha-consulta").forEach((b) => b.classList.remove("ficha-consulta--activa"));
  const boton = document.querySelector(`.ficha-consulta[data-consulta="${nombre}"]`);
  if (boton) boton.classList.add("ficha-consulta--activa");
}

document.querySelectorAll(".ficha-consulta").forEach((boton) => {
  boton.addEventListener("click", () => {
    activarPestana(boton.dataset.consulta);
    consultaActiva = boton.dataset.consulta;
    actualizarSubformularios();
    resultadoConteoPremio.textContent = "";
    actualizarResultados();
  });
});

// Búsqueda en vivo: cada tecla actualiza los resultados (los filtros de
// género/idioma seleccionados se mantienen aplicados).
document.getElementById("input-palabra-clave").addEventListener("input", actualizarResultados);
document.getElementById("input-premio").addEventListener("input", actualizarResultados);
inputTexto.addEventListener("input", () => {
  if (consultaActiva === "todos") actualizarResultados();
});

document.getElementById("btn-limpiar").addEventListener("click", () => {
  inputTexto.value = "";
  document.getElementById("input-palabra-clave").value = "";
  document.getElementById("input-premio").value = "";
  resultadoConteoPremio.textContent = "";
  actualizarResultados();
});

// ---------------------------------------------------------------------------
// Modal: crear / editar
// ---------------------------------------------------------------------------
const modal = document.getElementById("modal-libro");
const formLibro = document.getElementById("form-libro");
const formError = document.getElementById("form-error");
const modalTitulo = document.getElementById("modal-titulo");

function abrirModal(modoEdicion = false) {
  modal.hidden = false;
  formError.hidden = true;
  modalTitulo.textContent = modoEdicion ? "Editar ficha bibliográfica" : "Nueva ficha bibliográfica";
}

function cerrarModal() {
  modal.hidden = true;
  formLibro.reset();
  document.getElementById("libro-id").value = "";
}

document.getElementById("btn-nuevo-libro").addEventListener("click", () => {
  formLibro.reset();
  document.getElementById("libro-id").value = "";
  abrirModal(false);
});
document.getElementById("btn-cerrar-modal").addEventListener("click", cerrarModal);
document.getElementById("btn-cancelar").addEventListener("click", cerrarModal);
modal.addEventListener("click", (e) => { if (e.target === modal) cerrarModal(); });

async function abrirModalEdicion(id) {
  const res = await fetch(`${API}/${id}`);
  if (!res.ok) return;
  const libro = await res.json();
  const car = libro.caracteristicas_editoriales || {};

  document.getElementById("libro-id").value = libro._id;
  document.getElementById("campo-titulo").value = libro.titulo || "";
  document.getElementById("campo-autores").value = (libro.autores || []).join(", ");
  document.getElementById("campo-anio").value = libro.anio_publicacion ?? "";
  document.getElementById("campo-generos").value = (libro.generos || []).join(", ");
  document.getElementById("campo-idiomas").value = (libro.idiomas || []).join(", ");
  document.getElementById("campo-palabras-clave").value = (libro.palabras_clave || []).join(", ");
  document.getElementById("campo-premios").value = (libro.premios || []).join(", ");
  document.getElementById("campo-editorial").value = car.editorial || "";
  document.getElementById("campo-paginas").value = car.paginas ?? "";
  document.getElementById("campo-formato").value = car.formato || "";

  abrirModal(true);
}

formLibro.addEventListener("submit", async (e) => {
  e.preventDefault();
  formError.hidden = true;

  const id = document.getElementById("libro-id").value;
  const payload = {
    titulo: document.getElementById("campo-titulo").value.trim(),
    autores: document.getElementById("campo-autores").value,
    anio_publicacion: document.getElementById("campo-anio").value,
    generos: document.getElementById("campo-generos").value,
    idiomas: document.getElementById("campo-idiomas").value,
    palabras_clave: document.getElementById("campo-palabras-clave").value,
    premios: document.getElementById("campo-premios").value,
    caracteristicas_editoriales: {
      editorial: document.getElementById("campo-editorial").value.trim(),
      paginas: document.getElementById("campo-paginas").value
        ? Number(document.getElementById("campo-paginas").value)
        : null,
      formato: document.getElementById("campo-formato").value.trim(),
    },
  };

  // El backend acepta listas normales; convertimos strings "a, b" -> lista aquí también
  ["autores", "generos", "idiomas", "palabras_clave", "premios"].forEach((campo) => {
    payload[campo] = String(payload[campo])
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  });

  try {
    const res = await fetch(id ? `${API}/${id}` : API, {
      method: id ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    if (!res.ok) {
      formError.textContent = (data.errores || [data.error]).join(" ");
      formError.hidden = false;
      return;
    }

    cerrarModal();
    actualizarResultados();
    cargarGeneros();
    cargarIdiomas();
  } catch (err) {
    formError.textContent = "No se pudo guardar la ficha. Intenta nuevamente.";
    formError.hidden = false;
  }
});

async function eliminarLibro(id) {
  if (!confirm("¿Eliminar esta ficha bibliográfica? Esta acción no se puede deshacer.")) return;
  const res = await fetch(`${API}/${id}`, { method: "DELETE" });
  if (res.ok) {
    actualizarResultados();
    cargarGeneros();
    cargarIdiomas();
  }
}

// ---------------------------------------------------------------------------
// Inicio
// ---------------------------------------------------------------------------
verificarConexion();
actualizarResultados();
cargarGeneros();
cargarIdiomas();