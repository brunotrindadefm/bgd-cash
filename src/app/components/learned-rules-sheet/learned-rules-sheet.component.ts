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
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addOutline,
  alertCircleOutline,
  bookOutline,
  checkmarkCircleOutline,
  chevronDownOutline,
  chevronUpOutline,
  closeOutline,
  pricetagOutline,
  searchOutline,
  sparklesOutline,
  trashOutline,
} from 'ionicons/icons';
import {
  CATEGORY_NAME_ALIASES,
  getBuiltinKeywordList,
  normalizeClassifierText,
} from '../../lib/classifier';
import { BuiltinKeywordEntry } from '../../lib/domain-types';
import { Category, ClassificationRule } from '../../models/finance.models';

export interface LearnedRulesSheetResult {
  rules: ClassificationRule[];
  addedRules: Array<{ keyword: string; categoryId: string }>;
  deletedRuleIds: string[];
}

interface BuiltinGroupView {
  categoryName: string;
  color: string;
  keywords: string[];
}

interface CategoryFilterPill {
  id: string;
  name: string;
  color: string;
  count: number;
}

@Component({
  selector: 'app-learned-rules-sheet',
  templateUrl: './learned-rules-sheet.component.html',
  styleUrls: ['./learned-rules-sheet.component.scss'],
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
    IonSelect,
    IonSelectOption,
  ],
})
export class LearnedRulesSheetComponent {
  private readonly modalCtrl = inject(ModalController);

  private readonly localRulesState = signal<ClassificationRule[]>([]);
  private readonly categoriesState = signal<Category[]>([]);

  private localRuleSeq = 0;
  private readonly addedRulesLog: Array<{ keyword: string; categoryId: string }> = [];
  private readonly deletedRuleIdsLog: string[] = [];

  @Input()
  set rules(value: ClassificationRule[]) {
    this.localRulesState.set(Array.isArray(value) ? [...value] : []);
  }
  get rules(): ClassificationRule[] {
    return this.localRulesState();
  }

  @Input()
  set categories(value: Category[]) {
    const list = Array.isArray(value) ? [...value] : [];
    this.categoriesState.set(list);
    if (
      list.length > 0 &&
      (!this.newCategoryId() || !list.some((cat) => cat.id === this.newCategoryId()))
    ) {
      this.newCategoryId.set(list[0].id);
    }
  }
  get categories(): Category[] {
    return this.categoriesState();
  }

  @Input() onAddRule?: (keyword: string, categoryId: string) => void | Promise<void>;
  @Input() onDeleteRule?: (ruleId: string) => void | Promise<void>;

  readonly localRules = this.localRulesState.asReadonly();
  readonly availableCategories = this.categoriesState.asReadonly();

  // Quick manual rule creator state
  readonly newKeyword = signal<string>('');
  readonly newCategoryId = signal<string>('');
  readonly isSavingRule = signal<boolean>(false);
  readonly actionError = signal<string | null>(null);

  // Filter & search state
  readonly search = signal<string>('');
  readonly selectedCategoryId = signal<string>('all');
  readonly showBuiltinDictionary = signal<boolean>(false);

  readonly builtinEntries: readonly BuiltinKeywordEntry[] = getBuiltinKeywordList();

  readonly categoryMap = computed(() => {
    const map = new Map<string, Category>();
    for (const cat of this.categoriesState()) {
      map.set(cat.id, cat);
    }
    return map;
  });

  readonly sortedRules = computed(() =>
    [...this.localRulesState()].sort(
      (a, b) =>
        b.hitCount - a.hitCount ||
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    )
  );

