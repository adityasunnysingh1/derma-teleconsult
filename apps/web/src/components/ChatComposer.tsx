import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { CHAT_LIMITS } from '@derma/contracts';
import { Button } from './ui';

interface ComposerProps {
  open: boolean;
  isDoctor: boolean;
  sending: boolean;
  attaching: boolean;
  onRequestImages: (note: string) => void;
  onSendText: (text: string) => void;
  onSendFile: (file: File) => void;
}

export function ChatComposer({ open, isDoctor, sending, attaching, onRequestImages, onSendText, onSendFile }: ComposerProps) {
  const [text, setText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) {
    return (
      <div className="chat-closed">
        <span className="chat-closed-icon" aria-hidden="true">🔒</span>
        <div>
          <p className="chat-closed-title">This consultation has ended</p>
          <p className="muted">The chat is read-only now. Your prescription and history stay available.</p>
        </div>
      </div>
    );
  }

  const tooLong = text.length > CHAT_LIMITS.MAX_TEXT;
  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed || tooLong || sending) return;
    onSendText(trimmed);
    setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };
  const onPick = (file: File | undefined) => {
    if (file) onSendFile(file);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <div className="chat-composer">
      {isDoctor && (
        <button className="chat-req-img" onClick={() => onRequestImages(text.trim())} disabled={attaching || sending}>
          📷 Request photos
        </button>
      )}
      <div className="chat-input-row">
        <button className="chat-attach-btn" onClick={() => fileRef.current?.click()} disabled={attaching} aria-label="Attach photo or PDF">
          ＋
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          hidden
          onChange={(e) => onPick(e.target.files?.[0])}
        />
        <textarea
          className="chat-textarea"
          value={text}
          placeholder={isDoctor ? 'Message the patient… (Enter to send, Shift+Enter for newline)' : 'Message your doctor… (Enter to send)'}
          rows={1}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          disabled={sending}
        />
        <Button onClick={submit} loading={sending} disabled={!text.trim() || tooLong}>Send</Button>
      </div>
      {tooLong && <p className="error">Message is too long (max {CHAT_LIMITS.MAX_TEXT} characters).</p>}
      {attaching && <p className="hint">Uploading attachment…</p>}
    </div>
  );
}
