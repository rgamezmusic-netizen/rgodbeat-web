import Image from "next/image";
import React, { useRef, useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  X,
  Upload,
  Music,
  Sparkles,
  Check,
  Trash2,
  Database,
  Play,
  Square,
  HardDrive,
  AlertCircle,
  Heart,
  Flame,
  Loader2,
} from 'lucide-react';
import { BeatAnalysisResult, BeatData, BeatSummary } from '@/lib/studio/types/audio';
import { extractWaveformPeaks, WAVEFORM_SAMPLE_COUNT } from '@/lib/studio/audio/wavEncoder';
import { analyzeBeatAudio, parseKeyAndGetRelative } from '@/lib/studio/audio/beatAnalyzer';
import { MAX_SAVED_BEATS, loadSavedBeat } from '@/lib/studio/audio/beatStorage';

function releasePreview(source: AudioBufferSourceNode | null, gain: GainNode | null) {
  if (source) {
    try { source.stop(); } catch { /* Already ended. */ }
    source.disconnect();
    source.buffer = null;
  }
  gain?.disconnect();
}

function releaseHtmlPreview(audio: HTMLAudioElement | null) {
  if (!audio) return;
  audio.onended = null;
  audio.onerror = null;
  try { audio.pause(); } catch { /* Ignore pause errors. */ }
  audio.removeAttribute('src');
  try { audio.load(); } catch { /* Ignore media reset errors. */ }
}

interface LoadBeatModalProps {
  currentBeat: BeatData | null;
  savedCustomBeats: BeatSummary[];
  onSelectBeat: (beat: BeatData) => void;
  onUploadBeat: (beat: BeatData, detectedAnalysis?: BeatAnalysisResult, rawBuffer?: ArrayBuffer) => void;
  onDeleteSavedBeat?: (beatId: string) => void;
  onClose: () => void;
  audioCtx: AudioContext | null;
}

interface RankingBeat {
  id: string;
  title: string;
  bpm?: number;
  key?: string;
  genre?: string;
  currentRank?: number;
  favorites?: number;
  previewUrl?: string | null;
  coverUrl?: string | null;
}

const IS_BEAT_CREATOR_ENABLED =
  process.env.NEXT_PUBLIC_BEAT_CREATOR_ENABLED === 'true';

