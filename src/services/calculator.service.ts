class MathParser {
  private position = 0;

  constructor(private readonly tokens: string[]) {}

  parse(): number {
    const value = this.parseExpression();
    if (this.position !== this.tokens.length || !Number.isFinite(value)) {
      throw new Error("Invalid calculation.");
    }
    return value;
  }

  private parseExpression(): number {
    let value = this.parseTerm();
    while (this.peek() === "+" || this.peek() === "-") {
      const operator = this.consume();
      const right = this.parseTerm();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  }

  private parseTerm(): number {
    let value = this.parsePower();
    while (this.peek() === "*" || this.peek() === "/") {
      const operator = this.consume();
      const right = this.parsePower();
      if (operator === "/" && right === 0) {
        throw new Error("Cannot divide by zero.");
      }
      value = operator === "*" ? value * right : value / right;
    }
    return value;
  }

  private parsePower(): number {
    const left = this.parseUnary();
    if (this.peek() !== "^") return left;
    this.consume();
    const value = left ** this.parsePower();
    if (!Number.isFinite(value)) throw new Error("Result is too large.");
    return value;
  }

  private parseUnary(): number {
    if (this.peek() === "+") {
      this.consume();
      return this.parseUnary();
    }
    if (this.peek() === "-") {
      this.consume();
      return -this.parseUnary();
    }
    if (this.peek() === "sqrt") {
      this.consume();
      const value = this.parseUnary();
      if (value < 0) throw new Error("Square root of a negative number.");
      return Math.sqrt(value);
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    if (this.peek() === "(") {
      this.consume();
      const value = this.parseExpression();
      if (this.consume() !== ")") throw new Error("Missing closing parenthesis.");
      return value;
    }
    const token = this.consume();
    if (!token || !/^\d+(?:\.\d+)?$/.test(token)) {
      throw new Error("Expected a number.");
    }
    return Number(token);
  }

  private peek(): string | undefined {
    return this.tokens[this.position];
  }

  private consume(): string | undefined {
    return this.tokens[this.position++];
  }
}

function parseLocalizedNumber(value: string): number {
  const normalized = value.includes(",")
    ? value.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(?:\.\d{3})+$/.test(value)
      ? value.replace(/\./g, "")
      : value;
  const number = Number(normalized);
  if (!Number.isFinite(number)) throw new Error("Invalid number.");
  return number;
}

function normalizeExpression(input: string): string {
  let expression = input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/quanto e|qual e|calcula(?:r)?|resolve|por favor|mt\b/g, " ")
    .replace(/multiplicado por|vezes|\bx\b|×/g, " * ")
    .replace(/dividido por|dividido|÷/g, " / ")
    .replace(/mais/g, " + ")
    .replace(/menos/g, " - ")
    .replace(/raiz quadrada de\s*([\d.,]+)/g, "sqrt($1)")
    .replace(/[?¿!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  expression = expression.replace(/\bde\b/g, " ").replace(/\bsobre\b/g, " ");
  expression = expression.replace(/\ba\s+(?=sqrt\b)/g, " ");

  const numberMatches = expression.match(/\d[\d.,]*/g) ?? [];
  for (const source of [...new Set(numberMatches)]) {
    const parsed = parseLocalizedNumber(source);
    expression = expression.replaceAll(source, String(parsed));
  }
  return expression;
}

export function evaluateMathExpression(expression: string): number {
  const normalized = normalizeExpression(expression);
  const tokens = normalized.match(/sqrt|\d+(?:\.\d+)?|[()+\-*/^]/g) ?? [];
  if (!tokens.length || tokens.join("") !== normalized.replace(/\s/g, "")) {
    throw new Error("Unsupported mathematical expression.");
  }
  const result = new MathParser(tokens).parse();
  if (!Number.isFinite(result) || Math.abs(result) > 1e15) {
    throw new Error("Result is outside the supported range.");
  }
  return result;
}

function formatResult(value: number): string {
  return new Intl.NumberFormat("pt-MZ", {
    maximumFractionDigits: 8,
  }).format(value);
}

export function calculateRequest(text: string): string | undefined {
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  const discount = normalized.match(
    /desconto\s+de\s+([\d.,]+)\s*%\s+(?:sobre|em)\s+([\d.,]+)/,
  );
  if (discount) {
    const rate = parseLocalizedNumber(discount[1]!) / 100;
    const price = parseLocalizedNumber(discount[2]!);
    return `Preço com desconto: ${formatResult(price * (1 - rate))} MT (poupas ${formatResult(price * rate)} MT).`;
  }

  const percentage = normalized.match(
    /([\d.,]+)\s*%\s*(?:de|sobre)\s*([\d.,]+)/,
  );
  if (percentage) {
    return formatResult(
      (parseLocalizedNumber(percentage[1]!) / 100) *
        parseLocalizedNumber(percentage[2]!),
    );
  }

  const looksLikeCalculation =
    /\b(calcula(?:r)?|quanto e|resolve|raiz quadrada)\b/.test(normalized) ||
    /[+*/^÷×]/.test(normalized) ||
    /\d\s*-\s*\d/.test(normalized);
  if (!looksLikeCalculation) return undefined;

  try {
    return formatResult(evaluateMathExpression(text));
  } catch {
    return "Não consegui interpretar esse cálculo. Envia uma expressão simples, por exemplo: 25 × (12 + 8).";
  }
}
