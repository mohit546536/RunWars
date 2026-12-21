import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface NeonStartButtonProps {
  title: string;
  subtitle?: string;
  size?: number;
  isActive?: boolean;
  isPaused?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}

const SCANLINE_COUNT = 12;

export const NeonStartButton: React.FC<NeonStartButtonProps> = ({
  title,
  subtitle,
  size = 136,
  isActive = false,
  isPaused = false,
  onPress,
  accessibilityLabel,
}) => {
  const spinAnim = useRef(new Animated.Value(0)).current;
  const rippleAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const spinLoop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 4200,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      })
    );

    const rippleLoop = Animated.loop(
      Animated.timing(rippleAnim, {
        toValue: 1,
        duration: 2400,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      })
    );

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );

    const shimmerLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerAnim, {
          toValue: 1,
          duration: 2100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.delay(900),
        Animated.timing(shimmerAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );

    spinLoop.start();
    rippleLoop.start();
    pulseLoop.start();
    shimmerLoop.start();

    return () => {
      spinLoop.stop();
      rippleLoop.stop();
      pulseLoop.stop();
      shimmerLoop.stop();
    };
  }, [pulseAnim, rippleAnim, shimmerAnim, spinAnim]);

  const accent = isPaused ? '#FFD447' : '#00FF9D';
  const accentBright = isPaused ? '#FFF4B8' : '#A9FFE0';
  const accentSoft = isPaused ? 'rgba(255, 212, 71, 0.22)' : 'rgba(0, 255, 157, 0.2)';
  const accentDim = isPaused ? 'rgba(255, 212, 71, 0.14)' : 'rgba(0, 255, 157, 0.14)';

  const spinRotate = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });
  const counterSpinRotate = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['360deg', '0deg'],
  });
  const rippleScale = rippleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.98, 1.24],
  });
  const rippleOpacity = rippleAnim.interpolate({
    inputRange: [0, 0.2, 1],
    outputRange: [0.55, 0.35, 0],
  });
  const glowScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.98, 1.06],
  });
  const glowOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 0.72],
  });
  const labelOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.88, 1],
  });
  const shimmerTranslateX = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-size * 0.9, size * 0.9],
  });

  const handlePressIn = () => {
    Animated.spring(pressScale, {
      toValue: 0.94,
      useNativeDriver: USE_NATIVE_DRIVER,
      speed: 28,
      bounciness: 6,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(pressScale, {
      toValue: 1,
      useNativeDriver: USE_NATIVE_DRIVER,
      speed: 22,
      bounciness: 8,
    }).start();
  };

  const stageSize = size + 48;
  const ringRadius = size / 2;

  return (
    <View style={[styles.stage, { width: stageSize, height: stageSize }]}>
      {/* Expanding sonar energy wave */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.rippleRing,
          {
            width: size,
            height: size,
            borderRadius: ringRadius,
            borderColor: accent,
            opacity: rippleOpacity,
            transform: [{ scale: rippleScale }],
          },
        ]}
      />

      {/* Soft breathing neon aura behind the circle */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ambientAura,
          {
            width: size + 24,
            height: size + 24,
            borderRadius: (size + 24) / 2,
            backgroundColor: accentSoft,
            shadowColor: accent,
            opacity: glowOpacity,
            transform: [{ scale: glowScale }],
          },
        ]}
      />

      <Animated.View style={{ transform: [{ scale: pressScale }] }}>
        <Pressable
          onPress={onPress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel || title}
          style={[
            styles.circleBody,
            {
              width: size,
              height: size,
              borderRadius: ringRadius,
              borderColor: accentDim,
              shadowColor: accent,
            },
          ]}
        >
          {/* Base crisp thin neon ring */}
          <View
            pointerEvents="none"
            style={[
              styles.baseRing,
              {
                width: size,
                height: size,
                borderRadius: ringRadius,
                borderColor: accent,
                opacity: 0.72,
              },
            ]}
          />

          {/* Orbiting bright cyan-white highlight arc (matches reference rim glow) */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.orbitArc,
              {
                width: size,
                height: size,
                borderRadius: ringRadius,
                borderTopColor: accentBright,
                borderRightColor: accent,
                borderBottomColor: 'transparent',
                borderLeftColor: 'transparent',
                shadowColor: accentBright,
                transform: [{ rotate: spinRotate }],
              },
            ]}
          />

          {/* Faint counter-orbiting inner hairline arc */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.innerOrbitArc,
              {
                width: size - 10,
                height: size - 10,
                borderRadius: (size - 10) / 2,
                borderTopColor: 'transparent',
                borderRightColor: 'transparent',
                borderBottomColor: isActive ? accentBright : `${accent}66`,
                borderLeftColor: `${accent}33`,
                transform: [{ rotate: counterSpinRotate }],
              },
            ]}
          />

          {/* Holographic scanline-styled START label with sweeping light glint */}
          <Animated.View style={[styles.labelStage, { opacity: labelOpacity }]}>
            <Text
              style={[
                styles.titleText,
                {
                  color: accent,
                  textShadowColor: accent,
                  fontSize: title.length > 5 ? 20 : 27,
                  letterSpacing: title.length > 5 ? 3 : 4.2,
                },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {title}
            </Text>

            {/* Fine horizontal CRT/scanline overlay giving the exact striped text feel */}
            <View pointerEvents="none" style={styles.scanlinesOverlay}>
              {Array.from({ length: SCANLINE_COUNT }).map((_, i) => (
                <View key={i} style={styles.scanlineGap} />
              ))}
            </View>

            {/* Sweeping subtle diagonal highlight glint across the word */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.glintBar,
                { transform: [{ translateX: shimmerTranslateX }, { rotate: '18deg' }] },
              ]}
            />
          </Animated.View>

          {subtitle ? (
            <Text style={[styles.subtitleText, { color: accentBright }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </Pressable>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  stage: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  rippleRing: {
    position: 'absolute',
    borderWidth: 1.5,
  },
  ambientAura: {
    position: 'absolute',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.78,
    shadowRadius: 28,
    elevation: 10,
  },
  circleBody: {
    backgroundColor: 'rgba(3, 12, 9, 0.74)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.65,
    shadowRadius: 20,
    elevation: 10,
  },
  baseRing: {
    position: 'absolute',
    borderWidth: 2,
  },
  orbitArc: {
    position: 'absolute',
    borderWidth: 3.5,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 12,
  },
  innerOrbitArc: {
    position: 'absolute',
    borderWidth: 1.25,
  },
  labelStage: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  titleText: {
    fontWeight: '400',
    textAlign: 'center',
    paddingLeft: 4, // Visual balance for trailing letterSpacing
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 12,
  },
  scanlinesOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'space-evenly',
  },
  scanlineGap: {
    height: 1.25,
    width: '100%',
    backgroundColor: 'rgba(3, 12, 9, 0.56)',
  },
  glintBar: {
    position: 'absolute',
    top: -12,
    bottom: -12,
    width: 18,
    backgroundColor: 'rgba(200, 255, 232, 0.16)',
  },
  subtitleText: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.6,
    marginTop: 2,
    opacity: 0.72,
  },
});
