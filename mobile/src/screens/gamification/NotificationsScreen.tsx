import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../types/navigation';
import { colors, spacing } from '../../theme/colors';
import { GlowingCard } from '../../components/GlowingCard';
import { useAuth } from '../../context/AuthContext';
import { notificationsApi, NotificationRecord } from '../../services/api';
import { formatDateTime } from '../../utils/eventFormat';

type Props = NativeStackScreenProps<RootStackParamList, 'Notifications'>;

function getNotificationIcon(type: string): { name: keyof typeof Ionicons.glyphMap; color: string } {
  switch (type) {
    case 'POINTS_AWARDED':
      return { name: 'star', color: colors.gold };
    case 'CHALLENGE_COMPLETED':
      return { name: 'trophy', color: '#22C55E' };
    case 'PROGRESS_MILESTONE':
      return { name: 'trending-up', color: colors.neonCyan };
    case 'EVENT_PUBLISHED':
      return { name: 'megaphone', color: colors.purple };
    case 'REGISTRATION_SUCCESS':
      return { name: 'checkmark-circle', color: colors.neonCyan };
    case 'EVENT_ENDING_SOON':
    case 'EVENT_STARTING_SOON':
      return { name: 'time', color: colors.gold };
    case 'EVENT_EXPIRED':
    default:
      return { name: 'notifications', color: colors.textSecondary };
  }
}

export const NotificationsScreen: React.FC<Props> = ({ navigation }) => {
  const { token } = useAuth();
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      setErrorMsg(null);
      const res = await notificationsApi.getNotifications(token);
      setItems(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load notifications.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const handleMarkAllRead = async () => {
    if (!token) return;
    try {
      await notificationsApi.markAllRead(token);
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      console.warn('[Notifications] Mark all read error:', err);
    }
  };

  const handlePressItem = async (item: NotificationRecord) => {
    if (token && !item.isRead) {
      notificationsApi.markRead(token, item.id).catch(() => {});
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    if (item.eventId) {
      navigation.navigate('EventDetail', { eventId: item.eventId });
    }
  };

  const renderItem = ({ item }: { item: NotificationRecord }) => {
    const iconMeta = getNotificationIcon(item.type);
    return (
      <TouchableOpacity activeOpacity={0.85} onPress={() => handlePressItem(item)}>
        <GlowingCard
          glow={!item.isRead ? 'cyan' : 'none'}
          style={[styles.card, !item.isRead && styles.unreadCard]}
        >
          <View style={styles.iconBox}>
            <Ionicons name={iconMeta.name} size={19} color={iconMeta.color} />
          </View>
          <View style={styles.bodyCol}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>{item.title}</Text>
              {!item.isRead && <View style={styles.unreadDot} />}
            </View>
            <Text style={styles.message}>{item.message}</Text>
            <Text style={styles.timestamp}>{formatDateTime(item.createdAt)}</Text>
          </View>
        </GlowingCard>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.navTitle}>
          Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
        </Text>
        <TouchableOpacity onPress={handleMarkAllRead} disabled={unreadCount === 0}>
          <Text style={[styles.markAllText, unreadCount === 0 && { opacity: 0.4 }]}>
            Mark Read
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.neonCyan} />
        </View>
      ) : errorMsg ? (
        <View style={styles.errorWrap}>
          <GlowingCard style={styles.emptyCard}>
            <Ionicons name="cloud-offline-outline" size={34} color={colors.pink} />
            <Text style={styles.emptyTitle}>Connection Issue</Text>
            <Text style={styles.emptySub}>{errorMsg}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => {
                setLoading(true);
                loadNotifications();
              }}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </GlowingCard>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadNotifications();
              }}
              tintColor={colors.neonCyan}
            />
          }
          ListEmptyComponent={
            <GlowingCard style={styles.emptyCard}>
              <Ionicons name="notifications-off-outline" size={32} color={colors.textSecondary} />
              <Text style={styles.emptyTitle}>All Caught Up</Text>
              <Text style={styles.emptySub}>
                Event invites, challenge milestones, and points rewards will show up here.
              </Text>
            </GlowingCard>
          }
        />
      )}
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
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  markAllText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.neonCyan,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    padding: spacing.md,
    gap: 10,
    paddingBottom: 32,
  },
  card: {
    flexDirection: 'row',
    padding: 13,
    gap: 12,
    alignItems: 'flex-start',
  },
  unreadCard: {
    borderColor: colors.neonCyan,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.backgroundElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyCol: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
    flex: 1,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.neonCyan,
  },
  message: {
    fontSize: 12.5,
    color: colors.textSecondary,
    lineHeight: 18,
    marginTop: 3,
  },
  timestamp: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 4,
  },
  emptyCard: {
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  emptySub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  errorWrap: {
    padding: spacing.md,
  },
  retryBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.neonCyan,
  },
  retryBtnText: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#050708',
  },
});
