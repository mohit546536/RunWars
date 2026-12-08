import React, { useState, useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { RootNavigator } from './src/navigation/RootNavigator';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { RunningProvider } from './src/context/RunningContext';
import { AnimatedSplashScreen } from './src/components/AnimatedSplashScreen';
import { colors } from './src/theme/colors';

const runWarsDarkTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.background,
    card: colors.surface,
    text: colors.textPrimary,
    border: colors.surfaceBorder,
    primary: colors.primary,
    notification: colors.accentOrange,
  },
};

const AppShell: React.FC = () => {
  const { isLoading } = useAuth();
  const [splashComplete, setSplashComplete] = useState(false);

  const handleSplashFinish = useCallback(() => {
    setSplashComplete(true);
  }, []);

  return (
    <View style={styles.rootContainer}>
      <NavigationContainer theme={runWarsDarkTheme}>
        <StatusBar style="light" />
        <RootNavigator />
      </NavigationContainer>

      {!splashComplete && (
        <AnimatedSplashScreen
          isAppReady={!isLoading}
          onFinish={handleSplashFinish}
        />
      )}
    </View>
  );
};

export default function App() {
  return (
    <SafeAreaProvider style={styles.rootContainer}>
      <AuthProvider>
        <RunningProvider>
          <AppShell />
        </RunningProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
