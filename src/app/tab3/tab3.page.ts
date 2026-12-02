import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  IonBadge,
  IonButton,
  IonButtons,
  IonCol,
  IonContent,
  IonGrid,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonRow,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToast,
  IonToggle,
  IonToolbar,
  ModalController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  addOutline,
  airplaneOutline,
  bagHandleOutline,
  bookOutline,
  cafeOutline,
  carSportOutline,
  cartOutline,
  cashOutline,
  checkmarkCircleOutline,
  chevronForwardOutline,
  cloudUploadOutline,
  downloadOutline,
  fastFoodOutline,
  fitnessOutline,
  gameControllerOutline,
  giftOutline,
  homeOutline,
  logOutOutline,
  medkitOutline,
  moonOutline,
  notificationsOutline,
  pawOutline,
  personOutline,
  phonePortraitOutline,
  pizzaOutline,
  pricetagOutline,
  saveOutline,
  schoolOutline,
  shieldCheckmarkOutline,
  shirtOutline,
  sparklesOutline,
  trashOutline,
  trendingUpOutline,
  tvOutline,
  walletOutline,
  warningOutline,
  wifiOutline,
} from 'ionicons/icons';
import {
  DeleteConfirmModalComponent,
  LearnedRulesSheetComponent,
  StatementImportSheetComponent,
  StatementImportSheetResult,
} from '../components';
import { formatBrl, formatBrlInput, parseBrlInputOrNull } from '../lib';
import { Category, TransactionType } from '../models/finance.models';
import { AuthService } from '../services/auth.service';
import { FinanceService } from '../services/finance.service';
import { NativeInterceptorService } from '../services/native-interceptor.service';

export type SettingsSubTab = 'capture' | 'categories' | 'profile';

interface ColorOption {
  hex: string;
  label: string;
}

interface IconOption {
  name: string;
  label: string;
}

const AVAILABLE_COLORS: readonly ColorOption[] = [
  { hex: '#ef4444', label: 'Vermelho' },
  { hex: '#f59e0b', label: 'Âmbar' },
  { hex: '#10b981', label: 'Esmeralda claro' },
  { hex: '#059669', label: 'Esmeralda' },
  { hex: '#3b82f6', label: 'Azul' },
  { hex: '#6366f1', label: 'Índigo' },
  { hex: '#8b5cf6', label: 'Violeta' },
  { hex: '#ec4899', label: 'Rosa' },
  { hex: '#14b8a6', label: 'Turquesa' },
  { hex: '#64748b', label: 'Ardósia' },
];

const AVAILABLE_ICONS: readonly IconOption[] = [
  { name: 'fast-food-outline', label: 'Comida' },
  { name: 'cafe-outline', label: 'Café' },
  { name: 'pizza-outline', label: 'Pizza' },
  { name: 'cart-outline', label: 'Mercado' },
  { name: 'car-sport-outline', label: 'Transporte' },
  { name: 'airplane-outline', label: 'Viagem' },
  { name: 'home-outline', label: 'Moradia' },
  { name: 'medkit-outline', label: 'Saúde' },
  { name: 'fitness-outline', label: 'Academia' },
  { name: 'game-controller-outline', label: 'Jogos' },
  { name: 'tv-outline', label: 'Assinaturas' },
  { name: 'school-outline', label: 'Educação' },
  { name: 'shirt-outline', label: 'Roupas' },
  { name: 'paw-outline', label: 'Pet' },
  { name: 'gift-outline', label: 'Presentes' },
  { name: 'cash-outline', label: 'Salário' },
  { name: 'trending-up-outline', label: 'Investimentos' },
  { name: 'pricetag-outline', label: 'Geral' },
];

function computeDynamicInitials(name: string, email: string): string {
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

  const prefix = email.split('@')[0]?.replace(/[^a-zA-Z0-9]/g, '') ?? '';
  if (prefix.length >= 2) {
    return prefix.slice(0, 2).toUpperCase();
  }
  return 'BG';
}

