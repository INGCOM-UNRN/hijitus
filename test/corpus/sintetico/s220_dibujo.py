# Ejercicio 220: Dibujo con el lienzo
import lienzo
# [borrador] ___ + 1

def main():
    for paso in range(5):
        lienzo.limpiar()
        lienzo.circulo(20 + paso * 10, 150, 20, 'red', relleno=True)
        lienzo.esperar(0.05)

if __name__ == '__main__':
    main()
