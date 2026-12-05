// mac/arch5.sh: the pre-upload Info.plist gate.
//
// Why this test exists. Build 15 went to Apple on Dec 2 2026 carrying a
// `location` background mode that nothing in the review notes explained, and
// Apple rejected it under Guideline 2.5.4. The older next.sh printed the
// built app's capabilities and privacy strings before upload; that check was
// dropped when arch5.sh was written, so nothing caught it.
//
// This test does NOT re-implement the gate. It lifts the block straight out
// of mac/arch5.sh and runs it under bash against a fake PlistBuddy. Delete
// or break the gate and this test stops passing, which is the whole point:
// a test that carries its own copy of the code under test would not notice.

import { readFileSync, writeFileSync, mkdtempSync, chmodSync } from 'fs';
import { execFileSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';

let pass = 0, fail = 0;
const ok = (cond, label) => {
  if (cond) { pass++; }
  else { fail++; console.log('  ✗ ' + label); }
};

const SH = readFileSync(new URL('../mac/arch5.sh', import.meta.url), 'utf8');

// ---- source pins ---------------------------------------------------------
ok(/if \[ -z "\$N" \] \|\| \[ -z "\$V" \]; then/.test(SH),
   'arch5.sh refuses to run without a build number and version');
ok(!/N="\$\{1:-13\}"/.test(SH),
   'the stale 13 / 1.3 default is gone');

// ---- lift the gate out of the real script --------------------------------
const start = SH.indexOf('  GATE=0');
ok(start !== -1, 'the GATE block is still present in arch5.sh');
const endMark = SH.indexOf('  fi\nelse\n', start);
ok(endMark !== -1, 'the GATE block still terminates where expected');
let block = SH.slice(start, endMark + '  fi\n'.length);
block = block.split('\n').map(l => l.startsWith('  ') ? l.slice(2) : l).join('\n');

ok(/UIBackgroundModes/.test(block), 'the gate reads UIBackgroundModes');
ok(/2\.5\.4/.test(block),           'the gate cites Guideline 2.5.4');
ok(/DO NOT UPLOAD/.test(block),     'the gate can block an upload');
for (const k of ['NSLocationWhenInUseUsageDescription', 'NSHealthShareUsageDescription',
                 'NSCameraUsageDescription', 'NSMicrophoneUsageDescription',
                 'NSPhotoLibraryAddUsageDescription']) {
  ok(block.includes(k), 'the gate checks ' + k);
}

// ---- run it -------------------------------------------------------------
const dir = mkdtempSync(join(tmpdir(), 'arch5-'));
writeFileSync(join(dir, 'gate.sh'), block);

// Mimics /usr/libexec/PlistBuddy: arrays print as "Array {\n    v\n}",
// strings print raw, and a missing key writes to stderr and exits 1.
writeFileSync(join(dir, 'fakepb'), `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const key = a[a.indexOf('-c') + 1].split(':')[1].trim();
const d = JSON.parse(fs.readFileSync(process.env.FIXTURE, 'utf8'));
if (!(key in d)) { process.stderr.write('Print: Entry, ":' + key + '", Does Not Exist\\n'); process.exit(1); }
const v = d[key];
if (Array.isArray(v)) console.log('Array {\\n' + v.map(x => '    ' + x).join('\\n') + '\\n}');
else console.log(v);
`);
chmodSync(join(dir, 'fakepb'), 0o755);

const full = {
  UIBackgroundModes: ['remote-notification', 'location', 'fetch'],
  NSLocationWhenInUseUsageDescription: 'FCF uses your location only while you time a run or walk.',
  NSHealthShareUsageDescription: 'FCF reads your activity, sleep and health data.',
  NSHealthUpdateUsageDescription: 'FCF can save workouts, meals, water and weight.',
  NSCameraUsageDescription: 'FCF uses your camera to identify foods from photos.',
  NSMicrophoneUsageDescription: 'FCF needs the microphone because iOS records sound with video.',
  NSPhotoLibraryAddUsageDescription: 'FCF saves a workout summary picture to your library.',
  NSPhotoLibraryUsageDescription: 'FCF accesses your photo library for meal photos.',
  NSCalendarsFullAccessUsageDescription: 'FCF reads your calendar to detect your flights.',
};
const drop = (o, k) => { const c = { ...o }; delete c[k]; return c; };
const fixtures = {
  full,
  nolocation: { ...full, UIBackgroundModes: ['remote-notification', 'fetch'] },
  nomic:      drop(full, 'NSMicrophoneUsageDescription'),
  nobgm:      drop(full, 'UIBackgroundModes'),
};

const run = (name) => {
  const f = join(dir, name + '.json');
  writeFileSync(f, JSON.stringify(fixtures[name]));
  writeFileSync(join(dir, 'run.sh'),
    'PB="./fakepb"\nIP="x"\nN=99\n. ./gate.sh\n');
  return execFileSync('bash', ['run.sh'], {
    cwd: dir, env: { ...process.env, FIXTURE: f }, encoding: 'utf8',
  });
};

const A = run('full');
// anchored to the whole rendered line: a substring match would still pass
// if the PlistBuddy 'Array {' wrapper leaked through unparsed.
ok(/^  UIBackgroundModes \.+ remote-notification,location,fetch$/m.test(A),
   'A: PlistBuddy array flattens to a clean comma list, no Array{ wrapper');
ok(A.includes('Guideline 2.5.4'),                    'A: location mode raises the 2.5.4 warning');
ok(A.includes('all privacy strings present'),        'A: a healthy build is cleared');
ok(!A.includes('DO NOT UPLOAD'),                     'A: a healthy build is not blocked');
ok(!A.includes('MISSING'),                           'A: no phantom missing string');

const B = run('nolocation');
ok(B.includes('Route recording will stop'), 'B: losing the location mode is reported');
ok(!B.includes('Guideline 2.5.4'),          'B: the 2.5.4 warning stays quiet');
ok(!B.includes('DO NOT UPLOAD'),            'B: removing it is allowed, not blocked');

const C = run('nomic');
ok(C.includes('MISSING  NSMicrophoneUsageDescription'), 'C: names the blanked key');
ok(C.includes('DO NOT UPLOAD'),                         'C: blocks the upload');
ok(C.includes('INFOPLIST_KEY'),                         'C: points at the pbxproj override');
ok(!C.includes('all privacy strings present'),          'C: does not also clear the build');

const D = run('nobgm');
ok(D.includes('UIBackgroundModes ...... (none)'), 'D: an absent key prints (none)');
ok(D.includes('Route recording will stop'),       'D: absent counts as no location mode');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
