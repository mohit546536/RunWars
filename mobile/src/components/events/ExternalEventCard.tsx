import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { GlowingCard } from '../GlowingCard';
import {
  IndiaEventRegistrationStatus,
  IndiaFitnessEvent,
  formatIndiaEventDateRange,
  formatVerifiedDate,
  isIndiaEventCancelled,
} from '../../services/indiaEventsService';

export function getExternalStatusBadgeMeta(status: IndiaEventRegistrationStatus): {
  label: string;
  bg: string;
  color: string;
  border: string;
  canRegister: boolean;
} {
  switch (status) {
    case 'open':
      return {
        label: 'OPEN',
        bg: colors.neonGreen,
        color: '#050708',
        border: '#B9FF7D',
        canRegister: true,
      };
    case 'upcoming':
      return {
        label: 'UPCOMING',
        bg: 'rgba(57, 140, 255, 0.9)',
        color: '#FFFFFF',
        border: 'rgba(147, 197, 253, 0.5)',
        canRegister: true,
      };
    case 'sold_out':
      return {
        label: 'SOLD OUT',
        bg: 'rgba(255, 212, 71, 0.16)',
        color: colors.gold,
        border: 'rgba(255, 212, 71, 0.4)',
        canRegister: false,
      };
    case 'closed':
      return {
        label: 'CLOSED',
        bg: 'rgba(156, 168, 173, 0.16)',
        color: colors.textSecondary,
        border: 'rgba(156, 168, 173, 0.35)',
        canRegister: false,
      };
    case 'cancelled':
      return {
        label: 'CANCELLED',
        bg: 'rgba(255, 84, 126, 0.18)',
        color: colors.pink,
        border: 'rgba(255, 84, 126, 0.48)',
        canRegister: false,
      };
    case 'unknown':
    default:
      return {
        label: 'CHECK SITE',
        bg: 'rgba(39, 232, 255, 0.14)',
        color: colors.neonCyan,
        border: 'rgba(39, 232, 255, 0.35)',
        canRegister: true,
      };
  }
}

export function getCategoryIcon(category: string, isVirtual?: boolean): keyof typeof Ionicons.glyphMap {
  const lower = category.toLowerCase();
  if (isVirtual || lower.includes('virtual')) return 'globe-outline';
  if (lower.includes('cycl') || lower.includes('bike')) return 'bicycle-outline';
  if (lower.includes('triathlon') || lower.includes('duathlon')) return 'medal-outline';
  if (lower.includes('trek') || lower.includes('trail') || lower.includes('adventure')) return 'trail-sign-outline';
  if (lower.includes('competition') || lower.includes('crossfit') || lower.includes('hyrox')) return 'barbell-outline';
  return 'footsteps-outline';
}

interface ExternalEventCardProps {
  event: IndiaFitnessEvent;
  isSaved: boolean;
  compact?: boolean;
  onPressDetails: (event: IndiaFitnessEvent) => void;
  onPressRegister: (event: IndiaFitnessEvent) => void;
  onToggleSave: (event: IndiaFitnessEvent) => void;
}

