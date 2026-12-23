import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useToast } from '../components/Toast';
import { Button, EmptyState } from '../components/ui';
import { StarRating } from '../components/StarRating';
import { createReview, fetchConsultationReview } from '../lib/care-api';
import { ApiError } from '../lib/api';

export default function ReviewPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const cid = params.get('c');

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');

  const existing = useQuery({
    queryKey: ['review', cid],
    queryFn: ({ signal }) => fetchConsultationReview(cid ?? '', signal),
    enabled: !!cid,
  });

  const submit = useMutation({
    mutationFn: () => createReview(cid ?? '', { rating, comment: comment.trim() || undefined }),
    onSuccess: () => {
      toast.push('success', 'Thanks for the feedback! 💛');
      navigate('/me');
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'ALREADY_REVIEWED') {
        toast.push('info', 'You already reviewed this visit.');
        navigate('/me');
        return;
      }
      toast.push('error', e instanceof ApiError ? e.message : 'Could not submit review.');
    },
  });

  if (!cid) {
    return (
      <div className="card">
        <EmptyState emoji="⭐" title="No visit selected" note="Rate a visit from My Care → Past visits." />
      </div>
    );
  }

  if (existing.isPending) return <div className="skeleton" style={{ height: 180 }} />;

  const review = existing.data?.review ?? null;
  if (review) {
    return (
      <div className="card rate-card">
        <h1>Your review</h1>
        <StarRating value={review.rating} readOnly />
        {review.comment && <p className="rate-comment">“{review.comment}”</p>}
        <p className="muted">Submitted {new Date(review.createdAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}. Reviews can’t be edited.</p>
        <Button variant="ghost" onClick={() => navigate('/me')}>Back to My Care</Button>
      </div>
    );
  }

  return (
    <div className="card rate-card">
      <h1>How did it go?</h1>
      <p className="muted">Your rating helps other patients find great dermatologists.</p>
      <StarRating value={rating} onChange={setRating} />
      <label className="field">
        <span>Comment (optional)</span>
        <textarea
          className="input"
          rows={4}
          value={comment}
          maxLength={2000}
          placeholder="What was clear, caring, or could improve?"
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      <div className="row-between">
        <Button variant="ghost" onClick={() => navigate('/me')}>Cancel</Button>
        <Button loading={submit.isPending} disabled={rating < 1} onClick={() => submit.mutate()}>Submit review</Button>
      </div>
    </div>
  );
}
