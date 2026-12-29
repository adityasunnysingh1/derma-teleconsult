import { useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/Toast';
import { Button, EmptyState } from '../components/ui';
import { ChatThread } from '../components/ChatThread';
import { ChatComposer } from '../components/ChatComposer';
import { useChatThread } from '../lib/useChatThread';

export default function ChatPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const cid = params.get('c');

  const thread = useChatThread(cid, (msg) => toast.push('error', msg));
  const isDoctor = user?.role === 'DOCTOR';

  const endedRef = useRef(false);
  useEffect(() => {
    if (thread.chatOpen === false && !endedRef.current) {
      endedRef.current = true;
      toast.push('info', 'This consultation just ended.');
    }
  }, [thread.chatOpen, toast]);

  const counterparty = useMemo(() => {
    const other = thread.items.find((m) => m.senderId !== user?.id);
    if (!other) return null;
    return other.senderRole === 'DOCTOR' ? 'Your dermatologist' : 'Your patient';
  }, [thread.items, user]);

  if (!cid) {
    return (
      <div className="card">
        <EmptyState emoji="💬" title="No conversation selected" note="Open a chat from your inbox notification, or start a consultation first." action={<Button onClick={() => navigate('/')}>Browse doctors</Button>} />
      </div>
    );
  }

  return (
    <div className="chat-wrap card">
      <div className="chat-head">
        <button className="link back" onClick={() => navigate(-1)}>← Back</button>
        <div className="chat-head-id">
          <span className="chat-head-avatar" aria-hidden="true">{isDoctor ? '🧑‍⚕️' : '🩺'}</span>
          <div>
            <p className="chat-head-name">{counterparty ?? 'Consultation'}</p>
            <p className={`chat-head-status ${thread.chatOpen ? 'on' : 'off'}`}>
              {thread.chatOpen === true ? '● Live' : thread.chatOpen === false ? '○ Ended' : '…'}
            </p>
          </div>
        </div>
      </div>

      {thread.status === 'loading' && (
        <div className="chat-thread">
          {Array.from({ length: 4 }).map((_, i) => (<div key={i} className={i % 2 === 0 ? "chat-msg theirs" : "chat-msg mine"}><div className="px-skel" style={{ width: i % 2 === 0 ? 150 : 190, height: 40, borderRadius: 14 }} /></div>))}
        </div>
      )}

      {thread.status === 'error' && (
        <EmptyState emoji="⚠️" title="Couldn’t open this chat" note={thread.error ?? 'Try again.'} action={<Button variant="soft" onClick={thread.retry}>Retry</Button>} />
      )}

      {thread.status === 'ready' && (
        <>
          <ChatThread items={thread.items} />
          <ChatComposer
            open={thread.chatOpen === true}
            isDoctor={isDoctor}
            sending={thread.sending}
            attaching={thread.attaching}
            onSendText={(t) => void thread.sendText(t)}
            onSendFile={(f) => void thread.sendFile(f)}
            onRequestImages={(n) => void thread.requestImages(n)}
          />
        </>
      )}
    </div>
  );
}
