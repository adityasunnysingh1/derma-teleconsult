import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from './auth';
import { ApiError } from './api';
import { fetchMessages, requestImages as apiRequestImages, sendAttachment as apiSendAttachment, sendText as apiSendText } from './chat-api';
import type { ChatMsg } from './chat-api';
import { mergeMessages, nextCursor, validateAttachmentClient } from './chat-format';

const POLL_MS = 6000;

function errMsg(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

export interface ChatThreadState {
  items: ChatMsg[];
  chatOpen: boolean | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  sending: boolean;
  attaching: boolean;
  sendText: (text: string) => Promise<void>;
  sendFile: (file: File) => Promise<void>;
  requestImages: (note: string) => Promise<void>;
  retry: () => void;
}

export function useChatThread(consultationId: string | null, onError: (msg: string) => void): ChatThreadState {
  const { user } = useAuth();
  const [items, setItems] = useState<ChatMsg[]>([]);
  const [chatOpen, setChatOpen] = useState<boolean | null>(null);
  const [status, setStatus] = useState<ChatThreadState['status']>('idle');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [attaching, setAttaching] = useState(false);

  const cursorRef = useRef<string | undefined>(undefined);
  const loadedRef = useRef<string | null>(null);
  const reloadTick = useRef(0);
  const [, force] = useState(0);

  const load = useCallback(async (cid: string) => {
    setStatus('loading');
    setError(null);
    try {
      const r = await fetchMessages(cid, { limit: 100 });
      setItems(r.items);
      setChatOpen(r.chatOpen);
      cursorRef.current = nextCursor(r.items);
      loadedRef.current = cid;
      setStatus('ready');
    } catch (e) {
      setError(errMsg(e, 'Could not load this conversation.'));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    if (!consultationId) {
      setItems([]); setChatOpen(null); setStatus('idle'); setError(null);
      cursorRef.current = undefined; loadedRef.current = null;
      return;
    }
    if (loadedRef.current === consultationId) return;
    void load(consultationId);
  }, [consultationId, load]);

  // Poll only while open + tab visible (respects throttler + avoids audit spam).
  useEffect(() => {
    if (!consultationId || chatOpen !== true) return;
    let timer: number | undefined;
    const tick = async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      try {
        const r = await fetchMessages(consultationId, { after: cursorRef.current, limit: 100 });
        if (r.items.length > 0) {
          setItems((prev) => mergeMessages(prev, r.items));
          cursorRef.current = nextCursor(mergeMessages([], r.items)) ?? cursorRef.current;
        }
        setChatOpen(r.chatOpen);
      } catch {
        // transient network error: keep last state, retry on next tick
      }
    };
    const start = () => { if (!timer) timer = window.setInterval(tick, POLL_MS); };
    const stop = () => { if (timer) { window.clearInterval(timer); timer = undefined; } };
    const onVis = () => (document.visibilityState === 'visible' ? start() : stop());
    if (typeof document === 'undefined' || document.visibilityState === 'visible') start();
    document?.addEventListener('visibilitychange', onVis);
    return () => { stop(); document?.removeEventListener('visibilitychange', onVis); };
  }, [consultationId, chatOpen, reloadTick.current]);

  const appendOptimistic = (temp: ChatMsg) => setItems((prev) => [...prev, temp]);
  const settleOptimistic = (tempId: string, real: ChatMsg) =>
    setItems((prev) => {
      const merged = mergeMessages(prev.filter((m) => m.id !== tempId), [real]);
      cursorRef.current = nextCursor(merged) ?? cursorRef.current;
      return merged;
    });
  const dropOptimistic = (tempId: string) => setItems((prev) => prev.filter((m) => m.id !== tempId));

  const tempMsg = (kind: ChatMsg['kind'], body: string | null): ChatMsg => ({
    id: `tmp_${Math.random().toString(36).slice(2)}`,
    consultationId: consultationId ?? '',
    senderId: user?.id ?? '',
    senderRole: user?.role ?? 'PATIENT',
    kind,
    body,
    attachmentId: null,
    createdAt: new Date().toISOString(),
    attachmentUrl: null,
  });

  const sendText = useCallback(async (text: string) => {
    if (!consultationId) return;
    const temp = tempMsg('TEXT', text);
    appendOptimistic(temp);
    setSending(true);
    try {
      const real = await apiSendText(consultationId, text);
      settleOptimistic(temp.id, real);
    } catch (e) {
      dropOptimistic(temp.id);
      onError(errMsg(e, 'Could not send message.'));
    } finally {
      setSending(false);
    }
  }, [consultationId, user, onError]);

  const sendFile = useCallback(async (file: File) => {
    if (!consultationId) return;
    const check = validateAttachmentClient({ name: file.name, size: file.size, type: file.type });
    if (!check.ok) { onError(check.error ?? 'Unsupported file.'); return; }
    const kind: ChatMsg['kind'] = file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? 'DOCUMENT' : 'IMAGE';
    const temp = tempMsg(kind, kind === 'DOCUMENT' ? file.name : null);
    appendOptimistic(temp);
    setAttaching(true);
    try {
      const real = await apiSendAttachment(consultationId, file);
      settleOptimistic(temp.id, real);
    } catch (e) {
      dropOptimistic(temp.id);
      onError(errMsg(e, 'Upload failed.'));
    } finally {
      setAttaching(false);
    }
  }, [consultationId, user, onError]);

  const requestImages = useCallback(async (note: string) => {
    if (!consultationId) return;
    setSending(true);
    try {
      const real = await apiRequestImages(consultationId, note || undefined);
      setItems((prev) => {
        const merged = mergeMessages(prev, [real]);
        cursorRef.current = nextCursor(merged) ?? cursorRef.current;
        return merged;
      });
    } catch (e) {
      onError(errMsg(e, 'Could not request photos.'));
    } finally {
      setSending(false);
    }
  }, [consultationId, onError]);

  const retry = useCallback(() => {
    if (!consultationId) return;
    loadedRef.current = null;
    reloadTick.current += 1;
    force((n) => n + 1);
    void load(consultationId);
  }, [consultationId, load]);

  return { items, chatOpen, status, error, sending, attaching, sendText, sendFile, requestImages, retry };
}
