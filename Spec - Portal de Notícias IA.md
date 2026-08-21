# Spec — Portal de Notícias IA (Gaveta de Notícias) — v5.0

**Data:** 13/08/2026 (atualizado com nova arquitetura)
**Status:** v5.0 — ARQUITETURA REFACTORIZADA — Next.js + NestJS + LangChain/LangGraph — APROVADA PELO USUÁRIO em 13/08/2026.
**Responsável:** [[techlead]]
**Pasta do projeto:** `C:\Users\Usuário\Documents\portal-ia-news`
**Ambiente inicial:** [[Docker]] + localhost
**Versionamento:** [[Git]] (branch principal `main`); monorepo com `frontend/`, `backend/`, `agents/`.

## 1. Objetivo

Portal de notícias sobre **[[IA]] e Inovação** no formato "gaveta": feed vertical com scroll infinito. Card (imagem, título traduzido, resumo traduzido, fonte, data, categoria, score) → clique → página com **conteúdo integral do artigo traduzido para PT-BR** + botão **"Ver original"**.

**Faseamento (decisão do usuário):**
- **MVP (prioridade inicial):** validação e coleta de **30–35 notícias/dia**, **100% gratuito e sem cartão** (DeepL Free + NVIDIA + RSS). Se ficar bom → escalonar.
- **v1:** volume maior (~150 notícias/dia), com cartão para habilitar Azure F0 (2M chars) + Google v2 (500K) + Google Custom Search.

## 2. Decisões de Arquitetura (atualizadas — 13/08/2026)

### 2.1 Novos Frameworks (decisão do usuário)

| Camada | Antes (v4) | Agora (v5) |
|--------|-----------|------------|
| Frontend | Vanilla JS + HTML/CSS | [[Next.js]] (React, SSR/SSG, App Router) |
| Backend | [[FastAPI]] (Python) | [[NestJS]] (TypeScript, Node.js) |
| Agentes | Pipeline Python manual | [[LangChain]] + [[LangGraph]] (Python) |
| Orquestração | `run_pipeline.py` monolítico | Grafo [[LangGraph]] com nós dedicados |

### 2.2 Infraestrutura

- **Docker** obrigatório para ambiente local (localhost).
- `docker-compose.yml` na raiz do projeto com serviços: `backend` ([[NestJS]]), `frontend` ([[Next.js]]), e opcionalmente `agents` (Python sidecar).
- **Banco de dados:** [[SQLite]] (WAL) via volume Docker persistido, ou [[PostgreSQL]] containerizado (decisão final no build).
- Portas: backend `8000`, frontend `3000`.

### 2.3 Organização do Monorepo

```
portal-ia-news/                    # raiz do projeto
├── frontend/                      # [[Next.js]] (App Router)
│   ├── app/
│   │   ├── page.tsx               # feed gaveta (scroll infinito)
│   │   ├── noticia/[id]/page.tsx  # página da notícia
│   │   ├── secao/parciais/page.tsx
│   │   └── layout.tsx
│   ├── components/
│   │   ├── NewsCard.tsx
│   │   ├── InfiniteScroll.tsx
│   │   └── CategoryBadge.tsx
│   ├── lib/
│   │   └── api.ts                 # fetch helper (chamadas ao backend)
│   ├── public/
│   ├── next.config.js
│   ├── tailwind.config.js
│   ├── package.json
│   └── tsconfig.json
├── backend/                       # [[NestJS]] (TypeScript)
│   ├── src/
│   │   ├── main.ts
│   │   ├── app.module.ts
│   │   ├── noticias/
│   │   │   ├── noticias.controller.ts
│   │   │   ├── noticias.service.ts
│   │   │   └── noticias.module.ts
│   │   ├── admin/
│   │   │   ├── admin.controller.ts
│   │   │   └── admin.service.ts
│   │   ├── health/
│   │   │   ├── health.controller.ts
│   │   │   └── health.module.ts
│   │   └── database/
│   │       ├── database.service.ts
│   │       └── migrations/
│   ├── nest-cli.json
│   ├── package.json
│   └── tsconfig.json
├── agents/                        # [[LangChain]] + [[LangGraph]] (Python)
│   ├── src/
│   │   ├── __init__.py
│   │   ├── graph.py               # [[LangGraph]] — grafo de orquestração
│   │   ├── nodes/
│   │   │   ├── discovery.py       # Agente de Descoberta (RSS feeds)
│   │   │   ├── curadoria.py       # Agente de Curadoria (NVIDIA NIM via [[LangChain]])
│   │   │   └── traducao.py        # Agente de Tradução (DeepL Free)
│   │   ├── state.py               # Estado compartilhado do grafo
│   │   ├── config.py              # Settings + .env
│   │   └── models.py              # [[Pydantic]] schemas (noticia, curadoria)
│   ├── skills/
│   │   └── skill_coleta_noticias.md
│   ├── tests/
│   ├── requirements.txt
│   └── pyproject.toml
├── docker-compose.yml
├── .env                           # chaves (não versionado)
├── .env.example
├── .gitignore
├── README.md
└── AGENTS.md                      # documentação dos agentes
```

