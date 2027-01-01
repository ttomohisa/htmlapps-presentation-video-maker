# Release checklist

Use this checklist for every Presentation Video Maker release. Version-specific smoke-test documents are intentionally not kept in the repository; release history belongs in `CHANGELOG.md`.

## Metadata and documentation

- `app.config.json`, visible version labels, README files, and `CHANGELOG.md` agree on the release version.
- `README.md` and `README.ja.md` describe the current behavior and limitations.
- `SECURITY.md` and `THIRD_PARTY_NOTICES.md` match the current dependency/runtime set.
- Japanese, English, and smartphone screenshots are current.

## Standalone and privacy

- Run `scripts/check-repository.ps1` on Windows.
- Open `dist/index.html` directly and verify no unresolved build placeholder remains.
- Confirm CSP contains `connect-src 'none'`.
- Confirm plain `'unsafe-eval'` is not enabled.
- Confirm `foreignObjectRendering: false` remains in the video snapshot path.
- Confirm the self-extract artifact restores byte-for-byte to `dist/index.html`.
- Inspect the browser Network panel after the HTML has loaded and confirm no unexpected external request occurs.

## Desktop and smartphone UI

- Test Japanese and English desktop UI.
- Open Help on a scrollable desktop page and at a narrow, short viewport such as 393 × 252 px, in both languages. Scroll to the final paragraph; confirm the header and Close button remain reachable.
- Wheel at the Help body edge and outside the dialog; the background page must stay still. Close by button, Escape, and backdrop, checking normal page scrolling and opener focus after each route. Repeat opening and forward/reverse keyboard navigation. A resized viewport is not a physical-device or software-keyboard test.
- At 821 px and above, confirm the shield appears beside the introduction before import and the informational footer is visible. At 820 px and below, confirm both are hidden and Help still shows the version and license. After opening a deck or project, return to the import step and check the badge stays hidden at all widths.
- At 600 px and below, check that the drag-and-drop prompt is hidden and the file picker remains usable.
- Test at least 390 px and 360 px widths with no horizontal page overflow.
- Confirm the PPTX drop area closes after a successful load.
- Try replacing an edited deck with one whose slide or notes XML exceeds the 32 MiB limit or has the wrong length. Check that an import error appears and the original script and narration are still available.
- Switch between Open file, Narration and Video. On a narrow screen, expand the slide list and choose a slide to edit.
- Confirm Previous / Next scene controls remain usable.
- Test long file names, long scripts, and a many-slide fixture.

## Smartphone workflow

- Test 360 px, 390 px, and 430 px widths with no horizontal page overflow or overlapping fixed controls.
- On a compatible phone, open a new PPTX and confirm that Generate narration from notes and 720p are selected. Check the microphone or file fallback when Kokoro is unavailable.
- Load the shared model and one voice, generate narration and play it. Switch to a slide in the other language and confirm it asks for that voice.
- Confirm desktop-only TTS capture controls are hidden on smartphone while TTS preview remains usable where SpeechSynthesis is available.
- Test microphone recording and local-audio narration on smartphone.
- Save and reopen a `.pvm` project on smartphone and confirm scripts, narration assets, BGM, and output settings survive the round trip.
- Select 1080p on smartphone and confirm the mobile memory warning is visible; returning to 720p removes the warning.
- Open the software keyboard in the script field and confirm that the field and slide controls remain reachable.
- Generate and save a 720p MP4 using the progressive smartphone composition path; test a longer/many-slide deck for memory pressure.
- Where supported, confirm Screen Wake Lock is requested during smartphone video generation and released afterward.
- After smartphone export, confirm a second export can initialize FFmpeg again after the previous runner was disposed.
- Perform final real-device validation on iPhone Safari and Android Chrome, especially microphone permission, file/project open/save, memory pressure, and MP4 save behavior.

## Narration

