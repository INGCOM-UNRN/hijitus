import lienzo

x = 20
while x < lienzo.ANCHO:
    lienzo.linea(x, 0, x, lienzo.ALTO, "purple")
    x += 40
lienzo.texto(10, 20, "Rayas")
