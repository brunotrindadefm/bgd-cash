import { describe, expect, it } from 'vitest';
import {
  BUILTIN_KEYWORD_MAP,
  classifyTransaction,
  extractMerchantKey,
  getBuiltinCategoryRedirects,
  getBuiltinKeywordList,
  normalizeClassifierText,
} from './classifier';
import type { CategoryLike, ClassificationRuleLike } from './domain-types';

const KASHI_CATEGORIES: CategoryLike[] = [
  { id: 'cat-food', name: 'Comida', type: 'expense' },
  { id: 'cat-market', name: 'Mercado', type: 'expense' },
  { id: 'cat-transport', name: 'Transporte', type: 'expense' },
  { id: 'cat-housing', name: 'Moradia', type: 'expense' },
  { id: 'cat-subs', name: 'Assinaturas', type: 'expense' },
  { id: 'cat-health', name: 'Saúde', type: 'expense' },
  { id: 'cat-leisure', name: 'Lazer', type: 'expense' },
  { id: 'cat-shopping', name: 'Compras', type: 'expense' },
  { id: 'cat-income', name: 'Entradas', type: 'income' },
  { id: 'cat-other', name: 'Outros', type: 'both' },
];

const BGD_NATIVE_CATEGORIES: CategoryLike[] = [
  {
    id: 'cat-food',
    name: 'Comida',
    type: 'expense',
    keywords: ['lanche', 'cafeteria artesanal'],
  },
  { id: 'cat-market', name: 'Mercado', type: 'expense' },
  { id: 'cat-transport', name: 'Transporte', type: 'expense' },
  { id: 'cat-housing', name: 'Moradia', type: 'expense' },
  { id: 'cat-subs', name: 'Assinaturas', type: 'expense' },
  { id: 'cat-health', name: 'Saúde', type: 'expense' },
  { id: 'cat-leisure', name: 'Lazer', type: 'expense' },
  { id: 'cat-shopping', name: 'Compras', type: 'expense' },
  { id: 'cat-salary', name: 'Salário', type: 'income' },
  { id: 'cat-extra', name: 'Renda Extra', type: 'income' },
  { id: 'cat-other', name: 'Outros', type: 'both' },
];

