import { Injectable, signal } from '@angular/core';
import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { environment } from '../../environments/environment';
import {
  BANK_APP_PRESETS,
  InstalledAppInfo,
  NativeInterceptorStatus,
  RawNotificationItem,
} from '../models/finance.models';

export interface NotificationInterceptorPlugin {
  getStatus(): Promise<NativeInterceptorStatus>;
  getInstalledApps(): Promise<{ apps: InstalledAppInfo[] }>;
  setMonitoredPackages(options: { packages: string[] }): Promise<{ ok: boolean }>;
  setCaptureEnabled(options: { enabled: boolean }): Promise<{ ok: boolean }>;
  saveAuthSession(options: {
    apiKey: string;
    projectId: string;
    uid: string;
    refreshToken: string;
  }): Promise<{ ok: boolean }>;
  clearAuthSession(): Promise<{ ok: boolean }>;
  drainLocalQueue(): Promise<{ items: RawNotificationItem[] }>;
  replayDeadLetter(): Promise<{ replayed: number }>;
  openNotificationSettings(): Promise<void>;
  openBatterySettings(): Promise<void>;
  exportCsv(options: { filename: string; content: string }): Promise<{ ok: boolean }>;
  addListener(
    eventName: 'notificationCaptured',
    listenerFunc: (item: RawNotificationItem) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'statusChanged',
    listenerFunc: () => void
  ): Promise<PluginListenerHandle>;
}

export const NotificationInterceptor = registerPlugin<NotificationInterceptorPlugin>(
  'NotificationInterceptor'
);

const DEFAULT_ENABLED_PACKAGES = BANK_APP_PRESETS.filter((preset) => preset.defaultEnabled).map(
  (preset) => preset.packageName
);

const PRESET_PACKAGE_SET = new Set(BANK_APP_PRESETS.map((preset) => preset.packageName));

function createDefaultStatus(isNativeAndroid: boolean): NativeInterceptorStatus {
  return {
    isNativeAndroid,
    captureEnabled: false,
    notificationAccessGranted: false,
    batteryOptimizationIgnored: false,
    hasAuthSession: false,
    syncConfigured: false,
    deviceModel: isNativeAndroid ? 'Android' : 'Web / PWA',
    appVersion: '',
    monitoredPackages: [...DEFAULT_ENABLED_PACKAGES],
    forwardedCount: 0,
    pendingLocalCount: 0,
    deadLetterCount: 0,
    lastCaptureAt: null,
    lastSyncStatus: null,
    lastSyncError: null,
  };
}

@Injectable({
  providedIn: 'root',
})
export class NativeInterceptorService {
  readonly isNativeAndroid = signal<boolean>(
    Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
  );
  readonly status = signal<NativeInterceptorStatus>(
    createDefaultStatus(this.isNativeAndroid())
  );
  readonly installedApps = signal<InstalledAppInfo[]>([]);

  private readonly captureCallbacks = new Set<(item: RawNotificationItem) => void>();
  private readonly statusCallbacks = new Set<() => void>();
  private nativeListenersInitialized = false;
  private captureListenerHandle: PluginListenerHandle | null = null;
  private statusListenerHandle: PluginListenerHandle | null = null;

  constructor() {
    if (this.isNativeAndroid()) {
      void this.ensureNativeListeners();
      void this.refreshStatus();
    }
  }

  async refreshStatus(): Promise<NativeInterceptorStatus> {
    if (!this.isNativeAndroid()) {
      return this.status();
    }

    try {
      const nativeStatus = await NotificationInterceptor.getStatus();
      const normalized: NativeInterceptorStatus = {
        ...createDefaultStatus(true),
        ...nativeStatus,
        isNativeAndroid: true,
        monitoredPackages: Array.isArray(nativeStatus.monitoredPackages)
          ? nativeStatus.monitoredPackages
          : [...DEFAULT_ENABLED_PACKAGES],
      };
      this.status.set(normalized);
      return normalized;
    } catch {
      return this.status();
    }
  }

  async getInstalledApps(): Promise<InstalledAppInfo[]> {
    if (!this.isNativeAndroid()) {
      const webPresets: InstalledAppInfo[] = BANK_APP_PRESETS.map((preset) => ({
        packageName: preset.packageName,
        label: preset.label,
        isPreset: true,
      }));
      this.installedApps.set(webPresets);
      return webPresets;
    }

    try {
      const result = await NotificationInterceptor.getInstalledApps();
      const apps = (result.apps ?? []).map((app) => ({
        ...app,
        isPreset: app.isPreset ?? PRESET_PACKAGE_SET.has(app.packageName),
      }));
      this.installedApps.set(apps);
      return apps;
    } catch {
      return this.installedApps();
    }
  }

