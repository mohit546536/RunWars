import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { BottomTabBarProps, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MainTabParamList } from '../types/navigation';
import { HomeScreen } from '../screens/home/HomeScreen';
import { TerritoryScreen } from '../screens/territory/TerritoryScreen';
import { LeaderboardScreen } from '../screens/leaderboard/LeaderboardScreen';
import { EventsScreen } from '../screens/events/EventsScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';
import { colors } from '../theme/colors';

const Tab = createBottomTabNavigator<MainTabParamList>();

const TAB_CONFIG: Record<
  keyof MainTabParamList,
  {
    label: string;
    activeIcon: React.ComponentProps<typeof Ionicons>['name'];
    inactiveIcon: React.ComponentProps<typeof Ionicons>['name'];
  }
> = {
  HomeTab: {
    label: 'Home',
    activeIcon: 'home',
    inactiveIcon: 'home-outline',
  },
  TerritoryTab: {
    label: 'Territory',
    activeIcon: 'map',
    inactiveIcon: 'map-outline',
  },
  LeaderboardTab: {
    label: 'Leaderboard',
    activeIcon: 'podium',
    inactiveIcon: 'podium-outline',
  },
  EventsTab: {
    label: 'Events',
    activeIcon: 'calendar',
    inactiveIcon: 'calendar-outline',
  },
  ProfileTab: {
    label: 'Profile',
    activeIcon: 'person',
    inactiveIcon: 'person-outline',
  },
};

const CurvedBottomTabBar: React.FC<BottomTabBarProps> = ({ state, navigation }) => {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const bottomPad = Math.max(insets.bottom, 8);

  // Exact circular arc geometry spanning cleanly within bounds (zero negative-top Android clipping)
  const safeWidth = Math.max(windowWidth, 320);
  const arcDrop = 12;
  const arcRadius = ((safeWidth / 2) ** 2 + arcDrop ** 2) / (2 * arcDrop);
  const arcDiameter = arcRadius * 2;

  return (
    <View style={[styles.tabBarOuter, { paddingBottom: bottomPad }]}>
      {/* Solid dark navy base below the arc chord drop */}
      <View style={[styles.tabBarBaseFill, { top: arcDrop + 2 }]} pointerEvents="none" />

      {/* Curved glowing neon green top arc */}
      <View style={[styles.arcClipWrap, { height: arcDrop + 4 }]} pointerEvents="none">
        <View
          style={[
            styles.arcBorderShape,
            {
              width: arcDiameter,
              height: arcDiameter,
              borderRadius: arcRadius,
              left: (safeWidth - arcDiameter) / 2,
            },
          ]}
        />
      </View>

      <View style={styles.tabRow}>
        {state.routes.map((route, index) => {
          const isFocused = state.index === index;
          const routeKey = route.name as keyof MainTabParamList;
          const cfg = TAB_CONFIG[routeKey];

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          const onLongPress = () => {
            navigation.emit({
              type: 'tabLongPress',
              target: route.key,
            });
          };

          return (
            <TouchableOpacity
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: isFocused }}
              aria-selected={isFocused}
              accessibilityLabel={cfg.label}
              onPress={onPress}
              onLongPress={onLongPress}
              activeOpacity={0.8}
              style={styles.tabBtn}
            >
              <View style={[styles.haloCircle, isFocused && styles.haloCircleActive]}>
                <View style={[styles.iconCircle, isFocused && styles.iconCircleActive]}>
                  <Ionicons
                    name={isFocused ? cfg.activeIcon : cfg.inactiveIcon}
                    size={17}
                    color={isFocused ? '#050708' : colors.tabBarInactive}
                  />
                </View>
              </View>
              <Text
                style={[
                  styles.tabLabel,
                  { color: isFocused ? colors.neonGreen : colors.tabBarInactive },
                ]}
                numberOfLines={1}
                allowFontScaling={false}
              >
                {cfg.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

export const BottomTabNavigator: React.FC = () => {
  return (
    <Tab.Navigator
      initialRouteName="HomeTab"
      screenOptions={{
        headerShown: false,
      }}
      tabBar={(props) => <CurvedBottomTabBar {...props} />}
    >
      {/* 1. Home Tab */}
      <Tab.Screen name="HomeTab" component={HomeScreen} />
      {/* 2. Territory Tab */}
      <Tab.Screen name="TerritoryTab" component={TerritoryScreen} />
      {/* 3. Leaderboard Tab */}
      <Tab.Screen name="LeaderboardTab" component={LeaderboardScreen} />
      {/* 4. Events Tab */}
      <Tab.Screen name="EventsTab" component={EventsScreen} />
      {/* 5. Profile Tab */}
      <Tab.Screen name="ProfileTab" component={ProfileScreen} />
    </Tab.Navigator>
  );
};

const styles = StyleSheet.create({
  tabBarOuter: {
    position: 'relative',
    backgroundColor: colors.background,
    paddingTop: 12,
    zIndex: 30,
  },
  tabBarBaseFill: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.tabBarBg,
  },
  arcClipWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  arcBorderShape: {
    position: 'absolute',
    top: 2,
    backgroundColor: colors.tabBarBg,
    borderWidth: 1.5,
    borderColor: 'rgba(95, 242, 24, 0.58)',
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 6,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 1,
  },
  haloCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  haloCircleActive: {
    backgroundColor: 'rgba(95, 242, 24, 0.18)',
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconCircleActive: {
    backgroundColor: colors.neonGreen,
    shadowColor: colors.neonGreen,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.72,
    shadowRadius: 10,
    elevation: 6,
  },
  tabLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.15,
    marginTop: 2,
  },
});
