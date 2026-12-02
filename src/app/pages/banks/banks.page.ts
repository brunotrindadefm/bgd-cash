import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonBadge,
  IonButton,
  IonButtons,
  IonCol,
  IonContent,
  IonGrid,
  IonHeader,
  IonIcon,
  IonInput,
  IonRow,
  IonSelect,
  IonSelectOption,
  IonTextarea,
  IonTitle,
  IonToast,
  IonToggle,
  IonToolbar,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  alertCircleOutline,
  arrowDownCircleOutline,
  arrowForwardOutline,
  banOutline,
  batteryChargingOutline,
  cardOutline,
  checkmarkCircleOutline,
  closeOutline,
  cloudDoneOutline,
  downloadOutline,
  informationCircleOutline,
  layersOutline,
  notificationsOutline,
  phonePortraitOutline,
  playOutline,
  pricetagOutline,
  pulseOutline,
  refreshOutline,
  saveOutline,
  searchOutline,
  shieldCheckmarkOutline,
  sparklesOutline,
  syncOutline,
  timeOutline,
  warningOutline,
  wifiOutline,
} from 'ionicons/icons';
import {
  ClassificationReason,
  formatBrl,
  normalizeClassifierText,
  normalizeNotificationText,
} from '../../lib';
import { BANK_APP_PRESETS, Category } from '../../models/finance.models';
import { AuthService } from '../../services/auth.service';
import {
  FinanceService,
  SimulateNotificationResult,
} from '../../services/finance.service';
import { NativeInterceptorService } from '../../services/native-interceptor.service';

interface QuickSimExample {
  id: 'purchase' | 'pix' | 'promo' | 'bill';
  label: string;
  icon: string;
  app: string;
  title: string;
  text: string;
}

interface MonitoredAppOption {
  packageName: string;
  label: string;
  shortName: string;
  color: string;
  isPreset: boolean;
  isInstalled: boolean;
}

const QUICK_SIM_EXAMPLES: readonly QuickSimExample[] = [
  {
    id: 'purchase',
    label: 'Compra aprovada',
    icon: 'checkmark-circle-outline',
    app: 'Nubank',
    title: 'Compra aprovada',
    text: 'Compra no crédito de R$ 64,90 aprovada em IFOOD *RESTAURANTE para o cartão final 4321.',
  },
  {
    id: 'pix',
    label: 'Pix recebido',
    icon: 'arrow-down-circle-outline',
    app: 'Itaú',
    title: 'Pix recebido',
    text: 'Você recebeu uma transferência de R$ 350,00 de MARIA SILVA via Pix.',
  },
  {
    id: 'promo',
    label: 'Promoção descartada',
    icon: 'ban-outline',
    app: 'Nubank',
    title: 'Oferta exclusiva para você',
    text: 'Aproveite agora! Ganhe R$ 50,00 de desconto na próxima compra no Shopping do Nu por tempo limitado.',
  },
  {
    id: 'bill',
    label: 'Pagamento de fatura',
    icon: 'card-outline',
    app: 'Nubank',
    title: 'Pagamento de fatura',
    text: 'Pagamento da fatura de R$ 1.280,50 recebido com sucesso.',
  },
];

const SIMULATOR_BANK_OPTIONS: readonly string[] = [
  ...Array.from(
    new Set(
      BANK_APP_PRESETS.filter((preset) => preset.packageName !== 'com.ifood.benefits').map(
        (preset) => preset.label
      )
    )
  ),
  'Outro app',
];

const PRESET_BY_PACKAGE = new Map(
  BANK_APP_PRESETS.map((preset) => [preset.packageName, preset])
);

