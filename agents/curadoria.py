"""
Agente de Curadoria — Portal de Notícias IA

Responsável por classificar notícias usando NVIDIA NIM function calling,
com fallbacks LLM (Llama 3.1 8b via Groq e Llama 3.3 70b via Groq).
Responsável por atribuir relevancia (0-1), categoria (8 categorias) e razao.
Responsavel por gerar arquivo ALERTA.txt quando fallback for usado.
"""

import os
import time
import json
import hashlib
import re
import warnings
import requests
from typing import List, Dict, Any, Optional
from datetime import datetime

# Chaves de API (ler de ambiente ou .env)
OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY")
# GROQ_API_KEY = os.environ.get("GROQ_API_KEY")  # deprecated, using OpenAI
if not OPENAI_API_KEY:
    warnings.warn("OPENAI_API_KEY not set in environment variable")

# Modelo primario via NVIDIA NIM (function calling)
OPENAI_BASE_URL = "https://opencode.ai/zen/go/v1"
OPENAI_MODEL = "glm-5.2"

# Fallbacks
LLAMA_31_8B = "glm-5.2"
LLAMA_33_GROQ = "glm-5.2"

# Categorias principais (8) — conforme Spec §3.2
CATEGORIAS_VALIDAS = [
    "Modelos",
    "Produtos",
    "Negócios",
    "Pesquisa",
    "Regulamentação",
    "Hardware",
    "Open Source",
    "Startups",
]


def detect_language(text: str) -> str:
    """Detecta idioma usando langdetect; retorna 'pt' ou 'en'."""
    try:
        from langdetect import detect
        return detect(text)
    except Exception:
        return "en"


def _arquivo_alerta(noticia: Dict[str, Any], motivo_fallback: str) -> None:
    """Gera arquivo ALERTA.txt quando um fallback e acionado."""
    try:
        os.makedirs("alertas", exist_ok=True)
        timestamp = int(time.time())
        filename = "alertas/ALERTA_{}.txt".format(hashlib.sha256(
    '{}_{}'.format(noticia.get('title', ''), timestamp).encode()).hexdigest())
        alert_content = f"""
============================================================
           ALERTA: FALLBACK LLM ACIONADO
============================================================

Título: {noticia.get('title','?')}
Fonte: {noticia.get('source','?')}
Motivo do fallback: {motivo_fallback}
Data extração: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}

------------------------------------------------------------
CONTEÚDO EXTRAÍDO (resumido):
{noticia.get('content', 'N/A')[:300] if noticia.get('content') else 'N/A'}

------------------------------------------------------------
RELEVÂNCIA (0-1): {noticia.get('relevancia', 'N/A')}
Categoria principal: {noticia.get('categoria', 'N/A')}
URL original: {noticia.get('link', '?')}

============================================================
FIM DO ALERTA
"""
        with open(filename, "w", encoding="utf-8") as f:
            f.write(alert_content.strip())
        # Tambem imprime no console
        print("[ALERTA] Fallback LLM acionado. Arquivo salvo:", filename)
    except Exception as e:
        print("[ALERTA] Erro ao gerar arquivo ALERTA:", e)


