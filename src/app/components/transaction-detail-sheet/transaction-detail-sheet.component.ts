import { Component, computed, inject, Input, signal } from '@angular/core';
import {
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonInput,
  IonLabel,
  IonSegment,
  IonSegmentButton,
  IonTitle,
  IonToggle,
  IonToolbar,
  ModalController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  alertCircleOutline,
  calendarOutline,
  checkmarkDoneOutline,
  checkmarkOutline,
  closeOutline,
  eyeOffOutline,
  pricetagOutline,
  repeatOutline,
  saveOutline,
  shieldCheckmarkOutline,
  sparklesOutline,
  trashOutline,
} from 'ionicons/icons';
import { extractMerchantKey } from '../../lib/classifier';
import {
  formatBrlInput,
  parseBrlInputOrNull,
  toSaoPauloDateString,
} from '../../lib/currency';
import {
  BANK_APP_PRESETS,
  Category,
  Transaction,
  TransactionType,
} from '../../models/finance.models';

export type TransactionDetailSheetResult =
  | { action: 'save'; patch: Partial<Transaction>; rememberRule: boolean }
  | { action: 'realize'; transactionId?: string }
  | { action: 'delete'; transactionId?: string };

interface FormErrorState {
  field: 'title' | 'amount' | 'date';
  message: string;
}

@Component({
  selector: 'app-transaction-detail-sheet',
  templateUrl: './transaction-detail-sheet.component.html',
  styleUrls: ['./transaction-detail-sheet.component.scss'],
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonFooter,
    IonBadge,
    IonInput,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonToggle,
  ],
})
export class TransactionDetailSheetComponent {
  private readonly modalCtrl = inject(ModalController);

  private readonly transactionState = signal<Transaction | null>(null);
  private readonly categoriesState = signal<Category[]>([]);
  private readonly privacyModeState = signal<boolean>(false);

  @Input({ required: true })
  set transaction(value: Transaction) {
    this.transactionState.set(value);
    if (value) {
      this.hydrateFromTransaction(value);
    }
  }
  get transaction(): Transaction {
    return this.transactionState() as Transaction;
  }

  @Input({ required: true })
  set categories(value: Category[]) {
    this.categoriesState.set(Array.isArray(value) ? value : []);
  }
  get categories(): Category[] {
    return this.categoriesState();
  }

  @Input()
  set privacyMode(value: boolean) {
    this.privacyModeState.set(Boolean(value));
  }
  get privacyMode(): boolean {
    return this.privacyModeState();
  }

  readonly currentTransaction = this.transactionState.asReadonly();
  readonly isPrivacyMode = this.privacyModeState.asReadonly();

  // Form state signals
  readonly title = signal<string>('');
  readonly amountStr = signal<string>('');
  readonly date = signal<string>(toSaoPauloDateString());
  readonly type = signal<TransactionType>('expense');
  readonly categoryId = signal<string>('');
  readonly notes = signal<string>('');
  readonly rememberRule = signal<boolean>(true);
  readonly isRecurring = signal<boolean>(false);
  readonly isIgnored = signal<boolean>(false);
  readonly isAmountFocused = signal<boolean>(false);
  readonly formError = signal<FormErrorState | null>(null);

  readonly isPositive = computed(() => this.type() === 'income');

  readonly isAmountBlurred = computed(
    () => this.privacyModeState() && !this.isAmountFocused()
  );

  readonly merchantKey = computed(() => {
    const candidate =
      this.title().trim() ||
      this.transactionState()?.merchant?.trim() ||
      this.transactionState()?.title?.trim() ||
      '';
    return candidate ? extractMerchantKey(candidate) : '';
  });

  readonly sourceLabel = computed(() => {
    const tx = this.transactionState();
    if (!tx) return 'Manual';
    if (tx.sourceApp?.trim()) return tx.sourceApp.trim();
    switch (tx.source) {
      case 'notification':
        return 'Notificação';
      case 'import':
        return 'Extrato';
      case 'bank':
        return 'Open Finance';
      default:
        return 'Manual';
    }
  });

  readonly sourceDotColor = computed(() => {
    const label = this.sourceLabel().toLowerCase();
    const preset = BANK_APP_PRESETS.find((bank) => {
      const bankLabel = bank.label.toLowerCase();
      return label.includes(bankLabel) || bankLabel.includes(label);
    });
    return preset?.color ?? '#059669';
  });

  readonly rawQuoteHeader = computed(() => {
    const tx = this.transactionState();
    if (!tx) return 'Registro original';
    if (tx.source === 'notification') return 'Notificação original';
    if (tx.source === 'import') return 'Linha do extrato bancário';
    return 'Origem do lançamento';
  });

  readonly formattedOriginDate = computed(() => {
    const raw = this.transactionState()?.date;
    if (!raw) return '';
    const match = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return raw;
    return `${match[3]}/${match[2]}/${match[1]}`;
  });

  readonly filteredCategories = computed(() => {
    const all = this.categoriesState();
    const currentType = this.type();
    const tx = this.transactionState();
    const isRefund = Boolean(tx?.isRefund);

    const matching = all.filter((cat) => {
      if (cat.type === 'both') return true;
      if (cat.type === currentType) return true;
      if (isRefund && currentType === 'income' && cat.type === 'expense') {
        return true;
      }
      return false;
    });

    return matching.length > 0 ? matching : all;
  });

