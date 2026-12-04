# Lienzo: una casa con figuras básicas.
import lienzo

lienzo.limpiar()
# cielo y pasto
lienzo.rect(0, 0, lienzo.ANCHO, 200, "lightblue", relleno=True)
lienzo.rect(0, 200, lienzo.ANCHO, 100, "green", relleno=True)
lienzo.circulo(340, 50, 30, "gold", relleno=True)  # el sol

# paredes, puerta y ventana
lienzo.rect(120, 120, 160, 120, "peru", relleno=True)
lienzo.rect(185, 180, 30, 60, "saddlebrown", relleno=True)
lienzo.rect(140, 140, 30, 30, "white", relleno=True)

# techo: tres líneas gruesas
lienzo.linea(110, 120, 200, 60, "darkred", grosor=4)
lienzo.linea(200, 60, 290, 120, "darkred", grosor=4)
lienzo.linea(110, 120, 290, 120, "darkred", grosor=4)

lienzo.texto(150, 280, "Mi casa", color="white", tamaño=20)
