// Dec 2 2026. Three things Chad found in one screen recording of logging a
// meal, all of which are about what he can SEE rather than what the code
// computes, so they are checked against the source that lays the page out.
//
//  1. The camera overlay went black, then painted the video small and
//     letterboxed, then snapped to full-bleed. The video must now stay
//     hidden behind a steady warm-up panel until it is genuinely playing.
//  2. "Analyzing photo..." rendered below the Weekly Meal Planner card and
//     the free-tier scan note, off the bottom of the screen, so a photo
//     that worked looked like it had done nothing. The builder root must
//     come BEFORE the planner card on the Fuel page.
//  3. The camera's bottom sheet offered Text input / Recent / Library but
//     no way to scan a barcode without backing all the way out.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

// ── 1. Fuel page order ───────────────────────────────────────────────────
// The builder root is where the spinner and the result card are written, so
// its position in the parts array is the whole of this bug.
const iBuilder = src.indexOf(`parts.push('<div id="mealBuilderRoot"></div>')`);
const iPlanner = src.indexOf(`parts.push(plannerEntryCardHtml('nutrition'))`);
const iLogBtn  = src.indexOf(`openMealBuilder()">+ Log a Meal`);
const iScanNote = src.indexOf('AI photo scans:');

t('the Fuel page still renders a meal builder root', iBuilder > 0);
t('the Fuel page still renders the planner card', iPlanner > 0);
t('the Fuel page still renders the Log a Meal button', iLogBtn > 0);
t('the builder root comes AFTER the Log a Meal button', iBuilder > iLogBtn);
t('the builder root comes BEFORE the planner card', iBuilder < iPlanner);
t('the builder root comes BEFORE the free-tier scan note', iBuilder < iScanNote);

// Exactly one, or the page would render two elements with the same id and
// renderMealBuilder would write into whichever the DOM handed back first.
const builderRoots = (src.match(/id="mealBuilderRoot"/g) || []).length;
t('there is exactly one mealBuilderRoot in the source', builderRoots === 1);

// The spinner is reached by id from the scroll, so the id has to survive.
t('the result root keeps its id', src.includes('id="foodPhotoResultRoot"'));
t('the spinner is brought into view when analysis starts', /_foodAnalyzeScrolled/.test(src));
t('the scroll flag is cleared when analysis ends', /_foodAnalyzeScrolled = false/.test(src));

// ── 2. Camera warm-up ────────────────────────────────────────────────────
const cam = src.slice(src.indexOf('const FCFCamera'), src.indexOf('function analyzeFoodPhoto()'));
t('the camera module was located', cam.length > 1000);

t('the viewfinder has a warm-up panel', cam.includes('id="fcfCamWarmup"'));
t('the video starts hidden', /id="fcfCamVideo"[\s\S]{0,400}opacity:0/.test(cam));
t('the video box is pinned on all four sides', /top:0;left:0;right:0;bottom:0;width:100%;height:100%/.test(cam));
t('the video still fills rather than letterboxes', cam.includes('object-fit:cover'));
t('there is a function that reveals the video', cam.includes('function _markVideoLive'));
t('there is a function that re-hides it', cam.includes('function _markVideoWarming'));

