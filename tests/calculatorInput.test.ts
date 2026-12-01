import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPercent,
  currentEntry,
  findLastOperand,
  formatNumberText,
  isBalanced,
  lastTopLevelOperator,
  stripTrailingOperators,
  toggleLastSign,
  trailingOperation,
  wrapLastOperand,
} from '../src/services/calculatorInput.ts';

const lastOperand = (expression: string) => {
  const range = findLastOperand(expression);
  return range ? expression.slice(range.start) : null;
};

test('son işleneni bulur: sayı, sabit, parantez, fonksiyon ve faktöriyel', () => {
  assert.equal(lastOperand('5+12'), '12');
  assert.equal(lastOperand('5+0.5'), '0.5');
  assert.equal(lastOperand('2*pi'), 'pi');
  assert.equal(lastOperand('2*e'), 'e');
  assert.equal(lastOperand('3+(1+2)'), '(1+2)');
  assert.equal(lastOperand('3+sqrt(16)'), 'sqrt(16)');
  assert.equal(lastOperand('3+log10(100)'), 'log10(100)');
  assert.equal(lastOperand('2+5!'), '5!');
  assert.equal(lastOperand('1.5e+60'), '1.5e+60');
  assert.equal(lastOperand('2*1e-31'), '1e-31');
  assert.equal(lastOperand('5+'), null);
  assert.equal(lastOperand(''), null);
});

test('yazılmakta olan sayıyı ayırt eder', () => {
  assert.equal(currentEntry('5+12'), '12');
  assert.equal(currentEntry('5+0.'), '0.');
  assert.equal(currentEntry('5+'), '');
  assert.equal(currentEntry('2*pi'), '');
  assert.equal(currentEntry('sqrt(9)'), '');
  assert.equal(currentEntry('-1.5e+60'), '1.5e+60');
});

test('√, x² ve 1/x yalnızca son işlenene uygulanır', () => {
  assert.equal(wrapLastOperand('5+16', (x) => `sqrt(${x})`), '5+sqrt(16)');
  assert.equal(wrapLastOperand('(1+2)', (x) => `(${x})^2`), '((1+2))^2');
  assert.equal(wrapLastOperand('5+', (x) => x), null);
});

test('± yalnızca son sayının işaretini değiştirir ve geri alır', () => {
  assert.equal(toggleLastSign('5+3'), '5+(-3)');
  assert.equal(toggleLastSign('5+(-3)'), '5+3');
  assert.equal(toggleLastSign('-8'), '8');
  assert.equal(toggleLastSign('8'), '(-8)');
  assert.equal(toggleLastSign(''), '-');
  assert.equal(toggleLastSign('-'), '');
  assert.equal(toggleLastSign('5*'), '5*-');
});

test('= tekrarı için son işlemi bulur', () => {
  assert.equal(trailingOperation('5+3'), '+3');
  assert.equal(trailingOperation('2*3+4'), '+4');
  assert.equal(trailingOperation('10-2'), '-2');
  assert.equal(trailingOperation('2^3'), '^3');
  assert.equal(trailingOperation('(1+2)'), null);
  assert.equal(trailingOperation('-5'), null);
  assert.equal(trailingOperation('5*-3'), '*-3');
  assert.equal(trailingOperation('1e-5'), null);
  assert.equal(lastTopLevelOperator('1e-5+2'), 4);
});

test('yüzdeyi Windows gibi hesaplar ve tek grup olarak yazar', () => {
  assert.equal(applyPercent('200+10'), '200+(200*10/100)');
  assert.equal(applyPercent('200-10'), '200-(200*10/100)');
  assert.equal(applyPercent('3*4+10'), '3*4+((3*4)*10/100)');
  assert.equal(applyPercent('50*10'), '50*(10/100)');
  assert.equal(applyPercent('25'), '(25/100)');
  assert.equal(applyPercent('-25'), '-(25/100)');
  assert.equal(applyPercent('5+sqrt(16)'), '5+(5*(sqrt(16))/100)');
  assert.equal(applyPercent('5+'), null);
  assert.equal(findLastOperand('(25/100)')?.start, 0);
});

test('parantez dengesi ve sondaki işleçler', () => {
  assert.equal(isBalanced('(1+2)*(3'), false);
  assert.equal(isBalanced('(1+2)'), true);
  assert.equal(isBalanced(')('), false);
  assert.equal(stripTrailingOperators('5+3*('), '5+3');
});

test('sayıları binlik ayırıcıyla gösterir', () => {
  assert.equal(formatNumberText('1234567.5', ','), '1.234.567,5');
  assert.equal(formatNumberText('1234567.5', '.'), '1,234,567.5');
  assert.equal(formatNumberText('-1000', ','), '-1.000');
  assert.equal(formatNumberText('0.', ','), '0,');
  assert.equal(formatNumberText('123', ','), '123');
  assert.equal(formatNumberText('1.5e+60', ','), '1,5e+60');
});
