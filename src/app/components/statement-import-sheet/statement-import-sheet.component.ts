import { Component, computed, inject, Input, signal } from '@angular/core';
import {
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonLabel,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  alertCircleOutline,
  checkmarkCircleOutline,
  checkmarkOutline,
  chevronDownOutline,
  chevronUpOutline,
  closeOutline,
  cloudUploadOutline,
  documentTextOutline,
  refreshOutline,
  shieldCheckmarkOutline,
} from 'ionicons/icons';
import { formatBrl, roundCurrency } from '../../lib/currency';
import {
  StatementImportMode,
  StatementImportPreview,
} from '../../lib/domain-types';
import {
  decodeStatementBuffer,
  parseStatementContent,
  reconcileStatementRows,
} from '../../lib/statement-importer';
import {
  Category,
  ClassificationRule,
  Transaction,
} from '../../models/finance.models';

export interface StatementImportSheetResult {
  preview: StatementImportPreview;
  selectedExternalIds: string[];
}

interface BankOverrideOption {
  value: string;
  label: string;
}

const MAX_STATEMENT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

const BANK_OVERRIDE_OPTIONS: readonly BankOverrideOption[] = [
  { value: '', label: 'Automático' },
  { value: 'Nubank', label: 'Nubank' },
  { value: 'Itaú', label: 'Itaú' },
  { value: 'Banco Inter', label: 'Inter' },
  { value: 'Bradesco', label: 'Bradesco' },
  { value: 'Santander', label: 'Santander' },
  { value: 'C6 Bank', label: 'C6 Bank' },
  { value: 'Banco do Brasil', label: 'Banco do Brasil' },
  { value: 'Caixa', label: 'Caixa' },
  { value: 'Mercado Pago', label: 'Mercado Pago' },
  { value: 'PicPay', label: 'PicPay' },
  { value: 'BTG Pactual', label: 'BTG Pactual' },
  { value: 'iFood Benefícios', label: 'iFood Benefícios' },
];

@Component({
  selector: 'app-statement-import-sheet',
  templateUrl: './statement-import-sheet.component.html',
  styleUrls: ['./statement-import-sheet.component.scss'],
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
    IonSelect,
    IonSelectOption,
    IonSegment,
    IonSegmentButton,
    IonLabel,
  ],
})
export class StatementImportSheetComponent {
  private readonly modalCtrl = inject(ModalController);

  private readonly existingTransactionsState = signal<Transaction[]>([]);
  private readonly categoriesState = signal<Category[]>([]);
  private readonly rulesState = signal<ClassificationRule[]>([]);
  private readonly autoClassifyState = signal<boolean>(true);
  private readonly privacyModeState = signal<boolean>(false);

  @Input()
  set existingTransactions(value: Transaction[]) {
    this.existingTransactionsState.set(Array.isArray(value) ? value : []);
  }
  get existingTransactions(): Transaction[] {
    return this.existingTransactionsState();
  }

  @Input()
  set categories(value: Category[]) {
    this.categoriesState.set(Array.isArray(value) ? value : []);
  }
  get categories(): Category[] {
    return this.categoriesState();
  }

  @Input()
  set rules(value: ClassificationRule[]) {
    this.rulesState.set(Array.isArray(value) ? value : []);
  }
  get rules(): ClassificationRule[] {
    return this.rulesState();
  }

  @Input()
  set autoClassify(value: boolean) {
    this.autoClassifyState.set(Boolean(value));
  }
  get autoClassify(): boolean {
    return this.autoClassifyState();
  }

  @Input()
  set privacyMode(value: boolean) {
    this.privacyModeState.set(Boolean(value));
  }
  get privacyMode(): boolean {
    return this.privacyModeState();
  }

  readonly bankOptions = BANK_OVERRIDE_OPTIONS;
  readonly isPrivacyBlurred = this.privacyModeState.asReadonly();

  // Interactive sheet state
  readonly fileName = signal<string>('');
  readonly rawContent = signal<string>('');
  readonly bankOverride = signal<string>('');
  readonly statementMode = signal<'auto' | StatementImportMode>('auto');
  readonly parseError = signal<string | null>(null);
  readonly isDragging = signal<boolean>(false);
  readonly isReadingFile = signal<boolean>(false);
  readonly showPasteMode = signal<boolean>(false);
  readonly pastedText = signal<string>('');
  readonly showReconciled = signal<boolean>(false);
  readonly selectedExternalIds = signal<ReadonlySet<string>>(new Set());

