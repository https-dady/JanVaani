import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    Ionicons: ({ name }) => React.createElement(Text, null, name)
  };
});

jest.mock('react-native-reanimated', () => {
  const View = require('react-native').View;
  return {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: (c) => c
    },
    FadeInDown: { duration: () => ({}) },
    FadeInUp: { duration: () => ({}) }
  };
});

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {})
}));

jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: { latitude: 18.5308, longitude: 73.8475, accuracy: 10 },
    timestamp: Date.now()
  })),
  reverseGeocodeAsync: jest.fn(async () => [{ district: 'North Campus', city: 'Pune' }]),
  Accuracy: { Balanced: 3, Highest: 6 }
}));

jest.mock('expo-camera', () => ({
  CameraView: 'CameraView',
  useCameraPermissions: jest.fn(() => [{ granted: false }, jest.fn()])
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async () => {})
}));

jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    WebView: React.forwardRef((props, ref) =>
      React.createElement(View, { testID: 'mock-webview', ref, ...props })
    )
  };
});

jest.mock('../src/api/client', () => ({
  API_BASE_URL: 'http://localhost:5000/api/v1',
  SOCKET_BASE_URL: 'http://localhost:5000',
  ACCESS_TOKEN_KEY: 'a',
  REFRESH_TOKEN_KEY: 'r',
  subscribeAuthExpired: jest.fn(() => () => {}),
  getStoredToken: jest.fn(async () => null),
  setStoredToken: jest.fn(async () => {}),
  deleteStoredToken: jest.fn(async () => {}),
  api: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn()
  }
}));

jest.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      fullName: 'Maya Rao',
      mobileNumber: '+919876543210',
      isVerified: true,
      anonymousByDefault: true,
      stats: { totalReports: 4, solvedReports: 2, hypesGiven: 11 },
      notificationPreferences: { inApp: true, push: true }
    },
    socket: null,
    signInWithTokens: jest.fn(),
    refreshProfile: jest.fn(),
    logout: jest.fn()
  })
}));

const { api } = require('../src/api/client');
const { SplashScreen } = require('../src/screens/SplashScreen');
const { LoginScreen } = require('../src/screens/LoginScreen');
const { HomeScreen } = require('../src/screens/HomeScreen');
const { ReportIssueScreen } = require('../src/screens/ReportIssueScreen');
const { IssueDetailsScreen } = require('../src/screens/IssueDetailsScreen');

const { ExploreMapScreen } = require('../src/screens/ExploreMapScreen');
const { MyIssuesScreen } = require('../src/screens/MyIssuesScreen');
const { ProfileScreen } = require('../src/screens/ProfileScreen');

