"""End-to-end hybrid newsroom pipeline orchestrator with checkpoints & scheduler."""

from __future__ import annotations

import asyncio
import uuid
from typing import Any, Dict, List

from .config import Settings, get_settings
from .deduplication_service import DeduplicationService
from .gemini_editorial_service import GeminiEditorialService
from .importance_ranker import rank_clusters
from .local_llm_service import LocalLlmService
from .model_router import ModelRouter
from .news_classifier import NewsClassifier
from .news_collector import NewsCollector
from .publishing_service import PublishingService, generate_seo_metadata
from .sentiment_service import SentimentService
from .storage import NewsroomStorage, utc_now_iso


class HybridNewsroomPipeline:
    """
    Workflow:
      RSS collection -> preprocessing -> exact dedupe -> MiniLM clustering
      -> Qwen classification -> FinBERT sentiment -> importance ranking
      -> Gemini (or fallback) research & article generation -> originality audit
      -> human editorial review queue -> publishing.
    """

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self.storage = NewsroomStorage(self.settings)
        self.collector = NewsCollector(self.storage, self.settings)
        self.dedupe = DeduplicationService(self.settings)
        self.sentiment = SentimentService(self.settings)
        self.local_llm = LocalLlmService(self.storage, self.settings)
        self.classifier = NewsClassifier(self.local_llm)
        self.gemini = GeminiEditorialService(self.storage, self.settings)
        self.router = ModelRouter(self.local_llm, self.gemini, self.settings)
        self.publisher = PublishingService(self.storage)

    def enrich_and_rank(self, max_qwen_classify: int = 12) -> Dict[str, Any]:
        articles = self.storage.db["articles"]
        unique_articles, exact_removed = self.dedupe.remove_exact_duplicates(articles)

        # Sentiment (FinBERT CPU batch) for items missing sentiment
        missing_sent = [a for a in unique_articles if not a.get("sentiment")][:40]
        if missing_sent:
            texts = [f"{a.get('title', '')}. {a.get('summary', '')}" for a in missing_sent]
            results = self.sentiment.analyze_batch(texts)
            for art, res in zip(missing_sent, results):
                art["sentiment"] = res.model_dump()

        # Qwen 2.5 3B (or rule fallback) classification for newest unclassified items
        missing_cls = [a for a in unique_articles if not a.get("classifiedBy")][:max_qwen_classify]
        for art in missing_cls:
            cls = self.classifier.classify(art, use_local_llm=self.local_llm.is_available())
            art["category"] = cls.category
            art["entities"] = cls.entities
            art["shortSummary"] = cls.short_summary
            art["classifiedBy"] = cls.model

        brief_map = {
            str(s.get("clusterId")): str(s.get("id"))
            for s in self.storage.db["stories"]
            if s.get("clusterId")
        }
        clusters = self.dedupe.cluster_articles(unique_articles, brief_map)
        by_id = {str(a.get("id")): a for a in unique_articles}
        ranked = rank_clusters(clusters, by_id, min_score_for_gemini=self.settings.min_importance_for_gemini)
        self.storage.db["articles"] = unique_articles
        self.storage.save_clusters(ranked)

        return {
            "totalArticles": len(unique_articles),
            "exactDuplicatesRemoved": exact_removed,
            "clusters": len(ranked),
            "eligibleForGemini": sum(1 for c in ranked if c.get("eligibleForGemini")),
        }

    def produce_story_from_cluster(self, cluster: Dict[str, Any]) -> Dict[str, Any]:
        job_id = f"job-{cluster.get('id', uuid.uuid4().hex[:8])}"
        articles_by_id = {str(a.get("id")): a for a in self.storage.db["articles"]}
        sources = [articles_by_id[aid] for aid in cluster.get("articleIds", [])[:8] if aid in articles_by_id]
        now = utc_now_iso()

        story: Dict[str, Any] = {
            "id": uuid.uuid4().hex[:12],
            "clusterId": cluster.get("id"),
            "topicTitle": str(cluster.get("leadTitle") or "Untitled Story"),
            "niche": cluster.get("niche", "Finance"),
            "region": cluster.get("region", "Global"),
            "category": cluster.get("category", "Other"),
            "status": "researching",
            "revisionCount": 0,
            "maxRevisions": self.settings.max_auto_revisions,
            "newsworthinessScore": int(cluster.get("newsworthinessScore") or 70),
            "customAngle": "",
            "sourceArticleIds": [str(s.get("id")) for s in sources],
            "sourceSnapshots": sources,
            "humanNotes": "",
            "scheduledFor": None,
            "publishedAt": None,
            "retractedReason": None,
            "events": [
                {
                    "id": uuid.uuid4().hex[:8],
                    "type": "created",
                    "actor": "system",
                    "summary": f"Hybrid pipeline started with {len(sources)} source(s)",
                    "note": "",
                    "timestamp": now,
                }
            ],
            "createdAt": now,
            "updatedAt": now,
        }
        self.storage.save_story(story)

        # Resume-friendly checkpoints
        cp = self.storage.get_checkpoint(job_id)
        if cp and cp.get("stage") == "research_done":
            research = dict(cp["payload"]["research"])
            res_provider = cp["payload"].get("provider", "deterministic")
            res_fallback = bool(cp["payload"].get("fallback", False))
        else:
            research, res_provider, res_fallback = self.router.run_research(story)
            self.storage.set_checkpoint(
                job_id,
                "research_done",
                {"research": research, "provider": res_provider, "fallback": res_fallback},
            )

        story["research"] = research
        story["status"] = "drafting"
        story["updatedAt"] = utc_now_iso()
        self.storage.save_story(story)

        article, draft_provider, draft_fallback = self.router.run_draft(story, research)
        story["article"] = article
        story["seo"] = generate_seo_metadata(story)
        overlap_warnings = self.publisher.audit_originality(story)
        story["factCheck"] = {
            "overallAssessment": "flag" if overlap_warnings else "caution",
            "summary": (
                f"Deterministic originality audit found {len(overlap_warnings)} overlap warning(s)."
                if overlap_warnings
                else "No verbatim overlap detected; ready for human editorial review."
            ),
            "supportedCount": len(sources),
            "unverifiedCount": 0,
            "claims": [],
            "correctionsRecommended": overlap_warnings,
            "overlapWarnings": overlap_warnings,
        }
        # Always stop at mandatory human approval gate.
        story["status"] = "human_review"
        story["updatedAt"] = utc_now_iso()
        story["events"].insert(
            0,
            {
                "id": uuid.uuid4().hex[:8],
                "type": "status_change",
                "actor": "agent",
                "summary": (
                    f"Queued for human review (research={res_provider}, draft={draft_provider}"
                    f"{', fallback' if (res_fallback or draft_fallback) else ''})"
                ),
                "note": f"{len(overlap_warnings)} overlap warning(s)",
                "timestamp": utc_now_iso(),
            },
        )
        self.storage.clear_checkpoint(job_id)
        return self.storage.save_story(story)

    async def run_collection_cycle(self, trigger: str = "scheduled", force: bool = False) -> Dict[str, Any]:
        fetch_log = await self.collector.fetch_all(trigger=trigger, force=force)  # type: ignore[arg-type]
        summary = self.enrich_and_rank()
        return {"fetch": fetch_log.model_dump(), **summary}


def main() -> None:
    """CLI entrypoint to run one collection + enrichment cycle."""
    pipeline = HybridNewsroomPipeline()
    warnings = pipeline.settings.validate_for_production()
    for w in warnings:
        print(f"[CONFIG WARNING] {w}")
    result = asyncio.run(pipeline.run_collection_cycle(trigger="manual"))
    print(result)


if __name__ == "__main__":
    main()
