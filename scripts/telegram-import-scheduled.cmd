@echo off
rem Parser check on this computer (Windows Task Scheduler "BaliBase Telegram Import", every 3 hours while it is on).
rem Runs an import only when a source is due or Update was pressed on the site; otherwise exits at once.
rem Output goes to logs\telegram-import.log.
cd /d "%~dp0.."
if not exist logs mkdir logs
echo ===== %date% %time% ===== >> "logs\telegram-import.log"
call npm.cmd run telegram:import >> "logs\telegram-import.log" 2>&1
echo exit code %errorlevel% >> "logs\telegram-import.log"
