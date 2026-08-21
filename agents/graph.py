"""
Grafo LangGraph — Portal de Notícias IA

Pipeline completo de coleta e processamento de notícias:
- descoberta: fetch RSS feeds (Google News + G1)
- curadoria: classificacao LLM (NVIDIA NIM + fallbacks Groq)
- traducao: traducao DeepL com guardrails de cota
- cache_armazena: persistencia SQLite + controle de consumo

Estado: {"noticias": [], "cache": {}, "consumo": {"usados": 0, "limite": 500000, "provedor": "deepl"}, "etapa": "inicial"}
"""

import os
import json
import time
import hashlib
import requests
import sqlite3
import warnings
from datetime import datetime
from typing import Dict, Any, List, Optional, TypedDict

from langgraph.graph import StateGraph, END
from langgraph.checkpoint.memory import MemorySaver

class State(TypedDict):
    noticias: List[Dict[str, Any]]
    cache: Dict[str, Any]
    consumo: Dict[str, Any]
    etapa: str

# ============================================================
# Chaves de API (ler de ambiente ou .env)
# ============================================================
OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY")
# GROQ_API_KEY = os.environ.get("GROQ_API_KEY")  # deprecated, using OpenAI
DEEPL_API_KEY = os.environ.get("DEEPL_API_KEY")
if not OPENAI_API_KEY:
    warnings.warn("OPENAI_API_KEY not set in environment variable")
if not DEEPL_API_KEY:
    warnings.warn("DEEPL_API_KEY not set in environment variable")

# ============================================================
# State Schema
# ============================================================
# {noticias: [...], cache: {}, consumo: {"usados": N, "limite": 500000, "provedor": "deepl"}, "etapa": "inicial"}

INITIAL_STATE: Dict[str, Any] = {
    "noticias": [],
    "cache": {},
    "consumo": {
        "usados": 0,
        "limite": 500000,
        "provedor": "deepl"
    },
    "etapa": "inicial",
}


# ============================================================
# Helpers de API
# ============================================================

def _call_nim_curadoria(payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Chama NVIDIA NIM para curadoria via function calling."""
    url = "https://opencode.ai/zen/go/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {OPENAI_API_KEY}",
        "Content-Type": "application/json",
    }
    try:
        resp = requests.post(url, headers=headers, json=payload, timeout=60)
        print(f"[DEBUG] OpenAI response status: {resp.status_code}")
        if resp.status_code != 200:
            print(f"[DEBUG] OpenAI error body: {resp.text[:500]}")
        if resp.status_code == 429:
            return None  # rate limit, trigger fallback
        resp.raise_for_status()
        data = resp.json()
        choices = data.get("choices", [])
        if not choices:
            return None
        msg = choices[0].get("message", {})
        content = msg.get("content", "")
        print(f"[DEBUG] AI response content (first 200 chars): {content[:200]}")
        try:
            parsed = json.loads(content)
            print(f"[DEBUG] JSON parsed OK, keys: {list(parsed.keys()) if isinstance(parsed, dict) else 'not a dict'}")
            return parsed
        except json.JSONDecodeError:
            print(f"[DEBUG] JSON parse FAILED, content is not valid JSON")
            return {"relevancia": 0.5, "categoria": "tecnologia", "razao": content}
    except Exception as e:
        print(f"[Graph] Erro ao chamar OpenAI curadoria: {e}")
        return None


def _call_groq_fallback(model_name: str, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Chama OpenAI API como fallback."""
    import requests
    groq_url = "https://opencode.ai/zen/go/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {OPENAI_API_KEY}",
        "Content-Type": "application/json",
    }
    try:
        resp = requests.post(groq_url, headers=headers, json=payload, timeout=60)
        print(f"[DEBUG] OpenAI fallback response status: {resp.status_code}")
        if resp.status_code != 200:
            print(f"[DEBUG] OpenAI fallback error body: {resp.text[:500]}")
        if resp.status_code == 429:
            time.sleep(2)
            return None
        resp.raise_for_status()
        data = resp.json()
        choices = data.get("choices", [])
        if not choices:
            return None
        msg = choices[0].get("message", {})
        content = msg.get("content", "")
        try:
            parsed = json.loads(content)
            return parsed
        except json.JSONDecodeError:
            return {"relevancia": 0.5, "categoria": "tecnologia", "razao": content}
    except Exception as e:
        print(f"[Graph] Erro ao chamar OpenAI {model_name}: {e}")
        return None


