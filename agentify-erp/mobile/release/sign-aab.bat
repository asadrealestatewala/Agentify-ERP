@echo off
rem Signs the Agentify ERP Play Store bundle with YOUR upload key, on your own PC.
rem Put this file next to agentify-erp-*-unsigned.aab and double-click it.
rem The first run creates the upload key in %USERPROFILE%\AgentifyKeys (outside every project folder).
rem Passwords are typed only here, on your PC. Never send them to anyone or paste them into a chat.
setlocal EnableDelayedExpansion
cd /d "%~dp0"

set "KEYDIR=%USERPROFILE%\AgentifyKeys"
set "KEYSTORE=%KEYDIR%\agentify-upload.jks"
set "ALIAS=upload"

rem ---- find keytool + jarsigner (any JDK 17+ works; Android Studio ships one) ----
set "JBIN="
if defined JAVA_HOME if exist "%JAVA_HOME%\bin\jarsigner.exe" set "JBIN=%JAVA_HOME%\bin"
if not defined JBIN if exist "%ProgramFiles%\Android\Android Studio\jbr\bin\jarsigner.exe" set "JBIN=%ProgramFiles%\Android\Android Studio\jbr\bin"
if not defined JBIN if exist "%LOCALAPPDATA%\Programs\Android Studio\jbr\bin\jarsigner.exe" set "JBIN=%LOCALAPPDATA%\Programs\Android Studio\jbr\bin"
if not defined JBIN for /d %%D in ("%ProgramFiles%\Eclipse Adoptium\jdk-*") do if exist "%%D\bin\jarsigner.exe" set "JBIN=%%D\bin"
if not defined JBIN for /d %%D in ("%ProgramFiles%\Microsoft\jdk-*") do if exist "%%D\bin\jarsigner.exe" set "JBIN=%%D\bin"
if not defined JBIN for /d %%D in ("%ProgramFiles%\Java\jdk*") do if exist "%%D\bin\jarsigner.exe" set "JBIN=%%D\bin"
if not defined JBIN for /f "delims=" %%P in ('where jarsigner 2^>nul') do if not defined JBIN set "JBIN=%%~dpP"
if not defined JBIN (
  echo Java was not found on this PC.
  echo Install the free "Temurin JDK 21" from https://adoptium.net/  ^(Windows x64 .msi, keep the default options^), then run this file again.
  pause
  exit /b 1
)
if "!JBIN:~-1!"=="\" set "JBIN=!JBIN:~0,-1!"
echo Using Java tools in: !JBIN!

rem ---- pick the unsigned bundle ----
set "IN="
for %%F in (agentify-erp-*-unsigned.aab) do set "IN=%%F"
if not defined IN (
  echo No agentify-erp-*-unsigned.aab next to this script. Put both in the same folder.
  pause
  exit /b 1
)
set "OUT=!IN:-unsigned.aab=-signed.aab!"

rem ---- create the upload key once ----
if not exist "%KEYSTORE%" (
  echo.
  echo No upload key yet. Creating %KEYSTORE%
  echo Choose a strong password ^(at least 8 characters^) and write it down somewhere safe.
  echo Use the SAME password when it asks for the key password.
  if not exist "%KEYDIR%" mkdir "%KEYDIR%"
  "!JBIN!\keytool.exe" -genkeypair -v -keystore "%KEYSTORE%" -alias %ALIAS% -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Agentify ERP, O=Hifi Marketing and Technologies Pvt Ltd, L=Rawalpindi, C=PK"
  if errorlevel 1 ( echo Creating the key failed. & pause & exit /b 1 )
  "!JBIN!\keytool.exe" -exportcert -rfc -keystore "%KEYSTORE%" -alias %ALIAS% -file "%KEYDIR%\upload-certificate.pem"
  echo.
  echo IMPORTANT: back up the folder %KEYDIR% ^(USB drive or private cloud^) and keep the password with it.
  echo If you lose it you must ask Google Play support to reset the upload key.
)

rem ---- sign ----
echo.
echo Signing !IN! ... ^(type your upload key password when asked^)
"!JBIN!\jarsigner.exe" -keystore "%KEYSTORE%" -sigalg SHA256withRSA -digestalg SHA-256 -signedjar "!OUT!" "!IN!" %ALIAS%
if errorlevel 1 ( echo Signing failed. Wrong password? & pause & exit /b 1 )
"!JBIN!\jarsigner.exe" -verify "!OUT!" >nul
if errorlevel 1 ( echo The signed file did not verify. & pause & exit /b 1 )
echo.
echo Done: !OUT!
echo Upload this file in Play Console ^> Test and release ^> your track ^> Create new release.
pause
