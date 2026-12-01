// Pure helpers for editing the calculator's expression string the way the
// Windows calculator behaves. The expression uses the evaluator's syntax:
// numbers (results may use exponent form, e.g. 1.5e+60), + - * / ^ !, parentheses,
// function calls such as sqrt( ... ), and the constants pi and e.

const NUMBER_AT_END = /(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/;
const BINARY_OPERATORS = new Set(['+', '-', '*', '/', '^']);
const PLAIN_NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/;

export interface Range {
  readonly start: number;
  readonly end: number;
}

function isOperandEnd(character: string | undefined): boolean {
  return character !== undefined && /[\d.)!ie]/.test(character);
}

/** True when the '-' or '+' at index is a sign (unary), not a binary operator. */
function isUnaryAt(expression: string, index: number): boolean {
  if (index === 0) return true;
  const previous = expression[index - 1];
  if (previous === 'e' && /\d/.test(expression[index - 2] ?? '')) return true; // exponent sign: 1e-5
  return !isOperandEnd(previous);
}

/** The operand that ends the expression: a number, pi or e, or a (function) group, with trailing "!". */
export function findLastOperand(expression: string): Range | null {
  let cursor = expression.length;
  while (cursor > 0 && expression[cursor - 1] === '!') cursor -= 1;
  if (cursor === 0) return null;

  const last = expression[cursor - 1];
  let start: number;
  if (last === ')') {
    let depth = 0;
    let index = cursor - 1;
    for (; index >= 0; index -= 1) {
      if (expression[index] === ')') depth += 1;
      else if (expression[index] === '(') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    if (index < 0) return null;
    // Include a function name directly before the group: sqrt(…), log10(…).
    const functionName = expression.slice(0, index).match(/[a-z][a-z0-9]*$/)?.[0] ?? '';
    start = index - functionName.length;
  } else if (expression.slice(0, cursor).endsWith('pi')) {
    start = cursor - 2;
  } else if (last === 'e' && !/\d/.test(expression[cursor - 2] ?? '')) {
    start = cursor - 1;
  } else {
    const match = expression.slice(0, cursor).match(NUMBER_AT_END);
    if (!match) return null;
    start = cursor - match[0].length;
  }
  return { start, end: expression.length };
}

/** The number being typed at the end of the expression, if any ("12", "0.", "1.5e+60"). */
export function currentEntry(expression: string): string {
  const match = expression.match(NUMBER_AT_END);
  if (!match) return '';
  const start = expression.length - match[0].length;
  // "pi" and the constant "e" are not typed numbers.
  if (start > 0 && /[a-z]/.test(expression[start - 1]) && expression[start - 1] !== 'e') return '';
  return match[0];
}

/** Replace the last operand with wrap(operand); null when there is no operand to apply to. */
export function wrapLastOperand(expression: string, wrap: (operand: string) => string): string | null {
  const range = findLastOperand(expression);
  if (!range) return null;
  return `${expression.slice(0, range.start)}${wrap(expression.slice(range.start))}`;
}

/** Windows "±": negate only the current operand. */
export function toggleLastSign(expression: string): string {
  const range = findLastOperand(expression);
  if (!range) {
    if (expression.endsWith('-') && isUnaryAt(expression, expression.length - 1)) return expression.slice(0, -1);
    return `${expression}-`;
  }
  const operand = expression.slice(range.start);
  const negated = operand.match(/^\(-(.*)\)$/);
  if (negated && findLastOperand(negated[1])?.start === 0) {
    return `${expression.slice(0, range.start)}${negated[1]}`;
  }
  if (range.start > 0 && expression[range.start - 1] === '-' && isUnaryAt(expression, range.start - 1)) {
    return `${expression.slice(0, range.start - 1)}${operand}`;
  }
  return `${expression.slice(0, range.start)}(-${operand})`;
}

/** Index of the last binary operator outside parentheses, or -1. */
export function lastTopLevelOperator(expression: string): number {
  let depth = 0;
  for (let index = expression.length - 1; index >= 0; index -= 1) {
    const character = expression[index];
    if (character === ')') depth += 1;
    else if (character === '(') depth -= 1;
    else if (depth === 0 && BINARY_OPERATORS.has(character)) {
      if ((character === '-' || character === '+') && isUnaryAt(expression, index)) continue;
      return index;
    }
  }
  return -1;
}

/** The last "operator operand" pair (e.g. "+3" in "5+3"), repeated when "=" is pressed again. */
export function trailingOperation(expression: string): string | null {
  const index = lastTopLevelOperator(expression);
  if (index <= 0 || index === expression.length - 1) return null;
  const operation = expression.slice(index);
  return findLastOperand(operation.slice(1)) ? operation : null;
}

export function isBalanced(expression: string): boolean {
  let depth = 0;
  for (const character of expression) {
    if (character === '(') depth += 1;
    else if (character === ')') depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/**
 * Windows "%": after + or − the entry becomes that percent of the value before
 * the operator (200 + 10% → 200 + 20); after × or ÷, or alone, it is entry / 100.
 * The result is one parenthesised group, so a following x² or ± applies to all of it.
 */
export function applyPercent(expression: string): string | null {
  const range = findLastOperand(expression);
  if (!range) return null;
  const operand = expression.slice(range.start);
  const before = expression.slice(0, range.start);
  const operator = before.at(-1);
  const value = PLAIN_NUMBER.test(operand) ? operand : `(${operand})`;
  if ((operator === '+' || operator === '-') && before.length > 1 && !isUnaryAt(before, before.length - 1)) {
    const base = before.slice(0, -1);
    return `${before}(${PLAIN_NUMBER.test(base) ? base : `(${base})`}*${value}/100)`;
  }
  return `${before}(${value}/100)`;
}

/** The expression without trailing operators and open parentheses, for previews. */
export function stripTrailingOperators(expression: string): string {
  return expression.replace(/[+\-*/^(]+$/, '');
}

/** Group a plain number for display: 1234567.5 → "1.234.567,5" (tr) or "1,234,567.5" (en). */
export function formatNumberText(value: string, decimalSeparator: ',' | '.'): string {
  const match = value.match(/^(-?)(\d*)(\.?)(\d*)(e[+-]?\d+)?$/);
  if (!match) return value;
  const [, sign, integer, dot, fraction, exponent = ''] = match;
  const groupSeparator = decimalSeparator === ',' ? '.' : ',';
  const grouped = exponent ? integer : integer.replace(/\B(?=(\d{3})+(?!\d))/g, groupSeparator);
  return `${sign}${grouped}${dot ? decimalSeparator : ''}${fraction}${exponent}`;
}
