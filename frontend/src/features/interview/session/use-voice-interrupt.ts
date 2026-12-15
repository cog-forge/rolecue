"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { getApiBaseUrl } from "@/lib/api/config";
import { createBargeIn } from "../audio/barge-in";
import {
  createListenTransport,
  listenUrl,
  type ListenTransport,
} from "../audio/listen-transport";
import { createPcmCapture, pcmCaptureSupported } from "../audio/pcm-capture";
import { useInterviewerPlaybackController } from "../playback/interviewer-playback";
import type {
  InterviewSession,
  InterviewSessionView,
} from "./interview-session";

const STORAGE_KEY = "rolecue.voiceInterrupt";

function stored() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export interface VoiceInterruptToggle {
  /** The room offers the toggle: practice, the server's switch, a capable browser and a microphone. */
  offered: boolean;
  enabled: boolean;
  setEnabled(enabled: boolean): void;
}

/** Interrupting the interviewer by voice (KAN-419): while a listenable turn plays, the microphone streams to
 * the listen socket, and what the Candidate says becomes a repeat or a clarify with their words. */
export function useVoiceInterrupt({
  interviewId,
  view,
  session,
  stream,
}: {
  interviewId: string;
  view: InterviewSessionView;
  session: InterviewSession;
  stream: MediaStream | null;
}): VoiceInterruptToggle {
  const playback = useInterviewerPlaybackController();
  const [enabled, setEnabledState] = useState(stored);
  const [unavailable, setUnavailable] = useState(false);
  const offered =
    view.voiceInterrupt &&
    view.sessionType === "practice" &&
    stream !== null &&
    pcmCaptureSupported() &&
    !unavailable;
  const live = offered && enabled && view.connection === "connected";
  const spoken = useRef(view.voiceTurn);
  const transport = useRef<ListenTransport | null>(null);
  const bargeIn = useRef<ReturnType<typeof createBargeIn> | null>(null);

  useEffect(() => {
    if (!live || !stream) return;
    const barge = createBargeIn({
      playback: {
        duck: (level) => playback.duck(level),
        hold: () => playback.hold(),
        unhold: () => playback.unhold(),
        // Through the session, so the turn is reported played and the command is accepted.
        stop: () => session.stopSpeaking(),
      },
      onRepeat: () => session.repeatQuestion(),
      onAsk: (text) => session.clarifyQuestion(text),
      playingText: () => spoken.current?.text ?? "",
    });
    const socket = createListenTransport(
      listenUrl(getApiBaseUrl() ?? "", interviewId),
      (event) => {
        if (event.type === "unavailable") setUnavailable(true);
        else barge.handle(event);
      },
    );
    const capture = createPcmCapture(stream, (pcm) => socket.sendPcm(pcm));
    transport.current = socket;
    bargeIn.current = barge;
    if (spoken.current) socket.start(spoken.current.position);
    return () => {
      barge.reset();
      capture.stop();
      socket.close();
      transport.current = bargeIn.current = null;
      playback.duck(1);
    };
  }, [live, stream, interviewId, session, playback]);

  useEffect(() => {
    spoken.current = view.voiceTurn;
    const socket = transport.current;
    if (!socket) return;
    if (view.voiceTurn) socket.start(view.voiceTurn.position);
    else {
      socket.stop();
      bargeIn.current?.reset();
    }
  }, [view.voiceTurn]);

  const setEnabled = useCallback((on: boolean) => {
    setEnabledState(on);
    try {
      localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
    } catch {
      // Private mode: the choice lasts for this page only.
    }
  }, []);
  return { offered, enabled, setEnabled };
}

export const VoiceInterruptContext = createContext<VoiceInterruptToggle | null>(
  null,
);

/** The room's toggle, or null outside a room that offers it. */
export function useVoiceInterruptToggle() {
  return useContext(VoiceInterruptContext);
}
