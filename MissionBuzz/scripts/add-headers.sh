#!/usr/bin/env bash
# Puts the Apache 2.0 header on every source file that lacks it. Run from MissionBuzz.
cd "$(dirname "$0")/.." || exit 1
find src eval scripts vitest.config.ts -type f \( -name '*.ts' -o -name '*.mjs' \) 2>/dev/null | while read -r f; do
  if ! head -1 "$f" | grep -q '^// Copyright'; then
    { cat scripts/header.txt; echo; cat "$f"; } > "$f.tmp" && mv "$f.tmp" "$f"
    echo "header added: $f"
  fi
done
