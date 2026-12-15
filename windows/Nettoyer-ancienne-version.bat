@echo off
setlocal
cd /d "%~dp0.."
title Omni Gaming - Ranger les anciens fichiers

echo.
echo  Depuis la version 0.40.0, les fichiers du projet sont ranges dans des dossiers
echo  (windows, linux, docs, assets). Si tu as decompresse le zip par-dessus ton ancien
echo  dossier, les anciens fichiers sont encore a la racine, en double.
echo.
echo  Ce petit programme les DEPLACE dans un dossier "_a-supprimer" (il n'efface rien).
echo  Tu pourras supprimer ce dossier quand tu veux. GitHub Desktop l'ignore.
echo.
pause

set "RANGES=0"
call :fichier "Creer-exe.bat" "windows\Creer-exe.bat"
call :fichier "verifier-node.bat" "windows\verifier-node.bat"
call :fichier "installer-node.ps1" "windows\installer-node.ps1"
call :fichier "construire-appimage.sh" "linux\construire-appimage.sh"
call :fichier "demarrer.sh" "linux\demarrer.sh"
call :fichier "lancer-appimage.sh" "linux\lancer-appimage.sh"
call :fichier "lancer-nixos.sh" "linux\lancer-nixos.sh"
call :fichier "GUIDE-LINUX-NIXOS.txt" "linux\GUIDE-LINUX-NIXOS.txt"
call :fichier "notes-de-version.md" "docs\notes-de-version.md"
call :fichier "scale-method.txt" "assets\scale-method.txt"
call :dossier "Captures" "docs\captures"
call :dossier "logo" "assets\logo"

echo.
if "%RANGES%"=="0" (
  echo  Rien a ranger : ton dossier est deja propre.
) else (
  echo  Termine : %RANGES% element(s) deplace(s) dans "_a-supprimer".
)
echo.
pause
exit /b 0

:fichier
rem %1 = ancien fichier a la racine, %2 = son nouvel emplacement (on ne deplace que si le nouveau existe bien)
if not exist "%~1" exit /b 0
if not exist "%~2" exit /b 0
if not exist "_a-supprimer" mkdir "_a-supprimer" >nul 2>nul
move /y "%~1" "_a-supprimer\%~nx1" >nul
if not errorlevel 1 (
  echo  Range : %~1
  set /a RANGES+=1
)
exit /b 0

:dossier
if not exist "%~1\" exit /b 0
if not exist "%~2\" exit /b 0
if not exist "_a-supprimer" mkdir "_a-supprimer" >nul 2>nul
robocopy "%~1" "_a-supprimer\%~1" /E /MOVE /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 exit /b 0
echo  Range : %~1\
set /a RANGES+=1
exit /b 0
