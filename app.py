import os
import re
from datetime import datetime

from bson import ObjectId
from bson.errors import InvalidId
from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from pymongo import MongoClient
from pymongo.errors import PyMongoError


load_dotenv()

app = Flask(__name__)

MONGO_URI = os.environ.get("MONGO_URI")
DB_NAME = os.environ.get("DB_NAME", "biblioteca_digital")

if not MONGO_URI:
    raise RuntimeError(
        "No se encontró MONGO_URI. Define esta variable en tu archivo .env "
        "o en las variables de entorno del servicio de despliegue."
    )

client = MongoClient(MONGO_URI)
db = client[DB_NAME]
libros = db["libros"]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def libro_a_dict(libro):
    """Convierte un documento de Mongo en un dict serializable a JSON."""
    libro["_id"] = str(libro["_id"])
    return libro


def validar_libro(data, parcial=False):
    """Valida el payload que llega desde el frontend.

    Si parcial=True (usado en PUT), no exige todos los campos, solo valida
    el tipo de los que vienen.
    """
    campos_lista = ["autores", "generos", "palabras_clave", "idiomas", "premios"]
    errores = []

    if not parcial and not data.get("titulo"):
        errores.append("El campo 'titulo' es obligatorio.")

    for campo in campos_lista:
        if campo in data and not isinstance(data[campo], list):
            errores.append(f"El campo '{campo}' debe ser una lista.")

    if "anio_publicacion" in data and data["anio_publicacion"] not in (None, ""):
        try:
            int(data["anio_publicacion"])
        except (ValueError, TypeError):
            errores.append("El campo 'anio_publicacion' debe ser numérico.")

    if "caracteristicas_editoriales" in data and not isinstance(
        data["caracteristicas_editoriales"], dict
    ):
        errores.append("'caracteristicas_editoriales' debe ser un objeto JSON.")

    return errores


def normalizar_lista(valor):
    """Acepta tanto listas como strings separados por coma y devuelve una lista limpia."""
    if valor is None:
        return []
    if isinstance(valor, list):
        return [str(v).strip() for v in valor if str(v).strip()]
    if isinstance(valor, str):
        return [v.strip() for v in valor.split(",") if v.strip()]
    return []


def construir_documento(data):
    return {
        "titulo": data.get("titulo", "").strip(),
        "autores": normalizar_lista(data.get("autores")),
        "generos": normalizar_lista(data.get("generos")),
        "palabras_clave": normalizar_lista(data.get("palabras_clave")),
        "idiomas": normalizar_lista(data.get("idiomas")),
        "premios": normalizar_lista(data.get("premios")),
        "anio_publicacion": (
            int(data["anio_publicacion"])
            if str(data.get("anio_publicacion", "")).strip() != ""
            else None
        ),
        "caracteristicas_editoriales": data.get("caracteristicas_editoriales") or {},
        "actualizado_en": datetime.utcnow().isoformat(),
    }


# ---------------------------------------------------------------------------
# Rutas de vistas
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/salud")
def salud():
    try:
        client.admin.command("ping")
        return jsonify({"estado": "ok", "mongo": "conectado"})
    except PyMongoError as e:
        return jsonify({"estado": "error", "detalle": str(e)}), 500


# ---------------------------------------------------------------------------
# 1. Todos los libros (con soporte de búsqueda simple por texto)
# ---------------------------------------------------------------------------

@app.route("/api/libros", methods=["GET"])
def obtener_libros():
    texto = request.args.get("q", "").strip()
    filtro = {}
    if texto:
        filtro = {"titulo": {"$regex": texto, "$options": "i"}}
    resultado = list(libros.find(filtro).sort("titulo", 1))
    return jsonify([libro_a_dict(l) for l in resultado])


@app.route("/api/libros/<id_libro>", methods=["GET"])
def obtener_libro(id_libro):
    try:
        libro = libros.find_one({"_id": ObjectId(id_libro)})
    except InvalidId:
        return jsonify({"error": "ID de libro inválido."}), 400
    if not libro:
        return jsonify({"error": "Libro no encontrado."}), 404
    return jsonify(libro_a_dict(libro))


@app.route("/api/generos", methods=["GET"])
def obtener_generos():
    resultado = list(
        libros.aggregate(
            [
                {"$unwind": "$generos"},
                {"$group": {"_id": "$generos", "total": {"$sum": 1}}},
                {"$sort": {"_id": 1}},
            ]
        )
    )
    return jsonify([{"genero": r["_id"], "total": r["total"]} for r in resultado])


# ---------------------------------------------------------------------------
# 2. Consulta: libros por género
# ---------------------------------------------------------------------------

