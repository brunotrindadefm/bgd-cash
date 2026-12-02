import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  Unsubscribe,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ClassificationResult,
  ParsedNotification,
  StatementImportPreview,
  StatementParseOptions,
  buildNotificationIdempotencyKey,
  buildTransactionsCsv,
  classifyTransaction,
  extractMerchantKey,
  formatBrl,
  formatShortMonthLabel,
  getCurrentMonthKey,
  getPreviousMonthKey,
  isDuplicateNotification,
  normalizeClassifierText,
  parseBankNotification,
  parseStatementWithMetadata,
  reconcileStatementRows,
  roundCurrency,
  shiftMonthKey,
  toSaoPauloDateString,
} from '../lib';
import {
  BANK_APP_PRESETS,
  BankAccount,
  Category,
  CategorySummary,
  ClassificationRule,
  MerchantSummary,
  MonthlyPoint,
  PaceComparison,
  RawNotificationItem,
  Transaction,
  TransactionSource,
  TransactionTiming,
  TransactionType,
  UserProfile,
} from '../models/finance.models';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';
import { NativeInterceptorService } from './native-interceptor.service';

interface BadgingNavigator {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
}

export interface AddTransactionPayload {
  title: string;
  merchant?: string;
  amount: number;
  type: TransactionType;
  timing: TransactionTiming;
  date: string;
  categoryId?: string;
  suggestedCategoryId?: string;
  needsReview?: boolean;
  source?: TransactionSource;
  bankId?: string;
  notes?: string;
  sourceApp?: string;
  rawNotification?: string;
  isRecurring?: boolean;
  isIgnored?: boolean;
  isRefund?: boolean;
  reconciled?: boolean;
  externalId?: string;
  learnRule?: boolean;
}

export interface RawNotificationIngestResult {
  status: 'created' | 'deduplicated' | 'ignored';
  transaction?: Transaction;
}

export interface SimulateNotificationResult {
  parsed: ParsedNotification | null;
  classification: ClassificationResult | null;
  status: 'created' | 'deduplicated' | 'ignored' | 'preview';
  transaction?: Transaction;
}

const PRIVACY_MODE_STORAGE_KEY = 'bgd_cash_privacy_mode_v1';
const DEFAULT_SOURCE_OPTIONS = ['Nubank', 'iFood Benefícios', 'Manual'] as const;
const MAX_BATCH_OPS = 450;

export const DEFAULT_CATEGORIES: Category[] = [
  {
    id: 'cat-food',
    name: 'Comida',
    icon: 'fast-food-outline',
    color: '#ef4444',
    type: 'expense',
    isDefault: true,
    keywords: ['ifood', 'rappi', 'restaurante', 'lanche', 'pizza', 'burger', 'padaria', 'cafe'],
    monthlyBudget: null,
  },
  {
    id: 'cat-market',
    name: 'Mercado',
    icon: 'cart-outline',
    color: '#f97316',
    type: 'expense',
    isDefault: true,
    keywords: ['supermercado', 'mercado', 'atacadao', 'assai', 'carrefour', 'hortifruti'],
    monthlyBudget: null,
  },
  {
    id: 'cat-transport',
    name: 'Transporte',
    icon: 'car-sport-outline',
    color: '#f59e0b',
    type: 'expense',
    isDefault: true,
    keywords: ['uber', '99', 'posto', 'gasolina', 'combustivel', 'estacionamento', 'pedagio', 'metro'],
    monthlyBudget: null,
  },
  {
    id: 'cat-housing',
    name: 'Moradia',
    icon: 'home-outline',
    color: '#3b82f6',
    type: 'expense',
    isDefault: true,
    keywords: ['aluguel', 'condominio', 'luz', 'energia', 'agua', 'internet', 'vivo', 'claro', 'iptu'],
    monthlyBudget: null,
  },
  {
    id: 'cat-subs',
    name: 'Assinaturas',
    icon: 'tv-outline',
    color: '#8b5cf6',
    type: 'expense',
    isDefault: true,
    keywords: ['netflix', 'spotify', 'prime', 'disney', 'youtube', 'icloud', 'chatgpt', 'hbo'],
    monthlyBudget: null,
  },
  {
    id: 'cat-health',
    name: 'Saúde',
    icon: 'medkit-outline',
    color: '#10b981',
    type: 'expense',
    isDefault: true,
    keywords: ['farmacia', 'drogasil', 'drogaria', 'academia', 'smartfit', 'medico', 'consulta', 'exame'],
    monthlyBudget: null,
  },
  {
    id: 'cat-leisure',
    name: 'Lazer',
    icon: 'game-controller-outline',
    color: '#ec4899',
    type: 'expense',
    isDefault: true,
    keywords: ['cinema', 'ingresso', 'show', 'bar', 'viagem', 'hotel', 'steam', 'playstation'],
    monthlyBudget: null,
  },
  {
    id: 'cat-shopping',
    name: 'Compras',
    icon: 'bag-handle-outline',
    color: '#6366f1',
    type: 'expense',
    isDefault: true,
    keywords: ['amazon', 'mercado livre', 'shopee', 'shein', 'magalu', 'shopping'],
    monthlyBudget: null,
  },
  {
    id: 'cat-salary',
    name: 'Salário',
    icon: 'cash-outline',
    color: '#059669',
    type: 'income',
    isDefault: true,
    keywords: ['salario', 'pagamento', 'folha', 'adiantamento', '13o'],
    monthlyBudget: null,
  },
  {
    id: 'cat-freelance',
    name: 'Renda Extra',
    icon: 'trending-up-outline',
    color: '#0ea5e9',
    type: 'income',
    isDefault: true,
    keywords: ['freelance', 'pix recebido', 'projeto', 'consultoria', 'venda', 'dividendo'],
    monthlyBudget: null,
  },
  {
    id: 'cat-other',
    name: 'Outros',
    icon: 'pricetag-outline',
    color: '#64748b',
    type: 'both',
    isDefault: true,
    keywords: [],
    monthlyBudget: null,
  },
];

const DEFAULT_BANKS: BankAccount[] = [
  {
    id: 'bank-nubank',
    name: 'Nubank',
    shortName: 'NU',
    color: '#820ad1',
    textColor: '#ffffff',
    icon: 'card-outline',
    connected: true,
    lastSync: 'Via Notificações',
    accountNumber: 'Ag 0001 • Conta Digital',
    balance: 0,
  },
  {
    id: 'bank-itau',
    name: 'Itaú Unibanco',
    shortName: 'IT',
    color: '#ec7000',
    textColor: '#ffffff',
    icon: 'business-outline',
    connected: false,
    accountNumber: 'Captura de Notificações disponível',
    balance: 0,
  },
  {
    id: 'bank-inter',
    name: 'Banco Inter',
    shortName: 'IN',
    color: '#ff7a00',
    textColor: '#ffffff',
    icon: 'wallet-outline',
    connected: false,
    accountNumber: 'Captura de Notificações disponível',
    balance: 0,
  },
  {
    id: 'bank-bradesco',
    name: 'Bradesco',
    shortName: 'BR',
    color: '#cc092f',
    textColor: '#ffffff',
    icon: 'shield-checkmark-outline',
    connected: false,
    accountNumber: 'Captura de Notificações disponível',
    balance: 0,
  },
];

function computeInitials(name: string, email?: string): string {
  const cleanName = name.trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    if (parts[0].length >= 2) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return parts[0][0].toUpperCase();
  }

  const emailPrefix = (email ?? '').split('@')[0]?.replace(/[^a-zA-Z0-9]/g, '') ?? '';
  if (emailPrefix.length >= 2) {
    return emailPrefix.slice(0, 2).toUpperCase();
  }
  return 'BG';
}

function deriveDisplayName(displayName?: string | null, email?: string | null): string {
  const trimmedName = displayName?.trim();
  if (trimmedName) {
    return trimmedName;
  }

  const prefix = (email ?? '').split('@')[0]?.trim();
  if (prefix) {
    return prefix
      .split(/[._-]+/)
      .filter(Boolean)
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join(' ');
  }

  return 'Usuário BGD';
}

function createDefaultProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  const name = overrides.name?.trim() || 'Usuário BGD';
  const email = overrides.email?.trim() || '';
  return {
    name,
    email,
    avatarInitials: computeInitials(name, email),
    monthlyGoal: overrides.monthlyGoal ?? 3500,
    darkMode: overrides.darkMode ?? false,
    autoSuggestCategory: overrides.autoSuggestCategory ?? true,
    notificationsEnabled: overrides.notificationsEnabled ?? true,
    isAuthenticated: overrides.isAuthenticated ?? false,
  };
}

function stripUndefined<T extends object>(obj: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

function slugifyRuleKey(keyword: string): string {
  const clean = normalizeClassifierText(keyword)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || `rule-${Date.now()}`;
}

function sortTransactionsDesc(list: Transaction[]): Transaction[] {
  return [...list].sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
  });
}