function buildInitials(label: string): string {
  const clean = label.trim();
  if (!clean) return 'AP';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

@Component({
  selector: 'app-banks',
  templateUrl: './banks.page.html',
  styleUrls: ['./banks.page.scss'],
  imports: [
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonButton,
    IonIcon,
    IonContent,
    IonGrid,
    IonRow,
    IonCol,
    IonBadge,
    IonToggle,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonTextarea,
    IonToast,
  ],
})
export class BanksPage implements OnInit {
  public readonly finance = inject(FinanceService);
  public readonly auth = inject(AuthService);
  public readonly nativeInterceptor = inject(NativeInterceptorService);

  readonly isNative = this.nativeInterceptor.isNativeAndroid;
  readonly status = this.nativeInterceptor.status;
  readonly installedApps = this.nativeInterceptor.installedApps;

  readonly quickExamples = QUICK_SIM_EXAMPLES;
  readonly simulatorBankOptions = SIMULATOR_BANK_OPTIONS;

  // Busy flags
  readonly refreshingStatus = signal<boolean>(false);
  readonly togglingCapture = signal<boolean>(false);
  readonly syncingSession = signal<boolean>(false);
  readonly replayingQueue = signal<boolean>(false);
  readonly loadingApps = signal<boolean>(false);

  // Monitored apps UI state
  readonly appSearch = signal<string>('');
  readonly appScope = signal<'presets' | 'all'>('presets');

  // Live notification simulator state
  readonly simApp = signal<string>('Nubank');
  readonly simTitle = signal<string>('');
  readonly simText = signal<string>('');
  readonly simBusy = signal<boolean>(false);
  readonly simResult = signal<SimulateNotificationResult | null>(null);
  readonly simDiscardReason = signal<string | null>(null);

  // Toast feedback
  readonly toastOpen = signal<boolean>(false);
  readonly toastMessage = signal<string>('');
  readonly toastColor = signal<string>('success');

  readonly monitoredPackageSet = computed(
    () => new Set(this.status().monitoredPackages)
  );

  readonly lastCaptureLabel = computed<string>(() => {
    const ts = this.status().lastCaptureAt;
    if (!ts || !Number.isFinite(ts) || ts <= 0) {
      return 'Nenhuma ainda';
    }
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ts));
    } catch {
      return new Date(ts).toLocaleString('pt-BR');
    }
  });

  readonly syncStatusLabel = computed<string>(() => {
    const raw = this.status().lastSyncStatus?.trim();
    if (!raw) return 'Aguardando captura';
    const norm = raw.toLowerCase();
    if (norm === 'ok' || norm === 'success' || norm === 'synced') return 'Sincronizado';
    if (norm === 'pending' || norm === 'queued') return 'Na fila';
    if (norm === 'error' || norm === 'failed') return 'Falha no envio';
    return raw;
  });

  readonly syncStatusColor = computed<string>(() => {
    const st = this.status();
    if (st.lastSyncError || st.deadLetterCount > 0) return 'danger';
    const norm = st.lastSyncStatus?.trim().toLowerCase() ?? '';
    if (norm === 'ok' || norm === 'success' || norm === 'synced') return 'success';
    if (st.pendingLocalCount > 0 || norm === 'pending' || norm === 'queued') {
      return 'warning';
    }
    return 'medium';
  });

  readonly monitoredChips = computed<MonitoredAppOption[]>(() => {
    const installedByPkg = new Map(
      this.installedApps().map((app) => [app.packageName, app])
    );
    return this.status().monitoredPackages.map((pkg) => {
      const preset = PRESET_BY_PACKAGE.get(pkg);
      if (preset) {
        return {
          packageName: preset.packageName,
          label: preset.label,
          shortName: preset.shortName,
          color: preset.color,
          isPreset: true,
          isInstalled: installedByPkg.has(pkg),
        };
      }
      const installed = installedByPkg.get(pkg);
      const label = installed?.label || pkg;
      return {
        packageName: pkg,
        label,
        shortName: buildInitials(label),
        color: '#475569',
        isPreset: false,
        isInstalled: Boolean(installed),
      };
    });
  });

  readonly allAppOptions = computed<MonitoredAppOption[]>(() => {
    const installedList = this.installedApps();
    const installedSet = new Set(installedList.map((a) => a.packageName));

    const presetItems: MonitoredAppOption[] = BANK_APP_PRESETS.map((preset) => ({
      packageName: preset.packageName,
      label: preset.label,
      shortName: preset.shortName,
      color: preset.color,
      isPreset: true,
      isInstalled: installedSet.has(preset.packageName),
    }));

    const extraInstalled: MonitoredAppOption[] = installedList
      .filter((app) => !PRESET_BY_PACKAGE.has(app.packageName))
      .map((app) => ({
        packageName: app.packageName,
        label: app.label || app.packageName,
        shortName: buildInitials(app.label || app.packageName),
        color: '#475569',
        isPreset: false,
        isInstalled: true,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));

    return [...presetItems, ...extraInstalled];
  });

  readonly extraInstalledCount = computed(
    () => this.allAppOptions().length - BANK_APP_PRESETS.length
  );

  readonly filteredApps = computed<MonitoredAppOption[]>(() => {
    const query = normalizeClassifierText(this.appSearch());
    const scope = this.appScope();
    const all = this.allAppOptions();

    const base =
      query || scope === 'all' ? all : all.filter((app) => app.isPreset);

    if (!query) return base;
    const rawLower = this.appSearch().trim().toLowerCase();
    return base.filter(
      (app) =>
        normalizeClassifierText(app.label).includes(query) ||
        app.packageName.toLowerCase().includes(rawLower)
    );
  });

  readonly simPredictedCategory = computed<Category | null>(() => {
    const res = this.simResult();
    if (!res?.classification?.categoryId) return null;
    return this.finance.getCategoryById(res.classification.categoryId);
  });

  constructor() {
    addIcons({
      'alert-circle-outline': alertCircleOutline,
      'arrow-down-circle-outline': arrowDownCircleOutline,
      'arrow-forward-outline': arrowForwardOutline,
      'ban-outline': banOutline,
      'battery-charging-outline': batteryChargingOutline,
      'card-outline': cardOutline,
      'checkmark-circle-outline': checkmarkCircleOutline,
      'close-outline': closeOutline,
      'cloud-done-outline': cloudDoneOutline,
      'download-outline': downloadOutline,
      'information-circle-outline': informationCircleOutline,
      'layers-outline': layersOutline,
      'notifications-outline': notificationsOutline,
      'phone-portrait-outline': phonePortraitOutline,
      'play-outline': playOutline,
      'pricetag-outline': pricetagOutline,
      'pulse-outline': pulseOutline,
      'refresh-outline': refreshOutline,
      'save-outline': saveOutline,
      'search-outline': searchOutline,
      'shield-checkmark-outline': shieldCheckmarkOutline,
      'sparkles-outline': sparklesOutline,
      'sync-outline': syncOutline,
      'time-outline': timeOutline,
      'warning-outline': warningOutline,
      'wifi-outline': wifiOutline,
    });
  }

  ngOnInit(): void {
    void this.loadInitialData();
  }

  ionViewWillEnter(): void {
    void this.nativeInterceptor.refreshStatus();
  }

  async onRefreshStatus(): Promise<void> {
    if (this.refreshingStatus()) return;
    this.refreshingStatus.set(true);
    try {
      await this.nativeInterceptor.refreshStatus();
      await this.nativeInterceptor.getInstalledApps();
      this.showToast(
        this.isNative()
          ? 'Status da captura atualizado!'
          : 'Status atualizado (modo Web / PWA).',
        'primary'
      );
    } finally {
      this.refreshingStatus.set(false);
    }
  }

  async onToggleCapture(enabled: boolean): Promise<void> {
    if (
      !this.isNative() ||
      this.togglingCapture() ||
      enabled === this.status().captureEnabled
    ) {
      return;
    }

    this.togglingCapture.set(true);
    try {
      const ok = await this.nativeInterceptor.setCaptureEnabled(enabled);
      if (ok) {
        this.showToast(
          enabled
            ? 'Captura automática ativada no aparelho!'
            : 'Captura automática pausada.',
          enabled ? 'success' : 'medium'
        );
      } else {
        this.showToast(
          'Não foi possível alterar o estado da captura agora.',
          'warning'
        );
      }
    } finally {
      this.togglingCapture.set(false);
    }
  }

  async onOpenNotificationSettings(): Promise<void> {
    if (!this.isNative()) {
      this.showToast(
        'Disponível apenas no APK Android instalado no celular.',
        'medium'
      );
      return;
    }
    await this.nativeInterceptor.openNotificationSettings();
  }

  async onOpenBatterySettings(): Promise<void> {
    if (!this.isNative()) {
      this.showToast(
        'Disponível apenas no APK Android instalado no celular.',
        'medium'
      );
      return;
    }
    await this.nativeInterceptor.openBatterySettings();
  }

  async onSyncFirebaseSession(): Promise<void> {
    if (this.syncingSession()) return;
    if (!this.isNative()) {
      this.showToast(
        'A sincronização nativa em segundo plano é ativada automaticamente no APK Android.',
        'medium'
      );
      return;
    }

    this.syncingSession.set(true);
    try {
      await this.auth.syncNativeSessionIfNeeded();
      await this.nativeInterceptor.refreshStatus();
      if (this.status().hasAuthSession) {
        this.showToast(
          'Sessão Firebase sincronizada para envio em segundo plano!',
          'success'
        );
      } else {
        this.showToast(
          'Não foi possível sincronizar a sessão agora. Faça login novamente.',
          'warning'
        );
      }
    } finally {
      this.syncingSession.set(false);
    }
  }

  async onReplayDeadLetter(): Promise<void> {
    if (this.replayingQueue() || !this.isNative()) return;
    this.replayingQueue.set(true);
    try {
      const replayed = await this.nativeInterceptor.replayDeadLetter();
      if (replayed > 0) {
        this.showToast(
          `${replayed} ${replayed === 1 ? 'notificação reenviada' : 'notificações reenviadas'} para a fila!`,
          'success'
        );
      } else {
        this.showToast('Nenhuma notificação pendente para reenvio.', 'medium');
      }
    } finally {
      this.replayingQueue.set(false);
    }
  }

  onAppSearchInput(value: string | null | undefined): void {
    this.appSearch.set(value ?? '');
  }

  onClearAppSearch(): void {
    this.appSearch.set('');
  }

  isPackageMonitored(packageName: string): boolean {
    return this.monitoredPackageSet().has(packageName);
  }

  async onToggleAppPackage(
    packageName: string,
    label: string,
    checked: boolean
  ): Promise<void> {
    const current = this.status().monitoredPackages;
    const exists = current.includes(packageName);
    if (checked === exists) return;

    const next = checked
      ? [...current, packageName]
      : current.filter((pkg) => pkg !== packageName);
    await this.saveMonitoredPackages(next, label, checked);
  }

  async onRemoveMonitoredChip(packageName: string, label: string): Promise<void> {
    const next = this.status().monitoredPackages.filter(
      (pkg) => pkg !== packageName
    );
    await this.saveMonitoredPackages(next, label, false);
  }

  onSelectQuickExample(example: QuickSimExample): void {
    this.simApp.set(example.app);
    this.simTitle.set(example.title);
    this.simText.set(example.text);
    this.simResult.set(null);
    this.simDiscardReason.set(null);
  }

  onSimAppChange(value: string | null | undefined): void {
    this.simApp.set(value?.trim() || 'Nubank');
    this.simResult.set(null);
    this.simDiscardReason.set(null);
  }

  onSimTitleInput(value: string | null | undefined): void {
    this.simTitle.set(value ?? '');
  }

  onSimTextInput(value: string | null | undefined): void {
    this.simText.set(value ?? '');
  }

  async onTestParser(): Promise<void> {
    await this.runSimulation(false);
  }

  async onSaveSimulatedTransaction(): Promise<void> {
    await this.runSimulation(true);
  }

  formatCurrency(value: number): string {
    return formatBrl(value);
  }

  formatReasonLabel(reason: ClassificationReason): string {
    switch (reason) {
      case 'memory':
        return 'Regra aprendida';
      case 'keyword':
        return 'Dicionário BR';
      case 'category-name':
        return 'Nome da categoria';
      case 'fallback':
        return 'Categoria padrão';
    }
  }

  formatConfidencePercent(confidence: number): number {
    return Math.round(Math.max(0, Math.min(1, confidence)) * 100);
  }

  private async loadInitialData(): Promise<void> {
    this.loadingApps.set(true);
    try {
      await Promise.all([
        this.nativeInterceptor.refreshStatus(),
        this.nativeInterceptor.getInstalledApps(),
      ]);
    } finally {
      this.loadingApps.set(false);
    }
  }

  private async saveMonitoredPackages(
    packages: string[],
    label: string,
    added: boolean
  ): Promise<void> {
    await this.nativeInterceptor.setMonitoredPackages(packages);
    if (this.isNative()) {
      this.showToast(
        added
          ? `${label} adicionado aos apps monitorados.`
          : `${label} removido dos apps monitorados.`,
        added ? 'success' : 'medium'
      );
    } else {
      this.showToast(
        added
          ? `${label} marcado na prévia (ativo no APK Android).`
          : `${label} removido da prévia.`,
        'medium'
      );
    }
  }

  private async runSimulation(save: boolean): Promise<void> {
    if (this.simBusy()) return;

    const text = this.simText().trim();
    if (!text) {
      this.showToast(
        'Digite ou escolha um exemplo de texto da notificação.',
        'warning'
      );
      return;
    }

    this.simBusy.set(true);
    try {
      const result = await this.finance.simulateNotification({
        app: this.simApp(),
        title: this.simTitle().trim(),
        text,
        save,
      });

      this.simResult.set(result);
      this.simDiscardReason.set(
        result.parsed ? null : this.explainDiscardReason(this.simTitle(), text)
      );

      if (save) {
        if (result.status === 'created') {
          this.showToast(
            result.parsed?.isIgnored
              ? 'Pagamento de fatura registrado como ignorado nos totais.'
              : `Lançamento "${result.parsed?.title}" salvo com sucesso!`,
            'success'
          );
        } else if (result.status === 'deduplicated') {
          this.showToast(
            'Anti-duplicidade 90s: lançamento idêntico já existe recentemente.',
            'warning'
          );
        } else {
          this.showToast(
            'Notificação descartada pelo filtro anti-ruído — nada foi salvo.',
            'medium'
          );
        }
      }
    } finally {
      this.simBusy.set(false);
    }
  }

  private explainDiscardReason(title: string, text: string): string {
    const hasAmount = /(?:R\$|BRL)\s*([\d.]+,\d{2}|\d+(?:\.\d{2})?)/i.test(text);
    if (!hasAmount) {
      return 'Nenhum valor monetário em R$ encontrado no corpo da notificação.';
    }

    const normalized = normalizeNotificationText(`${title} ${text}`);

    if (
      /(?:negad[ao]|recusad[ao]|nao autorizad|nao aprovad|bloquead[ao]|saldo insuficiente|limite insuficiente|codigo de seguranca|codigo de verificacao|\botp\b|tentativa de )/.test(
        normalized
      )
    ) {
      return 'Transação negada, cartão bloqueado ou alerta de segurança/OTP (não movimentou saldo).';
    }

    if (
      /(?:agendad[ao]|fatura fech|fatura vence|vencimento|vence hoje|vence amanha|limite disponivel|aumento de limite|novo limite|emprestimo|fgts|saldo atual|saldo disponivel|rendeu|lembrete)/.test(
        normalized
      )
    ) {
      return 'Aviso informativo, lembrete de vencimento, limite ou agendamento futuro (ainda não concluído).';
    }

    if (
      /(?:desconto|cupom|oferta|promocao|promocional|ganhe|aproveite|economize|cashback|shopping|tempo limitado|por apenas|a partir de|\boff\b|frete gratis)/.test(
        normalized
      )
    ) {
      return 'Filtro Anti-Promoções: identificada como oferta, cupom, propaganda ou marketing bancário.';
    }

    return 'Sem confirmação explícita de movimentação financeira concluída (gate anti-ruído).';
  }

  private showToast(msg: string, color: string): void {
    this.toastMessage.set(msg);
    this.toastColor.set(color);
    this.toastOpen.set(true);
  }
}
