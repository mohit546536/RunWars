import React, { useState, useEffect } from 'react';
import { View, Text, Image, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import {
  getGenderAvatarAsset,
  getResolvedAvatarSource,
  isUploadedImageAvatar,
} from '../utils/avatars';

export type AvatarGlowTone = 'green' | 'cyan' | 'gold' | 'purple' | 'pink' | 'silver' | 'bronze' | 'blue';

interface PlayerAvatarProps {
  name?: string;
  avatarUrl?: string | null;
  gender?: string | null;
  useImageAvatar?: boolean;
  size?: number;
  tone?: AvatarGlowTone;
  badgeText?: string;
  badgeColor?: string;
  badgeTextColor?: string;
  showCrown?: boolean;
  style?: StyleProp<ViewStyle>;
}

const TONE_MAP: Record<AvatarGlowTone, { ring: string; bg: string; text: string }> = {
  green: { ring: colors.neonGreen, bg: '#10210D', text: colors.neonGreen },
  cyan: { ring: colors.neonCyan, bg: '#0E2429', text: colors.neonCyan },
  gold: { ring: colors.gold, bg: '#221E12', text: colors.gold },
  purple: { ring: colors.purple, bg: '#1B152A', text: '#E9D5FF' },
  pink: { ring: colors.pink, bg: '#27141C', text: '#FDA4AF' },
  silver: { ring: '#CBD5E1', bg: '#181E20', text: '#E2E8F0' },
  bronze: { ring: '#FB923C', bg: '#261A13', text: '#FDBA74' },
  blue: { ring: colors.electricBlue, bg: '#101D2E', text: '#93C5FD' },
};

export function getInitialsFromName(name?: string): string {
  if (!name) return 'RW';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({
  name,
  avatarUrl,
  gender,
  useImageAvatar = true,
  size = 56,
  tone = 'cyan',
  badgeText,
  badgeColor,
  badgeTextColor,
  showCrown = false,
  style,
}) => {
  const palette = TONE_MAP[tone];
  const initials = getInitialsFromName(name);
  const badgeSize = Math.max(20, Math.round(size * 0.34));
  const [remoteFailed, setRemoteFailed] = useState(false);

  useEffect(() => {
    setRemoteFailed(false);
  }, [avatarUrl, gender]);

  const hasCustomImage = !remoteFailed && isUploadedImageAvatar(avatarUrl);
  const imageSource = hasCustomImage
    ? getResolvedAvatarSource(avatarUrl, gender)
    : useImageAvatar
      ? getGenderAvatarAsset(gender)
      : null;

  return (
    <View style={[styles.wrap, style]}>
      {showCrown ? (
        <View style={styles.crownWrap}>
          <Ionicons name="trophy" size={16} color={colors.gold} />
        </View>
      ) : null}

      <View
        style={[
          styles.ring,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderColor: palette.ring,
            backgroundColor: palette.bg,
            shadowColor: palette.ring,
          },
        ]}
      >
        {imageSource ? (
          <Image
            source={imageSource}
            onError={() => {
              if (hasCustomImage) {
                setRemoteFailed(true);
              }
            }}
            style={{
              width: size - 6,
              height: size - 6,
              borderRadius: (size - 6) / 2,
            }}
            resizeMode="cover"
          />
        ) : (
          <Text
            style={[
              styles.initials,
              {
                color: palette.text,
                fontSize: Math.max(13, Math.round(size * 0.34)),
              },
            ]}
          >
            {initials}
          </Text>
        )}
      </View>

      {badgeText ? (
        <View
          style={[
            styles.badge,
            {
              minWidth: badgeSize,
              height: badgeSize,
              borderRadius: badgeSize / 2,
              backgroundColor: badgeColor || palette.ring,
            },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              {
                color: badgeTextColor || '#050708',
                fontSize: Math.max(10, Math.round(badgeSize * 0.5)),
              },
            ]}
          >
            {badgeText}
          </Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  crownWrap: {
    marginBottom: 4,
    shadowColor: '#FFD447',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 8,
  },
  ring: {
    borderWidth: 2.5,
    justifyContent: 'center',
    alignItems: 'center',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.65,
    shadowRadius: 12,
    elevation: 6,
  },
  initials: {
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  badge: {
    position: 'absolute',
    bottom: -4,
    right: -2,
    paddingHorizontal: 5,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#050708',
  },
  badgeText: {
    fontWeight: '900',
  },
});