function findCompatibleFallbackCategory(
  candidates: Category[],
  targetType: TransactionType | 'both'
): Category {
  const isCompatible = (cat: Category): boolean => {
    if (targetType === 'both') return true;
    return cat.type === 'both' || cat.type === targetType;
  };

  const compatibleOutros = candidates.find(
    (c) => normalizeClassifierText(c.name) === 'outros' && isCompatible(c)
  );
  if (compatibleOutros) return compatibleOutros;

  const sameType = candidates.find((c) => c.type === targetType);
  if (sameType) return sameType;

  const bothType = candidates.find((c) => c.type === 'both');
  if (bothType) return bothType;

  const anyOutros = candidates.find(
    (c) => normalizeClassifierText(c.name) === 'outros'
  );
  if (anyOutros) return anyOutros;

  return candidates[0];
}

function storageKey(uid: string, suffix: string): string {
  return `bgd_cash_${uid}_${suffix}`;
}

@Injectable({
  providedIn: 'root',
})
export class FinanceService {
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(AuthService);
  private readonly nativeInterceptor = inject(NativeInterceptorService);
  private readonly destroyRef = inject(DestroyRef);

  readonly categories = signal<Category[]>([...DEFAULT_CATEGORIES]);
  readonly banks = signal<BankAccount[]>([...DEFAULT_BANKS]);
  readonly transactions = signal<Transaction[]>([]);
  readonly classificationRules = signal<ClassificationRule[]>([]);
  readonly profile = signal<UserProfile>(createDefaultProfile());

  readonly isSyncing = signal<boolean>(false);
  readonly isCloudReady = signal<boolean>(false);
  readonly syncError = signal<string | null>(null);

  readonly selectedMonth = signal<string>(getCurrentMonthKey());
  readonly sourceFilter = signal<string>('all');
  readonly privacyMode = signal<boolean>(this.loadPrivacyMode());

  private activeUid: string | null = null;
  private firestoreUnsubs: Unsubscribe[] = [];
  private bootstrapInFlightUid: string | null = null;
  private initialTransactionsSynced = false;
  private pendingRawQueue: RawNotificationItem[] = [];
  private readonly processingRawIds = new Set<string>();
  private readonly unsubNativeCapture: () => void;
  private readonly visibilityHandler: (() => void) | null = null;

  readonly connectedBanks = computed(() => this.banks().filter((b) => b.connected));

  readonly availableMonths = computed<string[]>(() => {
    const months = new Set<string>([getCurrentMonthKey()]);
    for (const tx of this.transactions()) {
      const monthKey = tx.date?.slice(0, 7);
      if (monthKey && /^\d{4}-\d{2}$/.test(monthKey)) {
        months.add(monthKey);
      }
    }
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  });

  readonly availableSources = computed<string[]>(() => {
    const sources = new Set<string>(DEFAULT_SOURCE_OPTIONS);
    for (const tx of this.transactions()) {
      const label = this.resolveTransactionSourceLabel(tx);
      if (label) {
        sources.add(label);
      }
    }
    return Array.from(sources);
  });

  readonly pastTransactions = computed<Transaction[]>(() =>
    sortTransactionsDesc(this.transactions().filter((t) => t.timing === 'past'))
  );

  readonly upcomingTransactions = computed<Transaction[]>(() =>
    [...this.transactions()]
      .filter((t) => t.timing === 'upcoming')
      .sort((a, b) => a.date.localeCompare(b.date))
  );

  readonly filteredPastTransactions = computed<Transaction[]>(() => {
    const month = this.selectedMonth();
    const source = this.sourceFilter();
    const normalizedSource = source.toLowerCase();

    return this.pastTransactions().filter((tx) => {
      if (month !== 'all' && !tx.date.startsWith(month)) {
        return false;
      }
      if (source !== 'all') {
        const label = this.resolveTransactionSourceLabel(tx).toLowerCase();
        if (label !== normalizedSource) {
          return false;
        }
      }
      return true;
    });
  });

  readonly filteredActivePastTransactions = computed<Transaction[]>(() =>
    this.filteredPastTransactions().filter((tx) => !tx.isIgnored)
  );

  readonly recentFiveTransactions = computed<Transaction[]>(() =>
    this.filteredPastTransactions().slice(0, 5)
  );

  readonly pendingReviewCount = computed<number>(
    () => this.transactions().filter((t) => Boolean(t.needsReview) && !t.isIgnored).length
  );

  readonly totalIncome = computed<number>(() => {
    const raw = this.filteredActivePastTransactions()
      .filter((t) => t.type === 'income' && !t.isRefund)
      .reduce((acc, item) => acc + item.amount, 0);
    return roundCurrency(raw);
  });

  readonly totalExpense = computed<number>(() => {
    let grossExpense = 0;
    let refunds = 0;
    for (const tx of this.filteredActivePastTransactions()) {
      if (tx.type === 'expense') {
        grossExpense += tx.amount;
      } else if (tx.isRefund) {
        refunds += tx.amount;
      }
    }
    return roundCurrency(Math.max(0, grossExpense - refunds));
  });

  readonly currentBalance = computed<number>(() =>
    roundCurrency(this.totalIncome() - this.totalExpense())
  );

  readonly upcomingExpenseTotal = computed<number>(() => {
    const raw = this.upcomingTransactions()
      .filter((t) => t.type === 'expense' && !t.isIgnored)
      .reduce((acc, item) => acc + item.amount, 0);
    return roundCurrency(raw);
  });

  readonly upcomingTotalExpense = this.upcomingExpenseTotal;

  readonly upcomingIncomeTotal = computed<number>(() => {
    const raw = this.upcomingTransactions()
      .filter((t) => t.type === 'income' && !t.isIgnored && !t.isRefund)
      .reduce((acc, item) => acc + item.amount, 0);
    return roundCurrency(raw);
  });

  readonly upcomingTotalIncome = this.upcomingIncomeTotal;

  readonly paceComparison = computed<PaceComparison>(() => {
    const selMonth = this.selectedMonth();
    const targetMonth = selMonth === 'all' ? getCurrentMonthKey() : selMonth;
    const prevMonth = getPreviousMonthKey(targetMonth);
    const source = this.sourceFilter();

    const currentSpent = this.computeNetExpenseForMonth(targetMonth, source);
    const previousSpent = this.computeNetExpenseForMonth(prevMonth, source);

    const deltaPercent =
      previousSpent > 0
        ? Math.round(((currentSpent - previousSpent) / previousSpent) * 1000) / 10
        : null;

    const daysElapsed = this.computeDaysElapsedInMonth(targetMonth);
    const dailyAverage = roundCurrency(currentSpent / daysElapsed);

    return {
      currentSpent,
      previousSpent,
      deltaPercent,
      dailyAverage,
      daysElapsed,
    };
  });

  readonly expensesByCategory = computed<CategorySummary[]>(() => {
    const activeTx = this.filteredActivePastTransactions();
    const map = new Map<string, { total: number; count: number }>();

    for (const tx of activeTx) {
      if (tx.type === 'expense') {
        const prev = map.get(tx.categoryId) ?? { total: 0, count: 0 };
        map.set(tx.categoryId, {
          total: prev.total + tx.amount,
          count: prev.count + 1,
        });
      } else if (tx.isRefund) {
        const prev = map.get(tx.categoryId) ?? { total: 0, count: 0 };
        map.set(tx.categoryId, {
          total: prev.total - tx.amount,
          count: prev.count,
        });
      }
    }

    const netEntries: Array<{ catId: string; total: number; count: number }> = [];
    for (const [catId, data] of map.entries()) {
      const netTotal = roundCurrency(Math.max(0, data.total));
      if (netTotal > 0) {
        netEntries.push({ catId, total: netTotal, count: data.count });
      }
    }

    const totalExp = roundCurrency(
      netEntries.reduce((sum, entry) => sum + entry.total, 0)
    );

    const summaries: CategorySummary[] = netEntries.map(({ catId, total, count }) => {
      const category = this.getCategoryById(catId);
      const budget =
        typeof category.monthlyBudget === 'number' && category.monthlyBudget > 0
          ? roundCurrency(category.monthlyBudget)
          : null;
      const budgetUsagePercent =
        budget !== null ? Math.round((total / budget) * 100) : null;

      return {
        category,
        total,
        count,
        percentage: totalExp > 0 ? Math.round((total / totalExp) * 100) : 0,
        budget,
        budgetUsagePercent,
      };
    });

    return summaries.sort((a, b) => b.total - a.total);
  });

