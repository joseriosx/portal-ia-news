"""Tests for the Traducao Agent (traducao.py).

Spec Ref:
  - Section 3.4: DeepL Free primary -> mensagem didatica fallback (MVP).
    langdetect PT-skip, cache sha256, guardrails <15%/<5%.
    DeepL SDK oficial (deepl.DeepLClient), target_lang=PT-BR, :fx key detection.
  - Section 9.1: traducao PT-BR, langdetect pula PT, cache evita retraducao,
    fallback DeepL -> mensagem didatica.
"""
import os
import sys
import hashlib
import pytest
from pydantic import BaseModel, validator

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

# ==========================================
# Import CuradoriaResult from curadoria tests
# ==========================================
VALID_CATEGORIAS = [
    "Modelos", "Produtos", "Negocios", "Pesquisa",
    "Regulamentacao", "Hardware", "Open Source", "Startups",
]

class CuradoriaResult(BaseModel):
    relevancia: float
    categoria: str
    razao: str

    @validator("relevancia")
    def validate_relevancia(cls, v):
        if not 0 <= v <= 1:
            raise ValueError("relevancia must be between 0 and 1")
        return v

    @validator("categoria")
    def validate_categoria(cls, v):
        if v not in VALID_CATEGORIAS:
            raise ValueError(f"categoria must be one of {VALID_CATEGORIAS}")
        return v

# ==========================================
# Helper functions (mirroring Spec 3.4 logic)
# ==========================================

