# Portal de Notícias IA

Agregador de notícias de tecnologia com curadoria por IA, tradução automática e feed infinito.

## Arquitetura

- **Frontend**: Next.js 14 (App Router) + Tailwind CSS
- **Backend**: NestJS + SQLite (sql.js)
- **Agentes**: Python + LangGraph + LangChain
- **IA**: GLM-5.2 via OpenCode Go (curadoria) + DeepL Free (tradução)
- **Infra**: Docker Compose (3 serviços: backend, frontend, agents)

## Fluxo do Pipeline

1. **Descoberta** — Coleta notícias de 8 feeds RSS (6 internacionais + 2 brasileiros)
2. **Curadoria** — GLM-5.2 classifica relevância (0-1), categoria e razão
3. **Tradução** — DeepL traduz para PT-BR (fallback: GLM-5.2 se DeepL falhar)
4. **Armazenamento** — SQLite persiste notícias processadas

## Setup

### Pré-requisitos
- Docker Desktop
- Chaves de API: OpenCode Go (GLM-5.2), DeepL Free

### Instalação

```bash
git clone https://github.com/SEU_USUARIO/portal-ia-news.git
cd portal-ia-news
cp .env.example .env
# Edite .env com suas chaves reais
docker compose up --build
```

### Acesso

- **Frontend**: http://localhost:3001
- **Backend API**: http://localhost:8000
- **Health Check**: http://localhost:8000/api/health
- **Notícias**: http://localhost:8000/api/noticias

## Branches

- **`dev`** — Desenvolvimento local (hot-reload, debug logs)
- **`main`** — Produção (deploy em servidor)

## API Endpoints

| Método | Rota | Descrição |
|--------|------|-----------|
| GET | /api/noticias | Feed paginado |
| GET | /api/noticia/:id | Notícia completa |
| GET | /api/health | Status do banco |
| GET | /secao/parciais | Notícias parciais |
| POST | /api/pipeline/full | Pipeline completo (auth) |

## Feeds RSS

### Internacionais
Google News AI, TechCrunch, The Verge, Ars Technica, BBC Technology, MIT Technology Review

### Brasileiros
Google News BR, G1 Tecnologia

## Categorias

Modelos, Produtos, Negócios, Pesquisa, Regulamentação, Hardware, Open Source, Startups

## Licença

MIT