  readonly topMerchants = computed<MerchantSummary[]>(() => {
    const expenses = this.filteredActivePastTransactions().filter(
      (tx) => tx.type === 'expense' && !tx.isRefund
    );
    const totalExp = roundCurrency(
      expenses.reduce((sum, tx) => sum + tx.amount, 0)
    );

    const grouped = new Map<
      string,
      {
        merchant: string;
        total: number;
        count: number;
        lastDate: string;
        categoryColor: string;
      }
    >();

    for (const tx of expenses) {
      const key =
        extractMerchantKey(tx.title) || normalizeClassifierText(tx.title) || tx.title.toLowerCase();
      const cat = this.getCategoryById(tx.categoryId);
      const prev = grouped.get(key);
      if (!prev) {
        grouped.set(key, {
          merchant: tx.title,
          total: tx.amount,
          count: 1,
          lastDate: tx.date,
          categoryColor: cat.color,
        });
      } else {
        grouped.set(key, {
          merchant: tx.date >= prev.lastDate ? tx.title : prev.merchant,
          total: roundCurrency(prev.total + tx.amount),
          count: prev.count + 1,
          lastDate: tx.date >= prev.lastDate ? tx.date : prev.lastDate,
          categoryColor: tx.date >= prev.lastDate ? cat.color : prev.categoryColor,
        });
      }
    }

    return Array.from(grouped.values())
      .map((item) => ({
        ...item,
        total: roundCurrency(item.total),
        percentage: totalExp > 0 ? Math.round((item.total / totalExp) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);
  });

  readonly recurringExpenses = computed<Transaction[]>(() =>
    this.filteredActivePastTransactions().filter(
      (tx) => tx.type === 'expense' && Boolean(tx.isRecurring)
    )
  );

  readonly recurringMonthlyTotal = computed<number>(() =>
    roundCurrency(this.recurringExpenses().reduce((sum, tx) => sum + tx.amount, 0))
  );

  readonly monthlyEvolution = computed<MonthlyPoint[]>(() => {
    const selMonth = this.selectedMonth();
    const anchorMonth = selMonth === 'all' ? getCurrentMonthKey() : selMonth;
    const source = this.sourceFilter();
    const normalizedSource = source.toLowerCase();
    const allPast = this.pastTransactions();

    const monthKeys = [-5, -4, -3, -2, -1, 0].map((offset) =>
      shiftMonthKey(anchorMonth, offset)
    );

    return monthKeys.map((monthKey) => {
      let income = 0;
      let grossExpense = 0;
      let refunds = 0;

      for (const tx of allPast) {
        if (tx.isIgnored || !tx.date.startsWith(monthKey)) continue;
        if (source !== 'all') {
          const label = this.resolveTransactionSourceLabel(tx).toLowerCase();
          if (label !== normalizedSource) continue;
        }

        if (tx.type === 'expense') {
          grossExpense += tx.amount;
        } else if (tx.isRefund) {
          refunds += tx.amount;
        } else {
          income += tx.amount;
        }
      }

      return {
        month: formatShortMonthLabel(monthKey),
        monthKey,
        income: roundCurrency(income),
        expense: roundCurrency(Math.max(0, grossExpense - refunds)),
      };
    });
  });

  constructor() {
    this.applyDarkMode(this.profile().darkMode);
    this.updateAppBadge();

    this.unsubNativeCapture = this.nativeInterceptor.onNotificationCaptured((item) => {
      if (this.activeUid) {
        void this.ingestRawNotification(item);
      }
    });

    if (typeof document !== 'undefined') {
      this.visibilityHandler = () => {
        if (document.visibilityState === 'visible' && this.activeUid) {
          void this.drainNativeQueue();
          void this.nativeInterceptor.refreshStatus();
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    effect(() => {
      const uid = this.auth.uid();
      untracked(() => {
        this.handleAuthUidChange(uid);
      });
    });

    this.destroyRef.onDestroy(() => {
      this.teardownFirestoreListeners();
      this.unsubNativeCapture();
      if (this.visibilityHandler && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.visibilityHandler);
      }
    });
  }

  init(): void {
    this.applyDarkMode(this.profile().darkMode);
    this.updateAppBadge();
  }

  toggleTheme(): void {
    const nextDark = !this.profile().darkMode;
    this.updateProfile({ darkMode: nextDark });
  }

  togglePrivacyMode(): void {
    const next = !this.privacyMode();
    this.privacyMode.set(next);
    this.saveToStorage(PRIVACY_MODE_STORAGE_KEY, next);
  }

  updateAppBadge(): void {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as BadgingNavigator;
    const count = this.pendingReviewCount();
    if (count > 0 && typeof nav.setAppBadge === 'function') {
      nav.setAppBadge(count).catch(() => undefined);
    } else if (count === 0 && typeof nav.clearAppBadge === 'function') {
      nav.clearAppBadge().catch(() => undefined);
    }
  }

  async requestNotificationPermission(): Promise<boolean> {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      const permission = await Notification.requestPermission();
      return permission === 'granted';
    }
    return false;
  }

  sendNotification(title: string, body: string): void {
    if (!this.profile().notificationsEnabled) {
      return;
    }

    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(title, {
          body,
          icon: 'assets/icons/icon-192x192.png',
          badge: 'assets/icons/icon-72x72.png',
        });
      } catch {
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
          navigator.serviceWorker.ready
            .then((reg) =>
              reg.showNotification(title, {
                body,
                icon: 'assets/icons/icon-192x192.png',
                badge: 'assets/icons/icon-72x72.png',
              })
            )
            .catch(() => undefined);
        }
      }
    }
  }

  getCategoryById(id: string): Category {
    return (
      this.categories().find((c) => c.id === id) ?? {
        id: 'cat-other',
        name: 'Outros',
        icon: 'pricetag-outline',
        color: '#64748b',
        type: 'both',
        monthlyBudget: null,
      }
    );
  }

  getBankById(id?: string): BankAccount | undefined {
    if (!id) return undefined;
    return this.banks().find((b) => b.id === id);
  }

  resolveTransactionSourceLabel(tx: Transaction): string {
    if (tx.sourceApp?.trim()) {
      return tx.sourceApp.trim();
    }
    const bank = this.getBankById(tx.bankId);
    if (bank) {
      return bank.name;
    }
    switch (tx.source) {
      case 'manual':
        return 'Manual';
      case 'import':
        return 'Extrato';
      case 'notification':
        return 'Notificação';
      case 'bank':
        return 'Banco';
    }
  }

  predictCategory(
    description: string,
    type: TransactionType,
    isRefund = false
  ): ClassificationResult {
    return classifyTransaction({
      description,
      type,
      isRefund,
      categories: this.categories(),
      rules: this.classificationRules(),
      autoClassify: this.profile().autoSuggestCategory,
    });
  }

  inferCategoryForTitle(title: string, type: TransactionType): string {
    const prediction = this.predictCategory(title, type);
    return prediction.categoryId || this.getFallbackCategoryId(type);
  }

  addTransaction(payload: AddTransactionPayload): Transaction {
    const cleanTitle = payload.title.trim();
    const roundedAmount = roundCurrency(Math.abs(Number(payload.amount)));
    const source: TransactionSource = payload.source ?? 'manual';
    const isRefund = Boolean(payload.isRefund);
    const isIgnored = Boolean(payload.isIgnored);

    const prediction = !payload.categoryId
      ? this.predictCategory(cleanTitle, payload.type, isRefund)
      : null;
    const categoryId =
      payload.categoryId?.trim() ||
      prediction?.categoryId ||
      this.getFallbackCategoryId(payload.type);

    const bankName = payload.bankId ? this.getBankById(payload.bankId)?.name : undefined;
    const sourceApp =
      payload.sourceApp?.trim() ||
      bankName ||
      (source === 'manual' ? 'Manual' : undefined);

    const nowIso = new Date().toISOString();
    const id = payload.externalId
      ? `tx-${payload.externalId}`
      : `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const newTx: Transaction = {
      id,
      title: cleanTitle,
      merchant:
        payload.merchant?.trim() ||
        (source === 'bank' ? cleanTitle.toUpperCase() : 'Lançamento Manual'),
      amount: roundedAmount,
      type: payload.type,
      timing: payload.timing,
      date: payload.date,
      categoryId,
      suggestedCategoryId: payload.suggestedCategoryId ?? prediction?.categoryId,
      needsReview: payload.needsReview ?? false,
      source,
      bankId: payload.bankId,
      notes: payload.notes,
      externalId: payload.externalId,
      sourceApp,
      rawNotification: payload.rawNotification,
      isRecurring: Boolean(payload.isRecurring),
      isIgnored,
      isRefund,
      reconciled: Boolean(payload.reconciled),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const updated = sortTransactionsDesc([
      newTx,
      ...this.transactions().filter((tx) => tx.id !== newTx.id),
    ]);
    this.transactions.set(updated);
    this.persistLocalTransactions(updated);

    if (
      payload.learnRule !== false &&
      this.profile().autoSuggestCategory &&
      cleanTitle.length >= 2 &&
      !isIgnored
    ) {
      this.learnMerchantRule(cleanTitle, categoryId);
    }

    this.updateAppBadge();
    void this.triggerHaptic('light');
    void this.persistTransactionToFirestore(newTx);

    return newTx;
  }

  updateTransaction(
    id: string,
    patch: Partial<Transaction>,
    options?: { rememberRule?: boolean }
  ): Transaction | null {
    const existing = this.transactions().find((tx) => tx.id === id);
    if (!existing) return null;

    const nowIso = new Date().toISOString();
    const nextTitle =
      patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const nextAmount =
      patch.amount !== undefined
        ? roundCurrency(Math.abs(Number(patch.amount)))
        : existing.amount;
    const nextCategoryId = patch.categoryId ?? existing.categoryId;

    const updatedTx: Transaction = {
      ...existing,
      ...patch,
      id: existing.id,
      title: nextTitle,
      amount: nextAmount,
      categoryId: nextCategoryId,
      updatedAt: nowIso,
    };

    const updatedList = sortTransactionsDesc(
      this.transactions().map((tx) => (tx.id === id ? updatedTx : tx))
    );
    this.transactions.set(updatedList);
    this.persistLocalTransactions(updatedList);

    if (
      patch.categoryId &&
      patch.categoryId !== existing.categoryId &&
      options?.rememberRule !== false &&
      this.profile().autoSuggestCategory &&
      !updatedTx.isIgnored
    ) {
      this.learnMerchantRule(updatedTx.title, updatedTx.categoryId);
    }

    this.updateAppBadge();
    void this.persistTransactionToFirestore(updatedTx);

    return updatedTx;
  }

  confirmTransactionCategory(
    id: string,
    categoryId?: string,
    rememberRule = true
  ): void {
    const existing = this.transactions().find((tx) => tx.id === id);
    if (!existing) return;

    const targetCategoryId = categoryId?.trim() || existing.categoryId;
    const nowIso = new Date().toISOString();
    const updatedTx: Transaction = {
      ...existing,
      categoryId: targetCategoryId,
      needsReview: false,
      updatedAt: nowIso,
    };

    const updatedList = this.transactions().map((tx) =>
      tx.id === id ? updatedTx : tx
    );
    this.transactions.set(updatedList);
    this.persistLocalTransactions(updatedList);

    if (rememberRule && this.profile().autoSuggestCategory && !updatedTx.isIgnored) {
      this.learnMerchantRule(updatedTx.title, targetCategoryId);
    }

    this.updateAppBadge();
    void this.triggerHaptic('light');
    void this.persistTransactionToFirestore(updatedTx);
  }

  updateTransactionCategory(txId: string, newCategoryId: string): void {
    this.confirmTransactionCategory(txId, newCategoryId, true);
  }

  realizeUpcomingTransaction(txId: string): void {
    const existing = this.transactions().find((tx) => tx.id === txId);
    if (!existing) return;

    const today = toSaoPauloDateString();
    const nowIso = new Date().toISOString();
    const updatedTx: Transaction = {
      ...existing,
      timing: 'past',
      date: today,
      needsReview: false,
      updatedAt: nowIso,
    };

    const updatedList = sortTransactionsDesc(
      this.transactions().map((tx) => (tx.id === txId ? updatedTx : tx))
    );
    this.transactions.set(updatedList);
    this.persistLocalTransactions(updatedList);
    this.updateAppBadge();
    void this.triggerHaptic('medium');
    void this.persistTransactionToFirestore(updatedTx);
  }

  deleteTransaction(txId: string): void {
    const updated = this.transactions().filter((tx) => tx.id !== txId);
    this.transactions.set(updated);
    this.persistLocalTransactions(updated);
    this.updateAppBadge();
    void this.triggerHaptic('medium');

    const uid = this.activeUid;
    if (uid) {
      void deleteDoc(doc(this.firebase.db, 'users', uid, 'transactions', txId)).catch(
        () => undefined
      );
    }
  }

  addCategory(payload: {
    name: string;
    icon: string;
    color: string;
    type: TransactionType | 'both';
    monthlyBudget?: number | null;
    keywords?: string[];
  }): Category {
    const cleanName = payload.name.trim();
    const budget =
      payload.monthlyBudget !== undefined &&
      payload.monthlyBudget !== null &&
      Number.isFinite(Number(payload.monthlyBudget)) &&
      Number(payload.monthlyBudget) > 0
        ? roundCurrency(Number(payload.monthlyBudget))
        : null;

    const newCat: Category = {
      id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      icon: payload.icon || 'pricetag-outline',
      color: payload.color || '#10b981',
      type: payload.type,
      isDefault: false,
      keywords: payload.keywords ?? [cleanName.toLowerCase()],
      monthlyBudget: budget,
    };

    const updated = [...this.categories(), newCat];
    this.categories.set(updated);
    this.persistLocalCategories(updated);

    const uid = this.activeUid;
    if (uid) {
      void setDoc(
        doc(this.firebase.db, 'users', uid, 'categories', newCat.id),
        stripUndefined(newCat),
        { merge: true }
      ).catch(() => undefined);
    }

    return newCat;
  }

  updateCategory(
    id: string,
    patch: Partial<Omit<Category, 'id'>>
  ): Category | null {
    const existing = this.categories().find((c) => c.id === id);
    if (!existing) return null;

    const nextName =
      patch.name !== undefined ? patch.name.trim() || existing.name : existing.name;
    let nextBudget = existing.monthlyBudget ?? null;
    if (patch.monthlyBudget !== undefined) {
      nextBudget =
        patch.monthlyBudget !== null &&
        Number.isFinite(Number(patch.monthlyBudget)) &&
        Number(patch.monthlyBudget) > 0
          ? roundCurrency(Number(patch.monthlyBudget))
          : null;
    }

    const updatedCat: Category = {
      ...existing,
      ...patch,
      id: existing.id,
      name: nextName,
      monthlyBudget: nextBudget,
    };

    const updatedList = this.categories().map((c) => (c.id === id ? updatedCat : c));
    this.categories.set(updatedList);
    this.persistLocalCategories(updatedList);

    const uid = this.activeUid;
    if (uid) {
      void setDoc(
        doc(this.firebase.db, 'users', uid, 'categories', id),
        stripUndefined(updatedCat),
        { merge: true }
      ).catch(() => undefined);
    }

    return updatedCat;
  }

  removeCategory(catId: string): boolean {
    const list = this.categories();
    if (list.length <= 2) return false;

    const target = list.find((c) => c.id === catId);
    if (!target) return false;

    const remainingCats = list.filter((c) => c.id !== catId);
    const defaultFallback = findCompatibleFallbackCategory(remainingCats, target.type);
    const nowIso = new Date().toISOString();

    const migratedTransactions: Transaction[] = [];
    const updatedTransactions = this.transactions().map((tx) => {
      if (tx.categoryId !== catId && tx.suggestedCategoryId !== catId) {
        return tx;
      }
      const txFallback = findCompatibleFallbackCategory(remainingCats, tx.type);
      const nextTx: Transaction = {
        ...tx,
        categoryId: tx.categoryId === catId ? (txFallback?.id ?? defaultFallback.id) : tx.categoryId,
        suggestedCategoryId:
          tx.suggestedCategoryId === catId
            ? txFallback?.id ?? defaultFallback.id
            : tx.suggestedCategoryId,
        updatedAt: nowIso,
      };
      migratedTransactions.push(nextTx);
      return nextTx;
    });

    const removedRules = this.classificationRules().filter(
      (r) => r.categoryId === catId
    );
    const remainingRules = this.classificationRules().filter(
      (r) => r.categoryId !== catId
    );

    this.categories.set(remainingCats);
    this.transactions.set(updatedTransactions);
    this.classificationRules.set(remainingRules);

    this.persistLocalCategories(remainingCats);
    this.persistLocalTransactions(updatedTransactions);
    this.persistLocalRules(remainingRules);

    const uid = this.activeUid;
    if (uid) {
      void this.commitCategoryRemovalBatch(
        uid,
        catId,
        migratedTransactions,
        removedRules
      );
    }

    return true;
  }

  learnMerchantRule(
    description: string,
    categoryId: string
  ): ClassificationRule | null {
    const keyword = extractMerchantKey(description);
    if (!keyword || keyword.length < 2 || !categoryId) {
      return null;
    }
    return this.upsertRule(keyword, categoryId);
  }

  addManualRule(
    keyword: string,
    categoryId: string
  ): ClassificationRule | null {
    const normalized = normalizeClassifierText(keyword);
    if (!normalized || normalized.length < 2 || !categoryId) {
      return null;
    }
    return this.upsertRule(normalized, categoryId);
  }

  removeRule(ruleId: string): void {
    const updated = this.classificationRules().filter((r) => r.id !== ruleId);
    this.classificationRules.set(updated);
    this.persistLocalRules(updated);

    const uid = this.activeUid;
    if (uid) {
      void deleteDoc(
        doc(this.firebase.db, 'users', uid, 'classification_rules', ruleId)
      ).catch(() => undefined);
    }
  }

  async ingestRawNotification(
    item: RawNotificationItem
  ): Promise<RawNotificationIngestResult> {
    const parsed = parseBankNotification({
      app: item.appLabel,
      packageName: item.packageName,
      title: item.title,
      text: item.text,
      postedAt: item.postedAt,
    });

    if (!parsed) {
      return { status: 'ignored' };
    }

    const externalId = buildNotificationIdempotencyKey({
      amount: parsed.amount,
      title: parsed.title,
      postedAt: parsed.postedAt,
    });
    const txId = `tx-ntf-${externalId}`;

    const existingList = this.transactions();
    const existsByKey = existingList.some(
      (tx) => tx.id === txId || tx.externalId === externalId
    );
    if (existsByKey) {
      return { status: 'deduplicated' };
    }

    const isSemanticDup = isDuplicateNotification(
      {
        amount: parsed.amount,
        title: parsed.title,
        sourceApp: parsed.sourceApp,
        postedAt: parsed.postedAt,
        createdAt: parsed.postedAtIso,
      },
      existingList,
      90_000
    );
    if (isSemanticDup) {
      return { status: 'deduplicated' };
    }

    const classification = classifyTransaction({
      description: parsed.title,
      type: parsed.type,
      isRefund: parsed.isRefund,
      categories: this.categories(),
      rules: this.classificationRules(),
      autoClassify: this.profile().autoSuggestCategory,
    });

    const nowIso = new Date().toISOString();
    const tx: Transaction = {
      id: txId,
      externalId,
      title: parsed.title,
      merchant: parsed.merchant,
      amount: roundCurrency(parsed.amount),
      type: parsed.type,
      timing: 'past',
      date: parsed.date,
      categoryId: classification.categoryId || this.getFallbackCategoryId(parsed.type),
      suggestedCategoryId: classification.categoryId || undefined,
      needsReview: parsed.isIgnored ? false : classification.needsReview,
      source: 'notification',
      sourceApp: parsed.sourceApp,
      rawNotification: parsed.rawText,
      isIgnored: parsed.isIgnored,
      isRefund: parsed.isRefund,
      isRecurring: false,
      reconciled: false,
      createdAt: parsed.postedAtIso,
      updatedAt: nowIso,
    };

    const updated = sortTransactionsDesc([
      tx,
      ...this.transactions().filter((existing) => existing.id !== tx.id),
    ]);
    this.transactions.set(updated);
    this.persistLocalTransactions(updated);

    await this.persistTransactionToFirestore(tx);
    this.updateAppBadge();
    void this.triggerHaptic('light');

    if (!parsed.isIgnored && this.profile().notificationsEnabled) {
      this.sendNotification(
        `Nova transação • ${parsed.sourceApp}`,
        `${tx.title} (${formatBrl(tx.amount)})`
      );
    }

    return { status: 'created', transaction: tx };
  }

  async simulateNotification(input: {
    app: string;
    title: string;
    text: string;
    save?: boolean;
  }): Promise<SimulateNotificationResult> {
    const nowMs = Date.now();
    const parsed = parseBankNotification(
      {
        app: input.app,
        title: input.title,
        text: input.text,
        postedAt: nowMs,
      },
      nowMs
    );

    if (!parsed) {
      return {
        parsed: null,
        classification: null,
        status: 'ignored',
      };
    }

    const classification = classifyTransaction({
      description: parsed.title,
      type: parsed.type,
      isRefund: parsed.isRefund,
      categories: this.categories(),
      rules: this.classificationRules(),
      autoClassify: this.profile().autoSuggestCategory,
    });

    if (!input.save) {
      return {
        parsed,
        classification,
        status: 'preview',
      };
    }

    const normalizedApp = normalizeClassifierText(input.app);
    const matchedPreset = BANK_APP_PRESETS.find(
      (preset) =>
        normalizeClassifierText(preset.label) === normalizedApp ||
        preset.packageName.toLowerCase() === input.app.trim().toLowerCase()
    );

    const rawItem: RawNotificationItem = {
      id: `sim-${nowMs}`,
      packageName: matchedPreset?.packageName ?? '',
      appLabel: input.app,
      title: input.title,
      text: input.text,
      postedAt: nowMs,
      processed: false,
    };

    const result = await this.ingestRawNotification(rawItem);
    return {
      parsed,
      classification,
      status: result.status,
      transaction: result.transaction,
    };
  }

  importStatementPreview(
    content: string,
    options?: StatementParseOptions
  ): StatementImportPreview {
    const parsedMeta = parseStatementWithMetadata(content, options);
    const reconciled = reconcileStatementRows(
      parsedMeta.rows,
      this.transactions(),
      this.categories(),
      this.classificationRules(),
      this.profile().autoSuggestCategory
    );

    return {
      ...reconciled,
      format: parsedMeta.format,
      detectedBank: parsedMeta.detectedBank,
      isCreditCardStatement: parsedMeta.isCreditCardStatement,
      skippedRows: parsedMeta.skippedRows,
    };
  }

  async applyStatementImport(
    preview: StatementImportPreview,
    selectedExternalIds: string[]
  ): Promise<{ created: number; reconciled: number }> {
    const selectedSet = new Set(selectedExternalIds);
    const nowIso = new Date().toISOString();

    const currentList = this.transactions();
    const existingById = new Map(currentList.map((tx) => [tx.id, tx]));
    const existingExternalIds = new Set(
      currentList.map((tx) => tx.externalId).filter((ext): ext is string => Boolean(ext))
    );

    const createdTxs: Transaction[] = [];
    for (const item of preview.newItems) {
      if (!selectedSet.has(item.row.externalId)) continue;
      const txId = `tx-${item.row.externalId}`;
      if (existingById.has(txId) || existingExternalIds.has(item.row.externalId)) {
        continue;
      }

      const newTx: Transaction = {
        id: txId,
        externalId: item.row.externalId,
        title: item.row.title,
        merchant: item.row.merchant,
        amount: roundCurrency(item.row.amount),
        type: item.row.type,
        timing: 'past',
        date: item.row.date,
        categoryId: item.categoryId || this.getFallbackCategoryId(item.row.type),
        suggestedCategoryId: item.categoryId || undefined,
        needsReview: item.row.isIgnored ? false : item.needsReview,
        source: 'import',
        sourceApp: item.row.sourceApp,
        notes:
          item.row.rawDescription && item.row.rawDescription !== item.row.title
            ? item.row.rawDescription
            : undefined,
        isRefund: item.row.isRefund,
        isIgnored: item.row.isIgnored,
        isRecurring: false,
        reconciled: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      createdTxs.push(newTx);
      existingById.set(newTx.id, newTx);
      existingExternalIds.add(item.row.externalId);
    }

    const reconciledTxs: Transaction[] = [];
    const reconciledIds = new Set<string>();
    for (const item of preview.reconciledItems) {
      const targetId = item.matchedTransactionId;
      if (!targetId || reconciledIds.has(targetId)) continue;
      const matched = existingById.get(targetId);
      if (!matched) continue;

      const updatedTx: Transaction = {
        ...matched,
        reconciled: true,
        updatedAt: nowIso,
      };
      reconciledTxs.push(updatedTx);
      reconciledIds.add(targetId);
      existingById.set(targetId, updatedTx);
    }

    if (createdTxs.length === 0 && reconciledTxs.length === 0) {
      return { created: 0, reconciled: 0 };
    }

    const mergedList = sortTransactionsDesc(Array.from(existingById.values()));
    this.transactions.set(mergedList);
    this.persistLocalTransactions(mergedList);

    const uid = this.activeUid;
    if (uid) {
      const ops = [...createdTxs, ...reconciledTxs];
      await this.commitTransactionsBatch(uid, ops);
    }

    this.updateAppBadge();
    void this.triggerHaptic('medium');

    return {
      created: createdTxs.length,
      reconciled: reconciledTxs.length,
    };
  }

  async exportTransactionsCsv(
    transactions?: Transaction[]
  ): Promise<'native' | 'share' | 'download'> {
    const list = transactions ?? this.filteredPastTransactions();
    const csv = buildTransactionsCsv(list, this.categories());
    const period = this.selectedMonth() === 'all' ? 'completo' : this.selectedMonth();
    const filename = `bgd-cash-extrato-${period}.csv`;

    if (this.nativeInterceptor.isNativeAndroid()) {
      const nativeOk = await this.nativeInterceptor.exportCsv(filename, csv);
      if (nativeOk) {
        return 'native';
      }
    }

    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof File !== 'undefined'
    ) {
      try {
        const file = new File([csv], filename, { type: 'text/csv;charset=utf-8' });
        const canShareFiles =
          typeof navigator.canShare !== 'function' ||
          navigator.canShare({ files: [file] });
        if (canShareFiles) {
          await navigator.share({
            title: 'Extrato BGD Cash',
            text: `Extrato financeiro (${period})`,
            files: [file],
          });
          return 'share';
        }
      } catch (err) {
        const isAbort =
          typeof err === 'object' &&
          err !== null &&
          'name' in err &&
          (err as { name?: unknown }).name === 'AbortError';
        if (isAbort) {
          return 'share';
        }
      }
    }

    if (
      typeof document !== 'undefined' &&
      typeof Blob !== 'undefined' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    ) {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return 'download';
  }

  toggleBankConnection(bankId: string): void {
    const nowStr = 'Agora mesmo';
    const updated = this.banks().map((bank) => {
      if (bank.id !== bankId) return bank;
      const nextConnected = !bank.connected;
      return {
        ...bank,
        connected: nextConnected,
        lastSync: nextConnected ? nowStr : undefined,
        accountNumber: nextConnected
          ? bank.accountNumber.includes('Ag')
            ? bank.accountNumber
            : 'Ag 0001 • Conta Conectada'
          : 'Captura de Notificações disponível',
        balance: nextConnected ? bank.balance : 0,
      };
    });
    this.banks.set(updated);
    if (this.activeUid) {
      this.saveToStorage(storageKey(this.activeUid, 'banks'), updated);
    }
  }

  syncConnectedBanks(): number {
    const connected = this.connectedBanks();
    if (connected.length === 0) return 0;

    const primaryBank = connected[0];
    const samples = [
      {
        title: 'iFood • Pizzaria Napolitana',
        merchant: 'IFOOD *PIZZARIA',
        amount: 82.5,
        type: 'expense' as TransactionType,
        timing: 'past' as TransactionTiming,
      },
      {
        title: 'Uber • Corrida Centro',
        merchant: 'UBER *TRIP',
        amount: 49.9,
        type: 'expense' as TransactionType,
        timing: 'past' as TransactionTiming,
      },
      {
        title: 'Spotify Premium Duo',
        merchant: 'SPOTIFY BRASIL',
        amount: 27.9,
        type: 'expense' as TransactionType,
        timing: 'upcoming' as TransactionTiming,
      },
    ];

    const pick = samples[Math.floor(Math.random() * samples.length)];
    const prediction = this.predictCategory(pick.title, pick.type);

    this.addTransaction({
      title: pick.title,
      merchant: pick.merchant,
      amount: pick.amount,
      type: pick.type,
      timing: pick.timing,
      date: toSaoPauloDateString(),
      categoryId: prediction.categoryId,
      suggestedCategoryId: prediction.categoryId,
      needsReview: true,
      source: 'bank',
      bankId: primaryBank.id,
      sourceApp: primaryBank.name,
      notes: 'Sincronizado manualmente • Confirme ou altere a categoria',
      learnRule: false,
    });

    const updatedBanks = this.banks().map((b) =>
      b.connected ? { ...b, lastSync: 'Sincronizado agora' } : b
    );
    this.banks.set(updatedBanks);
    if (this.activeUid) {
      this.saveToStorage(storageKey(this.activeUid, 'banks'), updatedBanks);
    }

    this.sendNotification(
      'Nova transação sincronizada!',
      `${pick.title} (${formatBrl(pick.amount)}) aguardando revisão.`
    );

    return 1;
  }

  updateProfile(partial: Partial<UserProfile>): void {
    const current = this.profile();
    const nextName = partial.name !== undefined ? partial.name.trim() || current.name : current.name;
    const nextEmail = partial.email !== undefined ? partial.email.trim() : current.email;
    const updated: UserProfile = {
      ...current,
      ...partial,
      name: nextName,
      email: nextEmail,
      avatarInitials: computeInitials(nextName, nextEmail),
    };

    if (partial.darkMode !== undefined) {
      this.applyDarkMode(partial.darkMode);
    }

    this.profile.set(updated);

    const uid = this.activeUid;
    if (uid) {
      this.saveToStorage(storageKey(uid, 'profile'), updated);
      const docPayload = stripUndefined({
        name: updated.name,
        email: updated.email,
        darkMode: updated.darkMode,
        autoSuggestCategory: updated.autoSuggestCategory,
        notificationsEnabled: updated.notificationsEnabled,
        monthlyGoal: updated.monthlyGoal,
        updatedAt: new Date().toISOString(),
      });
      void setDoc(doc(this.firebase.db, 'users', uid), docPayload, { merge: true }).catch(
        () => undefined
      );
    }
  }

  login(email: string, name?: string): void {
    const current = this.profile();
    const displayName = name?.trim() || current.name || deriveDisplayName(null, email);
    this.updateProfile({
      email: email.trim() || current.email,
      name: displayName,
      isAuthenticated: true,
    });
  }

  logout(): void {
    this.updateProfile({ isAuthenticated: false });
    void this.auth.logout();
  }

  resetDemoData(): void {
    const existingIds = new Set(this.categories().map((c) => c.id));
    const missingDefaults = DEFAULT_CATEGORIES.filter((c) => !existingIds.has(c.id));
    if (missingDefaults.length === 0) {
      return;
    }

    const updatedCats = [...this.categories(), ...missingDefaults];
    this.categories.set(updatedCats);
    this.persistLocalCategories(updatedCats);

    const uid = this.activeUid;
    if (uid) {
      void this.seedCategoriesToFirestore(uid, missingDefaults);
    }
  }

  private handleAuthUidChange(uid: string | null): void {
    if (uid === this.activeUid) {
      return;
    }

    const previousUid = this.activeUid;
    this.teardownFirestoreListeners();
    this.activeUid = uid;
    this.initialTransactionsSynced = false;
    this.pendingRawQueue = [];
    this.processingRawIds.clear();
    this.bootstrapInFlightUid = null;

    if (!uid) {
      const keepDarkMode = this.profile().darkMode;
      this.transactions.set([]);
      this.classificationRules.set([]);
      this.categories.set([...DEFAULT_CATEGORIES]);
      this.banks.set([...DEFAULT_BANKS]);
      this.profile.set(
        createDefaultProfile({ darkMode: keepDarkMode, isAuthenticated: false })
      );
      this.isCloudReady.set(false);
      this.isSyncing.set(false);
      this.syncError.set(null);
      if (previousUid) {
        this.clearUserCaches(previousUid);
      }
      this.updateAppBadge();
      return;
    }

    this.hydrateFromLocalCache(uid);
    this.startFirestoreSync(uid);
  }

  private hydrateFromLocalCache(uid: string): void {
    const authUser = this.auth.currentUser();
    const fallbackProfile = createDefaultProfile({
      name: deriveDisplayName(authUser?.displayName, authUser?.email),
      email: authUser?.email ?? '',
      darkMode: this.profile().darkMode,
      isAuthenticated: true,
    });

    const cachedProfile = this.loadFromStorage<UserProfile | null>(
      storageKey(uid, 'profile'),
      null
    );
    const resolvedProfile = cachedProfile
      ? createDefaultProfile({
          ...cachedProfile,
          email: cachedProfile.email || fallbackProfile.email,
          isAuthenticated: true,
        })
      : fallbackProfile;

    this.profile.set(resolvedProfile);
    this.applyDarkMode(resolvedProfile.darkMode);

    const cachedCategories = this.loadFromStorage<Category[] | null>(
      storageKey(uid, 'categories'),
      null
    );
    if (cachedCategories && cachedCategories.length > 0) {
      this.categories.set(cachedCategories);
    } else {
      this.categories.set([...DEFAULT_CATEGORIES]);
    }

    const cachedTransactions = this.loadFromStorage<Transaction[]>(
      storageKey(uid, 'transactions'),
      []
    );
    this.transactions.set(sortTransactionsDesc(cachedTransactions));

    const cachedRules = this.loadFromStorage<ClassificationRule[]>(
      storageKey(uid, 'rules'),
      []
    );
    this.classificationRules.set(cachedRules);

    const cachedBanks = this.loadFromStorage<BankAccount[] | null>(
      storageKey(uid, 'banks'),
      null
    );
    if (cachedBanks && cachedBanks.length > 0) {
      this.banks.set(cachedBanks);
    }

    this.updateAppBadge();
  }

  private startFirestoreSync(uid: string): void {
    this.isSyncing.set(true);
    this.syncError.set(null);

    const db = this.firebase.db;

    // 1. User profile doc
    const userDocRef = doc(db, 'users', uid);
    const unsubProfile = onSnapshot(
      userDocRef,
      (snap) => {
        if (this.activeUid !== uid) return;
        if (!snap.exists()) {
          void this.bootstrapNewUser(uid);
          return;
        }
        const data = snap.data();
        const current = this.profile();
        const authUser = this.auth.currentUser();
        const nextName =
          typeof data['name'] === 'string' && data['name'].trim()
            ? data['name'].trim()
            : current.name || deriveDisplayName(authUser?.displayName, authUser?.email);
        const nextEmail =
          typeof data['email'] === 'string' && data['email'].trim()
            ? data['email'].trim()
            : authUser?.email ?? current.email;
        const nextDarkMode =
          typeof data['darkMode'] === 'boolean' ? data['darkMode'] : current.darkMode;

        const mergedProfile: UserProfile = {
          name: nextName,
          email: nextEmail,
          avatarInitials: computeInitials(nextName, nextEmail),
          monthlyGoal:
            typeof data['monthlyGoal'] === 'number'
              ? data['monthlyGoal']
              : current.monthlyGoal,
          darkMode: nextDarkMode,
          autoSuggestCategory:
            typeof data['autoSuggestCategory'] === 'boolean'
              ? data['autoSuggestCategory']
              : current.autoSuggestCategory,
          notificationsEnabled:
            typeof data['notificationsEnabled'] === 'boolean'
              ? data['notificationsEnabled']
              : current.notificationsEnabled,
          isAuthenticated: true,
        };

        this.profile.set(mergedProfile);
        this.applyDarkMode(mergedProfile.darkMode);
        this.saveToStorage(storageKey(uid, 'profile'), mergedProfile);
      },
      () => {
        if (this.activeUid === uid) {
          this.isSyncing.set(false);
        }
      }
    );

    // 2. Categories collection
    const categoriesRef = collection(db, 'users', uid, 'categories');
    const unsubCategories = onSnapshot(
      categoriesRef,
      (snap) => {
        if (this.activeUid !== uid) return;
        if (snap.empty) {
          return;
        }
        const loaded: Category[] = snap.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            name: String(data['name'] ?? 'Categoria'),
            icon: String(data['icon'] ?? 'pricetag-outline'),
            color: String(data['color'] ?? '#10b981'),
            type:
              data['type'] === 'income' || data['type'] === 'both'
                ? data['type']
                : 'expense',
            isDefault: Boolean(data['isDefault']),
            keywords: Array.isArray(data['keywords'])
              ? data['keywords'].map(String)
              : undefined,
            monthlyBudget:
              typeof data['monthlyBudget'] === 'number' ? data['monthlyBudget'] : null,
          };
        });

        const defaultOrder = new Map(
          DEFAULT_CATEGORIES.map((c, idx) => [c.id, idx])
        );
        loaded.sort((a, b) => {
          const idxA = defaultOrder.get(a.id);
          const idxB = defaultOrder.get(b.id);
          if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
          if (idxA !== undefined) return -1;
          if (idxB !== undefined) return 1;
          return a.name.localeCompare(b.name, 'pt-BR');
        });

        this.categories.set(loaded);
        this.persistLocalCategories(loaded);
      },
      () => undefined
    );

    // 3. Transactions collection
    const transactionsQuery = query(
      collection(db, 'users', uid, 'transactions'),
      orderBy('date', 'desc')
    );
    const unsubTransactions = onSnapshot(
      transactionsQuery,
      (snap) => {
        if (this.activeUid !== uid) return;
        const loaded: Transaction[] = snap.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            title: String(data['title'] ?? 'Lançamento'),
            merchant: typeof data['merchant'] === 'string' ? data['merchant'] : undefined,
            amount: roundCurrency(Number(data['amount'] ?? 0)),
            type: data['type'] === 'income' ? 'income' : 'expense',
            timing: data['timing'] === 'upcoming' ? 'upcoming' : 'past',
            date: String(data['date'] ?? toSaoPauloDateString()),
            categoryId: String(data['categoryId'] ?? 'cat-other'),
            suggestedCategoryId:
              typeof data['suggestedCategoryId'] === 'string'
                ? data['suggestedCategoryId']
                : undefined,
            needsReview: Boolean(data['needsReview']),
            source:
              data['source'] === 'notification' ||
              data['source'] === 'bank' ||
              data['source'] === 'import'
                ? data['source']
                : 'manual',
            bankId: typeof data['bankId'] === 'string' ? data['bankId'] : undefined,
            notes: typeof data['notes'] === 'string' ? data['notes'] : undefined,
            externalId:
              typeof data['externalId'] === 'string' ? data['externalId'] : undefined,
            sourceApp:
              typeof data['sourceApp'] === 'string' ? data['sourceApp'] : undefined,
            rawNotification:
              typeof data['rawNotification'] === 'string'
                ? data['rawNotification']
                : undefined,
            isRecurring: Boolean(data['isRecurring']),
            isIgnored: Boolean(data['isIgnored']),
            isRefund: Boolean(data['isRefund']),
            reconciled: Boolean(data['reconciled']),
            createdAt:
              typeof data['createdAt'] === 'string' ? data['createdAt'] : undefined,
            updatedAt:
              typeof data['updatedAt'] === 'string' ? data['updatedAt'] : undefined,
          };
        });

        const sorted = sortTransactionsDesc(loaded);
        this.transactions.set(sorted);
        this.persistLocalTransactions(sorted);
        this.updateAppBadge();

        this.isSyncing.set(false);
        this.isCloudReady.set(true);

        if (!this.initialTransactionsSynced) {
          this.initialTransactionsSynced = true;
          void this.flushPendingRawNotifications(uid);
          void this.drainNativeQueue();
        }
      },
      () => {
        if (this.activeUid !== uid) return;
        this.isSyncing.set(false);
        if (!this.initialTransactionsSynced) {
          this.initialTransactionsSynced = true;
          void this.flushPendingRawNotifications(uid);
          void this.drainNativeQueue();
        }
      }
    );

    // 4. Classification rules collection
    const rulesRef = collection(db, 'users', uid, 'classification_rules');
    const unsubRules = onSnapshot(
      rulesRef,
      (snap) => {
        if (this.activeUid !== uid) return;
        const loaded: ClassificationRule[] = snap.docs
          .map((docSnap) => {
            const data = docSnap.data();
            return {
              id: docSnap.id,
              keyword: String(data['keyword'] ?? ''),
              categoryId: String(data['categoryId'] ?? ''),
              confidence:
                typeof data['confidence'] === 'number' ? data['confidence'] : 0.98,
              hitCount: typeof data['hitCount'] === 'number' ? data['hitCount'] : 1,
              updatedAt:
                typeof data['updatedAt'] === 'string'
                  ? data['updatedAt']
                  : new Date().toISOString(),
            };
          })
          .filter((r) => r.keyword.length > 0 && r.categoryId.length > 0)
          .sort((a, b) => b.hitCount - a.hitCount);

        this.classificationRules.set(loaded);
        this.persistLocalRules(loaded);
      },
      () => undefined
    );

    // 5. Raw notifications queue synced by Android background worker
    const rawQuery = query(
      collection(db, 'users', uid, 'raw_notifications'),
      where('processed', '==', false)
    );
    const unsubRaw = onSnapshot(
      rawQuery,
      (snap) => {
        if (this.activeUid !== uid || snap.empty) return;
        const items: RawNotificationItem[] = snap.docs
          .map((docSnap) => {
            const data = docSnap.data();
            return {
              id: docSnap.id,
              packageName: String(data['packageName'] ?? ''),
              appLabel: String(data['appLabel'] ?? data['packageName'] ?? ''),
              title: String(data['title'] ?? ''),
              text: String(data['text'] ?? ''),
              postedAt:
                typeof data['postedAt'] === 'number' ? data['postedAt'] : Date.now(),
              processed: Boolean(data['processed']),
              createdAt:
                typeof data['createdAt'] === 'string' ? data['createdAt'] : undefined,
            };
          })
          .sort((a, b) => a.postedAt - b.postedAt);

        if (!this.initialTransactionsSynced) {
          this.pendingRawQueue.push(...items);
          return;
        }

        void this.processFirestoreRawNotifications(uid, items);
      },
      () => undefined
    );

    this.firestoreUnsubs = [
      unsubProfile,
      unsubCategories,
      unsubTransactions,
      unsubRules,
      unsubRaw,
    ];
  }

  private async bootstrapNewUser(uid: string): Promise<void> {
    if (this.bootstrapInFlightUid === uid || this.activeUid !== uid) {
      return;
    }
    this.bootstrapInFlightUid = uid;

    try {
      const authUser = this.auth.currentUser();
      const current = this.profile();
      const name =
        current.name && current.name !== 'Usuário BGD'
          ? current.name
          : deriveDisplayName(authUser?.displayName, authUser?.email);
      const email = authUser?.email ?? current.email;
      const nowIso = new Date().toISOString();

      const nextProfile = createDefaultProfile({
        name,
        email,
        darkMode: current.darkMode,
        autoSuggestCategory: true,
        notificationsEnabled: true,
        monthlyGoal: 3500,
        isAuthenticated: true,
      });

      this.profile.set(nextProfile);
      this.saveToStorage(storageKey(uid, 'profile'), nextProfile);

      await setDoc(
        doc(this.firebase.db, 'users', uid),
        stripUndefined({
          name: nextProfile.name,
          email: nextProfile.email,
          darkMode: nextProfile.darkMode,
          autoSuggestCategory: nextProfile.autoSuggestCategory,
          notificationsEnabled: nextProfile.notificationsEnabled,
          monthlyGoal: nextProfile.monthlyGoal,
          createdAt: nowIso,
          updatedAt: nowIso,
        }),
        { merge: true }
      );

      const existingCatsSnap = await getDocs(
        collection(this.firebase.db, 'users', uid, 'categories')
      );
      if (existingCatsSnap.empty) {
        await this.seedCategoriesToFirestore(uid, DEFAULT_CATEGORIES);
      }
    } catch {
      // Keep local defaults when offline; Firestore local cache / next online sync will persist
    } finally {
      if (this.bootstrapInFlightUid === uid) {
        this.bootstrapInFlightUid = null;
      }
    }
  }

  private async seedCategoriesToFirestore(
    uid: string,
    categories: Category[]
  ): Promise<void> {
    try {
      const batch = writeBatch(this.firebase.db);
      for (const cat of categories) {
        batch.set(
          doc(this.firebase.db, 'users', uid, 'categories', cat.id),
          stripUndefined(cat),
          { merge: true }
        );
      }
      await batch.commit();
    } catch {
      // Ignore offline write errors
    }
  }

  private async flushPendingRawNotifications(uid: string): Promise<void> {
    if (this.pendingRawQueue.length === 0 || this.activeUid !== uid) {
      return;
    }
    const batch = [...this.pendingRawQueue].sort((a, b) => a.postedAt - b.postedAt);
    this.pendingRawQueue = [];
    await this.processFirestoreRawNotifications(uid, batch);
  }

  private async processFirestoreRawNotifications(
    uid: string,
    items: RawNotificationItem[]
  ): Promise<void> {
    for (const item of items) {
      if (this.activeUid !== uid) return;
      if (this.processingRawIds.has(item.id)) continue;

      this.processingRawIds.add(item.id);
      try {
        await this.ingestRawNotification(item);
        await updateDoc(
          doc(this.firebase.db, 'users', uid, 'raw_notifications', item.id),
          {
            processed: true,
            processedAt: new Date().toISOString(),
          }
        ).catch(() => undefined);
      } catch {
        this.processingRawIds.delete(item.id);
      }
    }
  }

  private async drainNativeQueue(): Promise<void> {
    if (!this.activeUid || !this.nativeInterceptor.isNativeAndroid()) {
      return;
    }

    try {
      const items = await this.nativeInterceptor.drainLocalQueue();
      const ordered = [...items].sort((a, b) => a.postedAt - b.postedAt);
      for (const item of ordered) {
        if (!this.activeUid) return;
        await this.ingestRawNotification(item);
      }
    } catch {
      // Ignore native bridge errors
    }
  }

  private upsertRule(keyword: string, categoryId: string): ClassificationRule {
    const normalizedKey = normalizeClassifierText(keyword);
    const existing = this.classificationRules().find(
      (r) => normalizeClassifierText(r.keyword) === normalizedKey
    );

    const nowIso = new Date().toISOString();
    const rule: ClassificationRule = existing
      ? {
          ...existing,
          keyword: existing.keyword || normalizedKey,
          categoryId,
          confidence: 0.98,
          hitCount: existing.categoryId === categoryId ? existing.hitCount + 1 : 1,
          updatedAt: nowIso,
        }
      : {
          id: `rule-${slugifyRuleKey(normalizedKey)}`,
          keyword: normalizedKey,
          categoryId,
          confidence: 0.98,
          hitCount: 1,
          updatedAt: nowIso,
        };

    const updated = [
      rule,
      ...this.classificationRules().filter((r) => r.id !== rule.id),
    ].sort((a, b) => b.hitCount - a.hitCount);

    this.classificationRules.set(updated);
    this.persistLocalRules(updated);

    const uid = this.activeUid;
    if (uid) {
      void setDoc(
        doc(this.firebase.db, 'users', uid, 'classification_rules', rule.id),
        stripUndefined(rule),
        { merge: true }
      ).catch(() => undefined);
    }

    return rule;
  }

  private async persistTransactionToFirestore(tx: Transaction): Promise<void> {
    const uid = this.activeUid;
    if (!uid) return;

    try {
      await setDoc(
        doc(this.firebase.db, 'users', uid, 'transactions', tx.id),
        stripUndefined(tx),
        { merge: true }
      );
    } catch {
      // Allow offline/cache optimistic updates without throwing
    }
  }

  private async commitTransactionsBatch(
    uid: string,
    transactions: Transaction[]
  ): Promise<void> {
    try {
      for (let i = 0; i < transactions.length; i += MAX_BATCH_OPS) {
        const chunk = transactions.slice(i, i + MAX_BATCH_OPS);
        const batch = writeBatch(this.firebase.db);
        for (const tx of chunk) {
          batch.set(
            doc(this.firebase.db, 'users', uid, 'transactions', tx.id),
            stripUndefined(tx),
            { merge: true }
          );
        }
        await batch.commit();
      }
    } catch {
      // Allow optimistic state even if batch fails offline
    }
  }

  private async commitCategoryRemovalBatch(
    uid: string,
    removedCategoryId: string,
    migratedTransactions: Transaction[],
    removedRules: ClassificationRule[]
  ): Promise<void> {
    try {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
        (batch) =>
          batch.delete(
            doc(this.firebase.db, 'users', uid, 'categories', removedCategoryId)
          ),
        ...migratedTransactions.map(
          (tx) => (batch: ReturnType<typeof writeBatch>) =>
            batch.set(
              doc(this.firebase.db, 'users', uid, 'transactions', tx.id),
              stripUndefined(tx),
              { merge: true }
            )
        ),
        ...removedRules.map(
          (rule) => (batch: ReturnType<typeof writeBatch>) =>
            batch.delete(
              doc(this.firebase.db, 'users', uid, 'classification_rules', rule.id)
            )
        ),
      ];

      for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
        const chunk = ops.slice(i, i + MAX_BATCH_OPS);
        const batch = writeBatch(this.firebase.db);
        for (const op of chunk) {
          op(batch);
        }
        await batch.commit();
      }
    } catch {
      // Allow optimistic state when offline
    }
  }

  private teardownFirestoreListeners(): void {
    for (const unsub of this.firestoreUnsubs) {
      try {
        unsub();
      } catch {
        // Ignore teardown errors
      }
    }
    this.firestoreUnsubs = [];
  }

  private computeNetExpenseForMonth(monthKey: string, source: string): number {
    const normalizedSource = source.toLowerCase();
    let grossExpense = 0;
    let refunds = 0;

    for (const tx of this.pastTransactions()) {
      if (tx.isIgnored || !tx.date.startsWith(monthKey)) continue;
      if (source !== 'all') {
        const label = this.resolveTransactionSourceLabel(tx).toLowerCase();
        if (label !== normalizedSource) continue;
      }

      if (tx.type === 'expense') {
        grossExpense += tx.amount;
      } else if (tx.isRefund) {
        refunds += tx.amount;
      }
    }

    return roundCurrency(Math.max(0, grossExpense - refunds));
  }

  private computeDaysElapsedInMonth(monthKey: string): number {
    const match = monthKey.match(/^(\d{4})-(\d{2})$/);
    if (!match) return 1;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const daysInMonth = new Date(year, month, 0).getDate();
    const todayIso = toSaoPauloDateString();
    const currentMonthKey = todayIso.slice(0, 7);

    if (monthKey === currentMonthKey) {
      return Math.max(1, Number(todayIso.slice(8, 10)));
    }
    if (monthKey < currentMonthKey) {
      return Math.max(1, daysInMonth);
    }
    return 1;
  }

  private getFallbackCategoryId(type: TransactionType): string {
    const fallback = findCompatibleFallbackCategory(this.categories(), type);
    return fallback?.id ?? 'cat-other';
  }

  private async triggerHaptic(style: 'light' | 'medium' = 'light'): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      try {
        await Haptics.impact({
          style: style === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
        });
        return;
      } catch {
        // Fallback to web vibration below
      }
    }

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(style === 'medium' ? 18 : 10);
      } catch {
        // Ignore unsupported vibration errors
      }
    }
  }

  private applyDarkMode(isDark: boolean): void {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('ion-palette-dark', isDark);
      const themeColorMeta = document.querySelector('meta[name="theme-color"]');
      if (themeColorMeta) {
        themeColorMeta.setAttribute('content', isDark ? '#0b1120' : '#059669');
      }
    }

    if (Capacitor.isNativePlatform()) {
      void StatusBar.setStyle({
        style: isDark ? Style.Dark : Style.Light,
      }).catch(() => undefined);
      void StatusBar.setBackgroundColor({
        color: isDark ? '#0b1120' : '#059669',
      }).catch(() => undefined);
    }
  }

  private persistLocalCategories(list: Category[]): void {
    if (this.activeUid) {
      this.saveToStorage(storageKey(this.activeUid, 'categories'), list);
    }
  }

  private persistLocalTransactions(list: Transaction[]): void {
    if (this.activeUid) {
      this.saveToStorage(storageKey(this.activeUid, 'transactions'), list);
    }
  }

  private persistLocalRules(list: ClassificationRule[]): void {
    if (this.activeUid) {
      this.saveToStorage(storageKey(this.activeUid, 'rules'), list);
    }
  }

  private clearUserCaches(uid: string): void {
    if (typeof localStorage === 'undefined') return;
    const prefix = `bgd_cash_${uid}_`;
    try {
      const toDelete: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(prefix)) {
          toDelete.push(key);
        }
      }
      for (const key of toDelete) {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage access errors
    }
  }

  private loadPrivacyMode(): boolean {
    return this.loadFromStorage<boolean>(PRIVACY_MODE_STORAGE_KEY, false);
  }

  private loadFromStorage<T>(key: string, fallback: T): T {
    if (typeof localStorage === 'undefined') return fallback;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private saveToStorage<T>(key: string, value: T): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors
    }
  }
}
