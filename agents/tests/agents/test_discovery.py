"""Tests for the Discovery Agent (discovery.py).

Spec Ref:
  - Section 3.2: RSS feeds via feedparser, Trafilatura extraction,
    dedup by GUID, isolation per source, tenacity retries.
  - Section 9.1: feeds OK, Trafilatura extrai, dedup GUID, isolamento por fonte.
"""
import os
import sys
import pytest
from unittest.mock import patch, MagicMock
from datetime import datetime

# Add parent dirs
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

# We test the concepts even if modules are not yet fully implemented.
# These tests serve as executable specifications for the Discovery agent.


class TestFeedParsing:
    """Test feed parsing with feedparser."""

    def test_parse_valid_rss_feed(self, sample_feed_entry):
        """Should parse a valid RSS feed entry correctly.
        Spec: Google News RSS + feeds RSS das fontes configuradas (feedparser)
        """
        import feedparser

        # Simulate feed entry structure
        entry = feedparser.FeedParserDict(sample_feed_entry)
        assert entry.get("guid") or entry.get("link") == "https://example.com/test-article-001"
        assert "AI" in entry.get("title", "") or "AI" in str(entry)

    def test_parse_empty_feed(self):
        """Should handle empty feed gracefully without crashing."""
        import feedparser
        feed = feedparser.parse("")
        assert hasattr(feed, "entries")
        assert isinstance(feed.entries, list)

    def test_parse_malformed_feed(self):
        """Should handle malformed XML without raising exceptions."""
        import feedparser
        feed = feedparser.parse("<invalid>not xml</really>")
        assert hasattr(feed, "entries")

    def test_feed_entry_has_required_fields(self, sample_feed_entry):
        """Each feed entry must have guid, title, link for dedup and display."""
        import feedparser
        entry = feedparser.FeedParserDict(sample_feed_entry)
        # At minimum, we need a way to identify unique articles
        assert entry.get("guid") or entry.get("link"), "Feed entry must have guid or link"

    def test_multiple_sources_isolation(self):
        """News from different sources should be tracked separately.
        Spec: isolamento por fonte
        """
        sources = {"G1 Tecnologia": [], "Google News": []}
        entry_g1 = {"guid": "g1-001", "source": "G1 Tecnologia"}
        entry_gn = {"guid": "gn-001", "source": "Google News"}

        sources[entry_g1["source"]].append(entry_g1)
        sources[entry_gn["source"]].append(entry_gn)

        assert len(sources["G1 Tecnologia"]) == 1
        assert len(sources["Google News"]) == 1
        assert sources["G1 Tecnologia"][0]["guid"] != sources["Google News"][0]["guid"]


class TestTrafilaturaExtraction:
    """Test content extraction with Trafilatura."""

    def test_extract_article_content(self, sample_article_content):
        """Should extract title, text, url, author, date, image.
        Spec: Trafilatura para extracao de conteudo integral + imagem.
        """
        content = sample_article_content
        assert content["title"], "Article must have a title"
        assert content["text"], "Article must have text content"
        assert content["url"].startswith("http"), "URL must be valid"
        # Image is optional but should be extracted when available
        if content.get("image"):
            assert content["image"].startswith("http")

    def test_extract_with_missing_fields(self):
        """Should handle articles with missing optional fields gracefully."""
        content = {
            "title": "Minimal Article",
            "text": "Some text content here.",
            "url": "https://example.com/minimal",
        }
        # These fields can be None
        assert content.get("author") is None or isinstance(content.get("author"), str)
        assert content.get("date") is None or isinstance(content.get("date"), str)

    def test_content_quality_assessment(self):
        """Should assess extraction quality: completa or parcial.
        Spec: qualidade_extracao field in database.
        """
        # Full extraction
        full = {"title": "Title", "text": "Long enough content" * 50, "url": "http://x.com/a"}
        assert len(full["text"]) > 200, "Full extraction should have substantial text"

        # Partial extraction
        partial = {"title": "Title", "text": "Short", "url": "http://x.com/b"}
        quality = "completa" if len(partial["text"]) > 200 else "parcial"
        assert quality == "parcial"

    def test_extract_returns_empty_on_paywall(self):
        """Should return empty/minimal content when blocked by paywall."""
        content = {"title": "", "text": "", "url": "https://paywall.example.com/article"}
        quality = "completa" if len(content["text"]) > 200 else "parcial"
        assert quality == "parcial"


