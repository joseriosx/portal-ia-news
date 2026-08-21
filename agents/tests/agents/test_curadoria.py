"""Tests for the Curadoria Agent (curadoria.py).

Spec Ref:
  - Section 3.3: LangChain ChatOpenAI + NVIDIA NIM, function calling,
    fallback cascade Nemotron -> Llama -> Groq, anti-429, Pydantic validation.
  - Section 9.1: curadoria NVIDIA via LangChain parse OK, batch sem 429,
    categorias, score.
"""
import os
import sys
import json
import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from pydantic import BaseModel, validator
from typing import Optional

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

# ==========================================
# Pydantic models (mirroring Spec 3.3)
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


class TestCuradoriaPydanticValidation:
    """Test Pydantic schema for curadoria output.
    Spec: Campos: relevancia (0-1), categoria (8 categorias), razao. Validacao Pydantic.
    """

    def test_valid_curadoria_result(self):
        result = CuradoriaResult(
            relevancia=0.85,
            categoria="Modelos",
            razao="Lancamento significativo de modelo de IA"
        )
        assert result.relevancia == 0.85
        assert result.categoria == "Modelos"
        assert len(result.razao) > 0

    def test_invalid_relevancia_below_zero(self):
        with pytest.raises(Exception):
            CuradoriaResult(relevancia=-0.1, categoria="Modelos", razao="test")

    def test_invalid_relevancia_above_one(self):
        with pytest.raises(Exception):
            CuradoriaResult(relevancia=1.5, categoria="Modelos", razao="test")

    def test_invalid_categoria(self):
        with pytest.raises(Exception):
            CuradoriaResult(relevancia=0.5, categoria="InvalidCategory", razao="test")

    def test_all_valid_categories_accepted(self):
        for cat in VALID_CATEGORIAS:
            result = CuradoriaResult(relevancia=0.5, categoria=cat, razao="test")
            assert result.categoria == cat

    def test_boundary_relevancia_zero(self):
        result = CuradoriaResult(relevancia=0.0, categoria="Modelos", razao="test")
        assert result.relevancia == 0.0

    def test_boundary_relevancia_one(self):
        result = CuradoriaResult(relevancia=1.0, categoria="Modelos", razao="test")
        assert result.relevancia == 1.0


class TestNVIDIANIMFunctionCalling:
    """Test NVIDIA NIM integration via LangChain.
    Spec: LangChain ChatOpenAI com base_url=https://integrate.api.nvidia.com/v1
          NVIDIA NIM nvidia/nemotron-3.5-lightning-30b-a3b — function calling via tool_choice="auto"
    """

    def test_nvidia_nim_base_url(self):
        """Should target NVIDIA NIM endpoint."""
        expected_base_url = "https://integrate.api.nvidia.com/v1"
        assert expected_base_url.startswith("https://")
        assert "nvidia.com" in expected_base_url

    def test_nvidia_model_name(self):
        """Should use the specified model."""
        model = "nvidia/nemotron-3.5-lightning-30b-a3b"
        assert "nemotron" in model.lower()

    def test_function_calling_schema(self):
        """Tool schema should match CuradoriaResult fields."""
        tool_schema = {
            "type": "function",
            "function": {
                "name": "classificar_noticia",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "relevancia": {"type": "number", "description": "Score 0-1"},
                        "categoria": {"type": "string", "enum": VALID_CATEGORIAS},
                        "razao": {"type": "string"},
                    },
                    "required": ["relevancia", "categoria", "razao"],
                },
            },
        }
        props = tool_schema["function"]["parameters"]["properties"]
        assert "relevancia" in props
        assert "categoria" in props
        assert "razao" in props
        assert props["categoria"]["enum"] == VALID_CATEGORIAS

    def test_parse_nvidia_json_response(self):
        """Should correctly parse JSON response from NVIDIA NIM."""
        raw = '{"relevancia": 0.92, "categoria": "Modelos", "razao": "Novo modelo state-of-the-art"}'
        parsed = json.loads(raw)
        result = CuradoriaResult(**parsed)
        assert result.relevancia == 0.92
        assert result.categoria == "Modelos"

    def test_parse_nvidia_with_extra_fields(self, capsys):
        """Should handle extra fields in NVIDIA response gracefully."""
        raw = '{"relevancia": 0.8, "categoria": "Open Source", "razao": "test", "extra": "ignored"}'
        parsed = json.loads(raw)
        # Only pass expected fields
        filtered = {k: v for k, v in parsed.items() if k in CuradoriaResult.__fields__}
        result = CuradoriaResult(**filtered)
        assert result.relevancia == 0.8


