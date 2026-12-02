import {
  isValidPostedAt,
  roundCurrency,
  toSaoPauloDateString,
} from './currency';
import type {
  NotificationInput,
  ParsedNotification,
  TransactionLike,
  TransactionType,
} from './domain-types';

const WALLET_SOURCE_APPS = new Set(['Google Wallet', 'Samsung Wallet']);

const KNOWN_APP_NAME_TOKENS = [
  'ifood beneficios',
  'nu pagamentos',
  'nubank',
  'banco inter',
  'banco itau',
  'banco do brasil',
  'caixa economica',
  'caixa tem',
  'mercado pago',
  'mercadopago',
  'btg pactual',
  'btgpactual',
  'c6 bank',
  'c6bank',
  'google wallet',
  'google pay',
  'carteira do google',
  'samsung wallet',
  'samsung pay',
  'bradesco',
  'santander',
  'picpay',
  'pagbank',
  'pagseguro',
  'itau',
  'inter',
  'caixa',
];

const GENERIC_DEDUP_TOKENS = new Set([
  'pix',
  'enviado',
  'recebido',
  'compra',
  'aprovada',
  'aprovado',
  'pagamento',
  'transferencia',
  'debito',
  'credito',
  'cartao',
  'estorno',
  'fatura',
  'valor',
  'para',
  'pelo',
  'com',
]);

const PACKAGE_NAME_REGEX = /\b[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){2,}\b/gi;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Normalizes notification text by lowercasing, stripping diacritics, and collapsing whitespace.
 */
export function normalizeNotificationText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Cleans a raw notification title by removing Android package names and redundant app-name prefixes.
 */
