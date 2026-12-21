import React, { useState, useEffect, useCallback } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../types/navigation';
import { colors, spacing } from '../../theme/colors';
import { GlowingCard } from '../../components/GlowingCard';
import { useAuth } from '../../context/AuthContext';
import {
  formatIndiaEventDateRange,
  formatVerifiedDate,
  isIndiaEventCancelled,
  listSavedIndiaEventIds,
  toggleSavedIndiaEvent,
} from '../../services/indiaEventsService';
import { openExternalUrl } from '../../utils/externalLink';
import {
  getCategoryIcon,
  getExternalStatusBadgeMeta,
} from '../../components/events/ExternalEventCard';

type Props = NativeStackScreenProps<RootStackParamList, 'ExternalEventDetail'>;

export const ExternalEventDetailScreen: React.FC<Props> = ({ route, navigation }) => {
  const { event } = route.params;
  const { user } = useAuth();
  const userId = String(user?.id || user?._id || 'anonymous');

  const [isSaved, setIsSaved] = useState(false);
  const [imgLoading, setImgLoading] = useState(Boolean(event.imageUrl));
  const [imgFailed, setImgFailed] = useState(false);

  const badge = getExternalStatusBadgeMeta(event.registrationStatus);
  const cancelled = isIndiaEventCancelled(event);
  const dateText = formatIndiaEventDateRange(event.date, event.endDate);
  const locationText = event.isVirtual
    ? 'Virtual • Participate from anywhere in India'
    : [event.city, event.state].filter(Boolean).join(', ');
  const showImage = Boolean(event.imageUrl) && !imgFailed;

  const loadSaved = useCallback(async () => {
    const ids = await listSavedIndiaEventIds(userId);
    setIsSaved(ids.includes(event.id));
  }, [event.id, userId]);

  useEffect(() => {
    loadSaved();
  }, [loadSaved]);

  const handleToggleSave = async () => {
    const next = await toggleSavedIndiaEvent(userId, event.id);
    setIsSaved(next.includes(event.id));
  };

  const handleRegisterNow = () => {
    if (!badge.canRegister) return;
    openExternalUrl(event.registrationUrl, {
      title: 'Open Official Registration',
      eventName: event.name,
    });
  };

  const handleOpenSource = () => {
    openExternalUrl(event.sourceUrl, {
      title: 'Open Verified Source',
      eventName: `${event.sourceName} listing`,
    });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.navBar}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.iconBtn}
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={21} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.navTitle} numberOfLines={1}>
          Event Details
        </Text>
        <TouchableOpacity
          onPress={handleToggleSave}
          style={styles.iconBtn}
          accessibilityLabel={isSaved ? 'Remove bookmark' : 'Bookmark event'}
        >
          <Ionicons
            name={isSaved ? 'bookmark' : 'bookmark-outline'}
            size={20}
            color={isSaved ? colors.neonGreen : '#FFFFFF'}
          />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <GlowingCard glow={cancelled ? 'pink' : 'green'} style={styles.heroCard}>
          <View style={styles.mediaWrap}>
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
              <View style={styles.placeholder}>
                <View style={styles.placeholderIconCircle}>
                  <Ionicons
                    name={getCategoryIcon(event.category, event.isVirtual)}
                    size={34}
                    color={cancelled ? colors.pink : colors.neonGreen}
                  />
                </View>
                <Text style={styles.placeholderText}>{event.category}</Text>
              </View>
            )}
          </View>

          <View style={styles.badgeRow}>
            <View
              style={[
                styles.statusPill,
                { backgroundColor: badge.bg, borderColor: badge.border },
              ]}
            >
              <Text style={[styles.statusText, { color: badge.color }]}>{badge.label}</Text>
            </View>
            <View style={styles.categoryChip}>
              <Text style={styles.categoryChipText}>{event.category}</Text>
            </View>
            <View style={styles.verifiedPill}>
              <Ionicons name="checkmark-circle" size={13} color={colors.neonGreen} />
              <Text style={styles.verifiedText}>
                Verified {formatVerifiedDate(event.lastVerifiedAt)}
              </Text>
            </View>
          </View>

          <Text style={styles.eventName}>{event.name}</Text>
          <Text style={styles.organizerLine}>Organized by {event.organizer}</Text>
          <Text style={styles.description}>{event.description}</Text>
        </GlowingCard>

        {/* Event Facts Card */}
        <GlowingCard style={styles.infoCard}>
          <Text style={styles.sectionTitle}>Key Information</Text>

          <View style={styles.factRow}>
            <Ionicons name="calendar-outline" size={17} color={colors.neonGreen} />
            <View style={styles.factTextWrap}>
              <Text style={styles.factLabel}>DATE</Text>
              <Text style={styles.factValue}>{dateText}</Text>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.factRow}>
            <Ionicons name="location-outline" size={17} color={colors.neonCyan} />
            <View style={styles.factTextWrap}>
              <Text style={styles.factLabel}>LOCATION</Text>
              <Text style={styles.factValue}>{locationText}</Text>
            </View>
          </View>

          {event.venue ? (
            <>
              <View style={styles.divider} />
              <View style={styles.factRow}>
                <Ionicons name="map-outline" size={17} color={colors.purple} />
                <View style={styles.factTextWrap}>
                  <Text style={styles.factLabel}>VENUE</Text>
                  <Text style={styles.factValue}>{event.venue}</Text>
                </View>
              </View>
            </>
          ) : null}

          <View style={styles.divider} />

          <View style={styles.factRow}>
            <Ionicons name="speedometer-outline" size={17} color={colors.neonGreen} />
            <View style={styles.factTextWrap}>
              <Text style={styles.factLabel}>DISTANCE / FORMAT</Text>
              <Text style={styles.factValue}>{event.distance}</Text>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.factRow}>
            <Ionicons name="ticket-outline" size={17} color={colors.gold} />
            <View style={styles.factTextWrap}>
              <Text style={styles.factLabel}>REGISTRATION FEE</Text>
              <Text style={[styles.factValue, { color: colors.gold }]}>
                {event.registrationFee}
              </Text>
            </View>
          </View>
        </GlowingCard>

        {/* Source Attribution & Freshness */}
        <GlowingCard style={styles.infoCard}>
          <Text style={styles.sectionTitle}>Source & Verification</Text>
          <View style={styles.sourceRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sourceName}>{event.sourceName}</Text>
              <Text style={styles.sourceMeta}>
                Last verified on {formatVerifiedDate(event.lastVerifiedAt)}
              </Text>
            </View>
            <TouchableOpacity style={styles.sourceLinkBtn} onPress={handleOpenSource}>
              <Text style={styles.sourceLinkText}>Source</Text>
              <Ionicons name="open-outline" size={14} color={colors.neonGreen} />
            </TouchableOpacity>
          </View>
        </GlowingCard>

        {/* Mandatory Disclaimer */}
        <View style={styles.disclaimerBox}>
          <Ionicons name="information-circle-outline" size={18} color={colors.gold} />
          <Text style={styles.disclaimerText}>
            External event. Confirm current availability, registration slots, fees and event details on the organizer's official website.
          </Text>
        </View>

        {/* External Registration Button */}
        <TouchableOpacity
          style={[styles.registerCta, !badge.canRegister && styles.registerCtaDisabled]}
          onPress={handleRegisterNow}
          disabled={!badge.canRegister}
          activeOpacity={0.86}
        >
          <Text
            style={[
              styles.registerCtaText,
              !badge.canRegister && styles.registerCtaTextDisabled,
            ]}
          >
            {cancelled
              ? 'Event Cancelled'
              : badge.canRegister
                ? 'Register Now on Official Site'
                : `Registration ${badge.label}`}
          </Text>
          {badge.canRegister && (
            <Ionicons name="open-outline" size={17} color="#050708" />
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#FFFFFF',
    flex: 1,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  scrollContent: {
    padding: spacing.md,
    paddingBottom: 38,
    gap: 14,
  },
  heroCard: {
    padding: 16,
  },
  mediaWrap: {
    width: '100%',
    height: 184,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#0A0F10',
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#1E2829',
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  mediaLoader: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(5, 7, 8, 0.5)',
  },
  placeholder: {
    flex: 1,
    backgroundColor: '#0C1410',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  placeholderIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(95, 242, 24, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textSecondary,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginBottom: 10,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusText: {
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  categoryChip: {
    backgroundColor: 'rgba(167, 107, 255, 0.16)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  categoryChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.purple,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(95, 242, 24, 0.12)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  verifiedText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.neonGreen,
  },
  eventName: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
    lineHeight: 28,
    marginBottom: 4,
  },
  organizerLine: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.neonGreen,
    marginBottom: 10,
  },
  description: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.textSecondary,
  },
  infoCard: {
    padding: 16,
    gap: 10,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FFFFFF',
    marginBottom: 2,
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  factTextWrap: {
    flex: 1,
  },
  factLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.7,
  },
  factValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.surfaceBorder,
  },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sourceName: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  sourceMeta: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  sourceLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(95, 242, 24, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.36)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  sourceLinkText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.neonGreen,
  },
  disclaimerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    backgroundColor: 'rgba(255, 212, 71, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 212, 71, 0.32)',
    borderRadius: 14,
    padding: 12,
  },
  disclaimerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: '#F5E4A8',
  },
  registerCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.neonGreen,
    borderRadius: 999,
    paddingVertical: 15,
  },
  registerCtaDisabled: {
    backgroundColor: '#212A2B',
  },
  registerCtaText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#050708',
  },
  registerCtaTextDisabled: {
    color: colors.textMuted,
  },
});
