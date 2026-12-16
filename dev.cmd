@echo off
rem Runs the whole system on Windows without Docker and without Node.js on PATH,
rem using the portable tools in .tools\ (Node.js, MySQL, Mailpit).
rem
rem   dev.cmd                 start MySQL + Mailpit, apply migrations, seed once, run API + web
rem   dev.cmd services        start only MySQL + Mailpit
rem   dev.cmd exec <command>  run any command with the portable tools, e.g. dev.cmd exec npm test
rem   dev.cmd stop            stop MySQL + Mailpit
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\dev.ps1" %*
