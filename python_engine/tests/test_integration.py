"""Integration test for the end-to-end hybrid pipeline with Gemini quota exhaustion fallback."""

from __future__ import annotations

import tempfile
from pathlib import Path

from python_engine.config import Settings
from python_engine.pipeline import HybridNewsroomPipeline


def test_end_to_end_pipeline_offline_and_human_gate():
    with tempfile.TemporaryDirectory() as tmp:
        settings = Settings(
            profile="local_win",
            db_file=Path(tmp) / "newsroom.json",
            data_dir=Path(tmp),
            local_llm_enabled=False,
            enable_embeddings=False,
            enable_finbert=False,
            gemini_api_key="",
            gemini_allow_local_fallback=True,
            min_importance_for_gemini=70,
        )
        pipe = HybridNewsroomPipeline(settings)
        pipe.storage.add_articles(
            [
                {
                    "id": "int-1",
                    "title": "SEBI issues new compliance circular for clearing corporations",
                    "url": "https://www.sebi.gov.in/test-1",
                    "canonicalUrl": "https://www.sebi.gov.in/test-1",
                    "source": "SEBI — Regulatory Feed",
                    "feedId": "sebi-rss",
                    "niche": "Finance",
                    "region": "India",
                    "category": "Policy & Regulation",
                    "authorityScore": 95,
                    "publishedAt": "2026-12-27T08:00:00Z",
                    "fetchedAt": "2026-12-27T08:00:00Z",
                    "summary": "Regulator updates deployment guidelines for surplus funds.",
                    "snapshotHash": "snap-int-1",
                    "entities": ["SEBI"],
                    "clusterId": "",
                }
            ]
        )

        stats = pipe.enrich_and_rank(max_qwen_classify=5)
        assert stats["totalArticles"] == 1
        assert stats["clusters"] == 1

        cluster = pipe.storage.db["clusters"][0]
        story = pipe.produce_story_from_cluster(cluster)
        # Must always stop at mandatory human_review gate even during fallback.
        assert story["status"] == "human_review"
        assert story["seo"]["slug"]
        assert story["article"]["headline"]
        assert pipe.storage.get_checkpoint(f"job-{cluster['id']}") is None

        # Approve -> Publish transitions persist cleanly
        approved = pipe.publisher.transition_status(story["id"], "approved", "Editor OK")
        assert approved["status"] == "approved"
        published = pipe.publisher.transition_status(story["id"], "published", "Live")
        assert published["status"] == "published"
        assert published["publishedAt"] is not None
