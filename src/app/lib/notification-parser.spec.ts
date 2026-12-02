import { describe, expect, it } from 'vitest';
import {
  buildNotificationIdempotencyKey,
  buildUserScopedTransactionId,
  extractCleanNotificationTitle,
  isDuplicateNotification,
  normalizeNotificationText,
  parseBankNotification,
} from './notification-parser';
import type { TransactionLike } from './domain-types';

describe('Notification Parser & Deduplication Engine (notification-parser.ts)', () => {
  it('normalizes text and cleans notification titles with app names and package prefixes', () => {
    expect(normalizeNotificationText('  Compra Aprovada no Cartão!  ')).toBe(
      'compra aprovada no cartao!'
    );
    expect(extractCleanNotificationTitle('Nubank', 'com.nu.production')).toBe('');
    expect(
      extractCleanNotificationTitle(
        'Nubank com.nu.production Compra no crédito aprovada',
        'Nubank'
      )
    ).toBe('Compra no crédito aprovada');
    expect(extractCleanNotificationTitle('Itaú: Compra aprovada', 'Itaú')).toBe(
      'Compra aprovada'
    );
    expect(
      extractCleanNotificationTitle('PADARIA CENTRAL', 'Google Wallet')
    ).toBe('PADARIA CENTRAL');
  });

  it('parses approved purchases from Nubank, Itaú, Inter, iFood Benefícios, and Google Wallet', () => {
    const nubank = parseBankNotification({
      app: 'Nubank',
      packageName: 'com.nu.production',
      text: 'Compra de R$ 64,90 APROVADA em IFOOD *RESTAURANTE para o cartão com final 4321.',
    });
    expect(nubank).not.toBeNull();
    expect(nubank?.amount).toBe(64.9);
    expect(nubank?.type).toBe('expense');
    expect(nubank?.sourceApp).toBe('Nubank');
    expect(nubank?.title).toBe('IFOOD *RESTAURANTE');

    const itau = parseBankNotification({
      app: 'Itaú',
      packageName: 'com.itau',
      text: 'Compra aprovada no cartão Itaú final 9012 de R$ 112,50 em DROGA RAIA.',
    });
    expect(itau).not.toBeNull();
    expect(itau?.sourceApp).toBe('Itaú');
    expect(itau?.amount).toBe(112.5);
    expect(itau?.title).toBe('DROGA RAIA');

    const inter = parseBankNotification({
      app: 'Inter',
      packageName: 'br.com.intermedium',
      text: 'Compra de R$ 30,00 aprovada em PADARIA BELA VISTA.',
    });
    expect(inter).not.toBeNull();
    expect(inter?.sourceApp).toBe('Banco Inter');
    expect(inter?.amount).toBe(30);
    expect(inter?.title).toBe('PADARIA BELA VISTA');

    const ifoodPurchase = parseBankNotification({
      app: 'iFood Benefícios',
      packageName: 'br.com.ifood.benefits',
      text: 'Compra aprovada de R$ 28,40 em PADARIA CENTRAL no cartão benefícios.',
    });
    expect(ifoodPurchase).not.toBeNull();
    expect(ifoodPurchase?.sourceApp).toBe('iFood Benefícios');
    expect(ifoodPurchase?.amount).toBe(28.4);
    expect(ifoodPurchase?.type).toBe('expense');
    expect(ifoodPurchase?.title).toBe('PADARIA CENTRAL');

    const ifoodRecharge = parseBankNotification({
      packageName: 'com.ifood.benefits',
      text: 'Você recebeu R$ 950,00 de crédito no seu cartão benefícios.',
    });
    expect(ifoodRecharge).not.toBeNull();
    expect(ifoodRecharge?.sourceApp).toBe('iFood Benefícios');
    expect(ifoodRecharge?.amount).toBe(950);
    expect(ifoodRecharge?.type).toBe('income');
    expect(ifoodRecharge?.title).toBe('Recarga iFood Benefícios');

    const walletTap = parseBankNotification({
      app: 'Google Wallet',
      packageName: 'com.google.android.apps.walletnfcrel',
      title: 'PADARIA CENTRAL',
      text: 'R$ 25,00 • Mastercard •••• 1234',
    });
    expect(walletTap).not.toBeNull();
    expect(walletTap?.sourceApp).toBe('Google Wallet');
    expect(walletTap?.type).toBe('expense');
    expect(walletTap?.amount).toBe(25);
    expect(walletTap?.title).toBe('PADARIA CENTRAL');
  });

  it('does not misclassify merchants containing "inter" or "caixa" as Banco Inter or Caixa', () => {
    const intermedica = parseBankNotification({
      app: 'Banco XP',
      packageName: 'com.xp.investimentos',
      text: 'Compra de R$ 180,00 aprovada em INTERMEDICA SAUDE.',
    });
    expect(intermedica).not.toBeNull();
    expect(intermedica?.sourceApp).toBe('Banco XP');

    const caixaAlta = parseBankNotification({
      app: 'Banco XP',
      packageName: 'com.xp.investimentos',
      text: 'Compra de R$ 55,00 aprovada em SUPERMERCADO CAIXA ALTA.',
    });
    expect(caixaAlta).not.toBeNull();
    expect(caixaAlta?.sourceApp).toBe('Banco XP');
  });

  it('parses outgoing and incoming PIX notifications (body and title-signaled)', () => {
    const pixOut = parseBankNotification({
      app: 'Nubank',
      text: 'Transferência de R$ 35,00 enviada via Pix para Padaria Pao Dourado.',
    });
    expect(pixOut).not.toBeNull();
    expect(pixOut?.amount).toBe(35);
    expect(pixOut?.type).toBe('expense');
    expect(pixOut?.title).toBe('PIX Enviado - Padaria Pao Dourado');

    const pixIn = parseBankNotification({
      app: 'Nubank',
      text: 'Você recebeu uma transferência de R$ 1.450,00 de Empresa Tech via Pix.',
    });
    expect(pixIn).not.toBeNull();
    expect(pixIn?.amount).toBe(1450);
    expect(pixIn?.type).toBe('income');
    expect(pixIn?.title).toBe('PIX Recebido - Empresa Tech');

    const titlePixIn = parseBankNotification({
      app: 'Nubank',
      packageName: 'com.nu.production',
      title: 'Pix recebido',
      text: 'R$ 200,00 de Ana Costa',
    });
    expect(titlePixIn).not.toBeNull();
    expect(titlePixIn?.type).toBe('income');
    expect(titlePixIn?.amount).toBe(200);
    expect(titlePixIn?.title).toBe('PIX Recebido - Ana Costa');

    const titlePurchase = parseBankNotification({
      app: 'Nubank',
      packageName: 'com.nu.production',
      title: 'Compra no crédito aprovada',
      text: 'R$ 49,90 em UBER *TRIP',
    });
    expect(titlePurchase).not.toBeNull();
    expect(titlePurchase?.type).toBe('expense');
    expect(titlePurchase?.amount).toBe(49.9);
    expect(titlePurchase?.title).toBe('UBER *TRIP');
  });

  it('marks refunds with isRefund=true and card bill payments with isIgnored=true', () => {
    const refund = parseBankNotification({
      app: 'Nubank',
      text: 'Estorno de R$ 64,90 em IFOOD *RESTAURANTE no cartão final 4321.',
    });
    expect(refund).not.toBeNull();
    expect(refund?.type).toBe('income');
    expect(refund?.isRefund).toBe(true);
    expect(refund?.isIgnored).toBe(false);
    expect(refund?.title).toBe('Estorno - IFOOD *RESTAURANTE');

    const billPayment = parseBankNotification({
      app: 'Nubank',
      text: 'Pagamento da fatura no valor de R$ 1.240,00 confirmado.',
    });
    expect(billPayment).not.toBeNull();
    expect(billPayment?.isIgnored).toBe(true);
    expect(billPayment?.title).toBe('Pagamento Fatura Nubank');
  });

  it('discards declined purchases, OTP codes, ads, coupons, bill reminders, scheduled pushes, and promotional cashback', () => {
    const noiseSamples = [
      // Declined & OTP
      { app: 'Nubank', text: 'Compra negada de R$ 89,90 em UBER *TRIP por saldo insuficiente.' },
      { app: 'Nubank', text: 'Seu código de verificação é 492810. R$ 0,00' },
      { app: 'Nubank', text: 'Use o OTP 883920 para confirmar R$ 150,00' },
      { app: 'Nubank', title: 'Compra negada', text: 'R$ 89,90 em UBER *TRIP' },
      // Ads & product offers
      { app: 'Nubank', text: 'Anúncio Nubank: novo cartão por R$ 9,00' },
      { app: 'Nubank', text: 'Peça seu novo cartão por apenas R$ 9,00!' },
      { app: 'Nubank', text: 'Cartão Ultravioleta por R$ 49,00/mês com benefícios exclusivos' },
      { app: 'Nubank', text: 'Seguro de vida a partir de R$ 9,00 por mês. Simule agora!' },
      // Discounts, coupons & promotional cashback
      { app: 'iFood Benefícios', text: 'Desconto de R$ 20,00 no iFood hoje!' },
      { app: 'Nubank', text: 'Você recebeu R$ 15,00 de desconto para usar no Nubank!' },
      { app: 'Nubank', text: 'Você recebeu um cupom de R$ 25,00 OFF para sua próxima compra!' },
      { app: 'Nubank', text: 'Compre com seu cartão e ganhe R$ 20,00 de cashback' },
      { app: 'Mercado Pago', text: 'Pague com Pix e ganhe R$ 10,00 de desconto!' },
      { app: 'Nubank', title: 'Desconto exclusivo', text: 'R$ 25,00 para usar hoje no app' },
      // Closed bill / reminders / scheduled / limits / loans / yield
      { app: 'Nubank', text: 'Sua fatura de R$ 1.240,00 fechou! Vence dia 10.' },
      { app: 'Nubank', text: 'Lembrete: sua fatura de R$ 1.240,00 vence amanhã.' },
      { app: 'Nubank', text: 'Parcele sua fatura de R$ 1.240,00 em até 12x de R$ 125,00' },
      { app: 'Nubank', text: 'Pix agendado de R$ 250,00 para amanhã.' },
      { app: 'Nubank', text: 'Débito automático de R$ 89,90 agendado para dia 10.' },
      { app: 'Nubank', text: 'Você tem R$ 10.000,00 de empréstimo pré-aprovado! Simule agora.' },
      { app: 'Nubank', text: 'Seu limite aumentou para R$ 6.000,00!' },
      { app: 'iFood Benefícios', text: 'Seu saldo disponível é de R$ 1.320,00' },
      { app: 'Nubank', text: 'Sua Caixinha rendeu R$ 14,20 este mês!' },
    ];

    for (const sample of noiseSamples) {
      expect(parseBankNotification(sample), `Should discard: ${sample.text}`).toBeNull();
    }
  });

  it('keeps genuine purchases with discount context and credited cashback', () => {
    const merchantWithDiscountWord = parseBankNotification({
      app: 'Nubank',
      text: 'Compra de R$ 49,90 aprovada em CLUBE DE DESCONTOS para o cartão final 1234.',
    });
    expect(merchantWithDiscountWord).not.toBeNull();
    expect(merchantWithDiscountWord?.amount).toBe(49.9);
    expect(merchantWithDiscountWord?.title).toBe('CLUBE DE DESCONTOS');

    const purchaseWithSecondaryDiscount = parseBankNotification({
      app: 'Nubank',
      text: 'Compra de R$ 25,00 aprovada em IFOOD *BURGER KING com R$ 5,00 de desconto.',
    });
    expect(purchaseWithSecondaryDiscount).not.toBeNull();
    expect(purchaseWithSecondaryDiscount?.amount).toBe(25);
    expect(purchaseWithSecondaryDiscount?.title).toBe('IFOOD *BURGER KING');

    const creditedCashback = parseBankNotification({
      app: 'Nubank',
      text: 'Cashback recebido de R$ 12,50 na sua conta.',
    });
    expect(creditedCashback).not.toBeNull();
    expect(creditedCashback?.type).toBe('income');
    expect(creditedCashback?.amount).toBe(12.5);

    const receivedCashback = parseBankNotification({
      app: 'Nubank',
      text: 'Você recebeu R$ 12,50 de cashback na sua conta.',
    });
    expect(receivedCashback).not.toBeNull();
    expect(receivedCashback?.type).toBe('income');
    expect(receivedCashback?.amount).toBe(12.5);
  });

  it('resolves postedAt timestamps in America/Sao_Paulo and rejects out-of-range postedAt', () => {
    const nowMs = Date.UTC(2026, 10, 24, 15, 0, 0);
    // 2026-11-24 01:30 UTC === 2026-11-23 22:30 BRT
    const lateEveningMs = Date.UTC(2026, 10, 24, 1, 30, 0);
    const parsed = parseBankNotification(
      {
        app: 'Nubank',
        text: 'Compra de R$ 42,00 aprovada em PADARIA NOITE.',
        postedAt: lateEveningMs,
      },
      nowMs
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.date).toBe('2026-11-23');
    expect(parsed?.postedAt).toBe(lateEveningMs);

    // Ancient timestamp (>90 days ago) falls back to nowMs
    const staleParsed = parseBankNotification(
      {
        app: 'Nubank',
        text: 'Compra de R$ 42,00 aprovada em PADARIA NOITE.',
        postedAt: nowMs - 120 * 86_400_000,
      },
      nowMs
    );
    expect(staleParsed?.postedAt).toBe(nowMs);
    expect(staleParsed?.date).toBe('2026-11-24');
  });

  it('builds deterministic 60s idempotency keys and user-scoped IDs', () => {
    const tsA = Date.UTC(2026, 10, 24, 15, 10, 5);
    const tsB = Date.UTC(2026, 10, 24, 15, 10, 42);
    const keyA = buildNotificationIdempotencyKey({
      amount: 64.9,
      title: 'IFOOD *RESTAURANTE',
      postedAt: tsA,
    });
    const keyB = buildNotificationIdempotencyKey({
      amount: 64.9,
      title: 'IFOOD *RESTAURANTE',
      postedAt: tsB,
    });

    expect(keyA).toBe(keyB);
    expect(keyA).toMatch(/^wh-fp-\d+-6490-ifoodrestauran$/);

    const userA = buildUserScopedTransactionId(keyA, 'a1b2c3d4-1111-2222-3333-444455556666');
    const userB = buildUserScopedTransactionId(keyA, 'f9e8d7c6-1111-2222-3333-444455556666');
    expect(userA.startsWith('tx-wh-a1b2c3d4-')).toBe(true);
    expect(userB.startsWith('tx-wh-f9e8d7c6-')).toBe(true);
    expect(userA).not.toBe(userB);
  });

  it('deduplicates within 90s, blocks Wallet+Bank double-pushes <=30s, and keeps distinct purchases', () => {
    const now = Date.UTC(2026, 10, 24, 15, 30, 0);
    const existing: TransactionLike[] = [
      {
        id: 'tx-1',
        title: 'IFOOD *BURGER KING',
        amount: 54.9,
        type: 'expense',
        date: '2026-11-24',
        categoryId: 'cat-food',
        source: 'notification',
        sourceApp: 'Nubank',
        createdAt: new Date(now - 15_000).toISOString(),
      },
      {
        id: 'tx-2',
        title: 'PIX Enviado - Joao Silva',
        amount: 20,
        type: 'expense',
        date: '2026-11-24',
        categoryId: 'cat-other',
        source: 'notification',
        sourceApp: 'Nubank',
        createdAt: new Date(now - 10_000).toISOString(),
      },
    ];

    // Exact fingerprint within 90s -> duplicate
    expect(
      isDuplicateNotification(
        {
          amount: 54.9,
          title: 'IFOOD *BURGER KING',
          sourceApp: 'Nubank',
          postedAt: now,
        },
        existing
      )
    ).toBe(true);

    // Same fingerprint outside 90s -> NOT duplicate
    expect(
      isDuplicateNotification(
        {
          amount: 54.9,
          title: 'IFOOD *BURGER KING',
          sourceApp: 'Nubank',
          postedAt: now + 120_000,
        },
        existing
      )
    ).toBe(false);

    // Distinct same-amount PIX to a different recipient 10s later -> NOT duplicate
    expect(
      isDuplicateNotification(
        {
          amount: 20,
          title: 'PIX Enviado - Maria Oliveira',
          sourceApp: 'Nubank',
          postedAt: now,
        },
        existing
      )
    ).toBe(false);

    // Cross-app Google Wallet + Nubank push <=30s -> duplicate
    expect(
      isDuplicateNotification(
        {
          amount: 20,
          title: 'Pagamento aproximacao',
          sourceApp: 'Google Wallet',
          postedAt: now - 2_000,
        },
        existing
      )
    ).toBe(true);

    // Cross-app Samsung Wallet + Nubank push <=30s -> duplicate
    expect(
      isDuplicateNotification(
        {
          amount: 54.9,
          title: 'Compra por aproximacao',
          sourceApp: 'Samsung Wallet',
          postedAt: now,
        },
        existing
      )
    ).toBe(true);
  });
});
