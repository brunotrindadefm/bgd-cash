import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { LOCALE_ID, computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ModalController, provideIonicAngular } from '@ionic/angular';
import { vi } from 'vitest';

import {
  DeleteConfirmModalComponent,
  TransactionDetailSheetComponent,
  TransactionDetailSheetResult,
} from '../components';
import {
  Category,
  CategorySummary,
  MerchantSummary,
  MonthlyPoint,
  NativeInterceptorStatus,
  PaceComparison,
  Transaction,
  UserProfile,
} from '../models/finance.models';
import { FinanceService } from '../services/finance.service';
import { NativeInterceptorService } from '../services/native-interceptor.service';
import { Tab1Page } from './tab1.page';

registerLocaleData(localePt);

const TEST_CATEGORIES: Category[] = [
  {
    id: 'cat-food',
    name: 'Comida',
    icon: 'fast-food-outline',
    color: '#ef4444',
    type: 'expense',
    monthlyBudget: 500,
  },
  {
    id: 'cat-transport',
    name: 'Transporte',
    icon: 'car-sport-outline',
    color: '#3b82f6',
    type: 'expense',
    monthlyBudget: 300,
  },
  {
    id: 'cat-subs',
    name: 'Assinaturas',
    icon: 'tv-outline',
    color: '#8b5cf6',
    type: 'expense',
    monthlyBudget: 200,
  },
  {
    id: 'cat-salary',
    name: 'Salário',
    icon: 'cash-outline',
    color: '#059669',
    type: 'income',
    monthlyBudget: null,
  },
];

const TEST_TRANSACTIONS: Transaction[] = [
  {
    id: 'tx-food-1',
    title: 'iFood Burger',
    amount: 550,
    type: 'expense',
    timing: 'past',
    date: '2026-10-18',
    categoryId: 'cat-food',
    needsReview: true,
    source: 'notification',
    sourceApp: 'Nubank',
    reconciled: true,
  },
  {
    id: 'tx-transport-1',
    title: 'Uber Aeroporto',
    amount: 255,
    type: 'expense',
    timing: 'past',
    date: '2026-10-16',
    categoryId: 'cat-transport',
    needsReview: false,
    source: 'notification',
    sourceApp: 'Nubank',
  },
  {
    id: 'tx-subs-1',
    title: 'Netflix',
    amount: 55.9,
    type: 'expense',
    timing: 'past',
    date: '2026-10-10',
    categoryId: 'cat-subs',
    isRecurring: true,
    source: 'bank',
    sourceApp: 'Nubank',
  },
  {
    id: 'tx-refund-1',
    title: 'Estorno iFood',
    amount: 40,
    type: 'income',
    timing: 'past',
    date: '2026-10-15',
    categoryId: 'cat-food',
    isRefund: true,
    source: 'notification',
    sourceApp: 'iFood Benefícios',
  },
  {
    id: 'tx-ignored-1',
    title: 'Pagamento Fatura',
    amount: 900,
    type: 'expense',
    timing: 'past',
    date: '2026-10-12',
    categoryId: 'cat-food',
    isIgnored: true,
    source: 'manual',
    sourceApp: 'Manual',
  },
  {
    id: 'tx-upcoming-1',
    title: 'Aluguel',
    amount: 1800,
    type: 'expense',
    timing: 'upcoming',
    date: '2026-11-05',
    categoryId: 'cat-subs',
    source: 'manual',
    sourceApp: 'Manual',
  },
];

function createDefaultNativeStatus(overrides: Partial<NativeInterceptorStatus> = {}): NativeInterceptorStatus {
  return {
    isNativeAndroid: false,
    captureEnabled: false,
    notificationAccessGranted: false,
    batteryOptimizationIgnored: false,
    hasAuthSession: false,
    syncConfigured: false,
    deviceModel: 'Web / PWA',
    appVersion: '1.0.0',
    monitoredPackages: [],
    forwardedCount: 0,
    pendingLocalCount: 0,
    deadLetterCount: 0,
    lastCaptureAt: null,
    lastSyncStatus: null,
    lastSyncError: null,
    ...overrides,
  };
}

