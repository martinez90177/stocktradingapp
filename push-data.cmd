@echo off
REM Sends the day's recorded data to GitHub so the website (GitHub Pages)
REM rebuilds with it. Called by the scheduled wrappers after they record.
REM Only the data folders are committed -- code you are still working on is
REM never swept in. Does nothing when there is nothing new.
setlocal
cd /d "%~dp0"

git add -- futures options sessions volatility
git diff --cached --quiet
if not errorlevel 1 (
  echo no new data to push
  exit /b 0
)

git commit -q -m "Record market data (automatic, %DATE%)"
if errorlevel 1 exit /b 1

REM If the repo moved on GitHub meanwhile, replay this commit on top of it.
git pull -q --rebase --autostash origin main
git push -q origin main
if errorlevel 1 (
  echo push failed -- the commit stays local and goes up with the next run
  exit /b 1
)
echo data pushed
exit /b 0
