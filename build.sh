#!/bin/zsh
# Builds "Value Tool.app" next to this script. Needs only the Xcode command line tools.
set -euo pipefail
cd "${0:a:h}"

swift build -c release
bin="$(swift build -c release --show-bin-path)"

app="Value Tool.app"
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$bin/ValueTool" "$app/Contents/MacOS/ValueTool"
cp -R web "$app/Contents/Resources/web"
swift tools/icon.swift .build/AppIcon.iconset
iconutil -c icns .build/AppIcon.iconset -o "$app/Contents/Resources/AppIcon.icns"

cat > "$app/Contents/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Value Tool</string>
  <key>CFBundleIdentifier</key><string>local.valuetool.mac</string>
  <key>CFBundleExecutable</key><string>ValueTool</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>14.5</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.graphics-design</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>CFBundleDocumentTypes</key>
  <array><dict>
    <key>CFBundleTypeName</key><string>Image</string>
    <key>CFBundleTypeRole</key><string>Viewer</string>
    <key>LSHandlerRank</key><string>Alternate</string>
    <key>LSItemContentTypes</key><array><string>public.image</string></array>
  </dict></array>
</dict>
</plist>
EOF
codesign --force --sign - "$app"
echo "Built $PWD/$app"
