import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { RootNavigator } from './src/navigation/RootNavigator';
import { AuthProvider } from './src/context/AuthContext';
import { RunningProvider } from './src/context/RunningContext';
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

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <RunningProvider>
          <NavigationContainer theme={runWarsDarkTheme}>
            <StatusBar style="light" />
            <RootNavigator />
          </NavigationContainer>
        </RunningProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
