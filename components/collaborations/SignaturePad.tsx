"use client";

import React, { useEffect, useRef, useState } from "react";
import { Eraser, Loader2, PenTool, ShieldCheck, Type } from "lucide-react";
import type { SignatureMode } from "@/lib/collaborations/types";

interface SignaturePadProps {
  defaultLegalName: string;
  agreementVersion: number;
  submitting: boolean;
  error: string | null;
  onSign: (payload: {
    signature_mode: SignatureMode;
    signature_data: string;
    consent_accepted: boolean;
  }) => Promise<void>;
}

export function SignaturePad({
  defaultLegalName,
  agreementVersion,
  submitting,
  error,
  onSign,
}: SignaturePadProps) {
  const [mode, setMode] = useState<SignatureMode>("drawn");
  const [typedName, setTypedName] = useState(defaultLegalName);
  const [hasStroke, setHasStroke] = useState(false);
  const [consent, setConsent] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const initCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#111018";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  };

  useEffect(() => {
    if (mode === "drawn") {
      initCanvas();
    }
  }, [mode]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setHasStroke(true);
    setLocalError(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const clearCanvas = () => {
    initCanvas();
    setHasStroke(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!consent) {
      setLocalError("Please check the legal consent box to sign.");
      return;
    }

    let signatureData = "";
    if (mode === "drawn") {
      if (!hasStroke || !canvasRef.current) {
        setLocalError("Please draw your signature above before submitting.");
        return;
      }
      signatureData = canvasRef.current.toDataURL("image/png");
    } else {
      const clean = typedName.trim();
      if (clean.length < 2) {
        setLocalError("Please type your full legal name.");
        return;
      }
      signatureData = clean;
    }

    await onSign({
      signature_mode: mode,
      signature_data: signatureData,
      consent_accepted: true,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Mode Switcher */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex p-1 rounded-full bg-black/50 border border-white/10">
          <button
            type="button"
            onClick={() => {
              setMode("drawn");
              setHasStroke(false);
              setLocalError(null);
            }}
            className={`px-3.5 py-1.5 rounded-full text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              mode === "drawn"
                ? "bg-purple-600 text-white font-bold"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Draw</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("typed");
              setLocalError(null);
            }}
            className={`px-3.5 py-1.5 rounded-full text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              mode === "typed"
                ? "bg-purple-600 text-white font-bold"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            <span>Type</span>
          </button>
        </div>

        {mode === "drawn" && (
          <button
            type="button"
            onClick={clearCanvas}
            className="px-3 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] font-mono text-zinc-300 inline-flex items-center gap-1 cursor-pointer"
          >
            <Eraser className="w-3 h-3" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Signature Capture Surface */}
      {mode === "drawn" ? (
        <div className="rounded-2xl overflow-hidden border-2 border-purple-400/40 bg-white relative">
          <canvas
            ref={canvasRef}
            width={520}
            height={160}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="w-full h-36 sm:h-40 block touch-none cursor-crosshair"
          />
          {!hasStroke && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-mono text-zinc-400">
              Sign here with your finger or mouse
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <input
            type="text"
            required
            value={typedName}
            onChange={(e) => setTypedName(e.target.value)}
            placeholder="Type your full legal name"
            className="w-full min-h-[46px] rounded-xl bg-black/60 border border-white/15 focus:border-purple-400 px-3.5 py-2.5 text-base sm:text-sm text-white focus:outline-none"
          />
          <div className="rounded-2xl bg-white text-[#111018] px-5 py-5 text-center border border-white/20">
            <div className="text-2xl sm:text-3xl italic font-serif tracking-wide truncate">
              {typedName.trim() || "Your Signature Preview"}
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Explicit Legal Consent Checkbox */}
      <label className="flex items-start gap-3 p-3.5 rounded-xl bg-black/45 border border-white/10 cursor-pointer">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => {
            setConsent(e.target.checked);
            setLocalError(null);
          }}
          className="mt-1 accent-emerald-400 shrink-0 w-4 h-4"
        />
        <span className="text-xs text-zinc-300 leading-relaxed">
          I have reviewed the locked terms, ownership splits, and party information for{" "}
          <strong className="text-white">Agreement v{agreementVersion}</strong> and agree that my
          electronic signature is legally binding and equivalent to a handwritten signature.
        </span>
      </label>

      {(localError || error) && (
        <div className="rounded-xl bg-red-950/50 border border-red-500/35 px-3.5 py-2.5 text-xs font-mono text-red-200">
          {localError || error}
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-black text-xs font-mono font-extrabold uppercase tracking-[0.14em] shadow-[0_0_24px_rgba(16,185,129,0.35)] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
      >
        {submitting ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <ShieldCheck className="w-4 h-4" />
        )}
        <span>Sign Agreement v{agreementVersion}</span>
      </button>
    </form>
  );
}
