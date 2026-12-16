#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
version=$(node -p 'require("./src/extension/manifest.json").version')
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p releases "$stage/src/cli" "$stage/src/mcp" "$stage/src/extension"
cp mcp.js package.json LICENSE src/mcp/manifest.json "$stage"
cp src/mcp/server.js "$stage/src/mcp/"
cp src/cli/form-sift.js "$stage/src/cli/"
cp src/extension/answers.js src/extension/manifest.json "$stage/src/extension/"
npx --yes @anthropic-ai/mcpb@2.1.2 pack "$stage" "$PWD/releases/AutoQuiz-$version.mcpb"
unzip -tq "releases/AutoQuiz-$version.mcpb"
archive="AutoQuiz-$version.zip"
zip -j -X "$stage/$archive" src/extension/*.js src/extension/*.css src/extension/*.html src/extension/*.json src/extension/icon.png
unzip -tq "$stage/$archive"
mv "$stage/$archive" "releases/$archive"

# Retire the separate Chromium build only after verifying its replacement.
rm -f "releases/AutoQuiz-$version-chromium.zip"

# Preserve newer builds on rollback.
node --input-type=module - "$version" <<'JS'
import { readdirSync, unlinkSync } from 'node:fs';
const current = process.argv[2].split('.').map(Number);
function prune(dir, pattern) {
  for (const file of readdirSync(dir, { withFileTypes: true })) {
    const match = pattern.exec(file.name);
    if (!file.isFile() || !match) continue;
    const diff = match[1].split('.').map((n, i) => Number(n) - current[i]).find(n => n !== 0) ?? 0;
    if (diff < 0 || (diff === 0 && file.name.startsWith('AutoQuiz-Codex-'))) unlinkSync(`${dir}/${file.name}`);
  }
}
prune('releases', /^AutoQuiz-(\d+\.\d+\.\d+)(?:-chromium)?\.(?:zip|mcpb)$/);
prune('releases', /^AutoQuiz-Codex-(\d+\.\d+\.\d+)\.zip$/);
prune('src/extension', /^AutoQuiz-Setup-(\d+\.\d+\.\d+)\.cjs$/);
JS
