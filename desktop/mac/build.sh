#!/bin/sh
# Builds dist/mac/Atlas.app. Needs a Mac with Xcode's command line tools, and "npm install" first.
set -eu
cd "$(dirname "$0")/../.."
app=dist/mac/Atlas.app
version=$(node -p "require('./package.json').version")

npm run build --silent
rm -rf dist/mac
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/dist" "$app/Contents/Resources/node_modules" dist/mac/Atlas.iconset

swiftc -O -swift-version 5 desktop/mac/*.swift -o "$app/Contents/MacOS/Atlas"

# Everything the server needs travels inside, so the app also works without this folder.
cp -R dist/client dist/server "$app/Contents/Resources/dist/"
cp -R templates package.json desktop/mac/server.mjs desktop/mac/human.mjs "$app/Contents/Resources/"
cp -R node_modules/diff node_modules/yaml "$app/Contents/Resources/node_modules/"

for size in 16 32 128 256 512; do
  sips -z $size $size desktop/mac/icon.png --out "dist/mac/Atlas.iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z $double $double desktop/mac/icon.png --out "dist/mac/Atlas.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns dist/mac/Atlas.iconset -o "$app/Contents/Resources/Atlas.icns"
rm -r dist/mac/Atlas.iconset

cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Atlas</string>
  <key>CFBundleExecutable</key><string>Atlas</string>
  <key>CFBundleIdentifier</key><string>io.github.saifulshaik.atlas</string>
  <key>CFBundleIconFile</key><string>Atlas</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>Atlas listens while you talk to it. Your voice is turned into words on this Mac. It is not recorded and does not leave it.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>Atlas turns what you say into words on this Mac.</string>
  <key>NSBluetoothAlwaysUsageDescription</key><string>Atlas notices when the phone you choose comes near this Mac, so that it can greet you. It keeps no history, and nothing leaves this Mac.</string>
  <key>NSAppleEventsUsageDescription</key><string>Atlas works in your other programs when you ask it to.</string>
  <key>NSCalendarsFullAccessUsageDescription</key><string>Atlas tells you what is on, and writes what you ask for into a calendar of its own. It changes nothing in your other calendars.</string>
  <key>NSCalendarsUsageDescription</key><string>Atlas tells you what is on, and writes what you ask for into a calendar of its own. It changes nothing in your other calendars.</string>
  <key>NSRemindersFullAccessUsageDescription</key><string>Atlas puts your payments and dated tasks into a list of its own, so that your iPhone reminds you. It touches no other reminders.</string>
  <key>NSRemindersUsageDescription</key><string>Atlas puts your payments and dated tasks into a list of its own, so that your iPhone reminds you. It touches no other reminders.</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
codesign --force --sign - "$app"
echo "Built $app"
