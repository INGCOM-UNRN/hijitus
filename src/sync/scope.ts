/**
 * Modelo de variables y alcance (SPEC §1.5).
 *
 * Las variables se derivan del código: un nombre existe en el ámbito donde
 * se asigna (el módulo, o una función si se asigna dentro de ella o es
 * parámetro). Los bloques opacos también registran lo que asignan, a partir
 * de su árbol de Tree-sitter (§1.3). Los borradores no asignan nada: no se
 * ejecutan.
 */
import type { Node } from 'web-tree-sitter';
import type { Expr, Module, Stmt, Target } from './model.js';
import { childBodies } from './model.js';

export const MODULE_SCOPE = '<módulo>';

export interface ScopeInfo {
  /** Ámbito de cada sentencia: `MODULE_SCOPE` o el ID del `def` que la contiene. */
  scopeOf: Map<string, string>;
  /** Nombres asignados (o parámetros) en cada ámbito. */
  names: Map<string, Set<string>>;
  /** Ámbito padre de cada función (las funciones anidadas ven los nombres de la externa). */
  parent: Map<string, string>;
  /** Sentencias de una función que asignan un nombre que también es global (§1.5). */
  shadowing: Map<string, string[]>;
  /**
   * Primera sentencia que liga cada nombre en cada ámbito, en orden de texto
   * (M57, ir a la definición). Los parámetros apuntan a su `def`.
   */
  firstBinding: Map<string, Map<string, string>>;
  /**
   * M23: los ámbitos que son de una clase (su ID). Lo que se liga en el cuerpo
   * de una clase no se ve desde sus métodos: el padre de un método es el
   * ámbito que contiene a la clase, como en Python.
   */
  classScopes: Set<string>;
}

/** Nombres que asigna el código de un bloque opaco. */
export type OpaqueBindings = (s: Stmt & { kind: 'opaque' }) => string[];

function targetNames(t: Target): string[] {
  return t.kind === 'name' && t.name !== '___' ? [t.name] : [];
}

/** Nombres que `s` liga en su propio ámbito (sin entrar en los `def` anidados). */
function bindings(s: Stmt, opaque?: OpaqueBindings): string[] {
  switch (s.kind) {
    case 'assign':
      return s.targets.flatMap(targetNames);
    case 'aug_assign':
      return targetNames(s.target);
    case 'for':
      return s.targets.filter((t) => t !== '___');
    case 'def':
    case 'class':
      return [s.name];
    case 'try':
      return s.handlers.flatMap((h) => (h.name ? [h.name] : []));
    case 'import':
      return [s.module];
    case 'opaque':
      return opaque ? opaque(s) : [];
    default:
      return [];
  }
}

export function analyzeScopes(m: Module, opaque?: OpaqueBindings): ScopeInfo {
  const info: ScopeInfo = {
    scopeOf: new Map(),
    names: new Map([[MODULE_SCOPE, new Set()]]),
    parent: new Map(),
    shadowing: new Map(),
    firstBinding: new Map([[MODULE_SCOPE, new Map()]]),
    classScopes: new Set(),
  };
  const bindingSites: { scope: string; stmt: Stmt; names: string[] }[] = [];
  // El ámbito que ve lo definido en `scope`: el primero que no es de una clase.
  const outer = (scope: string) => {
    let s = scope;
    while (info.classScopes.has(s)) s = info.parent.get(s) ?? MODULE_SCOPE;
    return s;
  };
  const visit = (body: Stmt[], scope: string) => {
    for (const s of body) {
      info.scopeOf.set(s.id, scope);
      const bound = bindings(s, opaque);
      const first = info.firstBinding.get(scope)!;
      for (const n of bound) {
        info.names.get(scope)!.add(n);
        if (!first.has(n)) first.set(n, s.id);
      }
      if (bound.length) bindingSites.push({ scope, stmt: s, names: bound });
      if (s.kind === 'def') {
        info.names.set(s.id, new Set(s.params));
        info.firstBinding.set(s.id, new Map(s.params.map((p) => [p, s.id])));
        // Un método no ve los nombres de su clase: su padre es el de afuera de la clase.
        info.parent.set(s.id, outer(scope));
        visit(s.body, s.id);
      } else if (s.kind === 'class') {
        info.names.set(s.id, new Set());
        info.firstBinding.set(s.id, new Map());
        // Una clase anidada en otra tampoco ve los nombres de la de afuera.
        info.parent.set(s.id, outer(scope));
        info.classScopes.add(s.id);
        visit(s.body, s.id);
      } else {
        for (const b of childBodies(s)) visit(b, scope);
      }
    }
  };
  visit(m.body, MODULE_SCOPE);
  const globals = info.names.get(MODULE_SCOPE)!;
  for (const { scope, stmt, names } of bindingSites) {
    // El cuerpo de una clase no crea variables locales: sus nombres son atributos.
    if (scope === MODULE_SCOPE || stmt.kind === 'def' || stmt.kind === 'class' || info.classScopes.has(scope)) continue;
    const shadow = names.filter((n) => globals.has(n));
    if (shadow.length) info.shadowing.set(stmt.id, shadow);
  }
  return info;
}