def atribuir_metricas(noticia: Dict[str, Any]) -> Dict[str, Any]:
    """
    Atribui relevancia (0-1), categoria (8 opcoes) e razao da classificacao
    usando o modelo NVIDIA NIM com function calling.
    Se o modelo principal falhar, tenta fallbacks Groq.
    Retorna o dicionario noticia atualizado com 'relevancia', 'categoria', 'razao'.
    """
    # Prepara o texto de entrada (titulo + resumo + conteudo resumido)
    titulo = noticia.get("title", "")
    resumo = noticia.get("content", "")[:500] if noticia.get("content") else ""
    conteudo = f"{titulo}\n{resumo}"

    # Detecta idioma; se ja for pt, pula traduzir
    idioma = detect_language(conteudo)
    if idioma.startswith("pt"):
        # Ainda assim atribuir metricas usando modelo
        pass

    # Monta payload para NVIDIA NIM function calling
    # O schema esperado: {relevancia: number, categoria: string, razao: string}
    system_prompt = (
        "Você é um curador de notícias. Analise o conteúdo fornecido e retorne um JSON "
        "com as chaves: 'relevancia' (float entre 0 e 1), 'categoria' (uma das seguintes: "
        + ", ".join(CATEGORIAS_VALIDAS) + ") e 'razao' (curto texto explicando a escolha). "
        "Use function calling com tool_choice='auto' ou response_format={type:'json_object'}."
    )

    user_prompt = f"""
Conteúdo da notícia:
Título: {titulo}
Resumo/Conteudo: {resumo}

Por favor, atribua:
- relevancia (0-1): quão relevante esta notícia é para o portal (1 = muito relevante, 0 = irrelevante).
- categoria: uma das 8 categorias principais: {', '.join(CATEGORIAS_VALIDAS)}.
- razao: uma frase curta explicando por que esta categoria e relevancia foram escolhidas.

Retorne APENAS um objeto JSON válido, sem texto adicional.
"""

    # Função auxiliar para chamar NVIDIA NIM
    def _call_nim(model_name: str, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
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
                # Retry-After se vier
                ra = resp.headers.get("Retry-After")
                wait = int(ra) if ra and ra.isdigit() else 5
                time.sleep(wait)
                return None
            resp.raise_for_status()
            data = resp.json()
            # Extrai mensagem
            choices = data.get("choices", [])
            if not choices:
                return None
            msg = choices[0].get("message", {})
            content = msg.get("content", "")
            # Tenta parsear JSON
            try:
                parsed = json.loads(content)
                return parsed
            except json.JSONDecodeError:
                # fallback: tenta extrair chaves simples
                return {"relevancia": 0.5, "categoria": "tecnologia", "razao": content}
        except Exception as e:
            print(f"[Curadoria] Erro ao chamar OpenAI modelo {model_name}: {e}")
            return None

    # Payload base
    base_payload = {
        "model": OPENAI_MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.2,
        "top_p": 0.9,
        "response_format": {"type": "json_object"},
    }

    # Tenta modelo principal
    result = _call_nim(OPENAI_MODEL, base_payload)
    if result and isinstance(result, dict) and "relevancia" in result:
        # Sucesso
        noticia["relevancia"] = float(result["relevancia"])
        noticia["categoria"] = result["categoria"] if result["categoria"] in CATEGORIAS_VALIDAS else "tecnologia"
        noticia["razao"] = result.get("razao", "Classificação automática")
        return noticia

    # Modelo principal falhou -> tenta fallback Llama 3.1 8b via Groq
    # Precisa mudar URL para Groq
    groq_payload_8b = {
        "model": "glm-5.2",
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.2,
        "top_p": 0.9,
        "response_format": {"type": "json_object"},
    }
    result_groq = _call_groq(groq_payload_8b, "meta-llama/llama-3.1-8b-instruct")
    if result_groq and isinstance(result_groq, dict) and "relevancia" in result_groq:
        noticia["relevancia"] = float(result_groq["relevancia"])
        noticia["categoria"] = result_groq["categoria"] if result_groq["categoria"] in CATEGORIAS_VALIDAS else "tecnologia"
        noticia["razao"] = result_groq.get("razao", "Classificação via fallback Llama 3.1 8b")
        # Marca que fallback foi usado
        _arquivo_alerta(noticia, "fallback_llama_3.1_8b")
        return noticia

    # Fallback Llama 3.3 70b via Groq
    groq_payload_70b = {
        "model": "glm-5.2",
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.2,
        "top_p": 0.9,
        "response_format": {"type": "json_object"},
    }
    result_groq_70b = _call_groq(groq_payload_70b, "groq/llama-3.3-70b-versatile")
    if result_groq_70b and isinstance(result_groq_70b, dict) and "relevancia" in result_groq_70b:
        noticia["relevancia"] = float(result_groq_70b["relevancia"])
        noticia["categoria"] = result_groq_70b["categoria"] if result_groq_70b["categoria"] in CATEGORIAS_VALIDAS else "tecnologia"
        noticia["razao"] = result_groq_70b.get("razao", "Classificação via fallback Llama 3.3 70b")
        _arquivo_alerta(noticia, "fallback_llama_3.3_70b")
        return noticia

    # Todos os modelos falharam -> fallback didatico
    print("[Curadoria] Todos os modelos falharam. Usando fallback didatico.")
    noticia["relevancia"] = 0.3
    noticia["categoria"] = "tecnologia"
    noticia["razao"] = "Fallback didatico por exaustao de modelos"
    _arquivo_alerta(noticia, "todos_modelos_falharam")
    return noticia


def _call_groq(payload: Dict[str, Any], model_name: str) -> Optional[Dict[str, Any]]:
    """Chama a API da Groq para inferencia."""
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
            # backoff simples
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
        print(f"[Curadoria] Erro ao chamar OpenAI modelo {model_name}: {e}")
        return None


def main() -> None:
    # Teste rapido
    sample_noticia = {
        "title": "Exemplo de noticia sobre IA no Brasil",
        "source": "Google News",
        "link": "https://example.com/noticia",
        "content": "Uma nova inteligencia artificial foi anunciada hoje, prometendo revolucionar o mercado de tecnologia.",
    }
    resultado = atribuir_metricas(sample_noticia)
    print("Resultado atribuicao:", json.dumps(resultado, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()