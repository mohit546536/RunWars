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

const RUNWARS_SPLASH_LOGO = require('../../assets/runwars-splash-logo.png');

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const MAX_AUTH_WAIT_MS = 4500;

interface AnimatedSplashScreenProps {
  /**
   * Signals that local session/initialization is settled so exit transition may proceed
   * once the ~2s brand reveal finishes. Slow or offline networks never block `isAppReady`.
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

  const logoSize = Math.round(Math.min(Math.max(minDimension * 0.3, 110), 152));
  const glowSize = Math.round(logoSize * 1.75);
  const titleSize = Math.round(Math.min(Math.max(minDimension * 0.084, 28), 38));

  const [revealCompleted, setRevealCompleted] = useState(false);
  const [forceReady, setForceReady] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const exitStartedRef = useRef(false);

  // Hardware-accelerated transform/opacity animated values inspired by Jitter Square Logo
  const containerOpacity = useRef(new Animated.Value(1)).current;
  const lockupTranslateY = useRef(new Animated.Value(10)).current;
  const lockupExitScale = useRef(new Animated.Value(1)).current;

  const glowOpacity = useRef(new Animated.Value(0)).current;
  const glowScale = useRef(new Animated.Value(0.68)).current;

  const logoOpacity = useRef(new Animated.Value(0.25)).current;
  const logoScale = useRef(new Animated.Value(0.76)).current;

  const titleOpacity = useRef(new Animated.Value(0)).current;
  const titleTranslateY = useRef(new Animated.Value(18)).current;

  // Step 1-3 + Brief Hold (~1660ms before transition)
  useEffect(() => {
    const authCapTimer = setTimeout(() => {
      setForceReady(true);
    }, MAX_AUTH_WAIT_MS);

    const sequence = Animated.sequence([
      Animated.parallel([
        // Ambient brand luminance behind logo (no grids or placeholder rings)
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

        // Step 2: Logo opacity + smooth Jitter scale-up with subtle overshoot/settle
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 240,
          delay: 0,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.sequence([
          Animated.timing(logoScale, {
            toValue: 1.06,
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

        // Step 3: Centered lockup balance & smooth "RunWars" wordmark rise below logo
        Animated.timing(lockupTranslateY, {
          toValue: 0,
          duration: 520,
          delay: 680,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(titleOpacity, {
          toValue: 1,
          duration: 440,
          delay: 700,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(titleTranslateY, {
          toValue: 0,
          duration: 500,
          delay: 700,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),

      // Brief balanced hold displaying completed logo + RunWars name (~460ms)
      Animated.delay(460),
    ]);

    sequence.start(() => {
      setRevealCompleted(true);
    });

    return () => {
      clearTimeout(authCapTimer);
      sequence.stop();
    };
  }, [
    glowOpacity,
    glowScale,
    lockupTranslateY,
    logoOpacity,
    logoScale,
    titleOpacity,
    titleTranslateY,
  ]);

  // Step 4: Smoothly transition into main app without flash once reveal & init finish
  useEffect(() => {
    if (!revealCompleted || (!isAppReady && !forceReady) || exitStartedRef.current) {
      return;
    }

    exitStartedRef.current = true;
    setIsExiting(true);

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
  }, [revealCompleted, isAppReady, forceReady, containerOpacity, lockupExitScale, onFinish]);

  return (
    <Animated.View
      testID="animated-splash-screen"
      pointerEvents={isExiting ? 'none' : 'auto'}
      style={[
        styles.overlay,
        {
          opacity: containerOpacity,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left + 24,
          paddingRight: insets.right + 24,
        },
      ]}
    >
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
              width: logoSize,
              height: logoSize,
            },
          ]}
        >
          {/* Soft atmospheric RunWars electric blue aura matching the brand */}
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
                width: logoSize,
                height: logoSize,
                opacity: logoOpacity,
                transform: [{ scale: logoScale }],
              },
            ]}
          >
            <Image
              source={RUNWARS_SPLASH_LOGO}
              style={{ width: logoSize, height: logoSize }}
              resizeMode="contain"
              accessibilityLabel="RunWars Logo"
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
                lineHeight: Math.round(titleSize * 1.18),
              },
            ]}
            maxFontSizeMultiplier={1.2}
          >
            RunWars
          </Text>
        </Animated.View>
      </Animated.View>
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
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  centerLockup: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoStage: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  ambientGlow: {
    position: 'absolute',
    backgroundColor: 'rgba(57, 140, 255, 0.14)',
  },
  logoWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: {
    marginTop: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 1.1,
    textAlign: 'center',
    textShadowColor: 'rgba(57, 140, 255, 0.34)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 12,
  },
});