/** Nombres visibles desde la sentencia `stmtId`: los de su ámbito y los de los que la contienen. */
export function visibleNames(info: ScopeInfo, stmtId: string): string[] {
  const out = new Set<string>();
  for (let scope: string | undefined = info.scopeOf.get(stmtId) ?? MODULE_SCOPE; scope; scope = info.parent.get(scope)) {
    for (const n of info.names.get(scope) ?? []) out.add(n);
    if (scope === MODULE_SCOPE) break;
  }
  return [...out].sort((a, b) => a.localeCompare(b, 'es'));
}

/** Ámbito donde está ligado `name` visto desde `stmtId` (el más interno que lo asigna). */
export function bindingScope(info: ScopeInfo, stmtId: string, name: string): string | null {
  for (let scope: string | undefined = info.scopeOf.get(stmtId) ?? MODULE_SCOPE; scope; scope = info.parent.get(scope)) {
    if (info.names.get(scope)?.has(name)) return scope;
    if (scope === MODULE_SCOPE) break;
  }
  return null;
}

/**
 * Sentencia que define `name` visto desde `stmtId` (M57): la primera que lo
 * liga en el ámbito más interno que lo asigna, o el `def` si es un parámetro.
 */
export function definitionSite(info: ScopeInfo, stmtId: string, name: string): string | null {
  const scope = bindingScope(info, stmtId, name);
  return scope === null ? null : (info.firstBinding.get(scope)?.get(name) ?? null);
}

// ------------------------------------------------------------------ renombrar

function renameExpr(e: Expr, from: string, to: string): void {
  switch (e.kind) {
    case 'name':
      if (e.name === from) e.name = to;
      return;
    case 'binop':
      renameExpr(e.left, from, to);
      renameExpr(e.right, from, to);
      return;
    case 'unary':
    case 'not':
      renameExpr(e.operand, from, to);
      return;
    case 'boolop':
      e.values.forEach((v) => renameExpr(v, from, to));
      return;
    case 'compare':
      renameExpr(e.left, from, to);
      e.rest.forEach((v) => renameExpr(v, from, to));
      return;
    case 'call':
      if (e.callee === from) e.callee = to;
      e.args.forEach((v) => renameExpr(v, from, to));
      e.kwargs.forEach((k) => renameExpr(k.value, from, to));
      return;
    case 'method':
      renameExpr(e.object, from, to);
      e.args.forEach((v) => renameExpr(v, from, to));
      return;
    case 'getattr':
      // El atributo no es una variable: solo el objeto.
      renameExpr(e.object, from, to);
      return;
    case 'subscript':
      renameExpr(e.value, from, to);
      renameExpr(e.index, from, to);
      return;
    case 'slice':
      renameExpr(e.value, from, to);
      if (e.lower) renameExpr(e.lower, from, to);
      if (e.upper) renameExpr(e.upper, from, to);
      return;
    case 'list':
    case 'tuple':
      e.items.forEach((v) => renameExpr(v, from, to));
      return;
    case 'dict':
      e.entries.forEach((x) => {
        renameExpr(x.key, from, to);
        renameExpr(x.value, from, to);
      });
      return;
    case 'fstring':
      for (const p of e.parts) if ('field' in p) renameExpr(p.field, from, to);
      return;
    case 'ifexp':
      renameExpr(e.body, from, to);
      renameExpr(e.test, from, to);
      renameExpr(e.orelse, from, to);
      return;
    case 'listcomp':
      // El iterable se evalúa afuera; el resto es del ámbito propio de la
      // comprensión, donde una variable del `for` con ese nombre es otra.
      renameExpr(e.iter, from, to);
      if (e.targets.includes(from)) return;
      renameExpr(e.elt, from, to);
      if (e.cond) renameExpr(e.cond, from, to);
      return;
    default:
      return;
  }
}

function renameTarget(t: Target, from: string, to: string): void {
  if (t.kind === 'name') {
    if (t.name === from) t.name = to;
  } else if (t.kind === 'getattr') {
    renameExpr(t.object, from, to);
  } else {
    renameExpr(t.value, from, to);
    renameExpr(t.index, from, to);
  }
}

/**
 * Renombra `from` → `to` solo en el ámbito `scope` (§1.5). Entra en las
 * funciones anidadas que no ligan el nombre por su cuenta (lo ven por
 * cierre), y no toca los opacos ni los borradores (son texto).
 * Devuelve los IDs de las sentencias modificadas.
 */
