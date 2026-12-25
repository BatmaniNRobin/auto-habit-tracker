import { load } from 'js-yaml';
import type { HabitEvent } from './events.js';
import { pairReadingEvents } from './reading.js';
import { DEFAULT_TIMEZONE, eachDay, logicalDay } from './time.js';

export interface HabitRule {
  id: string;
  when: string;
  partial?: string;
  graceDays?: number;
}

export interface HabitDay {
  habitId: string;
  day: string;
  met: boolean;
  progress: number;
  value: number;
  details: Record<string, unknown>;
}

type Primitive = string | number | boolean | null;
type Value = Primitive | undefined;
type Node =
  | { kind: 'literal'; value: Primitive }
  | { kind: 'variable'; name: string }
  | { kind: 'not'; input: Node }
  | { kind: 'binary'; op: string; left: Node; right: Node }
  | { kind: 'function'; name: string; args: Token[][] };

interface Token {
  kind: 'number' | 'string' | 'identifier' | 'variable' | 'symbol';
  value: string;
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /\s*(>=|<=|==|!=|[()=,+\-*/<>]|\$[A-Za-z_]\w*|\d+(?:\.\d+)?|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|[A-Za-z_][\w.-]*)/y;
  let position = 0;
  while (position < input.length) {
    while (/\s/.test(input[position] ?? '')) position += 1;
    if (position >= input.length) break;
    pattern.lastIndex = position;
    const match = pattern.exec(input);
    if (!match || match.index !== position) throw new Error(`cannot tokenize expression near: ${input.slice(position)}`);
    const raw = match[1];
    position = pattern.lastIndex;
    const kind = /^\d/.test(raw)
      ? 'number'
      : raw.startsWith('$')
        ? 'variable'
        : raw.startsWith("'") || raw.startsWith('"')
          ? 'string'
          : /^[A-Za-z_]/.test(raw)
            ? 'identifier'
            : 'symbol';
    tokens.push({ kind, value: raw });
  }
  return tokens;
}

