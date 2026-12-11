#!/bin/sh
# Release: ./release.sh 1.2.3
# Der Server cached Moduldateien ~1 Tag. Deshalb heißt die JS-Datei im Release ki-tisch-<version>.js,
# damit jeder Browser nach einem Update sicher die neue Datei lädt.
set -e
V="$1"; [ -n "$V" ] || { echo "Version fehlt"; exit 1; }
node --check ki-tisch.js
node -e '
const fs=require("fs"),v=process.argv[1],m=JSON.parse(fs.readFileSync("module.json","utf8"));
m.version=v; m.esmodules=["ki-tisch-"+v+".js"];
m.download="https://github.com/dominiquelehmann1997-ops/foundry-ki-tisch/releases/download/v"+v+"/module.zip";
fs.writeFileSync("module.json",JSON.stringify(m,null,2)+"\n");' "$V"
rm -rf dist && mkdir dist && cp module.json README.md dist/ && cp ki-tisch.js "dist/ki-tisch-$V.js"
rm -f module.zip && (cd dist && powershell -NoProfile -Command "Compress-Archive -Force -Path * -DestinationPath ../module.zip")
git add module.json ki-tisch.js README.md release.sh
git -c user.name="DM" -c user.email="dm@users.noreply.github.com" commit -q -m "$V" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push -q
gh release create "v$V" module.zip module.json --title "$V" --notes "${2:-$V}"
