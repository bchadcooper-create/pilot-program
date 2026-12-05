#!/bin/bash
# Refresh every source from the site and archive, with the build number as
# the first argument:
#   curl -s --location --output e.sh flightcrew.fit/mac/arch5.sh; sh e.sh 13
# Dec 2 2026. Build 13: verifies each build 13 addition arrived first.
# Dec 5 2026: reads the archived app's own Info.plist before you upload and
# blocks on a missing privacy string. Build 15 shipped an unexplained
# location background mode and Apple rejected it under Guideline 2.5.4.
set -u
N="${1:-}"
V="${2:-}"
if [ -z "$N" ] || [ -z "$V" ]; then
  echo "usage: sh e.sh <build> <version>    e.g.  sh e.sh 16 1.6"
  echo "refusing to guess: the old default was 13 / 1.3 and 1.5 (15) has shipped."
  exit 1
fi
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
  IP="$APPB/Info.plist"
  echo "  version $($PB -c 'Print :CFBundleShortVersionString' "$IP") build $($PB -c 'Print :CFBundleVersion' "$IP")"
  echo "  extensions: $(ls "$APPB/PlugIns" 2>/dev/null | tr '\n' ' ')"
  echo ""
  echo "=== what Apple will actually review (read from inside the archive) ==="
  # The pbxproj INFOPLIST_KEY_* settings override Info.plist, so the copy in
  # the repo proves nothing. Only the built app's plist is the truth.
  GATE=0
  BGM=$($PB -c 'Print :UIBackgroundModes' "$IP" 2>/dev/null | tr -d ' ' | tr '\n' ',' | sed 's/Array{,//; s/,}.*//')
  echo "  UIBackgroundModes ...... ${BGM:-(none)}"
  for K in NSLocationWhenInUseUsageDescription NSHealthShareUsageDescription \
           NSHealthUpdateUsageDescription NSCameraUsageDescription \
           NSMicrophoneUsageDescription NSPhotoLibraryAddUsageDescription \
           NSPhotoLibraryUsageDescription NSCalendarsFullAccessUsageDescription; do
    VAL=$($PB -c "Print :$K" "$IP" 2>/dev/null)
    if [ -z "$VAL" ]; then
      echo "  *** MISSING  $K"
      GATE=1
    else
      printf '  ok  %-42s %s\n' "$K" "$(echo "$VAL" | cut -c1-58)"
    fi
  done
  case ",$BGM," in
    *,location,*)
      echo ""
      echo "  !!! UIBackgroundModes contains 'location'."
      echo "      Apple rejected build 15 over this on Dec 2 2026, Guideline 2.5.4."
      echo "      Before uploading, the App Review notes must name the feature that"
      echo "      needs it (Outdoor Run and Walking draw a route with the screen off)"
      echo "      and state that the app asks for When In Use, not Always."
      ;;
    *)
      echo ""
      echo "  NOTE: no 'location' background mode. Route recording will stop as soon"
      echo "        as the screen locks. Fine if that was deliberate; a silent"
      echo "        regression if it was not."
      ;;
  esac
  if [ "$GATE" = 1 ]; then
    echo ""
    echo "  ######################################################################"
    echo "  DO NOT UPLOAD. A privacy string is missing from the built app."
    echo "  Apple rejects on this. Check the INFOPLIST_KEY_ lines in project.pbxproj"
    echo "  first: they override Info.plist and are the usual cause."
    echo "  ######################################################################"
  else
    echo ""
    echo "  all privacy strings present. open this next: open ~/desktop/fcf-build-$N.xcarchive"
  fi
else
  echo "ARCHIVE FAILED, last 15 lines:"
  tail -15 "$XCB" | sed 's/^/   /'
fi
echo "=== finished $(date) ==="
} > "$LOG" 2>&1
curl -s -X POST "$LOGURL?name=arch5-$N" --data-binary @"$LOG"
echo
tail -12 "$LOG"
