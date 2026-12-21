@echo off
rem Parser watcher on this computer (Windows Task Scheduler "BaliBase Telegram Import", hidden, at logon).
rem Starts the import as soon as Update is pressed on the site and runs the sources whose turn has come.
rem Import output goes to logs\telegram-import.log, watcher start-up errors to logs\parser-watcher.log.
cd /d "%~dp0.."
if not exist logs mkdir logs
call npm.cmd run parser:watch >> "logs\parser-watcher.log" 2>&1
exit /b %errorlevel%
