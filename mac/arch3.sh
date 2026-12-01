#!/bin/bash
# Refresh every build 11 source file from the site, then archive.
#   curl -s --location --output d.sh flightcrew.fit/mac/arch3.sh; sh d.sh
# Each fix is: republish the file, run this again. Dec 1 2026.
set -u
N="${1:-11}"
P="$HOME/Desktop/flightcrewfitness"
S="$HOME/Desktop/pilot-program/ios-scaffold"
B="https://flightcrew.fit/mac"
ARCH="$HOME/Desktop/FCF-build-$N.xcarchive"
LOG="$HOME/Desktop/arch3-$N.log"
XCB="$HOME/Desktop/xcb3-$N.log"
PB=/usr/libexec/PlistBuddy
LOGURL="https://dnxkydxbyihgsictbzjz.supabase.co/functions/v1/fcf-maclog"
export PATH="/opt/homebrew/opt/ruby/bin:/opt/homebrew/bin:$PATH"
get () { # url-name  destination
  curl -s --location --output "$2" "$B/$1" && echo "  $(basename "$2") $(wc -c < "$2") bytes" || echo "  FAILED $1"
  cp "$2" "$S/${3:-}" 2>/dev/null
}
{
echo "=== arch3 build $N  $(date) ==="
echo "=== refresh sources ==="
get b11feat.swift "$P/FlightCrewFitness/Build11Features.swift"        "FlightCrewFitness/Build11Features.swift"
get intents.swift "$P/FlightCrewFitness/FCFIntents.swift"             "FlightCrewFitness/FCFIntents.swift"
get hk11.swift    "$P/FlightCrewFitness/HealthKitManager+Build11.swift" "FlightCrewFitness/HealthKitManager+Build11.swift"
get shared.swift  "$P/Shared/FCFShared.swift"                         "Shared/FCFShared.swift"
get widgets.swift "$P/FCFWidgets/FCFWidgets.swift"                    "FCFWidgets/FCFWidgets.swift"
get share.swift   "$P/FCFShare/ShareViewController.swift"             "FCFShare/ShareViewController.swift"
echo "=== archiving ==="
rm -rf "$ARCH"
xcodebuild -project "$P/FlightCrewFitness.xcodeproj" -scheme FlightCrewFitness -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCH" -allowProvisioningUpdates archive > "$XCB" 2>&1
echo "result: $(grep -E 'ARCHIVE (SUCCEEDED|FAILED)' "$XCB" | tail -1)"
echo "errors ($(grep -c 'error: ' "$XCB")):"
grep 'error: ' "$XCB" | sed 's#.*/FlightCrewFitness/##; s#.*/flightcrewfitness/##' | sort -u | cut -c1-240 | head -30 | sed 's/^/   /'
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
  echo "ARCHIVE FAILED, last 15 lines:"
  tail -15 "$XCB" | sed 's/^/   /'
fi
echo "=== finished $(date) ==="
} > "$LOG" 2>&1
curl -s -X POST "$LOGURL?name=arch3-$N" --data-binary @"$LOG"
echo
tail -16 "$LOG"
