@echo off
setlocal
cd /d "%~dp0.."
title Omni Gaming - Creation du .exe

echo.
echo  Creation du programme Omni Gaming (.exe) pour Windows.
echo  Cette etape telecharge des outils (environ 300 Mo) et dure 5 a 10 minutes
echo  la premiere fois. Laisse cette fenetre ouverte jusqu'au message final.
echo.

rem Node.js : verifie, et installe tout seul (copie portable, sans droits administrateur) s'il manque. Voir verifier-node.bat (meme dossier).
call "%~dp0verifier-node.bat"
if errorlevel 1 (
  pause
  exit /b 1
)

if not exist "node_modules\electron\package.json" (
  echo  Installation des composants de base...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :echec
)

echo  Installation de l'outil de creation du .exe (electron-builder)...
call npm install --no-save --no-audit --no-fund electron-builder@26.18.0
if errorlevel 1 goto :echec

set CSC_IDENTITY_AUTO_DISCOVERY=false
echo.
echo  Creation des fichiers .exe...
call npx electron-builder --win --x64
if not errorlevel 1 goto :ok

echo.
echo  Premier essai echoue. Nouvel essai sans signature (l'icone est gardee)...
call npx electron-builder --win --x64 -c.win.signExecutable=false
if not errorlevel 1 goto :ok

echo.
echo  Nouvel echec. Dernier essai en mode simplifie (sans icone dans le .exe)...
call npx electron-builder --win --x64 -c.win.signAndEditExecutable=false
if errorlevel 1 goto :echec

:ok
echo.
echo  ===========================================================
echo   Termine. Le fichier est dans le dossier "dist" :
echo     OmniGaming-version-installateur.exe   (installe le logiciel avec un raccourci)
echo  ===========================================================
echo.
echo  Windows peut afficher "Windows a protege votre PC" au premier lancement :
echo  clique sur "Informations complementaires" puis "Executer quand meme".
echo  (Le programme n'est pas signe numeriquement, c'est normal pour un logiciel personnel.)
echo.
start "" "%CD%\dist"
pause
exit /b 0

:echec
echo.
echo  La creation du .exe a echoue. Copie les messages ci-dessus et envoie-les moi.
pause
exit /b 1
