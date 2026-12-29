import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/Toast';
import { Button, EmptyState } from '../components/ui';
import {
  fetchInbox,
  markRead as apiMarkRead,
  readAll as apiReadAll,
} from '../lib/inbox-api';
import type { InboxItem, InboxListResult, UnreadResult } from '../lib/inbox-api';
import { formatPayloadBody, relativeTime, resolveTemplate } from '../lib/inbox-format';
import { deepLinkHref, deepLinkLabel, resolveDeepLink } from '../lib/deep-link';

const PAGE_SIZE = 20;

export default function InboxPage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);

  const filter = { unreadOnly, page, pageSize: PAGE_SIZE };
  const filterRef = useRef(filter);
  filterRef.current = filter;

  const listQuery = useQuery({
    queryKey: ['inbox', filter],
    queryFn: ({ signal }) => fetchInbox(filter, signal),
    placeholderData: (prev) => prev,
    staleTime: 30_000,
    enabled: !!user,
  });

  const markReadMut = useMutation({
    mutationFn: (id: string) => apiMarkRead(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['inbox'] });
      await queryClient.cancelQueries({ queryKey: ['unread'] });
      const f = filterRef.current;
      const key = ['inbox', f];
      const prevList = queryClient.getQueryData<InboxListResult>(key);
      const prevUnread = queryClient.getQueryData<UnreadResult>(['unread']);
      if (prevList) {
        const nowIso = new Date().toISOString();
        let items: InboxItem[];
        let total = prevList.total;
        if (f.unreadOnly) {
          items = prevList.items.filter((it) => it.id !== id);
          total = Math.max(0, prevList.total - 1);
        } else {
          items = prevList.items.map((it) =>
            it.id === id && it.readAt === null ? { ...it, readAt: nowIso } : it,
          );
        }
        queryClient.setQueryData<InboxListResult>(key, {
          ...prevList,
          items,
          total,
          unread: Math.max(0, prevList.unread - 1),
        });
      }
      if (prevUnread) {
        queryClient.setQueryData<UnreadResult>(['unread'], { unread: Math.max(0, prevUnread.unread - 1) });
      }
      return { key, prevList, prevUnread };
    },
    onError: (_e, _id, ctx) => {
      if (ctx?.prevList) queryClient.setQueryData(ctx.key, ctx.prevList);
      if (ctx?.prevUnread) queryClient.setQueryData(['unread'], ctx.prevUnread);
      toast.push('error', 'Could not mark as read.');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['unread'] });
    },
  });

  const readAllMut = useMutation({
    mutationFn: () => apiReadAll(),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['inbox'] });
      await queryClient.cancelQueries({ queryKey: ['unread'] });
      const f = filterRef.current;
      const key = ['inbox', f];
      const prevList = queryClient.getQueryData<InboxListResult>(key);
      const prevUnread = queryClient.getQueryData<UnreadResult>(['unread']);
      const nowIso = new Date().toISOString();
      if (prevList) {
        const items = f.unreadOnly
          ? []
          : prevList.items.map((it) => (it.readAt === null ? { ...it, readAt: nowIso } : it));
        const total = f.unreadOnly ? 0 : prevList.total;
        queryClient.setQueryData<InboxListResult>(key, { ...prevList, items, total, unread: 0 });
      }
      queryClient.setQueryData<UnreadResult>(['unread'], { unread: 0 });
      return { key, prevList, prevUnread };
    },
    onSuccess: (res) => {
      toast.push('success', res.updated > 0 ? `Marked ${res.updated} as read.` : 'Everything was already read.');
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prevList) queryClient.setQueryData(ctx.key, ctx.prevList);
      if (ctx?.prevUnread) queryClient.setQueryData(['unread'], ctx.prevUnread);
      toast.push('error', 'Could not mark all as read.');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['inbox'] });
      queryClient.invalidateQueries({ queryKey: ['unread'] });
    },
  });

  const unread = listQuery.data?.unread ?? 0;
  const total = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const switchFilter = (next: boolean) => {
    setUnreadOnly(next);
    setPage(1);
  };

  return (
    <div className="card">
      <div className="inbox-head">
        <div>
          <p className="px-eyebrow">Bookings, chats and prescriptions</p>
          <h1>Inbox</h1>
          <p className="muted">{unread > 0 ? `${unread} unread` : 'All caught up'}</p>
        </div>
        <div className="inbox-actions">
          <div className="seg" role="tablist" aria-label="Filter notifications">
            <button className={`seg-btn ${!unreadOnly ? 'active' : ''}`} role="tab" aria-selected={!unreadOnly} onClick={() => switchFilter(false)}>
              All
            </button>
            <button className={`seg-btn ${unreadOnly ? 'active' : ''}`} role="tab" aria-selected={unreadOnly} onClick={() => switchFilter(true)}>
              Unread
            </button>
          </div>
          <Button
            variant="soft"
            loading={readAllMut.isPending}
            disabled={unread === 0}
            onClick={() => readAllMut.mutate()}
          >
            Mark all read
          </Button>
        </div>
      </div>

      {listQuery.isPending && (
        <div className="notif-list">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton-row" />
          ))}
        </div>
      )}

      {listQuery.isError && (
        <EmptyState
          emoji="⚠️"
          title="Couldn't load your inbox"
          note="Check your connection and try again."
          action={<Button variant="soft" onClick={() => listQuery.refetch()}>Retry</Button>}
        />
      )}

      {listQuery.data && listQuery.data.items.length === 0 && (
        <EmptyState
          emoji={unreadOnly ? '🎉' : '📭'}
          title={unreadOnly ? 'No unread notifications' : 'Your inbox is empty'}
          note={unreadOnly ? 'You are all caught up.' : 'Updates about bookings, chats and prescriptions will appear here.'}
        />
      )}

      {listQuery.data && listQuery.data.items.length > 0 && (
        <>
          <div className="notif-list">
            {listQuery.data.items.map((it) => {
              const meta = resolveTemplate(it.template);
              const isUnread = it.readAt === null;
              const body = formatPayloadBody(it.payload);
              const link = resolveDeepLink(it.payload);
              return (
                <div
                  key={it.id}
                  className={`notif-row ${isUnread ? 'unread' : ''}`}
                  role={isUnread ? 'button' : undefined}
                  tabIndex={isUnread ? 0 : undefined}
                  aria-label={isUnread ? `Mark as read: ${meta.title}` : undefined}
                  onClick={isUnread ? () => markReadMut.mutate(it.id) : undefined}
                  onKeyDown={
                    isUnread
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            markReadMut.mutate(it.id);
                          }
                        }
                      : undefined
                  }
                >
                  <span className="notif-rail" aria-hidden="true" />
                  <span className={`notif-emoji tone-${meta.tone}`} aria-hidden="true">
                    {meta.emoji}
                  </span>
                  <div className="notif-main">
                    <div className="notif-top">
                      <p className="notif-title">{meta.title}</p>
                      <span className="notif-time">{relativeTime(it.createdAt)}</span>
                    </div>
                    {body && <p className="notif-body">{body}</p>}
                    {link && (
                      <button
                        className="notif-chat-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isUnread) markReadMut.mutate(it.id);
                          navigate(deepLinkHref(link));
                        }}
                      >
                        {deepLinkLabel(link)}
                      </button>
                    )}
                    {!isUnread && <span className="notif-read-flag">Read</span>}
                  </div>
                  {isUnread && <span className="notif-dot" aria-hidden="true" />}
                </div>
              );
            })}
          </div>

          <div className="inbox-foot">
            <button className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              ← Prev
            </button>
            <span className="page-info">
              Page {page} of {totalPages} ({total})
            </span>
            <button
              className="btn btn-ghost"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next →
            </button>
          </div>
        </>
      )}
    </div>
  );
}
