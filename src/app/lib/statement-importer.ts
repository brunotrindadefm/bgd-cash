import { classifyTransaction, normalizeClassifierText } from './classifier';
import { roundCurrency } from './currency';
import {
  isInternalCardBillPayment,
  isRefundOrReversalNotification,
} from './notification-parser';
import type {
  CategoryLike,
  ClassificationRuleLike,
  StatementFormat,
  StatementImportPreview,
  StatementImportRow,
  StatementParseOptions,
  StatementPreviewItem,
  TransactionLike,
  TransactionType,
} from './domain-types';

export interface ParsedStatementMetadata {
  format: StatementFormat;
  detectedBank: string;
  isCreditCardStatement: boolean;
  rows: StatementImportRow[];
  skippedRows: number;
}

export const STATEMENT_BANK_OPTIONS = [
  'Nubank',
  'Itaú',
  'Banco Inter',
  'Bradesco',
  'Santander',
  'Banco do Brasil',
  'Caixa',
  'C6 Bank',
  'BTG Pactual',
  'Mercado Pago',
  'PicPay',
  'iFood Benefícios',
  'Extrato Bancário',
] as const;

/**
 * Brazilian COMPE bank code map for OFX <BANKID> tags.
 */
const OFX_BANK_CODE_MAP: Record<string, string> = {
  '0260': 'Nubank',
  '260': 'Nubank',
  '0341': 'Itaú',
  '341': 'Itaú',
  '0077': 'Banco Inter',
  '77': 'Banco Inter',
  '0237': 'Bradesco',
  '237': 'Bradesco',
  '0033': 'Santander',
  '33': 'Santander',
  '0001': 'Banco do Brasil',
  '1': 'Banco do Brasil',
  '0104': 'Caixa',
  '104': 'Caixa',
  '0336': 'C6 Bank',
  '336': 'C6 Bank',
  '0208': 'BTG Pactual',
  '208': 'BTG Pactual',
  '0323': 'Mercado Pago',
  '323': 'Mercado Pago',
  '0380': 'PicPay',
  '380': 'PicPay',
};

const MATCH_STOP_WORDS = new Set([
  'pix',
  'enviado',
  'recebido',
  'transferencia',
  'compra',
  'debito',
  'credito',
  'pagamento',
  'boleto',
  'estorno',
  'fatura',
  'cartao',
  'pelo',
  'para',
  'efetuado',
  'valor',
  'ltda',
  'eireli',
  'sa',
]);

/**
 * Decodes an ArrayBuffer from a bank statement file as UTF-8,
 * falling back to Windows-1252 (Latin-1) when replacement characters are present
 * (common in exports from Itaú, Bradesco, and Banco do Brasil).
 */
export function decodeStatementBuffer(buffer: ArrayBuffer): string {
  const utf8Text = new TextDecoder('utf-8').decode(buffer);
  if (utf8Text.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1252').decode(buffer);
    } catch {
      return utf8Text;
    }
  }
  return utf8Text;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .trim();
}

function slugifyId(input: string, maxLen = 20): string {
  const clean = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
  return clean.slice(0, maxLen) || 'item';
}

function detectBankFromHint(hintText: string): string | null {
  const lower = hintText.toLowerCase();
  if (
    lower.includes('nubank') ||
    lower.includes('nu pagamentos') ||
    /\bnu[_-\s]?\d{4,}/.test(lower)
  ) {
    return 'Nubank';
  }
  if (lower.includes('ifood') && (lower.includes('benef') || lower.includes('vr'))) {
    return 'iFood Benefícios';
  }
  if (lower.includes('itau') || lower.includes('itaú')) return 'Itaú';
  if (
    lower.includes('banco inter') ||
    lower.includes('intermedium') ||
    /\bextrato[_-\s]?inter\b/.test(lower) ||
    /\binter[_-\s]?\d{4}/.test(lower)
  ) {
    return 'Banco Inter';
  }
  if (lower.includes('bradesco')) return 'Bradesco';
  if (lower.includes('santander')) return 'Santander';
  if (lower.includes('banco do brasil') || /\bbb[_-\s]/.test(lower)) {
    return 'Banco do Brasil';
  }
  if (lower.includes('caixa econ') || lower.includes('caixa tem')) return 'Caixa';
  if (lower.includes('c6bank') || lower.includes('c6 bank') || /\bc6[_-\s]/.test(lower)) {
    return 'C6 Bank';
  }
  if (lower.includes('btg')) return 'BTG Pactual';
  if (lower.includes('mercado pago') || lower.includes('mercadopago')) {
    return 'Mercado Pago';
  }
  if (lower.includes('picpay')) return 'PicPay';
  return null;
}

