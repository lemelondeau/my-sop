#!/bin/zsh
set -eu
umask 077
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "${0:A:h}"
repo="$PWD"
dir="$HOME/Library/Application Support/MyLife-Mac"
label=local.mylife.backup
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$label.plist"
mkdir -p "$dir/Backups" "$HOME/Library/LaunchAgents"
cp tools/mac/{server,cert}.cjs "$dir/"
cd "$dir"
node cert.cjs "$(scutil --get LocalHostName).local"
node - "$plist" "$label" <<'NODE'
const fs=require('node:fs')
const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;')
fs.writeFileSync(process.argv[2],`<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>${process.argv[3]}</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>server.cjs</string></array>
<key>WorkingDirectory</key><string>${xml(process.cwd())}</string>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
</dict></plist>`)
NODE
plutil -lint "$plist"
launchctl bootout "$domain/$label" 2>/dev/null || true
launchctl bootstrap "$domain" "$plist"
host=$(node -p "require('./config.json').host")
curl --retry 4 --retry-connrefused --noproxy '*' --silent --show-error --fail --cacert public.pem --resolve "${host}:8743:127.0.0.1" -H "Origin: https://lemelondeau.github.io" -X OPTIONS "https://${host}:8743/backup"
echo "服务已启动。备份目录为 $dir/Backups"
open -R "$dir/MyLife-Mac.cer"
cd "$repo"
release=$(git log -1 --format=%H --fixed-strings --grep='Enable paired Mac backups and offline readiness')
if [[ -n "$release" ]]; then
  git push origin "${release}:refs/heads/main" || echo 'GitHub 发布失败，请检查网络后重试。'
fi
read -r '?请保存配对码。按回车关闭窗口，不影响自动备份。'
