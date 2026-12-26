import assert from "node:assert/strict";
import test from "node:test";
import { calculateRequest, evaluateMathExpression } from "../dist/services/calculator.service.js";

test("calculator handles arithmetic, grouping, square roots and percentages", () => {
  assert.equal(evaluateMathExpression("25 × (12 + 8)"), 500);
  assert.equal(calculateRequest("Quanto é 25% de 850?"), "212,5");
  assert.match(calculateRequest("Calcula o desconto de 15% sobre 2.500 MT"), /2\s?125/);
  assert.equal(calculateRequest("Qual é a raiz quadrada de 144?"), "12");
});

test("calculator rejects code, malformed input and division by zero", () => {
  assert.throws(() => evaluateMathExpression("process.exit()"));
  assert.throws(() => evaluateMathExpression("5 / 0"));
  assert.match(calculateRequest("resolve 3 + )"), /Não consegui interpretar/);
});