@app.route("/api/libros/genero/<genero>", methods=["GET"])
def libros_por_genero(genero):
    resultado = list(
        libros.find({"generos": {"$regex": f"^{genero}$", "$options": "i"}}).sort(
            "titulo", 1
        )
    )
    return jsonify([libro_a_dict(l) for l in resultado])


@app.route("/api/idiomas", methods=["GET"])
def obtener_idiomas():
    resultado = list(
        libros.aggregate(
            [
                {"$unwind": "$idiomas"},
                {"$group": {"_id": "$idiomas", "total": {"$sum": 1}}},
                {"$sort": {"_id": 1}},
            ]
        )
    )
    return jsonify([{"idioma": r["_id"], "total": r["total"]} for r in resultado])


@app.route("/api/libros/idioma/<idioma>", methods=["GET"])
def libros_por_idioma(idioma):
    resultado = list(
        libros.find({"idiomas": {"$regex": f"^{idioma}$", "$options": "i"}}).sort(
            "titulo", 1
        )
    )
    return jsonify([libro_a_dict(l) for l in resultado])


# ---------------------------------------------------------------------------
# 3. Consulta: libros disponibles en más de un idioma
# ---------------------------------------------------------------------------

@app.route("/api/libros/multi-idioma", methods=["GET"])
def libros_multi_idioma():
    resultado = list(
        libros.aggregate(
            [
                {"$match": {"$expr": {"$gt": [{"$size": {"$ifNull": ["$idiomas", []]}}, 1]}}},
                {"$sort": {"titulo": 1}},
            ]
        )
    )
    return jsonify([libro_a_dict(l) for l in resultado])


# ---------------------------------------------------------------------------
# 4. Consulta: libros por palabra clave
# ---------------------------------------------------------------------------

@app.route("/api/libros/palabra-clave/<palabra>", methods=["GET"])
def libros_por_palabra_clave(palabra):
    resultado = list(
        libros.find(
            {"palabras_clave": {"$regex": palabra, "$options": "i"}}
        ).sort("titulo", 1)
    )
    return jsonify([libro_a_dict(l) for l in resultado])


# ---------------------------------------------------------------------------
# 5. Consulta: libros por premio (búsqueda por similitud, igual que palabra clave)
# ---------------------------------------------------------------------------

@app.route("/api/libros/premio/<premio>", methods=["GET"])
def libros_por_premio(premio):
    resultado = list(
        libros.find({"premios": {"$regex": re.escape(premio), "$options": "i"}}).sort(
            "titulo", 1
        )
    )
    return jsonify([libro_a_dict(l) for l in resultado])


@app.route("/api/libros/premio/<premio>/conteo", methods=["GET"])
def conteo_por_premio(premio):
    total = libros.count_documents(
        {"premios": {"$regex": re.escape(premio), "$options": "i"}}
    )
    return jsonify({"premio": premio, "total": total})


# ---------------------------------------------------------------------------
# CRUD: crear, editar, eliminar
# ---------------------------------------------------------------------------

@app.route("/api/libros", methods=["POST"])
def crear_libro():
    data = request.get_json(silent=True) or {}
    errores = validar_libro(data)
    if errores:
        return jsonify({"errores": errores}), 400

    documento = construir_documento(data)
    resultado = libros.insert_one(documento)
    nuevo = libros.find_one({"_id": resultado.inserted_id})
    return jsonify(libro_a_dict(nuevo)), 201


@app.route("/api/libros/<id_libro>", methods=["PUT"])
def actualizar_libro(id_libro):
    try:
        oid = ObjectId(id_libro)
    except InvalidId:
        return jsonify({"error": "ID de libro inválido."}), 400

    data = request.get_json(silent=True) or {}
    errores = validar_libro(data, parcial=True)
    if errores:
        return jsonify({"errores": errores}), 400

    documento = construir_documento(data)
    resultado = libros.update_one({"_id": oid}, {"$set": documento})
    if resultado.matched_count == 0:
        return jsonify({"error": "Libro no encontrado."}), 404

    actualizado = libros.find_one({"_id": oid})
    return jsonify(libro_a_dict(actualizado))


@app.route("/api/libros/<id_libro>", methods=["DELETE"])
def eliminar_libro(id_libro):
    try:
        oid = ObjectId(id_libro)
    except InvalidId:
        return jsonify({"error": "ID de libro inválido."}), 400

    resultado = libros.delete_one({"_id": oid})
    if resultado.deleted_count == 0:
        return jsonify({"error": "Libro no encontrado."}), 404
    return jsonify({"mensaje": "Libro eliminado correctamente."})


if __name__ == "__main__":
    puerto = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "true").lower() == "true"
    app.run(host="0.0.0.0", port=puerto, debug=debug)