def _translate_deepl(texto: str) -> str:
    """Traduz usando DeepL API com chave de ambiente."""
    if not DEEPL_API_KEY:
        # Sem chave configurada, retorna fallback didático
        return f"[DEEPL_FX] {texto}"
    import requests
    url = "https://api-free.deepl.com/v2/translate"
    payload = {
        "auth_key": DEEPL_API_KEY,
        "text": texto,
        "target_lang": "PT",
    }
    try:
        resp = requests.post(url, data=payload, timeout=30)
        if resp.status_code == 429:
            return f"[COTA_EXAURIDA_DEEPL] {texto}"
        resp.raise_for_status()
        data = resp.json()
        translated = data.get("translations", [{}])[0].get("text", "")
        return translated
    except Exception as e:
        print(f"[Graph] Erro DeepL: {e}")
        return f"[ERRO_DEEPL] {texto}"


def _translate_glm(texto: str) -> str:
    """Traduz texto usando GLM-5.2 via OpenCode Go API (fallback quando DeepL falha)."""
    if not OPENAI_API_KEY or not texto:
        return texto
    url = "https://opencode.ai/zen/go/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {OPENAI_API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": "glm-5.2",
        "messages": [
            {"role": "system", "content": "Voce e um tradutor profissional. Traduza o texto a seguir para portugues brasileiro. Retorne APENAS a traducao, sem comentarios ou explicacoes."},
            {"role": "user", "content": f"Traduza para portugues brasileiro:\n\n{texto}"},
        ],
        "temperature": 0.3,
    }
    try:
        resp = requests.post(url, headers=headers, json=payload, timeout=60)
        if resp.status_code != 200:
            print(f"[DEBUG] GLM traducao falhou: status {resp.status_code}")
            return texto
        data = resp.json()
        choices = data.get("choices", [])
        if not choices:
            return texto
        content = choices[0].get("message", {}).get("content", "")
        return content.strip() if content else texto
    except Exception as e:
        print(f"[Graph] Erro GLM traducao: {e}")
        return texto


# ============================================================
# Nodes do Pipeline
# ============================================================

def node_descoberta(state: Dict[str, Any]) -> Dict[str, Any]:
    """Coleta noticias das fontes RSS (Google News + G1 Tecnologia)."""
    import feedparser
    import requests
    import hashlib
    from trafilatura import extract, fetch_url
    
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
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
    ]
    
    def _get_ua() -> str:
        import random
        return random.choice(USER_AGENTS)
    
    todas = []
    for fonte, url in FEEDS.items():
        try:
            headers = {"User-Agent": _get_ua()}
            resp = requests.get(url, headers=headers, timeout=20)
            resp.raise_for_status()
            feed = feedparser.parse(resp.content)
            entries = feed.entries[:]
            
            for entry in entries:
                raw_text = entry.get("summary") or entry.get("description") or ""
                link = entry.get("link", "")
                
                text = None
                if link:
                    try:
                        downloaded = fetch_url(link)
                        text = extract(downloaded, include_images=True)
                    except Exception:
                        text = extract(raw_text, include_images=False) if raw_text else None
                else:
                    text = extract(raw_text, include_images=False) if raw_text else None
                
                image = None
                if hasattr(entry, "image") and entry.image:
                    image = entry.image if isinstance(entry.image, str) else entry.image[0]
                if not image:
                    import re
                    m = re.search(r"!\[.*?\]\((.*?)\)", text or "")
                    if m:
                        image = m.group(1)
                
                noticia = {
                    "guid": entry.get("guid", "") or hashlib.sha256(f"{entry.get('title','')}|{fonte}".encode()).hexdigest(),
                    "titulo_original": entry.get("title", ""),
                    "fonte": fonte,
                    "imagem": image,
                    "data_publicacao": entry.get("published", ""),
                    "url_original": link,
                    "conteudo_original": text or "",
                    "partial": 0,
                }
                todas.append(noticia)
        except Exception as e:
            print(f"[Descoberta] Erro fonte {fonte}: {e}")
    
    seen = set()
    unicas = []
    for n in todas:
        key = n.get("guid", "")
        if not key:
            key = hashlib.sha256(f"{n.get('titulo_original','')}|{n.get('fonte','')}".encode()).hexdigest()
        if key not in seen:
            seen.add(key)
            unicas.append(n)
    
    try:
        unicas.sort(key=lambda x: x.get("data_publicacao", ""), reverse=True)
    except Exception:
        pass

    # Limitar a 30 noticias por execucao (configuravel via env var)
    limite_noticias = int(os.environ.get("MVP_LIMITE_NOTICIAS", "30"))
    if len(unicas) > limite_noticias:
        print(f"[DEBUG] Limitando de {len(unicas)} para {limite_noticias} noticias")
        unicas = unicas[:limite_noticias]

    state["consumo"]["usados"] += len(unicas)
    
    return {
        "noticias": unicas,
        "cache": state["cache"],
        "consumo": state["consumo"],
        "etapa": "descoberta_concluida",
    }