  readonly preview = computed<StatementImportPreview | null>(() => {
    const content = this.rawContent();
    if (!content) return null;

    const currentMode = this.statementMode();
    const rows = parseStatementContent(content, {
      fileName: this.fileName() || undefined,
      bankOverride: this.bankOverride() || undefined,
      mode: currentMode === 'auto' ? undefined : currentMode,
    });

    if (rows.length === 0) return null;

    return reconcileStatementRows(
      rows,
      this.existingTransactionsState(),
      this.categoriesState(),
      this.rulesState(),
      this.autoClassifyState()
    );
  });

  readonly effectiveMode = computed<StatementImportMode>(() => {
    const mode = this.statementMode();
    if (mode !== 'auto') return mode;
    return this.preview()?.isCreditCardStatement ? 'card' : 'account';
  });

  readonly selectedNewItems = computed(() => {
    const currentPreview = this.preview();
    if (!currentPreview) return [];
    const selected = this.selectedExternalIds();
    return currentPreview.newItems.filter((item) =>
      selected.has(item.row.externalId)
    );
  });

  readonly allNewSelected = computed(() => {
    const currentPreview = this.preview();
    if (!currentPreview || currentPreview.newItems.length === 0) return false;
    return this.selectedNewItems().length === currentPreview.newItems.length;
  });

  readonly selectedTotals = computed(() => {
    let expense = 0;
    let income = 0;
    for (const item of this.selectedNewItems()) {
      if (item.row.isIgnored) continue;
      if (item.row.type === 'expense') {
        expense += item.row.amount;
      } else if (item.row.isRefund) {
        expense = Math.max(0, expense - item.row.amount);
      } else {
        income += item.row.amount;
      }
    }
    return {
      expense: roundCurrency(expense),
      income: roundCurrency(income),
    };
  });

  readonly canSubmit = computed(() => {
    const currentPreview = this.preview();
    if (!currentPreview) return false;
    return (
      this.selectedNewItems().length > 0 ||
      currentPreview.reconciledItems.length > 0
    );
  });

  readonly confirmCtaLabel = computed(() => {
    const currentPreview = this.preview();
    if (!currentPreview) return 'Importar extrato';
    const newCount = this.selectedNewItems().length;
    const reconciledCount = currentPreview.reconciledItems.length;

    if (newCount > 0 && reconciledCount > 0) {
      return `Importar ${newCount} novos e conciliar ${reconciledCount}`;
    }
    if (newCount > 0) {
      return `Importar ${newCount} ${newCount === 1 ? 'lançamento' : 'lançamentos'}`;
    }
    if (reconciledCount > 0) {
      return `Confirmar ${reconciledCount} conciliados no extrato`;
    }
    return 'Tudo já está sincronizado';
  });

  constructor() {
    addIcons({
      'alert-circle-outline': alertCircleOutline,
      'checkmark-circle-outline': checkmarkCircleOutline,
      'checkmark-outline': checkmarkOutline,
      'chevron-down-outline': chevronDownOutline,
      'chevron-up-outline': chevronUpOutline,
      'close-outline': closeOutline,
      'cloud-upload-outline': cloudUploadOutline,
      'document-text-outline': documentTextOutline,
      'refresh-outline': refreshOutline,
      'shield-checkmark-outline': shieldCheckmarkOutline,
    });
  }

  formatAmount(value: number): string {
    return formatBrl(value);
  }

  formatDateBr(isoDate: string | undefined): string {
    if (!isoDate) return '';
    const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return isoDate;
    return `${match[3]}/${match[2]}`;
  }

  isSelected(externalId: string): boolean {
    return this.selectedExternalIds().has(externalId);
  }

  onFileInputChange(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (input) {
      input.value = '';
    }
    if (file) {
      this.processFile(file);
    }
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  onDragLeave(): void {
    this.isDragging.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      this.processFile(file);
    }
  }