export function renameInScope(m: Module, info: ScopeInfo, scope: string, from: string, to: string): Set<string> {
  const touched = new Set<string>();
  // `enc`: el ámbito que ve una función definida en este cuerpo. Es `cur`,
  // salvo en el cuerpo de una clase (M23): sus métodos no ven sus nombres,
  // sino los del ámbito que contiene a la clase.
  const visit = (body: Stmt[], cur: string, enc: string = cur) => {
    for (const s of body) {
      const before = JSON.stringify(s);
      const inScope = cur === scope;
      if (inScope) {
        switch (s.kind) {
          case 'expr':
            renameExpr(s.value, from, to);
            break;
          case 'assign':
            s.targets.forEach((t) => renameTarget(t, from, to));
            renameExpr(s.value, from, to);
            break;
          case 'aug_assign':
            renameTarget(s.target, from, to);
            renameExpr(s.value, from, to);
            break;
          case 'if':
            s.clauses.forEach((c) => renameExpr(c.test, from, to));
            break;
          case 'while':
            renameExpr(s.test, from, to);
            break;
          case 'try':
            for (const h of s.handlers) {
              if (h.type) renameExpr(h.type, from, to);
              if (h.name === from) h.name = to;
            }
            break;
          case 'for':
            s.targets = s.targets.map((t) => (t === from ? to : t));
            renameExpr(s.iter, from, to);
            break;
          case 'def':
            if (s.name === from) s.name = to;
            // Los valores por defecto se evalúan en el ámbito que contiene a la función.
            s.defaults.forEach((d) => d && renameExpr(d, from, to));
            break;
          case 'class':
            if (s.name === from) s.name = to;
            // La base se evalúa en el ámbito que contiene a la clase.
            if (s.base === from) s.base = to;
            break;
          case 'return':
            if (s.value) renameExpr(s.value, from, to);
            break;
          default:
            break;
        }
      }
      if (s.kind === 'def') {
        // La función anidada sigue en el mismo ámbito para el renombrado si no liga el nombre.
        const own = info.names.get(s.id);
        visit(s.body, enc === scope && !own?.has(from) ? scope : s.id);
      } else if (s.kind === 'class') {
        // El cuerpo de la clase ve los nombres de afuera (sin los de una clase que la
        // contenga), salvo los que liga; sus métodos, solo los de afuera.
        const own = info.names.get(s.id);
        visit(s.body, enc === scope && !own?.has(from) ? scope : s.id, enc);
      } else {
        for (const b of childBodies(s)) visit(b, cur, enc);
      }
      if (JSON.stringify(s) !== before) touched.add(s.id);
    }
  };
  visit(m.body, MODULE_SCOPE);
  return touched;
}

// ------------------------------------------------------------------ opacos

/**
 * Nombres que liga un fragmento de código opaco, recorriendo su árbol de
 * Tree-sitter sin entrar en funciones, clases, lambdas ni comprensiones
 * anidadas (tienen su propio ámbito).
 */
export function treeBindings(root: Node): string[] {
  const out = new Set<string>();
  const addTarget = (n: Node | null) => {
    if (!n) return;
    if (n.type === 'identifier') out.add(n.text);
    else if (['pattern_list', 'tuple_pattern', 'list_pattern', 'tuple', 'list', 'parenthesized_expression'].includes(n.type)) {
      n.namedChildren.forEach(addTarget);
    } else if (n.type === 'list_splat_pattern' || n.type === 'list_splat') addTarget(n.namedChildren[0] ?? null);
  };
  const walk = (n: Node) => {
    switch (n.type) {
      case 'function_definition':
      case 'class_definition':
        addTarget(n.childForFieldName('name'));
        return;
      case 'lambda':
      case 'list_comprehension':
      case 'set_comprehension':
      case 'dictionary_comprehension':
      case 'generator_expression':
        return;
      case 'assignment':
      case 'augmented_assignment':
        addTarget(n.childForFieldName('left'));
        break;
      case 'for_statement':
        addTarget(n.childForFieldName('left'));
        break;
      case 'named_expression':
        addTarget(n.childForFieldName('name'));
        break;
      case 'as_pattern':
        addTarget(n.childForFieldName('alias')?.namedChildren[0] ?? n.childForFieldName('alias'));
        break;
      case 'except_clause':
        for (const c of n.namedChildren) if (c.type === 'as_pattern') addTarget(c.childForFieldName('alias')?.namedChildren[0] ?? null);
        break;
      case 'import_statement':
        for (const c of n.namedChildren) {
          if (c.type === 'dotted_name') addTarget(c.namedChildren[0] ?? null);
          else if (c.type === 'aliased_import') addTarget(c.childForFieldName('alias'));
        }
        return;
      case 'import_from_statement':
        for (const c of n.childrenForFieldName('name')) {
          if (c.type === 'dotted_name') addTarget(c.namedChildren[c.namedChildren.length - 1] ?? null);
          else if (c.type === 'aliased_import') addTarget(c.childForFieldName('alias'));
        }
        return;
      default:
        break;
    }
    for (const c of n.namedChildren) walk(c);
  };
  walk(root);
  return [...out];
}