  async setMonitoredPackages(packages: string[]): Promise<boolean> {
    const sanitized = Array.from(
      new Set(packages.map((pkg) => pkg.trim()).filter(Boolean))
    );

    if (!this.isNativeAndroid()) {
      this.status.update((current) => ({
        ...current,
        monitoredPackages: sanitized,
      }));
      return false;
    }

    try {
      const result = await NotificationInterceptor.setMonitoredPackages({
        packages: sanitized,
      });
      await this.refreshStatus();
      return Boolean(result?.ok);
    } catch {
      return false;
    }
  }

  async setCaptureEnabled(enabled: boolean): Promise<boolean> {
    if (!this.isNativeAndroid()) {
      return false;
    }

    try {
      const result = await NotificationInterceptor.setCaptureEnabled({ enabled });
      await this.refreshStatus();
      return Boolean(result?.ok);
    } catch {
      return false;
    }
  }

  async syncFirebaseSession(uid: string, refreshToken: string): Promise<boolean> {
    if (!this.isNativeAndroid()) {
      return false;
    }

    const apiKey = environment.firebase.apiKey?.trim() ?? '';
    const projectId = environment.firebase.projectId?.trim() ?? '';
    const cleanUid = uid.trim();
    const cleanRefreshToken = refreshToken.trim();

    if (!apiKey || !projectId || !cleanUid || !cleanRefreshToken) {
      return false;
    }

    try {
      const result = await NotificationInterceptor.saveAuthSession({
        apiKey,
        projectId,
        uid: cleanUid,
        refreshToken: cleanRefreshToken,
      });
      await this.refreshStatus();
      return Boolean(result?.ok);
    } catch {
      return false;
    }
  }

  async clearFirebaseSession(): Promise<boolean> {
    if (!this.isNativeAndroid()) {
      return false;
    }

    try {
      const result = await NotificationInterceptor.clearAuthSession();
      await this.refreshStatus();
      return Boolean(result?.ok);
    } catch {
      return false;
    }
  }

  async drainLocalQueue(): Promise<RawNotificationItem[]> {
    if (!this.isNativeAndroid()) {
      return [];
    }

    try {
      const result = await NotificationInterceptor.drainLocalQueue();
      await this.refreshStatus();
      return Array.isArray(result?.items) ? result.items : [];
    } catch {
      return [];
    }
  }

  async replayDeadLetter(): Promise<number> {
    if (!this.isNativeAndroid()) {
      return 0;
    }

    try {
      const result = await NotificationInterceptor.replayDeadLetter();
      await this.refreshStatus();
      return typeof result?.replayed === 'number' ? result.replayed : 0;
    } catch {
      return 0;
    }
  }

  async openNotificationSettings(): Promise<void> {
    if (!this.isNativeAndroid()) {
      return;
    }

    try {
      await NotificationInterceptor.openNotificationSettings();
    } catch {
      // Ignore native bridge errors when settings activity cannot be opened
    }
  }

  async openBatterySettings(): Promise<void> {
    if (!this.isNativeAndroid()) {
      return;
    }

    try {
      await NotificationInterceptor.openBatterySettings();
    } catch {
      // Ignore native bridge errors when settings activity cannot be opened
    }
  }

  async exportCsv(filename: string, content: string): Promise<boolean> {
    if (!this.isNativeAndroid()) {
      return false;
    }

    try {
      const result = await NotificationInterceptor.exportCsv({
        filename,
        content,
      });
      return Boolean(result?.ok);
    } catch {
      return false;
    }
  }

  onNotificationCaptured(callback: (item: RawNotificationItem) => void): () => void {
    this.captureCallbacks.add(callback);
    if (this.isNativeAndroid()) {
      void this.ensureNativeListeners();
    }

    return () => {
      this.captureCallbacks.delete(callback);
    };
  }

  onStatusChanged(callback: () => void): () => void {
    this.statusCallbacks.add(callback);
    if (this.isNativeAndroid()) {
      void this.ensureNativeListeners();
    }

    return () => {
      this.statusCallbacks.delete(callback);
    };
  }

  private async ensureNativeListeners(): Promise<void> {
    if (this.nativeListenersInitialized || !this.isNativeAndroid()) {
      return;
    }
    this.nativeListenersInitialized = true;

    try {
      this.captureListenerHandle = await NotificationInterceptor.addListener(
        'notificationCaptured',
        (item) => {
          for (const cb of this.captureCallbacks) {
            try {
              cb(item);
            } catch {
              // Keep notifying remaining listeners
            }
          }
          void this.refreshStatus();
        }
      );

      this.statusListenerHandle = await NotificationInterceptor.addListener(
        'statusChanged',
        () => {
          void this.refreshStatus();
          for (const cb of this.statusCallbacks) {
            try {
              cb();
            } catch {
              // Keep notifying remaining listeners
            }
          }
        }
      );
    } catch {
      this.nativeListenersInitialized = false;
      this.captureListenerHandle = null;
      this.statusListenerHandle = null;
    }
  }
}
