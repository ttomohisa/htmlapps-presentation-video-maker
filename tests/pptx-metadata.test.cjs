'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(process.env.PVM_TEST_HTML || path.join(__dirname, '../src/index.template.html'), 'utf8');
const source = html.slice(html.indexOf('      const ZIP_ENTRY_LIMIT='), html.indexOf('      function parseXml('));
const slide = 'ppt/slides/slide1.xml';
const notes = 'ppt/notesSlides/notesSlide1.xml';
const MiB = 1024 * 1024;

function openDeck(size = 'notes-sample', overrides = {}) {
  const bytes = fs.readFileSync(path.join(__dirname, '../test-data/presentation-video-maker-' + size + '.pptx'));
  const LocalZip = vm.runInNewContext(source + '\nLocalZip', {
    Blob, DataView, DecompressionStream, TextDecoder, Uint8Array, ...overrides,
  });
  return new LocalZip(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
}

for (const [fixture, count] of [['notes-sample', 3], ['30-slides-long-content', 30]]) {
  test('metadata reads work for ' + fixture, async () => {
    const zip = openDeck(fixture);
    const slides = zip.names().filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name));
    assert.equal(slides.length, count);
    for (const name of slides) assert.match(await zip.text(name), /<p:sld\b/);
    if (count === 3) assert.match(await zip.text(notes), /Presentation Video Maker/);
    assert.equal(await zip.text('missing.xml'), null);
  });
}

test('oversized metadata is rejected before decompression', async () => {
  let started = false;
  const zip = openDeck(undefined, {DecompressionStream: class { constructor() { started = true; } }});
  zip.entries.get(notes).uncompressedSize = 32 * MiB + 1;
  await assert.rejects(zip.read(notes), /ZIP_SIZE_LIMIT/);
  assert.equal(started, false);
});

test('deflated data must exactly match the declared size in either direction', async () => {
  for (const delta of [-1, 1]) {
    const zip = openDeck();
    const entry = zip.entries.get(slide);
    assert.equal(entry.method, 8);
    entry.uncompressedSize += delta;
    await assert.rejects(zip.read(slide), /ZIP_SIZE_MISMATCH/);
  }
});

test('the reader cancels at the first overflowing chunk without reading to the end', async () => {
  let reads = 0, cancelled = false;
  const reader = {
    async read() {
      assert.ok(++reads <= 2, 'continued reading after overflow');
      return {value: new Uint8Array(2), done: false};
    },
    async cancel() { cancelled = true; },
    releaseLock() {},
  };
  class TestBlob {
    stream() { return {pipeThrough: () => ({getReader: () => reader})}; }
  }
  const zip = openDeck(undefined, {Blob: TestBlob});
  zip.entries.get(notes).uncompressedSize = 3;
  await assert.rejects(zip.read(notes), /ZIP_SIZE_MISMATCH/);
  assert.equal(cancelled, true);
  assert.equal(reads, 2);
});

test('stored entries cannot bypass length checks or the total budget on repeated reads', async () => {
  const zip = openDeck();
  const entry = zip.entries.get(slide);
  entry.method = 0;
  entry.uncompressedSize = entry.compressedSize - 1;
  await assert.rejects(zip.read(slide), /ZIP_SIZE_MISMATCH/);

  // Stored data is a view. Reuse a single small buffer at the exact limits.
  const stored = openDeck();
  assert.equal(stored.remainingBytes, 256 * MiB);
  const part = stored.entries.get(slide);
  part.method = 0;
  part.uncompressedSize = part.compressedSize;
  stored.remainingBytes = 2 * part.compressedSize;
  for (let i = 0; i < 2; i++) assert.equal((await stored.read(slide)).length, part.compressedSize);
  await assert.rejects(stored.read(slide), /ZIP_SIZE_LIMIT/);
  await assert.rejects(stored.read(notes), /ZIP_SIZE_LIMIT/);
});

test('a rejected replacement preserves the deck, narration and video, including the 150 MB input guard', async () => {
  const deck = {name: 'working.pptx', size: 1024};
  const slide = {notesText: 'Notes', script: 'Edited', recordingBlob: new Blob(['audio'])};
  const state = {sourceFile: deck, slides: [slide], videoResultBlob: new Blob(['mp4']), sourceGeneration: 1};
  const before = {...state};
  const el = {classList: {add(){}}};
  let error;
  const functions = ['parsePptxBuffer', 'loadPptx'].map(name => {
    const start = html.indexOf('      async function ' + name + '(');
    assert.ok(start >= 0);
    return html.slice(start, html.indexOf('\n      }', start) + 8);
  });
  const load = vm.runInNewContext([source, ...functions, 'loadPptx'].join('\n'), {
    Blob, DataView, DecompressionStream, TextDecoder, Uint8Array,
    state, $: () => el, projectOperationBusy: () => false, confirm: () => true,
    setImportError(key){ error = key; }, showGuidePage(){}, setChip(){}, updateProjectButtons(){},
    updateVideoExportState(){}, bytesLabel: String, t: String, format: () => '',
    invalidateSource(){ state.slides = []; state.sourceFile = null; state.videoResultBlob = null; },
  });
  const bytes = fs.readFileSync(path.join(__dirname, '../test-data/presentation-video-maker-notes-sample.pptx'));
  const name = bytes.lastIndexOf('ppt/presentation.xml');
  assert.equal(bytes.readUInt32LE(name - 46), 0x02014b50);
  bytes.writeUInt32LE(32 * MiB + 1, name - 46 + 24);
  const file = {name: 'replacement.pptx', size: bytes.length, arrayBuffer: () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)};
  assert.equal(await load(file), false);
  assert.equal(error, 'parseFailed');
  assert.equal(await load({...file, size: 150 * MiB + 1}), false);
  assert.equal(error, 'fileTooLarge');
  assert.equal(state.sourceFile, deck);
  assert.equal(state.slides[0], slide);
  assert.equal(state.slides[0].script, 'Edited');
  assert.equal(state.slides[0].recordingBlob.size, 5);
  assert.equal(state.videoResultBlob, before.videoResultBlob);
  assert.equal(state.fileLoading, false);
});
