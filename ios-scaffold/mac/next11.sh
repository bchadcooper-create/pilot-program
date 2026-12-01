#!/bin/bash
# Build 11 (Dec 1 2026). Run on the cloud Mac from ~/Desktop/pilot-program:
#     git pull -q origin main; sh ios-scaffold/mac/next11.sh 11 1.3
#
# Same job as next.sh (copy code in, set build number, archive, open the
# Organizer) plus build 11's additions:
#   - copies the new main-app files (Build11Features.swift, FCFIntents.swift,
#     HealthKitManager+Build11.swift) and the shared file (Shared/FCFShared.swift)
#   - copies the widget and share extension sources into their target folders
#     IF those targets exist (see README-XcodeSetup.md, "Build 11 targets");
#     without them the archive still succeeds, just without widgets / share
#   - adds App Groups to the main entitlements, removes Sustained Execution
#   - sets NSSupportsLiveActivities and the URL scheme in the project's own
#     INFOPLIST_KEY_ copies, removes the microphone string
#
# ONE-TIME XCODE STEPS (cannot be scripted; about 10 minutes):
#   1. File > Add Files: Build11Features.swift, FCFIntents.swift,
#      HealthKitManager+Build11.swift (into the FlightCrewFitness group) and
#      Shared/FCFShared.swift (tick FlightCrewFitness; later also tick the
#      two extension targets). This script copies the files; Xcode still
#      has to know about them the first time.
#   2. FlightCrewFitness target > Signing & Capabilities > + Capability >
#      App Groups > tick (or add) group.fit.flightcrew.app.
#      Remove "Sustained Execution" if it is listed.
#      + Capability > Background Modes > tick "Background fetch".
#   3. File > New > Target > Widget Extension: product name FCFWidgets,
#      tick "Include Live Activity", untick "Include Configuration App Intent".
#      Delete the generated .swift files, add FCFWidgets/FCFWidgets.swift and
#      Shared/FCFShared.swift to the target. Capabilities > App Groups >
#      same group. Deployment target 16.2.
#   4. File > New > Target > Share Extension: product name FCFShare.
#      Replace ShareViewController.swift with FCFShare/ShareViewController.swift,
#      delete MainInterface.storyboard, edit the FCFShare Info.plist as the
#      comment at the top of that file says. Add Shared/FCFShared.swift.
#      Capabilities > App Groups > same group.
#   5. For both new targets: Signing > same Team, automatic signing
#      (bundle ids fit.flightcrew.app.FCFWidgets / fit.flightcrew.app.FCFShare).
# After that, this script handles every later build.
N="$1"
V="$2"
case "$N" in ''|*[!0-9]*) echo "give the build number, e.g. sh ios-scaffold/mac/next11.sh 11 1.3"; exit 1;; esac
PROJ="$HOME/Desktop/flightcrewfitness"
P="$PROJ/FlightCrewFitness"
S="$HOME/Desktop/pilot-program/ios-scaffold"
R="$S/FlightCrewFitness"
PBX="$PROJ/FlightCrewFitness.xcodeproj/project.pbxproj"
ARCH="$HOME/Desktop/FCF-build-$N.xcarchive"
LOG="$HOME/Desktop/build-$N.log"
clear
for f in AppDelegate.swift CalendarManager.swift HealthKitManager.swift HealthKitManager+Build11.swift NotificationManager.swift PurchaseManager.swift SceneDelegate.swift ViewController.swift Build11Features.swift FCFIntents.swift Info.plist; do
  cmp -s "$R/$f" "$P/$f" || { cp "$R/$f" "$P/$f"; echo "copied $f"; }
done
mkdir -p "$PROJ/Shared"
cmp -s "$S/Shared/FCFShared.swift" "$PROJ/Shared/FCFShared.swift" || { cp "$S/Shared/FCFShared.swift" "$PROJ/Shared/FCFShared.swift"; echo "copied Shared/FCFShared.swift"; }
if [ -d "$PROJ/FCFWidgets" ]; then
  cmp -s "$S/FCFWidgets/FCFWidgets.swift" "$PROJ/FCFWidgets/FCFWidgets.swift" || { cp "$S/FCFWidgets/FCFWidgets.swift" "$PROJ/FCFWidgets/FCFWidgets.swift"; echo "copied FCFWidgets.swift"; }
