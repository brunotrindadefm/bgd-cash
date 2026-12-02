import { describe, expect, it } from 'vitest';
import {
  formatBrl,
  formatBrlInput,
  formatRelativeDayHeader,
  formatShortMonthLabel,
  getCurrentMonthKey,
  getPreviousMonthKey,
  isValidPostedAt,
  parseBrlInput,
  parseBrlInputOrNull,
  roundCurrency,
  shiftMonthKey,
  toSaoPauloDateString,
} from './currency';

describe('Currency and Date Helpers (currency.ts)', () => {
  it('rounds currency without IEEE-754 floating-point drift', () => {
    expect(roundCurrency(19.99 + 3.05)).toBe(23.04);
    expect(roundCurrency(0.1 + 0.2)).toBe(0.3);
    expect(roundCurrency(-1.005)).toBe(-1.01);
    expect(roundCurrency(0)).toBe(0);
    expect(roundCurrency(-0)).toBe(0);
    expect(roundCurrency(Number.NaN)).toBe(0);
  });

  it('formats BRL currency values and editable inputs properly', () => {
    const formatted = formatBrl(1234.56);
    expect(formatted).toContain('R$');
    expect(formatted).toContain('1.234,56');

    expect(formatBrlInput(64.9)).toBe('64,90');
    expect(formatBrlInput(1234.56)).toBe('1234,56');
    expect(formatBrlInput(-5)).toBe('');
  });

  it('parses pt-BR and international currency inputs safely', () => {
    expect(parseBrlInput('64,90')).toBe(64.9);
    expect(parseBrlInput('64.90')).toBe(64.9);
    expect(parseBrlInput('1.234,56')).toBe(1234.56);
    expect(parseBrlInput('1,234.56')).toBe(1234.56);
    expect(parseBrlInput('R$ 1.200,00')).toBe(1200);
    expect(parseBrlInput('1.200')).toBe(1200);
    expect(parseBrlInput('1.200.000')).toBe(1200000);
    expect(parseBrlInput('0,50')).toBe(0.5);
    expect(parseBrlInput('45')).toBe(45);
    expect(parseBrlInput('0.125')).toBe(0.13);

    expect(parseBrlInput('')).toBe(0);
    expect(parseBrlInput('0')).toBe(0);
    expect(parseBrlInput('0,00')).toBe(0);
    expect(parseBrlInput('-10,00')).toBe(0);
    expect(parseBrlInput('abc')).toBe(0);
    expect(parseBrlInput('12,34,56')).toBe(0);
    expect(parseBrlInput('1.23,45')).toBe(0);
    expect(parseBrlInput('12,')).toBe(0);

    expect(parseBrlInputOrNull('invalid')).toBeNull();
  });

  it('formats dates in America/Sao_Paulo without rolling late-evening BRT to next UTC day', () => {
    // 2026-11-23 22:30 BRT === 2026-11-24 01:30 UTC
    const lateEveningUtc = new Date('2026-11-24T01:30:00.000Z');
    expect(toSaoPauloDateString(lateEveningUtc)).toBe('2026-11-23');
    expect(toSaoPauloDateString(lateEveningUtc.getTime())).toBe('2026-11-23');
    expect(getCurrentMonthKey(lateEveningUtc)).toBe('2026-11');

    // Invalid date gracefully falls back to valid YYYY-MM-DD
    expect(toSaoPauloDateString(Number.NaN)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(toSaoPauloDateString(new Date('not-a-date'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('computes previous/shifted month keys and short pt-BR month labels', () => {
    expect(getPreviousMonthKey('2026-01')).toBe('2025-12');
    expect(getPreviousMonthKey('2026-11')).toBe('2026-10');
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
    expect(shiftMonthKey('2026-03', -3)).toBe('2025-12');

    expect(formatShortMonthLabel('2026-01')).toBe('Jan');
    expect(formatShortMonthLabel('2026-02')).toBe('Fev');
    expect(formatShortMonthLabel('2026-05')).toBe('Mai');
    expect(formatShortMonthLabel('2026-12')).toBe('Dez');
    expect(formatShortMonthLabel('2026-11-20')).toBe('Nov');
  });

  it('formats relative day headers (Hoje, Ontem, dd mmm)', () => {
    expect(formatRelativeDayHeader('2026-11-23', '2026-11-23')).toBe('Hoje');
    expect(formatRelativeDayHeader('2026-11-22', '2026-11-23')).toBe('Ontem');
    expect(formatRelativeDayHeader('2026-11-20', '2026-11-23')).toBe('20 nov');
    expect(formatRelativeDayHeader('2026-01-01', '2026-01-02')).toBe('Ontem');
    expect(formatRelativeDayHeader('2025-12-31', '2026-01-01')).toBe('Ontem');
    expect(formatRelativeDayHeader('2026-02-05', '2026-11-23')).toBe('05 fev');
    expect(formatRelativeDayHeader('')).toBe('Sem data');
  });

  it('validates postedAt timestamps against >90d past and >5min future bounds', () => {
    const now = Date.UTC(2026, 10, 24, 15, 0, 0);
    expect(isValidPostedAt(now, now)).toBe(true);
    expect(isValidPostedAt(now - 89 * 86_400_000, now)).toBe(true);
    expect(isValidPostedAt(now + 4 * 60_000, now)).toBe(true);

    expect(isValidPostedAt(now - 91 * 86_400_000, now)).toBe(false);
    expect(isValidPostedAt(now + 6 * 60_000, now)).toBe(false);
    expect(isValidPostedAt(0, now)).toBe(false);
    expect(isValidPostedAt(Number.NaN, now)).toBe(false);
  });
});
