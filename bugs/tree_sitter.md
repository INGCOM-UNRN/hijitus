# Newline swallowed after an unparenthesized tuple on the right-hand side of an assignment

**Component:** tree-sitter-python 0.25.0 (latest on npm as of 2026-11-30), loaded via web-tree-sitter 0.27.2 (WASM, ABI 15).
**Not tested:** the native Node/Rust bindings and the grammar's `master` branch.

## Summary

When the right-hand side of an assignment or augmented assignment is an unparenthesized tuple, and the **next line starts with `[`**, the parser treats the newline as insignificant. It merges both lines into one statement and parses the second line as a subscript of the tuple's last element. The tree has no `ERROR` or `MISSING` node, so the misparse is silent.

CPython parses the same input as two statements.

## Minimal reproduction

```python
t = a, 1
[y]
```

Tree-sitter output:

```
(module
  (expression_statement
    (assignment
      left: (identifier)
      right: (pattern_list
        (identifier)
        (subscript value: (integer) subscript: (identifier))))))
```

That is, `t = a, 1[y]`. Note also that the right-hand side comes back as `pattern_list` rather than `expression_list`.

CPython 3.14 output (`ast.dump(ast.parse(src))`):

```
Module(body=[
  Assign(targets=[Name(id='t')], value=Tuple(elts=[Name(id='a'), Constant(value=1)])),
  Expr(value=List(elts=[Name(id='y')]))])
```

## Script

```js
import { Parser, Language } from 'web-tree-sitter';
await Parser.init();
const lang = await Language.load('node_modules/tree-sitter-python/tree-sitter-python.wasm');
const parser = new Parser();
parser.setLanguage(lang);
console.log(parser.parse('t = a, 1\n[y]\n').rootNode.toString());
```

## Which inputs trigger it

These first lines trigger the merge when followed by a line starting with `[` (for example `[y]` or `[y][0]`):

| First line | Merged |
| --- | --- |
| `t = a, 1` | yes |
| `t += a, 1` | yes |
| `t = u = a, 1` | yes |
| `t = a, f(1)` | yes |
| `t = a, b[0]` | no |
| `t = 1,` (trailing comma) | no |
| `t = (a, 1)` | no |
| `a, b` (bare expression list) | no |
| `return a, 1` | no |
| `del a, b` / `assert a, 1` / `import a, b` | no |
| `for x in a, b: pass` | no |

Next lines that do **not** trigger it in these cases: `(y)`, `{y}`, `-y`, `.5`, `x = [y]`.

A next line starting with `(` **does** trigger it when the tuple's last element is something that could be called. The merged line is then read as a call. Found by property-based testing:

```python
i, a = c, [v for v in l]
(0)[not None]
```

This is parsed as `i, a = c, [v for v in l](0)[not None]`, with the right-hand side again a `pattern_list`.

The trigger also depends on the content of the next line, not just its first character: `t = a, 1` followed by `[y]` merges, while `a, b = c, d` followed by `[0]` does not.

The merge also happens when one of these sits between the two lines:

- a blank line: `t = a, 1\n\n[y]`
- a full-line comment: `t = a, 1\n# c\n[y]`
- a trailing comment: `t = a, 1  # c\n[y]`

In that last case the `comment` node ends up inside the `subscript` node.

It also happens inside an indented block:

```python
def f():
    t = a, 1
    [y]
```

It does **not** happen across a dedent:

```python
if c:
    t = a, 1
[y]
```

## Expected behavior

A `NEWLINE` at bracket depth 0 should end the statement. The result should be two sibling statements, `assignment` and `expression_statement (list ...)`, as CPython does.

## Likely cause (unverified)

The right-hand side is resolved as `pattern_list` instead of `expression_list`. In that parse state the grammar apparently accepts a subscript continuation, and the external scanner suppresses the `NEWLINE` token because `[` is a valid lookahead. This is probably related to how the grammar handles chained assignments (`a = b, c = ...`), where the right-hand side may itself be a pattern.

## Impact

Any tool that relies on tree-sitter-python for structure silently changes the program's meaning. Examples are block editors, refactoring tools and code navigation.

`[y]` on its own line is unusual as real code, but it does appear. Examples are a no-op list statement in a beginner's program, or `[print(x) for x in xs]` after a tuple assignment.

## Workaround used in hijitus

- **Detection:** for each simple (non-compound) statement node, scan its text for a newline at bracket depth 0 that is outside strings and comments and not preceded by `\`. When one is found, the node is kept as opaque source text and reported as a parser divergence. See `hasBareNewline` in `src/sync/toBlocks.ts`.
- **Avoidance:**
  - The code generator wraps any expression statement that starts with `[` in parentheses (`([y])`).
  - When a tuple assignment is followed in the same block by a line starting with `(` or `[` (even with comments in between), the generator puts parentheses around the tuple instead: `i, a = (c, [v for v in l])`. Inside parentheses the right-hand side can no longer be read as a `pattern_list`.
  - Neither change alters the AST.
- **Tests:** regression cases live in `test/corpus/13_divergencias.py` and `test/sync.test.ts`.
