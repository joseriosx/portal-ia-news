"""
Agente de Tradução — Portal de Notícias IA

Responsável por traduzir notícias de seus idiomas origens para português.
Usa DeepL Free (sem cartão) como primária, langdetect para detecção,
cache sha256 para evitar retradução, priorização P1 título, P2 resumo,
P3 conteúdo sob demanda, guardrails de cota e fallback didático.
"""

import os
import json
import hashlib
import time
import warnings
from typing import List, Dict, Any, Optional

# Chave da API DeepL (https://www.deepl.com/pt-br/translator)
DEEPL_API_KEY = os.environ.get("DEEPL_API_KEY")
if not DEEPL_API_KEY:
    warnings.warn("DEEPL_API_KEY not set in environment variable — traduções usarão fallback didático")

# Cache de tradução em memoria (dict). Em produção usar Redis ou arquivo.
_translation_cache: Dict[str, str] = {}

# Contador de requests por IP/dia (simulacao; nao ha IP aqui, usa processo)
_requests_today = 0
_MAX_REQUESTS_DIA = 50  # rate limit por IP: 50 requests/dia para conteudo sob demanda


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _detect_idioma(texto: str) -> str:
    """Detecta idioma usando langdetect; retorna codigo iso639-1 ('pt', 'en', etc)."""
    try:
        from langdetect import detect
        return detect(texto)
    except Exception:
        return "en"


def _limite_quota_atingido() -> bool:
    global _requests_today
    if _requests_today >= _MAX_REQUESTS_DIA:
        return True
    return False


def _increment_requests(n: int = 1) -> None:
    global _requests_today
    _requests_today += n
    # reset simulado ao novo "dia" (em produção usar data real)
    if _requests_today > _MAX_REQUESTS_DIA + 100:
        _requests_today = 0


def traduzir_deepl(texto: str, fonte: str = "auto") -> str:
    """
    Traduz usando DeepL API.
    Endpoint: https://api-free.deepl.com/v2/translate (Free) ou api.deepl.com/v2/translate (Pro)
    Parametros: auth_key (no corpo POST) ou Authorization: DeepL-Auth-Key no header
    """
    import requests
    if _limite_quota_atingido():
        # Fallback didatico: retorna texto original com prefixo
        return f"[COTA EXAURIDA - FALLBACK DIDÁTICO] {texto}"
    # Tenta usar SDK oficial se disponível
    try:
        from deepl import DeepLClient
        client = DeepLClient(auth_key=DEEPL_API_KEY)
        result = client.translate_text(texto, target_lang="PT-BR", source_lang=fonte or "auto")
        return result.text
    except ImportError:
        # Fallback para HTTP raw se SDK nao instalado
        pass
    url = "https://api-free.deepl.com/v2/translate"
    payload = {
        "auth_key": DEEPL_API_KEY,
        "text": texto,
        "target_lang": "PT",
    }
    if fonte and fonte != "auto":
        payload["source_lang"] = fonte
    try:
        resp = requests.post(url, data=payload, timeout=30)
        if resp.status_code == 429:
            # Rate limit atingido, marca cota exaurida
            _increment_requests()
            return f"[COTA EXAURIDA - DeepL rate limit] {texto}"
        resp.raise_for_status()
        data = resp.json()
        translated = data.get("translations", [{}])[0].get("text", "")
        _increment_requests()
        return translated
    except Exception as e:
        print(f"[Traducao] Erro DeepL: {e}")
        _increment_requests()
        return f"[ERRO DEEPL] {texto}"


