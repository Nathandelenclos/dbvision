#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
pulls=$(mktemp)
trap 'rm -f "$pulls"' EXIT
printf '%s\n' '{"number":17,"title":"Fix the explorer","body":"Related to #81"}' > "$pulls"

validate() {
  jq -cse --slurpfile pulls "$pulls" -f release-notes.jq <<< "$1"
}

expect_summary() {
  local actual
  actual=$(validate "$1") || exit 1
  [[ $actual == "$2" ]] || exit 1
}

expect_summary '{"summary":"## Summary\nThe explorer now loads tables (#17).\n\n## Upgrade notes\nNo action required."}' \
  '"## Summary\nThe explorer now loads tables (#17).\n\n## Upgrade notes\nNo action required."'
expect_summary '{"summary":"A change with no PR reference."}' '"A change with no PR reference."'

for invalid in '' '{}' '{"summary":"  "}' '{"summary":17}' '{"summary":"Includes #17 and #81."}' '{"summary":"Includes #170."}' '{"summary":"First"} {"summary":"Second"}'; do
  if validate "$invalid" >/dev/null; then
    printf 'Accepted invalid release summary: %s\n' "$invalid" >&2
    exit 1
  fi
done

: > "$pulls"
expect_summary '{"summary":"A direct commit without a PR."}' '"A direct commit without a PR."'
if validate '{"summary":"An unknown PR (#17)."}' >/dev/null; then
  exit 1
fi