## 3. Agentes — [[LangChain]] + [[LangGraph]]

### 3.1 Arquitetura do Grafo

O pipeline de coleta é modelado como um **[[LangGraph]]** `StateGraph` com nós sequenciais e condicionais:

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

### 3.2 Agente de Descoberta (`discovery.py`)

- Google News RSS + feeds RSS das fontes configuradas (`feedparser`).
- `Trafilatura` para extração de conteúdo integral + imagem.
- `requests` com User-Agent realista, timeouts, tenacity (sem retry para 403/404), isolamento por fonte.
- Dedup por GUID/URL.
- **Tool [[LangChain]]:** `@tool` decorador para expor funções de descoberta.

### 3.3 Agente de Curadoria (`curadoria.py`)

- [[LangChain]] `ChatOpenAI` com `base_url=https://integrate.api.nvidia.com/v1` (OpenAI-compatible).
- [[NVIDIA NIM]] `nvidia/nemotron-3.5-lightning-30b-a3b` — function calling via `tool_choice="auto"`.
- Cadeia de fallback: Nemotron 3.5 Lightning → `meta/llama-3.1-8b-instruct` → Groq `llama-3.3-70b-versatile`.
- Anti-429: serializado (concorrência 1), sleep 1,5–2,5s, tenacity backoff, `Retry-After`.
- Campos: `relevancia` (0–1), `categoria` (8 categorias), `razao`. Validação [[Pydantic]].

### 3.4 Agente de Tradução (`traducao.py`)

- Cadeia MVP (0 cartões): **DeepL Free (primária)** → **mensagem didática** (fallback).
- Cadeia v1: DeepL → Azure F0 → Google v2 → mensagem didática.
- `langdetect` antes de traduzir (PT não gasta crédito).
- Cache `traducoes_cache` (sha256). Priorização P1 título, P2 resumo, P3 conteúdo sob demanda.
- Guardrail: <15% cota → só P1+P2; <5% → só P1.
- **DeepL SDK oficial** (`deepl.DeepLClient(auth_key)`): detecta Free pela chave `:fx`. `target_lang="PT-BR"`.

## 4. Backend — [[NestJS]]

### 4.1 Contratos de API

| Rota | Método | Descrição |
|------|--------|-----------|
| `/` | GET | Health check (status BD + última coleta) |
| `/api/noticias` | GET | Feed paginado (`?page=1&limite=15`) |
| `/api/noticia/:id` | GET | Notícia completa (tradução sob demanda, cache) |
| `/api/health` | GET | Status BD + última coleta |
| `/api/admin/stats` | GET | Stats por categoria/fonte/dia + consumo DeepL (Basic Auth) |
| `/noticia/:id` | GET | Página renderizada (SSR via Next.js) |
| `/secao/parciais` | GET | Seção de notícias parciais |
| `/api/scrape` | — | **NÃO implementado** (sem botão manual) |

### 4.2 Banco de Dados

