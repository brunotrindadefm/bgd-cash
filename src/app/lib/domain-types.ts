export type TransactionType = 'expense' | 'income';

export type CategoryType = 'expense' | 'income' | 'both';

export type TransactionSource = 'notification' | 'bank' | 'manual' | 'import';

export type TransactionTiming = 'past' | 'upcoming';

export interface CategoryLike {
  id: string;
  name: string;
  type: CategoryType;
  icon?: string;
  color?: string;
  keywords?: string[];
  monthlyBudget?: number | null;
}

export interface TransactionLike {
  id: string;
  externalId?: string;
  title: string;
  merchant?: string;
  amount: number;
  type: TransactionType;
  timing?: TransactionTiming;
  date: string;
  categoryId: string;
  suggestedCategoryId?: string;
  needsReview?: boolean;
  source: TransactionSource;
  sourceApp?: string;
  bankId?: string;
  rawNotification?: string;
  notes?: string;
  isRecurring?: boolean;
  isIgnored?: boolean;
  isRefund?: boolean;
  reconciled?: boolean;
  createdAt?: string;
}

export interface ClassificationRuleLike {
  id: string;
  keyword: string;
  categoryId: string;
  confidence: number;
  hitCount: number;
  updatedAt: string;
}

export interface NotificationInput {
  app?: string;
  packageName?: string;
  title?: string;
  text: string;
  postedAt?: number;
}

export interface ParsedNotification {
  title: string;
  merchant: string;
  amount: number;
  type: TransactionType;
  sourceApp: string;
  date: string; // YYYY-MM-DD in America/Sao_Paulo
  rawText: string;
  postedAt: number; // resolved epoch ms
  postedAtIso: string; // ISO-8601 UTC string
  isRefund: boolean;
  isIgnored: boolean;
}

export type ClassificationReason = 'memory' | 'keyword' | 'category-name' | 'fallback';

export interface ClassificationResult {
  categoryId: string;
  categoryName: string;
  confidence: number;
  reason: ClassificationReason;
  needsReview: boolean;
  matchedKeyword?: string;
}

export interface BuiltinKeywordEntry {
  keyword: string;
  categoryName: string;
}

export type StatementFormat = 'OFX' | 'CSV';

export type StatementImportMode = 'account' | 'card';

export interface StatementParseOptions {
  fileName?: string;
  bankOverride?: string;
  mode?: StatementImportMode;
}

export interface StatementImportRow {
  externalId: string;
  date: string; // YYYY-MM-DD
  title: string;
  merchant: string;
  rawDescription: string;
  amount: number;
  type: TransactionType;
  sourceApp: string;
  isRefund: boolean;
  isIgnored: boolean;
  categoryHint?: string;
  format: StatementFormat;
  isCreditCardStatement?: boolean;
}

export type StatementPreviewStatus = 'new' | 'reconciled' | 'duplicate';

export interface StatementPreviewItem {
  row: StatementImportRow;
  status: StatementPreviewStatus;
  matchedTransactionId?: string;
  matchedTransactionTitle?: string;
  matchedTransactionDate?: string;
  categoryId: string;
  categoryName: string;
  classificationReason: ClassificationReason;
  needsReview: boolean;
}

export interface StatementImportPreview {
  format: StatementFormat;
  detectedBank: string;
  isCreditCardStatement: boolean;
  items: StatementPreviewItem[];
  newItems: StatementPreviewItem[];
  reconciledItems: StatementPreviewItem[];
  duplicateItems: StatementPreviewItem[];
  totalNewExpense: number;
  totalNewIncome: number;
  skippedRows: number;
}
