import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';

const RUNWARS_RUNNER_EMBLEM = require('../../assets/images/runwars-neon-runner-logo.jpg');
const SPLASH_RUNNER_BG = require('../../assets/images/splash-runner-bg.jpg');

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const MIN_SPLASH_VISIBLE_MS = 2600;
const MAX_AUTH_WAIT_MS = 4500;

interface AnimatedSplashScreenProps {
  /**
   * Signals that local session/initialization is settled so exit transition may proceed
   * once the minimum brand reveal duration finishes. Slow or offline networks never block `isAppReady`.
   */
  isAppReady: boolean;
  onFinish: () => void;
}

export const AnimatedSplashScreen: React.FC<AnimatedSplashScreenProps> = ({
  isAppReady,
  onFinish,
}) => {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const minDimension = Math.min(width || 360, height || 760);

  const emblemSize = Math.round(Math.min(Math.max(minDimension * 0.62, 200), 268));
  const glowSize = Math.round(emblemSize * 0.92);
  const titleSize = Math.round(Math.min(Math.max(minDimension * 0.115, 38), 52));

  const [revealCompleted, setRevealCompleted] = useState(false);
  const [forceReady, setForceReady] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const exitStartedRef = useRef(false);

  const containerOpacity = useRef(new Animated.Value(1)).current;
  const lockupTranslateY = useRef(new Animated.Value(10)).current;
  const lockupExitScale = useRef(new Animated.Value(1)).current;

  const glowOpacity = useRef(new Animated.Value(0)).current;
  const glowScale = useRef(new Animated.Value(0.75)).current;

  const logoOpacity = useRef(new Animated.Value(0.25)).current;
  const logoScale = useRef(new Animated.Value(0.82)).current;

  const titleOpacity = useRef(new Animated.Value(0)).current;
  const titleTranslateY = useRef(new Animated.Value(14)).current;

  const progressAnim = useRef(new Animated.Value(0.1)).current;

  useEffect(() => {
    let revealDone = false;
    let minDurationDone = false;
    const maybeCompleteReveal = () => {
      if (revealDone && minDurationDone) {
        setRevealCompleted(true);
      }
    };

    const minVisibleTimer = setTimeout(() => {
      minDurationDone = true;
      maybeCompleteReveal();
    }, MIN_SPLASH_VISIBLE_MS);

    const authCapTimer = setTimeout(() => {
      setForceReady(true);
    }, MAX_AUTH_WAIT_MS);

    const progressTimer = Animated.timing(progressAnim, {
      toValue: 0.92,
      duration: MIN_SPLASH_VISIBLE_MS - 120,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    progressTimer.start();

    const sequence = Animated.sequence([
      Animated.parallel([
        Animated.timing(glowOpacity, {
          toValue: 1,
          duration: 500,
          delay: 0,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(glowScale, {
          toValue: 1,
          duration: 680,
          delay: 0,
          easing: Easing.bezier(0.16, 1, 0.3, 1),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 260,
          delay: 0,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.sequence([
          Animated.timing(logoScale, {
            toValue: 1.04,
            duration: 460,
            delay: 0,
            easing: Easing.bezier(0.16, 1, 0.3, 1),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(logoScale, {
            toValue: 1,
            duration: 260,
            easing: Easing.inOut(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
        Animated.timing(lockupTranslateY, {
          toValue: 0,
          duration: 500,
          delay: 480,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(titleOpacity, {
          toValue: 1,
          duration: 420,
          delay: 520,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(titleTranslateY, {
          toValue: 0,
          duration: 460,
          delay: 520,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
      Animated.delay(1620),
    ]);

    sequence.start(() => {
      revealDone = true;
      maybeCompleteReveal();
    });

    return () => {
      clearTimeout(minVisibleTimer);
      clearTimeout(authCapTimer);
      progressTimer.stop();
      sequence.stop();
    };
  }, [
    glowOpacity,
    glowScale,
    lockupTranslateY,
    logoOpacity,
    logoScale,
    progressAnim,
    titleOpacity,
    titleTranslateY,
  ]);

  useEffect(() => {
    if (!revealCompleted || (!isAppReady && !forceReady) || exitStartedRef.current) {
      return;
    }

    exitStartedRef.current = true;
    setIsExiting(true);

    Animated.timing(progressAnim, {
      toValue: 1,
      duration: 180,
      useNativeDriver: false,
    }).start();

    const exitAnim = Animated.parallel([
      Animated.timing(containerOpacity, {
        toValue: 0,
        duration: 360,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(lockupExitScale, {
        toValue: 1.03,
        duration: 360,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);

    exitAnim.start(({ finished }) => {
      if (finished) {
        onFinish();
      }
    });
  }, [
    revealCompleted,
    isAppReady,
    forceReady,
    containerOpacity,
    lockupExitScale,
    onFinish,
    progressAnim,
  ]);

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <Animated.View
      testID="animated-splash-screen"
      pointerEvents={isExiting ? 'none' : 'auto'}
      style={[styles.overlay, { opacity: containerOpacity }]}
    >
      {/* Full-bleed atmospheric night-city runner street (pure black upper sky) */}
      <Image
        source={SPLASH_RUNNER_BG}
        style={styles.bgImage}
        resizeMode="cover"
      />
      {/* Subtle bottom fade only behind loader text so street glow stays vivid */}
      <View style={styles.bgBottomVeil} pointerEvents="none" />

      <View
        style={[
          styles.contentShell,
          {
            paddingTop: Math.max(insets.top + 18, 34),
            paddingBottom: Math.max(insets.bottom + 20, 32),
            paddingLeft: insets.left + 20,
            paddingRight: insets.right + 20,
          },
        ]}
      >
        {/* Upper Neon-Green Runner Emblem + Wordmark Lockup */}
        <Animated.View
          style={[
            styles.centerLockup,
            {
              transform: [{ translateY: lockupTranslateY }, { scale: lockupExitScale }],
            },
          ]}
        >
          <View
            style={[
              styles.logoStage,
              {
                width: emblemSize,
                height: emblemSize,
              },
            ]}
          >
            {/* Subtle ambient green aura behind emblem */}
            <Animated.View
              style={[
                styles.ambientGlow,
                {
                  width: glowSize,
                  height: glowSize,
                  borderRadius: glowSize / 2,
                  opacity: glowOpacity,
                  transform: [{ scale: glowScale }],
                },
              ]}
            />

            <Animated.View
              style={[
                styles.logoWrapper,
                {
                  width: emblemSize,
                  height: emblemSize,
                  opacity: logoOpacity,
                  transform: [{ scale: logoScale }],
                },
              ]}
            >
              <Image
                source={RUNWARS_RUNNER_EMBLEM}
                style={{ width: emblemSize, height: emblemSize }}
                resizeMode="contain"
                accessibilityLabel="RunWars Runner Emblem"
              />
            </Animated.View>
          </View>

          <Animated.View
            style={[
              styles.titleWrap,
              {
                opacity: titleOpacity,
                transform: [{ translateY: titleTranslateY }],
              },
            ]}
          >
            <Text
              style={[
                styles.brandTitle,
                {
                  fontSize: titleSize,
                  lineHeight: Math.round(titleSize * 1.08),
                },
              ]}
              maxFontSizeMultiplier={1.2}
            >
              Run<Text style={styles.brandTitleAccent}>Wars</Text>
            </Text>
            <Text style={styles.tagline}>Run • Grow • Conquer</Text>
          </Animated.View>
        </Animated.View>

        {/* Bottom loading progress bar */}
        <View style={styles.footerLoader}>
          <Text style={styles.loadingText}>Loading your fitness world...</Text>
          <View style={styles.progressTrack}>
            <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
          </View>
        </View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#000000',
    zIndex: 999,
  },
  bgImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  bgBottomVeil: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '18%',
    backgroundColor: 'rgba(0, 0, 0, 0.56)',
  },
  contentShell: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  centerLockup: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  logoStage: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  ambientGlow: {
    position: 'absolute',
    backgroundColor: 'rgba(95, 242, 24, 0.12)',
  },
  logoWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: {
    marginTop: -12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontWeight: '900',
    fontStyle: 'italic',
    color: '#FFFFFF',
    letterSpacing: 0.4,
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 10,
  },
  brandTitleAccent: {
    color: colors.neonGreen,
  },
  tagline: {
    marginTop: 6,
    fontSize: 14,
    fontWeight: '600',
    fontStyle: 'italic',
    color: '#E2E9EB',
    letterSpacing: 1.4,
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  footerLoader: {
    width: '100%',
    maxWidth: 268,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#E0E8EA',
    letterSpacing: 0.3,
    textShadowColor: 'rgba(0, 0, 0, 0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  progressTrack: {
    width: '100%',
    height: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: colors.neonGreen,
    shadowColor: colors.neonGreen,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 8,
  },
});