function unquote(raw: string): string {
  if (raw.startsWith('"')) return JSON.parse(raw) as string;
  return raw.slice(1, -1).replace(/\\'/g, "'");
}

class Parser {
  private position = 0;
  constructor(private readonly tokens: Token[]) {}

  parse(): Node {
    const node = this.parseOr();
    if (this.position !== this.tokens.length) throw new Error(`unexpected token: ${this.peek()?.value ?? 'end'}`);
    return node;
  }

  private peek(): Token | undefined {
    return this.tokens[this.position];
  }

  private next(): Token {
    const token = this.tokens[this.position];
    if (!token) throw new Error('unexpected end of expression');
    this.position += 1;
    return token;
  }

  private takeKeyword(keyword: string): boolean {
    const token = this.peek();
    if (token?.kind === 'identifier' && token.value === keyword) {
      this.position += 1;
      return true;
    }
    return false;
  }

  private parseOr(): Node {
    let left = this.parseAnd();
    while (this.takeKeyword('or')) left = { kind: 'binary', op: 'or', left, right: this.parseAnd() };
    return left;
  }

  private parseAnd(): Node {
    let left = this.parseNot();
    while (this.takeKeyword('and')) left = { kind: 'binary', op: 'and', left, right: this.parseNot() };
    return left;
  }

  private parseNot(): Node {
    if (this.takeKeyword('not')) return { kind: 'not', input: this.parseNot() };
    return this.parseComparison();
  }

  private parseComparison(): Node {
    const left = this.parseAdditive();
    const token = this.peek();
    if (token && ['>=', '<=', '==', '!=', '>', '<'].includes(token.value)) {
      this.next();
      return { kind: 'binary', op: token.value, left, right: this.parseAdditive() };
    }
    return left;
  }

  private parseAdditive(): Node {
    let left = this.parseMultiplicative();
    while (this.peek()?.value === '+' || this.peek()?.value === '-') {
      const op = this.next().value;
      left = { kind: 'binary', op, left, right: this.parseMultiplicative() };
    }
    return left;
  }

  private parseMultiplicative(): Node {
    let left = this.parseUnary();
    while (this.peek()?.value === '*' || this.peek()?.value === '/') {
      const op = this.next().value;
      left = { kind: 'binary', op, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): Node {
    if (this.peek()?.value === '-') {
      this.next();
      return { kind: 'binary', op: '*', left: { kind: 'literal', value: -1 }, right: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Node {
    const token = this.next();
    if (token.kind === 'number') return { kind: 'literal', value: Number(token.value) };
    if (token.kind === 'string') return { kind: 'literal', value: unquote(token.value) };
    if (token.kind === 'variable') return { kind: 'variable', name: token.value.slice(1) };
    if (token.value === '(') {
      const node = this.parseOr();
      if (this.next().value !== ')') throw new Error('missing closing parenthesis');
      return node;
    }
    if (token.kind === 'identifier') {
      if (token.value === 'true' || token.value === 'false') return { kind: 'literal', value: token.value === 'true' };
      if (this.peek()?.value === '(') return this.parseFunction(token.value);
      return { kind: 'variable', name: token.value };
    }
    throw new Error(`unexpected token: ${token.value}`);
  }

  private parseFunction(name: string): Node {
    this.next(); // opening parenthesis
    const args: Token[][] = [];
    let current: Token[] = [];
    let depth = 0;
    while (this.position < this.tokens.length) {
      const token = this.next();
      if (token.value === '(') depth += 1;
      if (token.value === ')') {
        if (depth === 0) {
          if (current.length > 0) args.push(current);
          return { kind: 'function', name, args };
        }
        depth -= 1;
      }
      if (token.value === ',' && depth === 0) {
        args.push(current);
        current = [];
      } else {
        current.push(token);
      }
    }
    throw new Error(`missing closing parenthesis for ${name}`);
  }
}

interface EvaluationContext {
  events: HabitEvent[];
  variables: Record<string, unknown>;
}

function getPath(value: unknown, path: string): unknown {
  let current = value;
  for (const part of path.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function tokenLiteral(token: Token, context: EvaluationContext): Primitive {
  if (token.kind === 'number') return Number(token.value);
  if (token.kind === 'string') return unquote(token.value);
  if (token.kind === 'variable') {
    const value = context.variables[token.value.slice(1)];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
    throw new Error(`variable ${token.value} is missing or not scalar`);
  }
  if (token.value === 'true' || token.value === 'false') return token.value === 'true';
  return token.value;
}

function filterFrom(segment: Token[], context: EvaluationContext): { key: string; expected: Primitive } {
  if (segment.length !== 3 || segment[0].kind !== 'identifier' || segment[1].value !== '=') {
    throw new Error(`invalid event filter: ${segment.map((token) => token.value).join(' ')}`);
  }
  return { key: segment[0].value, expected: tokenLiteral(segment[2], context) };
}

function eventValue(event: HabitEvent, key: string): unknown {
  if (key === 'source' || key === 'type' || key === 'day' || key === 'win' || key === 'ts' || key === 'id') return event[key];
  if (key.startsWith('payload.')) return getPath(event.payload, key.slice('payload.'.length));
  return undefined;
}

function matches(event: HabitEvent, filters: { key: string; expected: Primitive }[]): boolean {
  return filters.every((filter) => eventValue(event, filter.key) === filter.expected);
}

function evaluateFunction(node: Extract<Node, { kind: 'function' }>, context: EvaluationContext): Value {
  const name = node.name;
  if (!['exists', 'count', 'sum'].includes(name)) throw new Error(`unsupported rule function: ${name}`);
  if (name === 'sum') {
    if (node.args.length === 0 || node.args[0].length !== 1 || node.args[0][0].kind !== 'identifier') {
      throw new Error('sum requires a payload field followed by event filters');
    }
    const field = node.args[0][0].value;
    const filters = node.args.slice(1).map((segment) => filterFrom(segment, context));
    return context.events
      .filter((event) => matches(event, filters))
      .reduce((total, event) => {
        const value = eventValue(event, field);
        return total + (typeof value === 'number' ? value : 0);
      }, 0);
  }
  const filters = node.args.map((segment) => filterFrom(segment, context));
  const count = context.events.filter((event) => matches(event, filters)).length;
  return name === 'exists' ? count > 0 : count;
}

function truthy(value: Value): boolean {
  return typeof value === 'number' ? value !== 0 : Boolean(value);
}

function evaluateNode(node: Node, context: EvaluationContext): Value {
  if (node.kind === 'literal') return node.value;
  if (node.kind === 'variable') {
    const value = context.variables[node.name];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
    throw new Error(`variable ${node.name} is missing or not scalar`);
  }
  if (node.kind === 'not') return !truthy(evaluateNode(node.input, context));
  if (node.kind === 'function') return evaluateFunction(node, context);

  if (node.op === 'and') return truthy(evaluateNode(node.left, context)) && truthy(evaluateNode(node.right, context));
  if (node.op === 'or') return truthy(evaluateNode(node.left, context)) || truthy(evaluateNode(node.right, context));
  const left = evaluateNode(node.left, context);
  const right = evaluateNode(node.right, context);
  if (node.op === '+') return Number(left) + Number(right);
  if (node.op === '-') return Number(left) - Number(right);
  if (node.op === '*') return Number(left) * Number(right);
  if (node.op === '/') return Number(left) / Number(right);
  if (node.op === '==') return left === right;
  if (node.op === '!=') return left !== right;
  if (node.op === '>=') return Number(left) >= Number(right);
  if (node.op === '<=') return Number(left) <= Number(right);
  if (node.op === '>') return Number(left) > Number(right);
  if (node.op === '<') return Number(left) < Number(right);
  throw new Error(`unsupported operator: ${node.op}`);
}

export function compileExpression(expression: string): Node {
  return new Parser(tokenize(expression)).parse();
}

export function loadRulesYaml(yamlText: string): HabitRule[] {
  const parsed = load(yamlText) as unknown;
  if (!Array.isArray(parsed)) throw new Error('habit rules YAML must be an array');
  return parsed.map((item) => {
    const rule = item as Record<string, unknown>;
    if (typeof rule.id !== 'string' || typeof rule.when !== 'string') throw new Error('each rule requires string id and when');
    const graceDays = rule.graceDays ?? rule.grace_days;
    return {
      id: rule.id,
      when: rule.when,
      partial: typeof rule.partial === 'string' ? rule.partial : undefined,
      graceDays: typeof graceDays === 'number' ? graceDays : undefined,
    };
  });
}

function clampProgress(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function evaluateRuleForDay(
  rule: HabitRule,
  events: HabitEvent[],
  variables: Record<string, unknown> = {},
): HabitDay & { habitId: string } {
  const windowsMet = new Set(events.filter((event) => event.type === 'brush' && event.win).map((event) => event.win)).size;
  const context: EvaluationContext = { events, variables: { ...variables, windows_met: windowsMet } };
  const outcome = evaluateNode(compileExpression(rule.when), context);
  const met = truthy(outcome);
  const numericOutcome = typeof outcome === 'number' ? outcome : met ? 1 : 0;
  const progress = rule.partial
    ? clampProgress(Number(evaluateNode(compileExpression(rule.partial), context)))
    : met
      ? 1
      : 0;
  const readingMinutes = events.reduce((total, event) => {
    const minutes = event.type === 'reading' ? event.payload.minutes : 0;
    return total + (typeof minutes === 'number' ? minutes : 0);
  }, 0);
  return {
    habitId: rule.id,
    day: events[0]?.day ?? '',
    met,
    progress,
    value: numericOutcome,
    details: { windowsMet, readingMinutes },
  };
}

export interface EvaluateOptions {
  timezone?: string;
  variables?: Record<string, unknown>;
  now?: Date;
}

/** Evaluate rules for every logical day in the inclusive range. */
export function evaluateHabitDays(
  events: HabitEvent[],
  rules: HabitRule[],
  from: string,
  to: string,
  options: EvaluateOptions = {},
): HabitDay[] {
  const timezone = options.timezone ?? DEFAULT_TIMEZONE;
  const pairing = pairReadingEvents(events, options.now ?? new Date());
  const derivedReading: HabitEvent[] = pairing.sessions.map((session) => ({
    id: `derived:${session.startTs}:${session.stopTs}`,
    source: 'habit-hub',
    type: 'reading',
    ts: session.stopTs,
    day: logicalDay(session.stopTs, timezone),
    win: null,
    payload: { minutes: session.minutes },
    dedupeKey: `derived:${session.startTs}:${session.stopTs}`,
  }));
  const allEvents = [...events, ...derivedReading];
  const results: HabitDay[] = [];
  for (const day of eachDay(from, to)) {
    const dayEvents = allEvents.filter((event) => event.day === day);
    for (const rule of rules) {
      const evaluated = evaluateRuleForDay(rule, dayEvents, options.variables);
      results.push({ ...evaluated, day });
    }
  }
  return results;
}
