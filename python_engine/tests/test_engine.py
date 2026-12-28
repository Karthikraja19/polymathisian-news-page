"""Unit tests for POLYMATHISIAN's deterministic cleaners, ranking, dedupe, sentiment, and guardrails."""

from __future__ import annotations

import tempfile
from pathlib import Path

from python_engine.config import Settings
from python_engine.deduplication_service import DeduplicationService
from python_engine.importance_ranker import rank_clusters, score_article_importance
from python_engine.news_cleaner import (
    canonicalize_url,
    classify_category_rule_based,
    clean_html,
    compute_snapshot_hash,
    detect_verbatim_overlap,
    extract_entities_rule_based,
)
from python_engine.news_classifier import NewsClassifier
from python_engine.publishing_service import PublishingService, generate_seo_metadata
from python_engine.sentiment_service import _lexicon_sentiment
from python_engine.storage import NewsroomStorage


def test_url_canonicalization_strips_tracking_params():
    raw = "https://Example.com/news/rbi-policy/?utm_source=x&fbclid=123&id=42#top"
    assert canonicalize_url(raw) == "https://example.com/news/rbi-policy?id=42"


def test_clean_html_and_snapshot_hash_deterministic():
    cleaned = clean_html("<script>alert(1)</script><p>RBI &amp; SEBI update</p>")
    assert cleaned == "RBI & SEBI update"
    h1 = compute_snapshot_hash("Title", "Summary", "https://example.com/a")
    h2 = compute_snapshot_hash("Title", "Summary", "https://example.com/a")
    assert h1 == h2 and len(h1) == 20


def test_rule_classification_and_entity_extraction():
    assert classify_category_rule_based("RBI holds repo rate steady", "MPC decision") == "Monetary Policy"
    assert classify_category_rule_based("New order", "Compliance", feed_id="sebi-rss") == "Policy & Regulation"
    entities = extract_entities_rule_based("Nvidia and TSMC expand AI chip supply", "HDFC reacts")
    assert "Nvidia" in entities and "TSMC" in entities and "HDFC" in entities


def test_overlap_detector_flags_verbatim_and_exempts_quotes():
    sources = [("RBI", "The monetary policy committee voted unanimously to keep the policy repo rate unchanged.")]
    flagged = detect_verbatim_overlap(
        ["The monetary policy committee voted unanimously to keep the policy repo rate unchanged today."],
        "Headline",
        "Deck",
        sources,
        min_words=6,
    )
    assert len(flagged) >= 1

    quoted = detect_verbatim_overlap(
        ['The bank said it "voted unanimously to keep the policy repo rate unchanged" this week.'],
        "Headline",
        "Deck",
        sources,
        min_words=6,
    )
    assert quoted == []


def test_lexicon_sentiment_fallback():
    pos = _lexicon_sentiment("Equities rally to record highs on strong profit growth")
    neg = _lexicon_sentiment("Markets plunge after weak earnings and default warning")
    neu = _lexicon_sentiment("Committee published meeting schedule for next quarter")
    assert pos.label == "positive" and pos.fallback_used is True
    assert neg.label == "negative" and neg.fallback_used is True
    assert neu.label == "neutral"


