export const colors = {
  // Pure Black & Deep Charcoal Backgrounds
  background: '#050708',
  backgroundElevated: '#0B0F10',
  secondaryBackground: '#0B0F10',
  surface: '#111618',
  surfaceElevated: '#171E21',
  surfaceBorder: '#212D2E',
  surfaceBorderNeon: '#5FF218',

  // Primary Brand Accents - Bright Neon Green
  primary: '#5FF218',
  primaryDark: '#35C90E',
  primaryMuted: 'rgba(95, 242, 24, 0.14)',
  primaryGlow: 'rgba(95, 242, 24, 0.42)',

  // Named Palette Accents (Primary Neon Green + Secondary Electric Accents)
  neonGreen: '#5FF218',
  neonGreenBright: '#7CFF24',
  neonGreenDark: '#35C90E',
  neonGreenMuted: 'rgba(95, 242, 24, 0.14)',
  neonGreenGlow: 'rgba(95, 242, 24, 0.42)',
  neonCyan: '#27E8FF',
  electricBlue: '#398CFF',
  purple: '#A76BFF',
  gold: '#FFD447',
  pink: '#FF547E',

  // Secondary & Semantic Accents
  accentCyan: '#27E8FF',
  accentCyanMuted: 'rgba(39, 232, 255, 0.14)',
  accentBlue: '#398CFF',
  accentBlueMuted: 'rgba(57, 140, 255, 0.16)',
  accentOrange: '#FFD447',
  accentOrangeMuted: 'rgba(255, 212, 71, 0.14)',
  accentRed: '#FF547E',
  accentRedMuted: 'rgba(255, 84, 126, 0.16)',
  accentPurple: '#A76BFF',
  accentPurpleMuted: 'rgba(167, 107, 255, 0.16)',

  // High Readability Typography on Obsidian/Charcoal Backgrounds
  textPrimary: '#FFFFFF',
  textSecondary: '#9CA8AD',
  textMuted: '#68757A',
  textInverse: '#050708',

  // Status
  success: '#5FF218',
  successMuted: 'rgba(95, 242, 24, 0.14)',
  warning: '#FFD447',
  warningMuted: 'rgba(255, 212, 71, 0.14)',
  danger: '#FF547E',
  dangerMuted: 'rgba(255, 84, 126, 0.16)',
  error: '#FF547E',
  errorMuted: 'rgba(255, 84, 126, 0.16)',

  // Bottom Navigation
  tabBarBg: '#070A0B',
  tabBarBorder: '#1A2422',
  tabBarActive: '#5FF218',
  tabBarInactive: '#6B777C',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 20,
  xl: 28,
  xxl: 36,
};

export const borderRadius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 9999,
};

export const shadows = {
  subtle: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 6,
    elevation: 3,
  },
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.6,
    shadowRadius: 14,
    elevation: 6,
  },
  sm: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.45,
    shadowRadius: 5,
    elevation: 2,
  },
  md: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.6,
    shadowRadius: 12,
    elevation: 5,
  },
  lg: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.75,
    shadowRadius: 22,
    elevation: 10,
  },
  greenGlow: {
    shadowColor: '#5FF218',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.48,
    shadowRadius: 14,
    elevation: 8,
  },
  greenGlowStrong: {
    shadowColor: '#5FF218',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.82,
    shadowRadius: 22,
    elevation: 12,
  },
  cyanGlow: {
    shadowColor: '#27E8FF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.48,
    shadowRadius: 14,
    elevation: 8,
  },
  cyanGlowStrong: {
    shadowColor: '#27E8FF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.78,
    shadowRadius: 20,
    elevation: 11,
  },
  blueGlow: {
    shadowColor: '#398CFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.48,
    shadowRadius: 14,
    elevation: 8,
  },
  purpleGlow: {
    shadowColor: '#A76BFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.56,
    shadowRadius: 16,
    elevation: 8,
  },
  goldGlow: {
    shadowColor: '#FFD447',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.58,
    shadowRadius: 16,
    elevation: 8,
  },
  pinkGlow: {
    shadowColor: '#FF547E',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.54,
    shadowRadius: 14,
    elevation: 8,
  },
  // Backwards-compatible aliases used across screens
  neonGlow: {
    shadowColor: '#5FF218',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.42,
    shadowRadius: 12,
    elevation: 6,
  },
  neonGlowStrong: {
    shadowColor: '#5FF218',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.75,
    shadowRadius: 18,
    elevation: 10,
  },
  glowGreen: {
    shadowColor: '#5FF218',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.52,
    shadowRadius: 14,
    elevation: 7,
  },
  primaryGlow: {
    shadowColor: '#5FF218',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 14,
    elevation: 7,
  },
};
