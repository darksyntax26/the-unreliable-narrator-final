import { useEffect, useState } from 'react';
import { getDisplayInitials } from '../lib/profileValidation';

interface PlayerAvatarProps {
  displayName: string;
  username?: string | null;
  photoUrl?: string | null;
  online?: boolean | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<PlayerAvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[11px]',
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-16 w-16 text-lg',
};

const DOT_CLASSES: Record<NonNullable<PlayerAvatarProps['size']>, string> = {
  xs: 'h-2 w-2 border',
  sm: 'h-2.5 w-2.5 border',
  md: 'h-3 w-3 border-2',
  lg: 'h-3.5 w-3.5 border-2',
};

export function PlayerAvatar({
  displayName,
  username,
  photoUrl,
  online = null,
  size = 'md',
}: PlayerAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [photoUrl]);

  const showImg = Boolean(photoUrl && !failed);
  const initials = getDisplayInitials(displayName, username ?? displayName);

  return (
    <span className={`relative inline-flex shrink-0 ${SIZE_CLASSES[size]}`}>
      {showImg ? (
        <img
          src={photoUrl!}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full rounded-full border border-[#f5b841]/45 object-cover object-center"
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex h-full w-full items-center justify-center rounded-full border border-[#f5b841]/45 bg-[#1f2f4c] font-serif font-semibold text-[#fcd37d]"
        >
          {initials}
        </span>
      )}
      {online !== null && (
        <span
          title={online ? 'Online' : 'Offline'}
          aria-label={online ? 'Online' : 'Offline'}
          className={`absolute bottom-0 right-0 rounded-full border-[#060a12] ${DOT_CLASSES[size]} ${
            online ? 'bg-[#62a988]' : 'bg-[#6b6358]'
          }`}
        />
      )}
    </span>
  );
}