def test_exact_dedupe_and_lexical_clustering():
    settings = Settings(enable_embeddings=False, enable_bge_retrieval=False)
    service = DeduplicationService(settings)
    items = [
        {
            "id": "a1",
            "title": "RBI holds benchmark repo rate steady amid inflation concerns",
            "canonicalUrl": "https://a.example/1",
            "snapshotHash": "h1",
            "niche": "Finance",
            "region": "India",
            "category": "Monetary Policy",
            "authorityScore": 98,
            "source": "RBI",
            "entities": ["RBI"],
            "publishedAt": "2026-12-27T08:00:00Z",
            "fetchedAt": "2026-12-27T08:00:00Z",
            "summary": "MPC left rates unchanged.",
        },
        {
            "id": "a1-dup",
            "title": "RBI holds benchmark repo rate steady amid inflation concerns",
            "canonicalUrl": "https://a.example/1",
            "snapshotHash": "h1",
            "niche": "Finance",
            "region": "India",
            "category": "Monetary Policy",
            "authorityScore": 98,
            "source": "RBI",
            "entities": ["RBI"],
            "publishedAt": "2026-12-27T08:00:00Z",
            "fetchedAt": "2026-12-27T08:00:00Z",
            "summary": "MPC left rates unchanged.",
        },
        {
            "id": "a2",
            "title": "RBI holds benchmark repo rate steady as inflation remains watched",
            "canonicalUrl": "https://b.example/2",
            "snapshotHash": "h2",
            "niche": "Finance",
            "region": "India",
            "category": "Monetary Policy",
            "authorityScore": 76,
            "source": "Market Wire",
            "entities": ["RBI"],
            "publishedAt": "2026-12-27T08:30:00Z",
            "fetchedAt": "2026-12-27T08:30:00Z",
            "summary": "Central bank kept policy steady.",
        },
    ]
    unique, removed = service.remove_exact_duplicates(items)
    assert removed == 1 and len(unique) == 2

    clusters = service.cluster_articles(unique)
    assert len(clusters) == 1
    assert clusters[0]["sourceCount"] == 2
    assert clusters[0]["leadArticleId"] == "a1"


def test_importance_ranking_and_production_localhost_warning():
    settings = Settings(profile="prod_hybrid", local_llm_enabled=True, ollama_base_url="http://127.0.0.1:11434")
    warnings = settings.validate_for_production()
    assert len(warnings) == 1

    art = {
        "id": "a1",
        "authorityScore": 98,
        "entities": ["RBI", "SEBI"],
        "category": "Monetary Policy",
        "sentiment": {"label": "negative", "confidence": 0.85},
    }
    score = score_article_importance(art, cluster_source_count=3)
    assert score >= 80
    ranked = rank_clusters([{"id": "c1", "articleIds": ["a1"], "sourceCount": 3}], {"a1": art}, min_score_for_gemini=75)
    assert ranked[0]["eligibleForGemini"] is True


def test_rule_classifier_and_deterministic_seo():
    classifier = NewsClassifier(local_llm=None)
    res = classifier.classify({"title": "OpenAI expands cloud GPU cluster", "summary": "New data center"}, use_local_llm=False)
    assert res.provider == "deterministic"
    assert res.category == "AI & Cloud"

    seo = generate_seo_metadata(
        {
            "topicTitle": "OpenAI Expands Cloud Infrastructure",
            "niche": "Technology",
            "region": "Global",
            "category": "AI & Cloud",
            "article": {"headline": "OpenAI Expands Cloud Infrastructure", "deck": "Major compute rollout."},
            "research": {"entities": ["OpenAI"]},
        }
    )
    assert seo["slug"] == "openai-expands-cloud-infrastructure"
    assert "OpenAI" in seo["keywords"]


def test_storage_cache_checkpoint_and_idempotent_transitions():
    with tempfile.TemporaryDirectory() as tmp:
        settings = Settings(db_file=Path(tmp) / "newsroom.json", data_dir=Path(tmp), gemini_max_requests_per_day=5)
        store = NewsroomStorage(settings)
        store.set_cache("k1", {"ok": True}, "gemini-helium", 100, 50)
        assert store.get_cache("k1") is not None

        store.set_checkpoint("job-1", "research_done", {"x": 1})
        assert store.get_checkpoint("job-1")["stage"] == "research_done"
        store.clear_checkpoint("job-1")
        assert store.get_checkpoint("job-1") is None

        story = {
            "id": "s1",
            "status": "human_review",
            "article": {"headline": "Test"},
            "humanNotes": "",
            "events": [],
        }
        store.save_story(story)
        pub = PublishingService(store)
        updated = pub.transition_status("s1", "approved", "Checked")
        assert updated["status"] == "approved"
        assert len(updated["events"]) == 1
        # Repeat identical transition must not duplicate audit events
        updated_again = pub.transition_status("s1", "approved", "Checked")
        assert len(updated_again["events"]) == 1
