'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(process.env.PVM_TEST_HTML || path.join(__dirname, '../src/index.template.html'), 'utf8');

function section(from, to) {
  const start = html.indexOf('      ' + from), end = html.indexOf('      ' + to, start);
  assert.ok(start >= 0 && end > start, from);
  return html.slice(start, end);
}
const code = [
  section('function videoExportSupport(', 'function updateVideoResultStaleNotice('),
  section('function webCodecsVideoCandidates(', 'async function waitEncoderBackpressure('),
  section('function createExportAudioContext(', 'function cancelVideo()'),
  section('function outputDimensions(', 'function videoValidation('),
].join('\n');

function harness({fast = true, legacy = true, mode = 'auto', error, mobile = false} = {}) {
  const calls = [], controls = new Map(), configs = [];
  const $ = id => {
    if (!controls.has(id)) controls.set(id, {dataset: {}, classList: {toggle(){}}});
    return controls.get(id);
  };
  $('#videoResolution').value = '720';
  const state = {slides: [{}], videoExportPhase: 'idle', fileLoading: false, micStarting: false};
  const ctx = vm.createContext({
    state, $, $$: () => [], PVM_PERFORMANCE: {mode}, t: key => key,
    AbortController, console: {warn(){}, error(){}},
    window: {
      AudioContext: class {close(){}},
      MediaRecorder: legacy ? class {} : undefined,
      BrowserFFmpeg: legacy ? {loadEmbedded(){}, videoCompressorArgs(){}, isSupported: () => true} : undefined
    },
    HTMLCanvasElement: {prototype: legacy ? {captureStream(){}} : {}},
    DecompressionStream: legacy ? DecompressionStream : undefined,
    AudioData: class {}, VideoFrame: class {},
    VideoEncoder: fast ? class {
      static async isConfigSupported(config) { configs.push(config); return {supported: true, config}; }
    } : undefined,
    AudioEncoder: fast ? class {
      static async isConfigSupported(config) { configs.push(config); return {supported: true, config}; }
    } : undefined,
    videoValidation: () => ({indexes: [0], issues: [], ready: true}), videoEstimatedSeconds: () => 3,
    formatVideoLength: String, sceneHasExportAudio: () => true,
    updateSubtitlePreview(){}, updateMobileResolutionWarning(){}, renderVideoTimeline(){},
    setVideoExportChip(){}, updateMobileNavIndicators(){}, projectOperationBusy: () => false,
    isSmartphoneMode: () => mobile, markVideoResultStale(){}, performanceReportStart: () => ({details: {}}),
    performanceReportFinish(){}, performanceStageStart(){}, performanceStageEnd(){},
    setVideoPhase: phase => { state.videoExportPhase = phase; }, setVideoProgress(){},
    acquireVideoWakeLock(){}, releaseVideoWakeLock(){}, assertExportActive(){}, showToast(){},
    async createVideoFast() {
      calls.push('fast');
      if (error) throw error;
      return {mp4: 'fast MP4', fallbackCount: 0};
    },
    async createSceneSnapshot() { return {}; },
    async composeIntermediateWebm(snapshots) {
      calls.push(snapshots ? 'capture' : 'progressive');
      return {blob: 'webm', fallbackCount: 0};
    },
    async transcodeToMp4() { calls.push('transcode'); return 'legacy MP4'; },
    replaceVideoResult(blob) { calls.push(blob); },
  });
  vm.runInContext(code, ctx);
  return {ctx, state, $, configs, calls, button: $('#createVideoButton'), notice: $('#videoExportNoticeText')};
}

test('fast-only export waits for real H.264 and AAC probes and reuses them on click', async () => {
  const {ctx, state, button, notice, calls, configs} = harness({legacy: false});
  ctx.updateVideoExportState();
  assert.equal(button.disabled, true);
  assert.equal(notice.textContent, 'videoCheckingCodecs');
  await state.fastExportProbe.ready;
  ctx.updateVideoExportState();
  assert.equal(button.disabled, false);
  await ctx.createVideo();
  assert.deepEqual(calls, ['fast', 'fast MP4']);
  assert.deepEqual(configs.map(c => c.codec), ['avc1.64001f', 'mp4a.40.2']);
  assert.equal(configs[0].width, 1280);
  assert.equal(configs[1].sampleRate, 48000);
});