@Component({
  selector: 'app-tab3',
  templateUrl: 'tab3.page.html',
  styleUrls: ['tab3.page.scss'],
  imports: [
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonGrid,
    IonRow,
    IonCol,
    IonItem,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonToggle,
    IonBadge,
    IonToast,
  ],
})
export class Tab3Page implements OnInit {
  public readonly finance = inject(FinanceService);
  public readonly auth = inject(AuthService);
  public readonly nativeInterceptor = inject(NativeInterceptorService);
  private readonly modalCtrl = inject(ModalController);
  private readonly router = inject(Router);

  readonly activeTab = signal<SettingsSubTab>('capture');

  readonly availableColors = AVAILABLE_COLORS;
  readonly availableIcons = AVAILABLE_ICONS;

  // Quick manual rule form (Sub-tab 1)
  readonly newRuleKeyword = signal<string>('');
  readonly newRuleCategoryId = signal<string>('');

  // New Category Form (Sub-tab 2)
  readonly newCatName = signal<string>('');
  readonly newCatBudget = signal<string>('');
  readonly newCatType = signal<TransactionType | 'both'>('expense');
  readonly newCatColor = signal<string>('#10b981');
  readonly newCatIcon = signal<string>('pricetag-outline');

  // Editable Profile Form (Sub-tab 3)
  readonly editName = signal<string>(this.finance.profile().name);
  readonly editMonthlyGoal = signal<string>(
    formatBrlInput(this.finance.profile().monthlyGoal)
  );
  readonly exportingCsv = signal<boolean>(false);
  readonly loggingOut = signal<boolean>(false);

  // Toast feedback
  readonly toastOpen = signal<boolean>(false);
  readonly toastMessage = signal<string>('');
  readonly toastColor = signal<string>('success');

  readonly displayEmail = computed<string>(
    () => this.auth.userEmail() || this.finance.profile().email || ''
  );

  readonly avatarInitials = computed<string>(() =>
    computeDynamicInitials(this.finance.profile().name, this.displayEmail())
  );

  readonly pendingPermissionsCount = computed<number>(() => {
    if (!this.nativeInterceptor.isNativeAndroid()) return 0;
    const st = this.nativeInterceptor.status();
    let pending = 0;
    if (!st.notificationAccessGranted) pending += 1;
    if (!st.batteryOptimizationIgnored) pending += 1;
    if (!st.hasAuthSession) pending += 1;
    return pending;
  });

  readonly topRulesPreview = computed(() =>
    this.finance.classificationRules().slice(0, 4)
  );

  readonly budgetedCategoriesCount = computed(
    () =>
      this.finance
        .categories()
        .filter((cat) => typeof cat.monthlyBudget === 'number' && cat.monthlyBudget > 0)
        .length
  );

  readonly resolvedRuleCategoryId = computed<string>(() => {
    const selected = this.newRuleCategoryId();
    const cats = this.finance.categories();
    if (selected && cats.some((c) => c.id === selected)) {
      return selected;
    }
    return cats[0]?.id ?? '';
  });

  constructor() {
    addIcons({
      'add-circle-outline': addCircleOutline,
      'add-outline': addOutline,
      'airplane-outline': airplaneOutline,
      'bag-handle-outline': bagHandleOutline,
      'book-outline': bookOutline,
      'cafe-outline': cafeOutline,
      'car-sport-outline': carSportOutline,
      'cart-outline': cartOutline,
      'cash-outline': cashOutline,
      'checkmark-circle-outline': checkmarkCircleOutline,
      'chevron-forward-outline': chevronForwardOutline,
      'cloud-upload-outline': cloudUploadOutline,
      'download-outline': downloadOutline,
      'fast-food-outline': fastFoodOutline,
      'fitness-outline': fitnessOutline,
      'game-controller-outline': gameControllerOutline,
      'gift-outline': giftOutline,
      'home-outline': homeOutline,
      'log-out-outline': logOutOutline,
      'medkit-outline': medkitOutline,
      'moon-outline': moonOutline,
      'notifications-outline': notificationsOutline,
      'paw-outline': pawOutline,
      'person-outline': personOutline,
      'phone-portrait-outline': phonePortraitOutline,
      'pizza-outline': pizzaOutline,
      'pricetag-outline': pricetagOutline,
      'save-outline': saveOutline,
      'school-outline': schoolOutline,
      'shield-checkmark-outline': shieldCheckmarkOutline,
      'shirt-outline': shirtOutline,
      'sparkles-outline': sparklesOutline,
      'trash-outline': trashOutline,
      'trending-up-outline': trendingUpOutline,
      'tv-outline': tvOutline,
      'wallet-outline': walletOutline,
      'warning-outline': warningOutline,
      'wifi-outline': wifiOutline,
    });

    effect(() => {
      const prof = this.finance.profile();
      this.editName.set(prof.name);
      this.editMonthlyGoal.set(formatBrlInput(prof.monthlyGoal));
    });
  }