def traduzir_com_guardrail(
    titulo: str,
    resumo: str,
    conteudo: str,
    prioridade: str = "P1_P2_P3",
) -> Dict[str, Any]:
    """
    Aplica guardrail de cota e priorizacao.
    Retorna dict com campos traduzidos conforme disponibilidade.
    """
    # Detecta idioma de cada parte (pular se ja for PT)
    def _ja_pt(texto: str) -> bool:
        if not texto:
            return True
        idioma = _detect_idioma(texto)
        return idioma.startswith("pt")

    # Priorizacao: P1 titulo, P2 resumo, P3 conteudo sob demanda
    resultado: Dict[str, Any] = {
        "titulo_traduzido": titulo,
        "resumo_traduzido": resumo,
        "conteudo_traduzido": conteudo,
    }

    # Guardrail: verificar resto de cota (usamos contador global simples)
    resto_cota = _MAX_REQUESTS_DIA - _requests_today
    percent_restante = (resto_cota / _MAX_REQUESTS_DIA) * 100 if _MAX_REQUESTS_DIA else 100

    # Aplicar guardrails
    if percent_restante < 5:
        # <5% -> apenas P1 titulo
        if not _ja_pt(titulo):
            resultado["titulo_traduzido"] = traduzir_deepl(titulo)
        else:
            resultado["titulo_traduzido"] = titulo
        resultado["resumo_traduzido"] = resumo  # mantem original
        resultado["conteudo_traduzido"] = conteudo  # mantem original
    elif percent_restante < 15:
        # <15% -> apenas P1 + P2
        if not _ja_pt(titulo):
            resultado["titulo_traduzido"] = traduzir_deepl(titulo)
        else:
            resultado["titulo_traduzido"] = titulo
        if not _ja_pt(resumo):
            resultado["resumo_traduzido"] = traduzir_deepl(resumo)
        else:
            resultado["resumo_traduzido"] = resumo
        resultado["conteudo_traduzido"] = conteudo  # nao traduzido
    else:
        # Cota suficiente -> traduzir P1, P2, P3 (sob demanda)
        if not _ja_pt(titulo):
            resultado["titulo_traduzido"] = traduzir_deepl(titulo)
        else:
            resultado["titulo_traduzido"] = titulo
        if not _ja_pt(resumo):
            resultado["resumo_traduzido"] = traduzir_deepl(resumo)
        else:
            resultado["resumo_traduzido"] = resumo
        # P3 conteudo sob demanda: apenas se houver cota restante após P1+P2
        # Aqui simplificamos: traduzir conteudo se requests restantes > 10
        remaining_after_p1p2 = _MAX_REQUESTS_DIA - _requests_today
        if remaining_after_p1p2 > 10 and conteudo:
            if not _ja_pt(conteudo):
                resultado["conteudo_traduzido"] = traduzir_deepl(conteudo)
            else:
                resultado["conteudo_traduzido"] = conteudo
        else:
            resultado["conteudo_traduzido"] = conteudo  # ou deixar vazio

    return resultado


def traduzir_com_cache(
    texto: str,
    cache: Dict[str, str] = None,
) -> str:
    """
    Traduz um texto usando cache sha256 para evitar retraducao.
    Se texto ja estiver no cache, retorna traduzido direto.
    """
    if cache is None:
        cache = _translation_cache
    key = _sha256(texto)
    if key in cache:
        return cache[key]
    # Se nao estiver em cache, traduz (usando DeepL)
    # Detecta idioma; se for PT, retorna original
    idioma = _detect_idioma(texto)
    if idioma.startswith("pt"):
        cache[key] = texto
        return texto
    traduzida = traduzir_deepl(texto)
    cache[key] = traduzida
    return traduzida


def main() -> None:
    # Teste rapido
    sample_title = "Inteligência artificial revoluciona mercado de tecnologia no Brasil"
    sample_summary = "Cientistas desenvolvem novo modelo de IA que promete melhorar eficiencia de processos."
    sample_content = "A tecnologia de inteligência artificial tem avançado rapidamente nos ultimos anos. Empresas de todo o mundo estao investindo bilhoes em pesquisas e desenvolvimento. O novo modelo promete reduzir custos e aumentar produtividade."

    # Teste cache
    trad1 = traduzir_com_cache(sample_title)
    print("Traduzido (cache):", trad1[:80])
    # Segunda chamada deve usar cache
    trad2 = traduzir_com_cache(sample_title)
    print("Traduzido novamente (cache):", trad2[:80])

    # Teste guardrail
    guard = traduzir_com_guardrail(sample_title, sample_summary, sample_content, prioridade="P1_P2_P3")
    print("Titulo traduzido:", guard["titulo_traduzido"][:80])
    print("Resumo traduzido:", guard["resumo_traduzido"][:80])
    print("Conteudo traduzido (primeiros 80):", guard["conteudo_traduzido"][:80] if len(guard["conteudo_traduzido"]) > 80 else guard["conteudo_traduzido"])


if __name__ == "__main__":
    main()