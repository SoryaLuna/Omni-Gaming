@echo off
setlocal
cd /d "%~dp0"
title Omni Gaming

rem Node.js : verifie, et installe tout seul (copie portable, sans droits administrateur) s'il manque. Voir windows\verifier-node.bat.
set "VERIF=%~dp0windows\verifier-node.bat"
if not exist "%VERIF%" set "VERIF=%~dp0verifier-node.bat"
call "%VERIF%"
if errorlevel 1 (
  pause
  exit /b 1
)

if not exist "node_modules\electron\package.json" (
  echo.
  echo  Premiere installation : telechargement des composants.
  echo  Cette etape n'a lieu qu'une seule fois.
  echo.
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo  L'installation a echoue. Verifie ta connexion Internet puis relance Demarrer.bat
    echo  Si le probleme continue, copie le message ci-dessus et envoie-le moi.
    pause
    exit /b 1
  )
)

rem Mise a jour d'Omni Gaming deja telechargee et verifiee par l'application (dossier maj-omni) : mise en place ici, en quelques secondes.
if exist "maj-omni\pret.txt" call :maj_omni

rem Mise a jour d'Electron preparee par l'application (Options > Outils et connexion) : installee ici, avant l'ouverture.
if exist "maj-electron.txt" call :maj_electron

echo.
echo  Demarrage d'Omni Gaming. Laisse cette fenetre ouverte, tu peux la reduire.
echo  Au tout premier lancement, Electron, le moteur de l'application, se telecharge
echo  d'abord : environ 100 Mo, quelques minutes. Aucune fenetre n'apparait pendant ce
echo  temps, c'est normal. L'application s'ouvre toute seule ensuite.
echo.
call npm start
if errorlevel 1 (
  echo.
  echo  Omni Gaming s'est arrete avec une erreur.
  echo  Copie le message ci-dessus et envoie-le moi.
  pause
)
endlocal

goto :eof

:maj_omni
set "OV="
for /f "usebackq delims=" %%V in ("maj-omni\pret.txt") do set "OV=%%V"
del "maj-omni\pret.txt" >nul 2>nul
echo %OV%| findstr /r /x "[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*" >nul
if errorlevel 1 exit /b 0
if not exist "maj-omni\%OV%\package.json" exit /b 0
echo.
echo  Mise a jour d'Omni Gaming vers %OV% : quelques secondes.
if exist "maj-omni\precedent" rmdir /s /q "maj-omni\precedent" >nul 2>nul
mkdir "maj-omni\precedent" >nul 2>nul
rem Copie de securite de la version actuelle (le code seulement).
robocopy "." "maj-omni\precedent" /E /XD node_modules maj-omni maj-electron-prep node-portable .git /NFL /NDL /NJH /NJS /NP >nul
rem Mise en place des fichiers deja verifies (Demarrer.bat lui-meme n'est jamais remplace pendant qu'il s'execute).
robocopy "maj-omni\%OV%" "." /E /XD node_modules maj-omni maj-electron-prep node-portable /XF Demarrer.bat maj-electron.txt /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto :maj_omni_retour
node -e "const p=require('./package.json');if(p.version!=='%OV%'||!require('fs').existsSync('src/main.js'))process.exit(1)" >nul 2>nul
if errorlevel 1 goto :maj_omni_retour
rem Nouvelles dependances eventuelles : instantane quand rien ne change.
call npm install --no-audit --no-fund >nul 2>nul
rmdir /s /q "maj-omni\%OV%" >nul 2>nul
echo  Omni Gaming %OV% est en place.
exit /b 0

:maj_omni_retour
echo.
echo  La mise a jour d'Omni Gaming a echoue. On revient a la version precedente.
robocopy "maj-omni\precedent" "." /E /XF Demarrer.bat /NFL /NDL /NJH /NJS /NP >nul
exit /b 0

:maj_electron
set "EV="
for /f "usebackq delims=" %%V in ("maj-electron.txt") do set "EV=%%V"
del "maj-electron.txt" >nul 2>nul
echo %EV%| findstr /r /x "[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*" >nul
if errorlevel 1 exit /b 0
rem Electron deja telecharge par l'application pendant qu'elle tournait : on le met en place sans rien retelecharger.
if not exist "maj-electron-prep\node_modules\electron\path.txt" goto :maj_electron_npm
node -e "process.exit(require('./maj-electron-prep/node_modules/electron/package.json').version==='%EV%'?0:1)" >nul 2>nul
if errorlevel 1 goto :maj_electron_npm
echo.
echo  Mise en place d'Electron %EV% deja telecharge : quelques secondes.
if exist "node_modules\electron.old" rmdir /s /q "node_modules\electron.old" >nul 2>nul
move "node_modules\electron" "node_modules\electron.old" >nul
if errorlevel 1 goto :maj_electron_npm
move "maj-electron-prep\node_modules\electron" "node_modules\electron" >nul
if errorlevel 1 goto :maj_electron_retour
node -e "const p=require('electron');if(typeof p!=='string'||!require('fs').existsSync(p))process.exit(1)" >nul 2>nul
if errorlevel 1 goto :maj_electron_retour
rmdir /s /q "node_modules\electron.old" >nul 2>nul
rmdir /s /q "maj-electron-prep" >nul 2>nul
exit /b 0

:maj_electron_retour
echo  Electron %EV% ne demarre pas : on revient a la version precedente.
rmdir /s /q "node_modules\electron" >nul 2>nul
move "node_modules\electron.old" "node_modules\electron" >nul
rmdir /s /q "maj-electron-prep" >nul 2>nul
exit /b 0

:maj_electron_npm
echo.
echo  Mise a jour d'Electron (le moteur de l'application, avec Chromium) vers %EV%.
echo  Telechargement d'environ 100 Mo : quelques minutes, une seule fois.
echo.
call npm install electron@%EV% --no-save --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo  La mise a jour d'Electron a echoue. On revient a la version precedente.
  call npm install --no-audit --no-fund
)
exit /b 0
