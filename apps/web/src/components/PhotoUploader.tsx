import { useRef, useState } from 'react';
import { IMAGE_LIMITS } from '@derma/contracts';
import { useToast } from './Toast';
import { useAuthedBlob } from '../hooks/useAuthedBlob';
import { deleteImage, uploadAssessmentImage } from '../lib/care-api';
import type { ImageDto } from '../lib/care-api';
import { IMAGE_KINDS } from '../lib/intake';
import { ApiError } from '../lib/api';

function Thumb({ img, onRemove }: { img: ImageDto; onRemove: () => void }) {
  const { href, error } = useAuthedBlob(img.thumbnailUrl, 'thumbnail');
  return (
    <div className="photo-cell">
      {href ? <img src={href} alt={img.kind} className="photo-thumb" /> : <div className="photo-thumb skeleton" />}
      {error && <span className="photo-bad">✕</span>}
      <span className="photo-kind">{img.kind}</span>
      <button className="photo-remove" onClick={onRemove} aria-label="Remove photo">🗑</button>
    </div>
  );
}

interface Props {
  assessmentId: string;
  images: ImageDto[];
  onAdded: (img: ImageDto) => void;
  onRemoved: (id: string) => void;
}

export function PhotoUploader({ assessmentId, images, onAdded, onRemoved }: Props) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<string>('FRONT');
  const [busy, setBusy] = useState(false);

  const full = images.length >= IMAGE_LIMITS.MAX_PER_ASSESSMENT;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > IMAGE_LIMITS.MAX_BYTES) {
      toast.push('error', 'Image is too large (max 8 MB).');
      return;
    }
    setBusy(true);
    try {
      const res = await uploadAssessmentImage(assessmentId, kind, file);
      onAdded(res);
      if (res.deduplicated) toast.push('info', 'That exact photo was already uploaded.');
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Upload failed.';
      toast.push('error', msg);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const remove = async (id: string) => {
    try {
      await deleteImage(id);
      onRemoved(id);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Could not remove photo.';
      toast.push('error', msg);
    }
  };

  return (
    <div className="uploader">
      <div className="uploader-kinds">
        {IMAGE_KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            className={`chip ${kind === k.value ? 'active' : ''}`}
            onClick={() => setKind(k.value)}
            title={k.hint}
          >
            {k.label}
          </button>
        ))}
      </div>
      <p className="muted uploader-count">
        {images.length} / {IMAGE_LIMITS.MAX_PER_ASSESSMENT} photos
      </p>
      <div className="photo-grid">
        {images.map((img) => (
          <Thumb key={img.id} img={img} onRemove={() => void remove(img.id)} />
        ))}
        {!full && (
          <button className="photo-add" onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy ? 'Uploading…' : '＋ Add photo'}
          </button>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => void pick(e.target.files?.[0])}
      />
    </div>
  );
}
