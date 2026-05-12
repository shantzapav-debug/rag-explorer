import json
import os
import re
import uuid
from pathlib import Path

import anthropic
import chromadb
import fitz  # PyMuPDF
from chromadb.utils.embedding_functions import SentenceTransformerEmbeddingFunction
from dotenv import load_dotenv
import base64
import secrets
from fastapi import FastAPI, File, HTTPException, UploadFile, Form, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

load_dotenv(dotenv_path=Path(__file__).parent / ".env", override=True)

# DATA_DIR is /data on Render (persistent disk), local backend dir otherwise
DATA_DIR = Path(os.getenv("DATA_DIR", str(Path(__file__).parent)))
DATA_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="RAG Explorer")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

# ── Optional site password (set SITE_PASSWORD env var on Render to enable) ────
SITE_PASSWORD = os.getenv("SITE_PASSWORD", "")

@app.middleware("http")
async def password_gate(request: Request, call_next):
    """Block all requests unless correct password provided via HTTP Basic Auth."""
    if not SITE_PASSWORD:
        return await call_next(request)  # no password set → open access
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Basic "):
        try:
            decoded = base64.b64decode(auth[6:]).decode("utf-8", errors="ignore")
            _, _, password = decoded.partition(":")
            if secrets.compare_digest(password.encode(), SITE_PASSWORD.encode()):
                return await call_next(request)
        except Exception:
            pass
    return Response(
        content="RAG Explorer — password required.",
        status_code=401,
        headers={"WWW-Authenticate": 'Basic realm="RAG Explorer"'},
    )

chroma_client = chromadb.PersistentClient(path=str(DATA_DIR / "chroma_db"))
embedding_fn = SentenceTransformerEmbeddingFunction(model_name="all-MiniLM-L6-v2")
collection = chroma_client.get_or_create_collection(
    name="rag_docs", embedding_function=embedding_fn, metadata={"hnsw:space": "cosine"}
)

# ── LLM providers ─────────────────────────────────────────────────────────────

