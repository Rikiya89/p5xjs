// Capture — every way an MP4 leaves this sketch. WebCodecs H.264 + mp4-muxer@5.1.3, same as the rest of the series.
//  · exportAnimation()  the Reel: frames 0–599 rendered offline by index, deterministic and loop-exact (E / Export).
//  · startRecording() / stopRecording()  real-time take from the draw loop. Each draw renders frame
//    recFrameCount (not wall clock) and waits for the encoder, so it is also exact; auto-stops at 600 (R / Record).
// Uses W, H, FPS, LOOP, canvasEl, MAX_QUEUED_FRAMES and the UI helpers from sketch.js.
let recording = false, recEncoder = null, recMuxer = null, recFrameCount = 0, recError = null;
let exporting = false, exportFrame = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pickEncoderConfig() {
  // 1080×1920 at 60 fps needs H.264 level 4.2 (0x2A); level 4.0 (0x28) only covers it up to 30 fps.
  for (const codec of ["avc1.64002a", "avc1.640032", "avc1.640028", "avc1.4d002a"]) {
    const config = { codec, width: W, height: H, bitrate: 18_000_000, framerate: FPS };
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return config; } catch (e) { /* try next */ }
  }
  throw new Error("no H.264 encoder for " + W + "×" + H);
}

function createMuxer() {
  return new Mp4Muxer.Muxer({
    target: new Mp4Muxer.ArrayBufferTarget(),
    video: { codec: "avc", width: W, height: H },
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });
}

function encodeCanvas(encoder, f) {
  // mp4-muxer rejects chunks without a duration.
  const frame = new VideoFrame(canvasEl, { timestamp: Math.round(f * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
  try {
    encoder.encode(frame, { keyFrame: f % FPS === 0 });
  } finally {
    frame.close();
  }
}

function download(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function captureReady() {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") { setStatus("WebCodecs unavailable — use Chrome / Edge", "#f66"); return false; }
  if (typeof Mp4Muxer === "undefined") { setStatus("mp4-muxer failed to load", "#f66"); return false; }
  if (canvasEl.width !== W || canvasEl.height !== H) { setStatus("canvas is " + canvasEl.width + "×" + canvasEl.height, "#f66"); return false; }
  return true;
}

// ── Export: exactly LOOP frames, rendered by index, never by wall clock ─────────────────────────────
async function exportAnimation() {
  if (exporting || recording || !captureReady()) return;
  let encoder = null, encodeError = null, encoded = 0;
  const wasLooping = isLooping();
  exporting = true;
  window.__lastExport = null;
  noLoop();
  syncControls();
  try {
    const config = await pickEncoderConfig();
    const muxer = createMuxer();
    encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => { encodeError = e; },
    });
    encoder.configure(config);
    for (let f = 0; f < LOOP; f++) {
      if (encodeError) throw encodeError;
      exportFrame = f;
      redraw();
      encodeCanvas(encoder, f);
      encoded++;
      while (encoder.encodeQueueSize > MAX_QUEUED_FRAMES) await sleep(1);
      if (f % 6 === 0 || f === LOOP - 1) {
        setProgress((f + 1) / LOOP * 100);
        setStatus("Exporting " + (f + 1) + " / " + LOOP, "#fff");
        setText("frameCount", f + 1);
        setText("duration", ((f + 1) / FPS).toFixed(1));
        await sleep(0);
      }
    }
    await encoder.flush();
    if (encodeError) throw encodeError;
    muxer.finalize();
    const blob = new Blob([muxer.target.buffer], { type: "video/mp4" });
    download(blob, "nine_point_circle_" + getTimestamp() + ".mp4");
    window.__lastExport = { ok: true, frames: encoded, width: W, height: H, fps: FPS, codec: config.codec, bytes: blob.size };
    setStatus("Exported " + encoded + " frames · " + W + "×" + H + " · " + FPS + " fps", "#8f8");
  } catch (err) {
    console.error("EXPORT", err);
    window.__lastExport = { ok: false, frames: encoded, error: String(err && err.message || err) };
    setStatus("Export failed: " + (err && err.message || err), "#f66");
  } finally {
    if (encoder && encoder.state !== "closed") encoder.close();
    exporting = false;
    setProgress(0);
    syncControls();
    if (wasLooping) loop();
    else redraw();
  }
}

// ── Record: the draw loop renders frame recFrameCount and hands it to the encoder ─────────────────
function toggleRecording() { recording ? stopRecording() : startRecording(); }

async function startRecording() {
  if (recording || exporting || !captureReady()) return;
  try {
    const config = await pickEncoderConfig();
    // The output callback keeps its own muxer: stopRecording() clears recMuxer
    // before flush(), and chunks emitted during the flush must still land.
    const muxer = createMuxer();
    recMuxer = muxer;
    recEncoder = new VideoEncoder({
      output: (chunk, meta) => { try { muxer.addVideoChunk(chunk, meta); } catch (e) { recError = e; } },
      error: (e) => { recError = e; },
    });
    recEncoder.configure(config);
  } catch (err) {
    console.error("REC", err);
    recEncoder = recMuxer = null;
    setStatus("Record failed: " + (err && err.message || err), "#f66");
    return;
  }
  recFrameCount = 0;
  recError = null;
  recording = true;
  window.__lastRecording = null;
  setProgress(0);
  setText("duration", "0.0");
  setText("frameCount", "0");
  syncControls();
  setStatus("● Recording…", "#f66");
  loop();
}

// Called from draw() after the frame is complete.
function captureFrame() {
  if (!recording || !recEncoder) return;
  if (recError) { stopRecording(); return; }
  try {
    encodeCanvas(recEncoder, recFrameCount);
  } catch (err) {
    recError = err;
    stopRecording();
    return;
  }
  recFrameCount++;
  if (recFrameCount % 6 === 0 || recFrameCount === LOOP) {
    setProgress(recFrameCount / LOOP * 100);
    setText("duration", (recFrameCount / FPS).toFixed(1));
    setText("frameCount", recFrameCount);
    setStatus("● Recording " + (recFrameCount / FPS).toFixed(1) + " s", "#f66");
  }
  if (recFrameCount >= LOOP) stopRecording();
}

async function stopRecording() {
  if (!recording) return;
  recording = false;
  const encoder = recEncoder, muxer = recMuxer, frames = recFrameCount;
  recEncoder = recMuxer = null;
  syncControls();
  try {
    if (recError) throw recError;
    setStatus("Finalizing…", "#ccc");
    await encoder.flush();
    if (recError) throw recError;
    muxer.finalize();
    const blob = new Blob([muxer.target.buffer], { type: "video/mp4" });
    download(blob, "nine_point_circle_" + getTimestamp() + ".mp4");
    window.__lastRecording = { ok: true, frames, width: W, height: H, fps: FPS, bytes: blob.size };
    setStatus("Saved " + frames + " frames · " + (frames / FPS).toFixed(3) + " s", "#8f8");
  } catch (err) {
    console.error("REC", err);
    window.__lastRecording = { ok: false, frames, error: String(err && err.message || err) };
    setStatus("Record failed: " + (err && err.message || err), "#f66");
  } finally {
    if (encoder && encoder.state !== "closed") encoder.close();
    setProgress(0);
    syncControls();
  }
}

function setStatus(textValue, colorValue) {
  const status = getElement("status");
  if (!status) return;
  status.textContent = textValue;
  status.style.color = colorValue;
}

function getTimestamp() {
  const d = new Date(), pad = (v) => String(v).padStart(2, "0");
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "_" + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
}

window.exportAnimation = exportAnimation;
window.startRecording = startRecording;
window.stopRecording = stopRecording;
