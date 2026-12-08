# ==============================================================================
# EXECUTOR SIMPLES DOS TESTES (PowerShell)
# Para rodar, abra o PowerShell nesta pasta e digite:  .\rodar-testes.ps1
# ==============================================================================

# 1. PREENCHA AQUI OS DADOS DO SISTEMA DE HOMOLOGACAO:
$BASE_URL              = "http://10.0.9.211"   # Endereco do sistema (dado pelo professor)
$GROUP                 = "01"                  # Numero do seu grupo (01 a 06)

# IDs dos eventos criados no sistema para os testes:
$EVENT_VAGAS_30_ID     = "2"                   # Evento com 30 vagas (para o teste 7)
$EVENT_DUPLICIDADE_ID  = "3"                   # Evento aberto (para o teste 8)
$EVENT_CHECKIN_50_ID   = "4"                   # Evento com 50 inscritos (para os testes 9 e 11)
$EVENT_CHECKIN_DUP_ID  = "5"                   # Evento com 1 inscrito (para o teste 10)

# Tokens, codigos e senhas (pegue no sistema antes de rodar os testes que precisam):
$CHECKIN_TOKEN         = "SEU_TOKEN_PRESENCA"  # Token/QR Code de presenca (testes 9 e 10)
$CERT_CODE             = "SEU_CODIGO_CERT"     # Codigo de 1 certificado valido (teste 3)
$ORG_EMAIL             = "organizador@ufc.br"  # E-mail do organizador (teste 11)
$ORG_PASS              = "SENHA_ORGANIZADOR"   # Senha do organizador (teste 11)
$ADMIN_EMAIL           = "admin@ufc.br"        # E-mail do admin (teste 12)
$ADMIN_PASS            = "SENHA_ADMIN"         # Senha do admin (teste 12)

# ==============================================================================
# NAO PRECISA MEXER DAQUI PARA BAIXO
# ==============================================================================

function Run-K6Test {
    param(
        [string]$Label,
        [string]$Script,
        [string]$HtmlOut,
        [string]$JsonOut,
        [string[]]$ExtraArgs = @()
    )

    Write-Host ""
    Write-Host ">>> Iniciando: $Label" -ForegroundColor Cyan
    Write-Host "    Painel em tempo real: http://localhost:5665" -ForegroundColor Gray
    $env:K6_WEB_DASHBOARD = "true"
    $env:K6_WEB_DASHBOARD_PERIOD = "1s"
    $env:K6_WEB_DASHBOARD_EXPORT = $HtmlOut

    $argsList = @("run", "-e", "BASE_URL=$BASE_URL", "--summary-export=$JsonOut") + $ExtraArgs + @($Script)
    & k6 @argsList

    Write-Host ""
    Write-Host ">>> Finalizado! Relatorio salvo em: $HtmlOut" -ForegroundColor Green
    Write-Host "    (Voce pode abrir esse arquivo .html no navegador para ver os graficos)" -ForegroundColor Gray
}

while ($true) {
    Write-Host ""
    Write-Host "======================================================" -ForegroundColor Yellow
    Write-Host "   TESTES DE DESEMPENHO E ESTRESSE - EVENTOS UFC" -ForegroundColor Yellow
    Write-Host "   Servidor configurado: $BASE_URL" -ForegroundColor Gray
    Write-Host "======================================================" -ForegroundColor Yellow
    Write-Host "  [0]  PASSO INICIAL: Criar 50 usuarios e checar servidor"
    Write-Host "  [1]  CT-EST-01: Listagem de eventos (50 usuarios)"
    Write-Host "  [2]  CT-EST-02: Carga pesada (1.000 usuarios por 10 min)"
    Write-Host "  [3]  CT-EST-03: Validar certificado (30 usuarios)"
    Write-Host "  [5]  CT-EST-05: Saude (/health e /api) durante estresse"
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
        "0"  { Run-K6Test "Passo Inicial (50 usuarios)" "00-setup-usuarios.js" "relatorio-00-setup.html" "metricas-00-setup.json" @("-e", "GROUP=$GROUP", "-e", "TOTAL_USERS=50") }
        "1"  { Run-K6Test "CT-EST-01" "ct-est-01-carga-50vus-eventos.js" "relatorio-ct-est-01.html" "metricas-ct-est-01.json" }
        "2"  { Run-K6Test "CT-EST-02" "ct-est-02-carga-sustentada-1000vus.js" "relatorio-ct-est-02.html" "metricas-ct-est-02.json" }
        "3"  { Run-K6Test "CT-EST-03" "ct-est-03-validacao-certificados-30vus.js" "relatorio-ct-est-03.html" "metricas-ct-est-03.json" @("-e", "CERT_CODE=$CERT_CODE") }
        "5"  { Run-K6Test "CT-EST-05" "ct-est-05-disponibilidade-saude-estresse.js" "relatorio-ct-est-05.html" "metricas-ct-est-05.json" }
        "6"  { Run-K6Test "CT-EST-06" "ct-est-06-pico-login-50vus.js" "relatorio-ct-est-06.html" "metricas-ct-est-06.json" @("-e", "GROUP=$GROUP") }
        "7"  { Run-K6Test "CT-EST-07" "ct-est-07-inscricao-concorrencia-vagas.js" "relatorio-ct-est-07.html" "metricas-ct-est-07.json" @("-e", "GROUP=$GROUP", "-e", "EVENT_ID=$EVENT_VAGAS_30_ID", "-e", "MAX_SEATS=30") }
        "8"  { Run-K6Test "CT-EST-08" "ct-est-08-inscricao-duplicada.js" "relatorio-ct-est-08.html" "metricas-ct-est-08.json" @("-e", "GROUP=$GROUP", "-e", "EVENT_ID=$EVENT_DUPLICIDADE_ID", "-e", "USER_INDEX=1") }
        "9"  { Run-K6Test "CT-EST-09" "ct-est-09-pico-auto-checkin.js" "relatorio-ct-est-09.html" "metricas-ct-est-09.json" @("-e", "GROUP=$GROUP", "-e", "EVENT_ID=$EVENT_CHECKIN_50_ID", "-e", "CHECKIN_TOKEN=$CHECKIN_TOKEN") }
        "10" { Run-K6Test "CT-EST-10" "ct-est-10-auto-checkin-duplicado.js" "relatorio-ct-est-10.html" "metricas-ct-est-10.json" @("-e", "GROUP=$GROUP", "-e", "EVENT_ID=$EVENT_CHECKIN_DUP_ID", "-e", "CHECKIN_TOKEN=$CHECKIN_TOKEN", "-e", "USER_INDEX=1") }
        "11" { Run-K6Test "CT-EST-11" "ct-est-11-emissao-certificados-lote.js" "relatorio-ct-est-11.html" "metricas-ct-est-11.json" @("-e", "EVENT_ID=$EVENT_CHECKIN_50_ID", "-e", "ORG_EMAIL=$ORG_EMAIL", "-e", "ORG_PASS=$ORG_PASS", "-e", "EXPECTED_CERTIFICATES=50") }
        "12" { Run-K6Test "CT-EST-12" "ct-est-12-relatorios-administrativos.js" "relatorio-ct-est-12.html" "metricas-ct-est-12.json" @("-e", "ADMIN_EMAIL=$ADMIN_EMAIL", "-e", "ADMIN_PASS=$ADMIN_PASS") }
        "Q"  { break }
        default { Write-Host "Opcao invalida. Digite um numero de 0 a 12 ou Q." -ForegroundColor Red }
    }
}
