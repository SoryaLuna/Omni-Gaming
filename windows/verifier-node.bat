@echo off
rem Omni Gaming - verifie que Node.js est disponible (version 18 ou plus). Sinon, l'installe tout seul, sans droits administrateur,
rem dans le dossier "node-portable" de l'application (copie portable officielle de nodejs.org, empreinte SHA-256 verifiee).
rem Rien n'est installe dans Windows : supprimer ce dossier retire tout.
rem Utilisation : call "%~dp0verifier-node.bat"   (errorlevel 0 = Node.js pret, 1 = impossible)
rem Ce fichier n'utilise pas "setlocal" : le PATH modifie reste valable dans le fichier qui l'appelle.

set "NPM_CONFIG_UPDATE_NOTIFIER=false"
rem Ce fichier est dans le dossier "windows" : la copie portable de Node.js reste a la racine du projet (dossier "node-portable", comme avant).
for %%I in ("%~dp0..") do set "OMNI_RACINE=%%~fI"
if exist "%OMNI_RACINE%\node-portable\node.exe" set "PATH=%OMNI_RACINE%\node-portable;%PATH%"

call :node_ok
if not errorlevel 1 exit /b 0

echo.
echo  Node.js (ou une version assez recente) n'est pas installe sur cet ordinateur.
echo  Installation automatique : environ 30 Mo, une minute, sans droits administrateur.
echo  Rien n'est installe dans Windows : le programme est range dans le dossier
echo  "node-portable" d'Omni Gaming.
echo.
set "NODE_ARCH=x64"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "NODE_ARCH=arm64"
if /i "%PROCESSOR_ARCHITEW6432%"=="ARM64" set "NODE_ARCH=arm64"
if not exist "%~dp0installer-node.ps1" goto :manuel
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer-node.ps1" -Dest "%OMNI_RACINE%\node-portable" -Arch %NODE_ARCH%
if errorlevel 1 goto :manuel

set "PATH=%OMNI_RACINE%\node-portable;%PATH%"
call :node_ok
if errorlevel 1 goto :manuel
exit /b 0

:manuel
echo.
echo  L'installation automatique de Node.js n'a pas pu se faire.
echo  Installe-le a la main (gratuit) :
echo  1. La page de telechargement va s'ouvrir.
echo  2. Clique sur la version LTS et installe-la : Suivant, Suivant, Terminer.
echo  3. Ferme cette fenetre, puis relance ce fichier.
echo.
start "" "https://nodejs.org/fr/download"
exit /b 1

:node_ok
node -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" >nul 2>nul
if errorlevel 1 exit /b 1
exit /b 0
