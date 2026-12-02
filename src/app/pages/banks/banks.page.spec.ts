import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { vi } from 'vitest';
import { classifyTransaction, parseBankNotification } from '../../lib';
import {
  BANK_APP_PRESETS,
  Category,
  InstalledAppInfo,
  NativeInterceptorStatus,
} from '../../models/finance.models';
import { AuthService } from '../../services/auth.service';
import {
  DEFAULT_CATEGORIES,
  FinanceService,
  SimulateNotificationResult,
} from '../../services/finance.service';
import { NativeInterceptorService } from '../../services/native-interceptor.service';
import { BanksPage } from './banks.page';

function createStatus(
  overrides: Partial<NativeInterceptorStatus> = {}
): NativeInterceptorStatus {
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
    ...overrides,
  };
}

describe('BanksPage', () => {
  let fixture: ComponentFixture<BanksPage>;
  let component: BanksPage;

  let isNativeSignal: ReturnType<typeof signal<boolean>>;
  let statusSignal: ReturnType<typeof signal<NativeInterceptorStatus>>;
  let installedAppsSignal: ReturnType<typeof signal<InstalledAppInfo[]>>;
  let categoriesSignal: ReturnType<typeof signal<Category[]>>;

  let simulateNotificationMock: ReturnType<typeof vi.fn>;
  let nativeMock: {
    isNativeAndroid: ReturnType<typeof signal<boolean>>;
    status: ReturnType<typeof signal<NativeInterceptorStatus>>;
    installedApps: ReturnType<typeof signal<InstalledAppInfo[]>>;
    refreshStatus: ReturnType<typeof vi.fn>;
    getInstalledApps: ReturnType<typeof vi.fn>;
    setMonitoredPackages: ReturnType<typeof vi.fn>;
    setCaptureEnabled: ReturnType<typeof vi.fn>;
    replayDeadLetter: ReturnType<typeof vi.fn>;
    openNotificationSettings: ReturnType<typeof vi.fn>;
    openBatterySettings: ReturnType<typeof vi.fn>;
  };
  let authMock: {
    syncNativeSessionIfNeeded: ReturnType<typeof vi.fn>;
  };

  async function setup(initialStatus: Partial<NativeInterceptorStatus> = {}) {
    const isNative = Boolean(initialStatus.isNativeAndroid);
    isNativeSignal = signal<boolean>(isNative);
    statusSignal = signal<NativeInterceptorStatus>(createStatus(initialStatus));
    installedAppsSignal = signal<InstalledAppInfo[]>(
      BANK_APP_PRESETS.map((p) => ({
        packageName: p.packageName,
        label: p.label,
        isPreset: true,
      }))
    );
    categoriesSignal = signal<Category[]>([...DEFAULT_CATEGORIES]);

    simulateNotificationMock = vi.fn(
      async (input: {
        app: string;
        title: string;
        text: string;
        save?: boolean;
      }): Promise<SimulateNotificationResult> => {
        const parsed = parseBankNotification({
          app: input.app,
          title: input.title,
          text: input.text,
          postedAt: Date.now(),
        });
        if (!parsed) {
          return { parsed: null, classification: null, status: 'ignored' };
        }
        const classification = classifyTransaction({
          description: parsed.title,
          type: parsed.type,
          isRefund: parsed.isRefund,
          categories: categoriesSignal(),
          rules: [],
          autoClassify: true,
        });
        return {
          parsed,
          classification,
          status: input.save ? 'created' : 'preview',
        };
      }
    );

    const financeMock = {
      categories: categoriesSignal,
      getCategoryById: (id: string) =>
        categoriesSignal().find((c) => c.id === id) ?? DEFAULT_CATEGORIES[0],
      simulateNotification: simulateNotificationMock,
    };

    nativeMock = {
      isNativeAndroid: isNativeSignal,
      status: statusSignal,
      installedApps: installedAppsSignal,
      refreshStatus: vi.fn().mockImplementation(async () => statusSignal()),
      getInstalledApps: vi.fn().mockImplementation(async () => installedAppsSignal()),
      setMonitoredPackages: vi
        .fn()
        .mockImplementation(async (packages: string[]) => {
          statusSignal.update((curr) => ({ ...curr, monitoredPackages: packages }));
          return isNative;
        }),
      setCaptureEnabled: vi.fn().mockImplementation(async (enabled: boolean) => {
        statusSignal.update((curr) => ({ ...curr, captureEnabled: enabled }));
        return isNative;
      }),
      replayDeadLetter: vi.fn().mockResolvedValue(2),
      openNotificationSettings: vi.fn().mockResolvedValue(undefined),
      openBatterySettings: vi.fn().mockResolvedValue(undefined),
    };

    authMock = {
      syncNativeSessionIfNeeded: vi.fn().mockResolvedValue(undefined),
    };

    await TestBed.configureTestingModule({
      imports: [BanksPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        { provide: FinanceService, useValue: financeMock },
        { provide: NativeInterceptorService, useValue: nativeMock },
        { provide: AuthService, useValue: authMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(BanksPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('creates Central de Captura page with web preview and anti-duplication badge', async () => {
    await setup({ isNativeAndroid: false });
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(component).toBeTruthy();
    expect(text).toContain('Central de Captura Android');
    expect(text).toContain('Anti-duplicidade 90s + Filtro Anti-Promoções');
    expect(text).toContain('Navegador / PWA');
    expect(text).toContain('Como ativar a captura real no seu Android');
  });

  it('tests approved purchase in live simulator and displays parsed category and amount', async () => {
    await setup();
    const purchaseExample = component.quickExamples.find((e) => e.id === 'purchase')!;
    component.onSelectQuickExample(purchaseExample);
    await component.onTestParser();
    fixture.detectChanges();

    expect(simulateNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({
        app: 'Nubank',
        title: 'Compra aprovada',
        save: false,
      })
    );

    const res = component.simResult();
    expect(res?.status).toBe('preview');
    expect(res?.parsed?.amount).toBe(64.9);
    expect(res?.parsed?.type).toBe('expense');
    expect(res?.classification?.categoryName).toBe('Comida');

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('IFOOD *RESTAURANTE');
    expect(text).toContain('64,90');
    expect(text).toContain('Comida');
    expect(text).toContain('Prévia ao vivo');
  });

  it('discards promotional notification in live simulator with clear reason', async () => {
    await setup();
    const promoExample = component.quickExamples.find((e) => e.id === 'promo')!;
    component.onSelectQuickExample(promoExample);
    await component.onTestParser();
    fixture.detectChanges();

    expect(component.simResult()?.parsed).toBeNull();
    expect(component.simDiscardReason()).toContain('Filtro Anti-Promoções');

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Notificação descartada');
    expect(text).toContain('Filtro Anti-Promoções');
  });

  it('marks internal credit card bill payment as ignored and persists simulated transaction on save', async () => {
    await setup();
    const billExample = component.quickExamples.find((e) => e.id === 'bill')!;
    component.onSelectQuickExample(billExample);
    await component.onSaveSimulatedTransaction();
    fixture.detectChanges();

    expect(simulateNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ save: true })
    );
    expect(component.simResult()?.status).toBe('created');
    expect(component.simResult()?.parsed?.isIgnored).toBe(true);

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Salvo no Firestore');
    expect(text).toContain('Ignorado nos totais');
  });

  it('updates monitored packages when toggling or removing apps', async () => {
    await setup();
    await component.onToggleAppPackage('com.itau', 'Itaú', true);
    expect(nativeMock.setMonitoredPackages).toHaveBeenCalledWith([
      'com.nu.production',
      'br.com.ifood.benefits',
      'com.itau',
    ]);

    await component.onRemoveMonitoredChip('com.nu.production', 'Nubank');
    expect(nativeMock.setMonitoredPackages).toHaveBeenLastCalledWith([
      'br.com.ifood.benefits',
      'com.itau',
    ]);
  });

  it('exposes Android native actions for permissions, Firebase sync, and dead-letter replay', async () => {
    await setup({
      isNativeAndroid: true,
      deviceModel: 'Samsung SM-S928B',
      captureEnabled: true,
      notificationAccessGranted: true,
      batteryOptimizationIgnored: false,
      hasAuthSession: false,
      forwardedCount: 12,
      deadLetterCount: 2,
      lastSyncStatus: 'error',
      lastSyncError: 'Timeout de rede temporário',
    });

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Samsung SM-S928B');
    expect(text).toContain('Timeout de rede temporário');
    expect(text).toContain('Reenviar fila');

    await component.onOpenNotificationSettings();
    expect(nativeMock.openNotificationSettings).toHaveBeenCalled();

    await component.onOpenBatterySettings();
    expect(nativeMock.openBatterySettings).toHaveBeenCalled();

    await component.onSyncFirebaseSession();
    expect(authMock.syncNativeSessionIfNeeded).toHaveBeenCalled();

    await component.onReplayDeadLetter();
    expect(nativeMock.replayDeadLetter).toHaveBeenCalled();
  });
});
