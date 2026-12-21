// Design System matching the JanVaani specification and attached mobile reference UI.
// Prefer Sofia Pro if licensed font assets are placed in assets/fonts/, otherwise Manrope / Inter / system sans.
export const COLORS = {
  primaryBlack: '#000000',
  darkSurface: '#141E2B',
  darkCardMuted: '#1E2B3B',
  primaryOrange: '#FD8549',
  accentYellow: '#FFC123',
  lightBackground: '#F1F3F5',
  warmCanvas: '#FAF8F3',
  cardSurface: '#FFFFFF',
  borderSubtle: '#E5E7EB',
  textPrimary: '#111827',
  textSecondary: '#6B7280',
  textMuted: '#9CA3AF',

  // Mint & green accents from attached reference for success, verification & privacy states
  brandGreen: '#0E7A5F',
  brandGreenDark: '#0A5E49',
  mintSurface: '#E5F5ED',
  mintBorder: '#BFEAD5',
  successDot: '#10B981',

  // Status & severity pills
  warningBg: '#FEF3C7',
  warningText: '#B45309',
  dangerBg: '#FEE2E2',
  dangerText: '#DC2626',
  infoBg: '#DBEAFE',
  infoText: '#1D4ED8',

  severityCritical: '#EF4444',
  severityHigh: '#FD8549',
  severityMedium: '#FFC123',
  severityLow: '#10B981'
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24
};

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999
};

export const SHADOWS = {
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2
  },
  floating: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 5
  }
};

export const CATEGORIES = [
  { code: 'ROAD_POTHOLE', label: 'Roads', icon: 'car-outline' },
  { code: 'WATERLOGGING', label: 'Water', icon: 'water-outline' },
  { code: 'GARBAGE', label: 'Waste', icon: 'trash-outline' },
  { code: 'ELECTRICITY', label: 'Electricity', icon: 'flash-outline' },
  { code: 'INFRASTRUCTURE', label: 'Infrastructure', icon: 'construct-outline' },
  { code: 'STREETLIGHT', label: 'Streetlight', icon: 'bulb-outline' },
  { code: 'DRAINAGE_OVERFLOW', label: 'Drainage', icon: 'rainy-outline' },
  { code: 'DRAINAGE_COVER', label: 'Drain Cover', icon: 'alert-circle-outline' },
  { code: 'PUBLIC_TRANSPORT', label: 'Transit', icon: 'bus-outline' },
  { code: 'OTHER', label: 'Other', icon: 'ellipsis-horizontal-circle-outline' }
];

export const STATUS_DISPLAY = {
  REPORTED: { label: 'Pending', bg: '#FEF3C7', text: '#B45309' },
  SEEN_BY_AUTHORITY: { label: 'Seen', bg: '#DBEAFE', text: '#1D4ED8' },
  IN_PROGRESS: { label: 'In progress', bg: '#E5F5ED', text: '#0E7A5F' },
  RESOLUTION_SUBMITTED: { label: 'Resolving', bg: '#DBEAFE', text: '#1D4ED8' },
  PENDING_CITIZEN_VERIFICATION: { label: 'Verify fix', bg: '#FEF3C7', text: '#B45309' },
  SOLVED: { label: 'Resolved', bg: '#E5F5ED', text: '#0E7A5F' },
  REJECTED_REOPENED: { label: 'Disputed', bg: '#FEE2E2', text: '#DC2626' },
  ESCALATED: { label: 'Escalated', bg: '#FEE2E2', text: '#DC2626' },
  VERIFICATION_EXPIRED: { label: 'Review due', bg: '#FEF3C7', text: '#B45309' }
};
