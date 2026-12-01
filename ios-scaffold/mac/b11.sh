#!/bin/bash
# Flight Crew Fitness build 11, from the cloud Mac, with no git and no Xcode GUI.
#
# On the Mac, in Terminal (this line has no shift characters in it, so it
# survives typing through a remote screen):
#
#     curl -s --location --output b.sh flightcrew.fit/mac/b11.sh; sh b.sh
#
# It fetches what it needs from flightcrew.fit, wires the two new extension
# targets into the Xcode project with ruby, archives, and posts its whole log
# to the fcf-maclog edge function so the Claude session can read the result.
# Dec 1 2026.
set -u
N="${1:-11}"
V="${2:-1.3}"
BASE="https://flightcrew.fit/mac"
LOGURL="https://dnxkydxbyihgsictbzjz.supabase.co/functions/v1/fcf-maclog"
R="$HOME/Desktop/pilot-program"
S="$R/ios-scaffold"
P="$HOME/Desktop/flightcrewfitness"
PBX="$P/FlightCrewFitness.xcodeproj/project.pbxproj"
ARCH="$HOME/Desktop/FCF-build-$N.xcarchive"
LOG="$HOME/Desktop/b11-$N.log"
PB=/usr/libexec/PlistBuddy
export PATH="/opt/homebrew/opt/ruby/bin:/opt/homebrew/bin:$PATH"

