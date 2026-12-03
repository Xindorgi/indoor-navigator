@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
set "NAVIGATOR_LAN_IP=%~1"
if defined NAVIGATOR_LAN_IP goto addressReady
set "bestMetric=2147483647"
rem Use routes with a gateway. On-link default routes may point at VPN tunnels.
for /f "tokens=1-5" %%A in ('route print -4') do if "%%A %%B"=="0.0.0.0 0.0.0.0" if /i not "%%C"=="On-link" call :candidate %%D %%E
if not defined NAVIGATOR_LAN_IP (
    echo No active IPv4 default route. Connect to Wi-Fi or Ethernet.
    goto failed
)
:addressReady
set "url=http://%NAVIGATOR_LAN_IP%:8081/"
set "compose=docker compose -f compose.yaml -f compose.demo.yaml"
where docker >nul 2>&1 || (
    echo Docker was not found. Install Docker Desktop or add Docker to PATH.
    goto failed
)
docker info >nul 2>&1 && goto ready
rem Starting Desktop does not fix a denied connection to the Docker API.
docker info --format "{{.ServerVersion}}" 2>&1 | findstr /i /c:"permission denied" /c:"access is denied" >nul
if not errorlevel 1 (
    docker info --format "{{.ServerVersion}}"
    goto failed
)
echo Starting Docker Desktop...
if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" (
    start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
) else (
    docker desktop start || goto failed
)
for /l %%I in (1,1,60) do (
    docker info >nul 2>&1 && goto ready
    powershell.exe -NoProfile -Command "Start-Sleep -Seconds 2"
)
echo Docker Desktop did not become ready.
docker info --format "{{.ServerVersion}}"
goto failed

:ready
docker build -t tulsu-navigator-local . || goto fallback
goto built
:fallback
set "DOCKER_BUILDKIT=0"
docker build -t tulsu-navigator-local . || goto failed
:built
if not exist ".env" (
    docker run --rm -v "%CD%:/project" tulsu-navigator-local node -e "require('fs').writeFileSync('/project/.env','ADMIN_LOGIN=admin\nADMIN_PASSWORD='+require('crypto').randomBytes(24).toString('hex')+'\n',{flag:'wx'})" || goto failed
)
%compose% up -d --no-build || goto failed
for /l %%I in (1,1,30) do (
    curl.exe --noproxy "*" -fsS --max-time 2 "%url%api/buildings" >nul 2>&1 && curl.exe --noproxy "*" -fsS --max-time 2 "http://%NAVIGATOR_LAN_IP%:8091/" >nul 2>&1 && goto online
    powershell.exe -NoProfile -Command "Start-Sleep -Seconds 1"
)
echo Navigator or admin did not become ready at %NAVIGATOR_LAN_IP%.
goto failed

:online
if not exist build mkdir build || goto failed
%compose% exec -T navigator node scripts/demo-qr.cjs "%url%" svg >build\demo-qr.svg || goto failed
echo Navigator: %url%
echo QR image: "%CD%\build\demo-qr.svg"
%compose% exec -T navigator node scripts/demo-qr.cjs "%url%" terminal || goto failed
pause
popd
exit /b 0

:candidate
if %2 geq %bestMetric% exit /b
set "bestMetric=%2"
set "NAVIGATOR_LAN_IP=%1"
exit /b

:failed
echo Demo startup failed. See the messages above.
pause
popd
exit /b 1
