@echo off
rem Publishes the latest npm builds in one go: the Node host, Fire Code and Fire Open Code.
rem
rem   scripts\publish-npm.bat            publish everything not yet on npm
rem   scripts\publish-npm.bat 123456     the same, with a two-factor code
rem   scripts\publish-npm.bat dry        show what would be published, publish nothing
rem
rem Builds nothing: build and smoke-test first. A version already on npm is skipped, so running it
rem twice is harmless. Fire Code and Fire Open Code are published from the newest .tgz in apps\sun;
rem the host from apps\host as built.

setlocal EnableDelayedExpansion
cd /d "%~dp0.."

set "OTP="
set "DRY="
if /i "%~1"=="dry" (set "DRY=--dry-run") else if not "%~1"=="" set "OTP=--otp %~1"

for /f "delims=" %%U in ('npm whoami 2^>nul') do set "NPMUSER=%%U"
if not defined NPMUSER (
  echo Not signed in to npm. Run "npm login" first, then run this again.
  exit /b 1
)
echo Signed in to npm as %NPMUSER%.
echo.

set FAILED=0

rem --- Node host: apps\host --------------------------------------------------------------------
for /f "delims=" %%V in ('node -p "require('./apps/host/package.json').version"') do set "HOSTVER=%%V"
call :publish "@chosengeneration/light-code" "!HOSTVER!" "apps\host"

rem --- Fire Code and Fire Open Code: newest tarball of each in apps\sun -------------------------
call :latest "chosengeneration-fire-code-*.tgz" FCFILE
call :latest "chosengeneration-fire-open-code-*.tgz" FOCFILE
if defined FCFILE (
  call :version_of "!FCFILE!" "chosengeneration-fire-code-" FCVER
  call :publish "@chosengeneration/fire-code" "!FCVER!" "apps\sun\!FCFILE!"
) else echo No Fire Code tarball in apps\sun - skipped.
if defined FOCFILE (
  call :version_of "!FOCFILE!" "chosengeneration-fire-open-code-" FOCVER
  call :publish "@chosengeneration/fire-open-code" "!FOCVER!" "apps\sun\!FOCFILE!"
) else echo No Fire Open Code tarball in apps\sun - skipped.

echo.
if "%FAILED%"=="0" (echo Done.) else (echo Done, with failures above.)
exit /b %FAILED%

rem ---------------------------------------------------------------------------------------------
rem :publish <package name> <version> <folder or tarball>
:publish
set "PKG=%~1"
set "VER=%~2"
set "WHAT=%~3"
set "HAVE="
for /f "delims=" %%H in ('npm view "%PKG%@%VER%" version 2^>nul') do set "HAVE=%%H"
if "%HAVE%"=="%VER%" (
  echo %PKG% %VER% is already on npm - skipped.
  exit /b 0
)
echo Publishing %PKG% %VER% from %WHAT% ...
call npm publish "%WHAT%" --access public %OTP% %DRY%
if errorlevel 1 (
  echo FAILED: %PKG% %VER%
  set FAILED=1
) else if defined DRY (
  echo Would publish %PKG% %VER% - dry run, nothing sent.
) else (
  echo Published %PKG% %VER%.
)
echo.
exit /b 0

rem :latest <pattern> <variable> - the newest matching file in apps\sun, by date
:latest
set "%~2="
for /f "delims=" %%F in ('dir /b /o:d "apps\sun\%~1" 2^>nul') do set "%~2=%%F"
exit /b 0

rem :version_of <file name> <prefix> <variable> - "prefix0.2.1.tgz" gives 0.2.1
:version_of
set "NAME=%~1"
set "PREFIX=%~2"
call set "NAME=%%NAME:%PREFIX%=%%"
set "%~3=%NAME:.tgz=%"
exit /b 0
