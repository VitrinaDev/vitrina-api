#!/usr/bin/env bash
# The type check of @vitrina/api (`pnpm run typecheck`; the mirror's CI and its
# release.sh call that too): runs tsrs, the Rust port of the TypeScript 7.1 checker
# (github.com/oxc-project/tsrs). It is a devDependency of this package, pinned
# exactly, because the package is mirrored to a standalone repo (VitrinaDev/vitrina-api)
# where it must work alone. The old compiler stays one command away:
# `pnpm run typecheck:tsc`. Builds (tsup) keep their own TypeScript.
#
# Needs src/generated/ (`pnpm run generate`; the mirror commits it).
#
# Fails loudly, never green by accident:
#   - a missing or crashing binary is a non-zero exit, passed through;
#   - a run that reports fewer files than the package's sources hold (a broken include
#     that "checks" nothing, or stats missing from the output) is exit 1.
#
#   scripts/typecheck-tsrs.sh
#   TSRS_CMD="pnpm dlx --package=typescript@7.1.2 tsc" scripts/typecheck-tsrs.sh   (official TS 7.1)
set -euo pipefail
cd "$(dirname "$0")/.."

read -r -a cmd <<<"${TSRS_CMD:-node_modules/.bin/tsrs}"
"${cmd[@]}" --version >/dev/null

out=$(mktemp)
trap 'rm -f "${out:?}"' EXIT
start=$(date +%s)
set +e
"${cmd[@]}" --noEmit --incremental false -p tsconfig.json --extendedDiagnostics >"$out" 2>&1
rc=$?
set -e
# Diagnostics first, the statistics after them.
grep -v -E '^[A-Za-z][A-Za-z0-9 :+()-]*: +[0-9.]+[sKM]?$' "$out" || true
files=$(awk '/^Files:/{print $2}' "$out" | tail -1)
want=$(git ls-files 'src/*.ts' 'test/*.ts' 'scripts/*.ts' tsup.config.ts vitest.config.ts | wc -l | tr -d ' ')
secs=$(( $(date +%s) - start ))
if [ "$rc" != 0 ]; then echo "typecheck-tsrs: RED (exit $rc in ${secs}s)"; exit "$rc"; fi
if [ -z "${files:-}" ] || [ "$files" -lt "$want" ]; then
  echo "typecheck-tsrs: RED: the compiler reported ${files:-no} files but the package holds $want sources; the config checks less than the code"
  exit 1
fi
echo "typecheck-tsrs: GREEN ($files files, $want sources, ${secs}s; $("${cmd[@]}" --version))"
