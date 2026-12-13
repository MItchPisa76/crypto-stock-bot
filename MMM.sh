#!/bin/sh
# MMM start        -> main: git pull, npm start
# MMM start main   -> the same
# MMM start 96     -> try PR 96 (downloads it again each time)
# MMM merge 96     -> merge PR 96 on GitHub, then go back to main

case "$1" in
  start)
    npm run stop
    if [ -z "$2" ] || [ "$2" = "main" ]; then
      git checkout main && git pull && npm start
    else
      git checkout main &&
      git fetch origin "+pull/$2/head:pr-$2" &&
      git checkout "pr-$2" && npm start
    fi
    ;;
  merge)
    [ -n "$2" ] || { echo "Usage: MMM merge <PR number>"; exit 1; }
    gh pr merge "$2" --merge &&
    git checkout main && git pull && git branch -D "pr-$2" 2>/dev/null
    echo "PR $2 merged. Run: MMM start"
    ;;
  *)
    echo "Usage: MMM start [main|<PR number>]  |  MMM merge <PR number>"
    exit 1
    ;;
esac