function wrapQuery(ui) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } }
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('JanVaani Mobile Screens Unit & Crash Regression Tests', () => {
  it('renders SplashScreen and navigates to Welcome on Get started', () => {
    const nav = { replace: jest.fn() };
    const { getByText } = render(<SplashScreen navigation={nav} />);
    expect(getByText('JanVaani')).toBeTruthy();
    fireEvent.press(getByText('Get started'));
    expect(nav.replace).toHaveBeenCalledWith('Welcome');
  });

  it('renders LoginScreen mobile-number fields and navigates to ForgotPassword', () => {
    const nav = { navigate: jest.fn(), goBack: jest.fn() };
    const { getByText, getByPlaceholderText } = render(<LoginScreen navigation={nav} />);
    expect(getByText('Welcome back')).toBeTruthy();
    expect(getByPlaceholderText('+91 98765 43210')).toBeTruthy();
    fireEvent.press(getByText('Forgot password?'));
    expect(nav.navigate).toHaveBeenCalledWith('ForgotPassword');
  });

  it('renders social-media HomeScreen feed card, Read more, optimistic Hype, and Map jump', async () => {
    const longDesc =
      'A deep waterlogged pothole right outside the main library entrance is causing cyclists and two-wheelers to swerve into oncoming vehicles every evening.';
    const sampleIssue = {
      id: 'iss-1',
      issueCode: 'JV-2048',
      title: 'Pothole at Library Gate',
      description: longDesc,
      category: 'ROAD_POTHOLE',
      categoryLabel: 'Road & Potholes',
      status: 'IN_PROGRESS',
      addressText: 'Library Gate, North Campus',
      coordinates: { lat: 18.5311, lng: 73.8476 },
      distanceMeters: 180,
      hypeCount: 38,
      commentCount: 3,
      shareCount: 1,
      isHypedByViewer: false,
      mediaUrls: ['http://localhost:5000/uploads/issues/sample.jpg'],
      reporter: { displayName: 'JanVaani User', avatarInitials: 'JV', avatarColor: '#0E7A5F', isAnonymous: true },
      createdAt: new Date().toISOString()
    };

    let hypeServerState = false;
    api.get.mockImplementation((url) => {
      if (url === '/notifications') return Promise.resolve({ data: { data: { unreadCount: 2, items: [] } } });
      return Promise.resolve({
        data: {
          data: {
            communityStats: { reported: 12, inProgress: 4, resolved: 8 },
            pagination: { page: 1, limit: 8, total: 1, hasMore: false },
            items: [
              {
                ...sampleIssue,
                isHypedByViewer: hypeServerState,
                hypeCount: hypeServerState ? 39 : 38
              }
            ]
          }
        }
      });
    });
    api.post.mockImplementation(async (url) => {
      if (url === '/issues/iss-1/hype') {
        hypeServerState = true;
        return { data: { data: { hyped: true, hypeCount: 39 } } };
      }
      return { data: { data: {} } };
    });

    const nav = { navigate: jest.fn() };
    const screen = wrapQuery(<HomeScreen navigation={nav} />);

    await waitFor(() => {
      expect(screen.getByText(/Good (morning|afternoon|evening), Maya/)).toBeTruthy();
      expect(screen.getByText('JanVaani User')).toBeTruthy();
      expect(screen.getByText('Pothole at Library Gate')).toBeTruthy();
      expect(screen.getByText('Hype 38')).toBeTruthy();
    });

    fireEvent.press(screen.getByText('Read more'));
    expect(screen.getByText('Show less')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Hype Pothole at Library Gate'));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/issues/iss-1/hype');
      expect(screen.getByText('Hype 39')).toBeTruthy();
    });

    fireEvent.press(screen.getByLabelText('View Pothole at Library Gate on map'));
    expect(nav.navigate).toHaveBeenCalledWith(
      'Explore',
      expect.objectContaining({
        focusIssue: expect.objectContaining({ id: 'iss-1' })
      })
    );

    fireEvent.press(screen.getByText('Report'));
    expect(nav.navigate).toHaveBeenCalledWith('Report');
    screen.unmount();
  });

  it('renders all 10 civic categories on ReportIssueScreen', () => {
    const nav = { navigate: jest.fn() };
    const { getByText } = render(<ReportIssueScreen navigation={nav} route={{}} />);
    for (const label of ['Roads', 'Water', 'Waste', 'Electricity', 'Infrastructure', 'Streetlight', 'Drainage', 'Drain Cover', 'Transit', 'Other']) {
      expect(getByText(label)).toBeTruthy();
    }
  });

  it('renders clean error recovery with Retry button instead of infinite spinner on IssueDetailsScreen API failure', async () => {
    api.get.mockRejectedValueOnce({ response: { data: { message: 'Issue not found' } } });
    const nav = { navigate: jest.fn(), goBack: jest.fn() };
    const { getByText } = wrapQuery(
      <IssueDetailsScreen route={{ params: { issueId: 'bad-id' } }} navigation={nav} />
    );

    await waitFor(() => {
      expect(getByText('Unable to load issue')).toBeTruthy();
      expect(getByText('Retry')).toBeTruthy();
    });
  });

  it('opens severity/status filter modal on ExploreMapScreen and switches tabs on MyIssuesScreen', async () => {
    api.get.mockResolvedValue({
      data: {
        data: {
          mode: 'markers',
          items: [],
          summary: { totalReports: 2, openReports: 1, resolvedReports: 1, counts: { PENDING: 1, IN_PROGRESS: 0, ESCALATED: 0, RESOLVED: 1 } }
        }
      }
    });

    const nav = { navigate: jest.fn() };
    const explore = wrapQuery(<ExploreMapScreen navigation={nav} />);
    await waitFor(() => expect(explore.getByText('Explore')).toBeTruthy());
    fireEvent.press(explore.getByText('options-outline'));
    await waitFor(() => expect(explore.getByText('Map Filters')).toBeTruthy());

    const myIssues = wrapQuery(<MyIssuesScreen navigation={nav} />);
    await waitFor(() => expect(myIssues.getByText('2')).toBeTruthy());
    fireEvent.press(myIssues.getByText('Escalated'));
    await waitFor(() => expect(myIssues.getByText('Escalated reports')).toBeTruthy());

    const prof = render(<ProfileScreen navigation={nav} />);
    expect(prof.getByText('Profile & settings')).toBeTruthy();
    expect(prof.getByText('VERIFIED')).toBeTruthy();
    expect(prof.getByText('Hypes given')).toBeTruthy();
    explore.unmount();
    myIssues.unmount();
    prof.unmount();
  });
});