- **[[SQLite]] (WAL)** no MVP — volume Docker persistido.
- Tabela `noticias`: `id`, `guid` UNIQUE, `titulo_original`, `titulo_pt`, `resumo_original`, `resumo_pt`, `conteudo_original`, `conteudo_pt`, `url_original`, `fonte`, `imagem`, `autor`, `categoria`, `data_publicacao`, `data_coleta`, `relevancia`, `traduzido`, `parcial`, `qualidade_extracao`.
- Tabela `traducoes_cache`: `hash_origem` PK, `texto_original`, `texto_pt`, `provedor`, `data`.
- Tabela `controle_consumo`: `ano_mes`, `provedor`, `caracteres`, `limite`.
- Limpeza automática: notícias > 30 dias.
- Dedup: `guid` + `url_original` UNIQUE.

### 4.3 Módulos [[NestJS]]

- `NoticiasModule` — controller + service (CRUD, paginação, tradução sob demanda).
- `AdminModule` — stats, consumo DeepL (Basic Auth via `.env` `ADMIN_SENHA`).
- `HealthModule` — health check (BD + última coleta).
- `DatabaseModule` — conexão SQLite via `better-sqlite3` ou `typeorm`.

## 5. Frontend — [[Next.js]]

- **App Router** (pastas em `app/`).
- Feed gaveta com scroll infinito via `IntersectionObserver` + SWR/React Query para fetch incremental.
- Componentes: `NewsCard`, `InfiniteScroll`, `CategoryBadge`.
- Tema: design limpo, responsivo, acessível (sem dependência de framework CSS pesado — Tailwind CSS opção).
- Página da notícia: conteúdo integral traduzido + botão "Ver original" + aviso se parcial.

## 6. Decisões do Usuário (consolidadas)

- **Chaves:** NVIDIA ✅ (`.env` local); **DeepL Free ✅** (chave `:fx`, trial 30 dias — agendar cancelamento antes de 12/09/2026); **Groq ✅** (fallback). Azure/Google = v1 (com cartão). Nenhuma chave versionada.
- **Escopo MVP:** 30–35 notícias/dia, 100% gratuito, 0 cartões. Teto configurável via `MVP_LIMITE_NOTICIAS`.
- **Idioma:** PT-BR. Categorias: Modelos, Produtos, Negócios, Pesquisa, Regulamentação, Hardware, Open Source, Startups.
- **Agendamento:** coleta 03:00 (prod); APScheduler dev 03:30; retry no boot se máquina desligada; sem botão manual.
- **Operação:** Docker localhost; logs arquivo + console; limpeza 30 dias; health check obrigatório; admin com senha; README completo.
- **Qualidade:** QA em todas as etapas; engenheiro valida saída JSON NVIDIA antes de implementar.
- **Fallback:** arquivo `ALERTA.txt` (append com timestamp) + console.
- **Fontes nacionais PT:** G1 Tecnologia + Google News RSS pt-BR no MVP.
- **DeepL:** chave `:fx` → trial Pro 30 dias → cancelar antes de 12/09 → degrada para Free permanente.

## 7. Docker Compose

```yaml
# docker-compose.yml
version: "3.9"

services:
  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile
    ports:
      - "8000:8000"
    volumes:
      - ./data:/app/data          # SQLite persistido
      - ./.env:/app/.env:ro
    environment:
      - NODE_ENV=development
    depends_on:
      - agents

  frontend:
    build:
      context: ./frontend
      dockerfile: Dockerfile
    ports:
      - "3000:3000"
    environment:
      - NEXT_PUBLIC_API_URL=http://backend:8000
    depends_on:
      - backend

  agents:
    build:
      context: ./agents
      dockerfile: Dockerfile
    volumes:
      - ./data:/app/data
      - ./.env:/app/.env:ro
    environment:
      - PYTHONUNBUFFERED=1
```

## 8. Dependências Externas

### Backend ([[NestJS]])
- Node.js 20+ / TypeScript 5+
- `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`
- `better-sqlite3` ou `typeorm` + `sqlite3`
- `class-validator`, `class-transformer`
- `@nestjs/config` (variáveis de ambiente)

### Frontend ([[Next.js]])
- Next.js 14+ (App Router)
- React 18+
- `swr` ou `@tanstack/react-query` (fetch de dados)
- Tailwind CSS (opcional, mas recomendado)