export const LoadBeatModal: React.FC<LoadBeatModalProps> = ({
  currentBeat,
  savedCustomBeats,
  onSelectBeat,
  onUploadBeat,
  onDeleteSavedBeat,
  onClose,
  audioCtx,
}) => {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<'ranking' | 'generate' | 'upload' | 'slots'>('ranking');
  const [aiPrompt, setAiPrompt] = useState('');
  const [isGeneratingBeat, setIsGeneratingBeat] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [rankingBeats, setRankingBeats] = useState<RankingBeat[]>([]);
  const [isLoadingRanking, setIsLoadingRanking] = useState(false);
  const [votedBeatIds, setVotedBeatIds] = useState<Record<string, boolean>>({});
  const [votingBeatId, setVotingBeatId] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [customBpm, setCustomBpm] = useState(130);
  const [customKey, setCustomKey] = useState('A minor');
  const [isDragging, setIsDragging] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [lastAnalysis, setLastAnalysis] = useState<BeatAnalysisResult | null>(null);

  // In-modal audio preview player
  const [previewingBeatId, setPreviewingBeatId] = useState<string | null>(null);
  const previewSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const previewGainRef = useRef<GainNode | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewRequestRef = useRef(0);
  const selectionRequestRef = useRef(0);
  const mountedRef = useRef(true);
  const [loadingBeatId, setLoadingBeatId] = useState<string | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      releasePreview(previewSourceRef.current, previewGainRef.current);
      releaseHtmlPreview(previewAudioRef.current);
      previewSourceRef.current = null;
      previewGainRef.current = null;
      previewAudioRef.current = null;
    };
  }, []);

  // Load Top 23 Ranking Beats from server
  useEffect(() => {
    async function fetchRankingBeats() {
      try {
        setIsLoadingRanking(true);
        const res = await fetch('/api/beats/ranking');
        if (res.ok) {
          const data = await res.json();
          setRankingBeats(data.beats || []);
          if (Array.isArray(data.userVotedBeatIds)) {
            const map: Record<string, boolean> = {};
            data.userVotedBeatIds.forEach((id: string) => {
              map[id] = true;
            });
            setVotedBeatIds(map);
          }
        }
      } catch (err) {
        console.error('Error fetching ranking beats:', err);
      } finally {
        setIsLoadingRanking(false);
      }
    }
    fetchRankingBeats();
  }, []);

  const handleVoteBeat = async (beatId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      setVotingBeatId(beatId);
      const res = await fetch(`/api/beats/${beatId}/vote`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        setVotedBeatIds((prev) => ({ ...prev, [beatId]: true }));
        setRankingBeats((prev) =>
          prev.map((b) => (b.id === beatId ? { ...b, favorites: data.weeklyVotes ?? (b.favorites || 0) + 1 } : b))
        );
        setStatusMsg(data.message || "¡Voto registrado en el ranking de esta semana!");
      } else if (data.requireLogin) {
        router.push('/login?redirect=/studio');
      } else {
        setStatusMsg(data.message || data.error);
      }
    } catch (err) {
      console.error(err);
      setStatusMsg("Error al emitir el voto.");
    } finally {
      setVotingBeatId(null);
    }
  };

  const handleLoadRankingBeat = async (beat: RankingBeat) => {
    if (!audioCtx) {
      setStatusMsg("El motor de audio no está listo.");
      return;
    }
    if (!beat.previewUrl) {
      setStatusMsg("Este beat no tiene audio disponible.");
      return;
    }

    const request = ++selectionRequestRef.current;
    stopPreview();
    const resumed = audioCtx.state === 'suspended' ? audioCtx.resume().catch(() => {}) : Promise.resolve();
    try {
      setIsProcessing(true);
      setStatusMsg(`Descargando y preparando audio de "${beat.title}"...`);
      const [res] = await Promise.all([fetch(beat.previewUrl), resumed]);
      if (!res.ok) throw new Error('No se pudo descargar el beat.');
      const arrayBuffer = await res.arrayBuffer();
      const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      if (!mountedRef.current || request !== selectionRequestRef.current) return;
      const waveform = extractWaveformPeaks(decodedBuffer, WAVEFORM_SAMPLE_COUNT);

      const newBeat: BeatData = {
        id: `catalog-${beat.id}`,
        catalogBeatId: beat.id,
        title: beat.title,
        producer: 'RGODBEAT',
        bpm: beat.bpm || 140,
        key: beat.key || 'C minor',
        scale: beat.key?.includes('m') ? 'Menor' : 'Mayor',
        duration: decodedBuffer.duration,
        buffer: decodedBuffer,
        artworkGradient: 'linear-gradient(135deg, #1d102e 0%, #121018 50%, #09080d 100%)',
        coverUrl: beat.coverUrl || undefined,
        waveformSample: waveform,
      };

      stopPreview();
      await onSelectBeat(newBeat);
      if (mountedRef.current && request === selectionRequestRef.current) onClose();
    } catch (err) {
      console.error(err);
      if (mountedRef.current && request === selectionRequestRef.current) setStatusMsg("Error al cargar el beat del catálogo.");
    } finally {
      if (mountedRef.current && request === selectionRequestRef.current) setIsProcessing(false);
    }
  };

  const stopPreview = () => {
    ++previewRequestRef.current;
    const source = previewSourceRef.current;
    const gain = previewGainRef.current;
    const audio = previewAudioRef.current;
    previewSourceRef.current = null;
    previewGainRef.current = null;
    previewAudioRef.current = null;
    releasePreview(source, gain);
    releaseHtmlPreview(audio);
    setPreviewingBeatId(null);
    setLoadingBeatId(null);
  };

  const handleToggleRankingPreview = async (beat: RankingBeat, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const previewKey = `ranking-${beat.id}`;
    if (previewingBeatId === previewKey || loadingBeatId === previewKey) {
      stopPreview();
      return;
    }
    if (!beat.previewUrl) {
      setStatusMsg('Este beat no tiene audio disponible.');
      return;
    }
    stopPreview();
    const request = ++previewRequestRef.current;
    setLoadingBeatId(previewKey);
    try {
      const audio = new Audio();
      audio.preload = 'none';
      audio.volume = 0.85;
      audio.src = beat.previewUrl;
      audio.onended = () => {
        if (previewAudioRef.current !== audio) return;
        previewAudioRef.current = null;
        releaseHtmlPreview(audio);
        if (mountedRef.current) setPreviewingBeatId(null);
      };
      audio.onerror = () => {
        if (previewAudioRef.current !== audio) return;
        stopPreview();
        if (mountedRef.current) setStatusMsg('No se pudo escuchar el beat.');
      };
      previewAudioRef.current = audio;
      await audio.play();
      if (!mountedRef.current || request !== previewRequestRef.current) {
        releaseHtmlPreview(audio);
        return;
      }
      setLoadingBeatId(null);
      setPreviewingBeatId(previewKey);
    } catch {
      if (mountedRef.current && request === previewRequestRef.current) {
        stopPreview();
        setStatusMsg('No se pudo escuchar el beat.');
      }
    }
  };

  const resolveSavedBeat = (beat: BeatSummary) =>
    currentBeat?.id === beat.id ? Promise.resolve(currentBeat) : loadSavedBeat(audioCtx!, beat.id);

  const handleUseSavedBeat = async (beat: BeatSummary) => {
    if (!audioCtx) return;
    const request = ++selectionRequestRef.current;
    stopPreview();
    setIsProcessing(true);
    setStatusMsg('Abriendo beat…');
    try {
      const loaded = await resolveSavedBeat(beat);
      if (!mountedRef.current || request !== selectionRequestRef.current) return;
      if (!loaded) throw new Error('Este beat ya no está en la biblioteca.');
      await onSelectBeat(loaded);
      if (mountedRef.current && request === selectionRequestRef.current) onClose();
    } catch (error) {
      if (mountedRef.current && request === selectionRequestRef.current) setStatusMsg(error instanceof Error ? error.message : 'No se pudo abrir el beat.');
    } finally {
      if (mountedRef.current && request === selectionRequestRef.current) setIsProcessing(false);
    }
  };

  const handleTogglePreview = async (beat: BeatSummary, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!audioCtx) return;
    if (previewingBeatId === beat.id || loadingBeatId === beat.id) { stopPreview(); return; }
    stopPreview();
    const request = ++previewRequestRef.current;
    setLoadingBeatId(beat.id);
    // Resume in the click gesture, before awaiting IndexedDB/decoding on Safari.
    const resumed = audioCtx.state === 'suspended' ? audioCtx.resume() : Promise.resolve();
    try {
      const [loaded] = await Promise.all([resolveSavedBeat(beat), resumed]);
      if (!mountedRef.current || request !== previewRequestRef.current) return;
      if (!loaded) throw new Error('Este beat ya no está en la biblioteca.');
      const source = audioCtx.createBufferSource();
      source.buffer = loaded.buffer;
      const gain = audioCtx.createGain();
      gain.gain.value = 0.85;
      source.connect(gain);
      gain.connect(audioCtx.destination);
      source.onended = () => {
        if (previewSourceRef.current !== source) return;
        previewSourceRef.current = null;
        previewGainRef.current = null;
        releasePreview(source, gain);
        if (mountedRef.current) setPreviewingBeatId(null);
      };
      previewSourceRef.current = source;
      previewGainRef.current = gain;
      source.start(0);
      setLoadingBeatId(null);
      setPreviewingBeatId(beat.id);
    } catch (error) {
      if (mountedRef.current && request === previewRequestRef.current) {
        stopPreview();
        setStatusMsg(error instanceof Error ? error.message : 'No se pudo escuchar el beat.');
      }
    }
  };

  const keys = [
    'C major', 'C minor',
    'C# major', 'C# minor',
    'D major', 'D minor',
    'D# major', 'D# minor',
    'E major', 'E minor',
    'F major', 'F minor',
    'F# major', 'F# minor',
    'G major', 'G minor',
    'G# major', 'G# minor',
    'A major', 'A minor',
    'A# major', 'A# minor',
    'B major', 'B minor',
  ];

  const formatDuration = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${mins}:${s.toString().padStart(2, '0')}`;
  };

  const isStorageFull = savedCustomBeats.length >= MAX_SAVED_BEATS;

  const handleFile = async (file: File) => {
    if (isStorageFull) {
      setStatusMsg(`Capacidad máxima de ${MAX_SAVED_BEATS} beats alcanzada. Elimina uno antes de agregar.`);
      return;
    }

    const request = ++selectionRequestRef.current;
    stopPreview();
    try {
      setIsProcessing(true);
      setStatusMsg(`Preparando decodificación de "${file.name}"...`);

      // Ensure valid running AudioContext even on fresh load before user play gesture
      let ctx = audioCtx;
      if (!ctx) {
        const AudioCtxClass =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx = new AudioCtxClass();
      }
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // ignore
        }
      }

      setStatusMsg(`Decodificando archivo de audio "${file.name}"...`);

      const arrayBuffer = await file.arrayBuffer();
      // Keep a clone for IndexedDB persistence before decodeAudioData detaches it
      const arrayBufferForStorage = arrayBuffer.slice(0);

      let decodedBuffer: AudioBuffer;
      try {
        decodedBuffer = await ctx.decodeAudioData(arrayBuffer);
      } catch {
        // Fallback for older Safari callback syntax
        decodedBuffer = await new Promise((resolve, reject) => {
          ctx!.decodeAudioData(arrayBufferForStorage.slice(0), resolve, reject);
        });
      }

      setStatusMsg('Analizando BPM y escala musical del beat con IA/DSP...');

      // Run real beat analyzer (BPM and Key Detection)
      let analysisResult: BeatAnalysisResult | null = null;
      try {
        analysisResult = await analyzeBeatAudio(decodedBuffer);
        setLastAnalysis(analysisResult);
        setCustomBpm(analysisResult.bpm);
        setCustomKey(`${analysisResult.rootKey} ${analysisResult.scaleMode}`);
      } catch (analErr) {
        console.warn('Auto analysis warning:', analErr);
      }

      if (!mountedRef.current || request !== selectionRequestRef.current) return;
      const waveform = extractWaveformPeaks(decodedBuffer, WAVEFORM_SAMPLE_COUNT);
      const cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');

      const detectedKeyStr = analysisResult
        ? `${analysisResult.rootKey}${analysisResult.scaleMode === 'minor' ? 'm' : ''}`
        : customKey;
      const detectedBpmVal = analysisResult ? analysisResult.bpm : customBpm;

      const newBeat: BeatData = {
        id: `upload-${crypto.randomUUID()}`,
        title: cleanTitle,
        producer: 'Mi Beat (Físico)',
        bpm: detectedBpmVal,
        key: detectedKeyStr,
        scale: analysisResult ? (analysisResult.scaleMode === 'minor' ? 'Menor Natural' : 'Mayor') : 'Menor',
        duration: decodedBuffer.duration,
        buffer: decodedBuffer,
        artworkGradient: 'linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4338ca 100%)',
        waveformSample: waveform,
        isCustomUpload: true,
        detectedBpm: detectedBpmVal,
        detectedKey: detectedKeyStr,
        detectedConfidence: analysisResult?.confidence,
        relativeKey: analysisResult?.relativeKey,
        relativeTonalityName: analysisResult?.relativeTonalityName,
        isLocked: true,
      };

      await onUploadBeat(newBeat, analysisResult || undefined, arrayBufferForStorage);
      if (!mountedRef.current || request !== selectionRequestRef.current) return;

      setStatusMsg(
        analysisResult
          ? `¡Cargado en Slot #${savedCustomBeats.length + 1}! (${analysisResult.bpm} BPM • ${analysisResult.tonalityName} • Relativa: ${analysisResult.relativeTonalityName})`
          : `¡Cargado en Slot #${savedCustomBeats.length + 1}!`
      );

      setTimeout(() => {
        if (!mountedRef.current || request !== selectionRequestRef.current) return;
        setIsProcessing(false);
        setActiveTab('slots');
        onClose();
      }, 850);
    } catch (err) {
      console.error('File load error:', err);
      setStatusMsg('No se pudo decodificar el archivo. Asegúrate de que sea WAV, MP3, M4A o FLAC.');
      setIsProcessing(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  // Generate 23 slots
  const slots = Array.from({ length: MAX_SAVED_BEATS }, (_, index) => {
    const beat = savedCustomBeats[index] || null;
    return {
      slotNumber: index + 1,
      beat,
    };
  });

  return (
    <div role="dialog" aria-modal="true" aria-label="Biblioteca de beats" className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-xl bg-gradient-to-b from-[#16141c] to-[#0c0b0f] border border-zinc-800 rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col shadow-2xl text-white overflow-hidden">
        {/* Header with Slot Badge */}
        <div className="p-4 sm:p-5 pb-3 border-b border-zinc-800 bg-[#14141a]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#a855f7]/10 border border-[#a855f7]/30 flex items-center justify-center">
                <HardDrive className="w-5 h-5 text-[#c084fc]" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold font-display uppercase tracking-wide flex items-center gap-2">
                  <span>ESPACIO FÍSICO DE BEATS</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#a855f7]/15 text-[#c084fc] border border-[#a855f7]/30">
                    23 SLOTS
                  </span>
                </h3>
                <p className="text-[11px] font-mono text-zinc-400">
                  {savedCustomBeats.length} / {MAX_SAVED_BEATS} ocupados
                </p>
              </div>
            </div>
            <button
              aria-label="Cerrar biblioteca de beats"
              onClick={() => {
                ++selectionRequestRef.current;
                stopPreview();
                onClose();
              }}
              className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 23 Slots Capacity Progress Meter */}
          <div className="mt-3">
            <div className="flex items-center justify-between text-[10px] font-mono mb-1">
              <span className="text-zinc-400 flex items-center gap-1">
                <Database className="w-3 h-3 text-[#c084fc]" />
                <span>Slots</span>
              </span>
              <span className={`font-bold ${isStorageFull ? 'text-rose-400' : 'text-[#c084fc]'}`}>
                {savedCustomBeats.length} / {MAX_SAVED_BEATS}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden flex">
              <div
                className={`h-full transition-all duration-300 ${
                  isStorageFull ? 'bg-rose-500' : 'bg-gradient-to-r from-amber-500 to-amber-300'
                }`}
                style={{ width: `${(savedCustomBeats.length / MAX_SAVED_BEATS) * 100}%` }}
              />
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="grid grid-cols-4 gap-1.5 mt-3 pt-2 border-t border-zinc-800/80">
            <button
              onClick={() => { stopPreview(); setActiveTab('ranking'); }}
              className={`py-1.5 px-1.5 rounded-lg text-[11px] font-mono font-bold transition-all flex items-center justify-center gap-1 ${
                activeTab === 'ranking'
                  ? 'bg-[#a855f7] text-white shadow-md'
                  : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
              }`}
            >
              <Flame className="w-3.5 h-3.5 shrink-0 text-[#c084fc]" />
              <span className="truncate">Top 23</span>
            </button>
            <button
              onClick={() => { stopPreview(); setActiveTab('generate'); }}
              className={`py-1.5 px-1.5 rounded-lg text-[11px] font-mono font-bold transition-all flex items-center justify-center gap-1 relative ${
                activeTab === 'generate'
                  ? 'bg-gradient-to-r from-[#a855f7] to-[#7c3aed] text-white shadow-md'
                  : 'bg-zinc-900 text-[#c084fc] hover:text-white border border-[#a855f7]/35'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Crear IA</span>
            </button>
            <button
              onClick={() => { stopPreview(); setActiveTab('upload'); }}
              className={`py-1.5 px-1.5 rounded-lg text-[11px] font-mono font-bold transition-all flex items-center justify-center gap-1 ${
                activeTab === 'upload'
                  ? 'bg-[#a855f7] text-white shadow-md'
                  : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
              }`}
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Subir</span>
            </button>
            <button
              onClick={() => { stopPreview(); setActiveTab('slots'); }}
              className={`py-1.5 px-1.5 rounded-lg text-[11px] font-mono font-bold transition-all flex items-center justify-center gap-1 ${
                activeTab === 'slots'
                  ? 'bg-[#a855f7] text-white shadow-md'
                  : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Slots ({savedCustomBeats.length})</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body Content */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          {/* TAB 1: AI BEAT CREATOR (COMING SOON / READY FOR LYRIA API BILLING) */}
          {activeTab === 'generate' && (
            <div className="space-y-4">
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-b from-[#16141c] to-[#0c0b0f] border border-[#a855f7]/40 shadow-xl space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#c084fc]" />
                      <h3 className="text-sm font-bold font-display uppercase tracking-wide text-white">
                        Creador de Beats IA
                      </h3>
                    </div>
                    <p className="text-[11px] text-white/70 mt-1 leading-relaxed">
                      Escribe el género, vibra o BPM que imaginas y genera un beat instrumental listo para grabar tus voces encima.
                    </p>
                  </div>
                  {!IS_BEAT_CREATOR_ENABLED && (
                    <span className="px-2.5 py-1 rounded-full bg-[#fbbf24]/15 border border-[#fbbf24]/50 text-[#fbbf24] text-[10px] font-mono font-extrabold tracking-wider uppercase shrink-0">
                      COMING SOON
                    </span>
                  )}
                </div>

                {/* Quick Style Prompt Chips */}
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Trap oscuro 138 BPM piano melancólico',
                    'Reggaetón nocturno 94 BPM estilo Feid',
                    'Drill pesado 142 BPM 808 deslizante',
                    'R&B suave 108 BPM guitarra cálida',
                  ].map((idea) => (
                    <button
                      key={idea}
                      type="button"
                      disabled={!IS_BEAT_CREATOR_ENABLED || isGeneratingBeat}
                      onClick={() => setAiPrompt(idea)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-900/90 hover:bg-[#a855f7]/20 border border-zinc-800 hover:border-[#a855f7]/40 text-[10px] font-mono text-zinc-300 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {idea}
                    </button>
                  ))}
                </div>

                {/* Prompt Input */}
                <div className="space-y-2">
                  <textarea
                    rows={3}
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    disabled={!IS_BEAT_CREATOR_ENABLED || isGeneratingBeat}
                    placeholder="Ej: Beat de trap latino oscuro a 136 BPM, piano atmosférico, 808 profundo y espacio limpio para voces..."
                    className="w-full rounded-xl bg-black/60 border border-[#a855f7]/30 px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#a855f7] disabled:opacity-60 disabled:cursor-not-allowed resize-none"
                  />

                  {aiError && (
                    <div className="p-2.5 rounded-lg bg-red-950/50 border border-red-500/40 text-[11px] font-mono text-red-200 flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-400" />
                      <span>{aiError}</span>
                    </div>
                  )}

                  {IS_BEAT_CREATOR_ENABLED ? (
                    <button
                      type="button"
                      disabled={isGeneratingBeat || aiPrompt.trim().length < 3}
                      onClick={async () => {
                        setAiError(null);
                        setIsGeneratingBeat(true);
                        try {
                          const res = await fetch('/api/studio/beats/generate', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ prompt: aiPrompt.trim(), mode: 'clip' }),
                          });
                          const data = await res.json();
                          if (!res.ok || !data?.audioBase64) {
                            throw new Error(data?.error || 'No se pudo generar el beat.');
                          }
                          const binary = atob(data.audioBase64);
                          const bytes = new Uint8Array(binary.length);
                          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                          const arrayBuf = bytes.buffer;
                          const ctx =
                            audioCtx ||
                            new (window.AudioContext ||
                              (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
                          const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
                          const analyzed = await analyzeBeatAudio(decoded).catch(() => null);
                          const finalBpm = analyzed?.bpm || data.bpm || 130;
                          const finalKey = analyzed?.key || data.key || 'A minor';
                          const keyInfo = parseKeyAndGetRelative(finalKey);
                          const generatedBeat: BeatData = {
                            id: `ai-beat-${Date.now()}`,
                            title: data.title || 'Beat IA',
                            producer: 'RGodBeat AI',
                            bpm: finalBpm,
                            key: finalKey,
                            scale: keyInfo.scaleMode,
                            duration: decoded.duration,
                            artworkGradient: 'from-purple-900 via-zinc-950 to-amber-900/40',
                            waveformSample: extractWaveformPeaks(decoded, WAVEFORM_SAMPLE_COUNT),
                            isCustomUpload: true,
                            buffer: decoded,
                          };
                          onUploadBeat(generatedBeat, analyzed || undefined, arrayBuf);
                          onClose();
                        } catch (err) {
                          setAiError(
                            err instanceof Error ? err.message : 'Error generando el beat.'
                          );
                        } finally {
                          setIsGeneratingBeat(false);
                        }
                      }}
                      className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white font-mono text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg disabled:opacity-45 cursor-pointer transition-all"
                    >
                      {isGeneratingBeat ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Generando beat con IA...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4" />
                          <span>Generar Beat y Cargar al Studio</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <div className="p-3 rounded-xl bg-[#a855f7]/10 border border-[#a855f7]/30 text-center space-y-1">
                      <p className="text-xs font-mono font-bold text-[#c084fc] uppercase tracking-wider">
                        Creador de Beats IA · Coming Soon
                      </p>
                      <p className="text-[11px] text-white/70">
                        Muy pronto podrás crear instrumentales personalizados con IA directo desde aquí y grabar tus voces al instante.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 0: TOP 23 CATALOG & WEEKLY VOTES */}
          {activeTab === 'ranking' && (
            <div className="space-y-3">
              {statusMsg && <p role="status" className="text-xs font-mono text-[#c084fc] bg-[#16141c]/90 p-2 rounded-lg border border-[#a855f7]/30">{statusMsg}</p>}
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold font-mono text-zinc-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-[#c084fc] animate-pulse" />
                  TOP 23 SEMANAL
                </h3>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#a855f7]/10 text-[#c084fc] border border-[#a855f7]/30 shrink-0">
                  {rankingBeats.length} Beats
                </span>
              </div>

              {isLoadingRanking ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-zinc-400 font-mono text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-[#c084fc]" />
                  <span>Sincronizando beats del ranking...</span>
                </div>
              ) : rankingBeats.length === 0 ? (
                <div className="py-10 text-center text-zinc-500 font-mono text-xs">
                  No hay beats disponibles en el ranking en este momento.
                </div>
              ) : (
                <div className="space-y-2">
                  {rankingBeats.map((beat) => {
                    const isSelected = currentBeat?.id === `catalog-${beat.id}`;
                    const hasVoted = Boolean(votedBeatIds[beat.id]);
                    const isVoting = votingBeatId === beat.id;
                    const previewKey = `ranking-${beat.id}`;
                    const isPreviewing = previewingBeatId === previewKey;
                    const isLoadingPreview = loadingBeatId === previewKey;

                    return (
                      <div
                        key={beat.id}
                        className={`w-full flex items-center justify-between p-3 rounded-xl border transition-all ${
                          isSelected
                            ? 'bg-[#a855f7]/15 border-[#a855f7]/50 shadow-sm ring-1 ring-[#a855f7]/30'
                            : 'bg-zinc-900/60 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {/* Rank badge */}
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center font-mono font-bold text-xs shrink-0 ${
                              beat.currentRank === 1
                                ? 'bg-gradient-to-br from-amber-400 to-amber-600 text-black shadow-[0_0_12px_rgba(245,158,11,0.5)]'
                                : beat.currentRank === 2
                                ? 'bg-gradient-to-br from-zinc-300 to-zinc-500 text-black'
                                : beat.currentRank === 3
                                ? 'bg-gradient-to-br from-amber-700 to-amber-900 text-purple-200'
                                : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                            }`}
                          >
                            #{beat.currentRank || '-'}
                          </div>

                          {/* Cover artwork */}
                          {beat.coverUrl ? (
                            <Image
                              width={40}
                              height={40}
                              sizes="40px"
                              loading="lazy"
                              src={beat.coverUrl}
                              alt={beat.title}
                              className="w-10 h-10 rounded-lg object-cover border border-zinc-700/60 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center shrink-0">
                              <Music className="w-4 h-4 text-zinc-400" />
                            </div>
                          )}

                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-zinc-100 font-display truncate">
                              {beat.title}
                            </p>
                            <p className="text-xs text-zinc-400 font-mono-numbers flex items-center gap-1.5 flex-wrap">
                              <span className="text-[#c084fc] font-semibold">{beat.bpm} BPM</span>
                              <span>·</span>
                              <span>{beat.key}</span>
                              <span>·</span>
                              <span className="text-zinc-500">{beat.genre}</span>
                            </p>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          {/* Audio Preview Button (Zero-RAM streaming preview before loading to Studio) */}
                          <button
                            type="button"
                            onClick={(e) => void handleToggleRankingPreview(beat, e)}
                            aria-label={isPreviewing ? `Detener prueba de ${beat.title}` : `Escuchar beat ${beat.title}`}
                            title={isPreviewing ? 'Detener prueba' : 'Escuchar beat'}
                            className={`p-1.5 rounded-lg border text-xs font-mono transition-all ${
                              isPreviewing
                                ? 'bg-[#a855f7] text-white border-[#a855f7] animate-pulse'
                                : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border-zinc-700'
                            }`}
                          >
                            {isLoadingPreview ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isPreviewing ? (
                              <Square className="w-3.5 h-3.5 fill-current" />
                            ) : (
                              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                            )}
                          </button>

                          {/* Vote Weekly Button */}
                          <button
                            onClick={(e) => handleVoteBeat(beat.id, e)}
                            disabled={isVoting || hasVoted}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-mono transition-all ${
                              hasVoted
                                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                : 'bg-zinc-800/80 hover:bg-rose-500/10 text-zinc-300 hover:text-rose-400 border-zinc-700 hover:border-rose-500/30 active:scale-95'
                            }`}
                            title={hasVoted ? "Votaste por este beat esta semana" : "Votar por este beat en el ranking"}
                          >
                            <Heart
                              className={`w-3.5 h-3.5 ${
                                hasVoted ? 'fill-rose-500 text-rose-500' : 'text-zinc-400'
                              }`}
                            />
                            <span>{beat.favorites || 0}</span>
                          </button>

                          {/* Use Beat / Load to Timeline Button */}
                          {isSelected ? (
                            <div className="w-6 h-6 rounded-full bg-[#a855f7] text-white flex items-center justify-center shrink-0">
                              <Check className="w-4 h-4 stroke-[3]" />
                            </div>
                          ) : (
                            <button
                              onClick={() => handleLoadRankingBeat(beat)}
                              disabled={isProcessing}
                              className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#a855f7] to-[#7c3aed] hover:from-[#c084fc] hover:to-[#a855f7] text-white font-mono font-bold text-xs transition-all active:scale-95 shadow-sm"
                            >
                              Grabar
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 1: 23 SLOTS RACK VIEW */}
          {activeTab === 'slots' && (
            <div className="space-y-3">
              {statusMsg && <p role="status" className="text-sm text-[#c084fc]">{statusMsg}</p>}
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono text-zinc-300 uppercase tracking-wider">
                  23 SLOTS
                </span>
              </div>

              {/* Status Banner when full */}
              {isStorageFull && (
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#a855f7]/10 border border-[#a855f7]/30 text-[#c084fc] text-xs font-mono">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Has completado los 23 slots. Elimina un beat si deseas liberar un slot.</span>
                </div>
              )}

              {/* Slots List */}
              <div className="space-y-2">
                {slots.map(({ slotNumber, beat }) => {
                  const isSelected = currentBeat?.id === beat?.id;
                  const isPreviewing = previewingBeatId === beat?.id;

                  if (beat) {
                    const keyInfo = parseKeyAndGetRelative(beat.key, beat.scale);
                    return (
                      <div
                        key={beat.id}
                        className={`w-full flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                          isSelected
                            ? 'bg-[#a855f7]/15 border-[#a855f7]/80 shadow-md ring-1 ring-[#a855f7]/30'
                            : 'bg-zinc-900/80 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        {/* Slot Number + Beat Details */}
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span className="text-[10px] font-mono font-black px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-[#c084fc] shrink-0">
                            #{slotNumber.toString().padStart(2, '0')}
                          </span>

                          {/* Mini artwork */}
                          <div
                            className="w-9 h-9 rounded-lg border border-zinc-700 shadow flex items-center justify-center shrink-0 overflow-hidden relative"
                            style={{ background: beat.artworkGradient }}
                          >
                            <Music className="w-4 h-4 text-[#c084fc]" />
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-semibold text-zinc-100 font-display truncate">
                              {beat.title}
                            </p>
                            <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-zinc-400 font-mono mt-0.5">
                              <span className="text-[#c084fc] font-semibold">{beat.bpm} BPM</span>
                              <span>•</span>
                              <span>{keyInfo.keySymbol}</span>
                              <span className="text-zinc-500 font-mono">⇄</span>
                              <span className="text-[#c084fc]/80 bg-[#a855f7]/10 px-1 py-0.2 rounded border border-[#a855f7]/20">
                                Rel. {keyInfo.relativeKey}
                              </span>
                              <span>•</span>
                              <span>{formatDuration(beat.duration)}</span>
                            </div>
                          </div>
                        </div>

                        {/* Actions: Preview, Select, Delete */}
                        <div className="flex items-center gap-1.5 shrink-0 ml-2" onClick={(e) => e.stopPropagation()}>
                          {/* Audio Preview Button */}
                          <button
                            onClick={(e) => handleTogglePreview(beat, e)}
                            className={`p-1.5 rounded-lg border text-xs font-mono transition-all ${
                              isPreviewing
                                ? 'bg-[#a855f7] text-white border-[#a855f7] animate-pulse'
                                : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border-zinc-700'
                            }`}
                            title={isPreviewing ? 'Detener prueba' : 'Escuchar beat'}
                          >
                            {loadingBeatId === beat.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isPreviewing ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
                          </button>

                          {/* Use / Active Badge */}
                          {isSelected ? (
                            <span className="flex items-center gap-1 text-[10px] font-mono font-bold text-[#c084fc] bg-[#a855f7]/15 px-2.5 py-1 rounded-lg border border-[#a855f7]/40 shadow-sm">
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                              <span>EN USO</span>
                            </span>
                          ) : (
                            <button
                              disabled={isProcessing}
                              onClick={() => void handleUseSavedBeat(beat)}
                              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-[#a855f7] hover:text-black text-zinc-200 text-xs font-mono font-semibold transition-all border border-zinc-700 active:scale-95"
                            >
                              Cargar
                            </button>
                          )}

                          {/* Delete from slot */}
                          {onDeleteSavedBeat && (
                            <button
                              disabled={isProcessing}
                              onClick={() => {
                                if (previewingBeatId === beat.id) stopPreview();
                                onDeleteSavedBeat(beat.id);
                              }}
                              className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 transition-colors border border-transparent hover:border-zinc-700"
                              title={`Eliminar beat y liberar el Slot #${slotNumber}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  // Empty Slot
                  return (
                    <div
                      key={`empty-slot-${slotNumber}`}
                      onClick={() => {
                        setActiveTab('upload');
                      }}
                      className="w-full flex items-center justify-between p-2 rounded-xl border border-dashed border-zinc-800 bg-zinc-950/40 hover:bg-zinc-900/60 hover:border-zinc-700 cursor-pointer transition-all group"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-[10px] font-mono font-bold px-2 py-1 rounded bg-zinc-900 text-zinc-500 group-hover:text-[#c084fc] border border-zinc-800/80">
                          #{slotNumber.toString().padStart(2, '0')}
                        </span>
                        <span className="text-xs font-mono text-zinc-500 group-hover:text-zinc-300">
                          Slot Disponible (Vacío)
                        </span>
                      </div>
                      <button className="text-[11px] font-mono text-[#c084fc]/80 group-hover:text-[#c084fc] font-semibold px-2 py-0.5 rounded hover:bg-[#a855f7]/10">
                        + Asignar Beat
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: UPLOAD BEAT */}
          {activeTab === 'upload' && (
            <div className="space-y-4">
              {/* UPLOAD ANY WAV / AUDIO FILE */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isStorageFull) setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => {
                  if (!isStorageFull) fileInputRef.current?.click();
                }}
                className={`cursor-pointer rounded-2xl p-6 text-center border-2 border-dashed transition-all relative overflow-hidden ${
                  isStorageFull
                    ? 'border-zinc-800 bg-zinc-950/60 opacity-60 cursor-not-allowed'
                    : isDragging
                    ? 'border-[#a855f7] bg-[#a855f7]/10'
                    : 'border-zinc-700 bg-zinc-900/60 hover:border-[#a855f7]/60 hover:bg-zinc-900/90'
                }`}
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  disabled={isStorageFull}
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      const file = e.target.files[0];
                      e.target.value = '';
                      handleFile(file);
                    }
                  }}
                  accept="audio/*,.wav,.mp3,.m4a,.aac,.flac,.ogg,.mp4"
                  className="hidden"
                />
                <div className="w-12 h-12 rounded-full bg-zinc-800/90 border border-zinc-700 flex items-center justify-center mx-auto mb-3 shadow-inner">
                  <Upload className="w-6 h-6 text-[#c084fc]" />
                </div>
                <p className="text-sm font-semibold font-display text-zinc-100">
                  {isProcessing
                    ? 'Procesando y guardando beat...'
                    : isStorageFull
                    ? 'Capacidad máxima de 23 beats alcanzada'
                    : `Subir Beat a Slot #${savedCustomBeats.length + 1} de 23`}
                </p>
                <p className="text-xs text-zinc-400 mt-1">
                  {isStorageFull
                    ? 'Elimina un beat en Slots para liberar espacio.'
                    : 'WAV, MP3, FLAC, M4A'}
                </p>

                {statusMsg && (
                  <p className="text-xs font-mono text-[#c084fc] mt-2 font-medium bg-[#16141c]/90 p-2 rounded-lg border border-[#a855f7]/30">
                    {statusMsg}
                  </p>
                )}
              </div>

              {/* DETECTED RESULTS SUMMARY BADGE */}
              {lastAnalysis && (
                <div className="p-3.5 rounded-xl bg-gradient-to-r from-amber-950/40 via-zinc-900 to-zinc-900 border border-[#a855f7]/40 shadow-lg space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold tracking-wider uppercase text-[#c084fc] flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      DETECCIÓN AUTOMÁTICA DEL BEAT
                    </span>
                    <span className="text-[10px] font-mono text-emerald-400 font-bold">
                      {lastAnalysis.confidence}% Confianza
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1 font-mono">
                    <div className="p-2 rounded-lg bg-zinc-950 border border-zinc-800">
                      <span className="text-[9px] text-zinc-500 block">TEMPO ESTIMADO</span>
                      <div className="flex items-center justify-between mt-0.5">
                        <span className="text-sm font-bold text-[#c084fc]">{lastAnalysis.bpm} BPM</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (lastAnalysis.bpm >= 115) {
                                const halved = Math.max(40, Math.round(lastAnalysis.bpm / 2));
                                setLastAnalysis({ ...lastAnalysis, bpm: halved });
                                setCustomBpm(halved);
                              }
                            }}
                            className={`px-1.5 py-0.5 text-[10px] rounded font-mono font-bold transition-all ${
                              lastAnalysis.bpm < 115
                                ? 'bg-[#a855f7] text-white font-extrabold shadow-sm'
                                : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400'
                            }`}
                            title="Modo 1x tiempo base"
                          >
                            1x
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const target = lastAnalysis.bpm <= 112
                                ? Math.min(300, Math.round(lastAnalysis.bpm * 1.5))
                                : Math.max(40, Math.round(lastAnalysis.bpm / 1.5));
                              setLastAnalysis({ ...lastAnalysis, bpm: target });
                              setCustomBpm(target);
                            }}
                            className="px-1.5 py-0.5 text-[10px] rounded font-mono font-bold bg-[#a855f7]/20 hover:bg-[#a855f7]/30 text-[#c084fc] border border-[#a855f7]/40 transition-all"
                            title="Ajuste Tresillo 1.5x (e.g. 95 ⇄ 142 BPM)"
                          >
                            1.5x
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (lastAnalysis.bpm < 115) {
                                const doubled = Math.min(300, Math.round(lastAnalysis.bpm * 2));
                                setLastAnalysis({ ...lastAnalysis, bpm: doubled });
                                setCustomBpm(doubled);
                              }
                            }}
                            className={`px-1.5 py-0.5 text-[10px] rounded font-mono font-bold transition-all ${
                              lastAnalysis.bpm >= 115
                                ? 'bg-[#a855f7] text-white font-extrabold shadow-sm'
                                : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400'
                            }`}
                            title="Modo x2 tiempo doble"
                          >
                            x2
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-zinc-950 border border-zinc-800">
                      <span className="text-[9px] text-zinc-500 block">TONALIDAD Y RELATIVA</span>
                      <span className="text-xs font-bold text-[#c084fc] block truncate">
                        {lastAnalysis.tonalityName}
                      </span>
                      {lastAnalysis.relativeTonalityName && (
                        <span className="text-[10px] text-purple-200/80 block mt-0.5 truncate">
                          Relativa: <strong>{lastAnalysis.relativeTonalityName}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* BPM & KEY MANUAL OVERRIDE (OPTIONAL) */}
              <div className="p-3.5 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-2">
                <p className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-300">
                  METADATOS DEL BEAT (OPCIONAL)
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-mono text-zinc-400">
                        BPM (TEMPO)
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setCustomBpm((p) => Math.max(40, Math.round(p / 2)))}
                          className="px-1 py-0.2 rounded bg-zinc-800 hover:bg-zinc-700 text-[9px] font-mono text-zinc-300"
                          title="Dividir a la mitad (/2)"
                        >
                          /2
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomBpm((p) => (p <= 112 ? Math.min(300, Math.round(p * 1.5)) : Math.max(40, Math.round(p / 1.5))))}
                          className="px-1 py-0.2 rounded bg-[#a855f7]/20 hover:bg-[#a855f7]/30 text-[9px] font-mono text-[#c084fc] border border-[#a855f7]/40"
                          title="Ajuste Tresillo 1.5x (e.g. 95 ⇄ 142 BPM)"
                        >
                          1.5x
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomBpm((p) => Math.min(300, Math.round(p * 2)))}
                          className="px-1 py-0.2 rounded bg-[#a855f7]/20 hover:bg-[#a855f7]/30 text-[9px] font-mono text-[#c084fc] border border-[#a855f7]/40"
                          title="Multiplicar por 2 (x2)"
                        >
                          x2
                        </button>
                      </div>
                    </div>
                    <input
                      type="number"
                      min="40"
                      max="300"
                      value={customBpm}
                      onChange={(e) => setCustomBpm(parseInt(e.target.value) || 120)}
                      className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-1.5 text-sm font-mono text-white focus:outline-none focus:border-[#a855f7]"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                      TONALIDAD / KEY
                    </label>
                    <select
                      value={customKey}
                      onChange={(e) => setCustomKey(e.target.value)}
                      className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-1.5 text-sm font-mono text-white focus:outline-none focus:border-[#a855f7]"
                    >
                      {keys.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};
