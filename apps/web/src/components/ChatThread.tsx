import { useAuth } from '../lib/auth';
import { classifyKind, dayHeading, sameDay } from '../lib/chat-format';
import type { ChatMsg } from '../lib/chat-api';
import { useAuthedBlob, openAttachmentOriginal } from '../hooks/useAuthedBlob';
import { relativeTime } from '../lib/inbox-format';

function ImageBubble({ url }: { url: string }) {
  const { href, error } = useAuthedBlob(url, 'thumbnail');
  if (error) return <p className="chat-attach-error">Couldn’t load photo</p>;
  if (!href) return <div className="chat-img-skel" />;
  return (
    <button className="chat-img-btn" onClick={() => void openAttachmentOriginal(url).catch(() => undefined)} aria-label="Open full photo">
      <img className="chat-img" src={href} alt="Attachment" loading="lazy" />
    </button>
  );
}

function DocumentBubble({ url, name }: { url: string; name?: string | null }) {
  return (
    <button className="chat-doc" onClick={() => void openAttachmentOriginal(url).catch(() => undefined)}>
      <span className="chat-doc-icon" aria-hidden="true">📄</span>
      <span className="chat-doc-label">{name ?? 'Document'}</span>
      <span className="chat-doc-open">Open ↗</span>
    </button>
  );
}

function Row({ m, mine }: { m: ChatMsg; mine: boolean }) {
  if (m.kind === 'IMAGE_REQUEST') {
    return (
      <div className="chat-sys">
        <span className="chat-sys-icon" aria-hidden="true">📷</span>
        <span>Your doctor requested photos{m.body ? `: ${m.body}` : '.'}</span>
      </div>
    );
  }
  return (
    <div className={`chat-msg ${mine ? 'mine' : 'theirs'}`}>
      <div className="chat-bubble">
        {m.kind === 'TEXT' && <p className="chat-text">{m.body}</p>}
        {m.kind === 'IMAGE' && m.attachmentUrl && <ImageBubble url={m.attachmentUrl} />}
        {m.kind === 'DOCUMENT' && m.attachmentUrl && <DocumentBubble url={m.attachmentUrl} name={m.body} />}
        {m.kind !== 'TEXT' && !m.attachmentUrl && <span className="chat-pending">{classifyKind(m.kind).icon} Sending…</span>}
      </div>
      <span className="chat-meta">{relativeTime(m.createdAt)}</span>
    </div>
  );
}

export function ChatThread({ items }: { items: ChatMsg[] }) {
  const { user } = useAuth();
  if (items.length === 0) {
    return (
      <div className="chat-empty">
        <span className="empty-emoji" aria-hidden="true">💬</span>
        <p>No messages yet. Say hello to get the consultation started.</p>
      </div>
    );
  }
  return (
    <div className="chat-thread" role="log" aria-live="polite">
      {items.map((m, i) => {
        const prev = items[i - 1];
        const showDay = !prev || !sameDay(prev.createdAt, m.createdAt);
        const mine = !!user && m.senderId === user.id;
        return (
          <div key={m.id} className="chat-row-wrap">
            {showDay && <div className="chat-day">{dayHeading(m.createdAt)}</div>}
            <Row m={m} mine={mine} />
          </div>
        );
      })}
    </div>
  );
}