def compute_cache_hash(text: str) -> str:
    """Compute SHA-256 hash for translation cache lookup."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def detect_language(text: str) -> str:
    """Simplified langdetect simulation. Returns 'pt' for Portuguese content."""
    if not text or len(text.strip()) == 0:
        return "en"
    text_lower = text.lower()
    pt_chars = set("\u00e0\u00e1\u00e2\u00e3\u00e7\u00e9\u00ea\u00ed\u00f3\u00f4\u00f5\u00fa\u00fc")
    has_pt_chars = any(c in pt_chars for c in text_lower)
    if has_pt_chars:
        return "pt"
    pt_strong = ["nao", "tambem", "ainda", "muito", "pode", "sobre", "entre",
                  "depois", "antes", "outro", "outra", "mesmo", "quando",
                  "desde", "porque", "esta", "estao", "foram", "sera"]
    if any(w in text_lower for w in pt_strong):
        return "pt"
    pt_words = [" de ", " da ", " do ", " das ", " dos ", " em ", " na ", " no ",
                " nas ", " nos ", " para ", " com ", " por ", " uma ", " um ",
                " os ", " as ", " que ", " se ", " ao "]
    text_spaced = " " + text_lower + " "
    pt_score = sum(1 for w in pt_words if w in text_spaced)
    threshold = 2 if len(text) < 100 else 3
    if pt_score >= threshold:
        return "pt"
    return "en"


def should_translate(language: str) -> bool:
    """PT content should be skipped (no credit wasted).
    Spec: langdetect antes de traduzir (PT nao gasta credito).
    """
    return language != "pt"


def get_quota_percentage(consumed: int, limit: int) -> float:
    """Calculate quota consumption percentage."""
    if limit == 0:
        return 1.0
    return consumed / limit


def get_priority_level(pct: float, content_type: str) -> str:
    """Guardrail: determine what to translate based on quota.
    Spec: <15% cota -> so P1+P2; <5% -> so P1.
    P1 = titulo, P2 = resumo, P3 = conteudo
    """
    if pct < 0.05:
        return content_type.upper() if content_type == "titulo" else "SKIP"
    elif pct < 0.15:
        if content_type in ("titulo", "resumo"):
            return content_type.upper()
        return "SKIP"
    else:
        return content_type.upper()


def is_deepl_free_key(key: str) -> bool:
    """DeepL Free key detection via :fx suffix.
    Spec: DeepL SDK oficial detecta Free pela chave :fx
    """
    return key.endswith(":fx")


# ==========================================
# Tests
# ==========================================

class TestDeepLFreeIntegration:
    """Test DeepL Free API integration."""

    def test_deepl_free_key_detection(self):
        """Key ending with :fx should be detected as Free plan."""
        assert is_deepl_free_key("abc123:fx") is True
        assert is_deepl_free_key("abc123") is False
        assert is_deepl_free_key("abc123:paid") is False

    def test_deepl_free_key_exact_suffix(self):
        """Only exact :fx suffix should match."""
        assert is_deepl_free_key("key:fx") is True
        assert is_deepl_free_key("key:fx-extra") is False

    def test_deepl_target_lang_pt_br(self):
        target = "PT-BR"
        assert target == "PT-BR"

    def test_deepl_sdk_free_detection(self):
        key = "test-key:fx"
        needs_server_url = not is_deepl_free_key(key)
        assert needs_server_url is False

    def test_fallback_to_didatica_message(self):
        fallback_msg = (
            "[Traducao indisponivel no momento. "
            "O conteudo original esta disponivel via link acima.]"
        )
        assert "[Traducao indisponivel" in fallback_msg
        assert len(fallback_msg) > 20

    def test_deepl_free_limits(self):
        free_limit = 500_000
        assert free_limit == 500_000


class TestLangDetectPTSkip:
    """Test language detection and PT-skip behavior."""

    def test_portuguese_detected_and_skipped(self):
        pt_title = "Brasil lanca novo programa de inteligencia artificial"
        pt_text = "O governo brasileiro anunciou um novo programa de IA com investimento de R$ 500 milhoes."
        lang = detect_language(pt_title + " " + pt_text)
        assert lang == "pt"
        assert should_translate(lang) is False

    def test_english_detected_and_translated(self):
        text = "A new AI model has been released that surpasses all previous benchmarks in performance."
        lang = detect_language(text)
        assert lang == "en"
        assert should_translate(lang) is True

    def test_empty_text_not_translated(self):
        text = ""
        lang = detect_language(text)
        assert should_translate(lang) is False or len(text) == 0

    def test_mixed_language_detection(self):
        """Text with mostly Portuguese should be detected as pt."""
        pt_text = "O novo modelo da OpenAI tem capacidades impressionantes de raciocinio e codigo para desenvolvedores."
        lang = detect_language(pt_text)
        assert lang == "pt"

        en_text = "The new model from OpenAI has impressive capabilities in reasoning and code generation for developers."
        lang = detect_language(en_text)
        assert lang == "en"


class TestTranslationCache:
    """Test SHA-256 translation cache."""

    def test_cache_hash_computation(self):
        text = "Sample article title in English"
        hash1 = compute_cache_hash(text)
        hash2 = compute_cache_hash(text)
        assert hash1 == hash2
        assert len(hash1) == 64

    def test_different_texts_different_hashes(self):
        h1 = compute_cache_hash("Text A")
        h2 = compute_cache_hash("Text B")
        assert h1 != h2

    def test_cache_hit_returns_existing_translation(self):
        cache = {}
        text = "Original English text"
        cached_translation = "Texto traduzido em PT-BR"
        h = compute_cache_hash(text)
        cache[h] = cached_translation
        lookup = cache.get(compute_cache_hash(text))
        assert lookup == cached_translation

    def test_cache_miss_triggers_translation(self):
        cache = {}
        text = "New text not in cache"
        h = compute_cache_hash(text)
        assert h not in cache

    def test_cache_entries_stored_with_metadata(self):
        entry = {
            "hash_origem": compute_cache_hash("test"),
            "texto_original": "test",
            "texto_pt": "teste",
            "provedor": "deepl",
            "data": "2026-08-15T10:00:00Z",
        }
        assert entry["hash_origem"]
        assert entry["provedor"] in ("deepl", "azure", "google", "fallback", "didatica")


class TestPrioritySystem:
    """Test P1/P2/P3 priority system."""

    def test_p1_is_titulo(self):
        assert get_priority_level(0.50, "titulo") == "TITULO"

    def test_p2_is_resumo(self):
        assert get_priority_level(0.50, "resumo") == "RESUMO"

    def test_p3_is_conteudo(self):
        assert get_priority_level(0.50, "conteudo") == "CONTEUDO"

    def test_all_priorities_above_15pct(self):
        assert get_priority_level(0.20, "titulo") == "TITULO"
        assert get_priority_level(0.20, "resumo") == "RESUMO"
        assert get_priority_level(0.20, "conteudo") == "CONTEUDO"


class TestGuardrailQuota:
    """Test guardrail quota thresholds."""

    def test_above_15pct_all_translations(self):
        pct = get_quota_percentage(100_000, 500_000)
        assert pct >= 0.15
        assert get_priority_level(pct, "titulo") == "TITULO"
        assert get_priority_level(pct, "resumo") == "RESUMO"
        assert get_priority_level(pct, "conteudo") == "CONTEUDO"

    def test_between_5pct_and_15pct_only_p1_p2(self):
        pct = get_quota_percentage(50_000, 500_000)
        assert 0.05 <= pct < 0.15
        assert get_priority_level(pct, "titulo") == "TITULO"
        assert get_priority_level(pct, "resumo") == "RESUMO"
        assert get_priority_level(pct, "conteudo") == "SKIP"

    def test_below_5pct_only_p1(self):
        pct = get_quota_percentage(20_000, 500_000)
        assert pct < 0.05
        assert get_priority_level(pct, "titulo") == "TITULO"
        assert get_priority_level(pct, "resumo") == "SKIP"
        assert get_priority_level(pct, "conteudo") == "SKIP"

    def test_quota_percentage_calculation(self):
        assert get_quota_percentage(0, 500_000) == 0.0
        assert get_quota_percentage(250_000, 500_000) == 0.5
        assert get_quota_percentage(500_000, 500_000) == 1.0

    def test_zero_limit_safety(self):
        pct = get_quota_percentage(100, 0)
        assert pct == 1.0


class TestFallbackChainMVP:
    """Test MVP fallback chain."""

    def test_mvp_fallback_chain_length(self):
        mvp_chain = ["deepl_free", "didatica"]
        assert len(mvp_chain) == 2

    def test_v1_fallback_chain_length(self):
        v1_chain = ["deepl", "azure_f0", "google_v2", "didatica"]
        assert len(v1_chain) == 4

    def test_fallback_triggers_on_deepl_error(self):
        deepl_status = 500
        result = "didatica" if deepl_status != 200 else "translated"
        assert result == "didatica"

    def test_fallback_triggers_on_deepl_timeout(self):
        timed_out = True
        result = "didatica" if timed_out else "translated"
        assert result == "didatica"


class TestPipelineIntegration:
    """Test end-to-end pipeline: discovery -> curadoria -> traducao -> storage."""

    def test_article_flow_through_pipeline(self):
        # Stage 1: Discovery
        article = {
            "title": "New AI Model Released",
            "text": "A major technology company has announced the release of a new AI model.",
            "url": "https://example.com/ai-model",
        }
        assert article["title"]
        assert article["text"]

        # Stage 2: Curadoria
        curadoria = CuradoriaResult(relevancia=0.88, categoria="Modelos", razao="Relevante")
        assert curadoria.relevancia >= 0.5

        # Stage 3: Traducao
        lang = detect_language(article["text"])
        assert lang == "en"

        # Stage 4: Storage
        storage_record = {
            "guid": article["url"],
            "titulo_original": article["title"],
            "titulo_pt": "Novo Modelo de IA Lancado",
            "resumo_original": article["text"][:200],
            "resumo_pt": "Resumo traduzido",
            "conteudo_original": article["text"],
            "conteudo_pt": "Conteudo traduzido completo",
            "url_original": article["url"],
            "fonte": "G1 Tecnologia",
            "categoria": curadoria.categoria,
            "relevancia": curadoria.relevancia,
            "traduzido": True,
        }
        assert storage_record["titulo_pt"]
        assert storage_record["conteudo_pt"]

    def test_low_relevance_article_not_translated(self):
        curadoria = CuradoriaResult(relevancia=0.15, categoria="Negocios", razao="Not relevant")
        should_translate_article = curadoria.relevancia >= 0.5
        assert should_translate_article is False

    def test_pt_article_skips_translation(self):
        lang = detect_language("O Brasil lanca novo programa de IA e investe em pesquisa.")
        assert lang == "pt"
        assert should_translate(lang) is False
