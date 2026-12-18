"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

export const MAX_VOICE_SPEAKERS = 6;
const BACKGROUND_SHUTOFF_MS = 20_000; // Auto-disable mic & voice after 20s if user leaves/locks screen

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

// Pure equal-power amplitude pan positions (ZERO delay / ZERO phase shift, 100% mono-compatible)
function getBalancedVoicePan(index: number, total: number): number {
  if (total <= 1) return 0;
  if (total === 2) return index === 0 ? -0.28 : 0.28;
  if (total === 3) return index === 0 ? -0.36 : index === 1 ? 0 : 0.36;
  const maxSpread = total <= 4 ? 0.42 : 0.48;
  return -maxSpread + (index / (total - 1)) * (maxSpread * 2);
}

export interface VoicePeerInfo {
  userId: string;
  artistName: string;
}

interface UseRoomVoiceOptions {
  roomId: string | null;
  actorId: string;
  artistName: string;
}

interface PeerAudioRig {
  /** Muted anchor element required by Chromium so WebRTC pumps packets into Web Audio */
  anchorEl: HTMLAudioElement;
  source: MediaStreamAudioSourceNode;
  hpFilter: BiquadFilterNode;
  panner: StereoPannerNode | null;
  gain: GainNode;
}

interface MasterBus {
  ctx: AudioContext;
  input: GainNode;
  compressor: DynamicsCompressorNode;
  limiter: DynamicsCompressorNode;
  ceilingGain: GainNode;
}

/**
 * Tune Opus SDP parameters for lowest latency (10ms ptime), clean voice bitrate (32 kbps),
 * and DTX silence suppression (saves battery & bandwidth when not speaking).
 */
function tuneLowLatencyVoiceSdp(sdp: string | undefined): string | undefined {
  if (!sdp) return sdp;
  const opusMatch = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000\/2/i);
  if (!opusMatch) return sdp;
  const pt = opusMatch[1];
  const fmtpRe = new RegExp(`a=fmtp:${pt}\\s+([^\\r\\n]+)`, 'i');
  const params = 'minptime=10;ptime=10;useinbandfec=1;usedtx=1;maxaveragebitrate=32000;stereo=0';
  if (fmtpRe.test(sdp)) {
    return sdp.replace(fmtpRe, (line) => {
      let updated = line;
      for (const kv of params.split(';')) {
        const key = kv.split('=')[0];
        if (!new RegExp(`\\b${key}=`).test(updated)) {
          updated += `;${kv}`;
        }
      }
      return updated;
    });
  }
  return sdp.replace(
    new RegExp(`(a=rtpmap:${pt}\\s+opus\\/48000\\/2\\r?\\n)`, 'i'),
    `$1a=fmtp:${pt} ${params}\r\n`
  );
}

/**
 * Zero-cost WebRTC P2P Voice hook with studio-grade speaker protection & battery guard:
 * - Master Voice Bus (`latencyHint: 'interactive'`): per-voice 85 Hz HPF + subtle stereo spacing
 *   + automatic N-voice headroom scaling + bus compressor + -2 dBFS brickwall limiter (never clips speakers).
 * - Low-latency Opus SDP tuning (`ptime=10`, `usedtx=1`, `useinbandfec=1`).
 * - Battery protection: releases mic & AudioContext immediately on leave/pagehide and auto-shuts off
 *   after 20s if the user backgrounds/minimizes the browser or locks their phone.
 */