  processFile(file: File): void {
    this.parseError.set(null);

    if (file.size > MAX_STATEMENT_FILE_BYTES) {
      this.parseError.set('Arquivo muito grande (limite máximo de 5 MB).');
      return;
    }

    this.isReadingFile.set(true);
    const reader = new FileReader();

    reader.onload = () => {
      this.isReadingFile.set(false);
      const result = reader.result;
      if (!(result instanceof ArrayBuffer)) {
        this.parseError.set('Não foi possível ler o conteúdo do arquivo.');
        return;
      }

      const decoded = decodeStatementBuffer(result);
      this.loadStatementText(decoded, file.name);
    };

    reader.onerror = () => {
      this.isReadingFile.set(false);
      this.parseError.set('Não foi possível ler o arquivo selecionado.');
    };

    reader.readAsArrayBuffer(file);
  }

  togglePasteMode(): void {
    this.showPasteMode.update((v) => !v);
    this.parseError.set(null);
  }

  onPastedTextInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement | null;
    this.pastedText.set(target?.value ?? '');
  }

  onParsePastedText(): void {
    this.parseError.set(null);
    const trimmed = this.pastedText().trim();
    if (!trimmed) {
      this.parseError.set('Cole o conteúdo completo do arquivo .OFX ou .CSV acima.');
      return;
    }

    const guessedName = /<OFX>|<STMTTRN>|OFXHEADER:/i.test(trimmed.slice(0, 2000))
      ? 'Extrato colado (OFX)'
      : 'Extrato colado (CSV)';

    const loaded = this.loadStatementText(trimmed, guessedName);
    if (loaded) {
      this.showPasteMode.set(false);
    }
  }

  onBankOverrideChange(value: string | null | undefined): void {
    this.bankOverride.set(value ?? '');
    this.syncSelectionToPreview();
  }

  onModeChange(value: string | number | undefined): void {
    if (value !== 'account' && value !== 'card') return;
    if (this.statementMode() === 'auto' && value === this.effectiveMode()) {
      return;
    }
    if (this.statementMode() === value) return;
    this.statementMode.set(value);
    this.syncSelectionToPreview();
  }

  onToggleItemCheckbox(externalId: string, event: Event): void {
    const target = event.target as HTMLInputElement | null;
    const checked = Boolean(target?.checked);
    this.selectedExternalIds.update((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(externalId);
      } else {
        next.delete(externalId);
      }
      return next;
    });
  }

  onToggleAllNew(): void {
    const currentPreview = this.preview();
    if (!currentPreview) return;

    if (this.allNewSelected()) {
      this.selectedExternalIds.set(new Set());
    } else {
      this.selectedExternalIds.set(
        new Set(currentPreview.newItems.map((item) => item.row.externalId))
      );
    }
  }

  toggleReconciled(): void {
    this.showReconciled.update((v) => !v);
  }

  onResetFile(): void {
    this.fileName.set('');
    this.rawContent.set('');
    this.bankOverride.set('');
    this.statementMode.set('auto');
    this.parseError.set(null);
    this.showReconciled.set(false);
    this.selectedExternalIds.set(new Set());
  }

  onClose(): void {
    void this.modalCtrl.dismiss(undefined, 'cancel');
  }

  onConfirmImport(): void {
    const currentPreview = this.preview();
    if (!currentPreview || !this.canSubmit()) return;

    const result: StatementImportSheetResult = {
      preview: currentPreview,
      selectedExternalIds: Array.from(this.selectedExternalIds()),
    };

    void this.modalCtrl.dismiss(result, 'confirm');
  }

  private loadStatementText(content: string, sourceFileName: string): boolean {
    const parsedRows = parseStatementContent(content, {
      fileName: sourceFileName,
    });

    if (parsedRows.length === 0) {
      this.parseError.set(
        'Não encontrei lançamentos neste extrato. Exporte no formato OFX, QFX ou CSV direto pelo app do banco.'
      );
      return false;
    }

    this.fileName.set(sourceFileName);
    this.bankOverride.set('');
    this.statementMode.set('auto');
    this.showReconciled.set(false);
    this.rawContent.set(content);
    this.syncSelectionToPreview();
    return true;
  }

  private syncSelectionToPreview(): void {
    const currentPreview = this.preview();
    if (!currentPreview) {
      this.selectedExternalIds.set(new Set());
      return;
    }
    this.selectedExternalIds.set(
      new Set(currentPreview.newItems.map((item) => item.row.externalId))
    );
  }
}
