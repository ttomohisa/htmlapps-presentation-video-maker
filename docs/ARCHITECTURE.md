# Architecture

## Overview

Presentation Video Maker is developed as a browser-only application and distributed as a self-contained HTML file.

```text
app.config.json              Product metadata and build settings
dependencies.json            Exact npm dependencies and embedded asset paths
dependencies.lock.json       Committed npm tarball SHA-256 lock
src/index.template.html      Editable application source
build-standalone.ps1         Standalone HTML builder
vendor/                      Pinned FFmpeg and local speech synthesis resources
scripts/                     Build, verification, and dependency-maintenance tools
dist/index.html              Readable single-HTML release artifact
dist/index.self-extract.html Gzip self-extracting single-HTML variant
```

Generated files under `dist/` must not be edited directly.

## Help modal

The native Help dialog lays out its header and body as two grid rows. The dialog bounds the desktop and mobile height and clips outer overflow. Only the body scrolls. CSS `html:has(dialog:modal)` and `body:has(dialog:modal)` disable background overflow and overscroll while a native modal is present. Ordinary page scrolling resumes when the dialog closes.

The canonical repository check runs the application regressions against the source and generated readable HTML. Help tests are static guards; actual wheel behavior, end-of-content reachability, focus return, and repeated dismissal must also be verified in a browser. The self-extract verifier checks equality with the tested readable HTML.

## Runtime flow

1. The user selects a local `.pptx` file.
2. `@aiden0z/pptx-renderer` parses and renders the presentation in the browser.
3. Speaker notes become the initial narration script where available; otherwise slide text is used as a fallback.
4. Each scene can use one of four narration sources:
   - local `SpeechSynthesis` voice captured through explicit system-audio display sharing, either for the selected scene or as an all-scene TTS batch;
   - Japanese or US English Kokoro synthesis using the selected local model and voice files. The browser worker performs text normalization, phonemization and ONNX inference, then returns a WAV and its duration;
   - microphone recording through `getUserMedia()`;
   - a local audio file.
5. The shared Open file, Narration and Video navigation switches between three views of the same deck state. Narration derives its next action and audio checklist from the same readiness rules as export.
6. The user may explicitly save/open a local `.pvm` project containing the source PPTX, scene settings, narration assets, optional BGM, and output settings.
7. TXT scripts and SRT/VTT subtitle cues can be generated locally from the current scene/timeline data.
8. Slide visuals are rasterized to an origin-clean Canvas with `html2canvas` and `foreignObjectRendering: false`.
9. The Create MP4 button and exporter share a WebCodecs H.264/AAC probe for the current output dimensions. A stale result cannot enable another resolution. On supported browsers, Canvas frames are encoded with `VideoEncoder`, narration/BGM PCM is encoded with `AudioEncoder`, and the app’s built-in ISO BMFF muxer writes those encoded tracks directly into MP4 without starting FFmpeg WASM.
10. If the accelerated path is unavailable or fails and the browser supports the compatibility path, the compatibility exporter composes Canvas/Web Audio into an intermediate WebM with `MediaRecorder` and then transcodes that WebM to H.264/AAC with the bundled FFmpeg WASM runtime.
11. The MP4 remains in browser memory until the user saves it.

No presentation, `.pvm` project, narration, BGM, intermediate video, or generated MP4 is uploaded by the application.

## Project container

The `.pvm` project format is a local binary container. The app writes manifest version 2 and reads versions 1 and 2:

```text
PVMPRJ1\n                       # 8-byte magic
<4-byte LE JSON length>
<UTF-8 JSON manifest>
<raw payload blobs>              # PPTX, scene audio, optional BGM
```

The manifest stores per-scene editable state, model/voice identifiers, the deck narration method and language, output settings, and byte ranges into the raw payload. An optional flag records whether each slide follows the deck method. A project without this flag treats its saved per-slide methods as explicit. Generated WAVs are scene audio assets, so playback and export can resume without the model files. Model files, voice files, and the generated MP4 stay separate. Saving is explicit.

Opening a project reconstructs the source PPTX locally, runs the normal PPTX parser/renderer, then restores saved scene/audio/BGM/output state. Model synthesis, browser speech capture, microphone recording, and video export block project save/open.

## Accelerated export path

The v1.3.0 accelerated path is intentionally dependency-light and preserves the existing FFmpeg fallback:

- `VideoEncoder.isConfigSupported()` probes H.264 profiles appropriate to the selected 720p/1080p output.
- `AudioEncoder.isConfigSupported()` probes AAC-LC at 48 kHz stereo.
- Visual frames, subtitles, and fade frames are submitted to WebCodecs without wall-clock waits.
- Narration audio is decoded one scene at a time, resampled into small PCM blocks, mixed with optional local BGM, and submitted to `AudioEncoder` without playing the whole timeline in real time.
- The encoder receives continuous 1,024-sample AAC input blocks across scene/transition boundaries and flushes once, at the end. The muxer receives raw AAC access units and length-prefixed AVC samples.
- The built-in ISO BMFF muxer receives WebCodecs AVC/AAC packets and writes the MP4 container directly. FFmpeg WASM is reserved for the compatibility path.
- Both paths need Web Audio. Only the compatibility path requires MediaRecorder, Canvas stream capture, gzip decompression and the embedded FFmpeg runtime. Auto mode can retry there after a fast-path failure. Cancellation never triggers a retry.
- `PVMPerformance.getLastReport()` exposes development timing data; `PVMPerformance.setMode("fast" | "legacy" | "auto")` is intentionally console-only and is not part of the general-user UI.

No accelerated-export stage performs network access.

Desktop and phone exports share the MediaRecorder timeline. The recorder starts once the first slide is ready. While a slide plays, the exporter prepares the next canvas for a Cut or Fade and reuses it for playback. On phones, it also rasterizes that next slide on demand. Where supported, export uses a silent 48 kHz Web Audio output to avoid device clock changes during capture. Audio is still routed to the recording stream.

## Smartphone runtime path

The smartphone workflow keeps the same local-only project and media pipeline but changes resource handling and capability presentation:

- Smartphone mode is selected from device/capability signals rather than changing the desktop workflow globally.
- On-device `SpeechSynthesis` remains available for preview, but smartphone system-audio capture is not supported by this app. Compatible phones offer Kokoro synthesis alongside microphone and local-audio narration. The browser voice remains available as a sample where supported.
- New smartphone PPTX scenes default to Kokoro where supported, with microphone recording or audio files as fallbacks. Model and voice files have separate pickers and are verified for the selected slot. Video output defaults to 720p. Selecting 1080p remains possible but displays a memory-use warning.
- Before smartphone video composition, the app terminates the Kokoro worker to release its model and WASM memory. The generated WAVs and selected file handles remain usable.
- During smartphone video composition, slide snapshots are rasterized progressively and temporary Canvas backing stores are released as soon as they are no longer needed, reducing peak memory versus keeping all slide snapshots at once.
- After smartphone MP4 export the FFmpeg WASM runner is disposed so its memory can be reclaimed.
- The app requests Screen Wake Lock during smartphone export when supported and releases it on completion, failure, cancellation, or page exit.
- The fixed smartphone bottom navigation is hidden while the virtual keyboard is visibly open to avoid covering editable fields.

These changes do not add network services, cloud TTS, analytics, or remote storage.

## Build pipeline

1. Read `app.config.json`, `dependencies.json`, and `dependencies.lock.json`.
2. Require one matching lock entry for each configured npm dependency.
3. Download a dependency only when the exact tarball is not already cached.
4. Verify its SHA-256 against `dependencies.lock.json`.
5. Read only the declared browser assets and embed them in the generated HTML.
6. Embed the canonical `assets/favicon.svg` as both browser favicon and upper-left app icon.
7. Embed the pinned FFmpeg runtime and the vendored local speech runtime, dictionaries, and spelling rules. Users select Kokoro weights and voice files separately.
8. Generate and verify `dist/index.html`.
9. Generate `dist/index.self-extract.html` and verify byte-for-byte restoration of `dist/index.html`.
10. Write dependency, self-extract, and size manifests under `dist/`.

## Security boundary

The standalone HTML keeps `connect-src 'none'`, so ordinary runtime fetch/XHR/WebSocket traffic is blocked. The app does not use a CDN, analytics, telemetry, cloud TTS, or an AI API.

`script-src` permits `'wasm-unsafe-eval'` for local FFmpeg, ONNX Runtime Web, and eSpeak NG WebAssembly compilation. `frame-src 'self' data: blob:` is retained for html2canvas's local clone iframe.

The browser's microphone and display-sharing permission dialogs remain authoritative. The application requests those permissions only after an explicit user action.