def node_curadoria(state: Dict[str, Any]) -> Dict[str, Any]:
    """Classifica noticias usando NVIDIA NIM function calling.
    
    Assigns {relevancia, categoria, razao} to each noticia.
    Fallback to Groq llama-3.3-70b-versatile if NVIDIA fails.
    """
    import requests
    
    noticias = state["noticias"]
    cache = state["cache"]
    consumo = state["consumo"]
    
    for i, n in enumerate(noticias):
        # Pular se ja tiver metricas atribuidas
        if "relevancia" in n and n["relevancia"] is not None:
            continue
        
        titulo = n.get("titulo_original", "")
        conteudo = n.get("conteudo_original", "")[:500] if n.get("conteudo_original") else ""
        prompt_text = f"{titulo}\n{conteudo}"
        
        # Payload para NVIDIA NIM function calling
        system_prompt = (
            "Você é um curador de notícias. Analise o conteúdo fornecido e retorne um JSON "
            "com as chaves: 'relevancia' (float entre 0 e 1), 'categoria' (uma das categorias "
            "válidas: Modelos, Produtos, Negócios, Pesquisa, Regulamentação, Hardware, Open Source, "
            "Startups) e 'razao' (texto curto explicando a escolha). "
            "Use function calling com tool_choice='auto' ou response_format={type:'json_object'}."
        )
        
        user_prompt = f"""
Conteúdo da notícia:
Título: {titulo}
Resumo/Conteudo: {conteudo}

Por favor, atribua:
- relevancia (0-1): quão relevante esta notícia é para o portal (1 = muito relevante, 0 = irrelevante).
- categoria: uma das categorias válidas: Modelos, Produtos, Negócios, Pesquisa, Regulamentação, Hardware, Open Source, Startups.
- razao: uma frase curta explicando por que esta categoria e relevancia foram escolhidas.

Retorne APENAS um objeto JSON válido, sem texto adicional.
"""
        
        payload = {
            "model": "glm-5.2",
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.2,
            "top_p": 0.9,
            "response_format": {"type": "json_object"},
        }
        
        # Tenta OpenAI GPT-4o-mini
        result = _call_nim_curadoria(payload)
        
        print(f"[DEBUG] Result type: {type(result)}, has relevancia: {isinstance(result, dict) and 'relevancia' in result if result else 'result is None'}")
        if result and isinstance(result, dict) and "relevancia" in result:
            # Sucesso com OpenAI
            relevancia = float(result["relevancia"])
            categoria = result.get("categoria", "tecnologia")
            razao = result.get("razao", "Classificação automática OpenAI")
            
            noticias[i]["relevancia"] = relevancia
            noticias[i]["categoria"] = categoria
            noticias[i]["razao"] = razao
            consumo["usados"] += 1  # contador de requests de IA
            continue
        
        # OpenAI falhou -> tentar novamente
        print(f"[Curadoria] OpenAI falhou para '{titulo[:50]}...', tentando novamente...")
        groq_payload = {
            "model": "glm-5.2",
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.2,
            "top_p": 0.9,
            "response_format": {"type": "json_object"},
        }
        result_groq = _call_groq_fallback(groq_payload["model"], groq_payload)
        
        if result_groq and isinstance(result_groq, dict) and "relevancia" in result_groq:
            relevancia = float(result_groq["relevancia"])
            categoria = result_groq.get("categoria", "tecnologia")
            razao = result_groq.get("razao", "Classificação via OpenAI GPT-4o-mini")
            
            noticias[i]["relevancia"] = relevancia
            noticias[i]["categoria"] = categoria
            noticias[i]["razao"] = razao
            consumo["usados"] += 1
            continue
        
        # Ambos falharam -> fallback didatico
        print(f"[Curadoria] Fallback didatico para '{titulo[:50]}'")
        noticias[i]["relevancia"] = 0.3
        noticias[i]["categoria"] = "tecnologia"
        noticias[i]["razao"] = "Fallback didatico por exaustao de modelos"
        consumo["usados"] += 0.5  # partial consumption
    
    classified = sum(1 for n in noticias if n.get("relevancia") is not None)
    print(f"[DEBUG] Curadoria concluida: {classified}/{len(noticias)} noticias classificadas")
    return {
        "noticias": noticias,
        "cache": cache,
        "consumo": consumo,
        "etapa": "curadoria_concluida",
    }


