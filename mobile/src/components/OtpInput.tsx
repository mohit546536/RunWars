import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { colors, spacing } from '../theme/colors';
import { useKeyboardAwareScroll } from './KeyboardAwareScrollView';

export type OtpDialStatus = 'idle' | 'error' | 'success';

interface OtpInputProps {
  value: string;
  onChangeText: (code: string) => void;
  length?: number;
  error?: string;
  status?: OtpDialStatus;
  errorTrigger?: number;
  onErrorAnimationEnd?: () => void;
  editable?: boolean;
}

const DIAL_SIZE = 232;
const WHEEL_SIZE = 216;
const HUB_SIZE = 104;
const DIGIT_RADIUS = 80;
const TICK_RADIUS = 101;
const DIGIT_COUNT = 10;
const STEP_DEG = 360 / DIGIT_COUNT; // 36° per digit (0–9)
const TICK_COUNT = 40; // Fine ticks every 9°, major ticks every 36°

const SUCCESS_COLOR = '#2AF5C4';
const ERROR_COLOR = '#FF4D6A';

const CHECK_SHORT_H = 17;
const CHECK_LONG_W = 32;

const webHiddenInputStyle: any =
  Platform.OS === 'web'
    ? {
        outlineStyle: 'none',
        outlineWidth: 0,
        outlineColor: 'transparent',
        caretColor: 'transparent',
      }
    : null;

/**
 * Computes the next continuous wheel rotation angle so `targetDigit` moves
 * smoothly along the shortest path to the fixed top (12 o'clock) pointer.
 */
export function computeShortestDialAngle(currentAngleDeg: number, targetDigit: number): number {
  const safeDigit = ((Math.trunc(targetDigit) % 10) + 10) % 10;
  const normalizedTarget = ((-safeDigit * STEP_DEG) % 360 + 360) % 360;
  const normalizedCurrent = ((currentAngleDeg % 360) + 360) % 360;
  let delta = normalizedTarget - normalizedCurrent;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return currentAngleDeg + delta;
}

export function sanitizeOtpInput(text: string, maxLength: number): string {
  return text.replace(/[^0-9]/g, '').slice(0, maxLength);
}

const WHEEL_DIGITS = Array.from({ length: DIGIT_COUNT }, (_, d) => {
  const angleDeg = d * STEP_DEG;
  const rad = (angleDeg * Math.PI) / 180;
  return {
    digit: d,
    angleDeg,
    x: WHEEL_SIZE / 2 + DIGIT_RADIUS * Math.sin(rad),
    y: WHEEL_SIZE / 2 - DIGIT_RADIUS * Math.cos(rad),
  };
});

const WHEEL_TICKS = Array.from({ length: TICK_COUNT }, (_, i) => {
  const angleDeg = i * (360 / TICK_COUNT);
  const rad = (angleDeg * Math.PI) / 180;
  const isMajor = i % 4 === 0;
  return {
    key: i,
    angleDeg,
    isMajor,
    x: WHEEL_SIZE / 2 + TICK_RADIUS * Math.sin(rad),
    y: WHEEL_SIZE / 2 - TICK_RADIUS * Math.cos(rad),
  };
});

