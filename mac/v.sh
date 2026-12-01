#!/bin/bash
# Verify a finished archive really contains the build 12 code, by reading the
# built binaries rather than trusting that the compile picked the changes up.
#   curl -s --location --output v.sh flightcrew.fit/mac/v.sh; sh v.sh 12
set -u
N="${1:-12}"
A="$HOME/Desktop/FCF-build-$N.xcarchive"
APP="$A/Products/Applications/FlightCrewFitness.app"
W="$APP/PlugIns/FCFWidgets.appex/FCFWidgets"
MAIN="$APP/FlightCrewFitness"
PB=/usr/libexec/PlistBuddy
LOG="$HOME/Desktop/verify-$N.log"
LOGURL="https://dnxkydxbyihgsictbzjz.supabase.co/functions/v1/fcf-maclog"
{
echo "=== verify build $N  $(date) ==="
if [ ! -d "$APP" ]; then echo "NO ARCHIVE at $A"; else
echo "version $($PB -c 'Print :CFBundleShortVersionString' "$APP/Info.plist") build $($PB -c 'Print :CFBundleVersion' "$APP/Info.plist")"
echo "--- when each binary was actually built ---"
echo "  app    $(date -r "$MAIN" '+%H:%M:%S')"
echo "  widget $(date -r "$W" '+%H:%M:%S')"
echo "  now    $(date '+%H:%M:%S')"
echo "--- strings that exist only in build 12 ---"
echo "  widget links to preflight ... $(grep -ac preflight "$W")"
echo "  siri alternative app names .. $($PB -c 'Print :INAlternativeAppNames' "$APP/Info.plist" 2>/dev/null | grep -c 'Flight Crew Fitness')"
echo "  app intents metadata ........ $(ls -d "$APP/Metadata.appintents" 2>/dev/null | wc -l | tr -d ' ')"
echo "  extensions .................. $(ls "$APP/PlugIns" | tr '\n' ' ')"
fi
echo "=== done ==="
} > "$LOG" 2>&1
curl -s -X POST "$LOGURL?name=verify-$N" --data-binary @"$LOG"
echo
cat "$LOG"
