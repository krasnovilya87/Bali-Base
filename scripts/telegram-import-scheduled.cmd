@echo off
rem One parser run by hand (the watcher, scripts\parser-watcher.cmd, normally starts it).
rem Runs an import only when a source is due or Update was pressed on the site; otherwise exits at once.
rem Output goes to logs\telegram-import.log.
cd /d "%~dp0.."
if not exist logs mkdir logs
echo ===== %date% %time% ===== >> "logs\telegram-import.log"
call npm.cmd run telegram:import >> "logs\telegram-import.log" 2>&1
echo exit code %errorlevel% >> "logs\telegram-import.log"