PROVIDERS = {
    "anthropic": {
        "name": "Anthropic", "logo": "🟠",
        "models": ["claude-sonnet-4-6", "claude-opus-4-7", "claude-haiku-4-5-20251001"],
    },
    "openai": {
        "name": "OpenAI", "logo": "🟢",
        "models": ["gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "gpt-3.5-turbo"],
    },
    "google": {
        "name": "Google Gemini", "logo": "🔵",
        "models": ["gemini-2.0-flash", "gemini-1.5-pro", "gemini-1.5-flash"],
    },
}

LLM_CONFIG_FILE = DATA_DIR / "llm_config.json"


def load_llm_config() -> dict:
    if LLM_CONFIG_FILE.exists():
        with open(LLM_CONFIG_FILE) as f:
            return json.load(f)
    # fall back to env var (useful on Render where key is set as env var)
    return {
        "provider": "anthropic",
        "model": "claude-sonnet-4-6",
        "api_key": os.getenv("ANTHROPIC_API_KEY", ""),
    }


def save_llm_config(cfg: dict):
    with open(LLM_CONFIG_FILE, "w") as f:
        json.dump(cfg, f, indent=2)


def call_llm(cfg: dict, system: str, user_msg: str) -> str:
    provider, model, key = cfg["provider"], cfg["model"], cfg["api_key"]
    if not key:
        raise ValueError("API key is empty. Configure it in the LLM Settings panel.")

    if provider == "anthropic":
        client = anthropic.Anthropic(api_key=key)
        try:
            resp = client.messages.create(
                model=model, max_tokens=1024, system=system,
                messages=[{"role": "user", "content": user_msg}],
            )
        except anthropic.AuthenticationError:
            raise ValueError("Invalid Anthropic API key.")
        return resp.content[0].text

    elif provider == "openai":
        from openai import OpenAI, AuthenticationError
        client = OpenAI(api_key=key)
        try:
            resp = client.chat.completions.create(
                model=model, max_tokens=1024,
                messages=[{"role": "system", "content": system}, {"role": "user", "content": user_msg}],
            )
        except AuthenticationError:
            raise ValueError("Invalid OpenAI API key.")
        return resp.choices[0].message.content or ""

    elif provider == "google":
        import google.generativeai as genai
        genai.configure(api_key=key)
        gmodel = genai.GenerativeModel(model, system_instruction=system)
        try:
            resp = gmodel.generate_content(user_msg)
        except Exception as e:
            raise ValueError(f"Google Gemini error: {e}")
        return resp.text

    raise ValueError(f"Unknown provider: {provider}")


# ── helpers ───────────────────────────────────────────────────────────────────

def chunk_text(text: str, chunk_size: int, overlap: int) -> list[str]:
    chunks, text, start = [], text.strip(), 0
    while start < len(text):
        chunk = text[start: start + chunk_size]
        if chunk.strip():
            chunks.append(chunk)
        if start + chunk_size >= len(text):
            break
        start += chunk_size - overlap
    return chunks


def extract_text_from_pdf(file_bytes: bytes) -> str:
    doc = fitz.open(stream=file_bytes, filetype="pdf")
    return "\n".join(page.get_text() for page in doc)


def extract_keywords(chunk: str, query: str) -> list[str]:
    stopwords = {"the", "and", "for", "are", "was", "that", "this", "with", "from", "have", "has"}
    q_words = set(re.findall(r"\b\w{3,}\b", query.lower())) - stopwords
    c_words = set(re.findall(r"\b\w{3,}\b", chunk.lower()))
    return sorted(q_words & c_words)


def build_pipeline_result(text: str, doc_name: str, chunk_size: int, overlap: int) -> dict:
    chunks = chunk_text(text, chunk_size, overlap)
    doc_id = str(uuid.uuid4())[:8]

    overlap_examples = []
    for i in range(min(3, len(chunks) - 1)):
        tail = chunks[i][-overlap:] if overlap > 0 else "(no overlap)"
        overlap_examples.append({
            "between": f"Chunk {i} → Chunk {i+1}",
            "end_of_chunk": chunks[i][-min(120, len(chunks[i])):],
            "start_of_next": chunks[i + 1][: min(120, len(chunks[i + 1]))],
            "overlap_text": tail,
            "overlap_chars": len(tail),
        })

    preview_texts = chunks[:3]
    raw_vecs = embedding_fn(preview_texts)
    embedding_previews = [
        {
            "chunk_index": i,
            "chunk_snippet": preview_texts[i][:80] + ("…" if len(preview_texts[i]) > 80 else ""),
            "vector_dims": len(raw_vecs[i]),
            "vector_sample": [round(float(v), 5) for v in raw_vecs[i][:10]],
        }
        for i in range(len(preview_texts))
    ]

    ids = [f"{doc_id}_c{i}" for i in range(len(chunks))]
    metadatas = [
        {"doc_name": doc_name, "doc_id": doc_id, "chunk_index": i, "chunk_size": chunk_size, "overlap": overlap}
        for i in range(len(chunks))
    ]
    collection.add(documents=chunks, ids=ids, metadatas=metadatas)

    return {
        "doc_id": doc_id, "doc_name": doc_name, "total_chars": len(text),
        "total_chunks": len(chunks), "chunk_size": chunk_size, "overlap": overlap,
        "chunks": [{"index": i, "text": c, "length": len(c)} for i, c in enumerate(chunks[:6])],
        "overlap_examples": overlap_examples,
        "embedding_previews": embedding_previews,
    }


# ── models ────────────────────────────────────────────────────────────────────

class TextInput(BaseModel):
    text: str; doc_name: str = "pasted_text"; chunk_size: int = 500; overlap: int = 50

class QueryInput(BaseModel):
    query: str; n_results: int = 5

class LLMConfigInput(BaseModel):
    provider: str; model: str; api_key: str


# ── API routes ────────────────────────────────────────────────────────────────

@app.get("/api/stats")
def stats():
    count = collection.count()
    docs: dict = {}
    if count > 0:
        for meta in collection.get(include=["metadatas"])["metadatas"]:
            did = meta["doc_id"]
            if did not in docs:
                docs[did] = {"doc_name": meta["doc_name"], "chunks": 0}
            docs[did]["chunks"] += 1
    return {"total_chunks": count, "documents": list(docs.values())}


@app.get("/api/llm/providers")
def get_providers():
    return PROVIDERS


@app.get("/api/llm/config")
def get_llm_config():
    cfg = load_llm_config()
    key = cfg.get("api_key", "")
    return {
        "provider": cfg["provider"], "model": cfg["model"],
        "api_key_set": bool(key),
        "api_key_preview": (key[:8] + "..." + key[-4:]) if len(key) > 12 else ("*" * len(key) if key else ""),
    }


@app.post("/api/llm/config")
def set_llm_config(data: LLMConfigInput):
    if data.provider not in PROVIDERS:
        raise HTTPException(400, f"Unknown provider: {data.provider}")
    if data.model not in PROVIDERS[data.provider]["models"]:
        raise HTTPException(400, f"Unknown model '{data.model}' for '{data.provider}'")
    save_llm_config({"provider": data.provider, "model": data.model, "api_key": data.api_key})
    return {"message": "Saved.", "provider": data.provider, "model": data.model}


@app.post("/api/llm/test")
def test_llm(data: LLMConfigInput):
    try:
        answer = call_llm(
            {"provider": data.provider, "model": data.model, "api_key": data.api_key},
            "You are a helpful assistant.",
            "Reply with exactly: 'Connection successful!'",
        )
        return {"success": True, "response": answer}
    except Exception as e:
        raise HTTPException(400, str(e))


@app.post("/api/documents/text")
def add_text(data: TextInput):
    if len(data.text.strip()) < 10:
        raise HTTPException(400, "Text too short.")
    return build_pipeline_result(data.text, data.doc_name, data.chunk_size, data.overlap)


@app.post("/api/documents/upload")
async def upload_file(file: UploadFile = File(...), chunk_size: int = Form(500), overlap: int = Form(50)):
    content = await file.read()
    name = file.filename or "uploaded_file"
    if name.endswith(".pdf"):
        text = extract_text_from_pdf(content)
    elif name.endswith((".txt", ".md")):
        text = content.decode("utf-8", errors="replace")
    else:
        raise HTTPException(400, "Unsupported file type. Use PDF, TXT, or MD.")
    if len(text.strip()) < 10:
        raise HTTPException(400, "Document appears empty.")
    return build_pipeline_result(text, name, chunk_size, overlap)


@app.post("/api/query")
def query(data: QueryInput):
    count = collection.count()
    if count == 0:
        raise HTTPException(400, "No documents in the database. Add documents first.")
    cfg = load_llm_config()
    if not cfg.get("api_key"):
        raise HTTPException(400, "No LLM API key configured. Use the LLM Settings panel.")

    n = min(data.n_results, count)
    results = collection.query(
        query_texts=[data.query], n_results=n,
        include=["documents", "metadatas", "distances"],
    )
    matched_chunks = []
    for doc, meta, dist in zip(results["documents"][0], results["metadatas"][0], results["distances"][0]):
        matched_chunks.append({
            "text": doc, "doc_name": meta["doc_name"], "doc_id": meta["doc_id"],
            "chunk_index": meta["chunk_index"],
            "similarity_score": round(max(0.0, 1.0 - dist), 4),
            "keywords_matched": extract_keywords(doc, data.query),
        })

    context = "\n\n---\n\n".join(
        f"[Source: {c['doc_name']} | Chunk #{c['chunk_index']} | Score: {c['similarity_score']}]\n{c['text']}"
        for c in matched_chunks
    )
    system = (
        "You are a precise RAG assistant. Answer using only the provided context chunks. "
        "Cite which chunk supports each part. If not in context, say so explicitly."
    )
    try:
        answer = call_llm(cfg, system, f"Context:\n\n{context}\n\nQuestion: {data.query}")
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(500, f"LLM error: {e}")

    return {
        "query": data.query, "total_chunks_in_db": count,
        "num_results_returned": len(matched_chunks),
        "matched_chunks": matched_chunks, "answer": answer,
        "llm_used": f"{PROVIDERS[cfg['provider']]['name']} / {cfg['model']}",
    }


@app.delete("/api/collection/reset")
def reset_collection():
    global collection
    chroma_client.delete_collection("rag_docs")
    collection = chroma_client.get_or_create_collection(
        name="rag_docs", embedding_function=embedding_fn, metadata={"hnsw:space": "cosine"}
    )
    return {"message": "Database reset."}


# ── serve frontend (production) ───────────────────────────────────────────────

FRONTEND_DIST = Path(__file__).parent.parent / "frontend" / "dist"

if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str):
        index = FRONTEND_DIST / "index.html"
        return HTMLResponse(index.read_text())
else:
    @app.get("/")
    def root():
        return {"status": "RAG Explorer API running", "chunks_in_db": collection.count()}
