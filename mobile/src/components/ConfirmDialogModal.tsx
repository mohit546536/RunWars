import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, shadows } from '../theme/colors';

interface ConfirmDialogModalProps {
  visible: boolean;
  title: string;
  message: string;
  cancelLabel?: string;
  confirmLabel?: string;
  destructive?: boolean;
  isLoading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmDialogModal: React.FC<ConfirmDialogModalProps> = ({
  visible,
  title,
  message,
  cancelLabel = 'Cancel',
  confirmLabel = 'Delete',
  destructive = true,
  isLoading = false,
  onCancel,
  onConfirm,
}) => {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isLoading) onCancel();
      }}
    >
      <View style={styles.backdropWrap}>
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            if (!isLoading) onCancel();
          }}
        />
        <View style={styles.dialogCard}>
          <View
            style={[
              styles.iconCircle,
              {
                borderColor: destructive ? 'rgba(255, 84, 126, 0.45)' : 'rgba(39, 232, 255, 0.45)',
                backgroundColor: destructive
                  ? 'rgba(255, 84, 126, 0.14)'
                  : 'rgba(39, 232, 255, 0.14)',
              },
            ]}
          >
            <Ionicons
              name={destructive ? 'trash-outline' : 'alert-circle-outline'}
              size={24}
              color={destructive ? colors.pink : colors.neonCyan}
            />
          </View>

          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>

          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onCancel}
              disabled={isLoading}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={cancelLabel}
            >
              <Text style={styles.cancelText}>{cancelLabel}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.confirmBtn,
                destructive ? styles.confirmBtnDestructive : styles.confirmBtnPrimary,
                isLoading && { opacity: 0.7 },
              ]}
              onPress={onConfirm}
              disabled={isLoading}
              activeOpacity={0.82}
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
            >
              {isLoading ? (
                <ActivityIndicator size="small" color={destructive ? '#FFFFFF' : '#070B1B'} />
              ) : (
                <Text
                  style={[
                    styles.confirmText,
                    !destructive && { color: '#070B1B' },
                  ]}
                >
                  {confirmLabel}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdropWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 22,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(4, 8, 22, 0.82)',
  },
  dialogCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.backgroundElevated,
    borderRadius: 22,
    padding: 22,
    borderWidth: 1.5,
    borderColor: '#24315E',
    alignItems: 'center',
    zIndex: 2,
    ...shadows.lg,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 17,
    fontWeight: '900',
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: 8,
  },
  message: {
    fontSize: 13.5,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  actionsRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '700',
  },
  confirmBtn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmBtnDestructive: {
    backgroundColor: '#E11D48',
  },
  confirmBtnPrimary: {
    backgroundColor: colors.neonCyan,
  },
  confirmText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
