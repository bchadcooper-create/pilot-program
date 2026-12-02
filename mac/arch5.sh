#!/bin/bash
# Refresh every source from the site and archive, with the build number as
# the first argument:
#   curl -s --location --output e.sh flightcrew.fit/mac/arch5.sh; sh e.sh 13
# Dec 2 2026. Build 13: verifies each build 13 addition arrived first.
set -u
N="${1:-13}"
V="${2:-1.3}"
P="$HOME/Desktop/flightcrewfitness"
S="$HOME/Desktop/pilot-program/ios-scaffold"
PBX="$P/FlightCrewFitness.xcodeproj/project.pbxproj"
B="https://flightcrew.fit/mac"
ARCH="$HOME/Desktop/FCF-build-$N.xcarchive"
LOG="$HOME/Desktop/arch5-$N.log"
XCB="$HOME/Desktop/xcb4-$N.log"
PB=/usr/libexec/PlistBuddy
LOGURL="https://dnxkydxbyihgsictbzjz.supabase.co/functions/v1/fcf-maclog"
export PATH="/opt/homebrew/opt/ruby/bin:/opt/homebrew/bin:$PATH"
get () {
  curl -s --location --output "$2" "$B/$1" && echo "  $(basename "$2") $(wc -c < "$2")" || echo "  FAILED $1"
  [ -n "${3:-}" ] && cp "$2" "$S/$3" 2>/dev/null
  return 0
}
{
echo "=== arch5 build $N version $V  $(date) ==="
echo "=== refresh every source ==="
get notif.swift    "$P/FlightCrewFitness/NotificationManager.swift"      "FlightCrewFitness/NotificationManager.swift"
get vc.swift       "$P/FlightCrewFitness/ViewController.swift"           "FlightCrewFitness/ViewController.swift"
get appdel.swift   "$P/FlightCrewFitness/AppDelegate.swift"              "FlightCrewFitness/AppDelegate.swift"
get scenedel.swift "$P/FlightCrewFitness/SceneDelegate.swift"            "FlightCrewFitness/SceneDelegate.swift"
get hk.swift       "$P/FlightCrewFitness/HealthKitManager.swift"         "FlightCrewFitness/HealthKitManager.swift"
get hk11.swift     "$P/FlightCrewFitness/HealthKitManager+Build11.swift" "FlightCrewFitness/HealthKitManager+Build11.swift"
get b11feat.swift  "$P/FlightCrewFitness/Build11Features.swift"          "FlightCrewFitness/Build11Features.swift"
get intents.swift  "$P/FlightCrewFitness/FCFIntents.swift"               "FlightCrewFitness/FCFIntents.swift"
get info.plist     "$P/FlightCrewFitness/Info.plist"                     "FlightCrewFitness/Info.plist"
get shared.swift   "$P/Shared/FCFShared.swift"                           "Shared/FCFShared.swift"
get widgets.swift  "$P/FCFWidgets/FCFWidgets.swift"                      "FCFWidgets/FCFWidgets.swift"
get share.swift    "$P/FCFShare/ShareViewController.swift"               "FCFShare/ShareViewController.swift"
echo "=== build 13 additions present? (each must be 1 or more) ==="
# A curl that fails leaves the old file in place and the archive looks fine,
# so every change is checked by name before anything is built.
echo "  bio read     readBio ................ $(grep -c 'readBio' "$P/FlightCrewFitness/HealthKitManager+Build11.swift")"
echo "  dob type     dateOfBirth ............ $(grep -c 'dateOfBirth' "$P/FlightCrewFitness/HealthKitManager+Build11.swift")"
echo "  height read  latestEver ............. $(grep -c 'latestEver' "$P/FlightCrewFitness/HealthKitManager+Build11.swift")"
echo "  hrv date fn  latestHRVSample ........ $(grep -c 'latestHRVSample' "$P/FlightCrewFitness/HealthKitManager+Build11.swift")"
echo "  hrv date use latestHRVSample in hk ... $(grep -c 'latestHRVSample' "$P/FlightCrewFitness/HealthKitManager.swift")"
echo "  hrv payload  hrvDate ................ $(grep -c 'hrvDate' "$P/FlightCrewFitness/HealthKitManager.swift")"
echo "  dob iso      dobIso ................. $(grep -c 'dobIso' "$P/FlightCrewFitness/HealthKitManager+Build11.swift")"
echo "  la label     ELAPSED ................ $(grep -c 'ELAPSED' "$P/FCFWidgets/FCFWidgets.swift")"
echo "  mic string   NSMicrophoneUsage ...... $(grep -c 'NSMicrophoneUsageDescription' "$P/FlightCrewFitness/Info.plist")"
echo "=== build 12 fixes still present? (regression guard) ==="
echo "  crash guard  plistSafe .............. $(grep -c 'plistSafe' "$P/FlightCrewFitness/NotificationManager.swift")"
echo "  widget text  fcfInk ................. $(grep -c 'fcfInk' "$P/FCFWidgets/FCFWidgets.swift")"
echo "  shared flag  sessionActive .......... $(grep -c 'sessionActive' "$P/Shared/FCFShared.swift")"
echo "  siri names   INAlternativeAppNames .. $(grep -c 'INAlternativeAppNames' "$P/FlightCrewFitness/Info.plist")"
echo "  live activty doomed (endAll fix) .... $(grep -c 'doomed' "$P/FlightCrewFitness/Build11Features.swift")"
echo "=== set the build number ==="
sed -i '' "s/CURRENT_PROJECT_VERSION = [0-9]*;/CURRENT_PROJECT_VERSION = $N;/g" "$PBX"
sed -i '' "s/MARKETING_VERSION = [0-9.]*;/MARKETING_VERSION = $V;/g" "$PBX"
echo "  $(grep -o 'MARKETING_VERSION = [0-9.]*\|CURRENT_PROJECT_VERSION = [0-9]*' "$PBX" | sort -u | tr '\n' ' ')"
echo "=== archiving ==="
rm -rf "$ARCH"
xcodebuild -project "$P/FlightCrewFitness.xcodeproj" -scheme FlightCrewFitness -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCH" -allowProvisioningUpdates archive > "$XCB" 2>&1
echo "result: $(grep -E 'ARCHIVE (SUCCEEDED|FAILED)' "$XCB" | tail -1)"
echo "errors ($(grep -c 'error: ' "$XCB")):"
grep 'error: ' "$XCB" | sed 's#.*/FlightCrewFitness/##; s#.*/flightcrewfitness/##' | sort -u | cut -c1-240 | head -25 | sed 's/^/   /'
APPB="$ARCH/Products/Applications/FlightCrewFitness.app"
if [ -d "$APPB" ]; then
  echo "ARCHIVE OK: $ARCH"
  echo "  version $($PB -c 'Print :CFBundleShortVersionString' "$APPB/Info.plist") build $($PB -c 'Print :CFBundleVersion' "$APPB/Info.plist")"
  echo "  extensions: $(ls "$APPB/PlugIns" 2>/dev/null | tr '\n' ' ')"
  echo "  open this next: open ~/desktop/fcf-build-$N.xcarchive"
else
  echo "ARCHIVE FAILED, last 15 lines:"
  tail -15 "$XCB" | sed 's/^/   /'
fi
echo "=== finished $(date) ==="
} > "$LOG" 2>&1
curl -s -X POST "$LOGURL?name=arch5-$N" --data-binary @"$LOG"
echo
tail -12 "$LOG"
