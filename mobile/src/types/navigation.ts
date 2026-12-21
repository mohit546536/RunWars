import type { NavigatorScreenParams } from '@react-navigation/native';
import type { ActivityRecord, UserGender } from '../services/api';
import type { IndiaFitnessEvent } from '../services/indiaEventsService';

export type MainTabParamList = {
  HomeTab: undefined;
  TerritoryTab: undefined;
  LeaderboardTab: undefined;
  EventsTab: undefined;
  ProfileTab: undefined;
};

export type AuthStackParamList = {
  Login: { verifiedMessage?: string; prefillEmail?: string } | undefined;
  Signup: undefined;
  VerifyEmailOtp: {
    email: string;
    fullName?: string;
    username?: string;
    password?: string;
    age?: number;
    gender?: UserGender;
  };
  ForgotPassword: undefined;
  ResetPasswordOtp: {
    email: string;
  };
  NewPassword: {
    email: string;
    otpCode?: string;
    verificationToken?: string;
  };
  PasswordResetSuccess: undefined;
};

export type RootStackParamList = {
  Auth: NavigatorScreenParams<AuthStackParamList>;
  Main: NavigatorScreenParams<MainTabParamList>;
  RunningMap: undefined;
  ActivityHistory: undefined;
  ActivityDetail: {
    activityId: string;
    initialData?: ActivityRecord;
  };
  EditProfile: undefined;
  ProfileCompletion: undefined;
  EventDetail: { eventId: string };
  ExternalEventDetail: { event: IndiaFitnessEvent };
  EventLeaderboard: { eventId: string; eventTitle?: string };
  PointsHistory: undefined;
  StreakDetails: undefined;
  Notifications: undefined;
  AdminDashboard: undefined;
  AiCoach: undefined;
};
