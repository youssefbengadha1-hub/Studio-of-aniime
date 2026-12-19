import { useEffect, useState } from 'react';
import { Film, Image as ImageIcon } from 'lucide-react';

interface MediaFrameProps {
  src?: string | null;
  videoSrc?: string | null;
  alt: string;
  aspectClass?: string;
  className?: string;
  showVideo?: boolean;
  label?: string;
}

export function MediaFrame({
  src,
  videoSrc,
  alt,
  aspectClass = 'aspect-video',
  className = '',
  showVideo = false,
  label,
}: MediaFrameProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  if (showVideo && videoSrc) {
    return (
      <div
        className={`relative overflow-hidden bg-[#0E1019] ${aspectClass} ${className}`}
      >
        <video
          src={videoSrc}
          poster={src ?? undefined}
          controls
          playsInline
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  if (src && !imgFailed) {
    return (
      <div
        className={`relative overflow-hidden bg-[#0E1019] ${aspectClass} ${className}`}
      >
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#171A2E] via-[#121526] to-[#1D1633] text-[#8E96B2] ${aspectClass} ${className}`}
    >
      <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03]">
        {showVideo ? <Film className="h-5 w-5 text-[#7C86B8]" /> : <ImageIcon className="h-5 w-5 text-[#7C86B8]" />}
      </div>
      <span className="max-w-[80%] truncate text-xs text-[#9CA3BD]">
        {label || alt || 'No visual rendered yet'}
      </span>
    </div>
  );
}
