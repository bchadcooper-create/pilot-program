#!/bin/bash
# Helper for a Claude session that can type to the cloud Mac but cannot read
# its screen (remote-desktop capture comes through blank). Everything this
# runs is captured to a log file, committed and pushed, so the session can
# read the result from GitHub instead of from the screen.
#
#   sh ios-scaffold/mac/run11.sh check          diagnostics only, fast
#   sh ios-scaffold/mac/run11.sh build 11 1.3   the real build 11
#
# Dec 1 2026.
set -u
MODE="${1:-check}"
N="${2:-11}"
V="${3:-1.3}"
R="$HOME/Desktop/pilot-program"
P="$HOME/Desktop/flightcrewfitness"
PBX="$P/FlightCrewFitness.xcodeproj/project.pbxproj"
cd "$R" || exit 1
mkdir -p ios-scaffold/mac/logs
LOG="ios-scaffold/mac/logs/$MODE-$N.log"
{
  echo "=== run11 mode=$MODE n=$N v=$V  $(date) ==="
  echo "--- repo head: $(git log --oneline -1)"
  echo "--- ruby: $(which ruby 2>/dev/null) :: $(ruby -v 2>&1 | head -1)"
  echo "--- gem: $(which gem 2>/dev/null)"
  echo "--- xcodeproj gem: $(gem list xcodeproj 2>&1 | head -3 | tr '\n' ' ')"
  echo "--- xcode: $(xcodebuild -version 2>&1 | tr '\n' ' ')"
  echo "--- xcode path: $(xcode-select -p 2>&1)"
  echo "--- project exists: $([ -f "$PBX" ] && echo yes || echo NO)"
  echo "--- targets known to the project:"
  grep -o 'productName = [A-Za-z]*' "$PBX" 2>/dev/null | sort -u | sed 's/^/      /'
  echo "--- build settings:"
  grep -o 'MARKETING_VERSION = [^;]*\|CURRENT_PROJECT_VERSION = [^;]*\|PRODUCT_BUNDLE_IDENTIFIER = [^;]*\|DEVELOPMENT_TEAM = [^;]*\|IPHONEOS_DEPLOYMENT_TARGET = [^;]*' "$PBX" 2>/dev/null | sort | uniq -c | sed 's/^/      /'
  echo "--- new swift files present in the project folder, and whether the project references them:"
  for f in Build11Features.swift FCFIntents.swift HealthKitManager+Build11.swift; do
    printf '      %-34s on disk:%s referenced:%s\n' "$f" \
      "$([ -f "$P/FlightCrewFitness/$f" ] && echo yes || echo NO)" \
      "$(grep -q "$f" "$PBX" 2>/dev/null && echo yes || echo NO)"
  done
  printf '      %-34s on disk:%s referenced:%s\n' "Shared/FCFShared.swift" \
    "$([ -f "$P/Shared/FCFShared.swift" ] && echo yes || echo NO)" \
    "$(grep -q 'FCFShared.swift' "$PBX" 2>/dev/null && echo yes || echo NO)"
  echo "--- signing identities: $(security find-identity -v -p codesigning 2>/dev/null | grep -c Apple) apple certs"
  if [ "$MODE" = "build" ]; then
    echo "=== next11.sh ==="
    sh ios-scaffold/mac/next11.sh "$N" "$V"
  fi
  echo "=== finished $(date) ==="
} > "$LOG" 2>&1
git add "$LOG" >/dev/null 2>&1
git -c user.email=cloudmac@flightcrew.fit -c user.name=cloudmac commit -q -m "cloud Mac log: $MODE $N" >/dev/null 2>&1
git push -q origin main >/dev/null 2>&1 && echo PUSHED || echo PUSH-FAILED
