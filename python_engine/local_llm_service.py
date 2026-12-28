"""Ollama client for Qwen 2.5 3B (quantized) with automatic GPU/CPU fallback."""

from __future__ import annotations

import json
import logging
import time
import uuid
from typing import Any, Dict, Optional

import httpx

from .config import Settings, get_settings
from .schemas import AgentLogRecord
from .storage import NewsroomStorage, utc_now_iso

logger = logging.getLogger(__name__)


def detect_free_vram_mb() -> Optional[int]:
    """Return free CUDA VRAM in MB if PyTorch CUDA is available, else None."""
    try:
        import torch

        if torch.cuda.is_available():
            free_bytes, _ = torch.cuda.mem_get_info()
            return int(free_bytes // (1024 * 1024))
    except Exception:  # noqa: BLE001
        return None
    return None


class LocalLlmService:
    """Single-model Ollama wrapper preventing simultaneous GPU model loading."""

    def __init__(self, storage: NewsroomStorage, settings: Optional[Settings] = None) -> None:
        self.storage = storage
        self.settings = settings or get_settings()

    def should_use_cpu(self) -> bool:
        if self.settings.local_llm_force_cpu:
            return True
        free_mb = detect_free_vram_mb()
        if free_mb is None:
            return False  # Let Ollama decide if torch CUDA isn't installed
        return free_mb < self.settings.min_free_vram_mb

    def is_available(self) -> bool:
        if not self.settings.local_llm_enabled:
            return False
        if self.settings.profile in {"prod_hybrid", "prod_gemini_fallback"} and (
            "127.0.0.1" in self.settings.ollama_base_url or "localhost" in self.settings.ollama_base_url
        ):
            return False
        try:
            resp = httpx.get(f"{self.settings.ollama_base_url}/api/tags", timeout=3.0)
            return resp.status_code == 200
        except Exception:  # noqa: BLE001
            return False

    def generate_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        story_id: str = "system",
        agent_id: str = "local.qwen",
        agent_name: str = "Qwen 2.5 3B (Ollama)",
        note: str = "",
    ) -> Dict[str, Any]:
        if not self.settings.local_llm_enabled:
            raise RuntimeError("Local LLM disabled by configuration.")

        t0 = time.monotonic()
        use_cpu = self.should_use_cpu()
        options: Dict[str, Any] = {
            "num_ctx": self.settings.local_llm_num_ctx,
            "temperature": 0.1,
        }
        if use_cpu:
            options["num_gpu"] = 0

        payload = {
            "model": self.settings.local_llm_model,
            "system": system_prompt,
            "prompt": user_prompt,
            "format": "json",
            "stream": False,
            "keep_alive": "5m",
            "options": options,
        }

        try:
            resp = httpx.post(
                f"{self.settings.ollama_base_url}/api/generate",
                json=payload,
                timeout=self.settings.local_llm_timeout_seconds,
            )
            resp.raise_for_status()
            body = resp.json()
            raw_text = str(body.get("response", "")).strip()
            parsed = json.loads(raw_text)
            if not isinstance(parsed, dict):
                raise ValueError("Ollama JSON response was not an object.")

            duration_ms = int((time.monotonic() - t0) * 1000)
            in_tok = int(body.get("prompt_eval_count") or max(1, len(system_prompt + user_prompt) // 4))
            out_tok = int(body.get("eval_count") or max(1, len(raw_text) // 4))

            self.storage.record_agent_log(
                AgentLogRecord(
                    id=uuid.uuid4().hex[:8],
                    agentId=agent_id,
                    agentName=agent_name,
                    storyId=story_id,
                    model=self.settings.local_llm_model,
                    provider="local_ollama",
                    durationMs=duration_ms,
                    inputTokens=in_tok,
                    outputTokens=out_tok,
                    estimatedCostUsd=0.0,
                    status="ok",
                    note=f"[{'CPU' if use_cpu else 'GPU'}] {note}".strip(),
                    executedAt=utc_now_iso(),
                )
            )
            return parsed
        except Exception as exc:
            duration_ms = int((time.monotonic() - t0) * 1000)
            self.storage.record_agent_log(
                AgentLogRecord(
                    id=uuid.uuid4().hex[:8],
                    agentId=agent_id,
                    agentName=agent_name,
                    storyId=story_id,
                    model=self.settings.local_llm_model,
                    provider="local_ollama",
                    durationMs=duration_ms,
                    status="error",
                    note=note,
                    errorMessage=str(exc)[:220],
                    executedAt=utc_now_iso(),
                )
            )
            raise
