// @vitest-environment jsdom
import '@angular/compiler';
import { signal } from '@angular/core';
import { getTestBed, TestBed } from '@angular/core/testing';
import {
  BrowserTestingModule,
  platformBrowserTesting,
} from '@angular/platform-browser/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const firestoreMocks = vi.hoisted(() => {
  const batchDelete = vi.fn();
  const batchSet = vi.fn();
  const batchCommit = vi.fn().mockResolvedValue(undefined);
  const writeBatch = vi.fn(() => ({
    delete: batchDelete,
    set: batchSet,
    commit: batchCommit,
  }));

  return {
    batchDelete,
    batchSet,
    batchCommit,
    writeBatch,
    collection: vi.fn((_db: unknown, ...segments: string[]) => ({
      path: segments.join('/'),
    })),
    doc: vi.fn((_db: unknown, ...segments: string[]) => ({
      path: segments.join('/'),
    })),
    query: vi.fn((ref: unknown) => ref),
    orderBy: vi.fn(),
    where: vi.fn(),
    onSnapshot: vi.fn(() => vi.fn()),
    setDoc: vi.fn().mockResolvedValue(undefined),
    updateDoc: vi.fn().mockResolvedValue(undefined),
    deleteDoc: vi.fn().mockResolvedValue(undefined),
    getDocs: vi.fn().mockResolvedValue({ empty: true, docs: [] }),
  };
});

vi.mock('firebase/firestore', () => ({
  collection: firestoreMocks.collection,
  deleteDoc: firestoreMocks.deleteDoc,
  doc: firestoreMocks.doc,
  getDocs: firestoreMocks.getDocs,
  getFirestore: vi.fn(() => ({})),
  initializeFirestore: vi.fn(() => ({})),
  persistentLocalCache: vi.fn(() => ({})),
  persistentMultipleTabManager: vi.fn(() => ({})),
  onSnapshot: firestoreMocks.onSnapshot,
  orderBy: firestoreMocks.orderBy,
  query: firestoreMocks.query,
  setDoc: firestoreMocks.setDoc,
  updateDoc: firestoreMocks.updateDoc,
  where: firestoreMocks.where,
  writeBatch: firestoreMocks.writeBatch,
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => false,
    getPlatform: () => 'web',
  },
  registerPlugin: () => ({}),
}));

vi.mock('@capacitor/haptics', () => ({
  Haptics: {
    impact: vi.fn().mockResolvedValue(undefined),
  },
  ImpactStyle: {
    Light: 'LIGHT',
    Medium: 'MEDIUM',
  },
}));

vi.mock('@capacitor/status-bar', () => ({
  StatusBar: {
    setStyle: vi.fn().mockResolvedValue(undefined),
    setBackgroundColor: vi.fn().mockResolvedValue(undefined),
  },
  Style: {
    Dark: 'DARK',
    Light: 'LIGHT',
  },
}));

import { Category, RawNotificationItem } from '../models/finance.models';
import { AuthService } from './auth.service';
import { DEFAULT_CATEGORIES, FinanceService } from './finance.service';
import { FirebaseService } from './firebase.service';
import { NativeInterceptorService } from './native-interceptor.service';

if (!getTestBed().platform) {
  TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
}

function setupFinanceService(initialUid: string | null = 'test-uid-123') {
  const uidSignal = signal<string | null>(initialUid);
  const currentUserSignal = signal<{
    uid: string;
    email: string;
    displayName: string;
  } | null>(
    initialUid
      ? {
          uid: initialUid,
          email: 'ana@bgdcash.com',
          displayName: 'Ana Clara',
        }
      : null
  );

  const mockAuth = {
    uid: uidSignal,
    currentUser: currentUserSignal,
    logout: vi.fn().mockResolvedValue(undefined),
  };

  const mockFirebase = {
    db: { __mockDb: true },
  };

  const mockNativeInterceptor = {
    isNativeAndroid: signal(false),
    onNotificationCaptured: vi.fn(() => () => undefined),
    drainLocalQueue: vi.fn().mockResolvedValue([]),
    refreshStatus: vi.fn().mockResolvedValue(undefined),
    exportCsv: vi.fn().mockResolvedValue(false),
  };

  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: mockAuth },
      { provide: FirebaseService, useValue: mockFirebase },
      { provide: NativeInterceptorService, useValue: mockNativeInterceptor },
      { provide: FinanceService, useFactory: () => new FinanceService() },
    ],
  });

  const service = TestBed.inject(FinanceService);
  TestBed.flushEffects();

  return { service, uidSignal, mockAuth, mockNativeInterceptor };
}

