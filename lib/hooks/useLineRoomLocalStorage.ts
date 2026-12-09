"use client";

import { useEffect } from "react";
import type { ChatMessage, CritiqueMeta, CritiqueResult } from "@/lib/types";
import { LOCAL_STORAGE_KEYS } from "@/lib/songs/persist";

export function useLineRoomLocalStorage(args: {
  enabled: boolean;
  fullText: string;
  brainstormText: string;
  chatMessages: ChatMessage[];
  critique: CritiqueResult | null;
  meta: CritiqueMeta;
  setFullText: (v: string) => void;
  setBrainstormText: (v: string) => void;
  setChatMessages: (v: ChatMessage[]) => void;
  setCritique: (v: CritiqueResult | null) => void;
  setMeta: (v: CritiqueMeta) => void;
}) {
  const {
    enabled,
    fullText,
    brainstormText,
    chatMessages,
    critique,
    meta,
    setFullText,
    setBrainstormText,
    setChatMessages,
    setCritique,
    setMeta,
  } = args;

  useEffect(() => {
    if (!enabled) return;
    // Trial widget (/lineroom): always start empty on full page load / refresh.
    // In-session edits still persist via the write effects below so soft remounts
    // keep working until the next hard refresh.
    try {
      localStorage.removeItem(LOCAL_STORAGE_KEYS.draft);
      localStorage.removeItem(LOCAL_STORAGE_KEYS.brainstorm);
      localStorage.removeItem(LOCAL_STORAGE_KEYS.chat);
      localStorage.removeItem(LOCAL_STORAGE_KEYS.critique);
      localStorage.removeItem(LOCAL_STORAGE_KEYS.meta);
    } catch {
      /* ignore */
    }
    setFullText("");
    setBrainstormText("");
    setChatMessages([]);
    setCritique(null);
    setMeta({ title: "", similarArtists: "", genre: "" });
  }, [
    enabled,
    setBrainstormText,
    setChatMessages,
    setCritique,
    setFullText,
    setMeta,
  ]);

  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEYS.draft, fullText);
      } catch {
        /* ignore */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [enabled, fullText]);

  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEYS.brainstorm, brainstormText);
      } catch {
        /* ignore */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [enabled, brainstormText]);

  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(
          LOCAL_STORAGE_KEYS.chat,
          JSON.stringify(chatMessages),
        );
      } catch {
        /* ignore */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [enabled, chatMessages]);

  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      try {
        if (critique) {
          localStorage.setItem(
            LOCAL_STORAGE_KEYS.critique,
            JSON.stringify(critique),
          );
        } else {
          localStorage.removeItem(LOCAL_STORAGE_KEYS.critique);
        }
      } catch {
        /* ignore */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [enabled, critique]);

  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEYS.meta, JSON.stringify(meta));
      } catch {
        /* ignore */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [enabled, meta]);
}
