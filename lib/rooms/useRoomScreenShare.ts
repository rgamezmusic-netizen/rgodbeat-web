"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';

export const MAX_SCREEN_VIEWERS = 6;

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export interface AudioInputOption {
  deviceId: string;
  label: string;
}

interface UseRoomScreenShareOptions {
  roomId: string | null;
  actorId: string;
  artistName: string;
  isHost: boolean;
}

/**
 * Tune Opus SDP for pure Stereo Studio Audio (192 kbps, 48 kHz, stereo=1)
 * so Ableton / DAW playback sounds wide and clean without voice-mode compression.
 */
function tuneStereoMusicSdp(sdp: string | undefined): string | undefined {
  if (!sdp) return sdp;
  const opusMatch = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000\/2/i);
  if (!opusMatch) return sdp;
  const pt = opusMatch[1];
  const fmtpRe = new RegExp(`a=fmtp:${pt}\\s+([^\\r\\n]+)`, 'i');
  const params = 'stereo=1;sprop-stereo=1;maxaveragebitrate=192000;useinbandfec=1';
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
 * Isolated zero-cost WebRTC Screen + Stereo DAW Audio Share hook (Discord-style, Host-only).
 * - Video capped at 720p @ 15fps (~950 kbps) for up to 6 viewers.
 * - Audio sent in pure Stereo 48 kHz / 192 kbps (zero echoCancellation/noiseSuppression).
 * - Dedicated viewer <audio> element ensures iOS Safari & Android Chrome play DAW audio reliably.
 * - Live Host signal meter confirms audio is actually arriving from Apollo / BlackHole / DAW.
 */
