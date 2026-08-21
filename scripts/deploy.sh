#!/usr/bin/env bash
# ============================================
# deploy.sh — Script de deploy completo
# Portal de Notícias IA
# ============================================
# Uso: ./scripts/deploy.sh [dev|prod|stop|restart|logs|status]
# ============================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log() { echo -e "${GREEN}[$(date '+%H:%M:%S')]${NC} $1"; }
warn() { echo -e "${YELLOW}[$(date '+%H:%M:%S')] ⚠ $1${NC}"; }
error() { echo -e "${RED}[$(date '+%H:%M:%S')] ✗ $1${NC}" >&2; }
info() { echo -e "${BLUE}[$(date '+%H:%M:%S')] ℹ $1${NC}"; }

# Verificar .env
check_env() {
    if [ ! -f "$PROJECT_DIR/.env" ]; then
        warn "Arquivo .env não encontrado. Copiando de .env.example..."
        cp "$PROJECT_DIR/.env.example" "$PROJECT_DIR/.env"
        warn "Edite o arquivo .env com suas chaves de API antes de continuar."
        exit 1
    fi
}

# Criar diretório de dados
ensure_data() {
    mkdir -p "$PROJECT_DIR/data"
    log "Diretório de dados verificado."
}

# Deploy dev
deploy_dev() {
    log "=== Deploy DESENVOLVIMENTO ==="
    check_env
    ensure_data
    
    log "Construindo imagens..."
    docker compose -f "$PROJECT_DIR/docker-compose.yml" build
    
    log "Iniciando containers..."
    docker compose -f "$PROJECT_DIR/docker-compose.yml" up -d
    
    log "Aguardando health checks..."
    sleep 10
    
    log "Status:"
    docker compose -f "$PROJECT_DIR/docker-compose.yml" ps
    
    echo ""
    log "=== Stack rodando ==="
    info "Backend:  http://localhost:8000"
    info "Frontend: http://localhost:3001"
    info "Logs: docker compose logs -f"
}

# Deploy prod
deploy_prod() {
    log "=== Deploy PRODUÇÃO ==="
    check_env
    ensure_data
    
    log "Construindo imagens (produção)..."
    docker compose -f "$PROJECT_DIR/docker-compose.prod.yml" build
    
    log "Iniciando containers (produção)..."
    docker compose -f "$PROJECT_DIR/docker-compose.prod.yml" up -d
    
    log "Aguardando health checks..."
    sleep 15
    
    log "Status:"
    docker compose -f "$PROJECT_DIR/docker-compose.prod.yml" ps
    
    echo ""
    log "=== Stack de produção rodando ==="
    info "Backend:  http://localhost:8000"
    info "Frontend: http://localhost:3000"
}

# Parar tudo
stop_all() {
    log "Parando containers (dev)..."
    docker compose -f "$PROJECT_DIR/docker-compose.yml" down 2>/dev/null || true
    
    log "Parando containers (prod)..."
    docker compose -f "$PROJECT_DIR/docker-compose.prod.yml" down 2>/dev/null || true
    
    log "Todos os containers parados."
}

# Reiniciar
restart_all() {
    stop_all
    sleep 2
    deploy_dev
}

# Logs
show_logs() {
    local service="${1:-}"
    if [ -n "$service" ]; then
        docker compose -f "$PROJECT_DIR/docker-compose.yml" logs -f "$service"
    else
        docker compose -f "$PROJECT_DIR/docker-compose.yml" logs -f
    fi
}

# Status
show_status() {
    log "=== Status dos Containers ==="
    echo ""
    info "Dev:"
    docker compose -f "$PROJECT_DIR/docker-compose.yml" ps 2>/dev/null || warn "Nenhum container dev rodando."
    echo ""
    info "Prod:"
    docker compose -f "$PROJECT_DIR/docker-compose.prod.yml" ps 2>/dev/null || warn "Nenhum container prod rodando."
    echo ""
    info "Volumes:"
    docker volume ls | grep portal || warn "Nenhum volume encontrado."
}

# Migration (para quando o backend implementar)
run_migrate() {
    log "Executando migrations do banco..."
    docker compose -f "$PROJECT_DIR/docker-compose.yml" exec backend npm run migrate
}

# Seed (para quando o backend implementar)
run_seed() {
    log "Executando seed do banco..."
    docker compose -f "$PROJECT_DIR/docker-compose.yml" exec backend npm run seed
}

# Main
main() {
    case "${1:-help}" in
        dev)
            deploy_dev
            ;;
        prod)
            deploy_prod
            ;;
        stop)
            stop_all
            ;;
        restart)
            restart_all
            ;;
        logs)
            show_logs "${2:-}"
            ;;
        status)
            show_status
            ;;
        migrate)
            run_migrate
            ;;
        seed)
            run_seed
            ;;
        *)
            echo ""
            echo "Portal de Notícias IA — Scripts de Deploy"
            echo "=========================================="
            echo ""
            echo "Uso: $0 <comando>"
            echo ""
            echo "Comandos:"
            echo "  dev      — Deploy de desenvolvimento (hot-reload)"
            echo "  prod     — Deploy de produção (imagens otimizadas)"
            echo "  stop     — Parar todos os containers"
            echo "  restart  — Reiniciar stack completa"
            echo "  logs     — Ver logs (logs <serviço>)"
            echo "  status   — Status dos containers"
            echo "  migrate  — Executar migrations do banco"
            echo "  seed     — Popular banco com dados iniciais"
            echo ""
            ;;
    esac
}

main "$@"
