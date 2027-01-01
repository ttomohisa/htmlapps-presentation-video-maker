// Run the production composition loops with a virtual clock and codec boundaries.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(process.env.PVM_TEST_HTML || path.join(__dirname, '../src/index.template.html'), 'utf8');
function section(from, to) {
  const start = html.indexOf('      ' + from), end = html.indexOf('      ' + to, start);
  assert.ok(start >= 0 && end > start, from);
  return html.slice(start, end);
}
const source = [
  section('function videoSceneIndexes(', 'function formatVideoLength('),
  section('async function fadeBetween(', 'function copyEncodedChunk('),
  section('async function waitEncoderBackpressure(', '// Minimal ISO BMFF writer'),
].join('\n');

function harness(mode) {
  const slides = Array.from({length: 3}, () => ({
    enabled: true, script: 'Slide', prePadding: .1, postPadding: .2,
    recordingBlob: new Blob(['audio']), recordingNarrationDuration: .5,
  }));
  const stream = {getVideoTracks: () => [], getAudioTracks: () => []};
  const canvas = {getContext: () => ({drawImage(){},fillRect(){}}), captureStream: () => stream};
  const audio = {createMediaStreamDestination: () => ({stream})};
  const waits = [], starts = [];
  let clock = 0;
  class Recorder {
    start() {}
    stop() { this.ondataavailable({data: new Blob(['webm'])}); this.onstop(); }
  }
  class Encoder {
    constructor({output}) { this.output = output; }
    configure() {}
    encode(frame) {
      this.output({timestamp: frame.timestamp, data: new Uint8Array(1), decoderConfig: {description: new Uint8Array(1)}});
    }
    async flush() {}
    close() {}
  }
  class Frame {
    constructor(data, options = data) { this.timestamp = options.timestamp; }
    close() {}
  }
  const ctx = vm.createContext({
    state: {slides}, $: id => id === '#videoTransition' ? {value: mode} : null,
    Blob, performance, document: {createElement: () => canvas},
    HTMLCanvasElement: {prototype: canvas}, MediaStream: class {getTracks(){return [];}},
    window: {MediaRecorder: Recorder}, MediaRecorder: Recorder,
    VideoEncoder: Encoder, AudioEncoder: Encoder, VideoFrame: Frame, AudioData: Frame,
    setInterval(){}, clearInterval(){}, prepareBgm(){}, chooseVideoMime: () => '',
    createSceneSnapshot: async () => ({}), buildBaseCanvas: async () => ({}), paintBase(){}, releaseCanvas(){},
    performanceStageStart(){}, performanceStageEnd(){}, setVideoProgress(){}, assertExportActive(){},
    guidedAudioState: () => 'ready', narrationSource: () => 'file',
    decodeSceneAudio: async () => ({duration: .5, sampleRate: 48000, numberOfChannels: 1, getChannelData: () => [0]}),
    captureEncodedPacket: packet => packet,
    exportWait: async ms => { waits.push(ms); clock += ms; },
    playSceneAudio: async () => { starts.push(Math.round(clock)); clock += 500; },
  });
  vm.runInContext(source, ctx);
  return {ctx, audio, waits, starts};
}

for (const [mode, gap] of [['cut', 0], ['fade', 350]]) {
  test(mode + ' schedules matching WebCodecs video frames and audio samples', async () => {
    const {ctx, audio} = harness(mode);
    const report = {stages: {}, details: {}};
    const config = {fps: 30, sampleRate: 48000, channels: 2};
    const indexes = ctx.videoSceneIndexes();
    const expectedMs = 3 * 800 + 2 * gap;
    assert.equal(Math.round(ctx.videoEstimatedSeconds() * 1000), expectedMs);
    const video = await ctx.encodeFastVideo(indexes, 1280, 720, config, null, report);
    await ctx.encodeFastAudio(indexes, config, audio, null, report);
    assert.equal(Math.round(video.durationSeconds * 1000), expectedMs);
    assert.equal(report.details.audioFrames, expectedMs * 48);
    assert.equal(report.details.videoTransitionFrames, gap ? 24 : 0);
  });

  for (const progressive of [false, true]) {
    test(mode + ' keeps compatibility narration starts aligned, progressive=' + progressive, async () => {
      const {ctx, audio, starts, waits} = harness(mode);
      const indexes = ctx.videoSceneIndexes();
      if (progressive) await ctx.composeIntermediateWebmProgressive(indexes, 1280, 720, null, audio);
      else await ctx.composeIntermediateWebm([{}, {}, {}], indexes, 1280, 720, null, audio);
      // Ignore recorder startup and final drain, which are outside the slide timeline.
      assert.deepEqual(starts.map(ms => ms - starts[0]), [0, 800 + gap, 1600 + gap * 2]);
      assert.equal(Math.round(waits.slice(1, -2).reduce((a,b) => a+b, 0)), 900 + 2 * gap);
    });
  }
}
