#!/usr/bin/env bash
# Sets this repository's state code: renames the __STATE__ files and fills in
# the code wherever it appears. Run once, right after creating the repository
# from the template.
#
# Usage: scripts/init.sh <state-code>      e.g. scripts/init.sh co
set -euo pipefail

cd "$(dirname "$0")/.."

code="${1:-}"
if [[ ! "$code" =~ ^[a-z]{2,8}$ ]]; then
  echo "Usage: scripts/init.sh <state-code>" >&2
  echo "The state code is 2 to 8 lowercase letters and must match the portal's STATE_CODES, e.g. co." >&2
  exit 1
fi

if ! grep -qx 'code: __STATE__' state.yaml; then
  echo "This repository is already initialized (state.yaml has a code other than __STATE__)." >&2
  exit 1
fi

move() {
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    git mv "$1" "$2"
  else
    mv "$1" "$2"
  fi
}

# Replaces __STATE__ in a file. Written out rather than `sed -i`, whose flags differ
# between macOS and Linux.
fill_in() {
  local tmp
  tmp="$(mktemp)"
  sed "s/__STATE__/${code}/g" "$1" > "$tmp"
  cat "$tmp" > "$1"
  rm -f "$tmp"
}

move "tokens/__STATE__.json" "tokens/${code}.json"
move "styles/___STATE__.scss" "styles/_${code}.scss"

fill_in state.yaml
fill_in "styles/_${code}.scss"
fill_in config/appsettings.json
fill_in config/appsettings.example.json
fill_in config/portal.env.example
fill_in config/checker.env.example

cat <<EOF
Initialized for state "${code}".

Next:
  1. Replace every REPLACE_ME value and example.com link in state.yaml and config/.
  2. Keep the Summer EBT logo in images/ or replace it; add a seal if your design has one.
  3. Change tokens/${code}.json and the files in content/ as your design and copy need.
  4. Map your backend in config/state-backend.yaml, and set config/behavior.yaml
     to match your backend and sign-in provider.
  5. Run: npm ci && npm run validate
EOF
