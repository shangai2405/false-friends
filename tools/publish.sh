#!/bin/sh
# Build for the live address and push dist/ to the gh-pages branch.
#   tools/publish.sh https://you.github.io/false-friends ../agentic-web
set -e
cd "$(dirname "$0")/.."
node tools/build.mjs --home "$1" --spec "$2"
remote=$(git remote get-url origin)
name=$(git config user.name)
email=$(git config user.email)
work=$(mktemp -d)
cp -R dist/. "$work"/
cd "$work"
git init -q -b gh-pages && git add -A && git -c user.name="$name" -c user.email="$email" commit -qm "Publish site"
git push -f "$remote" gh-pages
rm -rf "$work"
