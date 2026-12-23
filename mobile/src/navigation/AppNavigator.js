import { Ionicons } from '@expo/vector-icons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme/tokens';
import { subscribeToNotificationEvents } from '../utils/pushNotifications';

const navigationRef = createNavigationContainerRef();

import { SplashScreen } from '../screens/SplashScreen';
import { WelcomeScreen } from '../screens/WelcomeScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { CreateAccountScreen } from '../screens/CreateAccountScreen';
import { ForgotPasswordScreen } from '../screens/ForgotPasswordScreen';

import { HomeScreen } from '../screens/HomeScreen';
import { ExploreMapScreen } from '../screens/ExploreMapScreen';
import { ReportIssueScreen } from '../screens/ReportIssueScreen';
import { AIReviewScreen } from '../screens/AIReviewScreen';
import { MyIssuesScreen } from '../screens/MyIssuesScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';
import { IssueDetailsScreen } from '../screens/IssueDetailsScreen';
import { IssueCommentsScreen } from '../screens/IssueCommentsScreen';
import { IssueShareScreen } from '../screens/IssueShareScreen';
import { ResolutionVerificationScreen } from '../screens/ResolutionVerificationScreen';
import { ResolutionRejectionScreen } from '../screens/ResolutionRejectionScreen';
import { IssueTimelineScreen } from '../screens/IssueTimelineScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { AccountSecurityScreen } from '../screens/AccountSecurityScreen';
import { PrivacySettingsScreen } from '../screens/PrivacySettingsScreen';
import { AuthorityQueueScreen } from '../screens/AuthorityQueueScreen';
import { AdminModerationScreen } from '../screens/AdminModerationScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: COLORS.brandGreen,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarStyle: {
          backgroundColor: '#FFFFFF',
          borderTopColor: COLORS.borderSubtle,
          height: 64,
          paddingBottom: 8,
          paddingTop: 6
        },
        tabBarIcon: ({ color, focused }) => {
          if (route.name === 'Report') {
            return (
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: focused ? COLORS.brandGreen : COLORS.mintSurface,
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <Ionicons name="add" size={22} color={focused ? '#FFF' : COLORS.brandGreen} />
              </View>
            );
          }
          const icons = {
            Home: focused ? 'home' : 'home-outline',
            Explore: focused ? 'map' : 'map-outline',
            MyIssues: focused ? 'document-text' : 'document-text-outline',
            Profile: focused ? 'person' : 'person-outline'
          };
          return <Ionicons name={icons[route.name] || 'ellipse'} size={21} color={color} />;
        }
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Explore" component={ExploreMapScreen} />
      <Tab.Screen name="Report" component={ReportIssueScreen} />
      <Tab.Screen name="MyIssues" component={MyIssuesScreen} options={{ title: 'My issues' }} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

function AuthorityTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: COLORS.brandGreen,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarStyle: {
          backgroundColor: '#FFFFFF',
          borderTopColor: COLORS.borderSubtle,
          height: 64,
          paddingBottom: 8,
          paddingTop: 6
        },
        tabBarIcon: ({ color, focused }) => {
          const icons = {
            Queue: focused ? 'briefcase' : 'briefcase-outline',
            Explore: focused ? 'map' : 'map-outline',
            Notifications: focused ? 'notifications' : 'notifications-outline',
            Profile: focused ? 'person' : 'person-outline'
          };
          return <Ionicons name={icons[route.name] || 'ellipse'} size={21} color={color} />;
        }
      })}
    >
      <Tab.Screen name="Queue" component={AuthorityQueueScreen} options={{ title: 'Queue' }} />
      <Tab.Screen name="Explore" component={ExploreMapScreen} />
      <Tab.Screen name="Notifications" component={NotificationsScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

function SuperAdminTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: COLORS.brandGreen,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarStyle: {
          backgroundColor: '#FFFFFF',
          borderTopColor: COLORS.borderSubtle,
          height: 64,
          paddingBottom: 8,
          paddingTop: 6
        },
        tabBarIcon: ({ color, focused }) => {
          const icons = {
            Moderation: focused ? 'shield-checkmark' : 'shield-checkmark-outline',
            Queue: focused ? 'layers' : 'layers-outline',
            Explore: focused ? 'map' : 'map-outline',
            Profile: focused ? 'person' : 'person-outline'
          };
          return <Ionicons name={icons[route.name] || 'ellipse'} size={21} color={color} />;
        }
      })}
    >
      <Tab.Screen name="Moderation" component={AdminModerationScreen} />
      <Tab.Screen name="Queue" component={AuthorityQueueScreen} options={{ title: 'All Issues' }} />
      <Tab.Screen name="Explore" component={ExploreMapScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

export function AppNavigator() {
  const { user, loading } = useAuth();
  const queryClient = useQueryClient();
  const lastHandledResponseIdRef = useRef(null);

  useEffect(() => {
    if (!user?.id) return undefined;

    return subscribeToNotificationEvents({
      onReceive: (notification) => {
        const data = notification?.request?.content?.data;
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
        queryClient.invalidateQueries({ queryKey: ['social-feed'] });
        if (data?.issueId) {
          queryClient.invalidateQueries({ queryKey: ['issue-detail', String(data.issueId)] });
        }
      },
      onRespond: (response) => {
        const reqId = response?.notification?.request?.identifier;
        if (reqId && lastHandledResponseIdRef.current === reqId) return;
        if (reqId) lastHandledResponseIdRef.current = reqId;

        const data = response?.notification?.request?.content?.data;
        if (!navigationRef.isReady()) return;

        if (data?.issueId) {
          navigationRef.navigate('IssueDetails', { issueId: String(data.issueId) });
        } else {
          navigationRef.navigate('Notifications');
        }
      }
    });
  }, [user?.id, queryClient]);

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.darkSurface }}>
        <ActivityIndicator size="large" color={COLORS.primaryOrange} />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {!user ? (
          <>
            <Stack.Screen name="Splash" component={SplashScreen} />
            <Stack.Screen name="Welcome" component={WelcomeScreen} />
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="CreateAccount" component={CreateAccountScreen} />
            <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
          </>
        ) : (
          <>
            <Stack.Screen
              name="MainTabs"
              component={
                user.role === 'SUPER_ADMIN'
                  ? SuperAdminTabs
                  : user.role === 'AUTHORITY'
                    ? AuthorityTabs
                    : MainTabs
              }
            />
            <Stack.Screen name="AIReview" component={AIReviewScreen} />
            <Stack.Screen name="Notifications" component={NotificationsScreen} />
            <Stack.Screen name="IssueDetails" component={IssueDetailsScreen} />
            <Stack.Screen name="IssueComments" component={IssueCommentsScreen} />
            <Stack.Screen name="IssueShare" component={IssueShareScreen} />
            <Stack.Screen name="ResolutionVerification" component={ResolutionVerificationScreen} />
            <Stack.Screen name="ResolutionRejection" component={ResolutionRejectionScreen} />
            <Stack.Screen name="IssueTimeline" component={IssueTimelineScreen} />
            <Stack.Screen name="Settings" component={SettingsScreen} />
            <Stack.Screen name="AccountSecurity" component={AccountSecurityScreen} />
            <Stack.Screen name="PrivacySettings" component={PrivacySettingsScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
