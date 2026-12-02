// Self-contained: app.js is a browser script, not a module, so the logic
// under test is duplicated here. Keep in sync with app.js.
//
// The trainer-photos bucket is private and its policies key on the CLIENT's
// id being the first path segment. Building the path from the trainer's id
// instead would upload fine for the trainer and be unreadable by the person
// the photo is of, which is the whole point of taking it.

const TRAINER_PHOTO_MAX = 12;

function photoPath(trainingFor, now, rnd) {
  return trainingFor.id + '/' + now.toString(36) + rnd.toString(36).slice(2, 8) + '.jpg';
}
const firstSegment = p => p.split('/')[0];

// What actually reaches the database at finish. ST.trainerPhotos holds
// {path, preview} objects; a blob: preview URL must never be stored.
function photoRows(shots, sessionKey, trainerId, clientId) {
  return (shots || [])
    .filter(ph => ph && ph.path)
    .map(ph => ({ session_key: sessionKey, trainer_id: trainerId, client_id: clientId,
                  path: ph.path, kind: ph.kind === 'video' ? 'video' : 'photo' }));
}
const bucketFor = ph => (ph && ph.kind === 'video') ? 'trainer-videos' : 'trainer-photos';
const TRAINER_VIDEO_MAX_MB = 100;
const videoTooBig = bytes => (bytes / (1024 * 1024)) > TRAINER_VIDEO_MAX_MB;
// An expired clip must not render even if its row outlives it.
const liveMedia = (rows, now) => (rows || []).filter(r => r.path && (!r.expires_at || Date.parse(r.expires_at) > now));

function canAddPhoto(shots) { return (shots || []).length < TRAINER_PHOTO_MAX; }

// Stopping a session leaves uploaded files with no row pointing at them.
function discardPaths(shots) {
  return (shots || []).map(p => p && p.path).filter(Boolean);
}

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };

const CLIENT = { id: 'client-uuid', name: 'Capt Coop' };
const TRAINER_ID = 'trainer-uuid';

// ── the path the bucket policy checks ───────────────────────────────────
const p = photoPath(CLIENT, 1796228000000, 0.123456789);
t("the path starts with the client's id, not the trainer's", firstSegment(p) === 'client-uuid');
t('the path is not built from the trainer id', p.indexOf(TRAINER_ID) === -1);
t('the path lands in a per-client folder', p.split('/').length === 2);
t('the file is a jpg, which the bucket allows', p.endsWith('.jpg'));
t('two photos in the same millisecond do not collide',
  photoPath(CLIENT, 1796228000000, 0.1) !== photoPath(CLIENT, 1796228000000, 0.9));
t('a different client gets a different folder',
  firstSegment(photoPath({ id: 'other-uuid' }, 1, 0.5)) === 'other-uuid');

// ── what reaches the database ───────────────────────────────────────────
const shots = [
  { path: 'client-uuid/aaa.jpg', preview: 'blob:http://localhost/abc' },
  { path: 'client-uuid/bbb.jpg', preview: 'blob:http://localhost/def' },
];
let rows = photoRows(shots, 'sess-1', TRAINER_ID, CLIENT.id);
t('one row per photo', rows.length === 2);
t('the stored value is the storage path', rows[0].path === 'client-uuid/aaa.jpg');
t('no blob preview url reaches the database',
  rows.every(r => JSON.stringify(r).indexOf('blob:') === -1));
t('each row carries the session key', rows.every(r => r.session_key === 'sess-1'));
t('each row names the trainer who took it', rows.every(r => r.trainer_id === TRAINER_ID));
t('each row names the client it belongs to', rows.every(r => r.client_id === CLIENT.id));

t('no photos means no insert', photoRows([], 'sess-1', TRAINER_ID, CLIENT.id).length === 0);
t('null photos does not throw', photoRows(null, 'sess-1', TRAINER_ID, CLIENT.id).length === 0);
t('a failed upload with no path is skipped',
  photoRows([{ preview: 'blob:x' }, { path: 'client-uuid/ok.jpg' }], 's', TRAINER_ID, CLIENT.id).length === 1);
t('a null entry is skipped',
  photoRows([null, { path: 'client-uuid/ok.jpg' }], 's', TRAINER_ID, CLIENT.id).length === 1);

// ── the cap ─────────────────────────────────────────────────────────────
t('an empty session can take a photo', canAddPhoto([]) === true);
t('null photos can take a photo', canAddPhoto(null) === true);
t('eleven photos can take one more', canAddPhoto(new Array(11).fill({ path: 'x' })) === true);
t('twelve photos is the cap', canAddPhoto(new Array(12).fill({ path: 'x' })) === false);
t('over the cap stays capped', canAddPhoto(new Array(20).fill({ path: 'x' })) === false);

// ── cleanup when a session is stopped ───────────────────────────────────
t('every uploaded file is listed for removal', discardPaths(shots).length === 2);
t('removal uses paths, not previews', discardPaths(shots).every(x => x.indexOf('blob:') === -1));
t('nothing uploaded means nothing to remove', discardPaths([]).length === 0);
t('null does not throw on cleanup', discardPaths(null).length === 0);
t('an entry that never uploaded is not sent to remove',
  discardPaths([{ preview: 'blob:x' }, { path: 'client-uuid/ok.jpg' }]).length === 1);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
