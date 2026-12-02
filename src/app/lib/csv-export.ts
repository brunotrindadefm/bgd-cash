import { roundCurrency } from './currency';
import type { CategoryLike, TransactionLike } from './domain-types';

const CSV_FORMULA_PREFIX_REGEX = /^[\t\r ]*[=+\-@]|^[\t\r]/;

/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection
 * (Excel / Google Sheets / LibreOffice) for cells starting with =, +, -, @, tab, or CR.
 */
export function sanitizeCsvCell(value: string): string {
  const neutralized = CSV_FORMULA_PREFIX_REGEX.test(value) ? `'${value}` : value;
  const escaped = neutralized.replace(/"/g, '""');
  return /[;"\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

function resolveSourceLabel(tx: TransactionLike): string {
  if (tx.sourceApp?.trim()) {
    return tx.sourceApp.trim();
  }
  switch (tx.source) {
    case 'manual':
      return 'Manual';
    case 'import':
      return 'Extrato';
    case 'bank':
      return 'Banco';
    case 'notification':
      return 'Notificação';
  }
}

/**
 * Builds a UTF-8 BOM semicolon-delimited CSV ready for Excel (pt-BR) and Google Sheets,
 * using comma decimals and formula-injection protection.
 */
export function buildTransactionsCsv(
  transactions: TransactionLike[],
  categories: CategoryLike[]
): string {
  const header = [
    'Data',
    'Descricao',
    'Origem',
    'Tipo',
    'Categoria',
    'Valor (R$)',
    'Fixo',
    'Ignorado',
    'Estorno',
    'Nota',
  ];

  const categoryNameById = new Map(categories.map((c) => [c.id, c.name]));

  const rows = transactions.map((tx) => {
    const catName = categoryNameById.get(tx.categoryId) ?? 'Outros';
    const rounded = roundCurrency(Math.abs(tx.amount));
    const signedAmount =
      tx.type === 'income'
        ? rounded.toFixed(2).replace('.', ',')
        : (-rounded).toFixed(2).replace('.', ',');

    return [
      sanitizeCsvCell(tx.date),
      sanitizeCsvCell(tx.title),
      sanitizeCsvCell(resolveSourceLabel(tx)),
      tx.isRefund ? 'Estorno' : tx.type === 'income' ? 'Entrada' : 'Despesa',
      sanitizeCsvCell(catName),
      signedAmount,
      tx.isRecurring ? 'Sim' : 'Não',
      tx.isIgnored ? 'Sim' : 'Não',
      tx.isRefund ? 'Sim' : 'Não',
      sanitizeCsvCell(tx.notes ?? ''),
    ].join(';');
  });

  return '\uFEFF' + [header.join(';'), ...rows].join('\n');
}
