# Sessão — 13/08/2026 — Portal de Notícias IA (Gaveta de Notícias)

**Data:** 13/08/2026
**Modo:** PLAN MODE → BUILD MODE (aprovação do usuário)
**Projeto:** [[Spec - Portal de Notícias IA]] (v5.0)
**Pasta do projeto:** `C:\Users\Usuário\Documents\portal-ia-news`
**Ambiente:** [[Docker]] + localhost

---

## Objetivo da Sessão

Gerar a Spec v4 FINAL do **Portal de Notícias IA**, validar a viabilidade 100% gratuita (sem cartão), e receber a aprovação do usuário para iniciar o Build. Nesta sessão, o usuário **aprovou a Spec e uma refatoração completa da arquitetura** — migrando de [[FastAPI]]/vanilla JS para [[NestJS]]/[[Next.js]] com [[LangChain]]/[[LangGraph]] como framework de agentes.

---

## Decisões e Lógica

### Stack Técnica — APROVADA (refactor completo)

| Camada | Antes | Agora (decisão do usuário) |
|--------|-------|---------------------------|
| Frontend | Vanilla JS + HTML | **[[Next.js]]** (React, App Router, SSR) |
| Backend | [[FastAPI]] (Python) | **[[NestJS]]** (TypeScript, Node.js) |
| Agentes | Pipeline Python manual (run_pipeline) | **[[LangChain]] + [[LangGraph]]** (grafo orquestrado) |
| Infraestrutura | Scripts .bat | **[[Docker]]** (docker-compose) |
| Banco | [[SQLite]] direto | [[SQLite]] (WAL) via Docker volume |

> **Pasta do projeto confirmada:** `C:\Users\Usuário\Documents\portal-ia-news`
> **Ambiente inicial:** localhost via `docker-compose up`

### MVP 100% Gratuito (decisão confirmada)

- DeepL Free `:fx` (500K chars/mês, sem cartão) — trial Pro 30 dias → cancelar antes de 12/09/2026 → degrada para Free permanente.
- NVIDIA NIM (sem cartão, 40 RPM free tier).
- Groq (sem cartão, fallback de curadoria).
- Google News RSS + feeds RSS (sem API key).
- **Azure F0 e Google v2 → v1** (exigem cartão para verificação).

### Viabilidade Estimada

- Gargalo = DeepL Free (500K chars/mês).
- Com langdetect (~30% PT) + cache (~15%) + conteúdo sob demanda:
  - **Confortável:** 25–30 notícias/dia.
  - **Sweet spot:** 30–40 notícias/dia.
  - **Teto (sem conteúdo integral):** ~50 notícias/dia.

### Curadoria e Fontes

- [[NVIDIA NIM]] `Nemotron 3.5 Lightning` via [[LangChain]] `ChatOpenAI` (OpenAI-compatible).
- Cadeia fallback: Nemotron 3.5 → Llama 3.1 8B → Groq Llama 3.3 70B.
- Anti-429: serializado, sleep, tenacity, Retry-After, `ALERTA.txt`.
- Categorias (8): Modelos, Produtos, Negócios, Pesquisa, Regulamentação, Hardware, Open Source, Startups.
- Fontes nacionais PT: G1 Tecnologia + Google News RSS pt-BR (tolerância a falha).

### Tradução

- [[DeepL]] Free (primária) → mensagem didática (fallback MVP).
- v1: DeepL → Azure F0 (2M chars) → Google v2 (500K) → mensagem didática.
- Cache sha256; `langdetect` antes de traduzir; guardrail <15%/<5%.
- DeepL SDK oficial (`deepl.DeepLClient(auth_key)`) — detecta Free pela chave `:fx`.
- Rate limit por IP no conteúdo sob demanda: `RATE_LIMIT_CONTEUDO_DIA=50`.

### Agentes via [[LangGraph]]

- Grafo `StateGraph` com 3 nós: `discovery` → `curadoria` → `traducao`.
- Estado compartilhado (`PipelineState`) com Pydantic models.
- [[LangChain]] `@tool` para descoberta; `ChatOpenAI` para curadoria; SDK DeepL para tradução.

### Operação

- Portas: backend 8000, frontend 3000.
- Coleta 03:00 (prod), APScheduler 03:30 (dev).
- Retry no boot se máquina desligada; senão pula o dia.
- Limpeza automática 30 dias.
- Admin stats com Basic Auth (senha no `.env`).

---

## Snippets de Código

### Estrutura do Monorepo