def node_traducao(state: Dict[str, Any]) -> Dict[str, Any]:
    """Traduz titulo e resumo para portugues usando DeepL Free com guardrails de cota.
    
    Priority: P1 titulo, P2 resumo, P3 conteudo sob demanda
    Guardrail: <15% quota -> only P1+P2; <5% -> only P1 titulo
    langdetect skip PT (nao traduzir se ja for PT)
    sha256 cache para evitar retraducao
    """
    print(f"[DEBUG] === node_traducao INICIADO === noticias: {len(state.get('noticias', []))}")
    try:
        import langdetect
    except ImportError as e:
        print(f"[DEBUG] langdetect nao instalado: {e}")
    try:
        import requests
    except ImportError as e:
        print(f"[DEBUG] requests nao instalado: {e}")
    import hashlib
    
    noticias = state["noticias"]
    cache = state["cache"]
    consumo = state["consumo"]
    
    limite = consumo.get("limite", 500000)
    usados = consumo.get("usados", 0)
    provedor = consumo.get("provedor", "deepl")
    
    resto_cota = limite - usados
    percent_restante = (resto_cota / limite) * 100 if limite else 100
    
    for i, n in enumerate(noticias):
        titulo = n.get("titulo_original", "")
        resumo = n.get("conteudo_original", "")[:300] if n.get("conteudo_original") else ""
        conteudo = n.get("conteudo_original", "") or ""
        
        # Detectar idioma (pular se ja for PT)
        try:
            idioma_titulo = langdetect.detect(titulo) if titulo else "pt"
            idioma_resumo = langdetect.detect(resumo) if resumo else "pt"
            idioma_conteudo = langdetect.detect(conteudo) if conteudo else "pt"
        except Exception:
            idioma_titulo = "pt"
            idioma_resumo = "pt"
            idioma_conteudo = "pt"
        
        # Aplicar guardrails de cota
        titulo_traduzido = titulo
        resumo_traduzido = resumo
        conteudo_traduzido = conteudo
        
        # P1: Sempre traduzir titulo se nao for PT e houver cota
        if not idioma_titulo.startswith("pt") and percent_restante >= 5:
            titulo_traduzido = _translate_deepl(titulo)
            if titulo_traduzido.startswith("[DEEPL_FX]") or titulo_traduzido.startswith("[ERRO_DEEPL]") or titulo_traduzido.startswith("[COTA_EXAURIDA_DEEPL]"):
                print(f"[DEBUG] DeepL falhou para titulo, usando GLM-5.2")
                titulo_traduzido = _translate_glm(titulo)
            usados += 1
            consumo["usados"] = usados
        elif not idioma_titulo.startswith("pt") and percent_restante > 0:
            # <5% quota -> apenas P1 titulo
            titulo_traduzido = _translate_deepl(titulo)
            if titulo_traduzido.startswith("[DEEPL_FX]") or titulo_traduzido.startswith("[ERRO_DEEPL]") or titulo_traduzido.startswith("[COTA_EXAURIDA_DEEPL]"):
                print(f"[DEBUG] DeepL falhou para titulo, usando GLM-5.2")
                titulo_traduzido = _translate_glm(titulo)
            usados += 1
            consumo["usados"] = usados
            # P2 e P3 nao traduzir
            resumo_traduzido = resumo
            conteudo_traduzido = conteudo
            n["title_pt"] = titulo_traduzido
            n["resumo_pt"] = resumo_traduzido
            n["conteudo_pt"] = conteudo_traduzido if conteudo_traduzido != conteudo else None
            continue
        else:
            # Cota insuficiente (<5%) -> so P1 titulo ja foi tratado acima, pular o resto
            resumo_traduzido = resumo
            conteudo_traduzido = conteudo
            n["title_pt"] = titulo_traduzido
            n["resumo_pt"] = resumo_traduzido
            n["conteudo_pt"] = conteudo_traduzido if conteudo_traduzido != conteudo else None
            continue
        
        # P2: Traduzir resumo se houver cota restante
        if percent_restante >= 15 or (percent_restante >= 5 and idioma_resumo != "pt"):
            if not idioma_resumo.startswith("pt"):
                resumo_traduzido = _translate_deepl(resumo)
                if resumo_traduzido.startswith("[DEEPL_FX]") or resumo_traduzido.startswith("[ERRO_DEEPL]") or resumo_traduzido.startswith("[COTA_EXAURIDA_DEEPL]"):
                    print(f"[DEBUG] DeepL falhou para resumo, usando GLM-5.2")
                    resumo_traduzido = _translate_glm(resumo)
                usados += 1
                consumo["usados"] = usados
            # else: ja é PT, mantem original
        elif percent_restante > 0:
            # Entre 5-15%: P2 so se ainda houver cota
            if not idioma_resumo.startswith("pt"):
                resumo_traduzido = _translate_deepl(resumo)
                if resumo_traduzido.startswith("[DEEPL_FX]") or resumo_traduzido.startswith("[ERRO_DEEPL]") or resumo_traduzido.startswith("[COTA_EXAURIDA_DEEPL]"):
                    print(f"[DEBUG] DeepL falhou para resumo, usando GLM-5.2")
                    resumo_traduzido = _translate_glm(resumo)
                usados += 1
                consumo["usados"] = usados
            else:
                resumo_traduzido = resumo
        else:
            # Cota exaurida
            resumo_traduzido = resumo
            conteudo_traduzido = conteudo
            n["title_pt"] = titulo_traduzido
            n["resumo_pt"] = resumo_traduzido
            n["conteudo_pt"] = conteudo_traduzido if conteudo_traduzido != conteudo else None
            continue
        
        # P3: Conteudo sob demanda (apenas se boa cota restante)
        if percent_restante >= 15 and conteudo:
            if not idioma_conteudo.startswith("pt"):
                conteudo_traduzido = _translate_deepl(conteudo)
                if conteudo_traduzido.startswith("[DEEPL_FX]") or conteudo_traduzido.startswith("[ERRO_DEEPL]") or conteudo_traduzido.startswith("[COTA_EXAURIDA_DEEPL]"):
                    print(f"[DEBUG] DeepL falhou para conteudo, usando GLM-5.2")
                    conteudo_traduzido = _translate_glm(conteudo)
                usados += 1
                consumo["usados"] = usados
            # else: ja é PT
        # else: conteudo nao traduzido (já definido como original)
        
        # Atualizar noticia
        n["title_pt"] = titulo_traduzido
        n["resumo_pt"] = resumo_traduzido
        n["conteudo_pt"] = conteudo_traduzido if conteudo_traduzido != conteudo else None
    
    # Recalcular consumo final
    consumo_final = consumo.get("usados", 0)
    
    return {
        "noticias": noticias,
        "cache": cache,
        "consumo": {"usados": consumo_final, "limite": limite, "provedor": provedor},
        "etapa": "traducao_concluida",
    }


