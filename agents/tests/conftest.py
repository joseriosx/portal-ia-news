"""Pytest configuration for agent tests."""
import os
import sys
import pytest

# Add project root to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

# Set test environment variables BEFORE any imports
os.environ["NVIDIA_API_KEY"] = "test-nvidia-key-not-real"
os.environ["DEEPL_AUTH_KEY"] = "test-deepl-key:fx"
os.environ["GROQ_API_KEY"] = "test-groq-key-not-real"
os.environ["ADMIN_SENHA"] = "testadmin123"
os.environ["MVP_LIMITE_NOTICIAS"] = "35"
os.environ["ENVIRONMENT"] = "test"


@pytest.fixture
def sample_feed_entry():
    """Minimal RSS feed entry for testing."""
    return {
        "guid": "https://example.com/test-article-001",
        "title": "Test: New AI Model Released",
        "link": "https://example.com/test-article-001",
        "published": "Wed, 15 Aug 2026 10:00:00 +0000",
        "source": "G1 Tecnologia",
    }


@pytest.fixture
def sample_article_content():
    """Simulated article content extracted by Trafilatura."""
    return {
        "title": "New AI Model Released by Tech Company",
        "text": "A major technology company has announced the release of a new AI model that surpasses previous benchmarks. The model, called GPT-X, demonstrates significant improvements in reasoning, code generation, and multilingual capabilities. Experts predict this will accelerate AI adoption across industries.",
        "url": "https://example.com/test-article-001",
        "author": "Tech Reporter",
        "date": "2026-08-15",
        "image": "https://example.com/test-article-001.jpg",
    }


@pytest.fixture
def sample_curadoria_result():
    """Expected curadoria agent output format."""
    return {
        "relevancia": 0.88,
        "categoria": "Modelos",
        "razao": "Artigo relevante sobre lancamento de modelo de IA com impacto significativo no mercado",
    }


@pytest.fixture
def sample_curadoria_low_relevance():
    """Low relevance curadoria result (should be filtered)."""
    return {
        "relevancia": 0.15,
        "categoria": "Negocios",
        "razao": "Noticia geral de mercado sem foco em IA",
    }


@pytest.fixture
def sample_pt_news():
    """Portuguese news (should be skipped by langdetect)."""
    return {
        "title": "Brasil lança novo programa de inteligencia artificial",
        "text": "O governo brasileiro anunciou um novo programa de IA com investimento de R$ 500 milhoes.",
    }


@pytest.fixture
def mock_deepl_response():
    """Mock DeepL API response."""
    return {
        "translations": [{"text": "Texto traduzido em portugues", "detected_source_language": "EN"}]
    }


@pytest.fixture
def mock_nvidia_response():
    """Mock NVIDIA NIM response for curadoria."""
    return '{"relevancia": 0.85, "categoria": "Modelos", "razao": "Lancamento significativo de modelo de IA"}'