  readonly primaryCtaLabel = computed(() =>
    this.transactionState()?.needsReview ? 'Confirmar e salvar' : 'Salvar alterações'
  );

  readonly deleteCtaLabel = computed(() =>
    this.transactionState()?.source === 'notification'
      ? 'Excluir notificação'
      : 'Excluir lançamento'
  );

  constructor() {
    addIcons({
      'alert-circle-outline': alertCircleOutline,
      'calendar-outline': calendarOutline,
      'checkmark-done-outline': checkmarkDoneOutline,
      'checkmark-outline': checkmarkOutline,
      'close-outline': closeOutline,
      'eye-off-outline': eyeOffOutline,
      'pricetag-outline': pricetagOutline,
      'repeat-outline': repeatOutline,
      'save-outline': saveOutline,
      'shield-checkmark-outline': shieldCheckmarkOutline,
      'sparkles-outline': sparklesOutline,
      'trash-outline': trashOutline,
    });
  }

  private hydrateFromTransaction(tx: Transaction): void {
    const initialTitle = tx.title ?? '';
    const key = extractMerchantKey(initialTitle || tx.merchant || '');

    this.title.set(initialTitle);
    this.amountStr.set(formatBrlInput(tx.amount));
    this.date.set(tx.date || toSaoPauloDateString());
    this.type.set(tx.type ?? 'expense');
    this.categoryId.set(tx.categoryId ?? '');
    this.notes.set(tx.notes ?? '');
    this.rememberRule.set(Boolean(key));
    this.isRecurring.set(Boolean(tx.isRecurring));
    this.isIgnored.set(Boolean(tx.isIgnored));
    this.isAmountFocused.set(false);
    this.formError.set(null);
  }

  onTitleInput(value: string | null | undefined): void {
    this.title.set(value ?? '');
    if (this.formError()?.field === 'title') {
      this.formError.set(null);
    }
  }

  onAmountInput(value: string | null | undefined): void {
    this.amountStr.set(value ?? '');
    if (this.formError()?.field === 'amount') {
      this.formError.set(null);
    }
  }

  onAmountFocus(): void {
    this.isAmountFocused.set(true);
  }

  onAmountBlur(): void {
    this.isAmountFocused.set(false);
    const parsed = parseBrlInputOrNull(this.amountStr());
    if (parsed !== null) {
      this.amountStr.set(formatBrlInput(parsed));
    }
  }

  onDateInput(value: string | null | undefined): void {
    this.date.set(value ?? '');
    if (this.formError()?.field === 'date') {
      this.formError.set(null);
    }
  }

  onNotesInput(value: string | null | undefined): void {
    this.notes.set(value ?? '');
  }

  onTypeChange(value: string | number | undefined): void {
    if (value !== 'expense' && value !== 'income') return;
    this.type.set(value);

    const available = this.filteredCategories();
    if (available.length > 0 && !available.some((cat) => cat.id === this.categoryId())) {
      this.categoryId.set(available[0].id);
    }
  }

  onSelectCategory(catId: string): void {
    this.categoryId.set(catId);
  }

  onClose(): void {
    void this.modalCtrl.dismiss(undefined, 'cancel');
  }

  onRealize(): void {
    const tx = this.transactionState();
    const result: TransactionDetailSheetResult = {
      action: 'realize',
      transactionId: tx?.id,
    };
    void this.modalCtrl.dismiss(result, 'realize');
  }

  onDelete(): void {
    const tx = this.transactionState();
    const result: TransactionDetailSheetResult = {
      action: 'delete',
      transactionId: tx?.id,
    };
    void this.modalCtrl.dismiss(result, 'delete');
  }

  onSave(): void {
    const trimmedTitle = this.title().trim();
    if (!trimmedTitle) {
      this.formError.set({
        field: 'title',
        message: 'Informe um título ou estabelecimento para o lançamento.',
      });
      return;
    }

    const parsedAmount = parseBrlInputOrNull(this.amountStr());
    if (parsedAmount === null) {
      this.formError.set({
        field: 'amount',
        message: 'Informe um valor válido maior que R$ 0,00.',
      });
      return;
    }

    const trimmedDate = this.date().trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      this.formError.set({
        field: 'date',
        message: 'Informe uma data válida no formato AAAA-MM-DD.',
      });
      return;
    }

    const availableCategories = this.filteredCategories();
    const resolvedCategoryId =
      this.categoryId() || availableCategories[0]?.id || this.transactionState()?.categoryId || '';

    const trimmedNotes = this.notes().trim();
    const patch: Partial<Transaction> = {
      title: trimmedTitle,
      merchant: trimmedTitle,
      amount: parsedAmount,
      date: trimmedDate,
      type: this.type(),
      categoryId: resolvedCategoryId,
      notes: trimmedNotes || undefined,
      isRecurring: this.isRecurring(),
      isIgnored: this.isIgnored(),
      needsReview: false,
    };

    const result: TransactionDetailSheetResult = {
      action: 'save',
      patch,
      rememberRule: Boolean(this.merchantKey()) && this.rememberRule(),
    };

    void this.modalCtrl.dismiss(result, 'save');
  }
}
