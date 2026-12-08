# ==============================================================================
# EXECUTOR DOS TESTES DE DESEMPENHO E ESTRESSE (k6)
# Para rodar, abra o PowerShell nesta pasta e digite:  .\rodar-testes.ps1
#
# Estrutura de pastas:
#   testes\      -> Scripts k6 (.js) e config.js
#   relatorios\  -> Relatorios visuais (.html) gerados pelo Web Dashboard do k6
#   metricas\    -> Metricas em JSON (.json) para o relatorio final
# ==============================================================================

# 1. CONFIGURACAO DO AMBIENTE DE HOMOLOGACAO
$BASE_URL              = "http://10.0.9.211"
$GROUP                 = "01"

# Certificado valido (teste 3) e contas oficiais de teste (Grupo 01)
# (Todos os eventos dos testes 7, 8, 9, 10 e 11 sao criados automaticamente!)
$CERT_CODE             = "cert_yM6CsbGHjPnkevoCxMLU5Fen2KcPZZnw"
$ORG_EMAIL             = "teste.organizador01@ufc.br"
$ORG_PASS              = "zoci-midi-8776-vati"
$ADMIN_EMAIL           = "teste.admin@ufc.br"
$ADMIN_PASS            = "bure-romi-7449-luza"

# ==============================================================================
# NAO PRECISA MEXER DAQUI PARA BAIXO
# ==============================================================================

$DIR_TESTES     = "testes"
$DIR_RELATORIOS = "relatorios"
$DIR_METRICAS   = "metricas"

New-Item -ItemType Directory -Force -Path $DIR_RELATORIOS, $DIR_METRICAS | Out-Null

function Run-K6Test {
    param(
        [string]$Label,
        [string]$ScriptName,
        [string]$OutBaseName,
        [string[]]$ExtraArgs = @()
    )

    $scriptPath = Join-Path $DIR_TESTES $ScriptName
    $htmlOut    = Join-Path $DIR_RELATORIOS "relatorio-$OutBaseName.html"
    $jsonOut    = Join-Path $DIR_METRICAS   "metricas-$OutBaseName.json"

    Write-Host ""
    Write-Host ">>> Iniciando: $Label" -ForegroundColor Cyan
    Write-Host "    Painel em tempo real: http://localhost:5665" -ForegroundColor Gray

    $env:K6_WEB_DASHBOARD        = "true"
    $env:K6_WEB_DASHBOARD_PERIOD = "1s"
    $env:K6_WEB_DASHBOARD_EXPORT = $htmlOut

    $argsList = @("run", "-e", "BASE_URL=$BASE_URL", "--summary-export=$jsonOut") + $ExtraArgs + @($scriptPath)
    & k6 @argsList

    Write-Host ""
    Write-Host ">>> Finalizado!" -ForegroundColor Green
    Write-Host "    Relatorio HTML : $htmlOut" -ForegroundColor Gray
    Write-Host "    Metricas JSON  : $jsonOut" -ForegroundColor Gray
}

