export type TransactionType = 'expense' | 'income';
export type TransactionTiming = 'past' | 'upcoming';
export type TransactionSource = 'notification' | 'bank' | 'manual' | 'import';

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  type: TransactionType | 'both';
  isDefault?: boolean;
  keywords?: string[];
  monthlyBudget?: number | null;
}

export interface BankAccount {
  id: string;
  name: string;
  shortName: string;
  color: string;
  textColor: string;
  icon: string;
  connected: boolean;
  lastSync?: string;
  accountNumber: string;
  balance: number;
}

export interface Transaction {
  id: string;
  title: string;
  merchant?: string;
  amount: number;
  type: TransactionType;
  timing: TransactionTiming;
  date: string; // YYYY-MM-DD
  categoryId: string;
  suggestedCategoryId?: string;
  needsReview?: boolean; // True when imported from bank/notification and waiting user confirmation/decision
  source: TransactionSource;
  bankId?: string;
  notes?: string;
  externalId?: string;
  sourceApp?: string;
  rawNotification?: string;
  isRecurring?: boolean;
  isIgnored?: boolean;
  isRefund?: boolean;
  reconciled?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ClassificationRule {
  id: string;
  keyword: string;
  categoryId: string;
  confidence: number;
  hitCount: number;
  updatedAt: string;
}

export interface RawNotificationItem {
  id: string;
  packageName: string;
  appLabel: string;
  title: string;
  text: string;
  postedAt: number;
  processed?: boolean;
  createdAt?: string;
}

export interface UserProfile {
  name: string;
  email: string;
  avatarInitials: string;
  monthlyGoal: number;
  darkMode: boolean;
  autoSuggestCategory: boolean;
  notificationsEnabled: boolean;
  isAuthenticated: boolean;
}

export interface CategorySummary {
  category: Category;
  total: number;
  percentage: number;
  count: number;
  budget?: number | null;
  budgetUsagePercent?: number | null;
}

export interface MerchantSummary {
  merchant: string;
  total: number;
  count: number;
  percentage: number;
  lastDate: string;
  categoryColor: string;
}

export interface MonthlyPoint {
  month: string;
  income: number;
  expense: number;
  monthKey?: string;
}

export interface PaceComparison {
  currentSpent: number;
  previousSpent: number;
  deltaPercent: number | null;
  dailyAverage: number;
  daysElapsed: number;
}

export interface NativeInterceptorStatus {
  isNativeAndroid: boolean;
  captureEnabled: boolean;
  notificationAccessGranted: boolean;
  batteryOptimizationIgnored: boolean;
  hasAuthSession: boolean;
  syncConfigured: boolean;
  deviceModel: string;
  appVersion: string;
  monitoredPackages: string[];
  forwardedCount: number;
  pendingLocalCount: number;
  deadLetterCount: number;
  lastCaptureAt: number | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
}

export interface InstalledAppInfo {
  packageName: string;
  label: string;
  isPreset?: boolean;
}

export interface BankAppPreset {
  packageName: string;
  label: string;
  shortName: string;
  color: string;
  defaultEnabled?: boolean;
}

export const BANK_APP_PRESETS: BankAppPreset[] = [
  {
    packageName: 'com.nu.production',
    label: 'Nubank',
    shortName: 'NU',
    color: '#820ad1',
    defaultEnabled: true,
  },
  {
    packageName: 'br.com.ifood.benefits',
    label: 'iFood Benefícios',
    shortName: 'IF',
    color: '#ea1d2c',
    defaultEnabled: true,
  },
  {
    packageName: 'com.ifood.benefits',
    label: 'iFood Benefícios (Alt)',
    shortName: 'IF',
    color: '#ea1d2c',
    defaultEnabled: true,
  },
  {
    packageName: 'com.itau',
    label: 'Itaú',
    shortName: 'IT',
    color: '#ec7000',
  },
  {
    packageName: 'br.com.intermedium',
    label: 'Inter',
    shortName: 'IN',
    color: '#ff7a00',
  },
  {
    packageName: 'com.bradesco',
    label: 'Bradesco',
    shortName: 'BR',
    color: '#cc092f',
  },
  {
    packageName: 'com.santander.app',
    label: 'Santander',
    shortName: 'SA',
    color: '#ec0000',
  },
  {
    packageName: 'com.c6bank.app',
    label: 'C6 Bank',
    shortName: 'C6',
    color: '#242424',
  },
  {
    packageName: 'br.com.bb.android',
    label: 'Banco do Brasil',
    shortName: 'BB',
    color: '#0038a8',
  },
  {
    packageName: 'br.com.gabba.caixa',
    label: 'Caixa',
    shortName: 'CX',
    color: '#005ca9',
  },
  {
    packageName: 'com.mercadopago.wallet',
    label: 'Mercado Pago',
    shortName: 'MP',
    color: '#009ee3',
  },
  {
    packageName: 'com.picpay',
    label: 'PicPay',
    shortName: 'PP',
    color: '#21c25e',
  },
  {
    packageName: 'com.btg.pactual.digital.mobile',
    label: 'BTG Pactual',
    shortName: 'BT',
    color: '#001e62',
  },
  {
    packageName: 'com.google.android.apps.walletnfcrel',
    label: 'Google Wallet',
    shortName: 'GW',
    color: '#4285f4',
  },
  {
    packageName: 'com.samsung.android.spay',
    label: 'Samsung Wallet',
    shortName: 'SW',
    color: '#1428a0',
  },
];