```
portal-ia-news/
├── frontend/                      # [[Next.js]]
│   ├── app/
│   │   ├── page.tsx               # feed gaveta
│   │   ├── noticia/[id]/page.tsx  # página notícia
│   │   └── layout.tsx
│   ├── components/
│   │   ├── NewsCard.tsx
│   │   ├── InfiniteScroll.tsx
│   │   └── CategoryBadge.tsx
│   ├── lib/api.ts
│   ├── next.config.js
│   └── package.json
├── backend/                       # [[NestJS]]
│   ├── src/
│   │   ├── main.ts
│   │   ├── app.module.ts
│   │   ├── noticias/
│   │   │   ├── noticias.controller.ts
│   │   │   ├── noticias.service.ts
│   │   │   └── noticias.module.ts
│   │   ├── admin/
│   │   ├── health/
│   │   └── database/
│   └── package.json
├── agents/                        # [[LangChain]] + [[LangGraph]]
│   ├── src/
│   │   ├── graph.py               # grafo de orquestração
│   │   ├── state.py
│   │   ├── config.py
│   │   ├── models.py
│   │   └── nodes/
│   │       ├── discovery.py
│   │       ├── curadoria.py
│   │       └── traducao.py
│   ├── requirements.txt
│   └── tests/
├── docker-compose.yml
├── .env
├── .env.example
├── .gitignore
└── README.md
```

### Grafo [[LangGraph]]

```python
# agents/src/graph.py
from langgraph.graph import StateGraph, END
from agents.src.state import PipelineState
from agents.src.nodes.discovery import discovery_node
from agents.src.nodes.curadoria import curadoria_node
from agents.src.nodes.traducao import traducao_node

def build_graph():
    graph = StateGraph(PipelineState)
    graph.add_node("discovery", discovery_node)
    graph.add_node("curadoria", curadoria_node)
    graph.add_node("traducao", traducao_node)

    graph.set_entry_point("discovery")
    graph.add_edge("discovery", "curadoria")
    graph.add_conditional_edges(
        "curadoria",
        lambda state: "traducao" if state["aprovadas"] else END,
    )
    graph.add_edge("traducao", END)

    return graph.compile()
```

### Docker Compose

```yaml
# docker-compose.yml
version: "3.9"

services:
  backend:
    build: ./backend
    ports:
      - "8000:8000"
    volumes:
      - ./data:/app/data
      - ./.env:/app/.env:ro
    depends_on:
      - agents

  frontend:
    build: ./frontend
    ports:
      - "3000:3000"
    environment:
      - NEXT_PUBLIC_API_URL=http://backend:8000
    depends_on:
      - backend

  agents:
    build: ./agents
    volumes:
      - ./data:/app/data
      - ./.env:/app/.env:ro
```

### Cadeia de Tradução — MVP (sem cartão)

```python
# agents/src/nodes/traducao.py (esquema)
import deepl
from langchain_core.tools import tool

@tool
def traduzir_texto(texto: str, langdetect_result: str) -> str:
    """Traduz texto para PT-BR. Se já for PT, retorna sem traduzir."""
    if langdetect_result == "pt":
        return texto

    cache_key = _cache_sha256(texto)
    cached = _buscar_cache(cache_key)
    if cached:
        return cached

    try:
        translator = deepl.DeepLClient(settings.DEEPL_API_KEY)  # chave :fx
        result = translator.translate_text(texto, target_lang="PT-BR")
        _salvar_cache(cache_key, str(result))
        return str(result)
    except Exception as e:
        logger.warning(f"DeepL falhou: {e}. Usando fallback didático.")

    return _mensagem_didatica(texto, langdetect_result)
```

---

## Próximos Passos

1. [[devops]]: criar monorepo `C:\Users\Usuário\Documents\portal-ia-news`, `docker-compose.yml`, `.env`, `.gitignore`, `git init`.
2. [[backend]]: scaffold [[NestJS]] + módulos (noticias, admin, health) + SQLite + rotas.
3. [[engenheiro_ia]]: validação [[NVIDIA NIM]] (30–35 notícias) → [[LangGraph]] grafo → agentes (discovery, curadoria, tradução).
4. [[frontend]]: scaffold [[Next.js]] + componentes (NewsCard, InfiniteScroll) + feed gaveta + páginas.
5. [[qa]]: testes completos (agentes, backend, frontend, Docker, integração).
6. [[devops]]: agendamento, logs, deploy.
7. [[agente_obsidian]]: documentar cada etapa.

---

## Referências

- [[Spec - Portal de Notícias IA]] (v5.0)
- [[techlead]] — [[Configuração do Obsidian]] — [[Conexão OpenCode e Obsidian]]
- [[Arquitetura de Multiagentes]] — [[Projeto SuperVibeCode]]
- [[NVIDIA NIM]] — [[DeepL]] — [[Groq]] — [[LangChain]] — [[LangGraph]]
- [[NestJS]] — [[Next.js]] — [[SQLite]] — [[Docker]] — [[PostgreSQL]]
- [[Google News RSS]] — [[langdetect]] — [[Pydantic]] — [[APScheduler]]
