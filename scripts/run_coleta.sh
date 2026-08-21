#!/usr/bin/env bash
# ============================================
# run_coleta.sh — Executa o pipeline de coleta
# Portal de Notícias IA
# ============================================
# Uso (no host): ./scripts/run_coleta.sh
# Uso (no container): docker exec portal-agents python -m agents.graph run_pipeline
# ============================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
DATA_DIR="$PROJECT_DIR/data"
LOG_DIR="$PROJECT_DIR/logs"
LOG_FILE="$LOG_DIR/coleta_$(date +%Y%m%d_%H%M%S).log"

# Cores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log() {
    echo -e "${GREEN}[$(date '+%Y-%m-%d %H:%M:%S')]${NC} $1"
}

warn() {
    echo -e "${YELLOW}[$(date '+%Y-%m-%d %H:%M:%S')] ATENÇÃO: $1${NC}"
}

error() {
    echo -e "${RED}[$(date '+%Y-%m-%d %H:%M:%S')] ERRO: $1${NC}" >&2
}

# Código de saída: 0=sucesso, 1=fallback didático, 2=erro crítico
EXIT_SUCCESS=0
EXIT_FALLBACK=1
EXIT_ERROR=2

check_docker() {
    if ! docker info > /dev/null 2>&1; then
        error "Docker não está rodando. Inicie o Docker Desktop."
        exit $EXIT_ERROR
    fi
}

setup_dirs() {
    mkdir -p "$DATA_DIR" "$LOG_DIR"
    log "Diretórios criados: data/, logs/"
}

load_env() {
    if [ -f "$PROJECT_DIR/.env" ]; then
        set -a
        source "$PROJECT_DIR/.env"
        set +a
        log "Variáveis de ambiente carregadas do .env"
    else
        warn "Arquivo .env não encontrado em $PROJECT_DIR/.env"
    fi
}

check_containers() {
    if docker ps --format '{{.Names}}' | grep -q "portal-agents"; then
        log "Container portal-agents encontrado."
        return 0
    else
        warn "Container portal-agents não está rodando."
        return 1
    fi
}

run_in_container() {
    log "Executando pipeline de coleta dentro do container agents..."

    cd /app

    # Tenta executar via python -m agents.graph run_pipeline
    # Isso requer que agents/ tenha __init__.py e graph.py esteja em agents/graph.py
    # (volume mount ./agents/graph.py:/app/agents/graph.py garante isso)
    set +e
    docker compose -f "$PROJECT_DIR/docker-compose.yml" exec -T agents python -m agents.graph run_pipeline >> "$LOG_FILE" 2>&1
    RUN_EXIT=$?
    set -e

    if [ "$RUN_EXIT" -eq $EXIT_SUCCESS ]; then
        # Extrair dados do log para resumo
        total=$(grep -o "noticias processadas: [0-9]*" "$LOG_FILE" 2>/dev/null | grep -o '[0-9]*') || total=0
        completas=$(grep -o "Noticias completas: [0-9]*" "$LOG_FILE" 2>/dev/null | grep -o '[0-9]*') || completas=0
        paracias=$(grep -o "Parciais: [0-9]*" "$LOG_FILE" 2>/dev/null | grep -o '[0-9]*') || paracias=0
        log "Coletadas $total notícias, $completas com tradução completa, $parciais parciais"
        exit $EXIT_SUCCESS
    elif [ "$RUN_EXIT" -eq $EXIT_FALLBACK ]; then
        warn "Pipeline finalizado com fallbacks didáticos (cota exaurida ou modelos indisponíveis)."
        exit $EXIT_FALLBACK
    else
        error "Erro crítico durante execucao do pipeline. Verifique o log: $LOG_FILE"
        exit $EXIT_ERROR
    fi
}

run_on_host() {
    log "Executando pipeline de coleta no host..."
    cd "$PROJECT_DIR/agents"

    # Verificar se venv/environment existe
    if [ ! -d ".venv" ] && [ ! -d "venv" ]; then
        warn "Virtualenv não encontrado. Criando..."
        python -m venv .venv
        source .venv/bin/activate
        pip install -r requirements.txt 2>&1 | tail -5
    else
        if [ -d ".venv" ]; then
            source .venv/bin/activate
        else
            source venv/bin/activate
        fi
    fi

    # Carregar variáveis do .env
    load_env

    # Verificar dependências críticas
    python -c "import langgraph; print('langgraph OK')" 2>&1
    python -c "import feedparser; print('feedparser OK')" 2>&1
    python -c "import trafilatura; print('trafilatura OK')" 2>&1

    cd /app

    # Executar pipeline via python -m agents.graph run_pipeline
    set +e
    python -m agents.graph run_pipeline >> "$LOG_FILE" 2>&1
    RUN_EXIT=$?
    set -e

    if [ "$RUN_EXIT" -eq $EXIT_SUCCESS ]; then
        # Extrair dados do log para resumo
        total=$(grep -o "noticias processadas: [0-9]*" "$LOG_FILE" 2>/dev/null | grep -o '[0-9]*') || total=0
        completas=$(grep -o "Noticias completas: [0-9]*" "$LOG_FILE" 2>/dev/null | grep -o '[0-9]*') || completas=0
        paracias=$(grep -o "Parciais: [0-9]*" "$LOG_FILE" 2>/dev/null | grep -o '[0-9]*') || paracias=0
        log "Coletadas $total notícias, $completas com tradução completa, $parciais parciais"
        exit $EXIT_SUCCESS
    elif [ "$RUN_EXIT" -eq $EXIT_FALLBACK ]; then
        warn "Pipeline finalizado com fallbacks didáticos (cota exaurida ou modelos indisponíveis)."
        exit $EXIT_FALLBACK
    else
        error "Erro crítico durante execucao do pipeline. Verifique o log: $LOG_FILE"
        exit $EXIT_ERROR
    fi
}

show_status() {
    log "Status dos containers:"
    docker compose -f "$PROJECT_DIR/docker-compose.yml" ps
    echo ""
    log "Último log de coleta:"
    ls -lt "$LOG_DIR"/coleta_*.log 2>/dev/null | head -1
}

# Main
main() {
    log "=== Portal de Notícias IA — Coleta de Notícias ==="

    check_docker
    setup_dirs
    load_env

    case "${1:-auto}" in
        container|docker)
            if check_containers; then
                run_in_container
            else
                error "Container portal-agents não está rodando. Execute: docker compose up -d"
                exit 1
            fi
            ;;
        host|local)
            run_on_host
            ;;
        status)
            show_status
            ;;
        auto)
            # Auto-detect: preferir container se disponível
            if docker ps --format '{{.Names}}' | grep -q "portal-agents"; then
                log "Modo automático: executando via container Docker..."
                run_in_container
            else
                log "Modo automático: container não encontrado. Executando no host..."
                run_on_host
            fi
            ;;
        *)
            echo "Uso: $0 [container|host|status|auto]"
            echo "  container/docker — Executa dentro do container Docker"
            echo "  host/local       — Executa diretamente no host"
            echo "  status           — Mostra status dos containers"
            echo "  auto             — Auto-detecta (padrão)"
            exit 1
            ;;
    esac

    log "=== Coleta finalizada ==="
}

main "$@"