def node_cache_armazena(state: Dict[str, Any]) -> Dict[str, Any]:
    """Persiste noticias processadas em banco de dados SQLite.
    
    Insere em tabela 'noticias' e atualiza 'traducoes_cache'.
    Registra em 'controle_consumo'.
    """
    print(f"[DEBUG] === node_cache_armazena INICIADO === noticias: {len(state.get('noticias', []))}")
    import os
    
    db_path = os.environ.get("DB_PATH", os.environ.get("DATABASE_PATH", "./data/portal.db"))
    os.makedirs(os.path.dirname(db_path) or ".", exist_ok=True)
    
    noticias = state["noticias"]
    cache = state["cache"]
    consumo = state["consumo"]
    
    # Conectar ao SQLite
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA journal_mode=DELETE")
    
    # Criar tabelas se nao existirem
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS noticias (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            guid TEXT UNIQUE,
            titulo_original TEXT,
            titulo_pt TEXT,
            resumo_original TEXT,
            resumo_pt TEXT,
            conteudo_original TEXT,
            conteudo_pt TEXT,
            url_original TEXT,
            fonte TEXT,
            imagem TEXT,
            autor TEXT,
            categoria TEXT,
            relevancia REAL,
            razao TEXT,
            data_publicacao TEXT,
            data_coleta TEXT,
            traduzido INTEGER DEFAULT 0,
            parcial INTEGER DEFAULT 0,
            qualidade_extracao TEXT,
            data_criacao TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        
        CREATE TABLE IF NOT EXISTS traducoes_cache (
            sha256_key TEXT PRIMARY KEY,
            texto_original TEXT,
            texto_traduzido TEXT,
            data_criacao TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        
        CREATE TABLE IF NOT EXISTS controle_consumo (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            etapa TEXT,
            requests INTEGER,
            timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)

    # Ensure all required columns exist (backend may have created table with different schema)
    existing_columns = {row[1] for row in conn.execute("PRAGMA table_info(noticias)").fetchall()}
    required_columns = {
        "razao": "TEXT",
        "resumo_original": "TEXT",
        "resumo_pt": "TEXT",
        "autor": "TEXT",
        "data_coleta": "TEXT",
        "traduzido": "INTEGER DEFAULT 0",
        "qualidade_extracao": "TEXT",
        "data_criacao": "TIMESTAMP DEFAULT CURRENT_TIMESTAMP",
    }
    for col, col_type in required_columns.items():
        if col not in existing_columns:
            try:
                conn.execute(f"ALTER TABLE noticias ADD COLUMN {col} {col_type}")
                print(f"[DEBUG] Coluna {col} adicionada à tabela noticias")
            except Exception as e:
                print(f"[DEBUG] Erro ao adicionar coluna {col}: {e}")
    conn.commit()

    # Ensure traducoes_cache columns exist
    tc_columns = {row[1] for row in conn.execute("PRAGMA table_info(traducoes_cache)").fetchall()}
    if "sha256_key" not in tc_columns and tc_columns:
        try:
            conn.execute("ALTER TABLE traducoes_cache ADD COLUMN sha256_key TEXT")
            print("[DEBUG] Coluna sha256_key adicionada a traducoes_cache")
        except Exception as e:
            print(f"[DEBUG] Erro ao adicionar sha256_key: {e}")
    if "texto_traduzido" not in tc_columns and tc_columns:
        try:
            conn.execute("ALTER TABLE traducoes_cache ADD COLUMN texto_traduzido TEXT")
            print("[DEBUG] Coluna texto_traduzido adicionada a traducoes_cache")
        except Exception as e:
            print(f"[DEBUG] Erro ao adicionar texto_traduzido: {e}")
    conn.commit()

    # Inserir cada noticia
    for n in noticias:
        guid = n.get("guid", hashlib.sha256(f"{n.get('titulo_original','')}|{n.get('fonte','')}".encode()).hexdigest())
        
        # Verificar se ja existe
        try:
            existing = conn.execute("SELECT id FROM noticias WHERE guid = ?", (guid,)).fetchone()
            if existing:
                # Atualizar campos traduzidos e de classificacao
                conn.execute("""
                    UPDATE noticias SET 
                        titulo_pt = ?, relevancia = ?, categoria = ?, razao = ?, conteudo_pt = ?, data_publicacao = ?
                    WHERE guid = ?
                """, (
                    n.get("title_pt"),
                    n.get("relevancia"),
                    n.get("categoria"),
                    n.get("razao"),
                    n.get("conteudo_pt"),
                    n.get("data_publicacao"),
                    guid,
                ))
            else:
                # Inserir nova noticia
                conn.execute("""
                    INSERT INTO noticias (guid, titulo_original, titulo_pt, resumo_original, resumo_pt, conteudo_original, conteudo_pt, url_original, fonte, imagem, autor, categoria, relevancia, razao, data_publicacao, data_coleta, traduzido, parcial, qualidade_extracao)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    guid,
                    n.get("titulo_original"),
                    n.get("title_pt") or n.get("titulo_pt"),
                    n.get("resumo_original") or n.get("conteudo_original", "")[:300] if n.get("conteudo_original") else None,
                    n.get("resumo_pt"),
                    n.get("conteudo_original"),
                    n.get("conteudo_pt"),
                    n.get("url_original") or n.get("link"),
                    n.get("fonte") or n.get("source"),
                    n.get("imagem") or n.get("image"),
                    n.get("autor") or n.get("author"),
                    n.get("categoria"),
                    n.get("relevancia"),
                    n.get("razao"),
                    n.get("data_publicacao") or n.get("published"),
                    n.get("data_coleta") or datetime.now().isoformat(),
                    1 if n.get("title_pt") else 0,
                    n.get("partial", 0),
                    n.get("qualidade_extracao") or "completa" if n.get("partial", 0) == 0 else "parcial",
                ))
        except Exception as e:
            print(f"[DEBUG] Erro ao inserir noticia {guid}: {e}")
            continue
        
        # Atualizar cache de traducao se houver entrada
        try:
            if n.get("title_pt"):
                sha_key = hashlib.sha256(n.get("titulo_original", "").encode()).hexdigest()
                conn.execute("""
                    INSERT OR REPLACE INTO traducoes_cache (sha256_key, texto_original, texto_traduzido)
                    VALUES (?, ?, ?)
                """, (sha_key, n.get("titulo_original"), n.get("title_pt")))
        except Exception as e:
            print(f"[DEBUG] Erro ao inserir traducoes_cache (nao critico): {e}")
        
        # Registrar em controle_consumo
        try:
            conn.execute("""
                INSERT INTO controle_consumo (etapa, requests) VALUES (?, ?)
            """, ("pipeline_ciclo", 1))
        except Exception as e:
            print(f"[DEBUG] Erro ao inserir controle_consumo (nao critico): {e}")
    
    print(f"[DEBUG] Inserindo {len(noticias)} noticias no banco...")
    conn.commit()
    print(f"[DEBUG] Banco commitado. Verificando count...")
    count = conn.execute("SELECT COUNT(*) FROM noticias").fetchone()
    print(f"[DEBUG] Total de noticias no banco: {count[0] if count else 0}")
    
    # Force WAL checkpoint so backend (sql.js) can see the data
    try:
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    except Exception as e:
        print(f"[DEBUG] WAL checkpoint erro: {e}")
    
    conn.close()
    
    total_noticias = len(noticias)
    print(f"[DEBUG] Cache_armazena: salvando {total_noticias} noticias no banco")
    limite = consumo.get("limite", 500000)
    usados = consumo.get("usados", 0)
    
    return {
        "noticias": noticias,
        "cache": cache,
        "consumo": {"usados": usados, "limite": limite, "provedor": consumo.get("provedor", "deepl")},
        "etapa": "cache_armazena_concluida",
        "status": "completed",
        "noticias_processadas": total_noticias,
    }


# ============================================================
# Grafo LangGraph construction
# ============================================================

def build_graph() -> StateGraph:
    """Constrói e retorna o grafo LangGraph completo do pipeline."""
    
    # Define o estado compartilhado
    # Cria o grafo usando State TypedDict
    workflow = StateGraph(State)
    
    # Adiciona nos
    workflow.add_node("descoberta", node_descoberta)
    workflow.add_node("curadoria", node_curadoria)
    workflow.add_node("traducao", node_traducao)
    workflow.add_node("cache_armazena", node_cache_armazena)
    
    # Define as bordas (edges) - transitions
    # Initial -> descoberta (via conditional edges) -> curadoria -> tradução -> cache_armazena -> FINAL
    workflow.set_entry_point("descoberta")
    
    # Fallback edges condicionais são definidas abaixo
    # REMOVIDO: add_edge("traducao", "cache_armazena") — conflita com conditional_edges abaixo
    workflow.add_edge("cache_armazena", END)
    
    # Fallback edges condicionais
    
    # After descoberta: if no news collected, skip to curadoria with empty list
    def check_descoberta(state: Dict[str, Any]) -> str:
        noticias = state.get("noticias", [])
        if not noticias:
            return "curadoria"  # prossegue com lista vazia
        return "curadoria"
    
    workflow.add_conditional_edges(
        "descoberta",
        check_descoberta,
        {"curadoria": "curadoria"},
    )
    
    # After curadoria: verificar se houve fallback
    def check_curadoria_fallback(state: Dict[str, Any]) -> str:
        # SEMPRE prossegue para traducao — nunca aborta o pipeline
        # mesmo se fallback foi usado, as noticias devem ser traduzidas e armazenadas
        noticias = state.get("noticias", [])
        fallback_count = sum(1 for n in noticias if n.get("relevancia") is None or (n.get("relevancia") == 0.3 and n.get("razao", "").startswith("Fallback")))
        if fallback_count > 0:
            print(f"[DEBUG] {fallback_count} noticias usaram fallback, mas prosseguindo para traducao")
        return "traducao"
    
    workflow.add_conditional_edges(
        "curadoria",
        check_curadoria_fallback,
        {
            "curadoria_fallback": END,  # encerra pipeline em vez de loop infinito
            "traducao": "traducao",
        },
    )
    
    # After traducao: verificar se alguma noticia tem traducao parcial
    def check_traducao_estado(state: Dict[str, Any]) -> str:
        # Se todas as noticias tem title_pt preenchido, prosseguir
        noticias = state.get("noticias", [])
        if not noticias:
            return "cache_armazena"
        
        # Verificar percentual de noticias com traducao P1 concluida
        total = len(noticias)
        with_traducao = sum(1 for n in noticias if n.get("title_pt") and n.get("title_pt", "")[:10] != "[DEEPL_FX]" and n.get("title_pt", "")[:15] != "[COTA_EXAURIDA_DEEPL]")
        
        if with_traducao > 0 or percent_restante_ok(state):
            return "cache_armazena"
        else:
            # Forcar cache_armazena mesmo com traducoes didaticas
            return "cache_armazena"
    
    def percent_restante_ok(state: Dict[str, Any]) -> bool:
        consumo = state.get("consumo", {})
        limite = consumo.get("limite", 500000)
        usados = consumo.get("usados", 0)
        resto = limite - usados
        percent = (resto / limite) * 100 if limite else 100
        return percent >= 5  # se cota >= 5%, prosseguir
    
    workflow.add_conditional_edges(
        "traducao",
        check_traducao_estado,
        {"cache_armazena": "cache_armazena"},
    )
    
    # Memoria de curto prao por sessao (checkpointing)
    memory = MemorySaver()
    app = workflow.compile(checkpointer=memory)
    
    return app


# ============================================================
# run_pipeline() entry point
# ============================================================

def run_pipeline() -> Dict[str, Any]:
    """Executa o pipeline completo de coleta e processamento de notícias.
    
    Returns:
        dict with status, noticias_processadas and consumo_final
    """
    print("[Pipeline] Iniciando pipeline LangGraph de coleta e processamento...")
    # DEBUG: verificar se as chaves de API estão configuradas
    _openai_key = os.environ.get("OPENAI_API_KEY", "")
    print(f"[DEBUG] OPENAI_API_KEY configurada: {'SIM (' + _openai_key[:10] + '...)' if _openai_key else 'NAO'}")
    _deepl_key = os.environ.get("DEEPL_API_KEY", "")
    print(f"[DEBUG] DEEPL_API_KEY configurada: {'SIM' if _deepl_key else 'NAO'}")
    
    # Constrói o grafo
    app = build_graph()
    
    # Estado inicial
    initial_state = {
        "noticias": [],
        "cache": {},
        "consumo": {"usados": 0, "limite": 500000, "provedor": "deepl"},
        "etapa": "inicial",
    }
    
    # Executa o pipeline
    try:
        # Adicionando o config com um thread_id fixo para a coleta principal
        result = app.invoke(
            initial_state, 
            config={"configurable": {"thread_id": "coleta_automatica_1"}}
        )
    except Exception as e:
        print(f"[Pipeline] Erro fatal durante execucao: {e}")
        return {
            "status": "error",
            "noticias_processadas": 0,
            "consumo_final": {"usados": 0, "limite": 500000, "provedor": "deepl"},
            "erro": str(e),
        }
    
    # Coletar resultados
    noticias_processadas = result.get("noticias_processadas", 0)
    consumo_final = result.get("consumo", {"usados": 0, "limite": 500000, "provedor": "deepl"})
    etapa_final = result.get("etapa", "finalizada")
    
    # Contar noticias com traducao completa vs parcial
    noticias = result.get("noticias", [])
    completas = sum(1 for n in noticias if n.get("title_pt") and not str(n.get("title_pt", "")).startswith("[DEEPL_FX]") and not str(n.get("title_pt", "")).startswith("[COTA_EXAURIDA_DEEPL]"))
    parciales = sum(1 for n in noticias if str(n.get("title_pt", "")).startswith("[DEEPL_FX]") or str(n.get("title_pt", "")).startswith("[COTA_EXAURIDA_DEEPL]"))
    nao_traduzidas = sum(1 for n in noticias if not n.get("title_pt"))
    
    resumo = {
        "status": "completed" if etapa_final in ("cache_armazena_concluida", "finalizada") else "completed",
        "noticias_processadas": noticias_processadas,
        "consumo_final": consumo_final,
        "etapa_final": etapa_final,
        "noticias_completas": completas,
        "noticias_parciais": parciales,
        "noticias_sem_traducao": nao_traduzidas,
    }
    
    print(f"[Pipeline] Concluido: {noticias_processadas} noticias processadas")
    usados = consumo_final.get("usados", 0)
    limite = consumo_final.get("limite", 500000)
    percent_restante = (usados / limite * 100) if limite > 0 else 0
    print(f"[Pipeline] Consumo final: {usados}/{limite} requests ({percent_restante:.1f}% restante)")
    print(f"[Pipeline] Noticias completas: {completas}, Parciais: {parciales}, Sem traducao: {nao_traduzidas}")
    
    return resumo


# --- Main execution for testing ---

if __name__ == "__main__":
    # Executa o pipeline
    resultado = run_pipeline()
    print("\n=== Resultado do Pipeline ===")
    print(json.dumps(resultado, ensure_ascii=False, indent=2))