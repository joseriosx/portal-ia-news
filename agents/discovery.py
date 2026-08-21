"""
Agente de Descoberta — Portal de Notícias IA

Responsável por coletar feeds RSS, extrair conteúdo com Trafilatura,
fazer dedup por GUID/URL e garantir retry com backoff exponencial.

Dependências (pip install):
  feedparser trafilatura tenacity requests

Observação: todas as requisições usam User-Agent realista e isolamento por fonte.
"""

import time
import random
import hashlib
from typing import List, Dict, Any, Optional

import feedparser
import requests
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type

# --- Configurações de feed ---
FEEDS = {
    "google_news_ai": "https://news.google.com/rss/search?q=artificial+intelligence+OR+AI+OR+machine+learning&hl=en-US&gl=US&ceid=US:en",
    "techcrunch": "https://techcrunch.com/feed/",
    "the_verge": "https://www.theverge.com/rss/index.xml",
    "arstechnica": "https://feeds.arstechnica.com/arstechnica/index",
    "bbc_technology": "https://feeds.bbci.co.uk/news/technology/rss.xml",
    "mit_tech_review": "https://www.technologyreview.com/feed/",
    "google_news_br": "https://news.google.com/rss/search?q=inteligencia+artificial+OR+tecnologia+OR+IA&hl=pt-BR&gl=BR&ceid=BR:pt-pt",
    "g1_tecnologia": "https://g1.globo.com/dynamo/tecnologia/rss2.xml",
}

USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
]


def _get_ua() -> str:
    return random.choice(USER_AGENTS)


@retry(
    reraise=True,
    stop=stop_after_attempt(5),
    wait=wait_exponential(multiplier=1, min=4, max=30),
    retry=retry_if_exception_type((requests.RequestException,)),
)
def _fetch_feed(url: str) -> Any:
    """Faz o parse do feed RSS com User-Agent realista e retry automático."""
    headers = {"User-Agent": _get_ua()}
    resp = requests.get(url, headers=headers, timeout=20)
    resp.raise_for_status()
    return feedparser.parse(resp.content)


def _extract_with_trafilatura(entry: Any) -> Optional[Dict[str, Any]]:
    """Usa Trafilatura para extrair texto e imagem do conteúdo do entry."""
    try:
        from trafilatura import extract, fetch_url
        import trafilatura

        raw_text = entry.get("summary") or entry.get("description") or ""
        link = entry.get("link", "")

        text = None
        if link:
            downloaded = fetch_url(link)
            text = extract(downloaded, include_images=True)
        
        if not text:
            text = extract(raw_text, include_images=False) if raw_text else None

        if not text:
            return None

        image = None
        if hasattr(entry, "image") and entry.image:
            image = entry.image if isinstance(entry.image, str) else entry.image[0]
        if not image:
            import re
            m = re.search(r"!\[.*?\]\((.*?)\)", text)
            if m:
                image = m.group(1)

        return {
            "title": entry.get("title", ""),
            "link": link,
            "guid": entry.get("guid", ""),
            "published": entry.get("published", ""),
            "source": entry.get("feed", {}).get("title", "unknown"),
            "content": text,
            "image": image,
            "partial": 0,
        }
    except Exception as e:
        return {
            "title": entry.get("title", ""),
            "link": entry.get("link", ""),
            "guid": entry.get("guid", ""),
            "source": entry.get("feed", {}).get("title", "unknown"),
            "content": None,
            "image": None,
            "partial": 1,
        }


def coleta_por_fonte(fonte: str) -> List[Dict[str, Any]]:
    """
    Coleta notícias de uma fonte específica.
    Retorna lista de dicionários normalizados.
    """
    url = FEEDS.get(fonte)
    if not url:
        raise ValueError(f"Fonte desconhecida: {fonte}")

    feed = _fetch_feed(url)
    entries = feed.entries[:]  # cópia rasa

    resultados = []
    for entry in entries:
        extracted = _extract_with_trafilatura(entry)
        if extracted:
            # Normaliza campos vazios
            if not extracted["link"]:
                extracted["link"] = entry.get("link", "")
            if not extracted["guid"]:
                extracted["guid"] = entry.get("id", "")
            resultados.append(extracted)
    return resultados


def dedup_noticias(noticias: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Remove duplicatas com base em GUID ou URL (primeira ocorrência mantida).
    """
    seen = set()
    unicos = []
    for n in noticias:
        key = n.get("guid") or n.get("link", "")
        if not key:
            # fallback: hash do título + source
            key = hashlib.sha256(f"{n.get('title','')}|{n.get('source','')}".encode()).hexdigest()
        if key not in seen:
            seen.add(key)
            unicos.append(n)
    return unicos


def coletar_todas() -> List[Dict[str, Any]]:
    """
    Coleta de todas as fontes definidas, aplica dedup global e retorna lista ordenada.
    """
    todas = []
    for fonte in FEEDS:
        try:
            lista = coleta_por_fonte(fonte)
            todas.extend(lista)
        except Exception as e:
            print(f"[Discovery] Erro ao coletar fonte {fonte}: {e}")
    # Dedup global
    unicas = dedup_noticias(todas)
    # Ordena por data publicada (mais recente primeiro)
    try:
        unicas.sort(key=lambda x: x.get("published", ""), reverse=True)
    except Exception:
        pass
    return unicas


if __name__ == "__main__":
    # Teste rápido
    noticias = coletar_todas()
    print(f"[Discovery] Total de notícias únicas coletadas: {len(noticias)}")
    for n in noticias[:5]:
        print(f"- {n.get('title')[:80]} ... ({n.get('source')}) partial={n.get('partial')}")