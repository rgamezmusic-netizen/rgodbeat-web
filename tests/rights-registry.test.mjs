import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSource } from './helpers/rg-fixtures.mjs';

const m = loadSource('lib/rights/model.ts');
const d = loadSource('lib/rights/documents.ts');

const form = (entries) => ({ get: (k) => (Object.hasOwn(entries, k) ? entries[k] : null) });
const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

const people = new Map([
  [A, { id: A, legal_name: 'Rafael Gamez', stage_name: 'RGodbeat', pro: 'BMI', ipi: '00123456789', publisher_name: null, publisher_ipi: null, administrator_name: null }],
  [B, { id: B, legal_name: 'Ana Pérez', stage_name: 'Ana P', pro: null, ipi: null, publisher_name: null, publisher_ipi: null, administrator_name: null }],
]);
const release = { id: 'r', title: 'EP <Uno>', release_type: 'ep', primary_artist_id: B, label: null, distributor: 'Symphonic', upc: null, release_date: '2027-01-15', genre: null, language: null, notes: null, parent_release_id: null };
const song = { id: 's', artist_id: B, title: 'Fuego', version: null, stage: 'lista', beat_id: null, beat_deal: 'propio', isrc: 'USABC2600001', iswc: null, duration_seconds: 185, explicit: false, featured_artists: null, lyrics: null, notes: null };
const bundle = (over = {}) => ({
  song,
  writers: [{ person_id: A, role: 'C', share: 50 }, { person_id: B, role: 'A', share: 50 }],
  masters: [{ person_id: B, share: 100 }],
  registrations: [],
  releases: [{ release_id: 'r', track_number: 2 }],
  ...over,
});
const entries = (b = bundle()) => [{ bundle: b, track_number: 2 }];

test('codes normalize and reject malformed input', () => {
  assert.equal(m.normalizeIsrc('us-abc-26-00001'), 'USABC2600001');
  assert.equal(m.normalizeIsrc('USABC26001'), null);
  assert.equal(m.normalizeIswc('T-123.456.789-0'), 'T1234567890');
  assert.equal(m.formatIswc('T1234567890'), 'T-123.456.789-0');
  assert.equal(m.normalizeIpi('123456789'), '00123456789');
  assert.equal(m.normalizeIpi('12AB'), null);
  assert.equal(m.normalizeUpc('0 12345 67890 5'), '012345678905');
  assert.equal(m.parseDuration('3:05'), 185);
  assert.equal(m.parseDuration('3:75'), null);
  assert.equal(m.formatDuration(185), '3:05');
});

test('track titles accept numbered lines and skip blanks', () => {
  assert.deepEqual(m.parseTrackTitles('1. Intro\n\n2) Fuego  \n03 - Luna\nSin número'), ['Intro', 'Fuego', 'Luna', 'Sin número']);
});

test('split rows must sum to 100 and not repeat a person', () => {
  const ok = m.readSplitRows(form({ writer_person_0: A, writer_share_0: '50', writer_role_0: 'C', writer_person_1: B, writer_share_1: '50%' }), 'writer');
  assert.equal(ok.error, null);
  assert.deepEqual(ok.rows, [{ person_id: A, role: 'C', share: 50 }, { person_id: B, role: 'CA', share: 50 }]);
  assert.match(m.readSplitRows(form({ writer_person_0: A, writer_share_0: '60' }), 'writer').error, /suman 60%/);
  assert.match(m.readSplitRows(form({ master_person_0: A, master_share_0: '50', master_person_1: A, master_share_1: '50' }), 'master').error, /dos veces/);
  assert.match(m.readSplitRows(form({ master_share_0: '100' }), 'master').error, /sin persona/);
  assert.deepEqual(m.readSplitRows(form({}), 'master'), { rows: [], error: null });
});

