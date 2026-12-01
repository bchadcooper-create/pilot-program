#!/bin/bash
# Archive build 11 on the cloud Mac and post the result back.
#   curl -s --location --output a.sh flightcrew.fit/mac/arch.sh; sh a.sh
# The project is already wired by then; this only de-duplicates sources as a
# safety net, archives, and reports. Dec 1 2026.
set -u
N="${1:-11}"
P="$HOME/Desktop/flightcrewfitness"
PBX="$P/FlightCrewFitness.xcodeproj/project.pbxproj"
ARCH="$HOME/Desktop/FCF-build-$N.xcarchive"
LOG="$HOME/Desktop/arch-$N.log"
XCB="$HOME/Desktop/xcb-$N.log"
PB=/usr/libexec/PlistBuddy
LOGURL="https://dnxkydxbyihgsictbzjz.supabase.co/functions/v1/fcf-maclog"
export PATH="/opt/homebrew/opt/ruby/bin:/opt/homebrew/bin:$PATH"
{
echo "=== archive build $N  $(date) ==="
echo "--- xcode account check:"
defaults read com.apple.dt.Xcode DVTDeveloperAccountManagerAppleIDLists 2>/dev/null | head -5 || echo "   (none readable)"
echo "--- targets: $(grep -o 'productName = [A-Za-z]*' "$PBX" | sort -u | tr '\n' ' ')"
echo "--- versions: $(grep -o 'MARKETING_VERSION = [0-9.]*\|CURRENT_PROJECT_VERSION = [0-9]*' "$PBX" | sort -u | tr '\n' ' ')"

echo "=== dedupe safety net ==="
curl -s --location --output /tmp/g.rb https://flightcrew.fit/mac/fix2.rb && ruby /tmp/g.rb 2>&1 | tail -8

echo "=== archiving, this takes a few minutes ==="
rm -rf "$ARCH"
xcodebuild -project "$P/FlightCrewFitness.xcodeproj" -scheme FlightCrewFitness -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCH" -allowProvisioningUpdates archive > "$XCB" 2>&1
echo "result: $(grep -E 'ARCHIVE (SUCCEEDED|FAILED)' "$XCB" | tail -1)"
echo "errors ($(grep -c 'error: ' "$XCB")):"
grep 'error: ' "$XCB" | sed 's#.*/flightcrewfitness/##' | sort -u | cut -c1-260 | head -25 | sed 's/^/   /'
APPB="$ARCH/Products/Applications/FlightCrewFitness.app"
if [ -d "$APPB" ]; then
  echo "ARCHIVE OK: $ARCH"
  echo "  version $($PB -c 'Print :CFBundleShortVersionString' "$APPB/Info.plist") build $($PB -c 'Print :CFBundleVersion' "$APPB/Info.plist")"
  echo "  extensions: $(ls "$APPB/PlugIns" 2>/dev/null | tr '\n' ' ')"
  echo "  background modes: $($PB -c 'Print :UIBackgroundModes' "$APPB/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "  bg task ids: $($PB -c 'Print :BGTaskSchedulerPermittedIdentifiers' "$APPB/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "  live activities: $($PB -c 'Print :NSSupportsLiveActivities' "$APPB/Info.plist" 2>&1)"
  echo "  url scheme: $($PB -c 'Print :CFBundleURLTypes:0:CFBundleURLSchemes' "$APPB/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "  microphone, want none: $($PB -c 'Print :NSMicrophoneUsageDescription' "$APPB/Info.plist" 2>&1 | cut -c1-40)"
  echo "  health write: $($PB -c 'Print :NSHealthUpdateUsageDescription' "$APPB/Info.plist" 2>&1 | cut -c1-70)"
  echo "  entitlements: $(codesign -d --entitlements - --xml "$APPB" 2>/dev/null | grep -o 'applinks:[a-z.]*\|group\.fit\.flightcrew\.app\|sustained-execution' | sort -u | tr '\n' ' ')"
else
  echo "ARCHIVE FAILED, last 25 lines:"
  tail -25 "$XCB" | sed 's/^/   /'
fi
echo "=== finished $(date) ==="
} > "$LOG" 2>&1
curl -s -X POST "$LOGURL?name=arch-$N" --data-binary @"$LOG"
echo
tail -14 "$LOG"
