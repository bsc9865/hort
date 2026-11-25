import { tokenize } from './parse.js';

/** Writes an operator value, quoting it when it contains spaces or quotes. */
export function formatOperator(operator: string, value: string, negated = false): string {
  const clean = value.replace(/"/g, '').trim();
  const formatted = /\s/.test(clean) ? `"${clean}"` : clean;
  return `${negated ? '-' : ''}${operator}:${formatted}`;
}

/** Values of the (not negated) operator in the query, in order. */
export function getOperatorValues(query: string, operator: string): string[] {
  return tokenize(query)
    .filter((token) => token.operator === operator && !token.negated && token.value !== '')
    .map((token) => token.value);
}

/**
 * Replaces all (not negated) occurrences of an operator with the given values; an empty list
 * removes it. Everything else in the query – words, phrases, other operators, exclusions – stays
 * exactly as typed. `matches` limits which occurrences are replaced (e.g. only some `is:` values).
 */
export function setOperatorValues(
  query: string,
  operator: string,
  values: string[],
  matches: (value: string) => boolean = () => true,
): string {
  const kept = tokenize(query)
    .filter(
      (token) =>
        !(token.operator === operator && !token.negated && matches(token.value.toLowerCase())),
    )
    .map((token) => token.raw);
  return [...kept, ...values.map((value) => formatOperator(operator, value))].join(' ');
}
