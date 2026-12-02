#!/bin/bash
# Verify a finished archive really contains the new code, by reading the
# built binaries rather than trusting that the compile picked the changes up.
# Takes the build number and the one to compare against:
#   curl -s --location --output w.sh flightcrew.fit/mac/v2.sh; sh w.sh 13 12
#
# Dec 2 2026. v.sh had build 11 hardcoded as the comparison, which is wrong
# for anything after build 12. This also knows WHICH binary should have
# changed: build 13 touches HealthKitManager only, so the app binary must
# differ while the widget legitimately may not. Reading "widget IDENTICAL"
# as a failure would be the wrong conclusion for this build.
set -u
N="${1:-13}"
P="${2:-12}"
A="$HOME/Desktop/FCF-build-$N.xcarchive"
[ -d "$A" ] || A="$HOME/Desktop/fcf-build-$N.xcarchive"
APP="$A/Products/Applications/FlightCrewFitness.app"
MAIN="$APP/FlightCrewFitness"
W="$APP/PlugIns/FCFWidgets.appex/FCFWidgets"
PB=/usr/libexec/PlistBuddy
LOG="$HOME/Desktop/verify-$N.log"
LOGURL="https://dnxkydxbyihgsictbzjz.supabase.co/functions/v1/fcf-maclog"
{
echo "=== verify build $N against build $P  $(date) ==="
if [ ! -d "$APP" ]; then echo "NO ARCHIVE at $A"; else
echo "version $($PB -c 'Print :CFBundleShortVersionString' "$APP/Info.plist") build $($PB -c 'Print :CFBundleVersion' "$APP/Info.plist")"
echo "--- when each binary was actually built ---"
echo "  app    $(date -r "$MAIN" '+%H:%M:%S')"
echo "  widget $(date -r "$W" '+%H:%M:%S')"
echo "  now    $(date '+%H:%M:%S')"
PREV="$HOME/Desktop/FCF-build-$P.xcarchive/Products/Applications/FlightCrewFitness.app"
[ -d "$PREV" ] || PREV="$HOME/Desktop/fcf-build-$P.xcarchive/Products/Applications/FlightCrewFitness.app"
PM="$PREV/FlightCrewFitness"
PW="$PREV/PlugIns/FCFWidgets.appex/FCFWidgets"
echo "--- evidence the code actually changed ---"
if [ -f "$PM" ]; then
  # Build 13 is HealthKitManager only. The app binary MUST differ. The
  # widget was not touched, so identical there is expected, not a problem.
  echo "  app    $P vs $N (MUST differ) ... $(cmp -s "$PM" "$MAIN" && echo 'IDENTICAL - STALE, DO NOT UPLOAD' || echo 'differs, recompiled')"
  echo "  widget $P vs $N (may match) .... $(cmp -s "$PW" "$W" && echo 'identical, expected' || echo 'differs')"
  echo "  app size $P / $N ............... $(wc -c < "$PM" | tr -d ' ') / $(wc -c < "$MAIN" | tr -d ' ')"
else
  echo "  no build $P archive to compare against"
fi
echo "--- build 13 symbols in the app binary ---"
# Swift literals under 16 UTF-8 bytes live inline in the instruction stream
# and never reach the string table, so a short name proves nothing either
# way. These are long enough to be found if they were compiled in.
for s in latestHRVSample heartRateVariabilitySDNN biologicalSex; do
  echo "  $s $(strings -a "$MAIN" 2>/dev/null | grep -c "$s")"
done
echo "  extensions ..................... $(ls "$APP/PlugIns" | tr '\n' ' ')"
echo "  open this next: open ~/desktop/FCF-build-$N.xcarchive"
fi
echo "=== done ==="
} > "$LOG" 2>&1
curl -s -X POST "$LOGURL?name=verify-$N" --data-binary @"$LOG"
echo
cat "$LOG"
