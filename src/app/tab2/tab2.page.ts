import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonLabel,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonTextarea,
  IonTitle,
  IonToast,
  IonToggle,
  IonToolbar,
  ModalController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  arrowDownCircleOutline,
  arrowUpCircleOutline,
  bagHandleOutline,
  banOutline,
  calendarOutline,
  carSportOutline,
  cartOutline,
  cashOutline,
  checkmarkCircleOutline,
  checkmarkDoneOutline,
  checkmarkOutline,
  closeCircleOutline,
  closeOutline,
  cloudUploadOutline,
  eyeOffOutline,
  eyeOutline,
  fastFoodOutline,
  funnelOutline,
  gameControllerOutline,
  homeOutline,
  informationCircleOutline,
  medkitOutline,
  notificationsOutline,
  pricetagOutline,
  repeatOutline,
  saveOutline,
  searchOutline,
  sparklesOutline,
  timeOutline,
  trashOutline,
  trendingUpOutline,
  tvOutline,
  walletOutline,
} from 'ionicons/icons';
import {
  DeleteConfirmModalComponent,
  StatementImportSheetComponent,
  StatementImportSheetResult,
  TransactionDetailSheetComponent,
  TransactionDetailSheetResult,
} from '../components';
import {
  ClassificationResult,
  formatBrl,
  formatRelativeDayHeader,
  parseBrlInputOrNull,
  roundCurrency,
  toSaoPauloDateString,
} from '../lib';
import {
  BANK_APP_PRESETS,
  Category,
  Transaction,
  TransactionTiming,
  TransactionType,
} from '../models/finance.models';
import { FinanceService } from '../services/finance.service';

export type Tab2Segment = 'past' | 'upcoming' | 'add';
export type Tab2FilterMode =
  | 'all'
  | 'pending'
  | 'expense'
  | 'income'
  | 'notification'
  | 'ignored';

export interface TransactionDayGroup {
  date: string;
  label: string;
  transactions: Transaction[];
  netTotal: number;
  hasActiveAmounts: boolean;
}

const VALID_SEGMENTS = new Set<Tab2Segment>(['past', 'upcoming', 'add']);
const VALID_FILTER_MODES = new Set<Tab2FilterMode>([
  'all',
  'pending',
  'expense',
  'income',
  'notification',
  'ignored',
]);

const DEFAULT_FORM_SOURCES: readonly string[] = [
  'Manual',
  'Nubank',
  'iFood Benefícios',
  'Itaú',
  'Inter',
  'Bradesco',
  'Santander',
  'C6 Bank',
  'Banco do Brasil',
  'Caixa',
  'Mercado Pago',
  'PicPay',
  'BTG Pactual',
];

function normalizeSearchText(value: string | undefined | null): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

@Component({
  selector: 'app-tab2',
  templateUrl: 'tab2.page.html',
  styleUrls: ['tab2.page.scss'],
  imports: [
    FormsModule,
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
    IonBadge,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonTextarea,
    IonToggle,
    IonToast,
  ],
})
export class Tab2Page {
  public readonly finance = inject(FinanceService);
  private readonly route = inject(ActivatedRoute);
  private readonly modalCtrl = inject(ModalController);

  // Navigation & filter state
  readonly activeSegment = signal<Tab2Segment>('past');
  readonly filterMode = signal<Tab2FilterMode>('all');
  readonly categoryFilter = signal<string | null>(null);
  readonly searchQuery = signal<string>('');

  // Form state for "+ Lançar"
  readonly formType = signal<TransactionType>('expense');
  readonly formTiming = signal<TransactionTiming>('past');
  readonly formTitle = signal<string>('');
  readonly formAmount = signal<string>('');
  readonly formCategoryId = signal<string>('cat-food');
  readonly formDate = signal<string>(toSaoPauloDateString());
  readonly formSourceApp = signal<string>('Manual');
  readonly formNotes = signal<string>('');
  readonly formIsRecurring = signal<boolean>(false);
  readonly categoryManuallyChosen = signal<boolean>(false);

  // Toast feedback (positioned at top to avoid covering bottom tabs)
  readonly toastOpen = signal<boolean>(false);
  readonly toastMessage = signal<string>('');
  readonly toastColor = signal<string>('success');

  readonly pastPendingCount = computed<number>(
    () =>
      this.finance
        .pastTransactions()
        .filter((tx) => Boolean(tx.needsReview) && !tx.isIgnored).length
  );

