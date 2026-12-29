#!/bin/bash
# Packs the code for the sealed machine from the last saved version in git, and writes its number into the compose file:  deploy/phala/pack.sh
# The same files always give the same number, on every computer. It sends nothing anywhere.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; cd "$here/../.."; what=(server mind site.json); out="$here/out"; mkdir -p "$out"
[ -z "$(git status --porcelain -- "${what[@]}" deploy/phala/docker-compose.yml)" ] || { echo "There are changes that are not saved in git yet."; exit 1; }
git cat-file -e HEAD:mind/door.py || { echo "The door of Hermes is not in git."; exit 1; }
git -c core.autocrlf=false -c tar.umask=0022 archive --format=tar --mtime=2026-01-01T00:00:00Z 'HEAD^{tree}' "${what[@]}" > "$out/code.tar"
sum="$(shasum -a 256 "$out/code.tar" | cut -d' ' -f1)"; mv "$out/code.tar" "$out/$sum.tar"
sed "s/CODE_SHA256_HERE/$sum/g" "$here/docker-compose.yml" > "$out/docker-compose.yml"
if grep -q "GUVjkDX7iWDkGidT4cussffPXfKn6YpkdaoXeQZxN8St');" server/src/chain/config.ts; then echo "Careful: SINGULARITY_WALLET is still the practice address, so the keeper will refuse to start."; fi
echo "$sum"
