import { describe, expect, it } from 'vitest';
import { buildTransactionsCsv, sanitizeCsvCell } from './csv-export';
import type { CategoryLike, TransactionLike } from './domain-types';

const CATEGORIES: CategoryLike[] = [
  { id: 'cat-food', name: 'Comida', type: 'expense' },
  { id: 'cat-income', name: 'Salário', type: 'income' },
  { id: 'cat-other', name: 'Outros', type: 'both' },
];

describe('CSV Export & Formula Injection Sanitization (csv-export.ts)', () => {
  it('sanitizes cells against CSV formula injection and escapes quotes/semicolons', () => {
    expect(sanitizeCsvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(sanitizeCsvCell('+CMD()')).toBe("'+CMD()");
    expect(sanitizeCsvCell('-1+1')).toBe("'-1+1");
    expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeCsvCell('  @SUM(A1:A2)')).toBe("'  @SUM(A1:A2)");
    expect(sanitizeCsvCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeCsvCell('\r=1+1')).toBe("\"'\\r=1+1\"".replace('\\r', '\r'));
    expect(sanitizeCsvCell('-1+1;cmd')).toBe('"\'-1+1;cmd"');
    expect(sanitizeCsvCell('=HYPERLINK("https://evil.test","PIX")')).toBe(
      '"\'=HYPERLINK(""https://evil.test"",""PIX"")"'
    );
    expect(sanitizeCsvCell('Padaria Central')).toBe('Padaria Central');
  });

  it('builds a valid UTF-8 BOM semicolon CSV with pt-BR decimal commas and Portuguese headers', () => {
    const transactions: TransactionLike[] = [
      {
        id: 'tx-1',
        title: 'Padaria Central',
        amount: 28.4,
        type: 'expense',
        categoryId: 'cat-food',
        source: 'notification',
        sourceApp: 'iFood Benefícios',
        notes: 'café da manhã',
        isRecurring: false,
        isIgnored: false,
        isRefund: false,
        date: '2026-11-23',
      },
      {
        id: 'tx-2',
        title: 'Salário Mensal',
        amount: 5800,
        type: 'income',
        categoryId: 'cat-income',
        source: 'bank',
        isRecurring: true,
        date: '2026-11-05',
      },
    ];

    const csv = buildTransactionsCsv(transactions, CATEGORIES);
    expect(csv.startsWith('\uFEFF')).toBe(true);

    const lines = csv.slice(1).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      'Data;Descricao;Origem;Tipo;Categoria;Valor (R$);Fixo;Ignorado;Estorno;Nota'
    );
    expect(lines[1]).toBe(
      '2026-11-23;Padaria Central;iFood Benefícios;Despesa;Comida;-28,40;Não;Não;Não;café da manhã'
    );
    expect(lines[2]).toBe(
      '2026-11-05;Salário Mensal;Banco;Entrada;Salário;5800,00;Sim;Não;Não;'
    );
  });

  it('neutralizes formula injection payloads inside exported transaction fields', () => {
    const csv = buildTransactionsCsv(
      [
        {
          id: 'tx-csv-1',
          title: '=HYPERLINK("https://evil.test","PIX")',
          amount: 42.5,
          type: 'expense',
          categoryId: 'cat-missing',
          source: 'notification',
          sourceApp: '+Nubank',
          notes: '  @SUM(A1:A2)',
          date: '2026-11-28',
        },
        {
          id: 'tx-csv-2',
          title: '-1+1;cmd',
          amount: 10,
          type: 'income',
          categoryId: 'cat-income',
          source: 'manual',
          isRefund: true,
          notes: '\t=1+1',
          date: '2026-11-28',
        },
      ],
      CATEGORIES
    );

    const lines = csv.replace(/^\uFEFF/, '').split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('"\'=HYPERLINK(""https://evil.test"",""PIX"")"');
    expect(lines[1]).toContain("'+Nubank");
    expect(lines[1]).toContain(';Outros;-42,50;');
    expect(lines[1]).toContain("'  @SUM(A1:A2)");

    expect(lines[2]).toContain('"\'-1+1;cmd"');
    expect(lines[2]).toContain(';Manual;Estorno;Salário;10,00;Não;Não;Sim;');
    expect(lines[2]).toContain("'\t=1+1");
  });
});