describe('FinanceService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('ingests valid bank notifications, deduplicates within 90s, ignores promos, and marks bill payments ignored', async () => {
    const { service } = setupFinanceService();
    const baseMs = Date.now() - 10_000;

    const firstRaw: RawNotificationItem = {
      id: 'raw-1',
      packageName: 'com.nu.production',
      appLabel: 'Nubank',
      title: 'Compra aprovada',
      text: 'Compra de R$ 48,90 aprovada em IFOOD *BURGER KING para o cartão final 1234.',
      postedAt: baseMs,
    };

    const firstRes = await service.ingestRawNotification(firstRaw);
    expect(firstRes.status).toBe('created');
    expect(firstRes.transaction).toBeDefined();
    expect(firstRes.transaction?.id).toMatch(/^tx-ntf-wh-fp-/);
    expect(firstRes.transaction?.amount).toBe(48.9);
    expect(firstRes.transaction?.sourceApp).toBe('Nubank');
    expect(firstRes.transaction?.categoryId).toBe('cat-food');
    expect(firstRes.transaction?.needsReview).toBe(true);
    expect(firestoreMocks.setDoc).toHaveBeenCalled();

    // Same purchase re-emitted 20s later (within 90s dedup window)
    const dupRaw: RawNotificationItem = {
      ...firstRaw,
      id: 'raw-2',
      postedAt: baseMs + 20_000,
    };
    const dupRes = await service.ingestRawNotification(dupRaw);
    expect(dupRes.status).toBe('deduplicated');

    // Cross-app Google Wallet push 10s later (<=30s wallet dedup rule)
    const walletDup: RawNotificationItem = {
      id: 'raw-3',
      packageName: 'com.google.android.apps.walletnfcrel',
      appLabel: 'Google Wallet',
      title: 'BURGER KING',
      text: 'Você pagou R$ 48,90 com cartão final 1234.',
      postedAt: baseMs + 10_000,
    };
    const walletRes = await service.ingestRawNotification(walletDup);
    expect(walletRes.status).toBe('deduplicated');

    // Promotional notification should be ignored
    const promoRaw: RawNotificationItem = {
      id: 'raw-4',
      packageName: 'com.nu.production',
      appLabel: 'Nubank',
      title: 'Oferta exclusiva',
      text: 'Aproveite R$ 50,00 de desconto na próxima compra no Shopping do Nu!',
      postedAt: baseMs + 30_000,
    };
    const promoRes = await service.ingestRawNotification(promoRaw);
    expect(promoRes.status).toBe('ignored');

    // Internal credit card bill payment should be recorded with isIgnored: true & needsReview: false
    const billRaw: RawNotificationItem = {
      id: 'raw-5',
      packageName: 'com.nu.production',
      appLabel: 'Nubank',
      title: 'Pagamento da fatura',
      text: 'Pagamento da fatura de R$ 1.250,00 confirmado.',
      postedAt: baseMs + 40_000,
    };
    const billRes = await service.ingestRawNotification(billRaw);
    expect(billRes.status).toBe('created');
    expect(billRes.transaction?.isIgnored).toBe(true);
    expect(billRes.transaction?.needsReview).toBe(false);
    expect(service.transactions().length).toBe(2);
  });

  it('applies 4-layer classification and learns merchant rules to auto-classify future notifications without review', async () => {
    const { service } = setupFinanceService();
    const baseMs = Date.now() - 200_000;

    // 1. Unknown merchant falls back to "Outros" with needsReview: true
    const first = await service.ingestRawNotification({
      id: 'raw-learn-1',
      packageName: 'com.nu.production',
      appLabel: 'Nubank',
      title: 'Compra aprovada',
      text: 'Compra de R$ 32,00 aprovada em KIOSQUE DO ZE para o cartão final 9999.',
      postedAt: baseMs,
    });
    expect(first.status).toBe('created');
    expect(first.transaction?.categoryId).toBe('cat-other');
    expect(first.transaction?.needsReview).toBe(true);

    // 2. User classifies it as Comida -> learns rule
    service.confirmTransactionCategory(first.transaction!.id, 'cat-food', true);
    const rulesAfterFirst = service.classificationRules();
    expect(rulesAfterFirst.length).toBe(1);
    expect(rulesAfterFirst[0].keyword).toBe('kiosque do ze');
    expect(rulesAfterFirst[0].categoryId).toBe('cat-food');
    expect(rulesAfterFirst[0].hitCount).toBe(1);

    // 3. Confirming again increments hitCount
    service.learnMerchantRule('KIOSQUE DO ZE', 'cat-food');
    expect(service.classificationRules()[0].hitCount).toBe(2);

    // 4. Future notification from same merchant (outside 90s dedup window) hits Layer 1 memory rule
    const second = await service.ingestRawNotification({
      id: 'raw-learn-2',
      packageName: 'com.nu.production',
      appLabel: 'Nubank',
      title: 'Compra aprovada',
      text: 'Compra de R$ 41,00 aprovada em KIOSQUE DO ZE para o cartão final 9999.',
      postedAt: baseMs + 150_000,
    });
    expect(second.status).toBe('created');
    expect(second.transaction?.categoryId).toBe('cat-food');
    expect(second.transaction?.needsReview).toBe(false);

    // 5. Reclassifying to another category resets hitCount to 1
    service.updateTransaction(second.transaction!.id, { categoryId: 'cat-leisure' });
    expect(service.classificationRules()[0].categoryId).toBe('cat-leisure');
    expect(service.classificationRules()[0].hitCount).toBe(1);
  });

  it('enforces exact accounting invariants for isRefund, isIgnored, and category budgets', () => {
    const { service } = setupFinanceService();
    service.selectedMonth.set('2026-11');
    service.sourceFilter.set('all');

    service.updateCategory('cat-food', { monthlyBudget: 500 });

    // Income: R$ 5000
    service.addTransaction({
      title: 'Salário Novembro',
      amount: 5000,
      type: 'income',
      timing: 'past',
      date: '2026-11-05',
      categoryId: 'cat-salary',
      learnRule: false,
    });

    // Expense (Comida): R$ 300
    service.addTransaction({
      title: 'Restaurante Bom Sabor',
      amount: 300,
      type: 'expense',
      timing: 'past',
      date: '2026-11-10',
      categoryId: 'cat-food',
      learnRule: false,
    });

    // Refund (Comida): R$ 50 -> subtracts from expense and does NOT inflate income
    service.addTransaction({
      title: 'Estorno - Restaurante Bom Sabor',
      amount: 50,
      type: 'income',
      timing: 'past',
      date: '2026-11-11',
      categoryId: 'cat-food',
      isRefund: true,
      learnRule: false,
    });

    // Ignored bill payment: R$ 1500 -> completely excluded from totals & categories
    service.addTransaction({
      title: 'Pagamento Fatura Nubank',
      amount: 1500,
      type: 'expense',
      timing: 'past',
      date: '2026-11-15',
      categoryId: 'cat-other',
      isIgnored: true,
      learnRule: false,
    });

    expect(service.totalIncome()).toBe(5000);
    expect(service.totalExpense()).toBe(250);
    expect(service.currentBalance()).toBe(4750);

    const foodSummary = service
      .expensesByCategory()
      .find((c) => c.category.id === 'cat-food');
    expect(foodSummary).toBeDefined();
    expect(foodSummary?.total).toBe(250);
    expect(foodSummary?.budget).toBe(500);
    expect(foodSummary?.budgetUsagePercent).toBe(50);

    // Refund larger than expenses floors totalExpense at 0
    service.addTransaction({
      title: 'Estorno Extra',
      amount: 400,
      type: 'income',
      timing: 'past',
      date: '2026-11-12',
      categoryId: 'cat-food',
      isRefund: true,
      learnRule: false,
    });
    expect(service.totalExpense()).toBe(0);
    expect(service.totalIncome()).toBe(5000);
  });

  it('computes accurate paceComparison against previous month with source filter support', () => {
    const { service } = setupFinanceService();

    // Previous month (2026-10): R$ 400 Nubank, R$ 100 Manual
    service.addTransaction({
      title: 'Supermercado Outubro',
      amount: 400,
      type: 'expense',
      timing: 'past',
      date: '2026-10-12',
      categoryId: 'cat-market',
      source: 'notification',
      sourceApp: 'Nubank',
      learnRule: false,
    });
    service.addTransaction({
      title: 'Padaria Manual Outubro',
      amount: 100,
      type: 'expense',
      timing: 'past',
      date: '2026-10-14',
      categoryId: 'cat-food',
      source: 'manual',
      sourceApp: 'Manual',
      learnRule: false,
    });

    // Target month (2026-11): R$ 600 Nubank (net after R$ 100 refund = R$ 500)
    service.addTransaction({
      title: 'Supermercado Novembro',
      amount: 600,
      type: 'expense',
      timing: 'past',
      date: '2026-11-10',
      categoryId: 'cat-market',
      source: 'notification',
      sourceApp: 'Nubank',
      learnRule: false,
    });
    service.addTransaction({
      title: 'Estorno Supermercado',
      amount: 100,
      type: 'income',
      timing: 'past',
      date: '2026-11-11',
      categoryId: 'cat-market',
      source: 'notification',
      sourceApp: 'Nubank',
      isRefund: true,
      learnRule: false,
    });

    service.selectedMonth.set('2026-11');
    service.sourceFilter.set('all');

    const paceAll = service.paceComparison();
    expect(paceAll.currentSpent).toBe(500);
    expect(paceAll.previousSpent).toBe(500);
    expect(paceAll.deltaPercent).toBe(0);
    expect(paceAll.daysElapsed).toBe(30); // Past month 2026-11 has 30 days
    expect(paceAll.dailyAverage).toBe(16.67);

    // Filter by Nubank: 500 vs 400 -> +25%
    service.sourceFilter.set('Nubank');
    const paceNubank = service.paceComparison();
    expect(paceNubank.currentSpent).toBe(500);
    expect(paceNubank.previousSpent).toBe(400);
    expect(paceNubank.deltaPercent).toBe(25);

    // Month with no prior spending returns deltaPercent: null
    service.selectedMonth.set('2026-08');
    service.sourceFilter.set('all');
    expect(service.paceComparison().deltaPercent).toBeNull();
  });

  it('computes real 6-month monthlyEvolution with zero hardcoded fake values', () => {
    const { service } = setupFinanceService();
    service.selectedMonth.set('2026-11');
    service.sourceFilter.set('all');

    // Empty state: all 6 months must be 0/0 (no hardcoded/fake figures)
    const emptyEvolution = service.monthlyEvolution();
    expect(emptyEvolution).toHaveLength(6);
    expect(emptyEvolution.map((p) => p.monthKey)).toEqual([
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
    ]);
    expect(emptyEvolution.every((p) => p.income === 0 && p.expense === 0)).toBe(
      true
    );

    // Add real transactions in Sep and Nov
    service.addTransaction({
      title: 'Salário Setembro',
      amount: 4200,
      type: 'income',
      timing: 'past',
      date: '2026-09-05',
      categoryId: 'cat-salary',
      learnRule: false,
    });
    service.addTransaction({
      title: 'Aluguel Setembro',
      amount: 1500,
      type: 'expense',
      timing: 'past',
      date: '2026-09-10',
      categoryId: 'cat-housing',
      learnRule: false,
    });
    service.addTransaction({
      title: 'Compras Novembro',
      amount: 320,
      type: 'expense',
      timing: 'past',
      date: '2026-11-18',
      categoryId: 'cat-shopping',
      learnRule: false,
    });
    service.addTransaction({
      title: 'Estorno Compras Novembro',
      amount: 70,
      type: 'income',
      timing: 'past',
      date: '2026-11-19',
      categoryId: 'cat-shopping',
      isRefund: true,
      learnRule: false,
    });

    const evolution = service.monthlyEvolution();
    const sep = evolution.find((p) => p.monthKey === '2026-09');
    const oct = evolution.find((p) => p.monthKey === '2026-10');
    const nov = evolution.find((p) => p.monthKey === '2026-11');

    expect(sep).toEqual({
      month: 'Set',
      monthKey: '2026-09',
      income: 4200,
      expense: 1500,
    });
    expect(oct).toEqual({
      month: 'Out',
      monthKey: '2026-10',
      income: 0,
      expense: 0,
    });
    expect(nov).toEqual({
      month: 'Nov',
      monthKey: '2026-11',
      income: 0,
      expense: 250,
    });
  });

  it('safely removes categories enforcing min 2 active, migrating transactions to type-compatible fallback, and removing rules via writeBatch', () => {
    const { service } = setupFinanceService();

    // Seed an expense tx & rule bound to cat-food
    const tx = service.addTransaction({
      title: 'Hamburgueria Central',
      amount: 65,
      type: 'expense',
      timing: 'past',
      date: '2026-11-20',
      categoryId: 'cat-food',
      learnRule: true,
    });
    expect(
      service.classificationRules().some((r) => r.categoryId === 'cat-food')
    ).toBe(true);

    // Removing cat-food should migrate tx to cat-other ("Outros") and delete the rule via batch
    const removed = service.removeCategory('cat-food');
    expect(removed).toBe(true);

    const updatedTx = service.transactions().find((t) => t.id === tx.id);
    expect(updatedTx?.categoryId).toBe('cat-other');
    expect(
      service.classificationRules().some((r) => r.categoryId === 'cat-food')
    ).toBe(false);
    expect(firestoreMocks.writeBatch).toHaveBeenCalled();
    expect(firestoreMocks.batchCommit).toHaveBeenCalled();

    // Even when "Outros" is absent, removing an expense category must migrate to a compatible expense category (never Salário!)
    const minimalThree: Category[] = [
      { ...DEFAULT_CATEGORIES.find((c) => c.id === 'cat-salary')! },
      { ...DEFAULT_CATEGORIES.find((c) => c.id === 'cat-transport')! },
      { ...DEFAULT_CATEGORIES.find((c) => c.id === 'cat-leisure')! },
    ];
    service.categories.set(minimalThree);
    const leisureTx = service.addTransaction({
      title: 'Ingresso Cinema',
      amount: 45,
      type: 'expense',
      timing: 'past',
      date: '2026-11-21',
      categoryId: 'cat-leisure',
      learnRule: false,
    });

    const removedLeisure = service.removeCategory('cat-leisure');
    expect(removedLeisure).toBe(true);
    const migratedLeisureTx = service
      .transactions()
      .find((t) => t.id === leisureTx.id);
    expect(migratedLeisureTx?.categoryId).toBe('cat-transport');

    // Now only 2 categories remain -> must refuse any further removal!
    expect(service.categories().length).toBe(2);
    expect(service.removeCategory('cat-transport')).toBe(false);
    expect(service.categories().length).toBe(2);
  });

  it('reconciles statement preview and applies selected imports + reconciled updates', async () => {
    const { service } = setupFinanceService();

    const existing = service.addTransaction({
      title: 'IFOOD *BURGER',
      amount: 55.9,
      type: 'expense',
      timing: 'past',
      date: '2026-11-10',
      categoryId: 'cat-food',
      source: 'notification',
      sourceApp: 'Nubank',
      learnRule: false,
    });

    const csv = [
      'date,title,amount',
      '2026-11-10,IFOOD *BURGER,55.90',
      '2026-11-12,NETFLIX.COM,59.90',
    ].join('\n');

    const preview = service.importStatementPreview(csv, {
      fileName: 'nubank-fatura.csv',
      bankOverride: 'Nubank',
      mode: 'card',
    });

    expect(preview.reconciledItems.length).toBe(1);
    expect(preview.newItems.length).toBe(1);

    const result = await service.applyStatementImport(
      preview,
      preview.newItems.map((i) => i.row.externalId)
    );

    expect(result).toEqual({ created: 1, reconciled: 1 });
    const reconciledTx = service.transactions().find((t) => t.id === existing.id);
    expect(reconciledTx?.reconciled).toBe(true);
    expect(
      service.transactions().some((t) => t.title.includes('NETFLIX'))
    ).toBe(true);
  });

  it('computes dynamic avatarInitials from user name instead of hardcoded values and respects notificationsEnabled', () => {
    const { service } = setupFinanceService();
    service.updateProfile({ name: 'Carlos Eduardo', email: 'carlos@exemplo.com' });
    expect(service.profile().avatarInitials).toBe('CE');

    service.updateProfile({ name: 'Mariana' });
    expect(service.profile().avatarInitials).toBe('MA');

    // Notifications disabled should never dispatch Notification constructor
    const notifSpy = vi.fn();
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      writable: true,
      value: Object.assign(notifSpy, { permission: 'granted' }),
    });

    service.updateProfile({ notificationsEnabled: false });
    service.sendNotification('Teste', 'Não deve disparar');
    expect(notifSpy).not.toHaveBeenCalled();

    service.updateProfile({ notificationsEnabled: true });
    service.sendNotification('Teste', 'Deve disparar');
    expect(notifSpy).toHaveBeenCalledTimes(1);
  });

  it('realizes upcoming transactions and refreshes app badge, and tears down Firestore listeners on logout', () => {
    const unsubSpies = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    let callIdx = 0;
    firestoreMocks.onSnapshot.mockImplementation(() => {
      const spy = unsubSpies[callIdx] ?? vi.fn();
      callIdx += 1;
      return spy;
    });

    const setAppBadge = vi.fn().mockResolvedValue(undefined);
    const clearAppBadge = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'setAppBadge', {
      configurable: true,
      writable: true,
      value: setAppBadge,
    });
    Object.defineProperty(navigator, 'clearAppBadge', {
      configurable: true,
      writable: true,
      value: clearAppBadge,
    });

    const { service, uidSignal } = setupFinanceService();

    const upcoming = service.addTransaction({
      title: 'Netflix Agendado',
      amount: 59.9,
      type: 'expense',
      timing: 'upcoming',
      date: '2026-12-28',
      categoryId: 'cat-subs',
      needsReview: true,
      learnRule: false,
    });
    expect(service.pendingReviewCount()).toBe(1);
    expect(setAppBadge).toHaveBeenCalledWith(1);

    service.realizeUpcomingTransaction(upcoming.id);
    expect(service.pendingReviewCount()).toBe(0);
    expect(service.pastTransactions().some((t) => t.id === upcoming.id)).toBe(true);
    expect(clearAppBadge).toHaveBeenCalled();

    // Simulate logout -> all 5 Firestore listeners unsubscribed & state cleared
    uidSignal.set(null);
    TestBed.flushEffects();
    for (const unsub of unsubSpies) {
      expect(unsub).toHaveBeenCalledTimes(1);
    }
    expect(service.transactions()).toEqual([]);
    expect(service.classificationRules()).toEqual([]);
  });
});
