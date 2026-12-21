import React from 'react';
import { View, ActivityIndicator } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { RootStackParamList, AuthStackParamList } from '../types/navigation';
import { LoginScreen } from '../screens/auth/LoginScreen';
import { SignupScreen } from '../screens/auth/SignupScreen';
import { VerifyEmailOtpScreen } from '../screens/auth/VerifyEmailOtpScreen';
import { ForgotPasswordScreen } from '../screens/auth/ForgotPasswordScreen';
import { ResetPasswordOtpScreen } from '../screens/auth/ResetPasswordOtpScreen';
import { NewPasswordScreen } from '../screens/auth/NewPasswordScreen';
import { PasswordResetSuccessScreen } from '../screens/auth/PasswordResetSuccessScreen';
import { BottomTabNavigator } from './BottomTabNavigator';
import { MapScreen } from '../screens/map/MapScreen';
import { ActivityHistoryScreen } from '../screens/activity/ActivityHistoryScreen';
import { ActivityDetailScreen } from '../screens/activity/ActivityDetailScreen';
import { EditProfileScreen } from '../screens/profile/EditProfileScreen';
import { ProfileCompletionScreen } from '../screens/profile/ProfileCompletionScreen';
import { EventDetailScreen } from '../screens/events/EventDetailScreen';
import { ExternalEventDetailScreen } from '../screens/events/ExternalEventDetailScreen';
import { EventLeaderboardScreen } from '../screens/events/EventLeaderboardScreen';
import { PointsHistoryScreen } from '../screens/gamification/PointsHistoryScreen';
import { StreakDetailsScreen } from '../screens/gamification/StreakDetailsScreen';
import { NotificationsScreen } from '../screens/gamification/NotificationsScreen';
import { AdminDashboardScreen } from '../screens/admin/AdminDashboardScreen';
import { AiCoachScreen } from '../screens/ai/AiCoachScreen';
import { useAuth, isProfileComplete } from '../context/AuthContext';
import { colors } from '../theme/colors';

const RootStack = createNativeStackNavigator<RootStackParamList>();
const AuthStack = createNativeStackNavigator<AuthStackParamList>();

const AuthNavigator: React.FC = () => {
  return (
    <AuthStack.Navigator
      initialRouteName="Login"
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
        animation: 'slide_from_right',
      }}
    >
      <AuthStack.Screen
        name="Login"
        component={LoginScreen}
        options={{
          animation: 'slide_from_left',
          animationDuration: 280,
        }}
      />
      <AuthStack.Screen
        name="Signup"
        component={SignupScreen}
        options={{
          animation: 'slide_from_right',
          animationDuration: 280,
        }}
      />
      <AuthStack.Screen name="VerifyEmailOtp" component={VerifyEmailOtpScreen} />
      <AuthStack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
      <AuthStack.Screen name="ResetPasswordOtp" component={ResetPasswordOtpScreen} />
      <AuthStack.Screen name="NewPassword" component={NewPasswordScreen} />
      <AuthStack.Screen
        name="PasswordResetSuccess"
        component={PasswordResetSuccessScreen}
      />
    </AuthStack.Navigator>
  );
};

export const RootNavigator: React.FC = () => {
  const { user, isLoading } = useAuth();
  const profileComplete = isProfileComplete(user);

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <RootStack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      {user ? (
        profileComplete ? (
          <>
            <RootStack.Screen name="Main" component={BottomTabNavigator} />
            <RootStack.Screen
              name="RunningMap"
              component={MapScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="ActivityHistory"
              component={ActivityHistoryScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="ActivityDetail"
              component={ActivityDetailScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="EditProfile"
              component={EditProfileScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="EventDetail"
              component={EventDetailScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="ExternalEventDetail"
              component={ExternalEventDetailScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="EventLeaderboard"
              component={EventLeaderboardScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="PointsHistory"
              component={PointsHistoryScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="StreakDetails"
              component={StreakDetailsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="Notifications"
              component={NotificationsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="AdminDashboard"
              component={AdminDashboardScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="AiCoach"
              component={AiCoachScreen}
              options={{ animation: 'slide_from_right' }}
            />
          </>
        ) : (
          <RootStack.Screen name="ProfileCompletion" component={ProfileCompletionScreen} />
        )
      ) : (
        <RootStack.Screen name="Auth" component={AuthNavigator} />
      )}
    </RootStack.Navigator>
  );
};
