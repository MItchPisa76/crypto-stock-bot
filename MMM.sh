#!/bin/sh
# MMM start           -> main: git pull, npm start
# MMM start main      -> the same
# MMM start 96        -> try PR 96 (downloads it again each time)
# MMM accounts        -> main: git pull, install, build, then the sign-in gateway with one bot per account
#                        (npm run accounts; needs the Cloudflare settings in .env, see README "Accounts")
# MMM accounts 96     -> the same with PR 96
# MMM merge 96        -> merge PR 96 on GitHub, then go back to main

# main (after git pull) or a pull request, downloaded again each time
checkout() {
  if [ -z "$1" ] || [ "$1" = "main" ]; then
    git checkout main && git pull
  else
    git checkout main &&
    git fetch origin "+pull/$1/head:pr-$1" &&
    git checkout "pr-$1"
  fi
}

case "$1" in
  start)
    npm run stop
    checkout "$2" && npm start
    ;;
  accounts)
    npm run stop
    checkout "$2" && npm install && (cd client && npm install) && npm run build && npm run accounts
    ;;
  merge)
    [ -n "$2" ] || { echo "Usage: MMM merge <PR number>"; exit 1; }
    gh pr merge "$2" --merge &&
    git checkout main && git pull && git branch -D "pr-$2" 2>/dev/null
    echo "PR $2 merged. Run: MMM start"
    ;;
  *)
    echo "Usage: MMM start [main|<PR number>]  |  MMM accounts [main|<PR number>]  |  MMM merge <PR number>"
    exit 1
    ;;
esac