/**
 * Cleans verbose Brazilian bank statement memos (e.g. Nubank OFX/CSV PIX lines)
 * into short, readable merchant/counterparty titles consistent with notification parsing.
 */
export function cleanStatementDescription(
  rawDesc: string,
  type: TransactionType,
  isRefund: boolean,
  sourceApp: string
): string {
  const collapsed = rawDesc.replace(/\s+/g, ' ').trim();
  const lower = collapsed.toLowerCase();

  if (isInternalCardBillPayment(lower)) {
    return `Pagamento Fatura ${sourceApp}`;
  }

  // Nubank OFX/CSV PIX format:
  // "Transferência enviada pelo Pix - NOME DO DESTINATARIO - •••.123.456-•• - BANCO..."
  const pixOutMatch = collapsed.match(
    /^(?:transfer[eê]ncia enviada pelo pix|pix enviado(?:\s*-\s*)?|envio de pix)\s*[-:]\s*([^-•|]+?)(?:\s*-\s*(?:[•*.\d/]+|banco|nu pagamentos|itau|bradesco|santander|caixa|inter|ag[eê]ncia)|$)/i
  );
  if (pixOutMatch?.[1]) {
    const target = pixOutMatch[1].trim();
    if (target.length >= 2) {
      return `PIX Enviado - ${target.slice(0, 64)}`;
    }
  }

  const pixInMatch = collapsed.match(
    /^(?:transfer[eê]ncia recebida pelo pix|pix recebido(?:\s*-\s*)?|recebimento de pix)\s*[-:]\s*([^-•|]+?)(?:\s*-\s*(?:[•*.\d/]+|banco|nu pagamentos|itau|bradesco|santander|caixa|inter|ag[eê]ncia)|$)/i
  );
  if (pixInMatch?.[1]) {
    const sender = pixInMatch[1].trim();
    if (sender.length >= 2) {
      return `PIX Recebido - ${sender.slice(0, 64)}`;
    }
  }

  // Debit card purchases in Nubank/Inter/Itaú statements
  const debitMatch = collapsed.match(
    /^(?:compra no d[eé]bito(?:\s+via\s+[^-]+)?|compra cart[aã]o d[eé]bito|compra d[eé]bito)\s*[-:]\s*(.+)$/i
  );
  if (debitMatch?.[1]) {
    const merchant = debitMatch[1].trim().slice(0, 72);
    if (merchant.length >= 2) {
      return isRefund && !merchant.toLowerCase().startsWith('estorno')
        ? `Estorno - ${merchant}`
        : merchant;
    }
  }

  // Boleto payments
  const boletoMatch = collapsed.match(
    /^pagamento de boleto(?: efetuado)?\s*[-:]\s*(.+)$/i
  );
  if (boletoMatch?.[1]) {
    return `Boleto - ${boletoMatch[1].trim().slice(0, 64)}`;
  }

  // Strip trailing masked CPF/CNPJ & bank routing details if present
  const stripped = collapsed
    .replace(/\s*-\s*[•*]{2,}\.\d{3}\.\d{3}-[•*]{2}.*$/i, '')
    .replace(/\s*-\s*\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}.*$/i, '')
    .trim();

  const finalLabel = (stripped || collapsed).slice(0, 80) || `Lançamento ${sourceApp}`;
  if (isRefund && !finalLabel.toLowerCase().startsWith('estorno')) {
    return `Estorno - ${finalLabel}`;
  }
  if (type === 'income' && !isRefund && /^transfer[eê]ncia recebida$/i.test(finalLabel)) {
    return `Transferência Recebida (${sourceApp})`;
  }
  return finalLabel;
}