describe('Tab1Page', () => {
  let component: Tab1Page;
  let fixture: ComponentFixture<Tab1Page>;

  let selectedMonth: ReturnType<typeof signal<string>>;
  let sourceFilter: ReturnType<typeof signal<string>>;
  let privacyMode: ReturnType<typeof signal<boolean>>;
  let profile: ReturnType<typeof signal<UserProfile>>;
  let transactions: ReturnType<typeof signal<Transaction[]>>;
  let monthlyEvolution: ReturnType<typeof signal<MonthlyPoint[]>>;
  let paceComparison: ReturnType<typeof signal<PaceComparison>>;
  let isNativeAndroid: ReturnType<typeof signal<boolean>>;
  let nativeStatus: ReturnType<typeof signal<NativeInterceptorStatus>>;

  let confirmTransactionCategorySpy: ReturnType<typeof vi.fn>;
  let updateTransactionSpy: ReturnType<typeof vi.fn>;
  let realizeUpcomingTransactionSpy: ReturnType<typeof vi.fn>;
  let deleteTransactionSpy: ReturnType<typeof vi.fn>;
  let toggleThemeSpy: ReturnType<typeof vi.fn>;
  let modalCreateSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    selectedMonth = signal('2026-10');
    sourceFilter = signal('all');
    privacyMode = signal(false);
    profile = signal<UserProfile>({
      name: 'Bruno',
      email: 'bruno@bgdcash.com',
      avatarInitials: 'BR',
      monthlyGoal: 3500,
      darkMode: false,
      autoSuggestCategory: true,
      notificationsEnabled: true,
      isAuthenticated: true,
    });
    transactions = signal<Transaction[]>([...TEST_TRANSACTIONS]);
    monthlyEvolution = signal<MonthlyPoint[]>([
      { month: 'Mai', monthKey: '2026-05', income: 4000, expense: 2100 },
      { month: 'Jun', monthKey: '2026-06', income: 4200, expense: 2300 },
      { month: 'Jul', monthKey: '2026-07', income: 4100, expense: 1950 },
      { month: 'Ago', monthKey: '2026-08', income: 4500, expense: 2400 },
      { month: 'Set', monthKey: '2026-09', income: 4400, expense: 2200 },
      { month: 'Out', monthKey: '2026-10', income: 4600, expense: 1820 },
    ]);
    paceComparison = signal<PaceComparison>({
      currentSpent: 820.9,
      previousSpent: 1000,
      deltaPercent: -17.9,
      dailyAverage: 45.61,
      daysElapsed: 18,
    });
    isNativeAndroid = signal(false);
    nativeStatus = signal(createDefaultNativeStatus());

    confirmTransactionCategorySpy = vi.fn();
    updateTransactionSpy = vi.fn();
    realizeUpcomingTransactionSpy = vi.fn();
    deleteTransactionSpy = vi.fn();
    toggleThemeSpy = vi.fn(() => {
      profile.update((p) => ({ ...p, darkMode: !p.darkMode }));
    });
    modalCreateSpy = vi.fn();

    const resolveSource = (tx: Transaction) => tx.sourceApp ?? 'Manual';

    const filteredPastTransactions = computed(() => {
      const m = selectedMonth();
      const s = sourceFilter();
      return transactions().filter((tx) => {
        if (tx.timing !== 'past') return false;
        if (m !== 'all' && !tx.date.startsWith(m)) return false;
        if (s !== 'all' && resolveSource(tx).toLowerCase() !== s.toLowerCase()) return false;
        return true;
      });
    });

    const upcomingTransactions = computed(() =>
      transactions().filter((tx) => tx.timing === 'upcoming')
    );

    const expensesByCategory = computed<CategorySummary[]>(() => {
      const active = filteredPastTransactions().filter((tx) => !tx.isIgnored && tx.type === 'expense');
      const totalExp = active.reduce((acc, tx) => acc + tx.amount, 0);
      const map = new Map<string, { total: number; count: number }>();
      for (const tx of active) {
        const prev = map.get(tx.categoryId) ?? { total: 0, count: 0 };
        map.set(tx.categoryId, { total: prev.total + tx.amount, count: prev.count + 1 });
      }
      return Array.from(map.entries())
        .map(([catId, data]) => {
          const category = TEST_CATEGORIES.find((c) => c.id === catId) ?? TEST_CATEGORIES[0];
          const budget = category.monthlyBudget ?? null;
          const budgetUsagePercent = budget ? Math.round((data.total / budget) * 100) : null;
          return {
            category,
            total: data.total,
            count: data.count,
            percentage: totalExp > 0 ? Math.round((data.total / totalExp) * 100) : 0,
            budget,
            budgetUsagePercent,
          };
        })
        .sort((a, b) => b.total - a.total);
    });

    const topMerchants = computed<MerchantSummary[]>(() =>
      filteredPastTransactions()
        .filter((tx) => !tx.isIgnored && tx.type === 'expense')
        .map((tx) => ({
          merchant: tx.title,
          total: tx.amount,
          count: 1,
          percentage: 35,
          lastDate: tx.date,
          categoryColor: '#ef4444',
        }))
    );

    const recurringExpenses = computed(() =>
      filteredPastTransactions().filter((tx) => !tx.isIgnored && tx.type === 'expense' && tx.isRecurring)
    );

    const recurringMonthlyTotal = computed(() =>
      recurringExpenses().reduce((sum, tx) => sum + tx.amount, 0)
    );

    const pendingReviewCount = computed(
      () => transactions().filter((tx) => Boolean(tx.needsReview) && !tx.isIgnored).length
    );

    const financeMock = {
      categories: signal(TEST_CATEGORIES),
      profile,
      selectedMonth,
      availableMonths: signal(['2026-10', '2026-09']),
      sourceFilter,
      availableSources: signal(['Nubank', 'iFood Benefícios', 'Manual']),
      privacyMode,
      togglePrivacyMode: () => privacyMode.update((v) => !v),
      toggleTheme: toggleThemeSpy,
      totalIncome: signal(4600),
      totalExpense: computed(() =>
        expensesByCategory().reduce((sum, item) => sum + item.total, 0)
      ),
      currentBalance: signal(3779.1),
      upcomingExpenseTotal: signal(1800),
      paceComparison,
      expensesByCategory,
      topMerchants,
      recurringExpenses,
      recurringMonthlyTotal,
      monthlyEvolution,
      filteredPastTransactions,
      upcomingTransactions,
      pendingReviewCount,
      confirmTransactionCategory: confirmTransactionCategorySpy,
      updateTransaction: updateTransactionSpy,
      realizeUpcomingTransaction: realizeUpcomingTransactionSpy,
      deleteTransaction: deleteTransactionSpy,
      resolveTransactionSourceLabel: resolveSource,
      getCategoryById: (id: string) =>
        TEST_CATEGORIES.find((c) => c.id === id) ?? TEST_CATEGORIES[0],
    };

    const nativeInterceptorMock = {
      isNativeAndroid,
      status: nativeStatus,
    };

    await TestBed.configureTestingModule({
      imports: [Tab1Page],
      providers: [
        { provide: LOCALE_ID, useValue: 'pt-BR' },
        provideIonicAngular(),
        provideRouter([]),
        { provide: FinanceService, useValue: financeMock },
        { provide: NativeInterceptorService, useValue: nativeInterceptorMock },
        { provide: ModalController, useValue: { create: modalCreateSpy } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Tab1Page);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and render hero metrics, pace pill, capture status and accessible controls', () => {
    expect(component).toBeTruthy();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.textContent).toContain('Olá, Bruno!');
    expect(host.textContent).not.toContain('Open Finance Ativo');
    expect(host.textContent).toContain('Captura');
    expect(host.textContent).toContain('↓ 17,9% vs mês anterior');
    expect(host.textContent).toContain('Fixos & Assinaturas');
    expect(host.textContent).toContain('Netflix');

    // Switch to native Android with active capture -> "Android ativo"
    isNativeAndroid.set(true);
    nativeStatus.set(
      createDefaultNativeStatus({
        isNativeAndroid: true,
        captureEnabled: true,
        notificationAccessGranted: true,
      })
    );
    fixture.detectChanges();
    expect(host.textContent).toContain('Android ativo');

    // Verify all icon buttons have aria-label (host or Ionic shadow button)
    const headerButtons = Array.from(host.querySelectorAll('ion-header ion-button'));
    expect(headerButtons.length).toBeGreaterThanOrEqual(3);
    for (const btn of headerButtons) {
      const label =
        btn.getAttribute('aria-label') ??
        btn.shadowRoot?.querySelector('button, a')?.getAttribute('aria-label') ??
        '';
      expect(label.trim().length).toBeGreaterThan(0);
    }
  });

  it('should toggle between Categorias and Locais and apply dynamic budget progress colors', () => {
    const host = fixture.nativeElement as HTMLElement;
    const rows = component.finance.expensesByCategory();
    expect(rows.length).toBe(3);

    // >100% (550 / 500 = 110%) -> coral #ef4444
    const foodRow = rows.find((r) => r.category.id === 'cat-food')!;
    expect(component.getCategoryProgressColor(foodRow)).toBe('#ef4444');

    // 80-100% (255 / 300 = 85%) -> amber #f59e0b
    const transportRow = rows.find((r) => r.category.id === 'cat-transport')!;
    expect(component.getCategoryProgressColor(transportRow)).toBe('#f59e0b');

    // <80% (55.9 / 200 = 28%) -> category color #8b5cf6
    const subsRow = rows.find((r) => r.category.id === 'cat-subs')!;
    expect(component.getCategoryProgressColor(subsRow)).toBe('#8b5cf6');

    expect(component.pieSlices().map((s) => s.categoryId)).toEqual([
      'cat-food',
      'cat-transport',
      'cat-subs',
    ]);
    expect(host.querySelector('.prop-bar')).not.toBeNull();

    // Switch to Locais
    component.onSpendingViewChange('merchants');
    fixture.detectChanges();
    expect(component.spendingView()).toBe('merchants');
    expect(host.textContent).toContain('iFood Burger');
    expect(host.textContent).toContain('Uber Aeroporto');
  });

  it('should toggle Privacy Mode and apply privacy-blur class to monetary values', () => {
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('.privacy-blur').length).toBe(0);

    component.finance.togglePrivacyMode();
    fixture.detectChanges();

    expect(component.finance.privacyMode()).toBe(true);
    expect(host.querySelectorAll('.privacy-blur').length).toBeGreaterThan(3);
  });

  it('should filter by month and source and hide pace pill on all periods', () => {
    expect(component.formatMonthOption('2026-10')).toBe('Out 2026');
    expect(component.formatMonthOption('all')).toBe('Todo período');

    component.onSourceFilterChange('Manual');
    fixture.detectChanges();
    expect(sourceFilter()).toBe('Manual');
    expect(component.finance.expensesByCategory().length).toBe(0);

    component.onSourceFilterChange('all');
    component.onMonthChange('all');
    fixture.detectChanges();
    expect(selectedMonth()).toBe('all');

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.pace-row')).toBeNull();
  });

  it('should confirm category in 1 tap and handle detail sheet save, realize and delete flows', async () => {
    const foodTx = TEST_TRANSACTIONS[0];
    const stopPropagation = vi.fn();
    component.onQuickConfirm(foodTx, { stopPropagation } as unknown as Event);

    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(confirmTransactionCategorySpy).toHaveBeenCalledWith('tx-food-1');

    // Flow 1: Save
    const saveResult: TransactionDetailSheetResult = {
      action: 'save',
      patch: { title: 'iFood Editado', categoryId: 'cat-food', needsReview: false },
      rememberRule: true,
    };
    modalCreateSpy.mockResolvedValueOnce({
      present: vi.fn().mockResolvedValue(undefined),
      onDidDismiss: vi.fn().mockResolvedValue({ data: saveResult, role: 'save' }),
      style: { setProperty: vi.fn() },
    });

    await component.openTransactionDetail(foodTx);
    expect(modalCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ component: TransactionDetailSheetComponent })
    );
    expect(updateTransactionSpy).toHaveBeenCalledWith(
      'tx-food-1',
      saveResult.patch,
      { rememberRule: true }
    );

    // Flow 2: Realize upcoming
    const upcomingTx = TEST_TRANSACTIONS[5];
    modalCreateSpy.mockResolvedValueOnce({
      present: vi.fn().mockResolvedValue(undefined),
      onDidDismiss: vi.fn().mockResolvedValue({
        data: { action: 'realize', transactionId: upcomingTx.id },
        role: 'realize',
      }),
      style: { setProperty: vi.fn() },
    });

    await component.openTransactionDetail(upcomingTx);
    expect(realizeUpcomingTransactionSpy).toHaveBeenCalledWith('tx-upcoming-1');

    // Flow 3: Delete -> DeleteConfirmModalComponent -> confirm -> deleteTransaction
    modalCreateSpy
      .mockResolvedValueOnce({
        present: vi.fn().mockResolvedValue(undefined),
        onDidDismiss: vi.fn().mockResolvedValue({
          data: { action: 'delete', transactionId: foodTx.id },
          role: 'delete',
        }),
        style: { setProperty: vi.fn() },
      })
      .mockResolvedValueOnce({
        present: vi.fn().mockResolvedValue(undefined),
        onDidDismiss: vi.fn().mockResolvedValue({ data: true, role: 'confirm' }),
        style: { setProperty: vi.fn() },
      });

    await component.openTransactionDetail(foodTx);
    expect(modalCreateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ component: DeleteConfirmModalComponent })
    );
    expect(deleteTransactionSpy).toHaveBeenCalledWith('tx-food-1');
  });

  it('should show empty state for 6-month evolution chart when all months are zero', () => {
    monthlyEvolution.set([
      { month: 'Mai', monthKey: '2026-05', income: 0, expense: 0 },
      { month: 'Jun', monthKey: '2026-06', income: 0, expense: 0 },
      { month: 'Jul', monthKey: '2026-07', income: 0, expense: 0 },
      { month: 'Ago', monthKey: '2026-08', income: 0, expense: 0 },
      { month: 'Set', monthKey: '2026-09', income: 0, expense: 0 },
      { month: 'Out', monthKey: '2026-10', income: 0, expense: 0 },
    ]);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Sem histórico nos últimos 6 meses');
    expect(host.querySelector('.line-svg')).toBeNull();
  });
});