  ngOnInit(): void {
    void this.nativeInterceptor.refreshStatus();
  }

  ionViewWillEnter(): void {
    void this.nativeInterceptor.refreshStatus();
  }

  onSubTabChange(value: string | number | undefined): void {
    if (value === 'capture' || value === 'categories' || value === 'profile') {
      this.activeTab.set(value);
      if (value === 'profile') {
        this.syncProfileForm();
      }
    }
  }

  onToggleAutoSuggest(checked: boolean): void {
    if (checked === this.finance.profile().autoSuggestCategory) return;
    this.finance.updateProfile({ autoSuggestCategory: checked });
  }

  onAddQuickRule(): void {
    const keyword = this.newRuleKeyword().trim();
    const categoryId = this.resolvedRuleCategoryId();

    if (keyword.length < 2) {
      this.showToast(
        'Digite ao menos 2 caracteres para o termo ou estabelecimento.',
        'warning'
      );
      return;
    }

    if (!categoryId) {
      this.showToast('Selecione uma categoria para a regra.', 'warning');
      return;
    }

    const created = this.finance.addManualRule(keyword, categoryId);
    if (!created) {
      this.showToast('Não foi possível salvar a regra. Verifique o termo digitado.', 'warning');
      return;
    }

    const catName = this.finance.getCategoryById(categoryId).name;
    this.newRuleKeyword.set('');
    this.showToast(
      `Regra "${created.keyword}" → ${catName} salva com sucesso!`,
      'success'
    );
  }

