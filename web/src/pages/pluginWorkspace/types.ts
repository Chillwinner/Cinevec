export type ChatEntry = {
  id: string;
  title: string;
  username?: string;
  kind?: string;
  unread?: number;
  platform?: string;
  media_count?: number;
  photo_count?: number;
  video_count?: number;
};

export type AuthState = {
  authenticated: boolean;
  account?: string;
  qr_data_url?: string;
  need_code?: boolean;
  need_2fa?: boolean;
  phone_code_hash?: string;
  message?: string;
};

export type CloudFolder = {
  name: string;
  path: string;
};

export type CloudMediaItem = {
  ref_id: string;
  name: string;
  path: string;
  kind: "video" | "image";
  size_bytes?: number | null;
  duration_seconds?: number | null;
  thumb_url?: string | null;
  thumb_is_proxy?: boolean;
  modified?: string | null;
  already_imported?: boolean;
};

export type CloudFavorite = {
  path: string;
  label: string;
};

export type CloudMediaTileProps = {
  item: CloudMediaItem;
  idx: number;
  picked: boolean;
  resolvedThumb: string | null;
  broken: boolean;
  importedLabel: string;
  onToggle: (refId: string, idx: number, shiftKey: boolean) => void;
  onThumbError: (refId: string) => void;
};
