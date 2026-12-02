import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { ModalController, provideIonicAngular } from '@ionic/angular';
import { vi } from 'vitest';
import {
  DeleteConfirmModalComponent,
  LearnedRulesSheetComponent,
  StatementImportSheetComponent,
} from '../components';
import {
  Category,
  ClassificationRule,
  NativeInterceptorStatus,
  Transaction,
  UserProfile,
} from '../models/finance.models';
import { AuthService } from '../services/auth.service';
import { DEFAULT_CATEGORIES, FinanceService } from '../services/finance.service';
import { NativeInterceptorService } from '../services/native-interceptor.service';
import { Tab3Page } from './tab3.page';

function createDefaultStatus(): NativeInterceptorStatus {
  return {
    isNativeAndroid: false,
    captureEnabled: false,
    notificationAccessGranted: false,
    batteryOptimizationIgnored: false,
    hasAuthSession: false,
    syncConfigured: false,
    deviceModel: 'Web / PWA',
    appVersion: '1.0.0',
    monitoredPackages: ['com.nu.production', 'br.com.ifood.benefits'],
    forwardedCount: 0,
    pendingLocalCount: 0,
    deadLetterCount: 0,
    lastCaptureAt: null,
    lastSyncStatus: null,
    lastSyncError: null,
  };
}

