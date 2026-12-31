#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app="Toki-Dash.app/Contents"
work="$(mktemp -d)"
mkdir -p "$app/MacOS" "$app/Resources" "$work/Dash.iconset"
swift -module-cache-path "${SWIFT_MODULE_CACHE:-$work/cache}" mac/Artwork.swift "$work"
cp "$work/Dash.icns" "$app/Resources/"
cp assets/TokiPeak.svg "$app/Resources/"
cp "$work/Peak.png" "$app/Resources/"
cp "$work/Dash.iconset/icon_256x256.png" assets/dash-icon.png
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Toki-Dash</string>
<key>CFBundleName</key><string>Toki-Dash</string>
<key>CFBundleIconFile</key><string>Dash</string>
<key>CFBundleIdentifier</key><string>com.olitoki.tokidash</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSPrincipalClass</key><string>NSApplication</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
swiftc -module-cache-path "${SWIFT_MODULE_CACHE:-$work/cache}" -parse-as-library mac/{Dash,Service,Operations,Health,Tickets,TicketMarkup,TicketAlerts,Manager}.swift -o "$work/Toki-Dash"
mv "$work/Toki-Dash" "$app/MacOS/Toki-Dash"
codesign --force --sign - "Toki-Dash.app"
