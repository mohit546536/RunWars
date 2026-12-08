import { Image, ImageSourcePropType } from 'react-native';

export const VALID_GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'] as const;
export type UserGender = (typeof VALID_GENDERS)[number];

export const AVATAR_ASSETS = {
  male: require('../../assets/images/avatar-male.jpg'),
  female: require('../../assets/images/avatar-female.jpg'),
  neutral: require('../../assets/images/avatar-neutral.jpg'),
};

export function isValidUserGender(value: unknown): value is UserGender {
  return typeof value === 'string' && VALID_GENDERS.includes(value as UserGender);
}

/**
 * Returns true only when avatarUrl points to an actual image resource (URL, data URI, or local image file),
 * ignoring legacy non-image preset icon tokens such as "runner-blue".
 */
export function isUploadedImageAvatar(avatarUrl?: string | null): boolean {
  if (!avatarUrl || typeof avatarUrl !== 'string') return false;
  const trimmed = avatarUrl.trim();
  if (!trimmed) return false;
  return /^(https?:\/\/|data:image\/|file:\/\/|content:\/\/|\/)/i.test(trimmed);
}

export function getGenderAvatarAsset(gender?: string | null): ImageSourcePropType {
  if (gender === 'Male') return AVATAR_ASSETS.male;
  if (gender === 'Female') return AVATAR_ASSETS.female;
  return AVATAR_ASSETS.neutral;
}

export function getResolvedAvatarSource(
  avatarUrl?: string | null,
  gender?: string | null
): ImageSourcePropType {
  if (isUploadedImageAvatar(avatarUrl)) {
    return { uri: avatarUrl!.trim() };
  }
  return getGenderAvatarAsset(gender);
}

export function getGenderAvatarWebUri(gender?: string | null): string | null {
  const asset = getGenderAvatarAsset(gender);
  if (typeof asset === 'string') {
    return asset;
  }
  if (asset && typeof asset === 'object' && 'uri' in asset && typeof (asset as any).uri === 'string') {
    return (asset as any).uri;
  }
  if (asset && typeof asset === 'object' && 'default' in asset && typeof (asset as any).default === 'string') {
    return (asset as any).default;
  }
  try {
    const resolved = Image.resolveAssetSource?.(asset);
    if (resolved?.uri) return resolved.uri;
  } catch {
    // ignore if unavailable
  }
  return null;
}

/**
 * Resolves a browser-loadable image URI string for HTML-based Web Leaflet markers.
 */
export function getResolvedAvatarWebUri(
  avatarUrl?: string | null,
  gender?: string | null
): string | null {
  if (isUploadedImageAvatar(avatarUrl)) {
    return avatarUrl!.trim();
  }
  return getGenderAvatarWebUri(gender);
}
