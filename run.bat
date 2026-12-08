@echo off
rem Abre o Deck Virtual com dois cliques.
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao foi encontrado. Instale o Node.js LTS em https://nodejs.org e tente de novo.
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo Instalando dependencias pela primeira vez, aguarde...
  call npm.cmd install --no-fund --no-audit
  if errorlevel 1 (
    echo Falha ao instalar as dependencias.
    pause
    exit /b 1
  )
)

echo Compilando o Deck Virtual...
call npm.cmd run build --silent
if errorlevel 1 (
  echo Falha ao compilar. Veja as mensagens acima.
  pause
  exit /b 1
)

rem Abre o app e fecha esta janela.
start "" "node_modules\electron\dist\electron.exe" .
exit /b 0