  readonly upcomingPendingCount = computed<number>(
    () =>
      this.finance
        .upcomingTransactions()
        .filter((tx) => Boolean(tx.needsReview) && !tx.isIgnored).length
  );

  readonly activeCategoryFilter = computed<Category | null>(() => {
    const id = this.categoryFilter();
    if (!id) return null;
    const found = this.finance.categories().find((c) => c.id === id);
    if (found) return found;
    return {
      id,
      name: 'Categoria',
      icon: 'pricetag-outline',
      color: '#64748b',
      type: 'both',
    };
  });

  readonly hasActiveFilters = computed<boolean>(
    () =>
      this.filterMode() !== 'all' ||
      this.finance.sourceFilter() !== 'all' ||
      this.categoryFilter() !== null ||
      this.searchQuery().trim().length > 0
  );

  readonly filteredPastTransactions = computed<Transaction[]>(() => {
    const list = this.finance.pastTransactions();
    const mode = this.filterMode();
    const sourceFilter = this.finance.sourceFilter();
    const normalizedSourceFilter = sourceFilter.trim().toLowerCase();
    const catId = this.categoryFilter();
    const query = normalizeSearchText(this.searchQuery());

    return list.filter((tx) => {
      // Quick filter chip
      if (mode === 'pending' && (!tx.needsReview || tx.isIgnored)) {
        return false;
      }
      if (mode === 'expense' && (tx.isIgnored || (tx.type !== 'expense' && !tx.isRefund))) {
        return false;
      }
      if (mode === 'income' && (tx.isIgnored || tx.type !== 'income' || tx.isRefund)) {
        return false;
      }
      if (mode === 'notification' && tx.source !== 'notification') {
        return false;
      }
      if (mode === 'ignored' && !tx.isIgnored) {
        return false;
      }

      // Source filter chip
      if (sourceFilter !== 'all') {
        const label = this.finance.resolveTransactionSourceLabel(tx).toLowerCase();
        if (label !== normalizedSourceFilter) {
          return false;
        }
      }

      // Category deep-link filter
      if (catId && tx.categoryId !== catId) {
        return false;
      }

      // Instant search across title, category name, sourceApp and notes
      if (query) {
        const catName = this.finance.getCategoryById(tx.categoryId).name;
        const sourceLabel = this.finance.resolveTransactionSourceLabel(tx);
        const haystack = [tx.title, catName, tx.sourceApp, sourceLabel, tx.notes]
          .map((field) => normalizeSearchText(field))
          .join(' ');
        if (!haystack.includes(query)) {
          return false;
        }
      }

      return true;
    });
  });

  readonly groupedPastTransactions = computed<TransactionDayGroup[]>(() => {
    const txs = this.filteredPastTransactions();
    const groupsMap = new Map<string, Transaction[]>();

    for (const tx of txs) {
      const dateKey = tx.date || 'sem-data';
      const bucket = groupsMap.get(dateKey);
      if (bucket) {
        bucket.push(tx);
      } else {
        groupsMap.set(dateKey, [tx]);
      }
    }

    const todayStr = toSaoPauloDateString();
    const groups: TransactionDayGroup[] = [];

    for (const [date, items] of groupsMap.entries()) {
      let net = 0;
      let hasActiveAmounts = false;

      for (const tx of items) {
        if (tx.isIgnored) continue;
        hasActiveAmounts = true;
        if (tx.type === 'income') {
          net += tx.amount;
        } else {
          net -= tx.amount;
        }
      }

      groups.push({
        date,
        label: formatRelativeDayHeader(date, todayStr),
        transactions: items,
        netTotal: roundCurrency(net),
        hasActiveAmounts,
      });
    }

    return groups;
  });

  readonly availableCategoriesForForm = computed<Category[]>(() => {
    const type = this.formType();
    return this.finance
      .categories()
      .filter((cat) => cat.type === 'both' || cat.type === type);
  });