export function useRoomVoice({ roomId, actorId, artistName }: UseRoomVoiceOptions) {
  const [micEnabled, setMicEnabled] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [connectedPeers, setConnectedPeers] = useState(0);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  const [activeSpeakers, setActiveSpeakers] = useState<VoicePeerInfo[]>([]);
  const [audioInputs, setAudioInputs] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem('rg-rooms-mic-device') || '';
    } catch {
      return '';
    }
  });
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const peerRigsRef = useRef<Map<string, PeerAudioRig>>(new Map());
  const masterBusRef = useRef<MasterBus | null>(null);
  const micEnabledRef = useRef(false);
  const deafenedRef = useRef(false);
  const meterRafRef = useRef<number | null>(null);
  const meterCtxRef = useRef<AudioContext | null>(null);
  const bgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ensureMasterBus = useCallback((): MasterBus | null => {
    if (masterBusRef.current && masterBusRef.current.ctx.state !== 'closed') {
      return masterBusRef.current;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      const input = ctx.createGain();
      input.gain.value = 1.0;

      // Gentle glue compressor to keep multiple voices balanced
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 12;
      compressor.ratio.value = 3.5;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.12;

      // Brickwall safety limiter so combined voices NEVER distort/clip phone speakers
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2.0;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.06;

      // Safe output ceiling (~ -1.1 dBFS, muted cleanly when deafened)
      const ceilingGain = ctx.createGain();
      ceilingGain.gain.value = deafenedRef.current ? 0 : 0.88;

      input.connect(compressor);
      compressor.connect(limiter);
      limiter.connect(ceilingGain);
      ceilingGain.connect(ctx.destination);

      const bus: MasterBus = { ctx, input, compressor, limiter, ceilingGain };
      masterBusRef.current = bus;
      return bus;
    } catch {
      return null;
    }
  }, []);

  const rebalancePeerHeadroom = useCallback(() => {
    const rigs = Array.from(peerRigsRef.current.values());
    const count = rigs.length;
    if (count === 0) return;
    // Equal-power headroom scaling: 1 voice = 0.86, 2 = 0.66, 3 = 0.56, 4 = 0.50, 6 = 0.43
    const perVoiceGain = Math.min(0.86, Math.max(0.42, 0.92 / Math.sqrt(count)));
    const now = masterBusRef.current?.ctx.currentTime ?? 0;
    rigs.forEach((rig, idx) => {
      try {
        rig.gain.gain.setTargetAtTime(perVoiceGain, now, 0.04);
        if (rig.panner) {
          const pan = getBalancedVoicePan(idx, count);
          rig.panner.pan.setTargetAtTime(pan, now, 0.08);
        }
      } catch {
        rig.gain.gain.value = perVoiceGain;
      }
    });
  }, []);

  const closeMasterBus = useCallback(() => {
    const bus = masterBusRef.current;
    if (!bus) return;
    masterBusRef.current = null;
    try {
      bus.input.disconnect();
      bus.compressor.disconnect();
      bus.limiter.disconnect();
      bus.ceilingGain.disconnect();
      void bus.ctx.close().catch(() => {});
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    deafenedRef.current = deafened;
    const bus = masterBusRef.current;
    if (bus && bus.ctx.state !== 'closed') {
      bus.ceilingGain.gain.setTargetAtTime(deafened ? 0 : 0.88, bus.ctx.currentTime, 0.02);
    }
  }, [deafened]);

  const updateConnectedCount = useCallback(() => {
    let count = 0;
    for (const pc of peersRef.current.values()) {
      if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        count++;
      }
    }
    setConnectedPeers(count);
  }, []);

  const closePeer = useCallback(
    (peerId: string) => {
      pendingIceRef.current.delete(peerId);
      const pc = peersRef.current.get(peerId);
      if (pc) {
        try {
          pc.onicecandidate = null;
          pc.ontrack = null;
          pc.onconnectionstatechange = null;
          pc.close();
        } catch {
          // ignore
        }
        peersRef.current.delete(peerId);
      }
      const rig = peerRigsRef.current.get(peerId);
      if (rig) {
        try {
          rig.source.disconnect();
          rig.hpFilter.disconnect();
          rig.panner?.disconnect();
          rig.gain.disconnect();
          rig.anchorEl.pause();
          rig.anchorEl.srcObject = null;
        } catch {
          // ignore
        }
        peerRigsRef.current.delete(peerId);
      }
      if (peerRigsRef.current.size === 0) {
        closeMasterBus();
      } else {
        rebalancePeerHeadroom();
      }
      updateConnectedCount();
    },
    [closeMasterBus, rebalancePeerHeadroom, updateConnectedCount]
  );

  const stopMeter = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (meterCtxRef.current) {
      void meterCtxRef.current.close().catch(() => {});
      meterCtxRef.current = null;
    }
    setIsSpeaking(false);
    setMicLevel(0);
  }, []);

  const stopLocalMic = useCallback(() => {
    stopMeter();
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    micEnabledRef.current = false;
    setMicEnabled(false);
    for (const peerId of Array.from(peersRef.current.keys())) {
      closePeer(peerId);
    }
    closeMasterBus();
  }, [closeMasterBus, closePeer, stopMeter]);

  const startLocalMeter = useCallback(
    (stream: MediaStream) => {
      stopMeter();
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx({ latencyHint: 'interactive' });
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        meterCtxRef.current = ctx;

        const data = new Uint8Array(analyser.frequencyBinCount);
        let lastToggle = 0;
        const loop = () => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / data.length);
          const now = performance.now();
          if (now - lastToggle > 75) {
            const normalized = Math.min(1, rms * 5.2);
            setMicLevel(normalized);
            setIsSpeaking(rms > 0.025);
            lastToggle = now;
          }
          meterRafRef.current = requestAnimationFrame(loop);
        };
        meterRafRef.current = requestAnimationFrame(loop);
      } catch {
        // optional visual meter only
      }
    },
    [stopMeter]
  );

  const attachRemoteAudio = useCallback(
    (peerId: string, stream: MediaStream) => {
      const bus = ensureMasterBus();
      if (!bus) return;

      // Replace existing rig for this peer if renegotiated
      const old = peerRigsRef.current.get(peerId);
      if (old) {
        try {
          old.source.disconnect();
          old.hpFilter.disconnect();
          old.panner?.disconnect();
          old.gain.disconnect();
          old.anchorEl.pause();
          old.anchorEl.srcObject = null;
        } catch {
          // ignore
        }
        peerRigsRef.current.delete(peerId);
      }

      // Muted hidden anchor so Chromium/Safari keep pumping WebRTC audio into Web Audio
      const anchorEl = document.createElement('audio');
      anchorEl.autoplay = true;
      anchorEl.muted = true;
      anchorEl.setAttribute('playsinline', 'true');
      anchorEl.srcObject = stream;
      void anchorEl.play().catch(() => {});

      const source = bus.ctx.createMediaStreamSource(stream);

      // 85 Hz High-Pass removes low rumble/plosives so multiple voices stay crisp & wide
      const hpFilter = bus.ctx.createBiquadFilter();
      hpFilter.type = 'highpass';
      hpFilter.frequency.value = 85;
      hpFilter.Q.value = 0.7;

      const panner =
        typeof bus.ctx.createStereoPanner === 'function'
          ? bus.ctx.createStereoPanner()
          : null;

      const gain = bus.ctx.createGain();
      gain.gain.value = 0.72;

      source.connect(hpFilter);
      if (panner) {
        hpFilter.connect(panner);
        panner.connect(gain);
      } else {
        hpFilter.connect(gain);
      }
      gain.connect(bus.input);

      peerRigsRef.current.set(peerId, { anchorEl, source, hpFilter, panner, gain });
      rebalancePeerHeadroom();

      if (bus.ctx.state !== 'running') {
        // Safari/iOS silently suspends AudioContext without rejecting resume():
        // show 1-tap Escuchar immediately and clear it if resume() actually transitions to running.
        setNeedsAudioUnlock(true);
        bus.ctx
          .resume()
          .then(() => {
            if (bus.ctx.state === 'running') setNeedsAudioUnlock(false);
          })
          .catch(() => setNeedsAudioUnlock(true));
      }
    },
    [ensureMasterBus, rebalancePeerHeadroom]
  );

  const getOrCreatePeer = useCallback(
    (peerId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerId);
      if (existing && existing.connectionState !== 'closed' && existing.connectionState !== 'failed') {
        return existing;
      }
      closePeer(peerId);

      const pc = new RTCPeerConnection({
        iceServers: ICE_SERVERS,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });
      peersRef.current.set(peerId, pc);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (ev) => {
        if (!ev.candidate) return;
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'voice_signal',
          payload: {
            from: actorId,
            to: peerId,
            kind: 'ice',
            candidate: ev.candidate.toJSON(),
          },
        });
      };

      pc.ontrack = (ev) => {
        const stream = ev.streams[0];
        if (stream) {
          attachRemoteAudio(peerId, stream);
        }
      };

      pc.onconnectionstatechange = () => {
        updateConnectedCount();
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeer(peerId);
        }
      };

      pc.oniceconnectionstatechange = () => {
        updateConnectedCount();
      };

      return pc;
    },
    [actorId, attachRemoteAudio, closePeer, updateConnectedCount]
  );

  const callPeer = useCallback(
    async (peerId: string) => {
      try {
        const pc = getOrCreatePeer(peerId);
        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        const tunedOffer: RTCSessionDescriptionInit = {
          type: offer.type,
          sdp: tuneLowLatencyVoiceSdp(offer.sdp),
        };
        await pc.setLocalDescription(tunedOffer);
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'voice_signal',
          payload: {
            from: actorId,
            to: peerId,
            kind: 'offer',
            sdp: tunedOffer,
          },
        });
      } catch {
        // ignore transient WebRTC negotiation errors
      }
    },
    [actorId, getOrCreatePeer]
  );

  // Battery & Privacy Guard: shut down mic/AudioContext on pagehide or after 20s in background
  useEffect(() => {
    if (!roomId) return;

    const handlePageHide = () => {
      stopLocalMic();
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (bgTimerRef.current) clearTimeout(bgTimerRef.current);
        bgTimerRef.current = setTimeout(() => {
          if (!document.hidden) return;
          stopLocalMic();
          if (channelRef.current) {
            void channelRef.current.track({
              userId: actorId,
              artistName: artistName || 'Artista',
              voiceActive: false,
            });
          }
        }, BACKGROUND_SHUTOFF_MS);
      } else {
        if (bgTimerRef.current) {
          clearTimeout(bgTimerRef.current);
          bgTimerRef.current = null;
        }
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (bgTimerRef.current) {
        clearTimeout(bgTimerRef.current);
        bgTimerRef.current = null;
      }
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [roomId, actorId, artistName, stopLocalMic]);

  // Subscribe to lightweight voice signaling channel whenever seated in a room
  useEffect(() => {
    if (!roomId || !actorId) return;

    const supabase = createClient();
    const channel = supabase.channel(`rg-room-voice:${roomId}`, {
      config: { presence: { key: actorId } },
    });

    const syncSpeakers = () => {
      const state = channel.presenceState<{
        userId: string;
        artistName: string;
        voiceActive: boolean;
      }>();
      const speakers: VoicePeerInfo[] = [];
      const presentIds = new Set<string>();
      for (const entries of Object.values(state)) {
        const first = entries[0];
        if (!first?.userId) continue;
        presentIds.add(first.userId);
        if (first.voiceActive) {
          speakers.push({
            userId: first.userId,
            artistName: first.artistName || 'Artista',
          });
        }
      }
      setActiveSpeakers(speakers);

      const speakerIds = new Set(speakers.map((s) => s.userId));

      // CRITICAL: Only close peers who left the room (or if NEITHER side has mic open).
      // Never close a listener who is connected to hear our open mic!
      for (const peerId of Array.from(peersRef.current.keys())) {
        if (!presentIds.has(peerId) || (!micEnabledRef.current && !speakerIds.has(peerId))) {
          closePeer(peerId);
        }
      }

      for (const sp of speakers) {
        if (sp.userId === actorId) continue;
        if (peersRef.current.has(sp.userId)) continue;
        if (!micEnabledRef.current || actorId < sp.userId) {
          void callPeer(sp.userId);
        }
      }
    };

    channel
      .on('presence', { event: 'sync' }, syncSpeakers)
      .on('broadcast', { event: 'voice_signal' }, async ({ payload }) => {
        const msg = payload as {
          from?: string;
          to?: string;
          kind?: 'offer' | 'answer' | 'ice';
          sdp?: RTCSessionDescriptionInit;
          candidate?: RTCIceCandidateInit;
        };
        if (!msg?.from || msg.to !== actorId) return;

        try {
          if (msg.kind === 'offer' && msg.sdp) {
            const pc = getOrCreatePeer(msg.from);
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            // Flush any ICE candidates that arrived before setRemoteDescription completed
            const queued = pendingIceRef.current.get(msg.from) || [];
            pendingIceRef.current.delete(msg.from);
            for (const cand of queued) {
              await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            }
            const answer = await pc.createAnswer();
            const tunedAnswer: RTCSessionDescriptionInit = {
              type: answer.type,
              sdp: tuneLowLatencyVoiceSdp(answer.sdp),
            };
            await pc.setLocalDescription(tunedAnswer);
            void channel.send({
              type: 'broadcast',
              event: 'voice_signal',
              payload: {
                from: actorId,
                to: msg.from,
                kind: 'answer',
                sdp: tunedAnswer,
              },
            });
          } else if (msg.kind === 'answer' && msg.sdp) {
            const pc = peersRef.current.get(msg.from);
            if (pc && pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              const queued = pendingIceRef.current.get(msg.from) || [];
              pendingIceRef.current.delete(msg.from);
              for (const cand of queued) {
                await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              }
            }
          } else if (msg.kind === 'ice' && msg.candidate) {
            const pc = peersRef.current.get(msg.from);
            if (pc && pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            } else {
              const list = pendingIceRef.current.get(msg.from) || [];
              list.push(msg.candidate);
              pendingIceRef.current.set(msg.from, list.slice(-30));
            }
          }
        } catch {
          // ignore stale ICE/SDP candidates
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            userId: actorId,
            artistName: artistName || 'Artista',
            voiceActive: micEnabledRef.current,
          });
        }
      });

    channelRef.current = channel;

    return () => {
      stopLocalMic();
      channelRef.current = null;
      setActiveSpeakers([]);
      setNeedsAudioUnlock(false);
      void supabase.removeChannel(channel);
    };
  }, [roomId, actorId, artistName, callPeer, closePeer, getOrCreatePeer, stopLocalMic]);

  const toggleMic = useCallback(async () => {
    setVoiceError(null);

    if (micEnabledRef.current) {
      stopLocalMic();
      if (channelRef.current) {
        await channelRef.current.track({
          userId: actorId,
          artistName: artistName || 'Artista',
          voiceActive: false,
        });
      }
      return;
    }

    const otherSpeakers = activeSpeakers.filter((s) => s.userId !== actorId);
    if (otherSpeakers.length >= MAX_VOICE_SPEAKERS) {
      setVoiceError(`Máximo ${MAX_VOICE_SPEAKERS} micrófonos abiertos a la vez.`);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Tu navegador no permite acceso al micrófono.');
      return;
    }

    setIsConnecting(true);
    try {
      // Unlock master bus inside the user gesture so iOS/Safari play remote voices immediately
      const bus = ensureMasterBus();
      if (bus && bus.ctx.state === 'suspended') {
        void bus.ctx.resume().catch(() => {});
      }

      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(selectedDeviceId ? { deviceId: { ideal: selectedDeviceId } } : {}),
      };

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false,
      });

      localStreamRef.current = stream;
      micEnabledRef.current = true;
      setMicEnabled(true);
      startLocalMeter(stream);

      // Populate available microphones now that permission is granted
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const inputs = devices
          .filter((d) => d.kind === 'audioinput' && d.deviceId)
          .map((d, idx) => ({
            deviceId: d.deviceId,
            label: d.label || `Micrófono ${idx + 1}`,
          }));
        setAudioInputs(inputs);
      } catch {
        // ignore
      }

      for (const peerId of Array.from(peersRef.current.keys())) {
        closePeer(peerId);
      }

      if (channelRef.current) {
        await channelRef.current.track({
          userId: actorId,
          artistName: artistName || 'Artista',
          voiceActive: true,
        });
      }
    } catch {
      stopLocalMic();
      setVoiceError('Permiso de micrófono denegado o no disponible.');
    } finally {
      setIsConnecting(false);
    }
  }, [activeSpeakers, actorId, artistName, closePeer, ensureMasterBus, selectedDeviceId, startLocalMeter, stopLocalMic]);

  const switchMicDevice = useCallback(
    async (deviceId: string) => {
      setSelectedDeviceId(deviceId);
      try {
        window.localStorage.setItem('rg-rooms-mic-device', deviceId);
      } catch {
        // ignore
      }
      if (!micEnabledRef.current) return;

      setVoiceError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
          },
          video: false,
        });
        const newTrack = stream.getAudioTracks()[0];
        if (!newTrack) return;

        // Hot-swap outgoing track on all active WebRTC peers without dropping audio
        for (const pc of peersRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'audio');
          if (sender) {
            await sender.replaceTrack(newTrack).catch(() => {});
          } else {
            pc.addTrack(newTrack, stream);
          }
        }

        if (localStreamRef.current) {
          for (const oldTrack of localStreamRef.current.getTracks()) {
            oldTrack.stop();
          }
        }
        localStreamRef.current = stream;
        startLocalMeter(stream);
      } catch {
        setVoiceError('No se pudo cambiar a ese micrófono.');
      }
    },
    [startLocalMeter]
  );

  const unlockRemoteAudio = useCallback(() => {
    const bus = ensureMasterBus();
    if (bus && bus.ctx.state === 'suspended') {
      void bus.ctx.resume().catch(() => {});
    }
    for (const rig of peerRigsRef.current.values()) {
      void rig.anchorEl.play().catch(() => {});
    }
    setDeafened(false);
    setNeedsAudioUnlock(false);
  }, [ensureMasterBus]);

  return {
    micEnabled,
    isConnecting,
    isSpeaking,
    micLevel,
    connectedPeers,
    deafened,
    setDeafened,
    needsAudioUnlock,
    unlockRemoteAudio,
    activeSpeakers,
    audioInputs,
    selectedDeviceId,
    switchMicDevice,
    voiceError,
    toggleMic,
    stopLocalMic,
  };
}
