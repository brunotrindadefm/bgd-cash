import type {
  BuiltinKeywordEntry,
  CategoryLike,
  ClassificationResult,
  ClassificationRuleLike,
  TransactionType,
} from './domain-types';

/**
 * Normalizes text by lowercasing, stripping accents, and trimming extra spaces
 * while preserving `*` so card-descriptor prefixes like `99*` remain distinguishable.
 */
export function normalizeClassifierText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts a clean merchant or PIX identifier from a transaction description
 * so that user category selections can be remembered for future notifications.
 */
export function extractMerchantKey(description: string): string {
  const preCleaned = description
    // Strip installment counters (e.g. "parcela 2/12", "2/12") and dd/mm(/yyyy) dates before punctuation stripping
    .replace(/\bparcela\s*\d+(?:\s*(?:de|\/)\s*\d+)?\b/gi, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ');

  const normalized = normalizeClassifierText(preCleaned);
  const cleaned = normalized
    .replace(
      /^(?:(?:estorno|pix enviado|pix recebido|compra cartao|debito automatico|pagamento|ted|doc)(?:\s+|$))+/g,
      ''
    )
    .replace(/\b(parcela\s*\d+\s*\d*|agendado)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return normalizeClassifierText(description);
  const tokens = cleaned.split(' ').filter((token) => token.length >= 2);
  return tokens.slice(0, 3).join(' ') || cleaned;
}

/**
 * Built-in default redirect keywords mapped to canonical category group names.
 * User-created/learned rules always take precedence over this dictionary.
 */
export const BUILTIN_KEYWORD_MAP: Record<string, string[]> = {
  Comida: [
    '99food',
    '99 food',
    'uber eats',
    'ubereats',
    'ifood',
    'rappi',
    'keeta',
    'ze delivery',
    'aiqfome',
    'burger king',
    'burger',
    'mcdonalds',
    'mc donalds',
    'bk ',
    'kfc',
    'popeyes',
    'subway',
    'habibs',
    'madero',
    'jeronimo',
    'coco bambu',
    'spoleto',
    'giraffas',
    'bobs',
    'dominos',
    'pizza hut',
    'cacau show',
    'kopenhagen',
    'bacio di latte',
    'restaurante',
    'padaria',
    'panificadora',
    'pao ',
    'lanchonete',
    'hamburgueria',
    'cafeteria',
    'cafe',
    'starbucks',
    'sushi',
    'temakeria',
    'pizzaria',
    'pizza',
    'outback',
    'comida',
    'almoco',
    'jantar',
    'confeitaria',
    'doceria',
    'churrascaria',
    'bistro',
    'sorveteria',
    'acai',
    'marmita',
    'marmitaria',
    'pastelaria',
    'esfiharia',
    'rotisseria',
    'cantina',
  ],
  Mercado: [
    'supernosso',
    'super nosso',
    'supermercados bh',
    'supermercado bh',
    'verdemar',
    'epa supermercado',
    'epa ',
    'mart minas',
    'apoio mineiro',
    'villefort',
    'supermercado',
    'mercado',
    'carrefour',
    'pao de acucar',
    'minuto pao',
    'assai',
    'atacadao',
    'sams club',
    'sam s club',
    'hortifruti',
    'sacolao',
    'acougue',
    'oba ',
    'st marche',
    'angeloni',
    'guanabara',
    'mundial',
    'prezunic',
    'zona sul',
    'bistek',
    'condor',
    'muffato',
    'festval',
    'sonda',
    'hirota',
    'savegnago',
    'tenda atacado',
    'roldao',
    'mateus',
    'nordestao',
    'extrabom',
    'extra ',
    'supermercado dia',
    'dia brasil',
    'zaffari',
    'hipermercado',
    'minimercado',
    'mercearia',
    'emporio',
    'armazem',
    'atacarejo',
    'fort atacadista',
    'bretas',
    'comper',
    'nagumo',
    'shibata',
    'makro',
  ],
  Transporte: [
    'uber',
    '99app',
    '99pop',
    '99 pop',
    '99taxi',
    '99*',
    'cabify',
    'indrive',
    'buser',
    'clickbus',
    'flixbus',
    'blablacar',
    'localiza',
    'movida',
    'unidas',
    'posto',
    'shell',
    'shellbox',
    'ipiranga',
    'abastece ai',
    'petrobras',
    'br mania',
    'combustivel',
    'gasolina',
    'etanol',
    'estacionamento',
    'estapar',
    'sem parar',
    'veloe',
    'conectcar',
    'pedagio',
    'metro',
    'bilhete unico',
    'bhbus',
    'riocard',
    'onibus',
    'rodoviaria',
    'seguro auto',
    'porto seguro',
    'oficina',
    'borracharia',
    'lavajato',
    'lava jato',
    'ipva',
    'detran',
    'licenciamento',
  ],
  Moradia: [
    'aluguel',
    'quintoandar',
    'quinto andar',
    'condominio',
    'iptu',
    'energia',
    'conta de luz',
    'enel',
    'cpfl',
    'cemig',
    'copel',
    'celesc',
    'equatorial',
    'neoenergia',
    'energisa',
    'light',
    'agua',
    'sabesp',
    'copasa',
    'sanepar',
    'cedae',
    'comgas',
    'ultragaz',
    'supergasbras',
    'internet',
    'vivo fibra',
    'claro',
    'oi fibra',
    'tim live',
    'starlink',
    'reforma',
    'leroy merlin',
    'telhanorte',
    'madeiramadeira',
    'tok stok',
    'mobly',
    'camicado',
  ],
  Assinaturas: [
    'netflix',
    'spotify',
    'amazon prime',
    'prime video',
    'disney',
    'hbo',
    'max',
    'globoplay',
    'paramount',
    'crunchyroll',
    'deezer',
    'tidal',
    'apple',
    'icloud',
    'google one',
    'google play',
    'youtube',
    'meli mais',
    'chatgpt',
    'openai',
    'claude',
    'anthropic',
    'cursor',
    'github',
    'notion',
    'figma',
    'adobe',
    'canva',
    'microsoft 365',
    'office 365',
    'dropbox',
    'assinatura',
    'xbox',
    'game pass',
    'playstation',
    'psn',
    'nintendo',
    'steam',
    'audible',
    'duolingo',
    'strava',
  ],
  Saúde: [
    'droga',
    'drogaria',
    'drogaria araujo',
    'araujo',
    'farmacia',
    'raia',
    'drogasil',
    'pacheco',
    'drogaria sao paulo',
    'pague menos',
    'panvel',
    'nissei',
    'venancio',
    'ultrafarma',
    'unimed',
    'amil',
    'hapvida',
    'notredame',
    'intermedica',
    'bradesco saude',
    'sulamerica',
    'plano de saude',
    'consulta',
    'medico',
    'clinica',
    'dentista',
    'odonto',
    'hospital',
    'laboratorio',
    'hermes pardini',
    'fleury',
    'lavoisier',
    'exame',
    'psicologo',
    'terapia',
    'fisioterapia',
    'academia',
    'smart fit',
    'smartfit',
    'bluefit',
    'bodytech',
    'pratique',
    'gympass',
    'wellhub',
    'totalpass',
  ],
  Lazer: [
    'cinema',
    'cinemark',
    'kinoplex',
    'cinepolis',
    'ingresso',
    'sympla',
    'eventim',
    'ticketmaster',
    'show',
    'teatro',
    'bar ',
    'boteco',
    'choperia',
    'cervejaria',
    'pub',
    'balada',
    'viagem',
    'hotel',
    'pousada',
    'airbnb',
    'booking',
    'decolar',
    'latam',
    'azul',
    'gol',
    'parque',
    'festa',
    'livraria',
    'leitura',
  ],
  Compras: [
    'amazon',
    'mercado livre',
    'mercadolivre',
    'mercado pago',
    'mercadopago',
    'shopee',
    'shein',
    'temu',
    'aliexpress',
    'magalu',
    'magazine luiza',
    'casas bahia',
    'ponto frio',
    'fast shop',
    'kabum',
    'pichau',
    'terabyte',
    'renner',
    'zara',
    'riachuelo',
    'c&a',
    'hering',
    'youcom',
    'nike',
    'adidas',
    'centauro',
    'netshoes',
    'decathlon',
    'dafiti',
    'sephora',
    'boticario',
    'natura',
    'shopping',
    'americanas',
    'kalunga',
    'petz',
    'cobasi',
    'petlove',
  ],
  Salário: [
    'salario',
    'pagamento mensal',
    'folha',
    'holerite',
    'adiantamento',
    'decimo terceiro',
    '13o',
    'ferias',
    'plr',
    'pro labore',
    'prolabore',
    'remuneracao',
    'vencimentos',
  ],
  'Renda Extra': [
    'recarga',
    'beneficio',
    'vale alimentacao',
    'vale refeicao',
    'freelance',
    'freela',
    'consultoria',
    'pix recebido',
    'dividendo',
    'dividendos',
    'jcp',
    'rendimento',
    'resgate',
    'cashback',
    'comissao',
    'bonus',
    'reembolso',
    'restituicao',
  ],
};

/**
 * Synonyms for default category names covering both Kashi and BGD Cash native categories,
 * plus common user renames (e.g. "Mercado" -> "Supermercado", "Comida" -> "Alimentação").
 */
export const CATEGORY_NAME_ALIASES: Record<string, string[]> = {
  comida: ['comida', 'alimentacao', 'restaurante', 'restaurantes', 'delivery', 'refeicao'],
  mercado: ['mercado', 'supermercado', 'supermercados', 'feira', 'mantimentos'],
  transporte: ['transporte', 'mobilidade', 'carro', 'combustivel', 'uber'],
  moradia: ['moradia', 'casa', 'habitacao', 'contas', 'contas de casa'],
  assinaturas: ['assinaturas', 'assinatura', 'streaming', 'servicos', 'apps'],
  saude: ['saude', 'farmacia', 'bem estar', 'academia'],
  lazer: ['lazer', 'entretenimento', 'viagem', 'viagens', 'diversao'],
  compras: ['compras', 'shopping', 'vestuario', 'roupas', 'loja'],
  salario: ['salario', 'salarios', 'entradas', 'receitas', 'renda', 'ganhos', 'renda fixa'],
  'renda extra': ['renda extra', 'freelance', 'freela', 'entradas', 'receitas', 'renda', 'ganhos'],
  entradas: ['entradas', 'receitas', 'renda', 'salario', 'renda extra', 'ganhos'],
  outros: ['outros', 'geral', 'diversos', 'sem categoria'],
};

function findCategoryForBuiltinGroup(
  targetCategoryName: string,
  categories: CategoryLike[]
): CategoryLike | undefined {
  const normalizedTarget = normalizeClassifierText(targetCategoryName);
  const exact = categories.find(
    (c) => normalizeClassifierText(c.name) === normalizedTarget
  );
  if (exact) return exact;

  const aliases = CATEGORY_NAME_ALIASES[normalizedTarget];
  if (!aliases) return undefined;

  for (const alias of aliases) {
    const match = categories.find((c) => normalizeClassifierText(c.name) === alias);
    if (match) return match;
  }

  return undefined;
}

function isCategoryCompatible(
  category: CategoryLike,
  type: TransactionType,
  treatAsRefund: boolean
): boolean {
  if (category.type === 'both') return true;
  if (type === 'expense') {
    return category.type === 'expense';
  }
  // Income transactions can use income categories, or expense categories when it is a refund
  return category.type === 'income' || (treatAsRefund && category.type === 'expense');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeyword(
  normalizedKw: string,
  normalizedDesc: string,
  normalizedDescNoStar: string
): boolean {
  if (!normalizedKw) return false;
  const escaped = escapeRegExp(normalizedKw);

  if (normalizedKw.endsWith('*')) {
    return new RegExp(`(?:^|\\s)${escaped}`).test(normalizedDesc);
  }

  if (normalizedKw.length <= 3) {
    if (new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(normalizedDesc)) {
      return true;
    }
    if (!normalizedKw.includes('*')) {
      return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(normalizedDescNoStar);
    }
    return false;
  }

  return (
    normalizedDesc.includes(normalizedKw) ||
    (!normalizedKw.includes('*') && normalizedDescNoStar.includes(normalizedKw))
  );
}

/**
 * Returns the flat list of built-in default redirect keywords and their canonical category names
 * for display in Settings accordions.
 */
export function getBuiltinKeywordList(): BuiltinKeywordEntry[] {
  const result: BuiltinKeywordEntry[] = [];
  for (const [categoryName, keywords] of Object.entries(BUILTIN_KEYWORD_MAP)) {
    for (const kw of keywords) {
      const trimmed = kw.trim();
      if (trimmed) {
        result.push({ keyword: trimmed, categoryName });
      }
    }
  }
  return result;
}

export interface BuiltinCategoryRedirectGroup {
  categoryName: string;
  matchedCategory?: CategoryLike;
  keywords: string[];
}

/**
 * Returns the built-in default redirect dictionary grouped by canonical category name
 * and resolved against the user's active categories.
 */
export function getBuiltinCategoryRedirects(
  categories: CategoryLike[]
): BuiltinCategoryRedirectGroup[] {
  return Object.entries(BUILTIN_KEYWORD_MAP).map(([categoryName, keywords]) => ({
    categoryName,
    matchedCategory: findCategoryForBuiltinGroup(categoryName, categories),
    keywords: keywords.map((kw) => kw.trim()),
  }));
}

export interface ClassifyTransactionParams {
  description: string;
  type: TransactionType;
  isRefund?: boolean;
  categories: CategoryLike[];
  rules?: ClassificationRuleLike[];
  autoClassify?: boolean;
}

/**
 * 4-layer transaction classification engine:
 * 1. User's learned merchant/PIX memory rules (sorted by hitCount desc, conf 0.98, needsReview: false)
 * 2. Built-in BR keyword dictionary + Category.keywords (longest keyword wins, conf 0.92, needsReview: true)
 * 3. Direct match against custom category name (>= 3 chars, conf 0.85, reason: 'category-name', needsReview: true)
 * 4. Type-appropriate fallback ("Outros" or first compatible category, conf 0.35, needsReview: true)
 */
export function classifyTransaction(
  params: ClassifyTransactionParams
): ClassificationResult {
  const {
    description,
    type,
    isRefund = false,
    categories,
    rules = [],
    autoClassify = true,
  } = params;

  const normalizedDesc = normalizeClassifierText(description);
  const normalizedDescNoStar = normalizedDesc
    .replace(/\*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const merchantKey = extractMerchantKey(description);
  const treatAsRefund = isRefund || normalizedDesc.startsWith('estorno');

  const compatibleCategories = categories.filter(
    (c) => c.type === type || c.type === 'both'
  );
  const pool = compatibleCategories.length > 0 ? compatibleCategories : categories;
  const fallbackCategory =
    pool.find((c) => normalizeClassifierText(c.name) === 'outros') ??
    pool[0] ??
    categories[0];

  if (!normalizedDesc) {
    return {
      categoryId: fallbackCategory?.id ?? '',
      categoryName: fallbackCategory?.name ?? 'Outros',
      confidence: 0.2,
      reason: 'fallback',
      needsReview: true,
    };
  }

  // Layer 1: User's learned merchant/PIX memory rules (skipped when autoClassify === false)
  if (autoClassify && rules.length > 0) {
    const sortedRules = [...rules].sort((a, b) => b.hitCount - a.hitCount);
    for (const rule of sortedRules) {
      const normalizedRuleKey = normalizeClassifierText(rule.keyword);
      const normalizedRuleNoStar = normalizedRuleKey
        .replace(/\*/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (
        normalizedRuleKey.length >= 2 &&
        (normalizedDesc.includes(normalizedRuleKey) ||
          (normalizedRuleNoStar.length >= 2 &&
            normalizedDescNoStar.includes(normalizedRuleNoStar)) ||
          merchantKey === normalizedRuleKey)
      ) {
        const matchedCat = categories.find((c) => c.id === rule.categoryId);
        if (matchedCat && isCategoryCompatible(matchedCat, type, treatAsRefund)) {
          return {
            categoryId: matchedCat.id,
            categoryName: matchedCat.name,
            confidence: 0.98,
            reason: 'memory',
            needsReview: false,
            matchedKeyword: rule.keyword,
          };
        }
      }
    }
  }

  // Layer 2: Built-in keyword dictionary + Category.keywords (most specific / longest keyword wins)
  let bestKeywordMatch: {
    category: CategoryLike;
    keyword: string;
    length: number;
  } | null = null;

  for (const [targetCategoryName, keywords] of Object.entries(BUILTIN_KEYWORD_MAP)) {
    const category = findCategoryForBuiltinGroup(targetCategoryName, categories);
    if (!category || !isCategoryCompatible(category, type, treatAsRefund)) continue;

    for (const kw of keywords) {
      const normalizedKw = normalizeClassifierText(kw);
      if (!normalizedKw) continue;

      if (
        matchesKeyword(normalizedKw, normalizedDesc, normalizedDescNoStar) &&
        (!bestKeywordMatch || normalizedKw.length > bestKeywordMatch.length)
      ) {
        bestKeywordMatch = {
          category,
          keyword: kw.trim(),
          length: normalizedKw.length,
        };
      }
    }
  }

  // Also check custom keywords defined directly on each CategoryLike
  for (const category of categories) {
    if (!category.keywords?.length) continue;
    if (!isCategoryCompatible(category, type, treatAsRefund)) continue;

    for (const kw of category.keywords) {
      const normalizedKw = normalizeClassifierText(kw);
      if (!normalizedKw) continue;

      if (
        matchesKeyword(normalizedKw, normalizedDesc, normalizedDescNoStar) &&
        (!bestKeywordMatch || normalizedKw.length > bestKeywordMatch.length)
      ) {
        bestKeywordMatch = {
          category,
          keyword: kw.trim(),
          length: normalizedKw.length,
        };
      }
    }
  }

  if (bestKeywordMatch) {
    return {
      categoryId: bestKeywordMatch.category.id,
      categoryName: bestKeywordMatch.category.name,
      confidence: 0.92,
      reason: 'keyword',
      needsReview: true,
      matchedKeyword: bestKeywordMatch.keyword,
    };
  }

  // Layer 3: Direct match on custom category name (>= 3 chars)
  const namePool = categories.filter((c) =>
    isCategoryCompatible(c, type, treatAsRefund)
  );
  let bestNameMatch: { category: CategoryLike; length: number } | null = null;
  for (const category of namePool) {
    const normCatName = normalizeClassifierText(category.name);
    if (
      normCatName.length >= 3 &&
      matchesKeyword(normCatName, normalizedDesc, normalizedDescNoStar) &&
      (!bestNameMatch || normCatName.length > bestNameMatch.length)
    ) {
      bestNameMatch = { category, length: normCatName.length };
    }
  }

  if (bestNameMatch) {
    return {
      categoryId: bestNameMatch.category.id,
      categoryName: bestNameMatch.category.name,
      confidence: 0.85,
      reason: 'category-name',
      needsReview: true,
      matchedKeyword: bestNameMatch.category.name,
    };
  }

  // Layer 4: Fallback
  return {
    categoryId: fallbackCategory?.id ?? '',
    categoryName: fallbackCategory?.name ?? 'Outros',
    confidence: 0.35,
    reason: 'fallback',
    needsReview: true,
  };
}