export const OtpInput: React.FC<OtpInputProps> = ({
  value,
  onChangeText,
  length = 6,
  error,
  status = 'idle',
  errorTrigger = 0,
  onErrorAnimationEnd,
  editable = true,
}) => {
  const inputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const { notifyInputFocus } = useKeyboardAwareScroll();
  const onErrorEndRef = useRef(onErrorAnimationEnd);
  onErrorEndRef.current = onErrorAnimationEnd;

  const lastChar = value.length > 0 ? value[value.length - 1] : '';
  const activeDigit = /^[0-9]$/.test(lastChar) ? Number(lastChar) : null;

  const [visualState, setVisualState] = useState<OtpDialStatus>(status);
  const currentAngleRef = useRef(activeDigit !== null ? computeShortestDialAngle(0, activeDigit) : 0);

  const rotateAnim = useRef(new Animated.Value(currentAngleRef.current)).current;
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const glowOpacityAnim = useRef(new Animated.Value(0)).current;
  const glowScaleAnim = useRef(new Animated.Value(0.95)).current;
  const digitScaleAnim = useRef(new Animated.Value(1)).current;

  const cross1Anim = useRef(new Animated.Value(0)).current;
  const cross2Anim = useRef(new Animated.Value(0)).current;

  const check1Anim = useRef(new Animated.Value(0)).current;
  const check2Anim = useRef(new Animated.Value(0)).current;
  const grantedOpacityAnim = useRef(new Animated.Value(0)).current;
  const grantedTranslateAnim = useRef(new Animated.Value(6)).current;

  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const rotateLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastErrorTriggerRef = useRef(0);
  const isMountedRef = useRef(true);

  const clearScheduledErrorReset = () => {
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  };

  // Smooth shortest-path dial rotation whenever entered/deleted digit changes
  useEffect(() => {
    const targetDigit = activeDigit !== null ? activeDigit : 0;
    const nextAngle = computeShortestDialAngle(currentAngleRef.current, targetDigit);
    currentAngleRef.current = nextAngle;

    rotateLoopRef.current?.stop();
    const anim = Animated.parallel([
      Animated.timing(rotateAnim, {
        toValue: nextAngle,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.timing(digitScaleAnim, {
          toValue: 1.12,
          duration: 110,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(digitScaleAnim, {
          toValue: 1,
          duration: 170,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]);
    rotateLoopRef.current = anim;
    anim.start();

    return () => {
      anim.stop();
    };
  }, [activeDigit, value.length, rotateAnim, digitScaleAnim]);

  // Error animation: red ring + glow + shake + animated cross -> return to idle
  useEffect(() => {
    if (status !== 'error') {
      if (status === 'idle' && visualState !== 'idle') {
        clearScheduledErrorReset();
        activeAnimRef.current?.stop();
        setVisualState('idle');
        shakeAnim.setValue(0);
        glowOpacityAnim.setValue(0);
        cross1Anim.setValue(0);
        cross2Anim.setValue(0);
        if (errorTrigger === 0) {
          lastErrorTriggerRef.current = -1;
        }
      }
      return;
    }

    if (errorTrigger > 0 && errorTrigger === lastErrorTriggerRef.current) {
      return;
    }
    if (errorTrigger === 0 && lastErrorTriggerRef.current === 0) {
      return;
    }
    lastErrorTriggerRef.current = errorTrigger;

    clearScheduledErrorReset();
    activeAnimRef.current?.stop();
    setVisualState('error');

    shakeAnim.setValue(0);
    cross1Anim.setValue(0);
    cross2Anim.setValue(0);
    glowOpacityAnim.setValue(0);
    glowScaleAnim.setValue(0.96);

    const errAnim = Animated.parallel([
      Animated.timing(glowOpacityAnim, {
        toValue: 0.75,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(glowScaleAnim, {
        toValue: 1.04,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.timing(shakeAnim, { toValue: -9, duration: 55, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 9, duration: 55, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: -6, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 6, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: -3, duration: 45, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 0, duration: 45, useNativeDriver: true }),
      ]),
      Animated.sequence([
        Animated.timing(cross1Anim, {
          toValue: 1,
          duration: 170,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.delay(110),
        Animated.timing(cross2Anim, {
          toValue: 1,
          duration: 170,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]);

    activeAnimRef.current = errAnim;
    errAnim.start();

    resetTimerRef.current = setTimeout(() => {
      const fadeBack = Animated.parallel([
        Animated.timing(glowOpacityAnim, {
          toValue: 0,
          duration: 240,
          useNativeDriver: true,
        }),
        Animated.timing(cross1Anim, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(cross2Anim, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]);
      activeAnimRef.current = fadeBack;
      fadeBack.start(({ finished }) => {
        if (finished && isMountedRef.current) {
          inputRef.current?.clear?.();
          setVisualState('idle');
          onErrorEndRef.current?.();
        }
      });
    }, 1050);
  }, [
    status,
    errorTrigger,
    visualState,
    shakeAnim,
    cross1Anim,
    cross2Anim,
    glowOpacityAnim,
    glowScaleAnim,
  ]);

  // Success animation: neon mint ring + glowing pulse + self-drawing checkmark + ACCESS GRANTED
  useEffect(() => {
    if (status !== 'success') return;

    clearScheduledErrorReset();
    activeAnimRef.current?.stop();
    setVisualState('success');

    shakeAnim.setValue(0);
    cross1Anim.setValue(0);
    cross2Anim.setValue(0);
    check1Anim.setValue(0);
    check2Anim.setValue(0);
    grantedOpacityAnim.setValue(0);
    grantedTranslateAnim.setValue(6);
    glowOpacityAnim.setValue(0);
    glowScaleAnim.setValue(0.95);

    const successAnim = Animated.parallel([
      Animated.sequence([
        Animated.timing(glowOpacityAnim, {
          toValue: 0.9,
          duration: 240,
          useNativeDriver: true,
        }),
        Animated.timing(glowOpacityAnim, {
          toValue: 0.55,
          duration: 420,
          useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.timing(glowScaleAnim, {
          toValue: 1.08,
          duration: 320,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(glowScaleAnim, {
          toValue: 1.02,
          duration: 340,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.delay(80),
        Animated.timing(check1Anim, {
          toValue: 1,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(check2Anim, {
          toValue: 1,
          duration: 240,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.delay(340),
        Animated.parallel([
          Animated.timing(grantedOpacityAnim, {
            toValue: 1,
            duration: 240,
            useNativeDriver: true,
          }),
          Animated.timing(grantedTranslateAnim, {
            toValue: 0,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      ]),
    ]);

    activeAnimRef.current = successAnim;
    successAnim.start();
  }, [
    status,
    shakeAnim,
    cross1Anim,
    cross2Anim,
    check1Anim,
    check2Anim,
    glowOpacityAnim,
    glowScaleAnim,
    grantedOpacityAnim,
    grantedTranslateAnim,
  ]);

  // Clean up all timers and running animations on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearScheduledErrorReset();
      activeAnimRef.current?.stop();
      rotateLoopRef.current?.stop();
    };
  }, []);

  const wheelRotation = useMemo(
    () =>
      rotateAnim.interpolate({
        inputRange: [-36000, 36000],
        outputRange: ['-36000deg', '36000deg'],
      }),
    [rotateAnim]
  );

  const check1TranslateY = useMemo(
    () =>
      check1Anim.interpolate({
        inputRange: [0, 1],
        outputRange: [-CHECK_SHORT_H / 2, 0],
      }),
    [check1Anim]
  );

  const check2TranslateX = useMemo(
    () =>
      check2Anim.interpolate({
        inputRange: [0, 1],
        outputRange: [-CHECK_LONG_W / 2, 0],
      }),
    [check2Anim]
  );

  const isSuccess = visualState === 'success';
  const isError = visualState === 'error';
  const ringColor = isSuccess
    ? SUCCESS_COLOR
    : isError
      ? ERROR_COLOR
      : 'rgba(148, 163, 184, 0.34)';
  const pointerColor = isSuccess ? SUCCESS_COLOR : isError ? ERROR_COLOR : colors.neonGreen;
  const glowColor = isSuccess ? SUCCESS_COLOR : ERROR_COLOR;
  const inputEditable = editable && status !== 'success' && visualState !== 'error';

  const handleTextChange = (text: string) => {
    if (!inputEditable) return;
    const cleaned = sanitizeOtpInput(text, length);
    onChangeText(cleaned);
  };

  const handleDialDigitPress = (digit: number) => {
    if (!inputEditable || value.length >= length) {
      return;
    }
    onChangeText(sanitizeOtpInput(`${value}${digit}`, length));
  };

  const handleFocusInput = () => {
    if (inputEditable) {
      inputRef.current?.focus();
    }
  };

  return (
    <View style={styles.container}>
      <Animated.View
        style={[
          styles.dialWrap,
          {
            transform: [{ translateX: shakeAnim }],
          },
        ]}
      >
        {/* Animated outer glow halo for error / success feedback */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.glowRing,
            {
              borderColor: glowColor,
              shadowColor: glowColor,
              opacity: glowOpacityAnim,
              transform: [{ scale: glowScaleAnim }],
            },
          ]}
        />

        {/* Outer fixed dial bezel */}
        <View
          style={[
            styles.outerRing,
            {
              borderColor: ringColor,
            },
          ]}
        >
          {/* Rotating circumference wheel with fine tick marks and digits 0–9 */}
          <Animated.View
            style={[
              styles.wheel,
              {
                transform: [{ rotate: wheelRotation }],
              },
            ]}
          >
            {WHEEL_TICKS.map((tick) => (
              <View
                key={tick.key}
                pointerEvents="none"
                style={[
                  styles.tick,
                  tick.isMajor ? styles.tickMajor : styles.tickMinor,
                  {
                    left: tick.x - 1,
                    top: tick.y - (tick.isMajor ? 5 : 3),
                    backgroundColor: isSuccess
                      ? 'rgba(42, 245, 196, 0.7)'
                      : isError
                        ? 'rgba(255, 77, 106, 0.7)'
                        : tick.isMajor
                          ? 'rgba(226, 232, 240, 0.65)'
                          : 'rgba(148, 163, 184, 0.3)',
                    transform: [{ rotate: `${tick.angleDeg}deg` }],
                  },
                ]}
              />
            ))}

            {WHEEL_DIGITS.map((item) => {
              const isSelected = activeDigit === item.digit;
              return (
                <TouchableOpacity
                  key={item.digit}
                  activeOpacity={0.7}
                  onPress={() => handleDialDigitPress(item.digit)}
                  disabled={!inputEditable}
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityLabel={`Digit ${item.digit}`}
                  accessibilityState={{ disabled: !inputEditable }}
                  style={[
                    styles.digitTouch,
                    {
                      left: item.x - 20,
                      top: item.y - 20,
                      transform: [{ rotate: `${item.angleDeg}deg` }],
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.wheelDigitText,
                      isSelected && styles.wheelDigitActive,
                      isSelected && isSuccess && { color: SUCCESS_COLOR },
                      isSelected && isError && { color: ERROR_COLOR },
                    ]}
                  >
                    {item.digit}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </Animated.View>

          {/* Fixed top pointer indicator */}
          <View
            pointerEvents="none"
            style={[styles.topPointer, { borderTopColor: pointerColor }]}
          />

          {/* Center recessed hub */}
          <Pressable
            onPress={handleFocusInput}
            style={[
              styles.centerHub,
              {
                borderColor: isSuccess
                  ? 'rgba(42, 245, 196, 0.6)'
                  : isError
                    ? 'rgba(255, 77, 106, 0.6)'
                    : 'rgba(148, 163, 184, 0.22)',
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Enter verification code"
          >
            {isSuccess ? (
              <View style={styles.statusCenterWrap}>
                <View style={styles.checkmarkBox}>
                  <Animated.View
                    style={[
                      styles.checkShortBar,
                      {
                        opacity: check1Anim,
                        transform: [
                          { translateY: check1TranslateY },
                          { scaleY: check1Anim },
                        ],
                      },
                    ]}
                  />
                  <Animated.View
                    style={[
                      styles.checkLongBar,
                      {
                        opacity: check2Anim,
                        transform: [
                          { translateX: check2TranslateX },
                          { scaleX: check2Anim },
                        ],
                      },
                    ]}
                  />
                </View>
                <Animated.Text
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.accessGrantedText,
                    {
                      opacity: grantedOpacityAnim,
                      transform: [{ translateY: grantedTranslateAnim }],
                    },
                  ]}
                >
                  ACCESS GRANTED
                </Animated.Text>
              </View>
            ) : isError ? (
              <View style={styles.statusCenterWrap}>
                <View style={styles.crossBox}>
                  <Animated.View
                    style={[
                      styles.crossBar,
                      {
                        opacity: cross1Anim,
                        transform: [{ rotate: '45deg' }, { scaleX: cross1Anim }],
                      },
                    ]}
                  />
                  <Animated.View
                    style={[
                      styles.crossBar,
                      {
                        opacity: cross2Anim,
                        transform: [{ rotate: '-45deg' }, { scaleX: cross2Anim }],
                      },
                    ]}
                  />
                </View>
                <Text accessibilityLiveRegion="polite" style={styles.incorrectText}>
                  INCORRECT
                </Text>
              </View>
            ) : (
              <View style={styles.statusCenterWrap}>
                <Animated.Text
                  style={[
                    styles.centerDigitText,
                    activeDigit === null && styles.centerDigitPlaceholder,
                    {
                      transform: [{ scale: digitScaleAnim }],
                    },
                  ]}
                >
                  {activeDigit !== null ? String(activeDigit) : '—'}
                </Animated.Text>
                <Text style={styles.centerMetaText}>
                  {value.length}/{length} DIGITS
                </Text>
                <View
                  style={styles.progressDotsRow}
                  accessibilityLabel={`Entered ${value.length} of ${length} digits`}
                >
                  {Array.from({ length }).map((_, index) => (
                    <View
                      key={index}
                      style={[
                        styles.progressDot,
                        index < value.length && styles.progressDotFilled,
                      ]}
                    />
                  ))}
                </View>
              </View>
            )}

            {/* Non-visible native numeric input preserving keyboard input, paste, autofill & backspace */}
            <TextInput
              ref={inputRef}
              value={value}
              onChangeText={handleTextChange}
              onFocus={notifyInputFocus}
              keyboardType="number-pad"
              maxLength={length}
              editable={inputEditable}
              caretHidden
              autoCorrect={false}
              autoCapitalize="none"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              returnKeyType="done"
              accessibilityLabel={`OTP code input, ${length} digits`}
              style={[styles.hiddenInput, webHiddenInputStyle]}
            />
          </Pressable>
        </View>
      </Animated.View>

      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.errorText}>
          {error}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: spacing.md,
    alignItems: 'center',
    width: '100%',
  },
  dialWrap: {
    width: DIAL_SIZE + 16,
    height: DIAL_SIZE + 16,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  glowRing: {
    position: 'absolute',
    width: DIAL_SIZE + 8,
    height: DIAL_SIZE + 8,
    borderRadius: (DIAL_SIZE + 8) / 2,
    borderWidth: 2.5,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 16,
    elevation: 8,
  },
  outerRing: {
    width: DIAL_SIZE,
    height: DIAL_SIZE,
    borderRadius: DIAL_SIZE / 2,
    borderWidth: 2.5,
    backgroundColor: '#090D12',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 6,
  },
  wheel: {
    width: WHEEL_SIZE,
    height: WHEEL_SIZE,
    borderRadius: WHEEL_SIZE / 2,
    position: 'relative',
  },
  tick: {
    position: 'absolute',
    width: 2,
    borderRadius: 1,
  },
  tickMajor: {
    height: 10,
  },
  tickMinor: {
    height: 6,
  },
  digitTouch: {
    position: 'absolute',
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
  },
  wheelDigitText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#94A3B8',
    textAlign: 'center',
  },
  wheelDigitActive: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 17,
  },
  topPointer: {
    position: 'absolute',
    top: -4,
    width: 0,
    height: 0,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderTopWidth: 11,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    zIndex: 10,
  },
  centerHub: {
    position: 'absolute',
    width: HUB_SIZE,
    height: HUB_SIZE,
    borderRadius: HUB_SIZE / 2,
    backgroundColor: '#0D131A',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  statusCenterWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  centerDigitText: {
    fontSize: 38,
    fontWeight: '900',
    color: '#FFFFFF',
    lineHeight: 42,
    textAlign: 'center',
  },
  centerDigitPlaceholder: {
    color: '#64748B',
    fontSize: 30,
  },
  centerMetaText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 1.1,
    marginTop: 2,
  },
  checkmarkBox: {
    width: CHECK_LONG_W,
    height: CHECK_SHORT_H,
    position: 'relative',
    marginTop: -8,
    marginBottom: 8,
    transform: [{ rotate: '-45deg' }],
  },
  checkShortBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 4,
    height: CHECK_SHORT_H,
    borderRadius: 2,
    backgroundColor: SUCCESS_COLOR,
  },
  checkLongBar: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    width: CHECK_LONG_W,
    height: 4,
    borderRadius: 2,
    backgroundColor: SUCCESS_COLOR,
  },
  accessGrantedText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: SUCCESS_COLOR,
    letterSpacing: 1,
    textAlign: 'center',
  },
  crossBox: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  crossBar: {
    position: 'absolute',
    width: 34,
    height: 4,
    borderRadius: 2,
    backgroundColor: ERROR_COLOR,
  },
  progressDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 5,
  },
  progressDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: 'rgba(148, 163, 184, 0.28)',
  },
  progressDotFilled: {
    backgroundColor: colors.neonGreen,
  },
  incorrectText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: ERROR_COLOR,
    letterSpacing: 1.1,
    marginTop: 4,
    textAlign: 'center',
  },
  hiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    color: 'transparent',
    backgroundColor: 'transparent',
    fontSize: 16,
  },
  errorText: {
    color: ERROR_COLOR,
    fontSize: 12,
    marginTop: 10,
    textAlign: 'center',
  },
});