  readonly categoryFilters = computed<CategoryFilterPill[]>(() => {
    const counts = new Map<string, number>();
    for (const rule of this.localRulesState()) {
      counts.set(rule.categoryId, (counts.get(rule.categoryId) ?? 0) + 1);
    }
    const map = this.categoryMap();
    return Array.from(counts.entries())
      .map(([catId, count]) => ({
        id: catId,
        name: map.get(catId)?.name ?? 'Categoria',
        color: map.get(catId)?.color ?? '#059669',
        count,
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'));
  });

  readonly activeCategoryFilter = computed<string>(() => {
    const chosen = this.selectedCategoryId();
    if (chosen === 'all') return 'all';
    const exists = this.categoryFilters().some((f) => f.id === chosen);
    return exists ? chosen : 'all';
  });

  readonly filteredRules = computed(() => {
    const query = normalizeClassifierText(this.search());
    const activeCat = this.activeCategoryFilter();
    const map = this.categoryMap();

    return this.sortedRules().filter((rule) => {
      if (activeCat !== 'all' && rule.categoryId !== activeCat) {
        return false;
      }
      if (!query) return true;
      const normKeyword = normalizeClassifierText(rule.keyword);
      const normCatName = normalizeClassifierText(map.get(rule.categoryId)?.name ?? '');
      return normKeyword.includes(query) || normCatName.includes(query);
    });
  });

  readonly filteredBuiltinGroups = computed<BuiltinGroupView[]>(() => {
    const query = normalizeClassifierText(this.search());
    const userCategories = this.categoriesState();
    const grouped = new Map<string, string[]>();

    for (const entry of this.builtinEntries) {
      if (query) {
        const normKw = normalizeClassifierText(entry.keyword);
        const normCat = normalizeClassifierText(entry.categoryName);
        if (!normKw.includes(query) && !normCat.includes(query)) {
          continue;
        }
      }
      const list = grouped.get(entry.categoryName) ?? [];
      list.push(entry.keyword);
      grouped.set(entry.categoryName, list);
    }

    return Array.from(grouped.entries()).map(([categoryName, keywords]) => ({
      categoryName,
      color: this.resolveBuiltinGroupColor(categoryName, userCategories),
      keywords,
    }));
  });

  readonly filteredBuiltinCount = computed(() =>
    this.filteredBuiltinGroups().reduce((sum, group) => sum + group.keywords.length, 0)
  );

  constructor() {
    addIcons({
      'add-outline': addOutline,
      'alert-circle-outline': alertCircleOutline,
      'book-outline': bookOutline,
      'checkmark-circle-outline': checkmarkCircleOutline,
      'chevron-down-outline': chevronDownOutline,
      'chevron-up-outline': chevronUpOutline,
      'close-outline': closeOutline,
      'pricetag-outline': pricetagOutline,
      'search-outline': searchOutline,
      'sparkles-outline': sparklesOutline,
      'trash-outline': trashOutline,
    });
  }

  getCategoryForRule(categoryId: string): Category | undefined {
    return this.categoryMap().get(categoryId);
  }

  onNewKeywordInput(value: string | null | undefined): void {
    this.newKeyword.set(value ?? '');
    if (this.actionError()) {
      this.actionError.set(null);
    }
  }

  onNewCategoryChange(value: string | null | undefined): void {
    this.newCategoryId.set(value ?? '');
    if (this.actionError()) {
      this.actionError.set(null);
    }
  }

  onSearchInput(value: string | null | undefined): void {
    this.search.set(value ?? '');
  }

  onClearSearch(): void {
    this.search.set('');
  }

  onSelectCategoryFilter(catId: string): void {
    this.selectedCategoryId.set(catId);
  }

  toggleBuiltinDictionary(): void {
    this.showBuiltinDictionary.update((v) => !v);
  }

  async onSubmitAddRule(): Promise<void> {
    if (this.isSavingRule()) return;

    const trimmedKeyword = this.newKeyword().trim();
    const normalizedKey = normalizeClassifierText(trimmedKeyword);
    if (normalizedKey.length < 2) {
      this.actionError.set('Digite ao menos 2 caracteres para o termo ou estabelecimento.');
      return;
    }

    const catId = this.newCategoryId() || this.categoriesState()[0]?.id || '';
    if (!catId) {
      this.actionError.set('Selecione uma categoria para a regra.');
      return;
    }

    this.actionError.set(null);
    const previousRules = this.localRulesState();
    const nowIso = new Date().toISOString();

    const existingIndex = previousRules.findIndex(
      (r) => normalizeClassifierText(r.keyword) === normalizedKey
    );

    let updatedRules: ClassificationRule[];
    if (existingIndex >= 0) {
      updatedRules = previousRules.map((rule, idx) =>
        idx === existingIndex
          ? {
              ...rule,
              keyword: trimmedKeyword,
              categoryId: catId,
              confidence: 1,
              updatedAt: nowIso,
            }
          : rule
      );
    } else {
      this.localRuleSeq += 1;
      const optimisticRule: ClassificationRule = {
        id: `local-rule-${Date.now()}-${this.localRuleSeq}`,
        keyword: trimmedKeyword,
        categoryId: catId,
        confidence: 1,
        hitCount: 1,
        updatedAt: nowIso,
      };
      updatedRules = [optimisticRule, ...previousRules];
    }

    this.localRulesState.set(updatedRules);
    this.newKeyword.set('');
    this.addedRulesLog.push({ keyword: trimmedKeyword, categoryId: catId });

    if (this.onAddRule) {
      this.isSavingRule.set(true);
      try {
        await this.onAddRule(trimmedKeyword, catId);
      } catch {
        this.localRulesState.set(previousRules);
        this.addedRulesLog.pop();
        this.actionError.set('Não foi possível salvar a regra agora. Tente novamente.');
      } finally {
        this.isSavingRule.set(false);
      }
    }
  }

  async onRemoveRule(rule: ClassificationRule): Promise<void> {
    this.actionError.set(null);
    const previousRules = this.localRulesState();
    this.localRulesState.set(previousRules.filter((r) => r.id !== rule.id));
    this.deletedRuleIdsLog.push(rule.id);

    if (this.onDeleteRule) {
      try {
        await this.onDeleteRule(rule.id);
      } catch {
        this.localRulesState.set(previousRules);
        this.deletedRuleIdsLog.pop();
        this.actionError.set('Não foi possível remover a regra agora. Tente novamente.');
      }
    }
  }

  onDone(): void {
    const result: LearnedRulesSheetResult = {
      rules: this.localRulesState(),
      addedRules: [...this.addedRulesLog],
      deletedRuleIds: [...this.deletedRuleIdsLog],
    };
    void this.modalCtrl.dismiss(result, 'done');
  }

  private resolveBuiltinGroupColor(
    categoryName: string,
    categories: Category[]
  ): string {
    const normTarget = normalizeClassifierText(categoryName);
    const exact = categories.find(
      (c) => normalizeClassifierText(c.name) === normTarget
    );
    if (exact?.color) return exact.color;

    const aliases = CATEGORY_NAME_ALIASES[normTarget] ?? [];
    for (const alias of aliases) {
      const match = categories.find((c) => normalizeClassifierText(c.name) === alias);
      if (match?.color) return match.color;
    }

    return '#059669';
  }
}