  readonly formSourceOptions = computed<string[]>(() => {
    const seen = new Set<string>();
    const options: string[] = [];

    for (const src of [...DEFAULT_FORM_SOURCES, ...this.finance.availableSources()]) {
      const trimmed = src.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        options.push(trimmed);
      }
    }

    return options;
  });

  readonly livePrediction = computed<ClassificationResult | null>(() => {
    const title = this.formTitle().trim();
    if (title.length < 2) return null;

    const prediction = this.finance.predictCategory(title, this.formType());
    if (!prediction.categoryId || prediction.reason === 'fallback') {
      return null;
    }

    const isCompatible = this.availableCategoriesForForm().some(
      (cat) => cat.id === prediction.categoryId
    );
    return isCompatible ? prediction : null;
  });

  constructor() {
    addIcons({
      'add-circle-outline': addCircleOutline,
      'arrow-down-circle-outline': arrowDownCircleOutline,
      'arrow-up-circle-outline': arrowUpCircleOutline,
      'bag-handle-outline': bagHandleOutline,
      'ban-outline': banOutline,
      'calendar-outline': calendarOutline,
      'car-sport-outline': carSportOutline,
      'cart-outline': cartOutline,
      'cash-outline': cashOutline,
      'checkmark-circle-outline': checkmarkCircleOutline,
      'checkmark-done-outline': checkmarkDoneOutline,
      'checkmark-outline': checkmarkOutline,
      'close-circle-outline': closeCircleOutline,
      'close-outline': closeOutline,
      'cloud-upload-outline': cloudUploadOutline,
      'eye-off-outline': eyeOffOutline,
      'eye-outline': eyeOutline,
      'fast-food-outline': fastFoodOutline,
      'funnel-outline': funnelOutline,
      'game-controller-outline': gameControllerOutline,
      'home-outline': homeOutline,
      'information-circle-outline': informationCircleOutline,
      'medkit-outline': medkitOutline,
      'notifications-outline': notificationsOutline,
      'pricetag-outline': pricetagOutline,
      'repeat-outline': repeatOutline,
      'save-outline': saveOutline,
      'search-outline': searchOutline,
      'sparkles-outline': sparklesOutline,
      'time-outline': timeOutline,
      'trash-outline': trashOutline,
      'trending-up-outline': trendingUpOutline,
      'tv-outline': tvOutline,
      'wallet-outline': walletOutline,
    });

    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const view = params.get('view') as Tab2Segment | null;
      if (view && VALID_SEGMENTS.has(view)) {
        this.activeSegment.set(view);
      } else if (params.has('filter') || params.has('category') || params.has('q')) {
        this.activeSegment.set('past');
      }

      const rawFilter = params.get('filter');
      if (rawFilter === 'review') {
        this.filterMode.set('pending');
      } else if (rawFilter && VALID_FILTER_MODES.has(rawFilter as Tab2FilterMode)) {
        this.filterMode.set(rawFilter as Tab2FilterMode);
      } else {
        this.filterMode.set('all');
      }

      const category = params.get('category')?.trim() || null;
      this.categoryFilter.set(category);

      const q = params.get('q') ?? '';
      this.searchQuery.set(q);
    });
  }

  onSegmentChange(value: string | number | undefined): void {
    if (typeof value === 'string' && VALID_SEGMENTS.has(value as Tab2Segment)) {
      this.activeSegment.set(value as Tab2Segment);
    }
  }

  onSearchInput(value: string | null | undefined): void {
    this.searchQuery.set(value ?? '');
  }

  clearSearch(): void {
    this.searchQuery.set('');
  }

  setFilterMode(mode: Tab2FilterMode): void {
    this.filterMode.set(mode);
  }

  setSourceFilter(source: string): void {
    this.finance.sourceFilter.set(source);
  }

  clearCategoryFilter(): void {
    this.categoryFilter.set(null);
  }

  clearFilters(): void {
    this.filterMode.set('all');
    this.finance.sourceFilter.set('all');
    this.categoryFilter.set(null);
    this.searchQuery.set('');
  }

  formatAmount(value: number): string {
    return formatBrl(value);
  }

  formatTxAmount(tx: Transaction): string {
    const sign = tx.type === 'income' ? '+' : '-';
    return `${sign} ${formatBrl(tx.amount)}`;
  }

  formatDaySubtotal(group: TransactionDayGroup): string {
    if (!group.hasActiveAmounts || group.netTotal === 0) {
      return formatBrl(0);
    }
    const sign = group.netTotal > 0 ? '+' : '-';
    return `${sign} ${formatBrl(Math.abs(group.netTotal))}`;
  }

  formatShortDate(dateStr: string): string {
    const match = dateStr?.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return dateStr;
    return `${match[3]}/${match[2]}`;
  }

  getSourceColor(sourceLabel: string, bankId?: string): string {
    const bank = this.finance.getBankById(bankId);
    if (bank?.color) return bank.color;

    const normalized = sourceLabel.trim().toLowerCase();
    if (!normalized || normalized === 'manual') {
      return '#64748b';
    }

    const preset = BANK_APP_PRESETS.find((item) => {
      const presetLabel = item.label.toLowerCase();
      return normalized.includes(presetLabel) || presetLabel.includes(normalized);
    });
    return preset?.color ?? '#059669';
  }

  async openStatementImport(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: StatementImportSheetComponent,
      componentProps: {
        existingTransactions: this.finance.transactions(),
        categories: this.finance.categories(),
        rules: this.finance.classificationRules(),
        autoClassify: this.finance.profile().autoSuggestCategory,
        privacyMode: this.finance.privacyMode(),
      },
      initialBreakpoint: 0.92,
      breakpoints: [0, 0.92, 1],
    });
    await modal.present();

    const { data, role } = await modal.onDidDismiss<StatementImportSheetResult>();
    if (!data || role === 'cancel' || role === 'backdrop') return;
    if (!data.preview || !Array.isArray(data.selectedExternalIds)) return;

    const result = await this.finance.applyStatementImport(
      data.preview,
      data.selectedExternalIds
    );
    if (result.created === 0 && result.reconciled === 0) {
      this.showToast('Nenhum lançamento novo para importar.', 'medium');
      return;
    }

    const parts: string[] = [];
    if (result.created > 0) {
      parts.push(
        `${result.created} ${result.created === 1 ? 'criado' : 'criados'}`
      );
    }
    if (result.reconciled > 0) {
      parts.push(
        `${result.reconciled} ${result.reconciled === 1 ? 'conciliado' : 'conciliados'}`
      );
    }
    this.showToast(`Extrato importado: ${parts.join(' e ')}!`, 'success');
  }

  async openTransactionDetail(tx: Transaction): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: TransactionDetailSheetComponent,
      componentProps: {
        transaction: tx,
        categories: this.finance.categories(),
        privacyMode: this.finance.privacyMode(),
      },
      initialBreakpoint: 0.9,
      breakpoints: [0, 0.9, 1],
    });
    await modal.present();

    const { data } = await modal.onDidDismiss<TransactionDetailSheetResult>();
    if (!data) return;

    if (data.action === 'save') {
      this.finance.updateTransaction(tx.id, data.patch, {
        rememberRule: data.rememberRule,
      });

      if (
        data.rememberRule &&
        tx.needsReview &&
        data.patch.categoryId === tx.categoryId &&
        !data.patch.isIgnored &&
        this.finance.profile().autoSuggestCategory
      ) {
        this.finance.learnMerchantRule(
          data.patch.title ?? tx.title,
          data.patch.categoryId ?? tx.categoryId
        );
      }

      this.showToast('Lançamento atualizado com sucesso!', 'success');
    } else if (data.action === 'realize') {
      this.onRealizeTransaction(tx.id);
    } else if (data.action === 'delete') {
      await this.openDeleteModal(tx);
    }
  }

  async openDeleteModal(tx: Transaction): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: DeleteConfirmModalComponent,
      componentProps: {
        title: 'Excluir lançamento?',
        itemLabel: tx.title,
        itemDetail: this.formatTxAmount(tx),
        warningText:
          'Tem certeza que deseja excluir este lançamento? Esta ação não poderá ser desfeita.',
        confirmLabel: 'Sim, excluir',
        privacyMode: this.finance.privacyMode(),
      },
      initialBreakpoint: 0.52,
      breakpoints: [0, 0.52],
    });
    await modal.present();

    const { data, role } = await modal.onDidDismiss<boolean>();
    if (role === 'confirm' || data === true) {
      this.finance.deleteTransaction(tx.id);
      this.showToast(`Lançamento "${tx.title}" excluído.`, 'danger');
    }
  }

  onConfirmSuggestion(tx: Transaction): void {
    this.finance.confirmTransactionCategory(tx.id);
    const cat = this.finance.getCategoryById(tx.categoryId);
    this.showToast(`Categoria "${cat.name}" confirmada!`, 'success');
  }

  onRealizeTransaction(transactionId: string): void {
    this.finance.realizeUpcomingTransaction(transactionId);
    this.showToast('Lançamento efetivado no Extrato!', 'success');
  }

  openAddUpcoming(): void {
    this.formTiming.set('upcoming');
    this.activeSegment.set('add');
  }

  onFormTypeChange(type: TransactionType): void {
    if (this.formType() === type) return;
    this.formType.set(type);
    this.categoryManuallyChosen.set(false);

    const prediction = this.livePrediction();
    if (prediction && this.finance.profile().autoSuggestCategory) {
      this.formCategoryId.set(prediction.categoryId);
      return;
    }

    const matching = this.availableCategoriesForForm();
    if (matching.length > 0 && !matching.some((c) => c.id === this.formCategoryId())) {
      this.formCategoryId.set(matching[0].id);
    }
  }

  onFormTimingChange(timing: TransactionTiming): void {
    this.formTiming.set(timing);
  }

  onTitleInput(value: string | null | undefined): void {
    const title = value ?? '';
    this.formTitle.set(title);

    if (title.trim().length < 2) {
      this.categoryManuallyChosen.set(false);
      return;
    }

    if (!this.categoryManuallyChosen() && this.finance.profile().autoSuggestCategory) {
      const prediction = this.livePrediction();
      if (prediction) {
        this.formCategoryId.set(prediction.categoryId);
      }
    }
  }

  onApplyLivePrediction(): void {
    const prediction = this.livePrediction();
    if (!prediction) return;
    this.formCategoryId.set(prediction.categoryId);
    this.categoryManuallyChosen.set(false);
  }

  onAmountInput(value: string | null | undefined): void {
    this.formAmount.set(value ?? '');
  }

  onFormCategoryChange(categoryId: string | null | undefined): void {
    if (!categoryId) return;
    this.formCategoryId.set(categoryId);
    this.categoryManuallyChosen.set(true);
  }

  submitNewTransaction(): void {
    const title = this.formTitle().trim();
    if (!title) {
      this.showToast('Informe o título ou estabelecimento do lançamento.', 'warning');
      return;
    }

    const amount = parseBrlInputOrNull(this.formAmount());
    if (amount === null) {
      this.showToast('Informe um valor válido maior que R$ 0,00.', 'warning');
      return;
    }

    const date = this.formDate().trim() || toSaoPauloDateString();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      this.showToast('Informe uma data válida no formato AAAA-MM-DD.', 'warning');
      return;
    }

    const compatibleCategories = this.availableCategoriesForForm();
    const resolvedCategoryId = compatibleCategories.some(
      (cat) => cat.id === this.formCategoryId()
    )
      ? this.formCategoryId()
      : (compatibleCategories[0]?.id ?? 'cat-other');

    const selectedSource = this.formSourceApp().trim() || 'Manual';
    const isManualSource = selectedSource.toLowerCase() === 'manual';
    const matchedBank = isManualSource
      ? undefined
      : this.finance.banks().find((bank) => {
          const bankName = bank.name.toLowerCase();
          const chosen = selectedSource.toLowerCase();
          return bankName === chosen || bankName.includes(chosen) || chosen.includes(bankName);
        });

    const targetTab = this.formTiming();
    const submittedType = this.formType();

    this.finance.addTransaction({
      title,
      amount,
      type: submittedType,
      timing: targetTab,
      date,
      categoryId: resolvedCategoryId,
      source: 'manual',
      sourceApp: selectedSource,
      bankId: matchedBank?.id,
      notes: this.formNotes().trim() || undefined,
      isRecurring: this.formIsRecurring(),
    });

    this.formTitle.set('');
    this.formAmount.set('');
    this.formNotes.set('');
    this.formIsRecurring.set(false);
    this.formDate.set(toSaoPauloDateString());
    this.categoryManuallyChosen.set(false);
    this.activeSegment.set(targetTab);

    this.showToast(
      submittedType === 'income'
        ? 'Nova entrada cadastrada com sucesso!'
        : 'Nova despesa cadastrada com sucesso!',
      'success'
    );
  }

  private showToast(message: string, color: string): void {
    this.toastMessage.set(message);
    this.toastColor.set(color);
    if (this.toastOpen()) {
      this.toastOpen.set(false);
      queueMicrotask(() => this.toastOpen.set(true));
    } else {
      this.toastOpen.set(true);
    }
  }
}