export function extractCleanNotificationTitle(
  rawTitle: string,
  appOrPackage?: string
): string {
  if (!rawTitle?.trim()) return '';

  let cleaned = rawTitle.trim().normalize('NFC');
  // Remove Android package names (e.g. com.nu.production, br.com.ifood.benefits)
  cleaned = cleaned.replace(PACKAGE_NAME_REGEX, ' ');

  if (appOrPackage?.trim()) {
    const appLabel = appOrPackage
      .trim()
      .normalize('NFC')
      .replace(PACKAGE_NAME_REGEX, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (appLabel) {
      const labelRegex = new RegExp(
        `^\\s*${escapeRegExp(appLabel)}(?=$|[\\s:\\-|•])[:\\-\\s|•]*`,
        'i'
      );
      cleaned = cleaned.replace(labelRegex, ' ');
    }
  }

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  const normalized = normalizeNotificationText(cleaned);
  if (!normalized) return '';

  for (const appName of KNOWN_APP_NAME_TOKENS) {
    if (normalized === appName) {
      return '';
    }
    if (
      normalized.startsWith(`${appName} `) ||
      normalized.startsWith(`${appName}:`) ||
      normalized.startsWith(`${appName}-`)
    ) {
      return cleaned.slice(appName.length).replace(/^[:\-\s|•]+/, '').trim();
    }
  }

  return cleaned;
}

/**
 * Detects the canonical Brazilian bank, benefits card, or digital wallet source app name.
 * Priority: iFood Benefícios -> Nubank -> major BR banks (word boundaries) -> digital wallets.
 */
export function detectSourceApp(
  text: string,
  app?: string,
  packageName?: string,
  title?: string
): string {
  const appHeader = [app, packageName].filter(Boolean).join(' ').toLowerCase();
  const combined = [appHeader, title?.toLowerCase(), text.toLowerCase()]
    .filter(Boolean)
    .join(' ');

  // 1. iFood Benefícios (VR / VA / Cartão Benefícios) — check before generic food/bank keywords
  if (
    combined.includes('ifood benefícios') ||
    combined.includes('ifood beneficios') ||
    combined.includes('br.com.ifood.benefits') ||
    combined.includes('com.ifood.benefits') ||
    combined.includes('benefícios ifood') ||
    combined.includes('beneficios ifood') ||
    combined.includes('cartão benefícios') ||
    combined.includes('cartao beneficios') ||
    combined.includes('vale refeição') ||
    combined.includes('vale refeicao') ||
    combined.includes('vale alimentação') ||
    combined.includes('vale alimentacao')
  ) {
    return 'iFood Benefícios';
  }

  // 2. Nubank
  if (
    combined.includes('nubank') ||
    combined.includes('com.nu.production') ||
    combined.includes('nu pagamentos') ||
    combined.includes('nucartão') ||
    combined.includes('nucartao') ||
    combined.includes('nuconta') ||
    combined.includes('roxinho')
  ) {
    return 'Nubank';
  }

  // 3. Other Brazilian banks & wallets (strict word/package checks avoid merchant false positives)
  if (
    appHeader.includes('com.itau') ||
    /(?:^|[\s:.,\-/(])(itau|itaú|personnalite|iti)(?=$|[\s:.,\-/)])/.test(appHeader) ||
    /\b(banco\s+ita[uú]|cart[aã]o\s+ita[uú]|ita[uú]\s+unibanco|personnalite)\b/.test(combined)
  ) {
    return 'Itaú';
  }
  if (
    appHeader.includes('br.com.intermedium') ||
    /\binter\b/.test(appHeader) ||
    /\bbanco\s+inter\b/.test(combined)
  ) {
    return 'Banco Inter';
  }
  if (appHeader.includes('com.bradesco') || /\bbradesco\b/.test(combined)) {
    return 'Bradesco';
  }
  if (appHeader.includes('com.santander') || /\bsantander\b/.test(combined)) {
    return 'Santander';
  }
  if (
    appHeader.includes('com.c6bank') ||
    /\b(c6\s*bank|c6bank)\b/.test(combined) ||
    /\bc6\b/.test(appHeader)
  ) {
    return 'C6 Bank';
  }
  if (
    appHeader.includes('br.com.bb.android') ||
    combined.includes('banco do brasil') ||
    combined.includes('ourocard')
  ) {
    return 'Banco do Brasil';
  }
  if (
    appHeader.includes('br.com.gabba.caixa') ||
    /\bcaixa\b/.test(appHeader) ||
    combined.includes('caixa econômica') ||
    combined.includes('caixa economica') ||
    combined.includes('caixa tem')
  ) {
    return 'Caixa';
  }
  if (
    appHeader.includes('com.mercadopago.wallet') ||
    combined.includes('mercado pago') ||
    combined.includes('mercadopago')
  ) {
    return 'Mercado Pago';
  }
  if (appHeader.includes('com.picpay') || /\bpicpay\b/.test(combined)) {
    return 'PicPay';
  }
  if (
    appHeader.includes('com.btg.pactual') ||
    combined.includes('btg pactual') ||
    combined.includes('btgpactual') ||
    /\bbtg\b/.test(appHeader)
  ) {
    return 'BTG Pactual';
  }
  if (
    combined.includes('walletnfcrel') ||
    combined.includes('google pay') ||
    combined.includes('google wallet') ||
    combined.includes('carteira do google')
  ) {
    return 'Google Wallet';
  }
  if (
    combined.includes('samsung pay') ||
    combined.includes('samsung wallet') ||
    combined.includes('com.samsung.android.spay')
  ) {
    return 'Samsung Wallet';
  }

  return app?.trim() || packageName?.trim() || 'Notificação';
}

function parseNotificationAmount(text: string): number | null {
  const brlMatch = text.match(/(?:R\$|BRL)\s*([\d.]+,\d{2}|\d+(?:\.\d{2})?)/i);
  const raw = brlMatch?.[1];
  if (!raw) return null;

  if (raw.includes(',')) {
    const normalized = raw.replace(/\./g, '').replace(',', '.');
    const val = parseFloat(normalized);
    return Number.isNaN(val) || val <= 0 ? null : roundCurrency(val);
  }

  const val = parseFloat(raw);
  return Number.isNaN(val) || val <= 0 ? null : roundCurrency(val);
}

// Step 1: Declined purchases, blocked cards, and OTP / security alerts
function isDeclinedOrSecurityNotification(normalizedText: string): boolean {
  const declinedPatterns = [
    'compra negada',
    'transacao negada',
    'pagamento negado',
    'pix negado',
    'saque negado',
    'debito negado',
    'compra recusada',
    'transacao recusada',
    'pagamento recusado',
    'debito recusado',
    'nao autorizada',
    'nao autorizado',
    'nao aprovada',
    'nao aprovado',
    'nao concluida',
    'nao concluido',
    'nao efetivada',
    'nao efetivado',
    'nao realizada',
    'nao realizado',
    'tentativa de compra',
    'tentativa de pagamento',
    'tentativa de transacao',
    'tentativa de debito',
    'saldo insuficiente',
    'limite insuficiente',
    'sem limite suficiente',
    'sem saldo suficiente',
    'cartao bloqueado',
    'conta bloqueada',
    'cartao temporariamente bloqueado',
    'codigo de verificacao',
    'codigo de seguranca',
    'token de seguranca',
    'chave de seguranca',
    'senha temporaria',
    'nao compartilhe este codigo',
    'confirme se foi voce',
    'voce reconhece',
  ];
  return (
    declinedPatterns.some((pattern) => normalizedText.includes(pattern)) ||
    /\botp\b/.test(normalizedText)
  );
}

// Step 2: Scheduled transactions, bill closing/due reminders, credit limit & balance pushes
function isScheduledOrInformationalNotification(normalizedText: string): boolean {
  const informationalPatterns = [
    // Scheduled / future transactions (not executed yet)
    'pix agendado',
    'transferencia agendada',
    'pagamento agendado',
    'debito automatico agendado',
    'boleto agendado',
    'agendamento de',
    'esta agendado',
    'foi agendado',
    'sera debitado',
    'sera cobrado',
    'sera pago',
    // Bill closing / due-date / installment reminders (not bill payments)
    'fatura fechou',
    'fatura fechada',
    'fatura disponivel',
    'fatura aberta',
    'fatura atual',
    'fechamento da fatura',
    'fatura vence',
    'fatura vencendo',
    'vence hoje',
    'vence amanha',
    'vencimento da fatura',
    'proximo vencimento',
    'boleto a vencer',
    'conta a vencer',
    'evite juros',
    'atraso na fatura',
    'parcele sua fatura',
    'parcelar sua fatura',
    'parcelamento de fatura',
    'lembrete de pagamento',
    'lembrete:',
    // Credit limit alerts & loan offers
    'pre-aprovado',
    'pre aprovado',
    'pre-aprovada',
    'pre aprovada',
    'limite aumentou',
    'aumento de limite',
    'novo limite',
    'limite disponivel',
    'limite de credito',
    'aumente seu limite',
    'mais limite',
    'libere seu limite',
    'ajustar limite',
    'emprestimo disponivel',
    'emprestimo pessoal',
    'simule seu emprestimo',
    'simule agora',
    'simule ja',
    'simular emprestimo',
    'contratar emprestimo',
    'credito pessoal',
    'antecipe seu fgts',
    'antecipacao do fgts',
    'saque-aniversario',
    // Account balance / summary / investment yield pushes
    'saldo atual',
    'saldo disponivel',
    'seu saldo e',
    'saldo em conta',
    'extrato disponivel',
    'resumo da fatura',
    'resumo mensal',
    'resumo do mes',
    'voce economizou',
    'seu dinheiro rendeu',
    'caixinha rendeu',
    'rendimento de',
  ];

  return (
    informationalPatterns.some((pattern) => normalizedText.includes(pattern)) ||
    /\bvence em \d/.test(normalizedText)
  );
}

function hasCreditedCashbackSignal(normalizedText: string): boolean {
  return (
    /\bcashback\s+(?:recebido|creditado|depositado|na sua conta|disponibilizado)\b/.test(
      normalizedText
    ) ||
    /\b(?:voce recebeu|recebeu|creditado)\b[^.,;!]{0,35}\bcashback\b/.test(
      normalizedText
    )
  );
}

// Step 3: Primary monetary amount surrounded by promotional context (before/after R$)
function isPrimaryAmountPromotional(
  normalizedBody: string,
  normalizedFull: string
): boolean {
  const match = normalizedBody.match(/(?:r\$|brl)\s*(?:[\d.]+,\d{2}|\d+(?:\.\d{2})?)/);
  if (!match || match.index === undefined) return false;

  const before = normalizedBody.slice(Math.max(0, match.index - 45), match.index);
  const after = normalizedBody.slice(
    match.index + match[0].length,
    match.index + match[0].length + 35
  );

  if (
    /\b(?:desconto|descontos|cupom|cupons|oferta|ofertas|voucher|bonus|economize|aproveite|ganhe|a partir|por apenas|por so|apenas|ate|limite|emprestimo|parcelas|(?:em\s+)?ate\s+\d+x|faltam|gaste|complete|acima|saldo disponivel|saldo atual|rendeu)\s*(?:de|no valor de|em|ate|por|:)?\s*$/.test(
      before
    )
  ) {
    return true;
  }

  if (
    /^\s*(?:off\b|de desconto\b|em desconto\b|de bonus\b|em bonus\b|de volta\b|\/\s*mes\b|por mes\b|ao mes\b|mensais\b|\/\s*ano\b|por ano\b|em cupons\b|de limite\b|de emprestimo\b)/.test(
      after
    )
  ) {
    return true;
  }

  if (
    /^\s*(?:de cashback\b|em cashback\b)/.test(after) &&
    !hasCreditedCashbackSignal(normalizedFull)
  ) {
    return true;
  }

  return false;
}

// Step 4: Hard promotional / marketing patterns
function hasHardPromotionalSignal(normalizedText: string): boolean {
  const hardPromoRegexes = [
    /\b(?:anuncio|propaganda|promocao|promocional|imperdivel|frete gratis|sem juros)\b/,
    /\b(?:oferta especial|oferta exclusiva|oferta imperdivel|ofertas exclusivas|aproveite a oferta|aproveite esta oferta|aproveite essa oferta|voce recebeu uma oferta)\b/,
    /\b(?:por tempo limitado|tempo limitado|ultimas horas|so hoje|nao perca|exclusivo para voce|aproveite hoje|aproveite agora)\b/,
    /\b(?:peca ja|peca seu|peca o seu|solicite ja|solicite seu|solicite o seu|contrate ja|contrate agora|assine ja|assine agora|assine o|garanta ja|garanta seu|garanta o seu|resgate agora|resgate ja|ative e ganhe|ative seu cartao|concorra a|indique um amigo|indique amigos|indique e ganhe|convide amigos|convide um amigo)\b/,
    /\b(?:novo cartao|cartao adicional|cartao ultravioleta|shopping do nu|nu shopping|inter shop|itau shop|c6 store|lojas parceiras|clube de beneficios)\b/,
    /\b(?:proxima compra|primeira compra|em compras acima|compras acima de|compras a partir|faca uma compra|faca um pix|compre e ganhe|compre com|recarregue e ganhe|pague com .{0,30} e ganhe|gaste (?:r\$|brl)|complete (?:r\$|brl)|faltam (?:r\$|brl))/,
    /\b(?:por apenas|por so|a partir de)\s+(?:r\$|brl)\s*\d/,
    /(?:r\$|brl)\s*[\d.,]+\s*(?:\/\s*mes|por mes|ao mes|mensais|\/\s*ano|por ano)\b/,
    /\b(?:em\s+)?ate\s+\d+x\s+de\s+(?:r\$|brl)\s*\d/,
    /\b(?:cupom de desconto|cupom off|use o cupom|com o cupom|recebeu um cupom|ganhou um cupom|recebeu um voucher|recebeu um desconto|ganhou um desconto|ganhou desconto|voce ganhou um|ganhe ate|ganhe \d+%|aproveite \d+%|economize ate|desconto exclusivo|desconto especial|cashback de ate)\b/,
    /\b(?:cupom de|desconto de|voce ganhou|ganhe|aproveite|economize)\s+(?:r\$|brl)\s*\d/,
    /\b(?:voce recebeu|recebeu)\s+(?:um |uma )?(?:cupom|desconto|voucher|oferta|convite|bonus|limite)\b/,
    /\bcartao(?:\s+de\s+credito)?\s+por\s+(?:r\$|brl)\s*\d/,
    /\bseguro(?:\s+(?:de vida|celular|cartao|auto|residencial))?\s+(?:por|a partir)\b/,
  ];

  return hardPromoRegexes.some((regex) => regex.test(normalizedText));
}

// Step 5: Soft promotional keywords (allowed only alongside strong completed expense, refund, or credited cashback)
function hasSoftPromotionalSignal(normalizedText: string): boolean {
  return /\b(?:desconto|descontos|cupom|cupons|voucher|oferta|ofertas|bonus|off|cashback)\b/.test(
    normalizedText
  );
}

function hasCompletedIncomeSignal(normalizedText: string): boolean {
  const incomePhrases = [
    'voce recebeu',
    'transferencia recebida',
    'pix recebido',
    'ted recebida',
    'doc recebido',
    'salario recebido',
    'salario depositado',
    'salario creditado',
    'deposito recebido',
    'deposito confirmado',
    'deposito efetuado',
    'deposito realizado',
    'recarga recebida',
    'credito recebido',
    'saldo adicionado',
    'saldo creditado',
    'beneficio depositado',
    'beneficio creditado',
    'valor recebido',
    'valor creditado',
    'dinheiro recebido',
    'cashback recebido',
    'cashback creditado',
    'cashback depositado',
  ];

  return (
    incomePhrases.some((phrase) => normalizedText.includes(phrase)) ||
    /\brecebeu\s+(?:uma?\s+)?(?:pix|transferencia|deposito|pagamento|credito|salario|(?:r\$|brl)\s*\d)/.test(
      normalizedText
    )
  );
}

function hasStrongCompletedExpenseSignal(normalizedText: string): boolean {
  const strongPatterns = [
    /\bcompra\b.{0,45}\b(?:aprovad[ao]|realizad[ao]|efetuad[ao]|confirmad[ao]|autorizad[ao]|concluid[ao])\b/,
    /\b(?:aprovad[ao]|realizad[ao]|efetuad[ao]|confirmad[ao])\b.{0,25}\bcompra\b/,
    /\bvoce\s+(?:fez\s+uma\s+compra|comprou|gastou|pagou|passou|usou|enviou|transferiu|sacou)\b/,
    /\b(?:gastou|pagou|passou)\s+(?:r\$|brl)\s*\d/,
    /\bpix\s+(?:enviado|realizado|efetuado|concluido|confirmado|pago)\b/,
    /\btransferencia\b.{0,40}\b(?:enviada|realizada|efetuada|concluida|confirmada)\b/,
    /\bpagamento\b.{0,40}\b(?:aprovado|realizado|efetuado|confirmado|concluido|debitado)\b/,
  ];
  return strongPatterns.some((regex) => regex.test(normalizedText));
}

function hasCompletedExpenseSignal(
  normalizedText: string,
  sourceApp: string
): boolean {
  if (hasStrongCompletedExpenseSignal(normalizedText)) {
    return true;
  }

  const additionalExpensePatterns = [
    /\bcompra\s+(?:no\s+(?:credito|debito|cartao)|com\s+(?:o\s+)?cartao|internacional|online|virtual)\b/,
    /\bcompra\s+(?:no\s+valor\s+)?de\s+(?:r\$|brl)\s*\d/,
    /\b(?:enviou|transferiu)\s+(?:um\s+pix|uma\s+transferencia|(?:r\$|brl)\s*\d)/,
    /\b(?:ted|doc)\s+(?:enviad[ao]|realizad[ao]|efetuad[ao]|concluid[ao])\b/,
    /\bpagamento\b.{0,40}\b(?:no debito|no credito|via pix|por aproximacao)\b/,
    /\b(?:boleto|conta)\s+(?:pago|paga|quitado|quitada)\b/,
    /\bdebito\s+(?:automatico\s+)?(?:realizado|efetuado|confirmado|em conta|no cartao|de\s+(?:r\$|brl)\s*\d)\b/,
    /\b(?:foi\s+debitad[ao]|valor\s+debitad[ao]|debitad[ao]\s+(?:da|na|em|o|:)|debitad[ao]\s+(?:r\$|brl)\s*\d)\b/,
    /\b(?:foi\s+cobrad[ao]|valor\s+cobrad[ao]|cobranca\s+(?:realizada|aprovada|efetuada|confirmada|debitada))\b/,
    /\b(?:tarifa|anuidade|iof|juros)\b.{0,25}\b(?:debitad[ao]|cobrad[ao]|lancad[ao])\b/,
    /\bsaque\b.{0,30}\b(?:realizado|efetuado|confirmado|de\s+(?:r\$|brl)\s*\d)\b/,
    /\brecarga\b.{0,35}\b(?:realizada|efetuada|confirmada|aprovada|concluida)\b/,
    /\btransacao\s+(?:aprovada|realizada|efetuada|confirmada|concluida)\b/,
    /\bvalor\s+pago\b/,
  ];

  if (additionalExpensePatterns.some((regex) => regex.test(normalizedText))) {
    return true;
  }

  if (
    WALLET_SOURCE_APPS.has(sourceApp) &&
    /(?:••••|\*{4}|\bfinal\s+\d{4}\b|\b(?:visa|mastercard|elo|amex|cartao|aproximacao|tap|paid|pago)\b)/.test(
      normalizedText
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Returns true if the text describes a refund, chargeback, or PIX reversal.
 */
export function isRefundOrReversalNotification(text: string): boolean {
  const normalized = normalizeNotificationText(text);
  const refundPatterns = [
    'estorno',
    'estornada',
    'estornado',
    'compra cancelada',
    'reembolso',
    'devolucao de pix',
    'pix devolvido',
    'valor devolvido',
    'valor estornado',
  ];
  return refundPatterns.some((pattern) => normalized.includes(pattern));
}

/**
 * Returns true if the text describes an internal credit card bill payment
 * (auto-ignored to prevent double-counting individual card purchases).
 */
export function isInternalCardBillPayment(text: string): boolean {
  const normalized = normalizeNotificationText(text);
  const internalPatterns = [
    'pagamento da fatura',
    'pagamento de fatura',
    'fatura paga',
    'sua fatura foi paga',
    'pagamento recebido',
  ];
  return internalPatterns.some((pattern) => normalized.includes(pattern));
}

function extractMerchantFromNotification(
  text: string,
  type: TransactionType,
  isRefund: boolean,
  sourceApp: string,
  cleanTitle?: string
): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const normalized = normalizeNotificationText(cleaned);
  const normalizedTitle = cleanTitle ? normalizeNotificationText(cleanTitle) : '';
  const combinedNormalized = normalizedTitle
    ? `${normalizedTitle} ${normalized}`
    : normalized;

  if (isInternalCardBillPayment(combinedNormalized)) {
    return `Pagamento Fatura ${sourceApp}`;
  }

  // iFood Benefícios recharge / credit received
  if (
    type === 'income' &&
    !isRefund &&
    sourceApp === 'iFood Benefícios' &&
    (combinedNormalized.includes('recarga') ||
      combinedNormalized.includes('credito') ||
      combinedNormalized.includes('beneficio') ||
      combinedNormalized.includes('saldo'))
  ) {
    return 'Recarga iFood Benefícios';
  }

  // 1. Purchase patterns: "aprovada em IFOOD *RESTAURANTE para..." / "de R$ 45,90 em UBER *TRIP."
  const purchasePatterns = [
    /(?:aprovad[ao]|compra|débito|debito|crédito|credito|estorno|cancelad[ao]|passou|gastou|pagou|usou)[^]*?\b(?:em|no|na)\s+([A-Za-z0-9À-ÿ*._\-\s]{2,48}?)(?:\s+(?:para o cart[aã]o|no cart[aã]o|com o cart[aã]o|cart[aã]o final|com final|com R\$|em \d{2}\/\d{2}|às \d{2}:\d{2}|pelo app|aprovad[ao])|[.,;!]+$|$)/i,
    /R\$\s*[\d.,]+(?:\s+com\s+[A-Za-z0-9À-ÿ\s]+)?\s+\b(?:em|no|na)\s+([A-Za-z0-9À-ÿ*._\-\s]{2,48}?)(?:\s+(?:para o cart[aã]o|no cart[aã]o|com o cart[aã]o|cart[aã]o final|com final|com R\$|em \d{2}\/\d{2}|às \d{2}:\d{2}|pelo app|aprovad[ao])|[.,;!]+$|$)/i,
  ];

  for (const regex of purchasePatterns) {
    const match = cleaned.match(regex);
    if (match?.[1]) {
      const merchant = match[1].trim().replace(/[.,;!]+$/, '');
      if (
        merchant.length >= 2 &&
        !/^(?:cr[eé]dito|d[eé]bito|cart[aã]o|pix|app)\b/i.test(merchant)
      ) {
        return isRefund ? `Estorno - ${merchant}` : merchant;
      }
    }
  }

  // 2. Outgoing PIX / Transfer patterns
  if (type === 'expense' && !isRefund) {
    const pixOutMatch = cleaned.match(
      /(?:pix|transfer[eê]ncia|pagamento|enviou|transferiu|pagou)[^]*?\bpara\s+([A-Za-z0-9À-ÿ*._\-\s]{2,48}?)(?:\s+(?:no valor|de R\$|em \d{2}\/\d{2})|[.,;!]|$)/i
    );
    if (pixOutMatch?.[1]) {
      return `PIX Enviado - ${pixOutMatch[1].trim().replace(/[.,;!]+$/, '')}`;
    }
  }

  // 3. Incoming PIX / Transfer patterns
  if (type === 'income' && !isRefund) {
    const pixInMatch =
      cleaned.match(
        /(?:recebeu|recebida)[^]*?R\$\s*[\d.,]+\s+de\s+([A-Za-z0-9À-ÿ*._\-\s]{2,48}?)(?:\s+(?:via pix|em \d{2}\/\d{2})|[.,;!]|$)/i
      ) ??
      (normalizedTitle.includes('pix') || normalizedTitle.includes('transferencia')
        ? cleaned.match(
            /R\$\s*[\d.,]+\s+de\s+([A-Za-z0-9À-ÿ*._\-\s]{2,48}?)(?:\s+(?:via pix|em \d{2}\/\d{2})|[.,;!]|$)/i
          )
        : null);
    if (pixInMatch?.[1]) {
      return `PIX Recebido - ${pixInMatch[1].trim().replace(/[.,;!]+$/, '')}`;
    }
  }

  // 4. Digital Wallet title often holds the merchant name directly (e.g. Title: "PADARIA CENTRAL")
  if (
    WALLET_SOURCE_APPS.has(sourceApp) &&
    cleanTitle &&
    cleanTitle.length >= 2 &&
    !/^(?:compra|pagamento|carteira|google|samsung|wallet|pay)/i.test(normalizedTitle)
  ) {
    return isRefund ? `Estorno - ${cleanTitle.slice(0, 48)}` : cleanTitle.slice(0, 48);
  }

  // 5. Sanitized fallback
  const fallback = cleaned
    .replace(/R\$\s*[\d.,]+/gi, '')
    .replace(
      /\b(nubank|ifood|beneficios|benefícios|compra|aprovada|cancelada|estorno|no|na|cartao|cartão|credito|crédito|debito|débito|valor|de|em|para)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .replace(/^[.,;:\-\s]+|[.,;:\-\s]+$/g, '')
    .trim();

  const label = fallback.slice(0, 48) || `Lançamento ${sourceApp}`;
  return isRefund && !label.toLowerCase().startsWith('estorno')
    ? `Estorno - ${label}`
    : label;
}

function extractMeaningfulDedupTokens(description: string): string[] {
  return description
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !GENERIC_DEDUP_TOKENS.has(token));
}

function descriptionsLookRelated(a: string, b: string): boolean {
  const tokensA = extractMeaningfulDedupTokens(a);
  const tokensB = extractMeaningfulDedupTokens(b);
  if (tokensA.length === 0 || tokensB.length === 0) return true;

  const setB = new Set(tokensB);
  for (const token of tokensA) {
    if (setB.has(token)) return true;
    for (const other of tokensB) {
      if (
        token.length >= 4 &&
        other.length >= 4 &&
        (token.includes(other) || other.includes(token))
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Generates a normalized deduplication fingerprint for anti-duplication windows (e.g. 90s).
 */
export function buildNotificationFingerprint(amount: number, title: string): string {
  const cleanDesc = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 14);
  return `${roundCurrency(amount).toFixed(2)}|${cleanDesc}`;
}

/**
 * Builds a deterministic idempotency key (bucketed to 60s) prefixed with `wh-fp-`
 * so concurrent notification ingestions never create duplicate transactions.
 */
export function buildNotificationIdempotencyKey(parsed: {
  amount: number;
  title: string;
  postedAt: number;
}): string {
  const safeTs = Number.isFinite(parsed.postedAt) ? parsed.postedAt : Date.now();
  const bucket = Math.floor(safeTs / 60_000);
  const cents = Math.round(roundCurrency(parsed.amount) * 100);
  const cleanDesc =
    parsed.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 14) || 'tx';
  return `wh-fp-${bucket}-${cents}-${cleanDesc}`;
}

/**
 * Builds a deterministic, user-scoped transaction primary key ID preserving `tx-wh-` and `tx-stmt-`.
 */
export function buildUserScopedTransactionId(
  externalId: string,
  userId?: string | null
): string {
  const userSlug = (userId ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 8);
  if (!userSlug) {
    return `tx-${externalId}`;
  }
  if (externalId.startsWith('wh-')) {
    return `tx-wh-${userSlug}-${externalId.slice(3)}`;
  }
  if (externalId.startsWith('stmt-')) {
    return `tx-stmt-${userSlug}-${externalId.slice(5)}`;
  }
  return `tx-${userSlug}-${externalId}`;
}

/**
 * Checks whether an incoming notification duplicates an existing transaction within the
 * deduplication window (default 90s), including the <=30s cross-app Wallet + Bank rule,
 * while allowing two distinct same-amount purchases from different merchants/recipients.
 */
export function isDuplicateNotification(
  candidate: {
    amount: number;
    title: string;
    sourceApp?: string;
    createdAt?: string;
    postedAt?: number;
  },
  existing: TransactionLike[],
  windowMs = 90_000
): boolean {
  let candidateTime: number;
  if (typeof candidate.postedAt === 'number' && Number.isFinite(candidate.postedAt)) {
    candidateTime = candidate.postedAt;
  } else if (candidate.createdAt) {
    const parsedTime = new Date(candidate.createdAt).getTime();
    candidateTime = Number.isFinite(parsedTime) ? parsedTime : Date.now();
  } else {
    candidateTime = Date.now();
  }

  const candidateFp = buildNotificationFingerprint(candidate.amount, candidate.title);

  for (const tx of existing) {
    if (!tx.createdAt) continue;
    const txTime = new Date(tx.createdAt).getTime();
    if (Number.isNaN(txTime)) continue;

    const timeDelta = Math.abs(candidateTime - txTime);
    if (timeDelta > windowMs) continue;

    const sameAmount =
      Math.abs(roundCurrency(tx.amount) - roundCurrency(candidate.amount)) < 0.01;
    if (!sameAmount) continue;

    const txFp = buildNotificationFingerprint(tx.amount, tx.title);
    if (txFp === candidateFp) {
      return true;
    }

    // Short <=30s cross-app / slightly reformatted duplicate check:
    // triggers for digital wallet double-pushes or related merchant tokens
    if (timeDelta <= 30_000) {
      const involvesWallet =
        (candidate.sourceApp ? WALLET_SOURCE_APPS.has(candidate.sourceApp) : false) ||
        (tx.sourceApp ? WALLET_SOURCE_APPS.has(tx.sourceApp) : false);
      const differentApps =
        Boolean(candidate.sourceApp) &&
        Boolean(tx.sourceApp) &&
        candidate.sourceApp !== tx.sourceApp;

      if (
        (involvesWallet && differentApps) ||
        descriptionsLookRelated(candidate.title, tx.title) ||
        (tx.merchant ? descriptionsLookRelated(candidate.title, tx.merchant) : false)
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Parses a raw Android push notification from Brazilian banks, benefits cards, and digital wallets.
 * Returns null for promotional ads, discounts, coupons, reminders, credit limit/loan offers,
 * OTP/security alerts, declined purchases, or messages without positive proof of a completed movement.
 */
export function parseBankNotification(
  input: NotificationInput,
  nowMs = Date.now()
): ParsedNotification | null {
  const trimmed = input.text?.trim() ?? '';
  if (!trimmed) return null;

  const amount = parseNotificationAmount(trimmed);
  if (amount === null) return null;

  const appOrPackage = [input.app, input.packageName].filter(Boolean).join(' ');
  const cleanTitle = input.title
    ? extractCleanNotificationTitle(input.title, appOrPackage)
    : '';

  const normalizedBody = normalizeNotificationText(trimmed);
  const normalizedTitle = cleanTitle ? normalizeNotificationText(cleanTitle) : '';
  const normalizedFull = normalizedTitle
    ? `${normalizedTitle} ${normalizedBody}`
    : normalizedBody;

  // Steps 1-4 of anti-noise filter
  if (
    isDeclinedOrSecurityNotification(normalizedFull) ||
    isScheduledOrInformationalNotification(normalizedFull) ||
    isPrimaryAmountPromotional(normalizedBody, normalizedFull) ||
    hasHardPromotionalSignal(normalizedFull)
  ) {
    return null;
  }

  const sourceApp = detectSourceApp(trimmed, input.app, input.packageName, cleanTitle);
  const isRefund = isRefundOrReversalNotification(normalizedFull);
  const isIgnored = isInternalCardBillPayment(normalizedFull);
  const isIncomeSignal = hasCompletedIncomeSignal(normalizedFull);
  const isExpenseSignal = hasCompletedExpenseSignal(normalizedFull, sourceApp);
  const hasStrongExpense = hasStrongCompletedExpenseSignal(normalizedFull);

  // Step 5: Soft promotional filter
  if (
    hasSoftPromotionalSignal(normalizedFull) &&
    !hasStrongExpense &&
    !isRefund &&
    !hasCreditedCashbackSignal(normalizedFull)
  ) {
    return null;
  }

  // Mandatory allowlist gate: require positive proof of an executed financial movement
  if (!isRefund && !isIgnored && !isIncomeSignal && !isExpenseSignal) {
    return null;
  }

  const isIncome = isRefund || isIncomeSignal;
  const type: TransactionType = isIncome ? 'income' : 'expense';
  const title = extractMerchantFromNotification(
    trimmed,
    type,
    isRefund,
    sourceApp,
    cleanTitle
  );

  const eventMs =
    input.postedAt !== undefined && isValidPostedAt(input.postedAt, nowMs)
      ? input.postedAt
      : nowMs;

  return {
    title,
    merchant: title,
    amount,
    type,
    sourceApp,
    date: toSaoPauloDateString(eventMs),
    rawText: trimmed,
    postedAt: eventMs,
    postedAtIso: new Date(eventMs).toISOString(),
    isRefund,
    isIgnored,
  };
}
