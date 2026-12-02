import { TestBed } from '@angular/core/testing';
import { ModalController, provideIonicAngular } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  carSportOutline,
  cashOutline,
  fastFoodOutline,
  pricetagOutline,
} from 'ionicons/icons';
import { vi } from 'vitest';
import {
  DeleteConfirmModalComponent,
  LearnedRulesSheetComponent,
  LearnedRulesSheetResult,
  StatementImportSheetComponent,
  StatementImportSheetResult,
  TransactionDetailSheetComponent,
  TransactionDetailSheetResult,
} from './index';
import {
  Category,
  ClassificationRule,
  Transaction,
} from '../models/finance.models';

addIcons({
  'fast-food-outline': fastFoodOutline,
  'car-sport-outline': carSportOutline,
  'cash-outline': cashOutline,
  'pricetag-outline': pricetagOutline,
});

const MOCK_CATEGORIES: Category[] = [
  {
    id: 'cat-food',
    name: 'Comida',
    icon: 'fast-food-outline',
    color: '#ef4444',
    type: 'expense',
  },
  {
    id: 'cat-transport',
    name: 'Transporte',
    icon: 'car-sport-outline',
    color: '#3b82f6',
    type: 'expense',
  },
  {
    id: 'cat-salary',
    name: 'Salário',
    icon: 'cash-outline',
    color: '#10b981',
    type: 'income',
  },
  {
    id: 'cat-other',
    name: 'Outros',
    icon: 'pricetag-outline',
    color: '#64748b',
    type: 'both',
  },
];

const MOCK_TRANSACTION: Transaction = {
  id: 'tx-1',
  title: 'iFood Burger King',
  merchant: 'iFood Burger King',
  amount: 64.9,
  type: 'expense',
  timing: 'past',
  date: '2026-11-23',
  categoryId: 'cat-food',
  needsReview: true,
  source: 'notification',
  sourceApp: 'Nubank',
  rawNotification: 'Compra aprovada no crédito de R$ 64,90 em iFood Burger King',
  isRecurring: false,
  isIgnored: false,
  reconciled: true,
};

function createModalCtrlSpy() {
  return {
    dismiss: vi.fn().mockResolvedValue(true),
  };
}