  async onOpenLearnedRulesSheet(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: LearnedRulesSheetComponent,
      componentProps: {
        rules: this.finance.classificationRules(),
        categories: this.finance.categories(),
        onAddRule: (keyword: string, categoryId: string) => {
          this.finance.addManualRule(keyword, categoryId);
        },
        onDeleteRule: (ruleId: string) => {
          this.finance.removeRule(ruleId);
        },
      },
      breakpoints: [0, 0.88, 1],
      initialBreakpoint: 0.88,
    });

    await modal.present();
    await modal.onWillDismiss();
  }

  onAddCategory(): void {
    const name = this.newCatName().trim();
    if (!name) {
      this.showToast('Informe um nome para a nova categoria.', 'warning');
      return;
    }

    const rawBudget = this.newCatBudget().trim();
    let monthlyBudget: number | null = null;
    if (rawBudget) {
      const parsed = parseBrlInputOrNull(rawBudget);
      if (parsed === null) {
        this.showToast(
          'Teto mensal inválido. Informe um valor como 600 ou 600,00.',
          'warning'
        );
        return;
      }
      monthlyBudget = parsed;
    }

    this.finance.addCategory({
      name,
      type: this.newCatType(),
      color: this.newCatColor(),
      icon: this.newCatIcon(),
      monthlyBudget,
    });

    this.newCatName.set('');
    this.newCatBudget.set('');
    this.showToast(
      monthlyBudget
        ? `Categoria "${name}" criada com teto de ${formatBrl(monthlyBudget)}!`
        : `Categoria "${name}" adicionada!`,
      'success'
    );
  }

  onCommitCategoryBudget(
    cat: Category,
    rawValue: string,
    inputEl?: HTMLInputElement
  ): void {
    const trimmed = rawValue.trim();
    const currentBudget =
      typeof cat.monthlyBudget === 'number' && cat.monthlyBudget > 0
        ? cat.monthlyBudget
        : null;

    if (!trimmed) {
      if (currentBudget !== null) {
        this.finance.updateCategory(cat.id, { monthlyBudget: null });
        this.showToast(`Teto mensal de "${cat.name}" removido.`, 'medium');
      }
      return;
    }

    const parsed = parseBrlInputOrNull(trimmed);
    if (parsed === null) {
      if (inputEl) {
        inputEl.value = this.formatBudgetValue(currentBudget);
      }
      this.showToast(
        'Valor de teto inválido. Use formato como 800 ou 800,00.',
        'warning'
      );
      return;
    }

    if (inputEl) {
      inputEl.value = this.formatBudgetValue(parsed);
    }

    if (currentBudget === parsed) {
      return;
    }

    this.finance.updateCategory(cat.id, { monthlyBudget: parsed });
    this.showToast(
      `Teto mensal de "${cat.name}" salvo: ${formatBrl(parsed)}.`,
      'success'
    );
  }

  onBudgetEnter(
    cat: Category,
    inputEl: HTMLInputElement,
    event: Event
  ): void {
    event.preventDefault();
    this.onCommitCategoryBudget(cat, inputEl.value, inputEl);
    inputEl.blur();
  }

  async onRequestRemoveCategory(cat: Category): Promise<void> {
    if (this.finance.categories().length <= 2) {
      this.showToast(
        'Mantenha pelo menos 2 categorias ativas no sistema.',
        'warning'
      );
      return;
    }

    const linkedTxCount = this.finance
      .transactions()
      .filter(
        (tx) => tx.categoryId === cat.id || tx.suggestedCategoryId === cat.id
      ).length;

    const warningText =
      linkedTxCount > 0
        ? `${linkedTxCount} ${linkedTxCount === 1 ? 'lançamento será migrado' : 'lançamentos serão migrados'} automaticamente para uma categoria compatível (como Outros) e regras vinculadas serão removidas.`
        : 'Esta categoria será removida permanentemente da sua lista.';

    const modal = await this.modalCtrl.create({
      component: DeleteConfirmModalComponent,
      componentProps: {
        title: 'Excluir categoria?',
        itemLabel: cat.name,
        itemDetail: this.formatCategoryType(cat.type),
        warningText,
        confirmLabel: 'Excluir categoria',
      },
      breakpoints: [0, 0.45],
      initialBreakpoint: 0.45,
    });

    await modal.present();
    const { data, role } = await modal.onWillDismiss<boolean>();
    if (role === 'confirm' && data === true) {
      const removed = this.finance.removeCategory(cat.id);
      if (removed) {
        this.showToast(
          `Categoria "${cat.name}" removida com migração segura.`,
          'medium'
        );
      } else {
        this.showToast(
          'Mantenha pelo menos 2 categorias ativas no sistema.',
          'warning'
        );
      }
    }
  }

  onSaveProfile(): void {
    const name = this.editName().trim();
    if (!name) {
      this.showToast('O nome não pode ficar vazio.', 'warning');
      return;
    }

    const parsedGoal = parseBrlInputOrNull(this.editMonthlyGoal());
    if (parsedGoal === null) {
      this.showToast(
        'Informe uma meta de gastos mensal válida (ex: 3500,00).',
        'warning'
      );
      return;
    }

    this.finance.updateProfile({
      name,
      monthlyGoal: parsedGoal,
    });
    this.editMonthlyGoal.set(formatBrlInput(parsedGoal));
    this.showToast('Perfil e meta mensal atualizados com sucesso!', 'success');
  }

  onToggleDarkMode(checked: boolean): void {
    if (checked === this.finance.profile().darkMode) return;
    this.finance.toggleTheme();
  }

  onToggleNotifications(checked: boolean): void {
    if (checked === this.finance.profile().notificationsEnabled) return;
    this.finance.updateProfile({ notificationsEnabled: checked });
  }

  async onTestNotification(): Promise<void> {
    const granted = await this.finance.requestNotificationPermission();
    if (granted) {
      this.finance.sendNotification(
        'BGD Cash • Alerta de Teste',
        'Notificações ativas! Você será avisado sobre novos lançamentos e contas agendadas.'
      );
      this.showToast('Notificação Web disparada com sucesso!', 'success');
    } else {
      this.showToast(
        'Permissão de notificações não concedida no navegador.',
        'warning'
      );
    }
  }

  async onOpenStatementImport(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: StatementImportSheetComponent,
      componentProps: {
        existingTransactions: this.finance.transactions(),
        categories: this.finance.categories(),
        rules: this.finance.classificationRules(),
        autoClassify: this.finance.profile().autoSuggestCategory,
        privacyMode: this.finance.privacyMode(),
      },
      breakpoints: [0, 0.9, 1],
      initialBreakpoint: 0.9,
    });

    await modal.present();
    const { data, role } = await modal.onWillDismiss<StatementImportSheetResult>();
    if (role === 'confirm' && data) {
      const result = await this.finance.applyStatementImport(
        data.preview,
        data.selectedExternalIds
      );
      if (result.created > 0 && result.reconciled > 0) {
        this.showToast(
          `Extrato importado: ${result.created} novos e ${result.reconciled} conciliados!`,
          'success'
        );
      } else if (result.created > 0) {
        this.showToast(
          `${result.created} ${result.created === 1 ? 'lançamento importado' : 'lançamentos importados'} do extrato!`,
          'success'
        );
      } else if (result.reconciled > 0) {
        this.showToast(
          `${result.reconciled} ${result.reconciled === 1 ? 'lançamento conciliado' : 'lançamentos conciliados'} com o extrato!`,
          'primary'
        );
      } else {
        this.showToast('Nenhuma alteração pendente no extrato selecionado.', 'medium');
      }
    }
  }

  async onExportCsv(): Promise<void> {
    if (this.exportingCsv()) return;
    this.exportingCsv.set(true);
    try {
      const channel = await this.finance.exportTransactionsCsv();
      if (channel === 'native') {
        this.showToast(
          'Histórico exportado via Share nativo do Android!',
          'success'
        );
      } else if (channel === 'share') {
        this.showToast(
          'Histórico compartilhado via Web Share!',
          'success'
        );
      } else {
        this.showToast(
          'Arquivo CSV gerado e iniciado para Download!',
          'success'
        );
      }
    } finally {
      this.exportingCsv.set(false);
    }
  }

  async onLogout(): Promise<void> {
    if (this.loggingOut()) return;
    this.loggingOut.set(true);
    try {
      await this.auth.logout();
      await this.router.navigateByUrl('/login', { replaceUrl: true });
    } finally {
      this.loggingOut.set(false);
    }
  }

  formatCategoryType(type: TransactionType | 'both'): string {
    if (type === 'income') return 'Receita';
    if (type === 'expense') return 'Despesa';
    return 'Ambos';
  }

  formatBudgetValue(budget: number | null | undefined): string {
    if (typeof budget !== 'number' || !Number.isFinite(budget) || budget <= 0) {
      return '';
    }
    return formatBrlInput(budget);
  }

  formatCurrency(value: number): string {
    return formatBrl(value);
  }

  getCategoryName(categoryId: string): string {
    return this.finance.getCategoryById(categoryId).name;
  }

  private syncProfileForm(): void {
    const prof = this.finance.profile();
    this.editName.set(prof.name);
    this.editMonthlyGoal.set(formatBrlInput(prof.monthlyGoal));
  }

  private showToast(message: string, color: string): void {
    this.toastMessage.set(message);
    this.toastColor.set(color);
    this.toastOpen.set(true);
  }
}
