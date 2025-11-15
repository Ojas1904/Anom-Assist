/*
ANOM-Assist — Lung/General Anomaly Detection Landing Page (Next.js App Router compatible)
- Upload images (JPG/PNG) or DICOM (.dcm) to backend via /api/process
- Options to receive: Highlighted image OR Normal image + side panel anomalies (side panel always shown)
- Displays returned image + anomaly list (type, confidence, coordinates)
- TailwindCSS + shadcn/ui design language

Notes
- This is a front-end prototype with a built-in MOCK API. Flip USE_MOCK_API to false to call your real server.
- Expected backend contract (POST /api/process):
  Request: multipart/form-data { file: Blob, mode: "highlighted" | "normal" }
  Response JSON: {
    highlightedUrl?: string,           // if server renders highlight overlay
    normalUrl?: string,                // original or windowed image URL
    anomalies: Array<{ id: string, type: string, coords: { x: number, y: number, w: number, h: number }, confidence: number }>,
    imageSize: { width: number, height: number }
  }
- For DICOM: client just uploads .dcm; server handles conversion → numeric arrays → CNN/U-Net → PNG/JPEG.
*/
'use client';
import React, { useMemo, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { AlertCircle, ImageIcon, Upload, CheckCircle2, Info, Loader2 } from "lucide-react";
import { CLIENT_RENEG_LIMIT } from "tls";

const USE_MOCK_API = true;

export default function AnomAssistLanding() {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"highlighted" | "normal">("highlighted");
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessResult | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // Accepted types: JPEG/PNG for quick demo; .dcm passed-through to server
  const accept = useMemo(() => ["image/jpeg", "image/png", ".dcm", "image/jpg"].join(","), []);

  const onSelect = (f: File | null) => {
    setFile(f);
    setResult(null);
    setError(null);
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0];
    if (f) onSelect(f);
  };

  const onUpload = async () => {
    if (!file) return;
    setProcessing(true);
    setProgress(10);
    setError(null);

    try {
      const res = USE_MOCK_API ? await mockProcess(file, mode, setProgress) : await callServer(file, mode, setProgress);
      setResult(res);
      setProgress(100);
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Processing failed. Try again.");
    } finally {
      setProcessing(false);
      setTimeout(() => setProgress(0), 1200);
    }
  };

  // Draw overlay if we received a normal image but still want to show highlights
  const drawOverlay = async () => {
    if (!result) return;

    const isServerHighlighted = Boolean(result.highlightedUrl);
    const baseUrl = result.highlightedUrl || result.normalUrl;
    if (!baseUrl) return;

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = baseUrl;
    await new Promise((r) => (img.onload = r));
    if (!canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Fit canvas to returned image size
    const { width, height } = result.imageSize || { width: img.width, height: img.height };
    canvas.width = width;
    canvas.height = height;

    // Base image
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    // If server already highlighted, we still draw boxes & labels for clarity
    ctx.lineWidth = 2;
    result.anomalies?.forEach((a) => {
      const { x, y, w, h } = a.coords;
      // Color by type
      const color = colorForType(a.type);
      ctx.strokeStyle = color;
      ctx.fillStyle = hexToRGBA(color, 0.15);
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);

      // Label pill
      const label = `${a.type} (${Math.round(a.confidence * 100)}%)`;
      const padX = 6, padY = 4;
      ctx.font = "12px Inter, system-ui, sans-serif";
      const textW = ctx.measureText(label).width;
      ctx.fillStyle = color;
      ctx.fillRect(x, Math.max(0, y - 18), textW + padX * 2, 18);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, x + padX, Math.max(12, y - 6));
    });
  };

  React.useEffect(() => {
    drawOverlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <section className="mx-auto max-w-6xl px-4 py-10">
        <Header />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 mt-6">
          <Card className="col-span-2 shadow-sm">
            <CardContent className="p-6">
              <h2 className="text-xl font-semibold">Upload Imaging</h2>
              <p className="text-sm text-slate-600 mt-1">JPEG/PNG or DICOM (.dcm).</p>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={onDrop}
                className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 py-10 text-center hover:bg-slate-100 transition"
              >
                <ImageIcon className="h-10 w-10 text-slate-400" />
                <p className="mt-2 text-slate-700">Drag & drop a file here</p>
                <p className="text-xs text-slate-500">or</p>
                <label className="relative mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-white shadow-sm hover:bg-black">
                  <Upload className="h-4 w-4" />
                  <span>Choose file</span>
                  <input
                    type="file"
                    accept={accept}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    onChange={(e) => onSelect(e.target.files?.[0] || null)}
                  />
                </label>
                {file && (
                  <p className="mt-3 text-sm text-slate-700">
                    Selected: <span className="font-medium">{file.name}</span>
                  </p>
                )}
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <p className="text-sm font-medium">Output Preference(with anomalies on side)</p>
                  <Select value={mode} onValueChange={(v) => setMode(v as any)}>
                    <SelectTrigger className="mt-2">
                      <SelectValue placeholder="Select mode" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="highlighted">Highlighted image</SelectItem>
                      <SelectItem value="normal">Normal image</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <p className="text-sm font-medium">Keep anatomical overlay</p>
                  <div className="mt-2 flex items-center gap-3 text-sm text-slate-600">
                    <Switch checked={true} disabled />
                    <span>Segmentation outline (U-Net)</span>
                  </div>
                </div>
                <div className="flex items-end">
                  <Button disabled={!file || processing} onClick={onUpload} className="w-full">
                    {processing ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Processing
                      </>
                    ) : (
                      <>Send to Server</>
                    )}
                  </Button>
                </div>
              </div>

              {processing && (
                <div className="mt-4">
                  <Progress value={progress} className="h-2" />
                  <p className="mt-2 text-xs text-slate-500">Converting → Classifying (CNN) → Segmenting (U-Net) → Rendering…</p>
                </div>
              )}

              {error && (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4" />
                  <span>{error}</span>
                </div>
              )}

              <div className="mt-6">
                <h3 className="text-sm font-semibold text-slate-700 mb-2">Result Preview</h3>
                <div className="relative overflow-auto rounded-2xl border border-slate-200 bg-white p-4">
                  {!result && (
                    <div className="flex h-64 items-center justify-center text-slate-400">
                      <Info className="mr-2 h-5 w-5" /> Upload an image to see results
                    </div>
                  )}

                  {result && (
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                      <div className="col-span-2">
                        {/* If server returns a highlighted image, we draw it AND still render boxes */}
                        <canvas ref={canvasRef} className="w-full rounded-xl border border-slate-200" />
                      </div>
                      <aside className="space-y-2">
                        <h4 className="text-sm font-medium text-slate-700">Detected Anomalies</h4>
                        <ul className="space-y-2">
                          {result.anomalies?.length ? (
                            result.anomalies.map((a) => (
                              <li key={a.id} className="rounded-xl border border-slate-200 p-3">
                                <div className="flex items-center justify-between">
                                  <span className="text-sm font-semibold" style={{ color: colorForType(a.type) }}>{a.type}</span>
                                  <span className="text-xs text-slate-500">{Math.round(a.confidence * 100)}%</span>
                                </div>
                                <p className="mt-1 text-xs text-slate-600">x:{Math.round(a.coords.x)}, y:{Math.round(a.coords.y)}, w:{Math.round(a.coords.w)}, h:{Math.round(a.coords.h)}</p>
                              </li>
                            ))
                          ) : (
                            <li className="text-sm text-slate-500">No anomalies detected.</li>
                          )}
                        </ul>
                        {result && (
                          <div className="mt-3 flex items-center gap-2 text-xs text-emerald-700">
                            <CheckCircle2 className="h-4 w-4" />
                            <span>Side panel lists anomalies even when highlighted image is selected.</span>
                          </div>
                        )}
                      </aside>
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="shadow-sm">
            <CardContent className="p-6">
              <h3 className="text-lg font-semibold">How it works</h3>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
                <li>Upload JPEG/PNG or DICOM</li>
                <li>Server converts to DICOM (if needed), extracts tensors</li>
                <li>CNN classifies anomalies; U-Net segments regions</li>
                <li>Overlay rendered (server or client), returned to dashboard</li>
                <li>Choose Highlighted vs Normal; anomalies always summarized</li>
              </ol>
              <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                <p className="font-medium">Endpoint:</p>
                <code className="block whitespace-pre-wrap break-words">POST /api/process → multipart/form-data</code>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}

// ------------------------------
// Types & helpers
// ------------------------------

type ProcessResult = {
  highlightedUrl?: string;
  normalUrl?: string;
  anomalies: Array<{
    id: string;
    type: string; // e.g., "nodule", "misalignment", "artifact", "organ-shift"
    confidence: number; // 0..1
    coords: { x: number; y: number; w: number; h: number };
  }>;
  imageSize: { width: number; height: number };
};

function colorForType(t: string) {
  switch (t) {
    case "nodule":
      return "#e11d48"; // rose-600
    case "misalignment":
      return "#2563eb"; // blue-600
    case "artifact":
      return "#7c3aed"; // violet-600
    case "organ-shift":
      return "#059669"; // emerald-600
    default:
      return "#111827"; // gray-900
  }
}

function hexToRGBA(hex: string, alpha: number) {
  const c = hex.replace("#", "");
  const bigint = parseInt(c, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// ------------------------------
// Mock + Real API
// ------------------------------

async function callServer(file: File, mode: "highlighted" | "normal", onProgress: (v: number) => void): Promise<ProcessResult> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("mode", mode);

  const res = await fetch("/api/process", {
    method: "POST",
    body: fd,
  });
  if (!res.ok) throw new Error(`Server error ${res.status}`);
  // Optional: track upload progress with XHR in a real integration
  onProgress(60);
  const data = (await res.json()) as ProcessResult;
  onProgress(90);
  return data;
}

async function mockProcess(file: File, mode: "highlighted" | "normal", onProgress: (v: number) => void): Promise<ProcessResult> {
  // Simulate work
  await sleep(400); onProgress(35);
  await sleep(400); onProgress(55);
  await sleep(400); onProgress(75);

  // Produce a demo image URL (if image file use it; if DICOM, use placeholder)
  let demoUrl: string;
  if (file.type.startsWith("image/")) {
    demoUrl = URL.createObjectURL(file);
  } else {
    // Placeholder gradient PNG (data URL)
    demoUrl = PLACEHOLDER_IMG;
  }

  // Fabricate a couple of anomalies
  const width = 768; const height = 512;
  const anomalies: ProcessResult["anomalies"] = [
    { id: cryptoRand(), type: "nodule", confidence: 0.92, coords: { x: 180, y: 140, w: 90, h: 90 } },
    { id: cryptoRand(), type: "organ-shift", confidence: 0.81, coords: { x: 420, y: 220, w: 120, h: 80 } },
    { id: cryptoRand(), type: "misalignment", confidence: 0.73, coords: { x: 300, y: 310, w: 160, h: 50 } },
  ];

  // In a real flow: if mode === "highlighted" server would return an already overlaid PNG
  // For mock, just return the base URL and we draw overlays on canvas
  const resp: ProcessResult = {
    highlightedUrl: mode === "highlighted" ? demoUrl : undefined,
    normalUrl: mode === "normal" ? demoUrl : undefined,
    anomalies,
    imageSize: { width, height },
  };

  await sleep(300); onProgress(95);
  return resp;
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

function cryptoRand() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2);
}

// ------------------------------
// Header Component
// ------------------------------
function Header() {
  return (
    <div className="flex flex-col items-start justify-between gap-3 md:flex-row md:items-center">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">ANOM-Assist</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Real-time anomaly & anatomy detection for image-guided procedures. 
        </p>
      </div>
        {/* <div className="flex items-center gap-2">
          <a
            href="#"
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Docs
          </a>
          <a
            href="#"
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm text-white shadow-sm hover:bg-black"
          >
            Get API Key
          </a>
        </div> */}
    </div>
  );
}

// Base64 placeholder image (simple gradient) for DICOM demo
const PLACEHOLDER_IMG =
  "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0nNzY4JyBoZWlnaHQ9JzUxMicgeG1sbnM9J2h0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnJz48bGluZWFyR3JhZGllbnQgaWQ9J2cnIHgxPScwJyB5MT0nMCcgeDI9Jzc2OCcgeTI9JzUxMicgZ3JhZGllbnRVbml0cz0ndXNlclNwYWNlT25Vc2UnPjxzdG9wIG9mZnNldD0nMCcgc3RvcC1jb2xvcj0nI2U5ZWVmNScvPjxzdG9wIG9mZnNldD0nMScgc3RvcC1jb2xvcj0nI2ZmZicvPjwvbGluZWFyR3JhZGllbnQ+PHJlY3Qgd2lkdGg9Jzc2OCcgaGVpZ2h0PSc1MTInIGZpbGw9J3VybCgjZyknIC8+PHRleHQgeD0nMzAnIHk9JzQ4MCcgc3R5bGU9J2ZpbGw6I2FhYTs7Zm9udC1zaXplOjI0cHg7Zm9udC1mYW1pbHk6IHN5c3RlbS11aTsnPkRlbW8gRElDT00gUGxhY2Vob2xkZXI8L3RleHQ+PC9zdmc+";