export function useRoomScreenShare({
  roomId,
  actorId,
  artistName,
  isHost,
}: UseRoomScreenShareOptions) {
  const [canShareScreen] = useState<boolean>(
    () =>
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function'
  );
  const [isSharing, setIsSharing] = useState(false);
  const [sharerInfo, setSharerInfo] = useState<{ userId: string; artistName: string } | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [audioInputs, setAudioInputs] = useState<AudioInputOption[]>([]);
  const [attachedDawDeviceId, setAttachedDawDeviceId] = useState<string>('');
  const [localSignalActive, setLocalSignalActive] = useState(false);
  const [viewerAudioBlocked, setViewerAudioBlocked] = useState(false);
  const [viewerMuted, setViewerMuted] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const dawAudioTrackRef = useRef<MediaStreamTrack | null>(null);
  const hostPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const viewerPcRef = useRef<RTCPeerConnection | null>(null);
  const viewerAudioElRef = useRef<HTMLAudioElement | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const meterCtxRef = useRef<AudioContext | null>(null);
  const isSharingRef = useRef(false);
  const isHostRef = useRef(isHost);
  const viewerMutedRef = useRef(false);

  useEffect(() => {
    isHostRef.current = isHost;
  }, [isHost]);

  useEffect(() => {
    viewerMutedRef.current = viewerMuted;
    if (viewerAudioElRef.current) {
      viewerAudioElRef.current.muted = viewerMuted;
    }
  }, [viewerMuted]);

  const stopHostMeter = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (meterCtxRef.current) {
      void meterCtxRef.current.close().catch(() => {});
      meterCtxRef.current = null;
    }
    setLocalSignalActive(false);
  }, []);

  const startHostMeter = useCallback(
    (audioTrack: MediaStreamTrack | null) => {
      stopHostMeter();
      if (!audioTrack) return;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const src = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        meterCtxRef.current = ctx;

        const data = new Uint8Array(analyser.frequencyBinCount);
        let lastTs = 0;
        const loop = () => {
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (let i = 0; i < data.length; i++) {
            const v = Math.abs((data[i] - 128) / 128);
            if (v > peak) peak = v;
          }
          const now = performance.now();
          if (now - lastTs > 140) {
            setLocalSignalActive(peak > 0.015);
            lastTs = now;
          }
          meterRafRef.current = requestAnimationFrame(loop);
        };
        meterRafRef.current = requestAnimationFrame(loop);
      } catch {
        // optional indicator
      }
    },
    [stopHostMeter]
  );

  const attachViewerAudioTrack = useCallback((audioTrack: MediaStreamTrack) => {
    const existing = viewerAudioElRef.current;
    if (existing) {
      try {
        existing.pause();
        existing.srcObject = null;
      } catch {
        // ignore
      }
    }
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.setAttribute('playsinline', 'true');
    audioEl.srcObject = new MediaStream([audioTrack]);
    audioEl.muted = viewerMutedRef.current;
    viewerAudioElRef.current = audioEl;
    audioEl
      .play()
      .then(() => setViewerAudioBlocked(false))
      .catch(() => setViewerAudioBlocked(true));
  }, []);

  const closeViewerPc = useCallback(() => {
    if (viewerPcRef.current) {
      try {
        viewerPcRef.current.onicecandidate = null;
        viewerPcRef.current.ontrack = null;
        viewerPcRef.current.close();
      } catch {
        // ignore
      }
      viewerPcRef.current = null;
    }
    if (viewerAudioElRef.current) {
      try {
        viewerAudioElRef.current.pause();
        viewerAudioElRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }
    setViewerAudioBlocked(false);
    setRemoteStream(null);
  }, []);

  const closeHostPeer = useCallback((viewerId: string) => {
    const pc = hostPeersRef.current.get(viewerId);
    if (pc) {
      try {
        pc.onicecandidate = null;
        pc.close();
      } catch {
        // ignore
      }
      hostPeersRef.current.delete(viewerId);
    }
  }, []);

  const stopSharing = useCallback(() => {
    stopHostMeter();
    isSharingRef.current = false;
    setIsSharing(false);
    setAttachedDawDeviceId('');
    if (dawAudioTrackRef.current) {
      dawAudioTrackRef.current.stop();
      dawAudioTrackRef.current = null;
    }
    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getTracks()) {
        t.stop();
      }
      localStreamRef.current = null;
    }
    setLocalStream(null);
    for (const vid of Array.from(hostPeersRef.current.keys())) {
      closeHostPeer(vid);
    }
    if (channelRef.current) {
      void channelRef.current.track({
        userId: actorId,
        artistName: artistName || 'Host',
        sharing: false,
      });
    }
  }, [actorId, artistName, closeHostPeer, stopHostMeter]);

  useEffect(() => {
    if (!isHost && isSharingRef.current) {
      stopSharing();
    }
  }, [isHost, stopSharing]);

  // Safety guard: release screen/DAW tracks & WebRTC connections immediately on tab/browser close
  useEffect(() => {
    if (!roomId) return;
    const handleUnload = () => {
      stopSharing();
      closeViewerPc();
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [roomId, stopSharing, closeViewerPc]);

  const sendOfferToViewer = useCallback(
    async (viewerId: string) => {
      const stream = localStreamRef.current;
      if (!stream || !isSharingRef.current) return;
      if (hostPeersRef.current.size >= MAX_SCREEN_VIEWERS && !hostPeersRef.current.has(viewerId)) {
        return;
      }
      closeHostPeer(viewerId);

      try {
        const pc = new RTCPeerConnection({
          iceServers: ICE_SERVERS,
          bundlePolicy: 'max-bundle',
          rtcpMuxPolicy: 'require',
        });
        hostPeersRef.current.set(viewerId, pc);

        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }

        for (const sender of pc.getSenders()) {
          if (sender.track?.kind === 'video') {
            try {
              const params = sender.getParameters();
              if (!params.encodings || params.encodings.length === 0) {
                params.encodings = [{}];
              }
              params.encodings[0].maxBitrate = 950_000;
              await sender.setParameters(params);
            } catch {
              // optional
            }
          }
        }

        pc.onicecandidate = (ev) => {
          if (!ev.candidate) return;
          void channelRef.current?.send({
            type: 'broadcast',
            event: 'screen_signal',
            payload: {
              from: actorId,
              to: viewerId,
              kind: 'ice',
              candidate: ev.candidate.toJSON(),
            },
          });
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
            closeHostPeer(viewerId);
          }
        };

        const offer = await pc.createOffer();
        const tuned: RTCSessionDescriptionInit = {
          type: offer.type,
          sdp: tuneStereoMusicSdp(offer.sdp),
        };
        await pc.setLocalDescription(tuned);
        void channelRef.current?.send({
          type: 'broadcast',
          event: 'screen_signal',
          payload: {
            from: actorId,
            to: viewerId,
            kind: 'offer',
            sdp: tuned,
          },
        });
      } catch {
        closeHostPeer(viewerId);
      }
    },
    [actorId, closeHostPeer]
  );

  // Subscribe to isolated screen-share signaling channel
  useEffect(() => {
    if (!roomId || !actorId) return;

    const supabase = createClient();
    const channel = supabase.channel(`rg-room-screen:${roomId}`, {
      config: { presence: { key: actorId } },
    });

    const syncPresence = () => {
      const state = channel.presenceState<{
        userId: string;
        artistName: string;
        sharing: boolean;
      }>();

      let activeSharer: { userId: string; artistName: string } | null = null;
      const viewerIds: string[] = [];

      for (const entries of Object.values(state)) {
        const first = entries[0];
        if (!first?.userId) continue;
        if (first.sharing) {
          activeSharer = { userId: first.userId, artistName: first.artistName || 'Host' };
        }
        if (first.userId !== actorId) {
          viewerIds.push(first.userId);
        }
      }

      setSharerInfo(activeSharer);

      if (isSharingRef.current) {
        const presentSet = new Set(viewerIds);
        for (const vid of Array.from(hostPeersRef.current.keys())) {
          if (!presentSet.has(vid)) closeHostPeer(vid);
        }
        for (const vid of viewerIds.slice(0, MAX_SCREEN_VIEWERS)) {
          if (!hostPeersRef.current.has(vid)) {
            void sendOfferToViewer(vid);
          }
        }
      } else if (!activeSharer) {
        closeViewerPc();
      }
    };

    channel
      .on('presence', { event: 'sync' }, syncPresence)
      .on('broadcast', { event: 'screen_signal' }, async ({ payload }) => {
        const msg = payload as {
          from?: string;
          to?: string;
          kind?: 'offer' | 'answer' | 'ice';
          sdp?: RTCSessionDescriptionInit;
          candidate?: RTCIceCandidateInit;
        };
        if (!msg?.from || msg.to !== actorId) return;

        try {
          if (msg.kind === 'offer' && msg.sdp && !isSharingRef.current) {
            closeViewerPc();
            const pc = new RTCPeerConnection({
              iceServers: ICE_SERVERS,
              bundlePolicy: 'max-bundle',
              rtcpMuxPolicy: 'require',
            });
            viewerPcRef.current = pc;

            pc.onicecandidate = (ev) => {
              if (!ev.candidate) return;
              void channel.send({
                type: 'broadcast',
                event: 'screen_signal',
                payload: {
                  from: actorId,
                  to: msg.from,
                  kind: 'ice',
                  candidate: ev.candidate.toJSON(),
                },
              });
            };

            const incomingStream = new MediaStream();
            pc.ontrack = (ev) => {
              if (ev.track && !incomingStream.getTrackById(ev.track.id)) {
                incomingStream.addTrack(ev.track);
              }
              if (ev.streams[0]) {
                for (const t of ev.streams[0].getTracks()) {
                  if (!incomingStream.getTrackById(t.id)) {
                    incomingStream.addTrack(t);
                  }
                }
              }
              // Route remote audio track to dedicated <audio> element so iOS/Android always play it cleanly!
              const audioTrack = incomingStream.getAudioTracks()[0];
              if (audioTrack) {
                attachViewerAudioTrack(audioTrack);
              }
              setRemoteStream(new MediaStream(incomingStream.getTracks()));
            };

            pc.onconnectionstatechange = () => {
              if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
                closeViewerPc();
              }
            };

            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            const answer = await pc.createAnswer();
            const tuned: RTCSessionDescriptionInit = {
              type: answer.type,
              sdp: tuneStereoMusicSdp(answer.sdp),
            };
            await pc.setLocalDescription(tuned);
            void channel.send({
              type: 'broadcast',
              event: 'screen_signal',
              payload: {
                from: actorId,
                to: msg.from,
                kind: 'answer',
                sdp: tuned,
              },
            });
          } else if (msg.kind === 'answer' && msg.sdp && isSharingRef.current) {
            const pc = hostPeersRef.current.get(msg.from);
            if (pc && pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            }
          } else if (msg.kind === 'ice' && msg.candidate) {
            const pc = isSharingRef.current
              ? hostPeersRef.current.get(msg.from)
              : viewerPcRef.current;
            if (pc) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            }
          }
        } catch {
          // ignore transient ICE/SDP errors
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            userId: actorId,
            artistName: artistName || 'Artista',
            sharing: isSharingRef.current,
          });
        }
      });

    channelRef.current = channel;

    return () => {
      stopSharing();
      closeViewerPc();
      channelRef.current = null;
      setSharerInfo(null);
      void supabase.removeChannel(channel);
    };
  }, [
    roomId,
    actorId,
    artistName,
    attachViewerAudioTrack,
    closeHostPeer,
    closeViewerPc,
    sendOfferToViewer,
    stopSharing,
  ]);

  const loadAudioInputs = useCallback(async (requestPermissionIfBlank = false) => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      let devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((d) => d.kind === 'audioinput');
      const hasLabels = inputs.some((d) => Boolean(d.label));

      // Unlock browser device labels (Apollo, BlackHole, Scarlett) when user taps DAW audio selector
      if (requestPermissionIfBlank && !hasLabels && navigator.mediaDevices.getUserMedia) {
        try {
          const temp = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          for (const t of temp.getTracks()) t.stop();
          devices = await navigator.mediaDevices.enumerateDevices();
        } catch {
          // ignore if denied
        }
      }

      const list = devices
        .filter((d) => d.kind === 'audioinput' && d.deviceId)
        .map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || `Entrada ${i + 1}`,
        }));
      setAudioInputs(list);
    } catch {
      // ignore
    }
  }, []);

  const startSharing = useCallback(async () => {
    setScreenError(null);
    if (!isHostRef.current) return;
    if (!canShareScreen) {
      setScreenError('Compartir pantalla está disponible desde computadora (Chrome/Edge/Safari).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 },
          frameRate: { ideal: 15, max: 20 },
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        } as MediaTrackConstraints,
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          stopSharing();
        };
      }

      const capturedAudio = stream.getAudioTracks()[0] ?? null;
      if (capturedAudio) {
        startHostMeter(capturedAudio);
      }

      localStreamRef.current = stream;
      isSharingRef.current = true;
      setLocalStream(stream);
      setIsSharing(true);
      void loadAudioInputs(true);

      if (channelRef.current) {
        await channelRef.current.track({
          userId: actorId,
          artistName: artistName || 'Host',
          sharing: true,
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        return;
      }
      setScreenError('No se pudo iniciar la pantalla compartida.');
    }
  }, [actorId, artistName, canShareScreen, loadAudioInputs, startHostMeter, stopSharing]);

  /**
   * Attach Mac/Windows DAW interface (Apollo / BlackHole 2ch / Scarlett) in pure raw Stereo audio.
   * Uses flexible constraints so multi-channel interfaces like UAD Apollo never fail with OverconstrainedError.
   */
  const attachDawAudioDevice = useCallback(
    async (deviceId: string) => {
      setScreenError(null);
      const stream = localStreamRef.current;
      if (!stream || !isSharingRef.current) return;

      if (dawAudioTrackRef.current) {
        stream.removeTrack(dawAudioTrackRef.current);
        dawAudioTrackRef.current.stop();
        dawAudioTrackRef.current = null;
      }

      if (!deviceId) {
        setAttachedDawDeviceId('');
        stopHostMeter();
        return;
      }

      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { ideal: deviceId },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
          video: false,
        });
        const newTrack = audioStream.getAudioTracks()[0];
        if (!newTrack) return;

        for (const oldAudio of stream.getAudioTracks()) {
          stream.removeTrack(oldAudio);
          oldAudio.stop();
        }
        stream.addTrack(newTrack);
        dawAudioTrackRef.current = newTrack;
        setAttachedDawDeviceId(deviceId);
        startHostMeter(newTrack);
        void loadAudioInputs(false);

        for (const vid of Array.from(hostPeersRef.current.keys())) {
          void sendOfferToViewer(vid);
        }
      } catch {
        setScreenError('No se pudo conectar esa interfaz de audio.');
      }
    },
    [loadAudioInputs, sendOfferToViewer, startHostMeter, stopHostMeter]
  );

  const unlockViewerAudio = useCallback(() => {
    setViewerMuted(false);
    setViewerAudioBlocked(false);
    const el = viewerAudioElRef.current;
    if (el) {
      el.muted = false;
      void el.play().catch(() => {});
    }
  }, []);

  const hasRemoteAudio = Boolean(remoteStream && remoteStream.getAudioTracks().length > 0);
  const hasLocalAudio = Boolean(localStream && localStream.getAudioTracks().length > 0);

  return {
    canShareScreen,
    isSharing,
    sharerInfo,
    localStream,
    remoteStream,
    hasRemoteAudio,
    hasLocalAudio,
    localSignalActive,
    viewerAudioBlocked,
    viewerMuted,
    setViewerMuted,
    unlockViewerAudio,
    audioInputs,
    attachedDawDeviceId,
    screenError,
    startSharing,
    stopSharing,
    attachDawAudioDevice,
    refreshAudioInputs: () => loadAudioInputs(true),
  };
}
