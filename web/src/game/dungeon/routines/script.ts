export type Compare = 'eq' | 'ne' | 'lt' | 'le' | 'gt' | 'ge' | 'ult' | 'ule' | 'ugt' | 'uge';
export type Arithmetic = 'add' | 'sub' | 'and' | 'or' | 'xor' | 'shl' | 'shr' | 'sar' | 'mul';

export type Expr =
  | { k: 'n'; v: number }
  | { k: 'arg'; i: number }
  | { k: 't'; i: number }
  | { k: 'v'; i: number }
  | { k: 'a'; o: Arithmetic; a: Expr; b: Expr }
  | { k: 'c'; o: Compare; a: Expr; b: Expr; w: 1 | 2 }
  | { k: 'not'; a: Expr }
  | { k: 'neg'; a: Expr };

export type Stmt =
  | { k: 'load'; t: number; w: 1 | 2; at: Expr }
  | { k: 'store'; w: 1 | 2; at: Expr; v: Expr }
  | { k: 'call'; t: number; fn: string; args: Expr[] }
  | { k: 'calltable'; t: number; at: Expr; targets: Record<string, string>; args: Expr[] }
  | { k: 'if'; c: Expr; yes: Stmt[]; no: Stmt[] }
  | { k: 'switch'; v: Expr; cases: Stmt[][]; otherwise: Stmt[] }
  | { k: 'assign'; v: number[]; e: Expr[] }
  | { k: 'loop'; id: number; body: Stmt[] }
  | { k: 'continue'; id: number }
  | { k: 'halt' }
  | { k: 'ret'; v?: Expr };

export interface ScriptFunction {
  params: number;
  body: Stmt[];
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
