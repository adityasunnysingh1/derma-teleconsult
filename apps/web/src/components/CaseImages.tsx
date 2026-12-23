import { useAuthedBlob, openAttachmentOriginal } from '../hooks/useAuthedBlob';
import type { CaseImage } from '../lib/doctor-api';
import { concernLabel } from '../lib/doctor-format';

function ImgCell({ img }: { img: CaseImage }) {
  const { href, error } = useAuthedBlob(img.thumbnailUrl, 'thumbnail');
  return (
    <div className="case-img-cell">
      {href ? (
        <button className="case-img-btn" onClick={() => void openAttachmentOriginal(img.contentUrl).catch(() => undefined)}>
          <img src={href} alt={concernLabel(img.kind)} className="case-img" loading="lazy" />
        </button>
      ) : error ? (
        <div className="case-img-err">✕</div>
      ) : (
        <div className="case-img-skel" />
      )}
      <span className="case-img-kind">{img.kind}</span>
    </div>
  );
}

export function CaseImages({ images }: { images: CaseImage[] }) {
  if (images.length === 0) return null;
  return (
    <div className="case-images">
      <h3>Skin Photos ({images.length})</h3>
      <div className="case-img-grid">
        {images.map((img) => <ImgCell key={img.id} img={img} />)}
      </div>
    </div>
  );
}
