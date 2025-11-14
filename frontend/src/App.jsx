
import React, { useEffect, useRef, useState } from "react";
import * as faceapi from "face-api.js";

const emotionMap = {
  happy: ["happy", "upbeat", "pop", "dance"],
  sad: ["sad", "acoustic", "ballad", "melancholy"],
  angry: ["rock", "metal", "hard rock", "energetic"],
  neutral: ["chill", "lofi", "ambient", "background"],
  surprised: ["electronic", "indie", "bright", "dance"]
};

function nowTime() {
  return new Date().toLocaleTimeString();
}

export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const detectionIntervalRef = useRef(null);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [cameraRunning, setCameraRunning] = useState(false);
  const [detectedEmotion, setDetectedEmotion] = useState("none");
  const [logs, setLogs] = useState([]);
  const [playlist, setPlaylist] = useState([]); 
  const [audioState, setAudioState] = useState("stopped"); 
  const [userAllowedAudio, setUserAllowedAudio] = useState(false);
  const currentAudioRef = useRef(null);

  function addLog(msg) {
    setLogs((s) => [`${nowTime()} — ${msg}`, ...s].slice(0, 200));
  }

  useEffect(() => {
    loadModels();

    return () => {
      stopCamera();
      stopAudio();
    };
 
  }, []);

  async function loadModels() {
    addLog("Loading models from /models ...");
    try {
      
      const MODEL_URL = "/models";
      
      await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
      await faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL);
      setModelsLoaded(true);
      addLog("Models loaded OK");
    } catch (err) {
      console.error("Model load error", err);
      addLog("Model load error: " + err.message);
    }
  }


  async function startCamera() {
    if (cameraRunning) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraRunning(true);
      addLog("Camera started OK");

      if (modelsLoaded) startDetectionLoop();
      else addLog("Models not loaded yet; detection not started");
    } catch (err) {
      console.error("Camera error", err);
      addLog("Camera error: " + (err.message || err));
    }
  }

  function stopCamera() {
    try {
      if (videoRef.current && videoRef.current.srcObject) {
        const tracks = videoRef.current.srcObject.getTracks();
        tracks.forEach((t) => t.stop());
        videoRef.current.srcObject = null;
      }
      setCameraRunning(false);
      addLog("Camera stopped");
    } catch (err) {
      console.error("Stop camera error", err);
      addLog("Stop camera error: " + (err.message || err));
    } finally {
      stopDetectionLoop();
    }
  }


  function startDetectionLoop() {
    stopDetectionLoop();
    addLog("Starting detection loop...");
    detectionIntervalRef.current = setInterval(async () => {
      try {
        if (!videoRef.current || videoRef.current.readyState < 2) {

          return;
        }
        const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 });
        const result = await faceapi.detectSingleFace(videoRef.current, options).withFaceExpressions();
        if (!result) {
          setDetectedEmotion("no face");

          const ctx = canvasRef.current?.getContext?.("2d");
          if (ctx) {
            ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
          }
          return;
        }

        const dims = faceapi.matchDimensions(canvasRef.current, videoRef.current, true);
        const resized = faceapi.resizeResults(result, dims);
        const ctx = canvasRef.current.getContext("2d");
        ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
        faceapi.draw.drawDetections(canvasRef.current, resized);
 
        const expressions = result.expressions;
        let best = { emotion: null, prob: 0 };
        for (const [emotion, p] of Object.entries(expressions)) {
          if (p > best.prob) {
            best = { emotion, prob: p };
          }
        }
        const emotionName = best.emotion || "unknown";
        setDetectedEmotion(`${emotionName} (${Math.round(best.prob * 100)}%)`);

        if (best.prob >= 0.75) {
 
          if (!playlist || playlist._lastFor !== emotionName) {
            addLog(`Detected ${emotionName} (${Math.round(best.prob * 100)}%). Requesting recommendations...`);
            fetchRecommendations(emotionName);
          }
        }
      } catch (err) {
        console.error("Detection error", err);
      }
    }, 1000);
  }

  function stopDetectionLoop() {
    if (detectionIntervalRef.current) {
      clearInterval(detectionIntervalRef.current);
      detectionIntervalRef.current = null;
      addLog("Detection loop stopped");
    }
  }

  async function stopAudio() {
    try {
      if (currentAudioRef.current) {
        try {
          currentAudioRef.current.pause();
          currentAudioRef.current.src = "";
        } catch (e) {}
        currentAudioRef.current = null;
      }
    } catch (err) {
      console.warn("Stop audio error", err);
    } finally {
      setAudioState("stopped");
      addLog("Audio stopped/unloaded");
    }
  }

  async function playTrackBlob(url) {

    try {
      await stopAudio();
      if (!url) {
        addLog("Invalid track URL");
        return;
      }
      addLog(`Attempting to play: ${url}`);
      const resp = await fetch(url, { method: "GET" });
      if (!resp.ok) {
        const err = `Fetch failed: ${resp.status} ${resp.statusText}`;
        addLog(err);
        console.error(err);
        setAudioState("error");
        return;
      }
      const blob = await resp.blob();
      if (blob.size === 0) {
        addLog("Fetched audio blob size is 0 bytes");
        setAudioState("error");
        return;
      }
      const blobUrl = URL.createObjectURL(blob);
      const audio = new Audio(blobUrl);
      audio.crossOrigin = "anonymous";
      audio.preload = "auto";
      audio.addEventListener("ended", () => {
        addLog("Audio ended");
        try {
          URL.revokeObjectURL(blobUrl);
        } catch (e) {}
        currentAudioRef.current = null;
        setAudioState("stopped");
      });
      audio.addEventListener("error", (ev) => {
        console.error("Audio element error", ev);
        addLog("Audio element error");
        try {
          URL.revokeObjectURL(blobUrl);
        } catch (e) {}
        currentAudioRef.current = null;
        setAudioState("error");
      });
      await audio.play().catch((err) => {
        console.warn("Audio play rejected:", err);
        addLog("Audio play rejected: " + (err.message || err));
      });
      currentAudioRef.current = audio;
      setAudioState("playing");
      addLog(`Playing (blob) from ${url}, size ${blob.size} bytes`);
    } catch (err) {
      console.error("playTrackBlob error", err);
      addLog("Play error: " + (err.message || err));
      setAudioState("error");
    }
  }

  async function fetchRecommendations(emotion) {
    try {
      const key = emotionMap[emotion] || [emotion];
      const q = encodeURIComponent(key[0] || emotion);
      const url = `https://itunes.apple.com/search?term=${q}&media=music&limit=6`;
      addLog(`Requesting recommendations for: ${emotion}`);
      const resp = await fetch(url);
      if (!resp.ok) {
        addLog(`iTunes fetch failed: ${resp.status} ${resp.statusText}`);
        return;
      }
      const data = await resp.json();
      if (!data || !Array.isArray(data.results)) {
        addLog("No results from iTunes");
        return;
      }
      const tracks = data.results
        .filter((r) => r.previewUrl)
        .map((r) => ({
          id: r.trackId,
          trackName: r.trackName,
          artistName: r.artistName,
          previewUrl: r.previewUrl,
          artwork: r.artworkUrl100
        }));
      const pl = tracks.slice(0, 6);
      pl._lastFor = emotion;
      setPlaylist(pl);
      if (pl.length > 0) {
        addLog(`Got ${pl.length} tracks`);
 
        if (userAllowedAudio) {
          playTrackBlob(pl[0].previewUrl);
        } else {
          addLog("Audio not allowed yet — click 'Allow audio' to enable autoplay");
        }
      } else {
        addLog("No preview tracks found for emotion: " + emotion);
      }
    } catch (err) {
      console.error("Error fetching recommendations", err);
      addLog("Error fetching recommendations: " + (err.message || err));
    }
  }

  function allowAudio() {
    const audio = new Audio();
    audio.src = ""; 
    audio.play().catch(() => {});
    setUserAllowedAudio(true);
    addLog("User gesture recorded (audio allowed)");
  }

  function testRecommend(emotion) {

    fetchRecommendations(emotion);
  }

  function playIndex(i) {
    const t = playlist[i];
    if (!t) {
      addLog("No track at index: " + i);
      return;
    }
    playTrackBlob(t.previewUrl);
  }

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 p-6">
      <div className="max-w-6xl mx-auto grid md:grid-cols-3 gap-6">
        <div className="md:col-span-2">
          <h1 className="text-3xl font-bold mb-4">Emotion Detection (Music)</h1>

          <div className="flex flex-wrap gap-3 mb-3">
            <button onClick={allowAudio} className="bg-emerald-600 px-3 py-2 rounded">Allow audio (one click)</button>
            <button onClick={() => testRecommend("neutral")} className="bg-slate-700 px-3 py-2 rounded">Test (neutral)</button>
            <button onClick={() => testRecommend("happy")} className="bg-slate-700 px-3 py-2 rounded">Test (happy)</button>
            <button onClick={() => testRecommend("sad")} className="bg-slate-700 px-3 py-2 rounded">Test (sad)</button>
          </div>

          <div className="flex gap-3 mb-4">
            <button onClick={startCamera} className="bg-cyan-600 px-4 py-2 rounded">Start Camera (allow)</button>
            <button onClick={stopCamera} className="bg-red-600 px-4 py-2 rounded">Stop Camera</button>
            <button onClick={() => stopAudio()} className="bg-slate-700 px-4 py-2 rounded">Stop Audio</button>
          </div>

          <div className="text-sm mb-2">
            Models: <span className="font-semibold">{modelsLoaded ? "loaded" : "not loaded"}</span> &nbsp;|&nbsp;
            Camera: <span className="font-semibold">{cameraRunning ? "running" : "stopped"}</span>
          </div>

          <div className="bg-slate-800 rounded p-3">
            <div className="relative w-full max-w-lg">
              <video ref={videoRef} width="640" height="480" className="rounded" style={{ background: "#111" }} muted />
              <canvas ref={canvasRef} width={640} height={480} className="absolute left-0 top-0 pointer-events-none" />
            </div>
          </div>

          <div className="mt-3 text-lg">
            Detected: <span className="font-semibold">{detectedEmotion}</span>
          </div>
        </div>

        <div>
          <div className="bg-slate-800 rounded p-4">
            <h2 className="text-xl font-semibold mb-2">Playlist (click to play)</h2>
            {playlist && playlist.length > 0 ? (
              <ul className="space-y-2">
                {playlist.map((t, idx) => (
                  <li key={t.id} className="flex items-center gap-3">
                    <img src={t.artwork} alt="" className="w-12 h-12 rounded" />
                    <div className="flex-1">
                      <div className="font-medium">{t.trackName}</div>
                      <div className="text-xs text-slate-300">{t.artistName}</div>
                    </div>
                    <div>
                      <button onClick={() => playIndex(idx)} className="bg-indigo-600 px-3 py-1 rounded">Play</button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="text-slate-400">No tracks yet — show face or click Test.</div>
            )}

            <div className="mt-4">
              <button onClick={() => stopAudio()} className="bg-gray-700 px-3 py-2 rounded">Stop</button>
            </div>
          </div>

          <div className="bg-slate-800 rounded p-4 mt-4">
            <h3 className="font-semibold mb-2">Logs (latest)</h3>
            <div className="h-64 overflow-auto text-sm bg-slate-900 p-3 rounded">
              {logs.length === 0 ? <div className="text-slate-400">No logs</div> : logs.map((l, i) => <div key={i} className="mb-1">{l}</div>)}
            </div>
          </div>
        </div>
      </div>
    </div>
    
  );
}