test('a browser with software AVC and AAC can use the fast path without a recorder', async () => {
  const {ctx, state, button} = harness({legacy: false});
  ctx.VideoEncoder.isConfigSupported = async config => ({supported: config.hardwareAcceleration === 'no-preference'});
  ctx.updateVideoExportState();
  await state.fastExportProbe.ready;
  assert.equal(button.disabled, false);
});

test('a stale probe cannot enable an unsupported resolution', async () => {
  const {ctx, state, $, button} = harness({legacy: false});
  let finish720;
  ctx.VideoEncoder.isConfigSupported = config => config.height === 720
    ? new Promise(resolve => {finish720 = resolve;}) : Promise.resolve({supported: false});
  ctx.updateVideoExportState();
  const first = state.fastExportProbe;
  $('#videoResolution').value = '1080';
  ctx.updateVideoExportState();
  await state.fastExportProbe.ready;
  finish720({supported: true});
  await first.ready;
  assert.equal(button.disabled, true);
  assert.equal(state.fastExportProbe.height, 1080);
});

test('missing AAC keeps export disabled without a usable FFmpeg runtime', async () => {
  const {ctx, state, button, notice, calls} = harness();
  ctx.AudioEncoder.isConfigSupported = async () => ({supported: false});
  delete ctx.window.BrowserFFmpeg;
  ctx.updateVideoExportState();
  await state.fastExportProbe.ready;
  assert.equal(button.disabled, true);
  assert.equal(notice.textContent, 'videoNoFfmpeg');
  await ctx.createVideo();
  assert.deepEqual(calls, []);
});

test('missing capture and missing Web Audio have distinct notices', async () => {
  const {ctx, button, notice, calls} = harness({fast: false});
  delete ctx.HTMLCanvasElement.prototype.captureStream;
  ctx.updateVideoExportState();
  assert.equal(button.disabled, true);
  assert.equal(notice.textContent, 'videoNoCapture');
  delete ctx.window.AudioContext;
  ctx.updateVideoExportState();
  assert.equal(notice.textContent, 'videoNoWebAudio');
  await ctx.createVideo();
  assert.deepEqual(calls, []);
});

for (const mobile of [false, true]) {
  test('compatibility export works without WebCodecs, mobile=' + mobile, async () => {
    const {ctx, button, calls} = harness({fast: false, mobile});
    ctx.updateVideoExportState();
    assert.equal(button.disabled, false);
    await ctx.createVideo();
    assert.deepEqual(calls, [mobile ? 'progressive' : 'capture', 'transcode', 'legacy MP4']);
  });
  test('auto mode retries a failed fast export exactly once, mobile=' + mobile, async () => {
    const {ctx, button, calls} = harness({error: new Error('encode'), mobile});
    ctx.updateVideoExportState();
    assert.equal(button.disabled, false, 'compatibility path ready while probes run');
    await ctx.createVideo();
    assert.deepEqual(calls, ['fast', mobile ? 'progressive' : 'capture', 'transcode', 'legacy MP4']);
  });
}

for (const options of [{mode: 'fast'}, {legacy: false}, {error: new DOMException('cancelled', 'AbortError')}]) {
  test('fast failure does not fall back when cancelled, unavailable or forced: ' + (options.mode || options.error?.name || 'fast only'), async () => {
    const {ctx, state, calls} = harness({error: new Error('encode'), ...options});
    ctx.updateVideoExportState();
    await state.fastExportProbe.ready;
    await ctx.createVideo();
    assert.deepEqual(calls, ['fast']);
    assert.equal(state.videoExportPhase, options.error ? 'idle' : 'error');
  });
}

test('forcing compatibility mode does not use available WebCodecs', async () => {
  const {ctx, button, configs, calls} = harness({mode: 'legacy'});
  ctx.updateVideoExportState();
  assert.equal(button.disabled, false);
  await ctx.createVideo();
  assert.deepEqual(configs, []);
  assert.deepEqual(calls, ['capture', 'transcode', 'legacy MP4']);
});

test('recording can use a silent output or fall back to the default audio device', async () => {
  for (const supportsSilentSink of [true, false]) {
    const {ctx, calls} = harness({fast: false});
    const attempts = [];
    ctx.window.AudioContext = class {
      get sinkId() { return ''; }
      constructor(options) {
        attempts.push(options?.sinkId?.type || 'default');
        if (options && !supportsSilentSink) throw new TypeError('Unsupported sink');
      }
      close() {}
    };
    await ctx.createVideo();
    assert.deepEqual(attempts, supportsSilentSink ? ['none'] : ['none', 'default']);
    assert.deepEqual(calls, ['capture', 'transcode', 'legacy MP4']);
  }
});
