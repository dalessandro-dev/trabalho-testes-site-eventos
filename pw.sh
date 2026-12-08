# ==============================================================================
# Bateria de 12 Casos de Teste de Desempenho e Estresse (k6)
# Sistema de Eventos da UFC — Campus Itapajé
# Ordem de execução baseada em Prioridade (Alta -> Média -> Baixa) e dependências
# técnicas (Parte 2 do Plano de Testes).
# ==============================================================================

$env:K6_WEB_DASHBOARD="true"
$env:K6_WEB_DASHBOARD_PERIOD="1s"

# Parâmetros do ambiente de homologação (ajuste antes de executar)
$BASE_URL="http://10.0.9.211"
$GROUP="01"
$EVENT_PUBLICO_ID="1"          # Evento publicado com subeventos
$EVENT_VAGAS_30_ID="2"         # Evento publicado com capacidade limitada a 30 vagas (CT-EST-07)
$EVENT_DUPLICIDADE_ID="3"      # Evento publicado com inscrições abertas (CT-EST-08)
$EVENT_CHECKIN_50_ID="4"       # Evento com 50 inscritos e token de presença ativo (CT-EST-09 e CT-EST-11)
$EVENT_CHECKIN_DUP_ID="5"      # Evento com 1 inscrito e token de presença ativo (CT-EST-10)
$CHECKIN_TOKEN="SEU_TOKEN_PRESENCA"
$CERT_CODE="SEU_CODIGO_CERTIFICADO"
$ORG_EMAIL="organizador@ufc.br"
$ORG_PASS="SENHA_ORGANIZADOR"
$ADMIN_EMAIL="admin@ufc.br"
$ADMIN_PASS="SENHA_ADMIN"

# ==============================================================================
# 0. PRÉ-CONDIÇÃO — Critério de Entrada (/health e /api) + Massa de 50 Participantes
# ==============================================================================
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-00-setup.html"
k6 run -e BASE_URL="$BASE_URL" -e GROUP="$GROUP" -e TOTAL_USERS=50 `
  --summary-export="metricas-00-setup.json" 00-setup-usuarios.js

# ==============================================================================
# PRIORIDADE ALTA
# ==============================================================================

# 1. CT-EST-01 — Carga Progressiva até 50 VUs na Listagem Pública (RNF-DES-01, RF-VI-01)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-01.html"
k6 run -e BASE_URL="$BASE_URL" `
  --summary-export="metricas-ct-est-01.json" ct-est-01-carga-50vus-eventos.js

# 3. CT-EST-05 — Disponibilidade de /health e /api Durante e Após Estresse (RNF-DIS-01)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-05.html"
k6 run -e BASE_URL="$BASE_URL" `
  --summary-export="metricas-ct-est-05.json" ct-est-05-disponibilidade-saude-estresse.js

# 4. CT-EST-06 — Pico Simultâneo de Autenticação / Login 50 VUs (RNF-DES-01, RF-PA-01)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-06.html"
k6 run -e BASE_URL="$BASE_URL" -e GROUP="$GROUP" `
  --summary-export="metricas-ct-est-06.json" ct-est-06-pico-login-50vus.js

# 5. CT-EST-07 — Inscrição Simultânea / Concorrência de 30 Vagas com 50 VUs (RF-PA-03, RNF-DES-01)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-07.html"
k6 run -e BASE_URL="$BASE_URL" -e GROUP="$GROUP" -e EVENT_ID="$EVENT_VAGAS_30_ID" -e MAX_SEATS=30 `
  --summary-export="metricas-ct-est-07.json" ct-est-07-inscricao-concorrencia-vagas.js

# 6. CT-EST-09 — Pico de Auto Check-in Simultâneo via Token/QR Code 50 VUs (RF-PA-05, RNF-DES-01)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-09.html"
k6 run -e BASE_URL="$BASE_URL" -e GROUP="$GROUP" -e EVENT_ID="$EVENT_CHECKIN_50_ID" -e CHECKIN_TOKEN="$CHECKIN_TOKEN" `
  --summary-export="metricas-ct-est-09.json" ct-est-09-pico-auto-checkin.js

# 7. CT-EST-02 — Carga Sustentada de 1.000 VUs por 10 Minutos (RNF-DES-02, RF-VI-01)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-02.html"
k6 run -e BASE_URL="$BASE_URL" `
  --summary-export="metricas-ct-est-02.json" ct-est-02-carga-sustentada-1000vus.js

# ==============================================================================
# PRIORIDADE MÉDIA E BAIXA (respeitando dependências de massa)
# ==============================================================================

# 8. CT-EST-08 — Tentativa Simultânea de Inscrição Duplicada 10 VUs (RF-PA-03)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-08.html"
k6 run -e BASE_URL="$BASE_URL" -e GROUP="$GROUP" -e EVENT_ID="$EVENT_DUPLICIDADE_ID" -e USER_INDEX=1 `
  --summary-export="metricas-ct-est-08.json" ct-est-08-inscricao-duplicada.js

# 9. CT-EST-10 — Auto Check-in Duplicado sob Concorrência 10 VUs (RF-PA-05)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-10.html"
k6 run -e BASE_URL="$BASE_URL" -e GROUP="$GROUP" -e EVENT_ID="$EVENT_CHECKIN_DUP_ID" -e CHECKIN_TOKEN="$CHECKIN_TOKEN" -e USER_INDEX=1 `
  --summary-export="metricas-ct-est-10.json" ct-est-10-auto-checkin-duplicado.js

# 10. CT-EST-11 — Emissão de Certificados em Lote sob Carga Paralela (RF-OR-08, RNF-DES-01)
#     Requer 50 presenças registradas no evento (ex.: após CT-EST-09)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-11.html"
k6 run -e BASE_URL="$BASE_URL" -e EVENT_ID="$EVENT_CHECKIN_50_ID" -e ORG_EMAIL="$ORG_EMAIL" -e ORG_PASS="$ORG_PASS" -e EXPECTED_CERTIFICATES=50 `
  --summary-export="metricas-ct-est-11.json" ct-est-11-emissao-certificados-lote.js

# 11. CT-EST-03 — Validação Pública de Certificados 30 VUs (RNF-DES-01, RF-VI-02)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-03.html"
k6 run -e BASE_URL="$BASE_URL" -e CERT_CODE="$CERT_CODE" `
  --summary-export="metricas-ct-est-03.json" ct-est-03-validacao-certificados-30vus.js

# 12. CT-EST-12 — Consulta de Relatórios Administrativos 20 VUs (RF-AD-03, RNF-DES-01)
$env:K6_WEB_DASHBOARD_EXPORT="relatorio-ct-est-12.html"
k6 run -e BASE_URL="$BASE_URL" -e ADMIN_EMAIL="$ADMIN_EMAIL" -e ADMIN_PASS="$ADMIN_PASS" `
  --summary-export="metricas-ct-est-12.json" ct-est-12-relatorios-administrativos.js
