export type Compare = 'eq' | 'ne' | 'lt' | 'le' | 'gt' | 'ge' | 'ult' | 'ule' | 'ugt' | 'uge';
export type Arithmetic = 'add' | 'sub' | 'and' | 'or' | 'xor' | 'shl' | 'shr' | 'sar' | 'mul';

export type Expr =
  | { k: 'n'; v: number }
  | { k: 'arg'; i: number }
  | { k: 't'; i: number }
  | { k: 'v'; i: number }
  | { k: 'bp' }
  | { k: 'entry' }
  | { k: 'a'; o: Arithmetic; a: Expr; b: Expr }
  | { k: 'c'; o: Compare; a: Expr; b: Expr; w: 1 | 2 }
  | { k: 'not'; a: Expr }
  | { k: 'neg'; a: Expr };

export interface CallFrame {
  depth: number;
  ret: number;
  seg: number;
  far?: true;
  hooked?: true;
  pushedSeg?: true;
}

export type Stmt =
  | { k: 'load'; t: number; w: 1 | 2; at: Expr }
  | { k: 'store'; w: 1 | 2; at: Expr; v: Expr }
  | { k: 'sload'; t: number; w: 1 | 2; at: Expr }
  | { k: 'sstore'; w: 1 | 2; at: Expr; v: Expr }
  | { k: 'spill'; w: 1 | 2; rel: number; v: Expr }
  | { k: 'call'; t: number; t2?: number; fn: string; args: Expr[]; frame?: CallFrame; cont?: true }
  | { k: 'calltable'; t: number; at: Expr; targets: Record<string, string>; args: Expr[]; frame?: CallFrame }
  | { k: 'if'; c: Expr; yes: Stmt[]; no: Stmt[] }
  | { k: 'switch'; v: Expr; cases: Stmt[][]; otherwise: Stmt[] }
  | { k: 'assign'; v: number[]; e: Expr[] }
  | { k: 'loop'; id: number; body: Stmt[] }
  | { k: 'continue'; id: number }
  | { k: 'halt' }
  | { k: 'ret'; v?: Expr; v2?: Expr };

export interface ScriptFunction {
  params: number;
  body: Stmt[];
  far?: boolean;
  bp?: number;
  stack?: boolean;
  pair?: true;
  segment?: number;
}

export interface Script {
  entries: Record<string, string>;
  functions: Record<string, ScriptFunction>;
}

export const LIBRARY_NAMES = [
  'message',
  'message_text',
  'message_pair',
  'clear',
  'yes_no',
  'random',
  'save',
  'load_file',
  'wait_key',
  'read_key',
  'interrupt',
  'battle',
  'camp',
  'heap_free',
  'fatal',
  'divide',
  'remainder',
  'udivide',
  'uremainder',
] as const;

export type LibraryName = (typeof LIBRARY_NAMES)[number];

export function usesStack(script: Script, label: string): boolean {
  const entry = script.entries[label];
  if (entry === undefined) return false;
  const seen = new Set<string>();
  const visit = (name: string): boolean => {
    if (seen.has(name)) return false;
    seen.add(name);
    const fn = script.functions[name];
    if (!fn) return false;
    return fn.stack === true || scan(fn.body);
  };
  const scan = (body: readonly Stmt[]): boolean => {
    for (const s of body) {
      if (s.k === 'call' && visit(s.fn)) return true;
      if (s.k === 'calltable' && Object.values(s.targets).some(visit)) return true;
      if (s.k === 'if' && (scan(s.yes) || scan(s.no))) return true;
      if (s.k === 'switch' && (s.cases.some(scan) || scan(s.otherwise))) return true;
      if (s.k === 'loop' && scan(s.body)) return true;
    }
    return false;
  };
  return visit(entry);
}
