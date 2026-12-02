import { describe, expect, it } from 'vitest';
import { buildTransactionsCsv } from './csv-export';
import {
  decodeStatementBuffer,
  parseStatementContent,
  parseStatementWithMetadata,
  reconcileStatementRows,
} from './statement-importer';
import type { CategoryLike, TransactionLike } from './domain-types';

const TEST_CATEGORIES: CategoryLike[] = [
  { id: 'cat-food', name: 'Comida', type: 'expense' },
  { id: 'cat-transport', name: 'Transporte', type: 'expense' },
  { id: 'cat-subs', name: 'Assinaturas', type: 'expense' },
  { id: 'cat-health', name: 'Saúde', type: 'expense' },
  { id: 'cat-income', name: 'Entradas', type: 'income' },
  { id: 'cat-other', name: 'Outros', type: 'both' },
];

describe('Bank Statement Importer & Reconciler (statement-importer.ts)', () => {
  it('decodes UTF-8 buffers and falls back to Windows-1252 for Latin-1 bank exports', () => {
    const utf8Bytes = new TextEncoder().encode('Transferência recebida - Açaí');
    expect(decodeStatementBuffer(utf8Bytes.buffer)).toBe('Transferência recebida - Açaí');

    // "Transferência - Débito" in Windows-1252 bytes: ê=0xEA, é=0xE9
    const win1252Bytes = new Uint8Array([
      0x54, 0x72, 0x61, 0x6e, 0x73, 0x66, 0x65, 0x72, 0xea, 0x6e, 0x63, 0x69, 0x61,
      0x20, 0x2d, 0x20, 0x44, 0xe9, 0x62, 0x69, 0x74, 0x6f,
    ]);
    expect(decodeStatementBuffer(win1252Bytes.buffer)).toBe('Transferência - Débito');
  });

  it('parses XML OFX statements (Nubank COMPE 0260), cleans PIX memos, and auto-ignores bill payments', () => {
    const ofxSample = `OFXHEADER:100
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<BANKACCTFROM><BANKID>0260</BANKID></BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261120143000[-3:BRT]
<TRNAMT>-45.90
<FITID>nu-fit-001
<MEMO>Transferência enviada pelo Pix - PADARIA CENTRAL - •••.123.456-•• - Banco Itaú
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261121090000[-3:BRT]
<TRNAMT>-1.85
<FITID>nu-fit-002
<MEMO>IOF Compra Internacional
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261122100000[-3:BRT]
<TRNAMT>-1240.00
<FITID>nu-fit-003
<MEMO>Pagamento de fatura
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261122120000[-3:BRT]
<TRNAMT>3500.00
<FITID>nu-fit-004
<MEMO>Transferência recebida pelo Pix - EMPRESA TECH LTDA - 12.345.678/0001-99
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;

    const meta = parseStatementWithMetadata(ofxSample, { fileName: 'NU_nov2026.ofx' });
    expect(meta.format).toBe('OFX');
    expect(meta.detectedBank).toBe('Nubank');
    expect(meta.rows).toHaveLength(4);

    expect(meta.rows[0]).toMatchObject({
      title: 'PIX Enviado - PADARIA CENTRAL',
      amount: 45.9,
      type: 'expense',
      date: '2026-11-20',
      sourceApp: 'Nubank',
    });
    expect(meta.rows[1]).toMatchObject({
      title: 'IOF Compra Internacional',
      amount: 1.85,
      type: 'expense',
    });
    expect(meta.rows[2]).toMatchObject({
      title: 'Pagamento Fatura Nubank',
      isIgnored: true,
    });
    expect(meta.rows[3]).toMatchObject({
      title: 'PIX Recebido - EMPRESA TECH LTDA',
      type: 'income',
      amount: 3500,
    });
  });

  it('parses SGML OFX files without closing </STMTTRN> tags and detects credit card refunds', () => {
    const sgmlOfx = `OFXHEADER:100
<OFX>
<CREDITCARDMSGSRSV1>
<CCSTMTTRNRS>
<CCSTMTRS>
<BANKID>0341
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261118120000
<TRNAMT>-89.90
<FITID>itau-001
<MEMO>UBER *TRIP
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261119120000
<TRNAMT>89.90
<FITID>itau-002
<MEMO>UBER *TRIP
</BANKTRANLIST>
</CCSTMTRS>
</CCSTMTTRNRS>
</CREDITCARDMSGSRSV1>
</OFX>`;

    const rows = parseStatementContent(sgmlOfx, { fileName: 'itau.qfx' });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      sourceApp: 'Itaú',
      type: 'expense',
      amount: 89.9,
      isRefund: false,
      format: 'OFX',
    });
    expect(rows[1]).toMatchObject({
      sourceApp: 'Itaú',
      type: 'income',
      amount: 89.9,
      isRefund: true,
      title: 'Estorno - UBER *TRIP',
    });
  });

  it('parses Nubank credit card CSV, Nubank account CSV, and Banco Inter CSV with banner rows', () => {
    const nubankCardCsv = [
      'date,title,amount',
      '2026-11-18,Uber *Trip,32.40',
      '2026-11-19,Estorno Uber *Trip,-32.40',
      '2026-11-20,Pagamento recebido,-1500.00',
    ].join('\n');

    const cardRows = parseStatementContent(nubankCardCsv, {
      fileName: 'Nubank_2026-11.csv',
    });
    expect(cardRows).toHaveLength(3);
    expect(cardRows[0]).toMatchObject({
      sourceApp: 'Nubank',
      type: 'expense',
      amount: 32.4,
      isCreditCardStatement: true,
    });
    expect(cardRows[1]).toMatchObject({
      type: 'income',
      isRefund: true,
      amount: 32.4,
    });
    expect(cardRows[2]).toMatchObject({
      isIgnored: true,
      amount: 1500,
    });

    // Forced account mode inverts the card heuristic when requested
    const accountOverrideRows = parseStatementContent(
      'Data;Descrição;Valor\n20/11/2026;Padaria Central;45,90',
      { mode: 'card', bankOverride: 'Itaú' }
    );
    expect(accountOverrideRows[0]).toMatchObject({
      type: 'expense',
      amount: 45.9,
      sourceApp: 'Itaú',
    });

    const interCsv = [
      'Extrato Conta Corrente',
      'Conta;12345678-9',
      'Período;01/11/2026 a 24/11/2026',
      'Data Lançamento;Histórico;Descrição;Valor;Saldo',
      '20/11/2026;Compra no débito;DROGA RAIA;-64,90;1.200,00',
      '21/11/2026;Pix recebido;CLIENTE ABC;500,00;1.700,00',
    ].join('\n');

    const interRows = parseStatementContent(interCsv, {
      fileName: 'extrato-inter-nov.csv',
    });
    expect(interRows).toHaveLength(2);
    expect(interRows[0]).toMatchObject({
      sourceApp: 'Banco Inter',
      date: '2026-11-20',
      amount: 64.9,
      type: 'expense',
      title: 'DROGA RAIA',
    });
    expect(interRows[1]).toMatchObject({
      sourceApp: 'Banco Inter',
      date: '2026-11-21',
      amount: 500,
      type: 'income',
      title: 'PIX Recebido - CLIENTE ABC',
    });
  });

  it('reconciles rows into new, reconciled (±2 days), and duplicate buckets accurately', () => {
    const csv = [
      'Data,Valor,Identificador,Descrição',
      '20/11/2026,-45.90,uuid-1,Transferência enviada pelo Pix - PADARIA CENTRAL',
      '22/11/2026,-32.40,uuid-2,UBER *TRIP SAO PAULO',
      '21/11/2026,-1.85,uuid-3,IOF Compra Internacional',
      '22/11/2026,-29.90,uuid-4,SPOTIFY PREMIUM',
      '25/11/2026,-32.40,uuid-5,UBER *TRIP SAO PAULO',
    ].join('\n');

    const rows = parseStatementContent(csv, { fileName: 'NU_conta.csv' });

    const existing: TransactionLike[] = [
      {
        id: 'tx-wh-1',
        externalId: 'wh-1',
        title: 'PIX Enviado - Padaria Central',
        amount: 45.9,
        type: 'expense',
        categoryId: 'cat-food',
        needsReview: false,
        source: 'notification',
        sourceApp: 'Nubank',
        date: '2026-11-20', // exact date match
      },
      {
        id: 'tx-wh-2',
        externalId: 'wh-2',
        title: 'UBER *TRIP',
        amount: 32.4,
        type: 'expense',
        categoryId: 'cat-transport',
        needsReview: false,
        source: 'notification',
        sourceApp: 'Nubank',
        date: '2026-11-20', // within ±2 days of 2026-11-22
      },
      {
        id: 'tx-stmt-nubank-uuid4',
        externalId: 'stmt-nubank-uuid4',
        title: 'SPOTIFY PREMIUM',
        amount: 29.9,
        type: 'expense',
        categoryId: 'cat-subs',
        needsReview: false,
        source: 'import',
        sourceApp: 'Nubank',
        reconciled: true,
        date: '2026-11-22',
      },
    ];

    const preview = reconcileStatementRows(rows, existing, TEST_CATEGORIES, []);

    expect(preview.format).toBe('CSV');
    expect(preview.detectedBank).toBe('Nubank');
    expect(preview.reconciledItems).toHaveLength(2);
    expect(preview.reconciledItems[0].matchedTransactionId).toBe('tx-wh-1');
    expect(preview.reconciledItems[1].matchedTransactionId).toBe('tx-wh-2');

    expect(preview.duplicateItems).toHaveLength(1);
    expect(preview.duplicateItems[0].row.externalId).toBe('stmt-nubank-uuid4');

    // uuid-3 (IOF) + uuid-5 (Uber 5 days later -> outside ±2d window) are new
    expect(preview.newItems).toHaveLength(2);
    expect(preview.newItems[0].row.title).toBe('IOF Compra Internacional');
    expect(preview.newItems[1].row.title).toBe('UBER *TRIP SAO PAULO');
    expect(preview.newItems[1].categoryName).toBe('Transporte');
    expect(preview.totalNewExpense).toBe(34.25);
    expect(preview.totalNewIncome).toBe(0);
  });

  it('round-trips CSV exported by buildTransactionsCsv cleanly', () => {
    const exported = buildTransactionsCsv(
      [
        {
          id: 'tx-1',
          title: 'Padaria Central',
          amount: 28.4,
          type: 'expense',
          date: '2026-11-23',
          categoryId: 'cat-food',
          source: 'notification',
          sourceApp: 'iFood Benefícios',
        },
        {
          id: 'tx-2',
          title: 'Freelance Dev',
          amount: 1200,
          type: 'income',
          date: '2026-11-24',
          categoryId: 'cat-income',
          source: 'manual',
          sourceApp: 'Manual',
        },
      ],
      TEST_CATEGORIES
    );

    const parsed = parseStatementContent(exported, { fileName: 'bgd-cash.csv' });
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      title: 'Padaria Central',
      amount: 28.4,
      type: 'expense',
      sourceApp: 'iFood Benefícios',
      categoryHint: 'Comida',
    });
    expect(parsed[1]).toMatchObject({
      title: 'Freelance Dev',
      amount: 1200,
      type: 'income',
      sourceApp: 'Manual',
    });
  });

  it('supports tab-delimited CSV, separate Debit/Credit columns, 1-to-1 reconciliation, and autoClassify: false', () => {
    const tabSplitCsv = [
      'Data\tDescrição\tDébito\tCrédito',
      '20/11/2026\tPADARIA CENTRAL\t18,50\t',
      '20/11/2026\tPADARIA CENTRAL\t18,50\t',
      '21/11/2026\tPIX RECEBIDO FREELA\t\t300,00',
    ].join('\n');

    const rows = parseStatementContent(tabSplitCsv, { bankOverride: 'Bradesco' });
    expect(rows).toHaveLength(3);
    expect(rows[0].type).toBe('expense');
    expect(rows[0].amount).toBe(18.5);
    expect(rows[1].externalId).not.toBe(rows[0].externalId);
    expect(rows[2].type).toBe('income');
    expect(rows[2].amount).toBe(300);

    // Only ONE existing transaction of R$ 18,50 -> only the first row reconciles, second stays 'new'
    const existing: TransactionLike[] = [
      {
        id: 'tx-single',
        title: 'Padaria Central',
        amount: 18.5,
        type: 'expense',
        date: '2026-11-20',
        categoryId: 'cat-food',
        source: 'notification',
        sourceApp: 'Bradesco',
      },
    ];

    const learnedRules = [
      {
        id: 'rule-padaria',
        keyword: 'padaria central',
        categoryId: 'cat-other',
        confidence: 0.98,
        hitCount: 4,
        updatedAt: '2026-11-19T12:00:00.000Z',
      },
    ];

    const preview = reconcileStatementRows(
      rows,
      existing,
      TEST_CATEGORIES,
      learnedRules,
      false
    );

    expect(preview.reconciledItems).toHaveLength(1);
    expect(preview.newItems).toHaveLength(2);
    // With autoClassify: false, learned rule to cat-other is ignored -> falls back to keyword Comida with needsReview: true
    expect(preview.newItems[0].categoryName).toBe('Comida');
    expect(preview.newItems[0].needsReview).toBe(true);
    expect(preview.totalNewExpense).toBe(18.5);
    expect(preview.totalNewIncome).toBe(300);
  });
});