test('missing data is specific per entity', () => {
  assert.deepEqual(m.missingFor('bmi', bundle(), release, people), ['IPI de Ana Pérez', 'Sociedad (PRO) de Ana Pérez']);
  assert.deepEqual(m.missingFor('soundexchange', bundle(), release, people), ['UPC del lanzamiento']);
  assert.deepEqual(m.missingFor('symphonic', bundle(), release, people), []);
  assert.ok(m.missingFor('mlc', bundle({ writers: [] }), release, people).includes('Splits de compositores'));
  assert.ok(m.missingFor('content_id', bundle({ song: { ...song, isrc: null } }), release, people).includes('ISRC'));
});

test('works CSV has one row per writer and neutralizes formulas', () => {
  const evil = new Map(people);
  evil.set(B, { ...people.get(B), legal_name: '=HYPERLINK("x") Pérez' });
  const csv = m.buildWorksCsv(release, entries(), evil);
  const lines = csv.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Work Title,ISWC,Writer Last Name/);
  assert.match(lines[1], /^Fuego,,Gamez,Rafael,00123456789,C,BMI,50,/);
  assert.ok(lines[2].includes(`"'=HYPERLINK(""x"")"`));
});

test('recordings CSV carries ISRC, release data and master owners', () => {
  const csv = m.buildRecordingsCsv(release, entries(), people);
  assert.ok(csv.includes('2,Ana P,,Fuego,,USABC2600001,3:05,No,EP <Uno>,EP,,,Symphonic,2027-01-15,Ana Pérez 100%'));
});

test('printable documents escape user text and include signature lines', () => {
  const sheet = d.buildRegistrationSheet(release, entries(), people);
  assert.ok(sheet.includes('EP &lt;Uno&gt;'));
  assert.ok(!sheet.includes('EP <Uno>'));
  assert.ok(sheet.includes('Falta: IPI de Ana Pérez'));
  const splits = d.buildSplitSheets(release, entries(), people);
  assert.equal((splits.match(/<tr><td>(Rafael Gamez|Ana Pérez)<\/td><td><\/td><td><\/td><\/tr>/g) || []).length, 2);
});

test('a song released as single and later on the EP keeps one registration and dates by the first release', () => {
  const single = { ...release, id: 'single', title: 'Fuego', release_type: 'single', release_date: '2026-11-01', upc: '012345678905', parent_release_id: 'r' };
  const rmap = new Map([['r', release], ['single', single]]);
  const b = bundle({ releases: [{ release_id: 'r', track_number: 2 }, { release_id: 'single', track_number: 1 }] });
  assert.equal(m.firstRelease(b, rmap).id, 'single');
  assert.deepEqual(m.songStatus(b, rmap, '2026-12-10'), { id: 'lanzada', label: 'Lanzada', date: '2026-11-01' });
  assert.deepEqual(m.songStatus(b, rmap, '2026-10-01'), { id: 'programada', label: 'Programada', date: '2026-11-01' });
  assert.deepEqual(m.songStatus(bundle({ releases: [] }), rmap).id, 'lista');
  assert.deepEqual(m.missingFor('soundexchange', b, single, people), []);
  assert.ok(m.missingFor('symphonic', bundle({ releases: [] }), undefined, people).includes('Asignarla a un lanzamiento (single o EP)'));
  assert.deepEqual(m.releaseEntries('single', [b]).map(e => e.track_number), [1]);
});

test('single schedule counts back from the project date', () => {
  assert.deepEqual(m.planSingleDates('2027-06-30', 3, 4), ['2027-04-07', '2027-05-05', '2027-06-02']);
  assert.deepEqual(m.planSingleDates('2027-06-30', 0, 4), []);
  assert.deepEqual(m.planSingleDates('nope', 2, 4), []);
});

test('Content ID only applies to own or exclusive beats', () => {
  assert.equal(m.contentIdApplies('propio'), true);
  assert.equal(m.contentIdApplies('exclusiva'), true);
  assert.equal(m.contentIdApplies('lease'), false);
  assert.equal(m.contentIdApplies(null), false);
});