function parseStatementDate(raw: string): string | null {
  const cleaned = raw.trim().replace(/^["']|["']$/g, '');
  if (!cleaned) return null;

  // OFX date: YYYYMMDD... (e.g. 20261123142200[-3:BRT] or 20261123)
  const ofxMatch = cleaned.match(/^(\d{4})(\d{2})(\d{2})(?:\d{2,6})?(?:\[[^\]]+\])?$/);
  if (ofxMatch) {
    const [, y, m, d] = ofxMatch;
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  // ISO date: YYYY-MM-DD (or YYYY/MM/DD, optionally followed by time)
  const isoMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const month = Number(m);
    const day = Number(d);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Brazilian date: DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const brMatch = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s.*)?$/);
  if (brMatch) {
    const [, d, m, yRaw] = brMatch;
    const day = Number(d);
    const month = Number(m);
    const year = yRaw.length === 2 ? 2000 + Number(yRaw) : Number(yRaw);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1990 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return null;
}

/**
 * Parses a signed monetary amount string in Brazilian or international formats:
 * "-1.234,56", "+950,00", "R$ -45,90", "(45,90)", "64.90", "-64.90", "45,90 D".
 */
export function parseSignedStatementAmount(raw: string): number | null {
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return null;

  let negative = false;
  let working = trimmed;

  // Accounting parentheses: (45,90) -> -45.90
  if (working.startsWith('(') && working.endsWith(')')) {
    negative = true;
    working = working.slice(1, -1).trim();
  }

  // Trailing D/C indicator (some Brazilian CSVs use "45,90 D" or "45,90-")
  if (/[dD]$/.test(working) && !/[a-zA-Z]{2,}$/.test(working)) {
    negative = true;
    working = working.slice(0, -1).trim();
  } else if (/[cC]$/.test(working) && !/[a-zA-Z]{2,}$/.test(working)) {
    working = working.slice(0, -1).trim();
  }

  working = working.replace(/R\$/gi, '').replace(/BRL/gi, '').replace(/\s+/g, '');

  if (working.startsWith('-')) {
    negative = true;
    working = working.slice(1);
  } else if (working.endsWith('-')) {
    negative = true;
    working = working.slice(0, -1);
  } else if (working.startsWith('+')) {
    working = working.slice(1);
  }

  if (!working || /[^0-9.,]/.test(working)) return null;

  const hasComma = working.includes(',');
  const hasDot = working.includes('.');
  let normalized: string;

  if (hasComma && hasDot) {
    if (working.lastIndexOf(',') > working.lastIndexOf('.')) {
      normalized = working.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = working.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = working.split(',');
    if (parts.length !== 2) return null;
    normalized = `${parts[0] || '0'}.${parts[1]}`;
  } else if (hasDot) {
    const parts = working.split('.');
    if (parts.length > 2) {
      normalized = working.replace(/\./g, '');
    } else {
      normalized = working;
    }
  } else {
    normalized = working;
  }

  const value = Number(normalized);
  if (!Number.isFinite(value) || value === 0) return null;
  const rounded = roundCurrency(Math.abs(value));
  return negative ? -rounded : rounded;
}

function extractOfxTag(block: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}>([^<\\r\\n]+)`, 'i');
  const match = block.match(regex);
  return match?.[1] ? decodeXmlEntities(match[1]) : '';
}

function parseOfxStatement(
  content: string,
  options: StatementParseOptions
): ParsedStatementMetadata {
  const org = extractOfxTag(content, 'ORG');
  const rawBankId = extractOfxTag(content, 'BANKID');
  const bankId = rawBankId.replace(/^0+(?=\d)/, '');
  const fid = extractOfxTag(content, 'FID');
  const isCreditCardOfx =
    options.mode !== undefined
      ? options.mode === 'card'
      : /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(content);

  const detectedBank =
    options.bankOverride?.trim() ||
    OFX_BANK_CODE_MAP[rawBankId] ||
    OFX_BANK_CODE_MAP[bankId] ||
    detectBankFromHint(`${org} ${fid} ${options.fileName ?? ''}`) ||
    'Extrato Bancário';

  const blockRegex = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi;
  const blocks: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(content)) !== null) {
    blocks.push(match[1]);
  }

  // Fallback for SGML OFX files that omit closing </STMTTRN> tags
  if (blocks.length === 0 && /<STMTTRN>/i.test(content)) {
    const parts = content.split(/<STMTTRN>/i).slice(1);
    for (const part of parts) {
      const endIdx = part.search(/<\/BANKTRANLIST>|<\/CCSTMTRS>|<\/STMTRS>/i);
      blocks.push(endIdx >= 0 ? part.slice(0, endIdx) : part);
    }
  }

  const rows: StatementImportRow[] = [];
  const occurrenceCounter = new Map<string, number>();
  let skippedRows = 0;

  for (const block of blocks) {
    const dtPosted = extractOfxTag(block, 'DTPOSTED');
    const trnAmt = extractOfxTag(block, 'TRNAMT');
    const trnType = extractOfxTag(block, 'TRNTYPE').toUpperCase();
    const fitId = extractOfxTag(block, 'FITID');
    const name = extractOfxTag(block, 'NAME');
    const memo = extractOfxTag(block, 'MEMO');

    const date = parseStatementDate(dtPosted);
    const signedAmount = parseSignedStatementAmount(trnAmt);
    if (!date || signedAmount === null) {
      skippedRows += 1;
      continue;
    }

    const rawDesc =
      memo && name && !memo.toLowerCase().includes(name.toLowerCase())
        ? `${name} - ${memo}`
        : memo || name || trnType || `Lançamento ${detectedBank}`;
    const lowerRaw = rawDesc.toLowerCase();

    const isBillPayment = isInternalCardBillPayment(lowerRaw);
    const amount = roundCurrency(Math.abs(signedAmount));

    let type: TransactionType = signedAmount < 0 ? 'expense' : 'income';
    if (trnType === 'DEBIT' && signedAmount > 0) {
      type = 'expense';
    }

    const isRefund =
      type === 'income' &&
      !isBillPayment &&
      (isRefundOrReversalNotification(lowerRaw) ||
        (isCreditCardOfx && signedAmount > 0));

    const title = cleanStatementDescription(rawDesc, type, isRefund, detectedBank);

    const bankSlug = slugifyId(detectedBank, 12);
    let externalId: string;
    if (fitId) {
      externalId = `stmt-${bankSlug}-${slugifyId(fitId, 36)}`;
    } else {
      const baseKey = `${date}-${Math.round(amount * 100)}-${slugifyId(title, 16)}`;
      const seq = (occurrenceCounter.get(baseKey) ?? 0) + 1;
      occurrenceCounter.set(baseKey, seq);
      externalId = `stmt-${bankSlug}-${baseKey}-${seq}`;
    }

    rows.push({
      externalId,
      date,
      title,
      merchant: title,
      rawDescription: rawDesc,
      amount,
      type,
      sourceApp: detectedBank,
      isRefund,
      isIgnored: isBillPayment,
      format: 'OFX',
      isCreditCardStatement: isCreditCardOfx,
    });
  }

  return {
    format: 'OFX',
    detectedBank,
    isCreditCardStatement: isCreditCardOfx,
    rows,
    skippedRows,
  };
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function detectDelimiter(line: string): string {
  const candidates = [';', ',', '\t'];
  let best = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    const count = splitCsvLine(line, delim).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

interface CsvColumnMap {
  headerIndex: number;
  delimiter: string;
  dateCol: number;
  descCols: number[];
  amountCol: number;
  debitCol: number;
  creditCol: number;
  typeCol: number;
  idCol: number;
  sourceCol: number;
  categoryCol: number;
  headers: string[];
}

function findCsvHeader(lines: string[]): CsvColumnMap | null {
  const limit = Math.min(lines.length, 25);

  for (let i = 0; i < limit; i++) {
    const line = lines[i];
    const delimiter = detectDelimiter(line);
    const rawCells = splitCsvLine(line, delimiter);
    if (rawCells.length < 3) continue;

    const headers = rawCells.map((cell) => normalizeClassifierText(cell));

    const dateCol = headers.findIndex((h) =>
      [
        'data',
        'date',
        'dt',
        'data lancamento',
        'data da transacao',
        'data transacao',
        'data movimentacao',
        'data compra',
        'dia',
      ].includes(h)
    );

    const amountCol = headers.findIndex(
      (h) =>
        [
          'valor',
          'amount',
          'valor r',
          'valor r$',
          'valor (r$)',
          'value',
          'quantia',
          'total',
        ].includes(h) || h.startsWith('valor ')
    );

    const debitCol = headers.findIndex((h) =>
      ['debito', 'saida', 'saidas', 'debit'].includes(h)
    );
    const creditCol = headers.findIndex((h) =>
      ['credito', 'entrada', 'entradas', 'credit'].includes(h)
    );

    const descCols: number[] = [];
    headers.forEach((h, idx) => {
      if (
        [
          'title',
          'titulo',
          'descricao',
          'description',
          'historico',
          'estabelecimento',
          'lancamento',
          'memo',
          'detalhes',
          'nome',
          'favorecido',
        ].includes(h)
      ) {
        descCols.push(idx);
      }
    });

    const hasAmount = amountCol >= 0 || (debitCol >= 0 && creditCol >= 0);
    if (dateCol >= 0 && hasAmount && descCols.length > 0) {
      const typeCol = headers.findIndex((h) =>
        ['tipo', 'type', 'natureza', 'dc', 'd c'].includes(h)
      );
      const idCol = headers.findIndex((h) =>
        ['identificador', 'id', 'fitid', 'codigo', 'nsu'].includes(h)
      );
      const sourceCol = headers.findIndex((h) =>
        ['origem', 'banco', 'conta', 'source'].includes(h)
      );
      const categoryCol = headers.findIndex((h) =>
        ['categoria', 'category'].includes(h)
      );

      return {
        headerIndex: i,
        delimiter,
        dateCol,
        descCols,
        amountCol,
        debitCol,
        creditCol,
        typeCol,
        idCol,
        sourceCol,
        categoryCol,
        headers,
      };
    }
  }

  return null;
}

function parseCsvStatement(
  content: string,
  options: StatementParseOptions
): ParsedStatementMetadata {
  const cleaned = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const colMap = findCsvHeader(lines);
  if (!colMap) {
    return {
      format: 'CSV',
      detectedBank: options.bankOverride?.trim() || 'Extrato Bancário',
      isCreditCardStatement: options.mode === 'card',
      rows: [],
      skippedRows: lines.length,
    };
  }

  const preambleText = lines.slice(0, colMap.headerIndex + 1).join(' ');
  const isNubankCardHeader =
    colMap.headers.includes('date') &&
    colMap.headers.includes('title') &&
    colMap.headers.includes('amount');
  const isNubankAccountHeader =
    colMap.headers.includes('data') &&
    colMap.headers.includes('valor') &&
    colMap.headers.includes('identificador') &&
    colMap.headers.includes('descricao');
  const isExportedAppCsvHeader =
    colMap.headers.includes('data') &&
    colMap.headers.includes('descricao') &&
    colMap.headers.includes('origem') &&
    colMap.headers.includes('tipo');

  const fileHint = `${options.fileName ?? ''} ${preambleText}`;
  const isCreditCardStatement =
    options.mode !== undefined
      ? options.mode === 'card'
      : isNubankCardHeader ||
        (!isNubankAccountHeader &&
          !isExportedAppCsvHeader &&
          /\b(fatura|cart[aã]o|credit.?card)\b/i.test(fileHint));

  const detectedBank =
    options.bankOverride?.trim() ||
    (isNubankCardHeader || isNubankAccountHeader ? 'Nubank' : null) ||
    detectBankFromHint(fileHint) ||
    'Extrato Bancário';

  const rows: StatementImportRow[] = [];
  const occurrenceCounter = new Map<string, number>();
  let skippedRows = 0;

  for (let i = colMap.headerIndex + 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], colMap.delimiter);
    if (cells.length < 3) {
      skippedRows += 1;
      continue;
    }

    const date = parseStatementDate(cells[colMap.dateCol] ?? '');
    if (!date) {
      skippedRows += 1;
      continue;
    }

    let signedAmount: number | null = null;
    if (colMap.amountCol >= 0) {
      signedAmount = parseSignedStatementAmount(cells[colMap.amountCol] ?? '');
    } else {
      const debitVal = parseSignedStatementAmount(cells[colMap.debitCol] ?? '');
      const creditVal = parseSignedStatementAmount(cells[colMap.creditCol] ?? '');
      if (debitVal !== null) {
        signedAmount = -Math.abs(debitVal);
      } else if (creditVal !== null) {
        signedAmount = Math.abs(creditVal);
      }
    }

    if (signedAmount === null) {
      skippedRows += 1;
      continue;
    }

    // Build description from one or multiple columns (e.g. Banco Inter Histórico + Descrição)
    const descParts: string[] = [];
    for (const idx of colMap.descCols) {
      const val = (cells[idx] ?? '').trim();
      if (val && !descParts.some((p) => p.toLowerCase().includes(val.toLowerCase()))) {
        descParts.push(val);
      }
    }
    const rawDesc = descParts.join(' - ').trim();
    if (!rawDesc) {
      skippedRows += 1;
      continue;
    }

    const lowerRaw = rawDesc.toLowerCase();
    const rowBank =
      options.bankOverride?.trim() ||
      (colMap.sourceCol >= 0 && cells[colMap.sourceCol]?.trim()
        ? cells[colMap.sourceCol].trim()
        : detectedBank);

    const explicitTypeRaw =
      colMap.typeCol >= 0 ? normalizeClassifierText(cells[colMap.typeCol] ?? '') : '';

    const amount = roundCurrency(Math.abs(signedAmount));
    const isBillPayment = isInternalCardBillPayment(lowerRaw);

    let type: TransactionType;
    let isRefund = false;

    if (explicitTypeRaw === 'estorno') {
      type = 'income';
      isRefund = true;
    } else if (
      explicitTypeRaw === 'entrada' ||
      explicitTypeRaw === 'credito' ||
      explicitTypeRaw === 'income' ||
      explicitTypeRaw === 'c'
    ) {
      type = 'income';
      isRefund = !isBillPayment && isRefundOrReversalNotification(lowerRaw);
    } else if (
      explicitTypeRaw === 'despesa' ||
      explicitTypeRaw === 'debito' ||
      explicitTypeRaw === 'expense' ||
      explicitTypeRaw === 'd'
    ) {
      type = 'expense';
    } else if (isCreditCardStatement) {
      // Credit card bill CSVs (e.g. Nubank Fatura): positive = expense, negative = refund/payment
      if (signedAmount > 0) {
        type = 'expense';
      } else {
        type = 'income';
        isRefund = !isBillPayment;
      }
    } else {
      // Bank account statement CSV: negative = expense, positive = income
      type = signedAmount < 0 ? 'expense' : 'income';
      isRefund =
        type === 'income' && !isBillPayment && isRefundOrReversalNotification(lowerRaw);
    }

    const title = cleanStatementDescription(rawDesc, type, isRefund, rowBank);

    const rowId = colMap.idCol >= 0 ? (cells[colMap.idCol] ?? '').trim() : '';
    const bankSlug = slugifyId(rowBank, 12);
    let externalId: string;
    if (rowId) {
      externalId = `stmt-${bankSlug}-${slugifyId(rowId, 36)}`;
    } else {
      const baseKey = `${date}-${Math.round(amount * 100)}-${slugifyId(title, 16)}`;
      const seq = (occurrenceCounter.get(baseKey) ?? 0) + 1;
      occurrenceCounter.set(baseKey, seq);
      externalId = `stmt-${bankSlug}-${baseKey}-${seq}`;
    }

    const categoryHint =
      colMap.categoryCol >= 0
        ? (cells[colMap.categoryCol] ?? '').trim() || undefined
        : undefined;

    rows.push({
      externalId,
      date,
      title,
      merchant: title,
      rawDescription: rawDesc,
      amount,
      type,
      sourceApp: rowBank,
      isRefund,
      isIgnored: isBillPayment,
      categoryHint,
      format: 'CSV',
      isCreditCardStatement,
    });
  }

  return {
    format: 'CSV',
    detectedBank,
    isCreditCardStatement,
    rows,
    skippedRows,
  };
}

/**
 * Parses an exported Brazilian bank statement file (OFX/QFX or CSV) with metadata.
 */
export function parseStatementWithMetadata(
  content: string,
  options: StatementParseOptions = {}
): ParsedStatementMetadata {
  const trimmed = content.trim();
  const isOfx =
    /<OFX>|<STMTTRN>|OFXHEADER:/i.test(trimmed.slice(0, 2000)) ||
    /\.(ofx|qfx)$/i.test(options.fileName ?? '');

  if (isOfx) {
    return parseOfxStatement(content, options);
  }
  return parseCsvStatement(content, options);
}

/**
 * Parses an exported Brazilian bank statement file (OFX/QFX or CSV) into normalized import rows.
 */
export function parseStatementContent(
  content: string,
  options: StatementParseOptions = {}
): StatementImportRow[] {
  return parseStatementWithMetadata(content, options).rows;
}

function dateDiffInDays(isoDateA: string, isoDateB: string): number {
  const a = new Date(`${isoDateA.slice(0, 10)}T12:00:00Z`).getTime();
  const b = new Date(`${isoDateB.slice(0, 10)}T12:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 999;
  return Math.round(Math.abs(a - b) / 86_400_000);
}

function extractMatchTokens(description: string): string[] {
  return normalizeClassifierText(description)
    .split(' ')
    .filter((token) => token.length >= 3 && !MATCH_STOP_WORDS.has(token));
}

function computeDescriptionSimilarityScore(descA: string, descB: string): number {
  const normA = normalizeClassifierText(descA);
  const normB = normalizeClassifierText(descB);
  if (!normA || !normB) return 0;
  if (normA === normB) return 5;
  if (normA.includes(normB) || normB.includes(normA)) return 4;

  const tokensA = extractMatchTokens(descA);
  const tokensB = extractMatchTokens(descB);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  const setB = new Set(tokensB);
  let overlap = 0;
  for (const token of tokensA) {
    if (setB.has(token)) {
      overlap += 1;
    } else if (
      token.length >= 4 &&
      tokensB.some(
        (other) => other.length >= 4 && (token.includes(other) || other.includes(token))
      )
    ) {
      overlap += 1;
    }
  }
  return overlap > 0 ? Math.min(4, overlap * 2) : 0;
}

/**
 * Reconciles parsed statement rows against existing BGD Cash transactions:
 * - Already imported externalIds -> 'duplicate' (skipped)
 * - Existing notification/bank/manual transactions matching amount + date (±2 days) + bank/text -> 'reconciled'
 * - Unmatched rows -> 'new' (auto-classified with the 4-layer engine)
 */
export function reconcileStatementRows(
  rows: StatementImportRow[],
  existing: TransactionLike[],
  categories: CategoryLike[],
  rules: ClassificationRuleLike[] = [],
  autoClassify = true
): StatementImportPreview {
  const existingByExternalId = new Set<string>();
  const existingById = new Set<string>();
  for (const tx of existing) {
    existingById.add(tx.id);
    if (tx.externalId) existingByExternalId.add(tx.externalId);
  }

  const consumedExistingIds = new Set<string>();
  const items: StatementPreviewItem[] = [];

  for (const row of rows) {
    const deterministicTxId = `tx-${row.externalId}`;
    const matchClass = classifyTransaction({
      description: row.title,
      type: row.type,
      isRefund: row.isRefund,
      categories,
      rules,
      autoClassify,
    });

    if (
      existingByExternalId.has(row.externalId) ||
      existingById.has(deterministicTxId)
    ) {
      items.push({
        row,
        status: 'duplicate',
        categoryId: matchClass.categoryId,
        categoryName: matchClass.categoryName,
        classificationReason: matchClass.reason,
        needsReview: false,
      });
      continue;
    }

    // Score existing unmatched transactions within ±2 days with exact same amount
    let bestMatch: { tx: TransactionLike; score: number } | null = null;
    for (const tx of existing) {
      if (consumedExistingIds.has(tx.id)) continue;

      const sameAmount =
        Math.abs(roundCurrency(tx.amount) - roundCurrency(row.amount)) < 0.01;
      if (!sameAmount) continue;

      const compatibleDirection =
        tx.type === row.type || (Boolean(tx.isIgnored) && row.isIgnored);
      if (!compatibleDirection) continue;

      const dayDelta = dateDiffInDays(tx.date, row.date);
      if (dayDelta > 2) continue;

      let score = dayDelta === 0 ? 3 : dayDelta === 1 ? 2 : 1;

      const txBank = (tx.sourceApp ?? '').toLowerCase();
      const rowBank = row.sourceApp.toLowerCase();
      const sameBank =
        Boolean(txBank) &&
        Boolean(rowBank) &&
        (txBank === rowBank || txBank.includes(rowBank) || rowBank.includes(txBank));
      if (sameBank) score += 3;

      const textScore = Math.max(
        computeDescriptionSimilarityScore(tx.title, row.title),
        computeDescriptionSimilarityScore(tx.title, row.rawDescription),
        tx.merchant ? computeDescriptionSimilarityScore(tx.merchant, row.title) : 0,
        tx.merchant
          ? computeDescriptionSimilarityScore(tx.merchant, row.rawDescription)
          : 0,
        tx.rawNotification
          ? computeDescriptionSimilarityScore(tx.rawNotification, row.title)
          : 0
      );
      score += textScore;

      // Require strong evidence: either same bank + close date (score >= 4) OR text similarity (textScore >= 2)
      if ((sameBank && score >= 4) || textScore >= 2) {
        if (!bestMatch || score > bestMatch.score) {
          bestMatch = { tx, score };
        }
      }
    }

    if (bestMatch) {
      consumedExistingIds.add(bestMatch.tx.id);
      const existingCat = categories.find((c) => c.id === bestMatch.tx.categoryId);
      items.push({
        row,
        status: 'reconciled',
        matchedTransactionId: bestMatch.tx.id,
        matchedTransactionTitle: bestMatch.tx.title,
        matchedTransactionDate: bestMatch.tx.date,
        categoryId: bestMatch.tx.categoryId,
        categoryName: existingCat?.name ?? matchClass.categoryName,
        classificationReason: 'memory',
        needsReview: false,
      });
      continue;
    }

    items.push({
      row,
      status: 'new',
      categoryId: matchClass.categoryId,
      categoryName: matchClass.categoryName,
      classificationReason: matchClass.reason,
      needsReview: matchClass.needsReview && !row.isIgnored,
    });
  }

  const newItems = items.filter((item) => item.status === 'new');
  const reconciledItems = items.filter((item) => item.status === 'reconciled');
  const duplicateItems = items.filter((item) => item.status === 'duplicate');

  let totalNewExpense = 0;
  let totalNewIncome = 0;
  for (const item of newItems) {
    if (item.row.isIgnored) continue;
    if (item.row.type === 'expense') {
      totalNewExpense += item.row.amount;
    } else if (item.row.isRefund) {
      totalNewExpense = Math.max(0, totalNewExpense - item.row.amount);
    } else {
      totalNewIncome += item.row.amount;
    }
  }

  const firstRow = rows[0];

  return {
    format: firstRow?.format ?? 'CSV',
    detectedBank: firstRow?.sourceApp ?? 'Extrato Bancário',
    isCreditCardStatement: Boolean(firstRow?.isCreditCardStatement),
    items,
    newItems,
    reconciledItems,
    duplicateItems,
    totalNewExpense: roundCurrency(totalNewExpense),
    totalNewIncome: roundCurrency(totalNewIncome),
    skippedRows: 0,
  };
}