else
  echo "NOTE: no FCFWidgets target yet (widgets and Live Activity will be missing). See README-XcodeSetup.md > Build 11 targets."
fi
if [ -d "$PROJ/FCFShare" ]; then
  cmp -s "$S/FCFShare/ShareViewController.swift" "$PROJ/FCFShare/ShareViewController.swift" || { cp "$S/FCFShare/ShareViewController.swift" "$PROJ/FCFShare/ShareViewController.swift"; echo "copied ShareViewController.swift"; }
else
  echo "NOTE: no FCFShare target yet (Log a Meal from Photos will be missing). See README-XcodeSetup.md > Build 11 targets."
fi
for f in Build11Features.swift FCFIntents.swift HealthKitManager+Build11.swift FCFShared.swift; do
  grep -q "$f" "$PBX" || echo "WARNING: $f is not in the Xcode project yet. File > Add Files to \"FlightCrewFitness\" (step 1 in the header)."
done
sed -i '' "s/CURRENT_PROJECT_VERSION = [0-9]*;/CURRENT_PROJECT_VERSION = $N;/g" "$PBX"
[ -n "$V" ] && sed -i '' "s/MARKETING_VERSION = [0-9.]*;/MARKETING_VERSION = $V;/g" "$PBX"
# Permission sentences live in the project file too (INFOPLIST_KEY_), and win.
HEALTH='Flight Crew Fitness reads your activity, sleep, and health data from Apple Health to power your daily briefing and fitness trends. If you ask it to, it also reads your hearing test to compare against the FAA hearing standard, and the route of a run or walk to draw it on a map. These stay on your iPhone unless you choose to share a route with your crew.'
HEALTHW='Flight Crew Fitness can save the workouts, meals, water, weight and recovery sessions you log here to Apple Health, so they count in your rings and trends. You choose which ones in Settings.'
LOCATION='Flight Crew Fitness uses your location only while you time a run or walk, to draw your route. Routes stay on your iPhone unless you choose to share one with your crew.'
HEALTH="$HEALTH" perl -pi -e 's/(INFOPLIST_KEY_NSHealthShareUsageDescription = )"[^"]*";/$1"$ENV{HEALTH}";/' "$PBX"
LOCATION="$LOCATION" perl -pi -e 's/(INFOPLIST_KEY_NSLocationWhenInUseUsageDescription = )"[^"]*";/$1"$ENV{LOCATION}";/' "$PBX"
if grep -q 'INFOPLIST_KEY_NSHealthShareUsageDescription' "$PBX"; then
  if grep -q 'INFOPLIST_KEY_NSHealthUpdateUsageDescription' "$PBX"; then
    HEALTHW="$HEALTHW" perl -pi -e 's/(INFOPLIST_KEY_NSHealthUpdateUsageDescription = )"[^"]*";/$1"$ENV{HEALTHW}";/' "$PBX"
  else
    HEALTHW="$HEALTHW" perl -pi -e 's/^(\s*)(INFOPLIST_KEY_NSHealthShareUsageDescription = [^\n]*\n)/$1$2$1INFOPLIST_KEY_NSHealthUpdateUsageDescription = "$ENV{HEALTHW}";\n/' "$PBX"
  fi
  grep -q 'INFOPLIST_KEY_NSSupportsLiveActivities' "$PBX" || perl -pi -e 's/^(\s*)(INFOPLIST_KEY_NSHealthShareUsageDescription = [^\n]*\n)/$1$2$1INFOPLIST_KEY_NSSupportsLiveActivities = YES;\n/' "$PBX"
