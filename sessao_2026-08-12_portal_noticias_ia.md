# Sessão — 12/08/2026 — Portal de Notícias IA (Gaveta de Notícias)

**Data:** 12/08/2026
**Modo:** PLAN MODE → BUILD MODE (aprovação em 13/08)
**Projeto:** [[Spec - Portal de Notícias IA]]
**Pasta do projeto:** `C:\Users\Usuário\Documents\portal-ia-news`
**Ambiente:** [[Docker]] + localhost

---

## Objetivo da Sessão

Conduzir a primeira sessão de planejamento do **Portal de Notícias IA** — definir conceito, stack técnica, agentes, e preparar a Spec para aprovação do usuário. Sessão em **PLAN MODE**: nenhum código é escrito até aprovação final.

---

## Decisões e Lógica

### Conceito do Produto (aprovado)

- Portal de notícias IA/Inovação em formato "gaveta": feed vertical com scroll infinito.
- Card → clique → página com **conteúdo integral traduzido PT-BR** + botão **"Ver original"**.
- MVP: 20–30 notícias/dia; v1: ~150 notícias/dia.

### Decisões de Stack (planejadas — anteriores ao refactor)

- Tradução: [[DeepL API]] (primária) → fallback didático (pipeline nunca quebra).
- Curadoria: [[NVIDIA NIM]] (meta/llama-3.3-70b-instruct → Nemotron → Groq).
- Backend proposto: [[FastAPI]] + [[SQLite]] (WAL). Frontend: vanilla JS.
- Agendamento: [[APScheduler]] 3.11.3 (dev) / [[Windows Task Scheduler]] (prod).

### Decisões Confirmadas em 13/08 (Refactor de Arquitetura)

> **Nota:** Na sessão seguinte (13/08), o usuário aprovou uma refatoração completa da stack:
> - Frontend → [[Next.js]] (React, App Router)
> - Backend → [[NestJS]] (TypeScript, Node.js)
> - Agentes → [[LangChain]] + [[LangGraph]] (pipeline orquestrado via grafo)
> - Infraestrutura → [[Docker]] (docker-compose) para ambiente local
> - Banco → [[SQLite]] (WAL) via Docker volume (ou [[PostgreSQL]] containerizado)
>
> A pasta do projeto foi confirmada em: **`C:\Users\Usuário\Documents\portal-ia-news`**
>
> Estas decisões substituem todas as referências a FastAPI, vanilla JS e pipeline manual.

### Relatórios do [[engenheiro_ia]] (2 entregues)

- **Relatório 1:** Arquitetura — 3 agentes = 3 módulos; stack e estrutura de pastas; riscos (DeepL quota, 403, encoding, dedup, custo LLM).
- **Relatório 2:** Problemas + NVIDIA — solução DeepL free tier (langdetect + cache + guardrail); solução scraping 403 (User-Agent, tenacity, degradação parcial); solução encoding Windows (PYTHONUTF8); stack final com versões pinadas.

### Decisões de Produto

- Copyright: opção A (projeto interno, não publicado).
- 0 botão manual de coleta.
- Health check + admin stats (Basic Auth).
- Limpeza 30 dias; README completo.

---

## Próximos Passos (após aprovação — 13/08)

1. ~~Atualizar Spec com decisões finais~~ → **Feito (v4.3 → v5.0 com refactor)**
2. ~~Criar pasta do projeto~~ → `C:\Users\Usuário\Documents\portal-ia-news`
3. [[devops]]: setup [[Docker]] + monorepo + `docker-compose.yml`
4. [[backend]]: scaffold [[NestJS]] + módulos + SQLite + rotas
5. [[engenheiro_ia]]: validação NVIDIA → [[LangGraph]] grafo → agentes
6. [[frontend]]: scaffold [[Next.js]] + componentes + feed gaveta
7. [[qa]]: testes completos
8. [[agente_obsidian]]: documentar cada etapa

---

## Referências

- [[Spec - Portal de Notícias IA]] (v5.0 — refactor)
- [[techlead]] — [[Configuração do Obsidian]] — [[Conexão OpenCode e Obsidian]]
- [[Arquitetura de Multiagentes]] — [[Projeto SuperVibeCode]]
- [[NVIDIA NIM]] — [[DeepL]] — [[Groq]] — [[LangChain]] — [[LangGraph]]
- [[NestJS]] — [[Next.js]] — [[SQLite]] — [[Docker]]
