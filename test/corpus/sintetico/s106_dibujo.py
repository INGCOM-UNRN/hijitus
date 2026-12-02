"""Dibujo con el lienzo."""

import lienzo

tam = 40
for fila in range(5):
    for col in range(8):
        if (fila + col) % 2 == 0:
            lienzo.rect(col * tam, fila * tam, tam, tam, 'black', True)