- On Windows Chrome/Edge, test local SpeechSynthesis using **Entire Screen + system audio** sharing.
- Test microphone narration.
- Test local audio-file narration.
- Mix local model synthesis, browser speech capture, microphone recording, and an imported audio file across scenes.
- During a Kokoro batch, check that slide selection and editing are locked. Cancel after one slide, verify that its audio remains, then resume editing.
- With the browser offline, select the pinned model and both voices. Test Japanese text with English words, US English text, single-scene generation, batch generation, cancellation, and missing or invalid files.
- On Windows Chrome/Edge, test **Record this slide** for TTS and confirm only the selected TTS scene is replaced after successful capture.
- Confirm cancelling/failing selected-scene TTS preserves the previous scene audio.
- Test preview start/stop, including rapidly pressing Preview twice.
- Confirm the rate slider changes the SpeechSynthesis rate.
- While **Record all scenes** is running, move to other slides from both the slide list and the Narration screen’s Previous/Next controls; capture must continue without cancelling the current TTS utterance.
- Confirm manual speech preview and PowerPoint replacement are unavailable while all-scene capture is active.
- Confirm script/voice/rate/source changes mark old recordings stale without deleting them immediately. Exclude and restore a slide using each narration method and confirm its previous audio remains usable.

## Project save / resume and text export

- Load a PPTX, edit at least one script, import/record scene audio, set BGM and output options, then save a `.pvm` project.
- Reload the app, open the `.pvm`, and confirm source PPTX, slide count, scripts, narration source/status/audio, BGM, selected slide, and output settings are restored.
- Confirm generated MP4 is not embedded in `.pvm`. Change an inherited narration method to the same explicit method and check that Unsaved appears. Restore inheritance or save and check that the indicator clears.
- Confirm project save/open is blocked during model synthesis, browser speech capture, microphone recording, and video export.
- Open a v1.x project and a v2 project with generated model narration. Confirm playback and MP4 export before selecting model files.
- Confirm opening a project over current work asks for confirmation.
- Confirm the initial `.pvm` project picker is visually separate from the PPTX drop zone and its file input accepts `.pvm` only.
- Confirm each scene row exposes the appropriate action for its narration source. For model generation on a narrow viewport, check that the row action reveals the progress and cancel controls.
- Confirm scene playback shows a pointer cursor plus hover feedback and remains keyboard-focusable.
- Filter to slides that need audio. From Video, follow the action for missing narration and confirm it opens the relevant slide or voice setup.
- Confirm failed or stale narration can be replaced from each scene row. Check that the model batch retries applicable scenes and preserves audio from completed scenes.
- Save TXT, SRT, and VTT; verify UTF-8 text, cue ordering, timestamps, and filenames.

## Video output

- Generate 720p H.264/AAC MP4.
- Generate 1080p H.264/AAC MP4.
- With three narrated slides and no padding, compare the video length estimate with the last SRT and VTT cue. Cut should add no gap and Fade should add 0.35 seconds per boundary on both export paths. Check the displayed result against the MP4 duration.
- Test Fade, burned-in subtitles, and local BGM.
- Confirm the last slide remains in the final video.
- Confirm cancelling or failing a replacement export does not delete the previous successful MP4.
- Confirm the output filename is editable and the saved file opens normally.

## Accelerated export

- On a browser with H.264/AAC WebCodecs support, confirm auto mode selects `webcodecs-fast` in `PVMPerformance.getLastReport()`.
- Generate the same fixture with `PVMPerformance.setMode("fast")` and `setMode("legacy")`; record total time and stage timing for both.
- Confirm the fast-path MP4 contains both H.264 video and AAC audio and opens in a normal player.
- Confirm Cut, Fade, burned-in subtitles, pre/post padding, local BGM volume/loop, and the final slide match the compatibility output.
- Confirm a forced/real fast-path failure falls back automatically in `auto` mode without deleting the previous successful MP4.
- With WebCodecs H.264/AAC available, verify export without MediaRecorder or FFmpeg. Check that the button stays disabled with a helpful explanation when neither path is supported.
- Confirm browsers without `VideoEncoder` or `AudioEncoder` continue through the compatibility exporter.
- Confirm no runtime network request is introduced and `connect-src 'none'` remains intact.

## Final packaging

- When a stable `major.minor.patch` version change in `app.config.json` lands on `main`, **Publish versioned release** verifies the build and publishes both HTML variants, a ZIP, and `SHA256SUMS.txt`. It uses the matching section in `CHANGELOG.md` for the release notes. The workflow can also be started manually on `main`.
- Run `scripts/package-release.ps1 -OutputPath <new-directory>` on the verified build. Verify the three SHA-256 entries, open both HTML versions, and check the README images and links inside the ZIP.
- Confirm the published tag points to the commit built by the workflow. GitHub provides separate source archives from that tag.
- If the workflow fails, rerun it for the same commit. A published release is left intact, and a draft from the same build can resume uploading.
