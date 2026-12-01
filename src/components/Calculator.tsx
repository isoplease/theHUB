import { useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import {
  CalculatorError,
  evaluateCalculatorExpression,
  type AngleMode,
  type CalculatorErrorCode,
} from '../services/calculator';
import {
  applyPercent as percentOf,
  currentEntry,
  findLastOperand,
  formatNumberText,
  isBalanced,
  lastTopLevelOperator,
  stripTrailingOperators,
  toggleLastSign,
  trailingOperation,
} from '../services/calculatorInput';
import { useLanguage } from '../i18n';

type CalculatorMode = 'standard' | 'scientific';
type ButtonVariant = 'default' | 'operator' | 'action' | 'equals';

interface CalculatorButtonProps {
  readonly children: ReactNode;
  readonly label?: string;
  readonly variant?: ButtonVariant;
  readonly className?: string;
  readonly onClick: () => void;
}

interface CalculationHistoryItem {
  id: string;
  expression: string;
  result: string;
  mode: CalculatorMode;
  angleMode: AngleMode;
  createdAt: string;
}

const OPERATOR_PATTERN = /[+\-*/^]$/;
const ATOMIC_OPERAND = /^(?:(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|pi|e|[a-z][a-z0-9]*\(.*\)|\(.*\))!*$/;
const LONG_NUMBER_DIGITS = 15;
const CALCULATION_HISTORY_KEY = 'dashboard-calculation-history-v1';
const MAX_HISTORY_ITEMS = 100;
const CALCULATOR_ERROR_KEYS: Record<CalculatorErrorCode, `calculator.error.${CalculatorErrorCode}`> = {
  unsupportedExpression: 'calculator.error.unsupportedExpression',
  unsupportedValue: 'calculator.error.unsupportedValue',
  unsupportedFunction: 'calculator.error.unsupportedFunction',
  unsupportedOperation: 'calculator.error.unsupportedOperation',
  factorialRange: 'calculator.error.factorialRange',
  powerTooLarge: 'calculator.error.powerTooLarge',
  nonReal: 'calculator.error.nonReal',
  undefinedTangent: 'calculator.error.undefinedTangent',
  emptyExpression: 'calculator.error.emptyExpression',
  expressionTooLong: 'calculator.error.expressionTooLong',
  invalidCharacter: 'calculator.error.invalidCharacter',
  incompleteExpression: 'calculator.error.incompleteExpression',
  calculationFailed: 'calculator.error.calculationFailed',
  nonFinite: 'calculator.error.nonFinite',
};

function loadCalculationHistory(): CalculationHistoryItem[] {
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(CALCULATION_HISTORY_KEY) ?? '[]',
    ) as CalculationHistoryItem[];
    if (!Array.isArray(stored)) return [];
    return stored.filter((item) => (
      typeof item?.id === 'string'
      && typeof item.expression === 'string'
      && typeof item.result === 'string'
      && (item.mode === 'standard' || item.mode === 'scientific')
      && (item.angleMode === 'DEG' || item.angleMode === 'RAD')
      && typeof item.createdAt === 'string'
    )).slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

function CalculatorButton({
  children,
  label,
  variant = 'default',
  className = '',
  onClick,
}: CalculatorButtonProps) {
  const variants: Record<ButtonVariant, string> = {
    default: 'border-theme-border bg-panel text-heading hover:bg-theme-accent-bg',
    operator: 'border-theme-accent/40 bg-theme-accent-bg text-heading hover:brightness-110',
    action: 'border-theme-border bg-transparent text-info hover:bg-panel',
    equals: 'border-theme-accent bg-theme-accent text-white hover:brightness-110',
  };

  return (
    <button
      type="button"
      aria-label={label}
      className={`min-h-11 cursor-pointer rounded-xl border px-2 py-2 text-sm font-semibold shadow-[0_5px_14px_rgba(14,26,69,0.08)] transition-all duration-150 hover:-translate-y-px active:translate-y-0 ${variants[variant]} ${className}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

// Long carried-over results (up to 64 digits) are shown rounded; the expression keeps full precision.
function shortenNumber(token: string): string {
  if (token.replace(/[^0-9]/g, '').length <= LONG_NUMBER_DIGITS) return token;
  const value = Number(token);
  return Number.isFinite(value) ? String(Number(value.toPrecision(12))) : token;
}

function displayExpression(value: string, decimalSeparator: ',' | '.'): string {
  return value
    .replaceAll('asin', 'sin⁻¹')
    .replaceAll('acos', 'cos⁻¹')
    .replaceAll('atan', 'tan⁻¹')
    .replaceAll('log(', 'ln(')
    .replaceAll('log10', 'log')
    .replaceAll('sqrt', '√')
    .replace(/\bpi\b/g, 'π')
    .replace(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/g, (token) => formatNumberText(shortenNumber(token), decimalSeparator))
    .replaceAll('*', '×')
    .replaceAll('/', '÷')
    .replaceAll('-', '−');
}

function closeParentheses(value: string): string {
  const missing = countCharacter(value, '(') - countCharacter(value, ')');
  return missing > 0 ? `${value}${')'.repeat(missing)}` : value;
}

function atomic(operand: string): string {
  return ATOMIC_OPERAND.test(operand) ? operand : `(${operand})`;
}

function endsWithValue(expression: string): boolean {
  return /(?:\d|\)|!|pi|e)$/.test(expression);
}

function countCharacter(value: string, character: string): number {
  return [...value].filter((entry) => entry === character).length;
}

interface CalculatorProps {
  readonly dragHandle?: ReactNode;
}

export function Calculator({ dragHandle }: CalculatorProps) {
  const { language, locale, t } = useLanguage();
  const decimalSeparator = language === 'tr' ? ',' : '.';
  const [mode, setMode] = useState<CalculatorMode>('standard');
  const [angleMode, setAngleMode] = useState<AngleMode>('DEG');
  const [expression, setExpression] = useState('');
  const [result, setResult] = useState('');
  const [history, setHistory] = useState('');
  const [error, setError] = useState('');
  const [justEvaluated, setJustEvaluated] = useState(false);
  const [replaceNext, setReplaceNext] = useState(false);
  const [lastOperation, setLastOperation] = useState<string | null>(null);
  const [calculationHistory, setCalculationHistory] = useState(loadCalculationHistory);
  const [historyOpen, setHistoryOpen] = useState(false);

  const updateCalculationHistory = (
    updater: (current: CalculationHistoryItem[]) => CalculationHistoryItem[],
  ) => {
    setCalculationHistory((current) => {
      const updated = updater(current).slice(0, MAX_HISTORY_ITEMS);
      window.localStorage.setItem(CALCULATION_HISTORY_KEY, JSON.stringify(updated));
      return updated;
    });
  };

  const removeHistoryItem = (id: string) => {
    updateCalculationHistory((current) => current.filter((item) => item.id !== id));
  };

  const clearCalculationHistory = () => {
    setCalculationHistory([]);
    window.localStorage.removeItem(CALCULATION_HISTORY_KEY);
  };

  const resetFeedback = () => {
    setError('');
    setResult('');
  };

  const errorText = (calculationError: unknown) => (
    calculationError instanceof CalculatorError
      ? t(CALCULATOR_ERROR_KEYS[calculationError.code])
      : t('calculator.genericError')
  );

  const showError = (calculationError: unknown) => {
    setError(errorText(calculationError));
    setResult('');
    setJustEvaluated(false);
    setReplaceNext(false);
  };

  // What the next typed number continues from: nothing after "=", the expression
  // without its last operand after √, x², ±, % (Windows replaces that value), else everything.
  const inputBase = (): string => {
    if (justEvaluated) return '';
    if (replaceNext) {
      const range = findLastOperand(expression);
      return range ? expression.slice(0, range.start) : expression;
    }
    return expression;
  };

  const commit = (next: string, options: { keepRepeat?: boolean } = {}) => {
    resetFeedback();
    setExpression(next);
    setJustEvaluated(false);
    setReplaceNext(false);
    if (!options.keepRepeat) setLastOperation(null);
  };

  const appendDigit = (digit: string) => {
    const base = inputBase();
    const entry = currentEntry(base);
    if (entry === '0' && base.endsWith('0')) {
      commit(`${base.slice(0, -1)}${digit}`, { keepRepeat: true });
      return;
    }
    commit(/(?:\)|!|pi|e)$/.test(base) && !entry ? `${base}*${digit}` : `${base}${digit}`, { keepRepeat: true });
  };

  const appendDecimal = () => {
    const base = inputBase();
    const entry = currentEntry(base);
    if (entry && (entry.includes('.') || entry.includes('e'))) return;
    if (entry) commit(`${base}.`, { keepRepeat: true });
    else commit(`${base}${/(?:\)|!|pi|e)$/.test(base) ? '*' : ''}0.`, { keepRepeat: true });
  };

  const appendOperator = (operator: string) => {
    let current = expression.replace(/[+\-*/^]+$/, '');
    if (!current) {
      commit(operator === '-' ? '-' : `0${operator}`);
      return;
    }
    if (current.endsWith('(')) {
      if (operator === '-') commit(`${current}-`);
      return;
    }
    // Standard mode works like the Windows calculator: each operator first
    // finishes the pending operation, so 5 + 3 + shows 8.
    if (mode === 'standard' && !justEvaluated && current === expression
      && isBalanced(current) && lastTopLevelOperator(current) > 0) {
      try {
        current = evaluateCalculatorExpression(current, angleMode).exact;
      } catch (calculationError) {
        showError(calculationError);
        return;
      }
    }
    commit(`${current}${operator}`);
  };

  // √, x², 1/x, n! and the scientific functions act on the current value,
  // like the Windows calculator: the result after "=", else the last operand
  // (or, right after an operator, the value before it).
  const applyUnary = (wrap: (operand: string) => string, functionName?: string) => {
    if (justEvaluated && expression) {
      commit(wrap(expression));
      setReplaceNext(true);
      return;
    }
    const range = findLastOperand(expression);
    if (range) {
      commit(`${expression.slice(0, range.start)}${wrap(expression.slice(range.start))}`);
      setReplaceNext(true);
      return;
    }
    const left = stripTrailingOperators(expression);
    const leftRange = findLastOperand(left);
    if (leftRange && OPERATOR_PATTERN.test(expression)) {
      commit(`${expression}${wrap(left.slice(leftRange.start))}`);
      setReplaceNext(true);
      return;
    }
    if (functionName) commit(`${expression}${functionName}(`);
  };

  const appendFunction = (functionName: string) => {
    applyUnary((operand) => `${functionName}(${operand})`, functionName);
  };

  const appendSquare = () => applyUnary((operand) => `${atomic(operand)}^2`);
  const applyReciprocal = () => applyUnary((operand) => `1/${atomic(operand)}`);
  const appendFactorial = () => applyUnary((operand) => `${atomic(operand)}!`);

  const appendConstant = (constant: 'pi' | 'e') => {
    const base = inputBase();
    commit(`${base}${endsWithValue(base) ? '*' : ''}${constant}`);
  };

  const appendParenthesis = (parenthesis: '(' | ')') => {
    if (parenthesis === '(') {
      const base = inputBase();
      commit(`${base}${endsWithValue(base) ? '*' : ''}(`);
      return;
    }
    if (countCharacter(expression, '(') <= countCharacter(expression, ')') || !endsWithValue(expression)) return;
    commit(`${expression})`);
  };

  const applyPercent = () => {
    const next = percentOf(expression);
    if (!next) return;
    commit(next);
    setReplaceNext(true);
  };

  const toggleSign = () => {
    const wasEvaluated = justEvaluated;
    commit(toggleLastSign(expression), { keepRepeat: true });
    if (wasEvaluated || findLastOperand(expression)) setReplaceNext(true);
  };

  const clear = () => {
    setExpression('');
    setResult('');
    setHistory('');
    setError('');
    setJustEvaluated(false);
    setReplaceNext(false);
    setLastOperation(null);
  };

  // Windows "CE" (Delete key): clear only the value being entered.
  const clearEntry = () => {
    if (justEvaluated) {
      clear();
      return;
    }
    const range = findLastOperand(expression);
    commit(range ? expression.slice(0, range.start) : expression, { keepRepeat: true });
  };

  const backspace = () => {
    if (justEvaluated) {
      setHistory('');
      return;
    }
    commit(replaceNext ? inputBase() : expression.slice(0, -1), { keepRepeat: true });
  };

  const calculate = () => {
    if (!expression) return;
    let source = expression;
    let operation: string | null;
    if (justEvaluated || (lastOperation && /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/.test(expression))) {
      // "=" again repeats the last operation (5 + 3 = = → 8, 11), also on a newly typed number.
      if (!lastOperation) return;
      source = `${expression}${lastOperation}`;
      operation = lastOperation;
    } else {
      if (OPERATOR_PATTERN.test(source)) {
        // "5 + =" uses the value before the operator again: 5 + 5.
        const left = stripTrailingOperators(source);
        const range = findLastOperand(left);
        source = range ? `${source}${left.slice(range.start)}` : left;
      }
      source = closeParentheses(source);
      operation = trailingOperation(source);
    }

    try {
      const calculation = evaluateCalculatorExpression(source, angleMode);
      const formattedExpression = displayExpression(source, decimalSeparator);
      const formattedResult = displayExpression(calculation.display, decimalSeparator);
      setHistory(`${formattedExpression} =`);
      setExpression(calculation.exact);
      setResult(formattedResult);
      setError('');
      setJustEvaluated(true);
      setReplaceNext(false);
      setLastOperation(operation);
      updateCalculationHistory((current) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          expression: formattedExpression,
          result: formattedResult,
          mode,
          angleMode,
          createdAt: new Date().toISOString(),
        },
        ...current,
      ]);
    } catch (calculationError) {
      showError(calculationError);
    }
  };

  const handleKeyboard = (event: ReactKeyboardEvent<HTMLElement>) => {
    const actions: Record<string, () => void> = {
      '.': appendDecimal,
      ',': appendDecimal,
      '(': () => appendParenthesis('('),
      ')': () => appendParenthesis(')'),
      Enter: calculate,
      '=': calculate,
      Backspace: backspace,
      Escape: clear,
      Delete: clearEntry,
      '%': applyPercent,
      F9: toggleSign,
      r: applyReciprocal,
      R: applyReciprocal,
      '@': () => appendFunction('sqrt'),
      '!': appendFactorial,
    };
    let action: (() => void) | undefined;
    if (/^\d$/.test(event.key)) action = () => appendDigit(event.key);
    else if (['+', '-', '*', '/', '^'].includes(event.key)) action = () => appendOperator(event.key);
    else action = actions[event.key];
    if (!action || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    action();
  };

  // Top line: the finished calculation after "=", otherwise what is pending
  // before the value being entered. Big line: that value, the error, or the result.
  const pendingExpression = (() => {
    if (justEvaluated || error) return history;
    const range = findLastOperand(expression);
    const pending = range ? expression.slice(0, range.start) : expression;
    return displayExpression(pending, decimalSeparator);
  })();
  const shownValue = (() => {
    if (error) return error;
    if (justEvaluated) return result;
    const entry = currentEntry(expression);
    if (entry && expression.endsWith(entry)) {
      const entryStart = expression.length - entry.length;
      const negative = entryStart > 0 && expression[entryStart - 1] === '-'
        && (entryStart === 1 || /[(+\-*/^]/.test(expression[entryStart - 2]));
      return `${negative ? '−' : ''}${formatNumberText(entry, decimalSeparator)}`;
    }
    const source = stripTrailingOperators(expression);
    const range = findLastOperand(source);
    if (!range) return expression.endsWith('-') ? '−' : '0';
    const operand = source.slice(range.start);
    try {
      return displayExpression(evaluateCalculatorExpression(closeParentheses(operand), angleMode).display, decimalSeparator);
    } catch {
      return displayExpression(operand, decimalSeparator);
    }
  })();
  const shownValueSize = error
    ? 'text-2xl leading-8'
    : shownValue.length > 22 ? 'text-2xl leading-8'
      : shownValue.length > 16 ? 'text-3xl leading-10'
        : shownValue.length > 12 ? 'text-4xl leading-12' : 'text-5xl leading-12';

  return (
    <section
      className="relative self-start rounded-3xl border border-theme-border bg-card p-5 pb-16 shadow-[var(--shadow)] outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40"
      aria-label={t('calculator.label')}
      tabIndex={0}
      onKeyDown={handleKeyboard}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <p className="hidden">Calculator</p>
          <h2 className="text-[1.1rem] font-bold text-heading">{t('calculator.title')}</h2>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl border border-theme-border bg-panel p-1" aria-label={t('calculator.mode')}>
            {(['standard', 'scientific'] as const).map((entry) => (
              <button
                key={entry}
                type="button"
                aria-pressed={mode === entry}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mode === entry ? 'bg-theme-accent text-white' : 'text-info hover:text-heading'
                }`}
                onClick={() => setMode(entry)}
              >
                {entry === 'standard' ? t('calculator.standard') : t('calculator.scientific')}
              </button>
            ))}
          </div>
          {dragHandle}
        </div>
      </div>

      <div
        className="relative isolate mb-3 min-h-[108px] overflow-hidden rounded-2xl border border-[#7f8d69] bg-[#aab891] px-4 py-3 text-right shadow-[inset_0_2px_8px_rgba(35,48,30,0.38),inset_0_-1px_2px_rgba(255,255,230,0.5),0_0_16px_rgba(184,215,142,0.18)] before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:bg-[radial-gradient(circle,rgba(41,57,36,0.2)_0_0.7px,transparent_0.9px)] before:[background-size:8px_8px] after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:bg-[linear-gradient(115deg,rgba(255,255,255,0.23)_0%,transparent_34%,transparent_72%,rgba(255,255,255,0.1)_100%)]"
        aria-label={t('calculator.display')}
      >
        <div
          className="min-h-6 truncate text-xl font-bold tracking-[0.08em] text-[#33452d] drop-shadow-[0_0_2px_rgba(54,75,45,0.2)] [direction:rtl] [font-family:'DS_Digital',ui-monospace,monospace]"
          title={pendingExpression}
        >
          {/* rtl keeps the end of a long expression visible; the bdi keeps its own order. */}
          <bdi>{pendingExpression}</bdi>
        </div>
        <output
          className={`mt-1 block min-h-12 break-all ${shownValueSize} font-bold tracking-[0.08em] drop-shadow-[0_0_3px_rgba(54,75,45,0.32)] [font-family:'DS_Digital',ui-monospace,monospace] ${error ? 'text-red-800' : 'text-[#263622]'}`}
          aria-live="polite"
          aria-label={t('calculator.result')}
        >
          {shownValue}
        </output>
      </div>

      {mode === 'scientific' && (
        <div className="mb-3 grid grid-cols-5 gap-2">
          <CalculatorButton
            variant="action"
            label={t('calculator.angleUnit', { mode: angleMode })}
            onClick={() => setAngleMode((current) => current === 'DEG' ? 'RAD' : 'DEG')}
          >
            {angleMode}
          </CalculatorButton>
          <CalculatorButton onClick={() => appendFunction('sin')}>sin</CalculatorButton>
          <CalculatorButton onClick={() => appendFunction('cos')}>cos</CalculatorButton>
          <CalculatorButton onClick={() => appendFunction('tan')}>tan</CalculatorButton>
          <CalculatorButton label="Pi" onClick={() => appendConstant('pi')}>π</CalculatorButton>

          <CalculatorButton label={t('calculator.inverseSine')} onClick={() => appendFunction('asin')}>sin⁻¹</CalculatorButton>
          <CalculatorButton label={t('calculator.inverseCosine')} onClick={() => appendFunction('acos')}>cos⁻¹</CalculatorButton>
          <CalculatorButton label={t('calculator.inverseTangent')} onClick={() => appendFunction('atan')}>tan⁻¹</CalculatorButton>
          <CalculatorButton label={t('calculator.naturalLog')} onClick={() => appendFunction('log')}>ln</CalculatorButton>
          <CalculatorButton label={t('calculator.base10Log')} onClick={() => appendFunction('log10')}>log</CalculatorButton>

          <CalculatorButton label={t('calculator.squareRoot')} onClick={() => appendFunction('sqrt')}>√x</CalculatorButton>
          <CalculatorButton label={t('calculator.square')} onClick={appendSquare}>x²</CalculatorButton>
          <CalculatorButton label={t('calculator.power')} onClick={() => appendOperator('^')}>xʸ</CalculatorButton>
          <CalculatorButton label={t('calculator.factorial')} onClick={appendFactorial}>n!</CalculatorButton>
          <CalculatorButton label={t('calculator.reciprocal')} onClick={applyReciprocal}>1/x</CalculatorButton>
        </div>
      )}

      <div className="grid grid-cols-4 gap-2">
        <CalculatorButton variant="action" onClick={clear}>C</CalculatorButton>
        <CalculatorButton variant="action" label={t('calculator.backspace')} onClick={backspace}>⌫</CalculatorButton>
        <CalculatorButton variant="action" onClick={() => appendParenthesis('(')}>(</CalculatorButton>
        <CalculatorButton variant="action" onClick={() => appendParenthesis(')')}>)</CalculatorButton>

        {['7', '8', '9'].map((digit) => (
          <CalculatorButton key={digit} onClick={() => appendDigit(digit)}>{digit}</CalculatorButton>
        ))}
        <CalculatorButton variant="operator" label={t('calculator.divide')} onClick={() => appendOperator('/')}>÷</CalculatorButton>

        {['4', '5', '6'].map((digit) => (
          <CalculatorButton key={digit} onClick={() => appendDigit(digit)}>{digit}</CalculatorButton>
        ))}
        <CalculatorButton variant="operator" label={t('calculator.multiply')} onClick={() => appendOperator('*')}>×</CalculatorButton>

        {['1', '2', '3'].map((digit) => (
          <CalculatorButton key={digit} onClick={() => appendDigit(digit)}>{digit}</CalculatorButton>
        ))}
        <CalculatorButton variant="operator" label={t('calculator.subtract')} onClick={() => appendOperator('-')}>−</CalculatorButton>

        <CalculatorButton label={t('calculator.toggleSign')} onClick={toggleSign}>±</CalculatorButton>
        <CalculatorButton onClick={() => appendDigit('0')}>0</CalculatorButton>
        <CalculatorButton label={t('calculator.decimal')} onClick={appendDecimal}>{decimalSeparator}</CalculatorButton>
        <CalculatorButton variant="operator" label={t('calculator.add')} onClick={() => appendOperator('+')}>+</CalculatorButton>

        <CalculatorButton label={t('calculator.percent')} onClick={applyPercent}>%</CalculatorButton>
        {mode === 'standard' ? (
          <>
            <CalculatorButton label={t('calculator.squareRoot')} onClick={() => appendFunction('sqrt')}>√x</CalculatorButton>
            <CalculatorButton label={t('calculator.square')} onClick={appendSquare}>x²</CalculatorButton>
            <CalculatorButton variant="equals" label={t('calculator.calculate')} onClick={calculate}>=</CalculatorButton>
          </>
        ) : (
          <CalculatorButton variant="equals" className="col-span-3" label={t('calculator.calculate')} onClick={calculate}>=</CalculatorButton>
        )}
      </div>

      {historyOpen && (
        <div className="absolute right-5 bottom-16 left-5 z-30 flex max-h-[360px] flex-col overflow-hidden rounded-2xl border border-theme-border bg-card p-3.5 shadow-[var(--shadow)]">
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <h3 className="font-bold text-heading">{t('calculator.history')}</h3>
            <div className="flex items-center gap-2">
              {calculationHistory.length > 0 && (
                <button
                  type="button"
                  className="cursor-pointer rounded-lg border border-red-400/50 bg-red-500/10 px-2 py-1.5 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/20"
                  onClick={clearCalculationHistory}
                >
                  {t('common.deleteAll')}
                </button>
              )}
              <button
                type="button"
                className="grid size-7 cursor-pointer place-items-center rounded-lg bg-panel text-sm text-heading"
                aria-label={t('calculator.closeHistory')}
                onClick={() => setHistoryOpen(false)}
              >
                ×
              </button>
            </div>
          </div>
          {calculationHistory.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-2 overflow-y-auto p-0 pr-1">
              {calculationHistory.map((item) => (
                <li key={item.id} className="rounded-xl bg-panel px-3 py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs text-info" title={item.expression}>{item.expression} =</p>
                      <p className="mt-0.5 break-all text-sm font-semibold text-heading">{item.result}</p>
                    </div>
                    <button
                      type="button"
                      className="shrink-0 cursor-pointer rounded-md border border-red-400/40 bg-red-500/10 px-1.5 py-0.5 text-[0.65rem] font-semibold text-red-200 transition-colors hover:bg-red-500/20"
                      aria-label={t('calculator.deleteHistoryItem', { expression: item.expression })}
                      onClick={() => removeHistoryItem(item.id)}
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                  <p className="mt-1 text-[0.65rem] text-info">
                    {item.mode === 'scientific' ? `${t('calculator.scientific')} · ${item.angleMode}` : t('calculator.standard')} ·{' '}
                    {new Date(item.createdAt).toLocaleString(locale)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-info">{t('calculator.noHistory')}</p>
          )}
        </div>
      )}

      <button
        type="button"
        className="absolute right-5 bottom-5 cursor-pointer rounded-xl border border-theme-border bg-panel px-3 py-2 text-xs font-semibold text-heading transition-transform hover:-translate-y-px"
        aria-expanded={historyOpen}
        onClick={() => setHistoryOpen((current) => !current)}
      >
        {t('common.history')}{calculationHistory.length > 0 ? ` (${calculationHistory.length})` : ''}
      </button>
    </section>
  );
}