{
echo "=== b11 build=$N version=$V $(date) ==="
echo "--- mac repo head: $(cd "$R" 2>/dev/null && git log --oneline -1 2>&1)"
echo "--- ruby: $(ruby -v 2>&1 | head -1)"
echo "--- xcode: $(xcodebuild -version 2>&1 | tr '\n' ' ')"

echo "=== 1. check the swift sources are on this Mac ==="
MISS=0
for f in FlightCrewFitness/Build11Features.swift FlightCrewFitness/FCFIntents.swift \
         FlightCrewFitness/HealthKitManager+Build11.swift Shared/FCFShared.swift \
         FCFWidgets/FCFWidgets.swift FCFShare/ShareViewController.swift; do
  if [ -f "$S/$f" ]; then echo "  ok   $f"; else echo "  MISSING $f"; MISS=1; fi
done
if [ "$MISS" = "1" ]; then
  echo "STOPPING: the repo on this Mac is older than commit a936ebb and git cannot pull."
else

echo "=== 2. fetch the project wiring script ==="
curl -s --location --output /tmp/add_build11_targets.rb "$BASE/add_build11_targets.rb" \
  && echo "  got add_build11_targets.rb ($(wc -c < /tmp/add_build11_targets.rb) bytes)" \
  || echo "  FAILED to fetch the ruby script"

echo "=== 3. copy sources into the Xcode project folder ==="
for f in AppDelegate.swift CalendarManager.swift HealthKitManager.swift HealthKitManager+Build11.swift \
         NotificationManager.swift PurchaseManager.swift SceneDelegate.swift ViewController.swift \
         Build11Features.swift FCFIntents.swift Info.plist; do
  if cmp -s "$S/FlightCrewFitness/$f" "$P/FlightCrewFitness/$f"; then echo "  same   $f"
  else cp "$S/FlightCrewFitness/$f" "$P/FlightCrewFitness/$f" && echo "  copied $f"; fi
done
mkdir -p "$P/Shared" "$P/FCFWidgets" "$P/FCFShare"
cp "$S/Shared/FCFShared.swift"             "$P/Shared/"     && echo "  copied Shared/FCFShared.swift"
cp "$S/FCFWidgets/FCFWidgets.swift"        "$P/FCFWidgets/" && echo "  copied FCFWidgets/FCFWidgets.swift"
cp "$S/FCFShare/ShareViewController.swift" "$P/FCFShare/"   && echo "  copied FCFShare/ShareViewController.swift"

echo "=== 4. write the extension plists and entitlements ==="
cat > "$P/FCFWidgets/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDisplayName</key><string>Flight Fit</string>
  <key>CFBundleName</key><string>$(PRODUCT_NAME)</string>
  <key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
  <key>CFBundlePackageType</key><string>XPC!</string>
  <key>CFBundleShortVersionString</key><string>$(MARKETING_VERSION)</string>
  <key>CFBundleVersion</key><string>$(CURRENT_PROJECT_VERSION)</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string>
  </dict>
</dict>
</plist>
PLIST
cat > "$P/FCFShare/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDisplayName</key><string>Log a Meal</string>
  <key>CFBundleName</key><string>$(PRODUCT_NAME)</string>
  <key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
  <key>CFBundlePackageType</key><string>XPC!</string>
  <key>CFBundleShortVersionString</key><string>$(MARKETING_VERSION)</string>
  <key>CFBundleVersion</key><string>$(CURRENT_PROJECT_VERSION)</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key><string>com.apple.share-services</string>
    <key>NSExtensionPrincipalClass</key><string>$(PRODUCT_MODULE_NAME).ShareViewController</string>
    <key>NSExtensionAttributes</key>
    <dict>
      <key>NSExtensionActivationRule</key>
      <dict><key>NSExtensionActivationSupportsImageWithMaxCount</key><integer>1</integer></dict>
    </dict>
  </dict>
</dict>
</plist>
PLIST
for t in FCFWidgets FCFShare; do
cat > "$P/$t/$t.entitlements" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.application-groups</key>
  <array><string>group.fit.flightcrew.app</string></array>
</dict>
</plist>
PLIST
echo "  wrote $t/Info.plist and $t/$t.entitlements"
done

echo "=== 5. xcodeproj gem ==="
# Homebrew's gem directory is not writable on this Mac, so the gem goes in
# the user's own gem path. RubyGems puts that on the load path by itself.
if ruby -e "require 'xcodeproj'" 2>/dev/null; then echo "  already installed"
else
  gem install --user-install xcodeproj --no-document 2>&1 | tail -6
  ruby -e "require 'xcodeproj'" 2>/dev/null && echo "  installed ok" || echo "  STILL MISSING after install"
fi

echo "=== 6. wire the targets into the project ==="
ruby /tmp/add_build11_targets.rb "$N" "$V" 2>&1

echo "=== 7. versions, entitlements, permission sentences ==="
sed -i '' "s/CURRENT_PROJECT_VERSION = [0-9]*;/CURRENT_PROJECT_VERSION = $N;/g" "$PBX"
sed -i '' "s/MARKETING_VERSION = [0-9.]*;/MARKETING_VERSION = $V;/g" "$PBX"
HEALTHW='Flight Crew Fitness can save the workouts, meals, water, weight and recovery sessions you log here to Apple Health, so they count in your rings and trends. You choose which ones in Settings.'
if grep -q 'INFOPLIST_KEY_NSHealthUpdateUsageDescription' "$PBX"; then
  HEALTHW="$HEALTHW" perl -pi -e 's/(INFOPLIST_KEY_NSHealthUpdateUsageDescription = )"[^"]*";/$1"$ENV{HEALTHW}";/' "$PBX"
elif grep -q 'INFOPLIST_KEY_NSHealthShareUsageDescription' "$PBX"; then
  HEALTHW="$HEALTHW" perl -pi -e 's/^(\s*)(INFOPLIST_KEY_NSHealthShareUsageDescription = [^\n]*\n)/$1$2$1INFOPLIST_KEY_NSHealthUpdateUsageDescription = "$ENV{HEALTHW}";\n/' "$PBX"
fi
perl -pi -e 's/^\s*INFOPLIST_KEY_NSMicrophoneUsageDescription = "[^"]*";\n//' "$PBX"
ENT_REL=$(grep -o 'CODE_SIGN_ENTITLEMENTS = [^;]*' "$PBX" | head -1 | sed 's/CODE_SIGN_ENTITLEMENTS = //; s/"//g')
ENT="$P/$ENT_REL"
if [ -f "$ENT" ]; then
  $PB -c 'Print :com.apple.security.application-groups' "$ENT" >/dev/null 2>&1 || $PB -c 'Add :com.apple.security.application-groups array' -c 'Add :com.apple.security.application-groups:0 string group.fit.flightcrew.app' "$ENT"
  $PB -c 'Print :com.apple.developer.sustained-execution' "$ENT" >/dev/null 2>&1 && $PB -c 'Delete :com.apple.developer.sustained-execution' "$ENT"
  echo "  app entitlements: $(tr -d '\n' < "$ENT" | sed 's/<[^>]*>/ /g' | tr -s ' ' | cut -c1-200)"
else
  echo "  WARNING: app entitlements file not found ($ENT_REL)"
fi
echo "  versions: $(grep -o 'MARKETING_VERSION = [0-9.]*\|CURRENT_PROJECT_VERSION = [0-9]*' "$PBX" | sort -u | tr '\n' ' ')"
echo "  targets: $(grep -o 'productName = [A-Za-z]*' "$PBX" | sort -u | tr '\n' ' ')"

echo "=== 8. archive ==="
rm -rf "$ARCH"
xcodebuild -project "$P/FlightCrewFitness.xcodeproj" -scheme FlightCrewFitness -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCH" -allowProvisioningUpdates archive > "$HOME/Desktop/xcb-$N.log" 2>&1
echo "  xcodebuild said: $(grep -E 'ARCHIVE (SUCCEEDED|FAILED)' "$HOME/Desktop/xcb-$N.log" | tail -1)"
echo "  errors ($(grep -c 'error: ' "$HOME/Desktop/xcb-$N.log")):"
grep 'error: ' "$HOME/Desktop/xcb-$N.log" | sed 's#.*/flightcrewfitness/##' | sort -u | cut -c1-240 | head -25 | sed 's/^/     /'
APPB="$ARCH/Products/Applications/FlightCrewFitness.app"
if [ -d "$APPB" ]; then
  echo "ARCHIVE OK at $ARCH"
  echo "  version $($PB -c 'Print :CFBundleShortVersionString' "$APPB/Info.plist") build $($PB -c 'Print :CFBundleVersion' "$APPB/Info.plist")"
  echo "  background modes: $($PB -c 'Print :UIBackgroundModes' "$APPB/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "  bg task ids: $($PB -c 'Print :BGTaskSchedulerPermittedIdentifiers' "$APPB/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "  live activities: $($PB -c 'Print :NSSupportsLiveActivities' "$APPB/Info.plist" 2>&1)"
  echo "  url scheme: $($PB -c 'Print :CFBundleURLTypes:0:CFBundleURLSchemes' "$APPB/Info.plist" 2>&1 | tr '\n' ' ')"
  echo "  microphone, want none: $($PB -c 'Print :NSMicrophoneUsageDescription' "$APPB/Info.plist" 2>&1 | cut -c1-40)"
  echo "  health write: $($PB -c 'Print :NSHealthUpdateUsageDescription' "$APPB/Info.plist" 2>&1 | cut -c1-70)"
  echo "  extensions: $(ls "$APPB/PlugIns" 2>/dev/null | tr '\n' ' ')"
  echo "  entitlements: $(codesign -d --entitlements - --xml "$APPB" 2>/dev/null | grep -o 'applinks:[a-z.]*\|group\.fit\.flightcrew\.app\|sustained-execution' | sort -u | tr '\n' ' ')"
else
  echo "ARCHIVE FAILED, tail of the build log:"
  tail -30 "$HOME/Desktop/xcb-$N.log" | sed 's/^/     /'
fi
fi
echo "=== finished $(date) ==="
} > "$LOG" 2>&1

curl -s -X POST "$LOGURL?name=b11-$N" --data-binary @"$LOG"
echo
echo "log is also at $LOG"
tail -20 "$LOG"