// videoWidth is the only honest signal that a frame exists; revealing on an
// event alone would put the undersized paint right back on screen.
// Scoped to the body of _markVideoLive: a videoWidth check anywhere else in
// the module (capture() has one) must not satisfy this.
const liveBody = cam.slice(cam.indexOf('function _markVideoLive'), cam.indexOf('function _markVideoWarming'));
t('the reveal function was located', liveBody.length > 50);
t('reveal is gated on a real frame', /videoWidth/.test(liveBody) && /return/.test(liveBody));
// Dec 3 2026: the actual showing moved into _revealVideo when the reveal
// gained a layout check, so these follow it there rather than asserting on
// where the code happens to sit.
const revealBody = cam.slice(cam.indexOf('function _revealVideo'), cam.indexOf('function _markVideoLive'));
t('the show function was located', revealBody.length > 50);
t('reveal sets the video opaque', /opacity = '1'/.test(revealBody));
t('reveal hides the warm-up panel', /fcfCamWarmup/.test(revealBody));
t('reveal arms the shutter', /fcfCamShutter/.test(revealBody));
t('reveal is wired to stream events', /addEventListener\(ev, _markVideoLive\)/.test(cam));
t('those listeners are removed when the stream stops', /removeEventListener\(ev, _markVideoLive\)/.test(cam));
t('loadedmetadata is one of the events', cam.includes("'loadedmetadata'"));
t('playing is one of the events', cam.includes("'playing'"));
t('there is a timeout backstop if no event arrives', /setTimeout\(_markVideoLive/.test(cam));
t('play() is called explicitly, not left to autoplay', /_videoEl\.play\(\)/.test(cam));
t('the overlay hides the video before awaiting a new stream', /_markVideoWarming\(\); \/\/ before the await/.test(cam));

// A tap on the shutter during the black window used to produce a blank JPEG
// and spend one of the free weekly scans on it.
t('capture refuses before the stream is live', /if \(!_live \|\| !_videoEl\.videoWidth\)/.test(cam));
t('the shutter starts dimmed', /id="fcfCamShutter"[\s\S]{0,400}opacity:0\.4/.test(cam));

// ── 3. Barcode from the viewfinder ───────────────────────────────────────
t('the bottom sheet has a Barcode button', />Barcode</.test(cam));
t('it calls the barcode tab handler', cam.includes('FCFCamera._tabBarcode()'));
t('the handler exists', cam.includes('function _tabBarcode'));
t('the handler is exported from the module', /return \{[^}]*_tabBarcode/.test(cam));
t('the handler closes the viewfinder first', /function _tabBarcode\(\)[\s\S]{0,200}close\(\);/.test(cam));
t('the handler reaches the existing scanner', /function _tabBarcode\(\)[\s\S]{0,600}scanFoodBarcode\(\)/.test(cam));
t('scanFoodBarcode is still defined', /function scanFoodBarcode\(\)/.test(src));

// The other three tabs must survive the rewrite of that row.
['_tabTextInput', '_tabRecentMeals', '_tabLibrary'].forEach(fn => {
  t(fn + ' is still wired to a button', cam.includes('FCFCamera.' + fn + '()'));
  t(fn + ' is still exported', new RegExp('return \\{[^}]*' + fn).test(cam));
});

// Four buttons share one row on a phone, so the labels must not wrap.
const tabRow = cam.slice(cam.indexOf('<!-- Tab row'), cam.indexOf('<!-- Tab row') + 1800);
t('the tab row holds four buttons', (tabRow.match(/<button/g) || []).length === 4);
t('the tab labels are kept on one line', (tabRow.match(/white-space:nowrap/g) || []).length === 4);

// Dec 3 2026: order matters, not just presence. Chad holds the phone
// right-handed and reaches for Barcode most, so it sits at the right end
// under the thumb; Library, the rarest, takes the far corner.
const order = (tabRow.match(/>(Library|Text input|Recent|Barcode)</g) || []).map(x => x.slice(1, -1));
t('the four tabs are in the expected order',
  JSON.stringify(order) === JSON.stringify(['Library', 'Text input', 'Recent', 'Barcode']));
t('Barcode is the right-hand tab', order[order.length - 1] === 'Barcode');
t('Library is the left-hand tab', order[0] === 'Library');
// Each label must still be wired to its own handler after the swap.
const pairs = (tabRow.match(/FCFCamera\.(_tab\w+)\(\)[\s\S]*?>([^<]+)</g) || []).length;
t('every button still has a handler', (tabRow.match(/FCFCamera\._tab/g) || []).length === 4);
t('Barcode is wired to the barcode handler', /_tabBarcode\(\)[\s\S]{0,260}>Barcode</.test(tabRow));
t('Library is wired to the library handler', /_tabLibrary\(\)[\s\S]{0,260}>Library</.test(tabRow));

// ── 4. Version bookkeeping ───────────────────────────────────────────────
const header = (src.match(/Version\/build: (fcf-v[\d.]+) \/ (\d+_\d+)/) || []);
const vConst = (src.match(/const FCF_VERSION = '([^']+)'/) || [])[1];
const bConst = (src.match(/const FCF_BUILD\s+= '([^']+)'/) || [])[1];
t('the header version matches FCF_VERSION', header[1] && header[1] === vConst);
t('the header build matches FCF_BUILD', header[2] && header[2] === bConst);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
