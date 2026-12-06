import AsyncStorage from '@react-native-async-storage/async-storage';
import { UserProfile } from './api';

const TOKEN_KEY = '@runwars_session_token';
const USER_KEY = '@runwars_session_user';

export const storage = {
  async saveSession(token: string, user: UserProfile): Promise<void> {
    try {
      await AsyncStorage.multiSet([
        [TOKEN_KEY, token],
        [USER_KEY, JSON.stringify(user)],
      ]);
    } catch (e) {
      console.warn('[Storage Error] Failed to save session:', e);
    }
  },

  async getToken(): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },

  async getUser(): Promise<UserProfile | null> {
    try {
      const data = await AsyncStorage.getItem(USER_KEY);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  },

  async clearSession(): Promise<void> {
    try {
      await AsyncStorage.multiRemove([TOKEN_KEY, USER_KEY]);
    } catch (e) {
      console.warn('[Storage Error] Failed to clear session:', e);
    }
  },
};