describe('4-Layer Classification Engine (classifier.ts)', () => {
  it('normalizes text while preserving asterisks (*)', () => {
    expect(normalizeClassifierText('  PIX Enviado - São Paulo Pão & Café! ')).toBe(
      'pix enviado sao paulo pao cafe'
    );
    expect(normalizeClassifierText('99*CORRIDA BH')).toBe('99*corrida bh');
  });

  it('extracts clean merchant keys removing prefixes, installments, dates, and short noise tokens', () => {
    expect(extractMerchantKey('PIX Enviado - Padaria Pao Dourado')).toBe(
      'padaria pao dourado'
    );
    expect(extractMerchantKey('Estorno - IFOOD *BURGER KING')).toBe(
      'ifood *burger king'
    );
    expect(extractMerchantKey('Compra Cartao MERCADO LIVRE 2/12 20/11')).toBe(
      'mercado livre'
    );
    expect(extractMerchantKey('Débito Automático CEMIG Parcela 3/10 15/11/2026')).toBe(
      'cemig'
    );
    expect(extractMerchantKey('TED EMPRESA TECH LTDA SAO PAULO BR')).toBe(
      'empresa tech ltda'
    );
  });

  it('exposes 300+ built-in Brazilian keywords for Settings UI display', () => {
    const list = getBuiltinKeywordList();
    expect(list.length).toBeGreaterThanOrEqual(300);
    expect(Object.keys(BUILTIN_KEYWORD_MAP)).toContain('Comida');
    expect(Object.keys(BUILTIN_KEYWORD_MAP)).toContain('Mercado');

    const grouped = getBuiltinCategoryRedirects(BGD_NATIVE_CATEGORIES);
    expect(grouped.find((g) => g.categoryName === 'Salário')?.matchedCategory?.id).toBe(
      'cat-salary'
    );
    expect(
      grouped.find((g) => g.categoryName === 'Renda Extra')?.matchedCategory?.id
    ).toBe('cat-extra');
  });

  it('Layer 1: prioritizes learned user memory rules (sorted by hitCount desc) over built-in dictionary', () => {
    const rules: ClassificationRuleLike[] = [
      {
        id: 'rule-low',
        keyword: 'padaria',
        categoryId: 'cat-market',
        confidence: 0.98,
        hitCount: 1,
        updatedAt: '2026-11-20T10:00:00.000Z',
      },
      {
        id: 'rule-high',
        keyword: 'padaria central',
        categoryId: 'cat-leisure',
        confidence: 0.98,
        hitCount: 5,
        updatedAt: '2026-11-22T10:00:00.000Z',
      },
    ];

    const result = classifyTransaction({
      description: 'Padaria Central Savassi',
      type: 'expense',
      categories: KASHI_CATEGORIES,
      rules,
    });

    expect(result.categoryId).toBe('cat-leisure');
    expect(result.reason).toBe('memory');
    expect(result.confidence).toBe(0.98);
    expect(result.needsReview).toBe(false);
    expect(result.matchedKeyword).toBe('padaria central');
  });

  it('Layer 2: resolves 99* vs 99food, longest keyword wins, and respects <=3 char word boundaries', () => {
    expect(
      classifyTransaction({
        description: '99*CORRIDA BH',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      })
    ).toMatchObject({
      categoryName: 'Transporte',
      reason: 'keyword',
      confidence: 0.92,
      needsReview: true,
    });

    expect(
      classifyTransaction({
        description: '99*FOOD BELO HORIZONTE',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      })
    ).toMatchObject({
      categoryName: 'Comida',
      reason: 'keyword',
      needsReview: true,
    });

    expect(
      classifyTransaction({
        description: '99Food Pedido 123',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      }).categoryName
    ).toBe('Comida');

    expect(
      classifyTransaction({
        description: 'UBER *EATS SAO PAULO',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      }).categoryName
    ).toBe('Comida');

    expect(
      classifyTransaction({
        description: 'Amazon Prime Video',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      }).categoryName
    ).toBe('Assinaturas');

    expect(
      classifyTransaction({
        description: 'SUPERNOSSO SAVASSI',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      }).categoryName
    ).toBe('Mercado');

    // <= 3 char word boundary guards: must NOT falsely match substrings inside other words
    expect(
      classifyTransaction({
        description: 'Bom Dia Presentes XYZ',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      }).reason
    ).toBe('fallback');

    expect(
      classifyTransaction({
        description: 'BARBARA BOUTIQUE',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      }).reason
    ).toBe('fallback');

    expect(
      classifyTransaction({
        description: 'EBOOK STORE MAXIMO',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      }).reason
    ).toBe('fallback');

    // <= 3 char keywords SHOULD match whole words
    expect(
      classifyTransaction({
        description: 'BAR DO ZE',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      }).categoryName
    ).toBe('Lazer');

    expect(
      classifyTransaction({
        description: 'BK CENTRO',
        type: 'expense',
        categories: KASHI_CATEGORIES,
        rules: [],
      }).categoryName
    ).toBe('Comida');

    // Custom CategoryLike.keywords also participate in Layer 2
    expect(
      classifyTransaction({
        description: 'Cafeteria Artesanal Mineira',
        type: 'expense',
        categories: BGD_NATIVE_CATEGORIES,
        rules: [],
      })
    ).toMatchObject({
      categoryId: 'cat-food',
      reason: 'keyword',
      confidence: 0.92,
      needsReview: true,
    });
  });

  it('resolves aliases for both BGD Cash native categories (Salário, Renda Extra), Kashi (Entradas), and renamed categories', () => {
    expect(
      classifyTransaction({
        description: 'TED SALARIO EMPRESA LTDA',
        type: 'income',
        categories: BGD_NATIVE_CATEGORIES,
        rules: [],
      }).categoryName
    ).toBe('Salário');

    expect(
      classifyTransaction({
        description: 'PIX Recebido - Freelance UI',
        type: 'income',
        categories: BGD_NATIVE_CATEGORIES,
        rules: [],
      }).categoryName
    ).toBe('Renda Extra');

    expect(
      classifyTransaction({
        description: 'Recarga iFood Benefícios',
        type: 'income',
        categories: KASHI_CATEGORIES,
        rules: [],
      }).categoryName
    ).toBe('Entradas');

    const renamed: CategoryLike[] = KASHI_CATEGORIES.map((c) => {
      if (c.name === 'Mercado') return { ...c, name: 'Supermercado' };
      if (c.name === 'Comida') return { ...c, name: 'Alimentação' };
      return c;
    });
    expect(
      classifyTransaction({
        description: 'SUPERNOSSO BH',
        type: 'expense',
        categories: renamed,
        rules: [],
      }).categoryName
    ).toBe('Supermercado');
    expect(
      classifyTransaction({
        description: '99Food Delivery',
        type: 'expense',
        categories: renamed,
        rules: [],
      }).categoryName
    ).toBe('Alimentação');
  });

  it('enforces income vs expense compatibility while allowing expense categories on refunds (isRefund)', () => {
    // Normal income mentioning iFood should NOT map to expense-only Comida
    const normalIncome = classifyTransaction({
      description: 'Recarga iFood Benefícios',
      type: 'income',
      isRefund: false,
      categories: KASHI_CATEGORIES,
      rules: [],
    });
    expect(normalIncome.categoryName).toBe('Entradas');

    // Refund income SHOULD match original expense category (Comida)
    const refundIncome = classifyTransaction({
      description: 'Estorno - IFOOD *BURGER KING',
      type: 'income',
      isRefund: true,
      categories: KASHI_CATEGORIES,
      rules: [],
    });
    expect(refundIncome.categoryName).toBe('Comida');

    // Expense mentioning "Salario" or "Recarga" should NOT map to income-only Salário/Renda Extra
    const expenseWithIncomeWord = classifyTransaction({
      description: 'Recarga Celular Vivo',
      type: 'expense',
      categories: BGD_NATIVE_CATEGORIES,
      rules: [],
    });
    expect(expenseWithIncomeWord.categoryId).not.toBe('cat-extra');
    expect(expenseWithIncomeWord.categoryId).not.toBe('cat-salary');
  });

  it('Layer 3 & Layer 4: matches custom category names (>=3 chars) and falls back to Outros', () => {
    const customCategories: CategoryLike[] = [
      ...KASHI_CATEGORIES,
      { id: 'cat-petshop', name: 'Petshop', type: 'expense' },
    ];

    const nameMatch = classifyTransaction({
      description: 'Banho e Tosa Petshop Amigo Fiel',
      type: 'expense',
      categories: customCategories,
      rules: [],
    });
    expect(nameMatch).toMatchObject({
      categoryId: 'cat-petshop',
      categoryName: 'Petshop',
      confidence: 0.85,
      reason: 'category-name',
      needsReview: true,
    });

    const fallback = classifyTransaction({
      description: 'Estabelecimento XYZ 98765',
      type: 'expense',
      categories: KASHI_CATEGORIES,
      rules: [],
    });
    expect(fallback).toMatchObject({
      categoryName: 'Outros',
      confidence: 0.35,
      reason: 'fallback',
      needsReview: true,
    });

    const emptyDesc = classifyTransaction({
      description: '   ',
      type: 'expense',
      categories: KASHI_CATEGORIES,
      rules: [],
    });
    expect(emptyDesc).toMatchObject({
      categoryName: 'Outros',
      confidence: 0.2,
      reason: 'fallback',
      needsReview: true,
    });
  });

  it('respects autoClassify: false by skipping Layer 1 learned rules and keeping needsReview=true', () => {
    const rules: ClassificationRuleLike[] = [
      {
        id: 'rule-1',
        keyword: 'padaria central',
        categoryId: 'cat-leisure',
        confidence: 0.98,
        hitCount: 10,
        updatedAt: '2026-11-22T10:00:00.000Z',
      },
    ];

    const result = classifyTransaction({
      description: 'Padaria Central',
      type: 'expense',
      categories: KASHI_CATEGORIES,
      rules,
      autoClassify: false,
    });

    expect(result.reason).toBe('keyword');
    expect(result.categoryName).toBe('Comida');
    expect(result.needsReview).toBe(true);
  });
});
