#!/bin/sh
# MMM start           -> main: git pull, npm start
# MMM start main      -> the same
# MMM start 96        -> try PR 96 (downloads it again each time)
# MMM start lastPR    -> try the newest PR on GitHub (the highest number, merged or closed ones included)
# MMM accounts        -> main: git pull, install, build, then the sign-in gateway with one bot per account
#                        (npm run accounts; needs the Cloudflare or Google settings in .env, see README "Accounts")
# MMM accounts 96     -> the same with PR 96
# MMM accounts lastPR -> the same with the newest PR on GitHub
# MMM merge 96        -> merge PR 96 on GitHub, then go back to main
# A PR that GitHub does not have is refused before the running bot is stopped.

# main, a PR number, or lastPR turned into the newest PR number; prints the target or fails with a message
target() {
  case "$1" in
    ''|main) echo main ;;
    lastPR|lastpr|LASTPR)
      last=$(git ls-remote origin 'refs/pull/*/head' | grep -o 'refs/pull/[0-9]*/head$' | cut -d/ -f3 | sort -n | tail -n 1)
      [ -n "$last" ] || { echo "No pull request found on GitHub." >&2; return 1; }
      echo "$last"
      ;;
    *[!0-9]*) echo "Not a pull request number: $1 (use main, lastPR or a number)" >&2; return 1 ;;
    *)
      git ls-remote --exit-code origin "refs/pull/$1/head" >/dev/null ||
        { echo "Pull request $1 not found on GitHub." >&2; return 1; }
      echo "$1"
      ;;
  esac
}

# main (after git pull) or a pull request, downloaded again each time
checkout() {
  if [ "$1" = "main" ]; then
    git checkout main && git pull
  else
    echo "Pull request $1"
    git checkout main &&
    git fetch origin "+pull/$1/head:pr-$1" &&
    git checkout "pr-$1"
  fi
}

case "$1" in
  start)
    to=$(target "$2") || exit 1
    npm run stop
    checkout "$to" && npm start
    ;;
  accounts)
    to=$(target "$2") || exit 1
    npm run stop
    checkout "$to" && npm install && (cd client && npm install) && npm run build && npm run accounts
    ;;
  merge)
    [ -n "$2" ] || { echo "Usage: MMM merge <PR number>"; exit 1; }
    gh pr merge "$2" --merge &&
    git checkout main && git pull && git branch -D "pr-$2" 2>/dev/null
    echo "PR $2 merged. Run: MMM start"
    ;;
  *)
    echo "Usage: MMM start [main|<PR number>]  |  MMM accounts [main|<PR number>]  |  MMM merge <PR number>"
    echo "       lastPR in place of a number = the newest pull request on GitHub"
    exit 1
    ;;
esac
