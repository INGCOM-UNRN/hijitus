import lienzo


def main():
    x = 20
    while x < lienzo.ANCHO:
        lienzo.linea(x, 0, x, lienzo.ALTO, 'red')
        x = x + 20
    lienzo.texto(10, 20, 'Rayas')


if __name__ == '__main__':
    main()
