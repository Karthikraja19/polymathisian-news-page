"""POLYMATHISIAN V2 — Local-First Financial Intelligence FastAPI Service (Port 8000)."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from intelligence.api.routes import router as v1_router
from intelligence.config import API_HOST, API_PORT
from intelligence.database.connection import init_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_database()
    yield


app = FastAPI(
    title="POLYMATHISIAN Intelligence Service",
    description="Local-first FinBERT, spaCy, MiniLM, evidence brief, and editorial validation API.",
    version="2.0.0",
    lifespan=lifespan,
)

# Restrict CORS to local Node.js frontend/backend origins.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:3000", "http://localhost:3000"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

app.include_router(v1_router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("intelligence.main:app", host=API_HOST, port=API_PORT, reload=False)
