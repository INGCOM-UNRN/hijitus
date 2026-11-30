# Casos donde tree-sitter-python 0.25 agrupa distinto que CPython
t = 1, 2
[t]
a, b = b, a  # cambio
[a, b][0]
x = 3
([x])
