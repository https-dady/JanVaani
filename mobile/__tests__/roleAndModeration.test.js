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
  reverseGeocodeAsync: jest.fn(async () => [{ district: 'Zone A', city: 'Pune' }]),
  Accuracy: { Balanced: 3, Highest: 6 }
}));

jest.mock('expo-camera', () => ({
  CameraView: 'CameraView',
  useCameraPermissions: jest.fn(() => [{ granted: true }, jest.fn()])
}));

const mockUserRef = {
  current: {
    id: 'cit-1',
    role: 'CITIZEN',
    status: 'SUSPENDED',
    activeStrikeCount: 3,
    fullName: 'Aarav Sharma',
    mobileNumber: '+919876543211'
  }
};

jest.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUserRef.current,
    refreshProfile: jest.fn(),
    logout: jest.fn()
  })
}));

jest.mock('../src/api/client', () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn()
  }
}));

const { api } = require('../src/api/client');
const { AccountSecurityScreen } = require('../src/screens/AccountSecurityScreen');
const { AuthorityQueueScreen } = require('../src/screens/AuthorityQueueScreen');
const { AdminModerationScreen } = require('../src/screens/AdminModerationScreen');
const { ReportIssueScreen } = require('../src/screens/ReportIssueScreen');

function wrapQuery(ui) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } }
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('JanVaani Role-Based Mobile Flows, Gallery Mode & Strikes/Moderation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('displays strike history for a suspended citizen and allows filing an appeal', async () => {
    mockUserRef.current = {
      id: 'cit-1',
      role: 'CITIZEN',
      status: 'SUSPENDED',
      activeStrikeCount: 3,
      mobileNumber: '+919876543211'
    };

    api.get.mockResolvedValueOnce({
      data: {
        data: {
          accountStatus: 'SUSPENDED',
          activeStrikeCount: 3,
          maxStrikes: 3,
          suspensionReason: '3 confirmed policy violations',
          strikes: [
            {
              id: 'str-1',
              strikeNumber: 1,
              status: 'ACTIVE',
              reason: 'Unrelated indoor photograph',
              issue: { id: 'iss-1', issueCode: 'JV-101', title: 'Test' }
            }
          ],
          appeals: [],
          flaggedCases: []
        }
      }
    });
    api.post.mockResolvedValueOnce({ data: { data: { id: 'app-1', status: 'PENDING' } } });

    const nav = { goBack: jest.fn(), navigate: jest.fn() };
    const screen = wrapQuery(<AccountSecurityScreen navigation={nav} />);

    await waitFor(() => {
      expect(screen.getByText('SUSPENDED • 3/3 STRIKES')).toBeTruthy();
      expect(screen.getByText(/Unrelated indoor photograph/)).toBeTruthy();
    });

    fireEvent.changeText(
      screen.getByPlaceholderText(/Explain why the flag\/strike was mistaken/),
      'Photo was taken from adjacent bridge overpass showing road collapse.'
    );
    fireEvent.press(screen.getByText('Submit Appeal for Review'));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/moderation/appeals',
        expect.objectContaining({
          type: 'STRIKE_APPEAL',
          reason: 'Photo was taken from adjacent bridge overpass showing road collapse.'
        })
      );
    });
    screen.unmount();
  });

  it('renders AuthorityQueueScreen with SLA overdue markers and status transition triggers', async () => {
    mockUserRef.current = {
      id: 'auth-1',
      role: 'AUTHORITY',
      mobileNumber: '+919000000030'
    };

    api.get.mockResolvedValueOnce({
      data: {
        data: {
          items: [
            {
              id: 'iss-road-1',
              issueCode: 'JV-777',
              title: 'Collapsed drain cover on Ward 1 road',
              severity: 'CRITICAL',
              status: 'REPORTED',
              evidenceSource: 'LIVE_CAMERA',
              escalationLevel: 1,
              slaBreachedAt: new Date().toISOString(),
              ward: { name: 'Zone A Ward 1' },
              reporter: { displayName: 'JanVaani User' }
            }
          ]
        }
      }
    });
    api.patch.mockResolvedValueOnce({ data: { data: {} } });

    const nav = { navigate: jest.fn() };
    const screen = wrapQuery(<AuthorityQueueScreen navigation={nav} />);

    await waitFor(() => {
      expect(screen.getByText('JV-777')).toBeTruthy();
      expect(screen.getByText('SLA OVERDUE')).toBeTruthy();
      expect(screen.getByText(/Reporter: JanVaani User/)).toBeTruthy();
    });

    fireEvent.press(screen.getByText('Acknowledge'));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith(
        '/issues/iss-road-1/status',
        expect.objectContaining({ status: 'SEEN_BY_AUTHORITY' })
      );
    });
    screen.unmount();
  });

  it('renders Super Admin mobile AdminModerationScreen and dismisses false-positive flags', async () => {
    mockUserRef.current = {
      id: 'sa-1',
      role: 'SUPER_ADMIN',
      mobileNumber: '+919000000001'
    };

    api.get.mockImplementation((url) => {
      if (url === '/moderation/cases') {
        return Promise.resolve({
          data: {
            data: [
              {
                id: 'case-1',
                triggerSource: 'AI_RELEVANCE',
                evidenceSource: 'GALLERY',
                selectedCategory: 'ROAD_POTHOLE',
                predictedCategory: 'OTHER',
                aiConfidence: 0.42,
                reasons: ['UNRELATED_OR_INDOOR_IMAGE'],
                issue: { issueCode: 'JV-888', title: 'Flagged pothole image' },
                reporterSummary: { activeStrikeCount: 0 }
              }
            ]
          }
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    api.post.mockResolvedValueOnce({ data: { data: { userStatus: 'ACTIVE' } } });

    const nav = { navigate: jest.fn() };
    const screen = wrapQuery(<AdminModerationScreen navigation={nav} />);

    await waitFor(() => {
      expect(screen.getByText('JV-888')).toBeTruthy();
      expect(screen.getByText('Flagged pothole image')).toBeTruthy();
    });

    fireEvent.press(screen.getByText('Dismiss Flag'));
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/moderation/cases/case-1/review',
        expect.objectContaining({ decision: 'DISMISS' })
      );
    });
    screen.unmount();
  });

  it('offers both Live Camera and optional Gallery evidence selection on ReportIssueScreen', () => {
    const nav = { navigate: jest.fn() };
    const { getByText, getByTestId } = render(<ReportIssueScreen navigation={nav} route={{}} />);
    expect(getByText('Tap to capture live photo')).toBeTruthy();
    expect(getByTestId('gallery-upload-btn')).toBeTruthy();
  });
});
