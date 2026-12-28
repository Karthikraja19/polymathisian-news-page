"""Ollama local HTTP client for Qwen 2.5 3B Instruct (on-demand only)."""

from __future__ import annotations

import json
import os
from typing import Any, Dict

import httpx

OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
LOCAL_LLM_MODEL = os.getenv("LOCAL_LLM_MODEL", "qwen2.5:3b")


async def generate_json(prompt: str, model: str = LOCAL_LLM_MODEL, timeout: float = 90.0) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=timeout) as client:
        resp = await client.post(
            f"{OLLAMA_BASE_URL}/api/chat",
            json={
                "model": model,
                "stream": False,
                "format": "json",
                "keep_alive": "5m",
                "messages": [{"role": "user", "content": prompt}],
                "options": {"temperature": 0.25},
            },
        )
        resp.raise_for_status()
        content = resp.json()["message"]["content"]
        return json.loads(content)
