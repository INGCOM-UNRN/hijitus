"""Dibujo con el lienzo."""

import lienzo

for paso in range(8):
    lienzo.limpiar()
    lienzo.circulo(20 + paso * 10, 150, 20, "red", relleno=True)
    lienzo.esperar(0.05)