describe('BGD Cash Reusable Sheets & Modals', () => {
  describe('DeleteConfirmModalComponent', () => {
    it('renders item preview and dismisses with confirm/cancel results', async () => {
      const modalCtrl = createModalCtrlSpy();

      await TestBed.configureTestingModule({
        imports: [DeleteConfirmModalComponent],
        providers: [
          provideIonicAngular(),
          { provide: ModalController, useValue: modalCtrl },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(DeleteConfirmModalComponent);
      const component = fixture.componentInstance;
      component.title = 'Excluir lançamento?';
      component.itemLabel = 'iFood Burger King';
      component.itemDetail = '- R$ 64,90';
      component.warningText = 'Esta ação remove o gasto permanentemente.';
      component.confirmLabel = 'Sim, excluir';
      fixture.detectChanges();

      const hostEl = fixture.nativeElement as HTMLElement;
      expect(hostEl.textContent).toContain('Excluir lançamento?');
      expect(hostEl.textContent).toContain('iFood Burger King');
      expect(hostEl.textContent).toContain('- R$ 64,90');
      expect(component.detailTone()).toBe('expense');

      component.onCancel();
      expect(modalCtrl.dismiss).toHaveBeenCalledWith(false, 'cancel');

      component.onConfirm();
      expect(modalCtrl.dismiss).toHaveBeenCalledWith(true, 'confirm');
    });
  });

  describe('TransactionDetailSheetComponent', () => {
    it('hydrates transaction, unblurs amount on focus in privacy mode, and saves patch', async () => {
      const modalCtrl = createModalCtrlSpy();

      await TestBed.configureTestingModule({
        imports: [TransactionDetailSheetComponent],
        providers: [
          provideIonicAngular(),
          { provide: ModalController, useValue: modalCtrl },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(TransactionDetailSheetComponent);
      const component = fixture.componentInstance;
      component.categories = MOCK_CATEGORIES;
      component.transaction = MOCK_TRANSACTION;
      component.privacyMode = true;
      fixture.detectChanges();

      expect(component.title()).toBe('iFood Burger King');
      expect(component.amountStr()).toBe('64,90');
      expect(component.merchantKey()).toBe('ifood burger king');
      expect(component.rememberRule()).toBe(true);
      expect(component.primaryCtaLabel()).toBe('Confirmar e salvar');

      // Privacy blur toggles on focus/blur
      expect(component.isAmountBlurred()).toBe(true);
      component.onAmountFocus();
      expect(component.isAmountBlurred()).toBe(false);
      component.onAmountBlur();
      expect(component.isAmountBlurred()).toBe(true);

      // Edit fields and save
      component.onTitleInput('Uber Viagem');
      component.onAmountInput('32,50');
      component.onSelectCategory('cat-transport');
      component.onNotesInput('Volta do escritório');
      component.isRecurring.set(true);
      component.onSave();

      expect(modalCtrl.dismiss).toHaveBeenCalledTimes(1);
      const [result, role] = modalCtrl.dismiss.mock.calls[0] as [
        TransactionDetailSheetResult,
        string,
      ];
      expect(role).toBe('save');
      expect(result.action).toBe('save');
      if (result.action === 'save') {
        expect(result.rememberRule).toBe(true);
        expect(result.patch.title).toBe('Uber Viagem');
        expect(result.patch.amount).toBe(32.5);
        expect(result.patch.categoryId).toBe('cat-transport');
        expect(result.patch.notes).toBe('Volta do escritório');
        expect(result.patch.isRecurring).toBe(true);
        expect(result.patch.needsReview).toBe(false);
      }
    });

    it('validates invalid input and supports upcoming realize and delete actions', async () => {
      const modalCtrl = createModalCtrlSpy();

      await TestBed.configureTestingModule({
        imports: [TransactionDetailSheetComponent],
        providers: [
          provideIonicAngular(),
          { provide: ModalController, useValue: modalCtrl },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(TransactionDetailSheetComponent);
      const component = fixture.componentInstance;
      component.categories = MOCK_CATEGORIES;
      component.transaction = {
        ...MOCK_TRANSACTION,
        id: 'tx-upcoming',
        timing: 'upcoming',
        type: 'income',
        isRefund: true,
        categoryId: 'cat-food',
      };
      fixture.detectChanges();

      // Refund income keeps expense categories accessible
      expect(
        component.filteredCategories().some((cat) => cat.id === 'cat-food')
      ).toBe(true);

      // Empty title triggers validation error and does not dismiss
      component.onTitleInput('   ');
      component.onSave();
      expect(component.formError()?.field).toBe('title');
      expect(modalCtrl.dismiss).not.toHaveBeenCalled();

      // Realize upcoming transaction
      component.onRealize();
      expect(modalCtrl.dismiss).toHaveBeenCalledWith(
        { action: 'realize', transactionId: 'tx-upcoming' },
        'realize'
      );

      // Delete transaction
      component.onDelete();
      expect(modalCtrl.dismiss).toHaveBeenCalledWith(
        { action: 'delete', transactionId: 'tx-upcoming' },
        'delete'
      );
    });
  });

  describe('StatementImportSheetComponent', () => {
    const SAMPLE_CSV = [
      'Data,Valor,Identificador,Descrição',
      '23/11/2026,-64.90,fit-existing-1,Compra no débito - iFood Burger King',
      '24/11/2026,-29.90,fit-new-1,Compra no débito - Uber Trip',
      '25/11/2026,4500.00,fit-new-2,Transferência recebida pelo Pix - Empresa LTDA',
    ].join('\n');

    it('parses pasted CSV, reconciles existing rows, recalculates on override & mode change, and confirms selection', async () => {
      const modalCtrl = createModalCtrlSpy();

      await TestBed.configureTestingModule({
        imports: [StatementImportSheetComponent],
        providers: [
          provideIonicAngular(),
          { provide: ModalController, useValue: modalCtrl },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(StatementImportSheetComponent);
      const component = fixture.componentInstance;
      component.categories = MOCK_CATEGORIES;
      component.existingTransactions = [MOCK_TRANSACTION];
      component.rules = [];
      component.autoClassify = true;
      fixture.detectChanges();

      component.togglePasteMode();
      component.pastedText.set(SAMPLE_CSV);
      component.onParsePastedText();
      fixture.detectChanges();

      const preview = component.preview();
      expect(preview).not.toBeNull();
      expect(preview?.format).toBe('CSV');
      expect(preview?.reconciledItems.length).toBe(1);
      expect(preview?.newItems.length).toBe(2);
      expect(component.selectedNewItems().length).toBe(2);

      // Live override updates detectedBank
      component.onBankOverrideChange('Itaú');
      expect(component.preview()?.detectedBank).toBe('Itaú');

      // Live mode toggle recalculates credit card mode
      component.onModeChange('card');
      expect(component.preview()?.isCreditCardStatement).toBe(true);
      component.onModeChange('account');
      expect(component.preview()?.isCreditCardStatement).toBe(false);

      // Toggle reconciled accordion
      expect(component.showReconciled()).toBe(false);
      component.toggleReconciled();
      expect(component.showReconciled()).toBe(true);

      // Deselect all then select all
      component.onToggleAllNew();
      expect(component.selectedNewItems().length).toBe(0);
      component.onToggleAllNew();
      expect(component.selectedNewItems().length).toBe(2);

      // Confirm import
      component.onConfirmImport();
      expect(modalCtrl.dismiss).toHaveBeenCalledTimes(1);
      const [result, role] = modalCtrl.dismiss.mock.calls[0] as [
        StatementImportSheetResult,
        string,
      ];
      expect(role).toBe('confirm');
      expect(result.selectedExternalIds.length).toBe(2);
      expect(result.preview.reconciledItems.length).toBe(1);
    });

    it('reads uploaded OFX file via FileReader and decodes Windows-1252 bytes', async () => {
      const modalCtrl = createModalCtrlSpy();

      await TestBed.configureTestingModule({
        imports: [StatementImportSheetComponent],
        providers: [
          provideIonicAngular(),
          { provide: ModalController, useValue: modalCtrl },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(StatementImportSheetComponent);
      const component = fixture.componentInstance;
      component.categories = MOCK_CATEGORIES;
      component.existingTransactions = [];
      fixture.detectChanges();

      const ofxLatin1Text =
        '<OFX><BANKID>0341<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261125<TRNAMT>-42.50<FITID>9911<MEMO>Farm\u00e1cia Raia</STMTTRN></OFX>';
      const bytes = Uint8Array.from(ofxLatin1Text, (ch) => ch.charCodeAt(0));
      const ofxFile = new File([bytes], 'extrato-itau.ofx', {
        type: 'application/octet-stream',
      });

      component.processFile(ofxFile);
      await vi.waitFor(() => {
        expect(component.preview()).not.toBeNull();
      });

      expect(component.preview()?.format).toBe('OFX');
      expect(component.preview()?.detectedBank).toBe('Itaú');
      expect(component.preview()?.newItems[0]?.row.title).toContain('Farmácia Raia');
    });
  });

  describe('LearnedRulesSheetComponent', () => {
    const MOCK_RULES: ClassificationRule[] = [
      {
        id: 'rule-1',
        keyword: 'padaria central',
        categoryId: 'cat-food',
        confidence: 1,
        hitCount: 5,
        updatedAt: '2026-11-20T12:00:00.000Z',
      },
      {
        id: 'rule-2',
        keyword: 'uber viagem',
        categoryId: 'cat-transport',
        confidence: 1,
        hitCount: 2,
        updatedAt: '2026-11-21T12:00:00.000Z',
      },
    ];

    it('adds and deletes rules immediately, filters rules & builtin dictionary, and dismisses with result', async () => {
      const modalCtrl = createModalCtrlSpy();
      const onAddRule = vi.fn().mockResolvedValue(undefined);
      const onDeleteRule = vi.fn().mockResolvedValue(undefined);

      await TestBed.configureTestingModule({
        imports: [LearnedRulesSheetComponent],
        providers: [
          provideIonicAngular(),
          { provide: ModalController, useValue: modalCtrl },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(LearnedRulesSheetComponent);
      const component = fixture.componentInstance;
      component.categories = MOCK_CATEGORIES;
      component.rules = MOCK_RULES;
      component.onAddRule = onAddRule;
      component.onDeleteRule = onDeleteRule;
      fixture.detectChanges();

      // Built-in dictionary contains ~300+ BR terms
      expect(component.builtinEntries.length).toBeGreaterThan(250);

      // Add a new rule
      component.onNewKeywordInput('mercado verdemar');
      component.onNewCategoryChange('cat-food');
      await component.onSubmitAddRule();

      expect(onAddRule).toHaveBeenCalledWith('mercado verdemar', 'cat-food');
      expect(component.localRules().length).toBe(3);

      // Filter by category pill and auto-reset if its last rule is removed
      component.onSelectCategoryFilter('cat-transport');
      expect(component.filteredRules().length).toBe(1);
      expect(component.filteredRules()[0].id).toBe('rule-2');

      // Search filters both learned rules and built-in dictionary
      component.onSelectCategoryFilter('all');
      component.onSearchInput('uber');
      expect(component.filteredRules().length).toBe(1);
      expect(component.filteredRules()[0].keyword).toBe('uber viagem');
      expect(component.filteredBuiltinCount()).toBeGreaterThan(0);

      // Clear search and remove a rule
      component.onClearSearch();
      await component.onRemoveRule(MOCK_RULES[1]);
      expect(onDeleteRule).toHaveBeenCalledWith('rule-2');
      expect(component.localRules().some((r) => r.id === 'rule-2')).toBe(false);

      // Close with Concluir
      component.onDone();
      expect(modalCtrl.dismiss).toHaveBeenCalledTimes(1);
      const [result, role] = modalCtrl.dismiss.mock.calls[0] as [
        LearnedRulesSheetResult,
        string,
      ];
      expect(role).toBe('done');
      expect(result.addedRules).toEqual([
        { keyword: 'mercado verdemar', categoryId: 'cat-food' },
      ]);
      expect(result.deletedRuleIds).toEqual(['rule-2']);
    });

    it('rolls back optimistic update if onAddRule callback rejects', async () => {
      const modalCtrl = createModalCtrlSpy();
      const onAddRule = vi.fn().mockRejectedValue(new Error('Network error'));

      await TestBed.configureTestingModule({
        imports: [LearnedRulesSheetComponent],
        providers: [
          provideIonicAngular(),
          { provide: ModalController, useValue: modalCtrl },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(LearnedRulesSheetComponent);
      const component = fixture.componentInstance;
      component.categories = MOCK_CATEGORIES;
      component.rules = MOCK_RULES;
      component.onAddRule = onAddRule;
      fixture.detectChanges();

      component.onNewKeywordInput('farmacia araujo');
      component.onNewCategoryChange('cat-food');
      await component.onSubmitAddRule();

      expect(component.localRules().length).toBe(2);
      expect(component.actionError()).toBeTruthy();
    });
  });
});