fi
# Build 11: microphone string out (no feature uses it).
perl -pi -e 's/^\s*INFOPLIST_KEY_NSMicrophoneUsageDescription = "[^"]*";\n//' "$PBX"
sed -i '' 's/INFOPLIST_KEY_UIStatusBarStyle = [A-Za-z]*;/INFOPLIST_KEY_UIStatusBarStyle = UIStatusBarStyleDefault;/g' "$PBX"
# Entitlements: Associated Domains (build 10), App Groups in, Sustained Execution out (build 11).
ENT_REL=$(grep -o 'CODE_SIGN_ENTITLEMENTS = [^;]*' "$PBX" | head -1 | sed 's/CODE_SIGN_ENTITLEMENTS = //; s/"//g')
ENT="$PROJ/$ENT_REL"
if [ -n "$ENT_REL" ] && [ -f "$ENT" ]; then
  PB=/usr/libexec/PlistBuddy
  $PB -c 'Print :com.apple.developer.associated-domains' "$ENT" >/dev/null 2>&1 || $PB -c 'Add :com.apple.developer.associated-domains array' -c 'Add :com.apple.developer.associated-domains:0 string applinks:flightcrew.fit' "$ENT"
  $PB -c 'Print :com.apple.security.application-groups' "$ENT" >/dev/null 2>&1 || { $PB -c 'Add :com.apple.security.application-groups array' -c 'Add :com.apple.security.application-groups:0 string group.fit.flightcrew.app' "$ENT" && echo "added App Groups to $ENT_REL"; }
  $PB -c 'Print :com.apple.developer.sustained-execution' "$ENT" >/dev/null 2>&1 && { $PB -c 'Delete :com.apple.developer.sustained-execution' "$ENT" && echo "removed Sustained Execution from $ENT_REL"; }
else
  echo "WARNING: entitlements file not found ($ENT_REL)"
fi
echo "project: $(grep -o 'MARKETING_VERSION = [0-9.]*\|CURRENT_PROJECT_VERSION = [0-9]*' "$PBX" | sort -u | tr '\n' ' ')"
echo "targets: $(grep -o 'productName = [A-Za-z]*' "$PBX" | sort -u | tr '\n' ' ')"
rm -rf "$ARCH"
echo "archiving (several minutes)..."
xcodebuild -project "$PROJ/FlightCrewFitness.xcodeproj" -scheme FlightCrewFitness -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCH" -allowProvisioningUpdates archive > "$LOG" 2>&1
echo "== result: $(grep -E 'ARCHIVE (SUCCEEDED|FAILED)' "$LOG" | tail -1)"
echo "== errors ($(grep -c 'error: ' "$LOG")):"
grep 'error: ' "$LOG" | sed 's#.*/FlightCrewFitness/##' | sort -u | cut -c1-260 | head -20
APP="$ARCH/Products/Applications/FlightCrewFitness.app"
if [ -d "$APP" ]; then
  PB=/usr/libexec/PlistBuddy
  echo "== archive: version $($PB -c 'Print :CFBundleShortVersionString' "$APP/Info.plist") build $($PB -c 'Print :CFBundleVersion' "$APP/Info.plist")"
  echo "== background modes: $($PB -c 'Print :UIBackgroundModes' "$APP/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "== bg task ids: $($PB -c 'Print :BGTaskSchedulerPermittedIdentifiers' "$APP/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "== live activities: $($PB -c 'Print :NSSupportsLiveActivities' "$APP/Info.plist" 2>&1)"
  echo "== url schemes: $($PB -c 'Print :CFBundleURLTypes:0:CFBundleURLSchemes' "$APP/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "== microphone text (should be absent): $($PB -c 'Print :NSMicrophoneUsageDescription' "$APP/Info.plist" 2>&1 | cut -c1-60)"
  echo "== health write text: $($PB -c 'Print :NSHealthUpdateUsageDescription' "$APP/Info.plist" 2>&1 | cut -c1-80)"
  echo "== entitlements: $(codesign -d --entitlements - --xml "$APP" 2>/dev/null | grep -o 'applinks:[a-z.]*\|group\.fit\.flightcrew\.app\|sustained-execution' | sort -u | tr '\n' ' ')"
  echo "== extensions: $(ls "$APP/PlugIns" 2>/dev/null | tr '\n' ' ')"
  open "$ARCH"
  echo "opened in Xcode Organizer: Distribute App > App Store Connect > Distribute"
fi
echo "full log: Desktop/build-$N.log"