### Agentes ([[LangChain]] + [[LangGraph]])
- Python 3.11+
- `langchain`, `langchain-openai`, `langgraph`
- `feedparser`, `trafilatura`, `requests`, `tenacity`
- `deepl` (SDK oficial), `langdetect`
- `pydantic`

## 9. Testes Esperados ([[qa]] — em todas as etapas)

1. **Agentes:** feeds OK; Trafilatura extrai; dedup GUID; isolamento por fonte; curadoria NVIDIA via [[LangChain]] parse OK; batch sem 429; categorias; score; tradução PT-BR; langdetect pula PT; cache evita retradução; fallback DeepL→mensagem didática.
2. **Backend ([[NestJS]]):** endpoints CRUD; paginação; tradução sob demanda (rate limit por IP); health check; admin stats (Basic Auth); limpeza 30 dias.
3. **Frontend ([[Next.js]]):** feed gaveta carrega; scroll infinito funciona; página notícia com conteúdo integral; "Ver original"; responsividade mobile; 404 p/ id inexistente.
4. **[[Docker]]:** `docker-compose up` sobe todos os serviços; volumes persistem dados; variáveis de ambiente carregadas corretamente.
5. **Integração:** pipeline completo (coleta → curadoria → tradução → API → frontend); retry no boot; logs arquivo+console.

## 10. Passo a passo — Obter chaves

**MVP (agora):** chave **DeepL Free** (`:fx`, sem cartão) + NVIDIA (`nvapi-`, sem cartão) + Groq (sem cartão). Descoberta via RSS (sem API key).

**v1 (depois):** cadastrar cartão → Azure F0 + Google v2 + Google Custom Search.

*(Passo a passo detalhado para cada serviço — manter §9 da Spec v4.3 com as seções 9.1 DeepL, 9.2 Azure, 9.3 Google — unchanged)*

## 11. Pesquisa P4 — DeepL API Free

- Plano Free não está mais disponível para novos cadastros → roteado pelo trial Pro 30 dias.
- Cancelar trial antes de 12/09/2026 → degrada para Free permanente (500K chars/mês).
- Auth: `Authorization: DeepL-Auth-Key <chave>` (legacy via query-param retorna 403 desde jan/2026).
- SDK oficial detecta Free pela chave `:fx` — não usar `server_url`.
- Fallback se Free bloqueado: MyMemory (5K/dia) ou LibreTranslate self-hosted ([[Docker]]).

## 12. Responsáveis (Build Mode)

| Etapa | Subagente |
|---|---|
| Setup [[Docker]] + monorepo + ambientes | [[devops]] |
| Agentes ([[LangChain]]/[[LangGraph]]: descoberta, curadoria, tradução) | [[engenheiro_ia]] |
| Backend ([[NestJS]]: API, BD, tradução sob demanda, health, admin) | [[backend]] |
| Frontend ([[Next.js]]: feed gaveta, scroll infinito, páginas) | [[frontend]] |
| Validação e testes em todas as etapas | [[qa]] |
| Documentação de progresso | [[agente_obsidian]] |

## 13. Ordem de execução do Build

1. [[devops]]: criar monorepo `portal-ia-news`, `docker-compose.yml`, `.env`, `.gitignore`, `git init`.
2. [[backend]]: scaffold [[NestJS]], módulos (noticias, admin, health), SQLite, rotas.
3. [[engenheiro_ia]]: validação NVIDIA (30–35 notícias) → [[LangGraph]] grafo → agentes (discovery, curadoria, tradução).
4. [[frontend]]: scaffold [[Next.js]], componentes, feed gaveta, páginas.
5. [[qa]]: testes completos (agentes, backend, frontend, Docker, integração).
6. [[devops]]: agendamento, logs, deploy.
7. [[agente_obsidian]]: documentar cada etapa.

## 14. DeepL API Free (detalhes técnicos — da Spec v4.3)

*(Manter pesquisa completa da v4.3 — §13 original — sobre planos, chave `:fx`, trial Pro, cancelamento, changelog SDK, fallback MyMemory/LibreTranslate.)*