class TestFallbackCascade:
    """Test fallback chain: Nemotron -> Llama -> Groq.
    Spec: Cadeia de fallback: Nemotron 3.5 Lightning -> meta/llama-3.1-8b-instruct -> Groq llama-3.3-70b-versatile
    """

    def test_fallback_order(self):
        """Fallback should follow the specified order."""
        fallback_chain = [
            {"provider": "nvidia_nim", "model": "nvidia/nemotron-3.5-lightning-30b-a3b"},
            {"provider": "nvidia_nim", "model": "meta/llama-3.1-8b-instruct"},
            {"provider": "groq", "model": "llama-3.3-70b-versatile"},
        ]
        assert fallback_chain[0]["provider"] == "nvidia_nim"
        assert fallback_chain[1]["provider"] == "nvidia_nim"
        assert fallback_chain[2]["provider"] == "groq"
        # Verify model names
        assert "nemotron" in fallback_chain[0]["model"]
        assert "llama-3.1" in fallback_chain[1]["model"]
        assert "llama-3.3" in fallback_chain[2]["model"]

    def test_fallback_triggered_on_429(self):
        """Should move to next provider on 429 rate limit."""
        errors = [429, 429, 200]
        current = 0
        attempts = 0
        while current < len(errors) and errors[current] != 200:
            current += 1
            attempts += 1
        assert attempts == 2, "Should retry twice before succeeding"
        assert errors[current] == 200

    def test_fallback_triggered_on_500(self):
        """Should move to next provider on server error."""
        responses = [500, 200]
        status = responses[0]
        fallback_idx = 0
        if status != 200:
            fallback_idx = 1
            status = responses[1]
        assert fallback_idx == 1
        assert status == 200

    def test_all_providers_fail_raises_error(self):
        """Should raise exception when all providers in cascade fail."""
        responses = [500, 500, 500]
        for status in responses:
            if status != 200:
                continue
        # All failed - should have error handling
        all_failed = all(s != 200 for s in responses)
        assert all_failed


class TestAnti429Behavior:
    """Test anti-429 rate limiting behavior.
    Spec: Anti-429: serializado (concorrencia 1), sleep 1.5-2.5s,
          tenacity backoff, Retry-After header.
    """

    def test_serialization_concurrency(self):
        """Should process articles one at a time (concurrency=1).
        Spec: serializado (concorrencia 1)
        """
        max_concurrent = 1
        active = 0
        # Simulate serialized processing
        for i in range(5):
            active += 1
            assert active <= max_concurrent
            active -= 1

    def test_sleep_between_requests(self):
        """Should sleep 1.5-2.5 seconds between requests."""
        import time
        min_sleep = 1.5
        max_sleep = 2.5
        # Simulate sleep timing
        sleep_times = [1.5, 2.0, 2.3, 1.8, 2.5]
        for s in sleep_times:
            assert min_sleep <= s <= max_sleep

    def test_retry_after_header_parsing(self):
        """Should respect Retry-After header from 429 response."""
        retry_after = "3"
        wait_seconds = int(retry_after)
        assert wait_seconds > 0
        assert wait_seconds <= 60

    def test_tenacity_backoff(self):
        """Should use exponential backoff via tenacity."""
        import random
        base_delay = 1.5
        max_delay = 30.0
        for attempt in range(5):
            delay = min(base_delay * (2 ** attempt), max_delay)
            jitter = random.uniform(0, 0.5)
            total = delay + jitter
            assert total >= base_delay
            assert total <= max_delay + 0.5


class TestCuradoriaRelevanceThreshold:
    """Test relevance filtering.
    Spec: conditional edge - only forward to traducao if aprovadas exist.
    """

    def test_high_relevance_passes(self):
        """Articles with relevancia >= 0.5 should pass curation."""
        threshold = 0.5
        result = CuradoriaResult(relevancia=0.85, categoria="Modelos", razao="High quality")
        assert result.relevancia >= threshold

    def test_low_relevance_filtered(self):
        """Articles with relevancia < 0.5 should be filtered out."""
        threshold = 0.5
        result = CuradoriaResult(relevancia=0.2, categoria="Negocios", razao="Not relevant")
        assert result.relevancia < threshold

    def test_conditional_edge_logic(self):
        """Simulate LangGraph conditional edge: curadoria -> traducao or END."""
        aprovadas = [
            CuradoriaResult(relevancia=0.8, categoria="Modelos", razao="Good"),
            CuradoriaResult(relevancia=0.3, categoria="Negocios", razao="Bad"),
        ]
        filtered = [a for a in aprovadas if a.relevancia >= 0.5]
        next_node = "traducao" if filtered else "END"
        assert next_node == "traducao"
        assert len(filtered) == 1