describe('Tab3Page', () => {
  let fixture: ComponentFixture<Tab3Page>;
  let component: Tab3Page;
  let router: Router;

  let profileSignal: ReturnType<typeof signal<UserProfile>>;
  let categoriesSignal: ReturnType<typeof signal<Category[]>>;
  let rulesSignal: ReturnType<typeof signal<ClassificationRule[]>>;
  let transactionsSignal: ReturnType<typeof signal<Transaction[]>>;
  let privacySignal: ReturnType<typeof signal<boolean>>;

  let financeMock: {
    profile: ReturnType<typeof signal<UserProfile>>;
    categories: ReturnType<typeof signal<Category[]>>;
    classificationRules: ReturnType<typeof signal<ClassificationRule[]>>;
    transactions: ReturnType<typeof signal<Transaction[]>>;
    privacyMode: ReturnType<typeof signal<boolean>>;
    getCategoryById: (id: string) => Category;
    updateProfile: ReturnType<typeof vi.fn>;
    toggleTheme: ReturnType<typeof vi.fn>;
    addCategory: ReturnType<typeof vi.fn>;
    updateCategory: ReturnType<typeof vi.fn>;
    removeCategory: ReturnType<typeof vi.fn>;
    addManualRule: ReturnType<typeof vi.fn>;
    removeRule: ReturnType<typeof vi.fn>;
    applyStatementImport: ReturnType<typeof vi.fn>;
    exportTransactionsCsv: ReturnType<typeof vi.fn>;
    requestNotificationPermission: ReturnType<typeof vi.fn>;
    sendNotification: ReturnType<typeof vi.fn>;
  };

  let authMock: {
    userEmail: ReturnType<typeof signal<string | null>>;
    uid: ReturnType<typeof signal<string | null>>;
    logout: ReturnType<typeof vi.fn>;
  };

  let modalCtrlMock: {
    create: ReturnType<typeof vi.fn>;
  };
  let nextModalDismiss: { data?: unknown; role?: string };

  beforeEach(async () => {
    profileSignal = signal<UserProfile>({
      name: 'Ana Clara',
      email: 'ana@bgdcash.com',
      avatarInitials: 'AC',
      monthlyGoal: 4200,
      darkMode: false,
      autoSuggestCategory: true,
      notificationsEnabled: true,
      isAuthenticated: true,
    });
    categoriesSignal = signal<Category[]>([...DEFAULT_CATEGORIES]);
    rulesSignal = signal<ClassificationRule[]>([
      {
        id: 'rule-padaria',
        keyword: 'padaria central',
        categoryId: 'cat-food',
        confidence: 0.98,
        hitCount: 3,
        updatedAt: '2026-11-20T12:00:00.000Z',
      },
    ]);
    transactionsSignal = signal<Transaction[]>([]);
    privacySignal = signal<boolean>(false);

    financeMock = {
      profile: profileSignal,
      categories: categoriesSignal,
      classificationRules: rulesSignal,
      transactions: transactionsSignal,
      privacyMode: privacySignal,
      getCategoryById: (id: string) =>
        categoriesSignal().find((c) => c.id === id) ?? DEFAULT_CATEGORIES[0],
      updateProfile: vi.fn((patch: Partial<UserProfile>) => {
        profileSignal.update((curr) => ({ ...curr, ...patch }));
      }),
      toggleTheme: vi.fn(() => {
        profileSignal.update((curr) => ({ ...curr, darkMode: !curr.darkMode }));
      }),
      addCategory: vi.fn((payload: Omit<Category, 'id'>) => {
        const created: Category = { id: 'cat-new-1', ...payload };
        categoriesSignal.update((list) => [...list, created]);
        return created;
      }),
      updateCategory: vi.fn((id: string, patch: Partial<Category>) => {
        categoriesSignal.update((list) =>
          list.map((c) => (c.id === id ? { ...c, ...patch } : c))
        );
        return categoriesSignal().find((c) => c.id === id) ?? null;
      }),
      removeCategory: vi.fn((id: string) => {
        if (categoriesSignal().length <= 2) return false;
        categoriesSignal.update((list) => list.filter((c) => c.id !== id));
        return true;
      }),
      addManualRule: vi.fn((keyword: string, categoryId: string) => {
        const rule: ClassificationRule = {
          id: `rule-${keyword}`,
          keyword: keyword.toLowerCase(),
          categoryId,
          confidence: 0.98,
          hitCount: 1,
          updatedAt: new Date().toISOString(),
        };
        rulesSignal.update((list) => [rule, ...list]);
        return rule;
      }),
      removeRule: vi.fn((ruleId: string) => {
        rulesSignal.update((list) => list.filter((r) => r.id !== ruleId));
      }),
      applyStatementImport: vi
        .fn()
        .mockResolvedValue({ created: 3, reconciled: 1 }),
      exportTransactionsCsv: vi.fn().mockResolvedValue('download'),
      requestNotificationPermission: vi.fn().mockResolvedValue(true),
      sendNotification: vi.fn(),
    };

    authMock = {
      userEmail: signal<string | null>('ana.auth@bgdcash.com'),
      uid: signal<string | null>('uid-123'),
      logout: vi.fn().mockResolvedValue(undefined),
    };

    const nativeMock = {
      isNativeAndroid: signal<boolean>(false),
      status: signal<NativeInterceptorStatus>(createDefaultStatus()),
      refreshStatus: vi.fn().mockResolvedValue(createDefaultStatus()),
    };

    nextModalDismiss = { data: true, role: 'confirm' };
    modalCtrlMock = {
      create: vi.fn().mockImplementation(async () => ({
        present: vi.fn().mockResolvedValue(undefined),
        onWillDismiss: vi.fn().mockResolvedValue(nextModalDismiss),
      })),
    };

    await TestBed.configureTestingModule({
      imports: [Tab3Page],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        { provide: FinanceService, useValue: financeMock },
        { provide: AuthService, useValue: authMock },
        { provide: NativeInterceptorService, useValue: nativeMock },
        { provide: ModalController, useValue: modalCtrlMock },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(Tab3Page);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders all 3 sub-tabs: Captura & Regras, Categorias & Tetos, and Perfil', () => {
    const hostEl = fixture.nativeElement as HTMLElement;
    expect(component).toBeTruthy();

    // Segment labels
    expect(hostEl.textContent).toContain('Captura & Regras');
    expect(hostEl.textContent).toContain('Categorias & Tetos');
    expect(hostEl.textContent).toContain('Perfil');

    // Sub-tab 1 (default): Captura & Regras
    expect(component.activeTab()).toBe('capture');
    expect(hostEl.textContent).toContain('Central de Captura Android');
    expect(hostEl.textContent).toContain('Redirects & Regras Automáticas');
    expect(hostEl.textContent).toContain('Gerenciar Regras & Dicionário (~300 termos)');

    // Sub-tab 2: Categorias & Tetos
    component.onSubTabChange('categories');
    fixture.detectChanges();
    expect(hostEl.textContent).toContain('Nova Categoria');
    expect(hostEl.textContent).toContain('Categorias & Tetos Mensais');

    // Sub-tab 3: Perfil
    component.onSubTabChange('profile');
    fixture.detectChanges();
    expect(hostEl.textContent).toContain('Conta Única • Firebase Auth');
    expect(hostEl.textContent).toContain('ana.auth@bgdcash.com');
    expect(hostEl.textContent).toContain('Importar Extrato (.OFX / .CSV)');
    expect(hostEl.textContent).toContain('Exportar Histórico (.CSV)');
    expect(component.avatarInitials()).toBe('AC');
  });

  it('creates a category with optional monthly budget and supports inline budget editing', () => {
    component.onSubTabChange('categories');
    fixture.detectChanges();

    component.newCatName.set('Pet Shop');
    component.newCatBudget.set('450,50');
    component.newCatType.set('expense');
    component.newCatColor.set('#8b5cf6');
    component.newCatIcon.set('paw-outline');

    component.onAddCategory();

    expect(financeMock.addCategory).toHaveBeenCalledWith({
      name: 'Pet Shop',
      type: 'expense',
      color: '#8b5cf6',
      icon: 'paw-outline',
      monthlyBudget: 450.5,
    });
    expect(component.newCatName()).toBe('');
    expect(component.newCatBudget()).toBe('');

    const foodCat = categoriesSignal().find((c) => c.id === 'cat-food')!;
    component.onCommitCategoryBudget(foodCat, '900,00');
    expect(financeMock.updateCategory).toHaveBeenCalledWith('cat-food', {
      monthlyBudget: 900,
    });
  });

  it('opens DeleteConfirmModalComponent before removing a category and blocks when only 2 remain', async () => {
    const foodCat = categoriesSignal()[0];
    nextModalDismiss = { data: true, role: 'confirm' };

    await component.onRequestRemoveCategory(foodCat);

    expect(modalCtrlMock.create).toHaveBeenCalledWith(
      expect.objectContaining({
        component: DeleteConfirmModalComponent,
      })
    );
    expect(financeMock.removeCategory).toHaveBeenCalledWith(foodCat.id);

    // When only 2 categories remain, block removal with warning toast without opening modal
    modalCtrlMock.create.mockClear();
    categoriesSignal.set(DEFAULT_CATEGORIES.slice(0, 2));
    await component.onRequestRemoveCategory(categoriesSignal()[0]);

    expect(modalCtrlMock.create).not.toHaveBeenCalled();
    expect(component.toastColor()).toBe('warning');
  });

  it('opens LearnedRulesSheetComponent and saves quick manual rules', async () => {
    component.newRuleKeyword.set('drogasil');
    component.newRuleCategoryId.set('cat-health');
    component.onAddQuickRule();

    expect(financeMock.addManualRule).toHaveBeenCalledWith(
      'drogasil',
      'cat-health'
    );

    await component.onOpenLearnedRulesSheet();
    expect(modalCtrlMock.create).toHaveBeenCalledWith(
      expect.objectContaining({
        component: LearnedRulesSheetComponent,
      })
    );
  });

  it('updates monthlyGoal, toggles dark mode, imports statements, and exports CSV', async () => {
    component.onSubTabChange('profile');
    fixture.detectChanges();

    component.editName.set('Ana Clara Silva');
    component.editMonthlyGoal.set('5000,00');
    component.onSaveProfile();

    expect(financeMock.updateProfile).toHaveBeenCalledWith({
      name: 'Ana Clara Silva',
      monthlyGoal: 5000,
    });

    component.onToggleDarkMode(true);
    expect(financeMock.toggleTheme).toHaveBeenCalled();

    nextModalDismiss = {
      role: 'confirm',
      data: {
        preview: { newItems: [], reconciledItems: [], duplicateItems: [] },
        selectedExternalIds: ['ext-1'],
      },
    };
    await component.onOpenStatementImport();
    expect(modalCtrlMock.create).toHaveBeenCalledWith(
      expect.objectContaining({
        component: StatementImportSheetComponent,
      })
    );
    expect(financeMock.applyStatementImport).toHaveBeenCalled();

    await component.onExportCsv();
    expect(financeMock.exportTransactionsCsv).toHaveBeenCalled();
    expect(component.toastMessage()).toContain('Download');
  });

  it('awaits auth.logout() and navigates to /login on logout', async () => {
    const navigateSpy = vi
      .spyOn(router, 'navigateByUrl')
      .mockResolvedValue(true);

    await component.onLogout();

    expect(authMock.logout).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });
});
