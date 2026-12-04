# Lienzo: una pelota que rebota en los bordes, con esperar() entre cuadros.
import lienzo

RADIO = 15


def dibujar(x, y, cuadro):
    lienzo.limpiar()
    lienzo.circulo(x, y, RADIO, "tomato", relleno=True)
    lienzo.texto(10, 20, f"cuadro {cuadro}")


def main():
    x, y = 50, 50
    dx, dy = 7, 5
    for cuadro in range(120):
        dibujar(x, y, cuadro)
        x += dx
        y += dy
        if x < RADIO or x > lienzo.ANCHO - RADIO:
            dx = -dx
        if y < RADIO or y > lienzo.ALTO - RADIO:
            dy = -dy
        lienzo.esperar(0.03)


if __name__ == "__main__":
    main()