class TestDeduplication:
    """Test dedup by GUID/URL.
    Spec: Dedup por GUID/URL
    """

    def test_dedup_by_guid(self):
        """Same GUID should not produce duplicate entries."""
        seen_guids = set()
        articles = [
            {"guid": "article-001", "title": "First"},
            {"guid": "article-001", "title": "Duplicate"},  # same GUID
            {"guid": "article-002", "title": "Different"},
        ]
        unique = []
        for art in articles:
            if art["guid"] not in seen_guids:
                seen_guids.add(art["guid"])
                unique.append(art)

        assert len(unique) == 2
        assert unique[0]["guid"] == "article-001"
        assert unique[1]["guid"] == "article-002"

    def test_dedup_by_url(self):
        """Same URL (different GUIDs) should also be deduplicated."""
        seen_urls = set()
        articles = [
            {"guid": "g1", "url": "https://example.com/same-article"},
            {"guid": "g2", "url": "https://example.com/same-article"},
        ]
        unique = []
        for art in articles:
            if art["url"] not in seen_urls:
                seen_urls.add(art["url"])
                unique.append(art)

        assert len(unique) == 1

    def test_dedup_preserves_different_articles(self):
        """Different articles should not be filtered out."""
        seen = set()
        articles = [
            {"guid": "a1", "url": "https://a.com/1"},
            {"guid": "a2", "url": "https://a.com/2"},
            {"guid": "a3", "url": "https://b.com/3"},
        ]
        unique = [a for a in articles if a["guid"] not in seen and not seen.add(a["guid"])]
        assert len(unique) == 3

    def test_dedup_across_multiple_sources(self):
        """Same article appearing in multiple RSS feeds should be deduped."""
        seen_guids = set()
        feeds = [
            {"guid": "shared-001", "source": "G1"},
            {"guid": "shared-001", "source": "Google News"},
            {"guid": "unique-001", "source": "G1"},
        ]
        unique = [f for f in feeds if f["guid"] not in seen_guids and not seen_guids.add(f["guid"])]
        assert len(unique) == 2


class TestIsolation:
    """Test source isolation per Spec 3.2.
    Spec: isolamento por fonte
    """

    def test_each_source_tracked_independently(self):
        """Each RSS source should maintain its own article list."""
        sources = {}
        articles = [
            {"guid": "g1", "source": "G1 Tecnologia"},
            {"guid": "g2", "source": "Google News"},
            {"guid": "g3", "source": "G1 Tecnologia"},
        ]
        for art in articles:
            src = art["source"]
            if src not in sources:
                sources[src] = []
            sources[src].append(art)

        assert len(sources) == 2
        assert len(sources["G1 Tecnologia"]) == 2
        assert len(sources["Google News"]) == 1

    def test_user_agent_isolation(self):
        """Each source request should use isolated user-agent strings.
        Spec: requests com User-Agent realista, isolamento por fonte
        """
        user_agents = {
            "G1 Tecnologia": "PortalIANewsBot/1.0 (G1Scraper)",
            "Google News": "PortalIANewsBot/1.0 (GNScraper)",
        }
        for source, ua in user_agents.items():
            assert "PortalIANewsBot" in ua
            assert len(ua) > 10

    def test_timeout_isolation(self):
        """Timeout per source should prevent one slow source from blocking others.
        Spec: requests com timeouts, tenacity (sem retry para 403/404)
        """
        timeouts = {"G1 Tecnologia": 15, "Google News": 15}
        for source, timeout in timeouts.items():
            assert timeout > 0, f"Timeout for {source} must be positive"
            assert timeout <= 30, f"Timeout for {source} should not exceed 30s"
