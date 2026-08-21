@echo off
REM ============================================
REM run_coleta.bat — Executa o pipeline de coleta (Windows)
REM Portal de Notícias IA
REM ============================================

setlocal enabledelayedexpansion

set PROJECT_DIR=%~dp0..
set DATA_DIR=%PROJECT_DIR%\data
set LOG_DIR=%PROJECT_DIR%\logs
set TIMESTAMP=%date:~6,4%%date:~3,2%%date:~0,2%_%time:~0,2%%time:~3,2%%time:~6,2%
set LOG_FILE=%LOG_DIR%\coleta_%TIMESTAMP%.log

REM Códigos de saída: 0=sucesso, 1=fallback didático, 2=erro crítico
set EXIT_SUCCESS=0
set EXIT_FALLBACK=1
set EXIT_ERROR=2

REM Criar diretórios
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"

echo [%date% %time%] Iniciando pipeline de coleta...
echo [%date% %time%] Log: %LOG_FILE%

REM Verificar se Docker está rodando
docker info >nul 2>&1
if errorlevel 1 (
    echo [ERRO] Docker nao esta rodando. Inicie o Docker Desktop.
    exit /b 2
)

REM Carregar variáveis de ambiente do .env
if exist "%PROJECT_DIR%\.env" (
    for /f "tokens=1* delims==" %%a in ("%PROJECT_DIR%\env") do (
        if /i "%%a"=="NVIDIA_API_KEY" set NVIDIA_API_KEY=%%b
        if /i "%%a"=="DEEPL_API_KEY" set DEEPL_API_KEY=%%b
        if /i "%%a"=="GROQ_API_KEY" set GROQ_API_KEY=%%b
    )
)

REM Executar pipeline via Docker Compose
echo [%date% %time%] Executando pipeline dentro do container agents...

docker compose -f "%PROJECT_DIR%\docker-compose.yml" exec -T agents cmd /c "cd /app && python -m agents.graph run_pipeline" >> "%LOG_FILE%" 2>&1

set errorlevel=%errorlevel%

if %errorlevel% == %EXIT_SUCCESS% (
    REM Extrair resumo do log
    for /f "tokens=2 delims:" %%t in ('find "noticias processadas:" "%LOG_FILE%" 2^>nul') do set TOTAL=%%t
    for /f "tokens=2 delims:" %%c in ('find "com tradução completa:" "%LOG_FILE%" 2^>nul') do set COMPLETAS=%%c
    for /f "tokens=2 delims:" %%p in ('find "parciais:" "%LOG_FILE%" 2^>nul') do set PARCIAS=%%p
    echo [%date% %time%] Coletadas !TOTAL! notícias, !COMPLETAS! com tradução completa, !PARCIAS! parciais
    exit /b %EXIT_SUCCESS%
)

if %errorlevel% == %EXIT_FALLBACK% (
    echo [%date% %time%] Pipeline finalizado com fallbacks didáticos.
    exit /b %EXIT_FALLBACK%
)

echo [%date% %time%] Erro crítico durante execucao do pipeline.
exit /b %EXIT_ERROR%