while ($true) {
    Write-Host ""
    Write-Host "======================================================" -ForegroundColor Yellow
    Write-Host "   TESTES DE DESEMPENHO E ESTRESSE - EVENTOS UFC" -ForegroundColor Yellow
    Write-Host "   Servidor: $BASE_URL | Grupo: $GROUP" -ForegroundColor Gray
    Write-Host "======================================================" -ForegroundColor Yellow
    Write-Host "  [0]  PASSO INICIAL: Criar 50 usuarios e checar servidor"
    Write-Host "  [1]  CT-EST-01: Listagem de eventos (50 usuarios)"
    Write-Host "  [2]  CT-EST-02: Carga pesada (1.000 usuarios por 10 min)"
    Write-Host "  [3]  CT-EST-03: Validar certificado (30 usuarios)"
    Write-Host "  [4]  CT-EST-04: Testar bloqueio Rate Limiter (HTTP 429)"
    Write-Host "  [5]  CT-EST-05: Saude (/health e /api/v1) durante estresse"
    Write-Host "  [6]  CT-EST-06: Pico de Login (50 usuarios)"
    Write-Host "  [7]  CT-EST-07: Disputa de 30 vagas (50 usuarios)"
    Write-Host "  [8]  CT-EST-08: Inscricao duplicada (10 tentativas)"
    Write-Host "  [9]  CT-EST-09: Pico de Check-in (50 usuarios)"
    Write-Host "  [10] CT-EST-10: Check-in duplicado (10 tentativas)"
    Write-Host "  [11] CT-EST-11: Emitir 50 certificados em lote"
    Write-Host "  [12] CT-EST-12: Relatorios do Admin (20 usuarios)"
    Write-Host "  [Q]  Sair"
    Write-Host "======================================================" -ForegroundColor Yellow

    $choice = Read-Host "Digite o numero do teste que deseja rodar"

    switch ($choice.ToUpper()) {
        "0"  { Run-K6Test "Passo Inicial (50 usuarios)" "00-setup-usuarios.js" "00-setup" @("-e", "GROUP=$GROUP", "-e", "TOTAL_USERS=50") }
        "1"  { Run-K6Test "CT-EST-01" "ct-est-01-carga-50vus-eventos.js" "ct-est-01" }
        "2"  { Run-K6Test "CT-EST-02" "ct-est-02-carga-sustentada-1000vus.js" "ct-est-02" }
        "3"  { Run-K6Test "CT-EST-03" "ct-est-03-validacao-certificados-30vus.js" "ct-est-03" @("-e", "CERT_CODE=$CERT_CODE") }
        "4"  { Run-K6Test "CT-EST-04" "ct-est-04-rate-limiter.js" "ct-est-04" }
        "5"  { Run-K6Test "CT-EST-05" "ct-est-05-disponibilidade-saude-estresse.js" "ct-est-05" }
        "6"  { Run-K6Test "CT-EST-06" "ct-est-06-pico-login-50vus.js" "ct-est-06" @("-e", "GROUP=$GROUP") }
        "7"  { Run-K6Test "CT-EST-07" "ct-est-07-inscricao-concorrencia-vagas.js" "ct-est-07" @("-e", "GROUP=$GROUP", "-e", "ORG_EMAIL=$ORG_EMAIL", "-e", "ORG_PASS=$ORG_PASS", "-e", "MAX_SEATS=30") }
        "8"  { Run-K6Test "CT-EST-08" "ct-est-08-inscricao-duplicada.js" "ct-est-08" @("-e", "GROUP=$GROUP", "-e", "ORG_EMAIL=$ORG_EMAIL", "-e", "ORG_PASS=$ORG_PASS", "-e", "USER_INDEX=1") }
        "9"  { Run-K6Test "CT-EST-09" "ct-est-09-pico-auto-checkin.js" "ct-est-09" @("-e", "GROUP=$GROUP", "-e", "ORG_EMAIL=$ORG_EMAIL", "-e", "ORG_PASS=$ORG_PASS") }
        "10" { Run-K6Test "CT-EST-10" "ct-est-10-auto-checkin-duplicado.js" "ct-est-10" @("-e", "GROUP=$GROUP", "-e", "ORG_EMAIL=$ORG_EMAIL", "-e", "ORG_PASS=$ORG_PASS", "-e", "USER_INDEX=1") }
        "11" { Run-K6Test "CT-EST-11" "ct-est-11-emissao-certificados-lote.js" "ct-est-11" @("-e", "GROUP=$GROUP", "-e", "ORG_EMAIL=$ORG_EMAIL", "-e", "ORG_PASS=$ORG_PASS", "-e", "EXPECTED_CERTIFICATES=50") }
        "12" { Run-K6Test "CT-EST-12" "ct-est-12-relatorios-administrativos.js" "ct-est-12" @("-e", "ADMIN_EMAIL=$ADMIN_EMAIL", "-e", "ADMIN_PASS=$ADMIN_PASS") }
        "Q"  { break }
        default { Write-Host "Opcao invalida. Digite um numero de 0 a 12 ou Q." -ForegroundColor Red }
    }
}
