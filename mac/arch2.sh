#!/bin/bash
# Refresh a corrected source file onto the Mac, then archive build 11.
#   curl -s --location --output c.sh flightcrew.fit/mac/arch2.sh; sh c.sh
# Dec 1 2026.
set -u
N="${1:-11}"
P="$HOME/Desktop/flightcrewfitness"
S="$HOME/Desktop/pilot-program/ios-scaffold"
ARCH="$HOME/Desktop/FCF-build-$N.xcarchive"
LOG="$HOME/Desktop/arch2-$N.log"
XCB="$HOME/Desktop/xcb2-$N.log"
PB=/usr/libexec/PlistBuddy
LOGURL="https://dnxkydxbyihgsictbzjz.supabase.co/functions/v1/fcf-maclog"
export PATH="/opt/homebrew/opt/ruby/bin:/opt/homebrew/bin:$PATH"
{
echo "=== arch2 build $N  $(date) ==="
echo "=== refresh corrected sources ==="
curl -s --location --output "$P/FCFWidgets/FCFWidgets.swift" https://flightcrew.fit/mac/widgets.swift \
  && echo "  FCFWidgets.swift refreshed ($(wc -c < "$P/FCFWidgets/FCFWidgets.swift") bytes, $(grep -c deepLink "$P/FCFWidgets/FCFWidgets.swift") deepLink lines)"
cp "$P/FCFWidgets/FCFWidgets.swift" "$S/FCFWidgets/FCFWidgets.swift" 2>/dev/null
echo "=== archiving ==="
rm -rf "$ARCH"
xcodebuild -project "$P/FlightCrewFitness.xcodeproj" -scheme FlightCrewFitness -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCH" -allowProvisioningUpdates archive > "$XCB" 2>&1
echo "result: $(grep -E 'ARCHIVE (SUCCEEDED|FAILED)' "$XCB" | tail -1)"
echo "errors ($(grep -c 'error: ' "$XCB")):"
grep 'error: ' "$XCB" | sed 's#.*/flightcrewfitness/##' | sort -u | cut -c1-260 | head -25 | sed 's/^/   /'
echo "warnings about our new files:"
grep 'warning: ' "$XCB" | grep -E 'FCFWidgets|FCFShare|FCFShared|Build11|FCFIntents' | sort -u | cut -c1-200 | head -10 | sed 's/^/   /'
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
  echo "  entitlements: $(codesign -d --entitlements - --xml "$APPB" 2>/dev/null | grep -o 'applinks:[a-z.]*\|group\.fit\.flightcrew\.app\|sustained-execution\|aps-environment' | sort -u | tr '\n' ' ')"
else
  echo "ARCHIVE FAILED, last 20 lines:"
  tail -20 "$XCB" | sed 's/^/   /'
fi
echo "=== finished $(date) ==="
} > "$LOG" 2>&1
curl -s -X POST "$LOGURL?name=arch2-$N" --data-binary @"$LOG"
echo
tail -14 "$LOG"
