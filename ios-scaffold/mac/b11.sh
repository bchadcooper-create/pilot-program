#!/bin/bash
# Build 11, one line, no Xcode GUI:
#     git pull -q origin main; sh ios-scaffold/mac/b11.sh 11 1.3
#
# Copies the code in, wires the two new extension targets into the Xcode
# project with ruby, fixes entitlements and plist keys, archives, and writes
# everything it did to ios-scaffold/mac/logs/ and pushes that log so a Claude
# session can read the result without seeing the screen. Dec 1 2026.
set -u
N="${1:-11}"
V="${2:-1.3}"
R="$HOME/Desktop/pilot-program"
S="$R/ios-scaffold"
P="$HOME/Desktop/flightcrewfitness"
PBX="$P/FlightCrewFitness.xcodeproj/project.pbxproj"
ARCH="$HOME/Desktop/FCF-build-$N.xcarchive"
mkdir -p "$S/mac/logs"
LOG="$S/mac/logs/b11-$N.log"
export PATH="/opt/homebrew/opt/ruby/bin:/opt/homebrew/bin:$PATH"
{
echo "=== b11 build=$N version=$V $(date) ==="
echo "--- repo head: $(cd "$R" && git log --oneline -1)"

echo "=== 1. copy sources ==="
for f in AppDelegate.swift CalendarManager.swift HealthKitManager.swift HealthKitManager+Build11.swift \
         NotificationManager.swift PurchaseManager.swift SceneDelegate.swift ViewController.swift \
         Build11Features.swift FCFIntents.swift Info.plist; do
  if cmp -s "$S/FlightCrewFitness/$f" "$P/FlightCrewFitness/$f"; then echo "  same  $f"
  else cp "$S/FlightCrewFitness/$f" "$P/FlightCrewFitness/$f" && echo "  COPIED $f"; fi
done
mkdir -p "$P/Shared" "$P/FCFWidgets" "$P/FCFShare"
cp "$S/Shared/FCFShared.swift"            "$P/Shared/"            && echo "  COPIED Shared/FCFShared.swift"
cp "$S/FCFWidgets/FCFWidgets.swift"       "$P/FCFWidgets/"        && echo "  COPIED FCFWidgets/FCFWidgets.swift"
cp "$S/FCFWidgets/Info.plist"             "$P/FCFWidgets/"        && echo "  COPIED FCFWidgets/Info.plist"
cp "$S/FCFWidgets/FCFWidgets.entitlements" "$P/FCFWidgets/"       && echo "  COPIED FCFWidgets/FCFWidgets.entitlements"
cp "$S/FCFShare/ShareViewController.swift" "$P/FCFShare/"         && echo "  COPIED FCFShare/ShareViewController.swift"
cp "$S/FCFShare/Info.plist"               "$P/FCFShare/"          && echo "  COPIED FCFShare/Info.plist"
cp "$S/FCFShare/FCFShare.entitlements"    "$P/FCFShare/"          && echo "  COPIED FCFShare/FCFShare.entitlements"

echo "=== 2. xcodeproj gem ==="
if ruby -e "require 'xcodeproj'" 2>/dev/null; then echo "  already installed"
else echo "  installing..."; gem install xcodeproj --no-document 2>&1 | tail -5; fi

echo "=== 3. wire the project ==="
ruby "$S/mac/add_build11_targets.rb" "$N" "$V" 2>&1

echo "=== 4. version, entitlements, plist keys ==="
sed -i '' "s/CURRENT_PROJECT_VERSION = [0-9]*;/CURRENT_PROJECT_VERSION = $N;/g" "$PBX"
[ -n "$V" ] && sed -i '' "s/MARKETING_VERSION = [0-9.]*;/MARKETING_VERSION = $V;/g" "$PBX"
HEALTHW='Flight Crew Fitness can save the workouts, meals, water, weight and recovery sessions you log here to Apple Health, so they count in your rings and trends. You choose which ones in Settings.'
if grep -q 'INFOPLIST_KEY_NSHealthShareUsageDescription' "$PBX"; then
  if grep -q 'INFOPLIST_KEY_NSHealthUpdateUsageDescription' "$PBX"; then
    HEALTHW="$HEALTHW" perl -pi -e 's/(INFOPLIST_KEY_NSHealthUpdateUsageDescription = )"[^"]*";/$1"$ENV{HEALTHW}";/' "$PBX"
  else
    HEALTHW="$HEALTHW" perl -pi -e 's/^(\s*)(INFOPLIST_KEY_NSHealthShareUsageDescription = [^\n]*\n)/$1$2$1INFOPLIST_KEY_NSHealthUpdateUsageDescription = "$ENV{HEALTHW}";\n/' "$PBX"
  fi
  echo "  health write sentence set"
fi
perl -pi -e 's/^\s*INFOPLIST_KEY_NSMicrophoneUsageDescription = "[^"]*";\n//' "$PBX" && echo "  microphone sentence removed"
PB=/usr/libexec/PlistBuddy
ENT_REL=$(grep -o 'CODE_SIGN_ENTITLEMENTS = [^;]*' "$PBX" | head -1 | sed 's/CODE_SIGN_ENTITLEMENTS = //; s/"//g')
ENT="$P/$ENT_REL"
if [ -f "$ENT" ]; then
  $PB -c 'Print :com.apple.developer.associated-domains' "$ENT" >/dev/null 2>&1 || $PB -c 'Add :com.apple.developer.associated-domains array' -c 'Add :com.apple.developer.associated-domains:0 string applinks:flightcrew.fit' "$ENT"
  $PB -c 'Print :com.apple.security.application-groups' "$ENT" >/dev/null 2>&1 || { $PB -c 'Add :com.apple.security.application-groups array' -c 'Add :com.apple.security.application-groups:0 string group.fit.flightcrew.app' "$ENT" && echo "  app group added to $ENT_REL"; }
  $PB -c 'Print :com.apple.developer.sustained-execution' "$ENT" >/dev/null 2>&1 && { $PB -c 'Delete :com.apple.developer.sustained-execution' "$ENT" && echo "  sustained-execution removed"; }
else
  echo "  WARNING: app entitlements not found ($ENT_REL)"
fi
echo "  versions now: $(grep -o 'MARKETING_VERSION = [0-9.]*\|CURRENT_PROJECT_VERSION = [0-9]*' "$PBX" | sort -u | tr '\n' ' ')"
echo "  targets now: $(grep -o 'productName = [A-Za-z]*' "$PBX" | sort -u | tr '\n' ' ')"

echo "=== 5. archive ==="
rm -rf "$ARCH"
xcodebuild -project "$P/FlightCrewFitness.xcodeproj" -scheme FlightCrewFitness -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCH" -allowProvisioningUpdates archive 2>&1 | tail -40
echo "--- result: $(echo done)"
APPB="$ARCH/Products/Applications/FlightCrewFitness.app"
if [ -d "$APPB" ]; then
  echo "ARCHIVE OK"
  echo "  version $($PB -c 'Print :CFBundleShortVersionString' "$APPB/Info.plist") build $($PB -c 'Print :CFBundleVersion' "$APPB/Info.plist")"
  echo "  background modes: $($PB -c 'Print :UIBackgroundModes' "$APPB/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "  bg task ids: $($PB -c 'Print :BGTaskSchedulerPermittedIdentifiers' "$APPB/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "  live activities: $($PB -c 'Print :NSSupportsLiveActivities' "$APPB/Info.plist" 2>&1)"
  echo "  url scheme: $($PB -c 'Print :CFBundleURLTypes:0:CFBundleURLSchemes' "$APPB/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "  microphone (want none): $($PB -c 'Print :NSMicrophoneUsageDescription' "$APPB/Info.plist" 2>&1 | cut -c1-40)"
  echo "  health write: $($PB -c 'Print :NSHealthUpdateUsageDescription' "$APPB/Info.plist" 2>&1 | cut -c1-60)"
  echo "  extensions: $(ls "$APPB/PlugIns" 2>/dev/null | tr '\n' ' ')"
  echo "  entitlements: $(codesign -d --entitlements - --xml "$APPB" 2>/dev/null | grep -o 'applinks:[a-z.]*\|group\.fit\.flightcrew\.app\|sustained-execution' | sort -u | tr '\n' ' ')"
else
  echo "ARCHIVE FAILED"
fi
echo "=== finished $(date) ==="
} > "$LOG" 2>&1
cd "$R" || exit 1
git add "$LOG" >/dev/null 2>&1
git -c user.email=cloudmac@flightcrew.fit -c user.name=cloudmac commit -q -m "cloud Mac: build $N log" >/dev/null 2>&1
git push -q origin main >/dev/null 2>&1 && echo PUSHED || echo PUSH-FAILED
tail -25 "$LOG"
