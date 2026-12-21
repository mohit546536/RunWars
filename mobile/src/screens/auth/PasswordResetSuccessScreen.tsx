import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CompositeScreenProps } from '@react-navigation/native';
import { AuthStackParamList, RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { Button } from '../../components/Button';

type Props = CompositeScreenProps<
  NativeStackScreenProps<AuthStackParamList, 'PasswordResetSuccess'>,
  NativeStackScreenProps<RootStackParamList>
>;

export const PasswordResetSuccessScreen: React.FC<Props> = ({ navigation }) => {
  const handleReturnToLogin = () => {
    navigation.navigate('Login', {
      verifiedMessage: 'Password successfully reset! You can now log in.',
    });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentWrapper}>
          {/* Brand Header */}
          <View style={styles.brandContainer}>
            <View style={styles.logoBadge}>
              <Ionicons name="flash" size={28} color={colors.primary} />
            </View>
            <Text style={styles.appName}>RunWars</Text>
          </View>

          {/* Success Card */}
          <View style={styles.card}>
            <View style={styles.successIconCircle}>
              <Ionicons name="checkmark" size={38} color={colors.success} />
            </View>

            <Text style={styles.cardHeading}>Password Reset!</Text>
            <Text style={styles.cardSubtitle}>
              Your account password has been successfully updated. You can now log in with your new credentials.
            </Text>

            <View style={styles.securityBox}>
              <Ionicons name="shield-checkmark" size={16} color={colors.success} />
              <Text style={styles.securityText}>
                Your session is secure. Remember to keep your credentials confidential.
              </Text>
            </View>

            <Button
              title="Back to Login"
              onPress={handleReturnToLogin}
              variant="primary"
              size="lg"
              style={styles.actionBtn}
              rightIcon={<Ionicons name="arrow-forward" size={18} color={colors.textInverse} />}
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: 20,
  },
  logoBadge: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.neonGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    ...shadows.greenGlow,
  },
  appName: {
    fontSize: 24,
    fontWeight: '900',
    fontStyle: 'italic',
    color: '#FFFFFF',
    letterSpacing: -0.5,
  },
  card: {
    width: '100%',
    backgroundColor: colors.backgroundElevated,
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    ...shadows.card,
  },
  successIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.neonGreenMuted,
    borderWidth: 2,
    borderColor: colors.neonGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  cardHeading: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  cardSubtitle: {
    fontSize: 13,
    color: '#94A3B8',
    marginTop: 6,
    marginBottom: 18,
    textAlign: 'center',
    lineHeight: 18,
  },
  securityBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: 20,
    width: '100%',
  },
  securityText: {
    flex: 1,
    fontSize: 11,
    color: '#94A3B8',
    marginLeft: 8,
    lineHeight: 15,
  },
  actionBtn: {
    width: '100%',
  },
});

