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
import { pointsApi, PointsHistoryResponse, PointsTransactionRecord } from '../../services/api';
import { formatDateTime } from '../../utils/eventFormat';

type Props = NativeStackScreenProps<RootStackParamList, 'PointsHistory'>;

export const PointsHistoryScreen: React.FC<Props> = ({ navigation }) => {
  const { token } = useAuth();
  const [data, setData] = useState<PointsHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      setErrorMsg(null);
      const res = await pointsApi.getHistory(token);
      setData(res);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load points history.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const onRefresh = () => {
    setRefreshing(true);
    loadHistory();
  };

  const renderTransaction = ({ item }: { item: PointsTransactionRecord }) => {
    const isPositive = item.points >= 0;
    const isAdmin = item.transactionType === 'ADMIN_ADJUSTMENT';

    return (
      <GlowingCard style={styles.txCard}>
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: isAdmin
                ? 'rgba(167, 107, 255, 0.16)'
                : 'rgba(255, 212, 71, 0.16)',
            },
          ]}
        >
          <Ionicons
            name={isAdmin ? 'shield-checkmark-outline' : 'trophy-outline'}
            size={18}
            color={isAdmin ? colors.purple : colors.gold}
          />
        </View>

        <View style={styles.txInfo}>
          <Text style={styles.txTitle}>{item.description}</Text>
          {item.adjustmentReason ? (
            <Text style={styles.txReason}>Reason: {item.adjustmentReason}</Text>
          ) : null}
          <Text style={styles.txMeta}>
            {formatDateTime(item.createdAt)} · Balance after: {item.balanceAfter} pts
          </Text>
        </View>

        <Text style={[styles.txPoints, { color: isPositive ? '#22C55E' : colors.pink }]}>
          {isPositive ? `+${item.points}` : item.points}
        </Text>
      </GlowingCard>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.navTitle}>Reward Points Ledger</Text>
        <View style={{ width: 38 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.gold} />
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
                loadHistory();
              }}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </GlowingCard>
        </View>
      ) : (
        <FlatList
          data={data?.transactions || []}
          keyExtractor={(item) => item.id}
          renderItem={renderTransaction}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.gold}
            />
          }
          ListHeaderComponent={
            <GlowingCard glow="purple" style={styles.heroCard}>
              <Text style={styles.heroEmoji}>⭐</Text>
              <Text style={styles.heroBalance}>{data?.balance ?? 0} Points</Text>
              <Text style={styles.heroSub}>Permanent earned balance from completed challenges</Text>
              <View style={styles.heroStatsRow}>
                <View style={styles.heroStatBox}>
                  <Text style={styles.heroStatVal}>+{data?.totalEarned ?? 0}</Text>
                  <Text style={styles.heroStatLabel}>Challenge Rewards</Text>
                </View>
                <View style={styles.heroStatBox}>
                  <Text style={styles.heroStatVal}>
                    {(data?.totalAdjusted ?? 0) >= 0
                      ? `+${data?.totalAdjusted ?? 0}`
                      : data?.totalAdjusted}
                  </Text>
                  <Text style={styles.heroStatLabel}>Admin Adjustments</Text>
                </View>
              </View>
            </GlowingCard>
          }
          ListEmptyComponent={
            <GlowingCard style={styles.emptyCard}>
              <Ionicons name="star-outline" size={32} color={colors.gold} />
              <Text style={styles.emptyTitle}>No Points Transactions Yet</Text>
              <Text style={styles.emptySub}>
                Join live running challenges and hit your targets with GPS runs to earn reward points!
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
  heroCard: {
    padding: 18,
    alignItems: 'center',
    marginBottom: 8,
  },
  heroEmoji: {
    fontSize: 30,
  },
  heroBalance: {
    fontSize: 28,
    fontWeight: '900',
    color: colors.gold,
    marginTop: 4,
  },
  heroSub: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
  },
  heroStatsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
    width: '100%',
  },
  heroStatBox: {
    flex: 1,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
  },
  heroStatVal: {
    fontSize: 15,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  heroStatLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  txCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    gap: 12,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txInfo: {
    flex: 1,
  },
  txTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  txReason: {
    fontSize: 11.5,
    color: colors.purple,
    marginTop: 2,
  },
  txMeta: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 3,
  },
  txPoints: {
    fontSize: 16,
    fontWeight: '900',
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
    lineHeight: 19,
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
