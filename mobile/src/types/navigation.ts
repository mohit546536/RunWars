import type { NavigatorScreenParams } from '@react-navigation/native';
import type { ActivityRecord } from '../services/api';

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
    devOtp?: string;
    isDevMock?: boolean;
  };
  ForgotPassword: undefined;
  ResetPasswordOtp: {
    email: string;
    devOtp?: string;
    isDevMock?: boolean;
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
};