export const ExternalEventCard: React.FC<ExternalEventCardProps> = ({
  event,
  isSaved,
  compact = false,
  onPressDetails,
  onPressRegister,
  onToggleSave,
}) => {
  const [imgLoading, setImgLoading] = useState(Boolean(event.imageUrl));
  const [imgFailed, setImgFailed] = useState(false);

  const badge = getExternalStatusBadgeMeta(event.registrationStatus);
  const cancelled = isIndiaEventCancelled(event);
  const dateText = formatIndiaEventDateRange(event.date, event.endDate);
  const locationText = event.isVirtual
    ? 'Virtual • Anywhere in India'
    : [event.city, event.state].filter(Boolean).join(', ');
  const showImage = Boolean(event.imageUrl) && !imgFailed;

  return (
    <GlowingCard
      glow={cancelled ? 'pink' : event.featured ? 'green' : 'none'}
      style={[styles.card, compact && styles.cardCompact]}
    >
      {/* Image / Category Placeholder Banner */}
      <TouchableOpacity
        activeOpacity={0.88}
        onPress={() => onPressDetails(event)}
        style={[styles.mediaWrap, compact && styles.mediaWrapCompact]}
      >
        {showImage ? (
          <>
            <Image
              source={{ uri: event.imageUrl }}
              style={styles.mediaImage}
              resizeMode="cover"
              onLoadEnd={() => setImgLoading(false)}
              onError={() => {
                setImgLoading(false);
                setImgFailed(true);
              }}
            />
            {imgLoading && (
              <View style={styles.mediaLoader}>
                <ActivityIndicator size="small" color={colors.neonGreen} />
              </View>
            )}
          </>
        ) : (
          <View style={styles.placeholderBanner}>
            <View style={styles.placeholderIconCircle}>
              <Ionicons
                name={getCategoryIcon(event.category, event.isVirtual)}
                size={26}
                color={cancelled ? colors.pink : colors.neonGreen}
              />
            </View>
            <Text style={styles.placeholderCategory} numberOfLines={1}>
              {event.category}
            </Text>
          </View>
        )}

        {/* Top Badges Overlay */}
        <View style={styles.overlayRow}>
          <View
            style={[
              styles.statusPill,
              { backgroundColor: badge.bg, borderColor: badge.border },
            ]}
          >
            <Text style={[styles.statusText, { color: badge.color }]}>{badge.label}</Text>
          </View>

          <TouchableOpacity
            style={styles.bookmarkBtn}
            onPress={() => onToggleSave(event)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel={isSaved ? 'Remove from saved events' : 'Save event'}
          >
            <Ionicons
              name={isSaved ? 'bookmark' : 'bookmark-outline'}
              size={18}
              color={isSaved ? colors.neonGreen : '#FFFFFF'}
            />
          </TouchableOpacity>
        </View>
      </TouchableOpacity>

      {/* Metadata Row */}
      <View style={styles.metaChipRow}>
        <View style={styles.categoryChip}>
          <Text style={styles.categoryChipText} numberOfLines={1}>
            {event.category}
          </Text>
        </View>
        <View style={styles.verifiedChip}>
          <Ionicons name="checkmark-circle" size={12} color={colors.neonGreen} />
          <Text style={styles.verifiedChipText}>
            Verified {formatVerifiedDate(event.lastVerifiedAt)}
          </Text>
        </View>
      </View>

      {/* Title & Organizer */}
      <TouchableOpacity activeOpacity={0.85} onPress={() => onPressDetails(event)}>
        <Text style={styles.title} numberOfLines={2}>
          {event.name}
        </Text>
        <Text style={styles.organizer} numberOfLines={1}>
          By {event.organizer}
        </Text>
      </TouchableOpacity>

      {/* Key Info Rows */}
      <View style={styles.infoList}>
        <View style={styles.infoRow}>
          <Ionicons name="calendar-outline" size={14} color={colors.neonGreen} />
          <Text style={styles.infoText} numberOfLines={1}>
            {dateText}
          </Text>
        </View>
        <View style={styles.infoRow}>
          <Ionicons name="location-outline" size={14} color={colors.neonCyan} />
          <Text style={styles.infoText} numberOfLines={1}>
            {locationText}
          </Text>
        </View>
        <View style={styles.infoRowSplit}>
          <View style={styles.infoHalf}>
            <Ionicons name="speedometer-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.infoSub} numberOfLines={1}>
              {event.distance}
            </Text>
          </View>
          <View style={styles.infoHalf}>
            <Ionicons name="ticket-outline" size={13} color={colors.gold} />
            <Text style={[styles.infoSub, { color: colors.gold }]} numberOfLines={1}>
              {event.registrationFee}
            </Text>
          </View>
        </View>
      </View>

      {/* Actions */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={styles.detailsBtn}
          onPress={() => onPressDetails(event)}
          activeOpacity={0.82}
        >
          <Text style={styles.detailsBtnText}>View Details</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.registerBtn,
            !badge.canRegister && styles.registerBtnDisabled,
          ]}
          onPress={() => onPressRegister(event)}
          disabled={!badge.canRegister}
          activeOpacity={0.85}
          accessibilityLabel={`Register externally for ${event.name}`}
        >
          <Text
            style={[
              styles.registerBtnText,
              !badge.canRegister && styles.registerBtnTextDisabled,
            ]}
          >
            {cancelled ? 'Cancelled' : badge.canRegister ? 'Register Now' : badge.label}
          </Text>
          {badge.canRegister && (
            <Ionicons name="open-outline" size={14} color="#050708" />
          )}
        </TouchableOpacity>
      </View>
    </GlowingCard>
  );
};

const styles = StyleSheet.create({
  card: {
    padding: 14,
    overflow: 'hidden',
  },
  cardCompact: {
    width: 288,
  },
  mediaWrap: {
    width: '100%',
    height: 128,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#0A0F10',
    marginBottom: 11,
    position: 'relative',
    borderWidth: 1,
    borderColor: '#1E2829',
  },
  mediaWrapCompact: {
    height: 112,
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  mediaLoader: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(5, 7, 8, 0.55)',
  },
  placeholderBanner: {
    flex: 1,
    backgroundColor: '#0C1410',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  placeholderIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(95, 242, 24, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderCategory: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    paddingHorizontal: 14,
  },
  overlayRow: {
    position: 'absolute',
    top: 9,
    left: 9,
    right: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  bookmarkBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(5, 7, 8, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  categoryChip: {
    backgroundColor: 'rgba(167, 107, 255, 0.14)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: 150,
  },
  categoryChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.purple,
  },
  verifiedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(95, 242, 24, 0.1)',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  verifiedChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.neonGreen,
  },
  title: {
    fontSize: 16.5,
    fontWeight: '900',
    color: '#FFFFFF',
    lineHeight: 21,
  },
  organizer: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
    marginTop: 2,
    marginBottom: 10,
  },
  infoList: {
    gap: 6,
    marginBottom: 12,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  infoText: {
    fontSize: 12.5,
    color: '#DCE4E6',
    fontWeight: '600',
    flex: 1,
  },
  infoRowSplit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 1,
  },
  infoHalf: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  infoSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    fontWeight: '700',
    flex: 1,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailsBtn: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 999,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  registerBtn: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.neonGreen,
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  registerBtnDisabled: {
    backgroundColor: '#212A2B',
  },
  registerBtnText: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#050708',
  },
  registerBtnTextDisabled: {
    color: colors.textMuted,
  },
});
