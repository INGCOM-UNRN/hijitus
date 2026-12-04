# Lienzo: tablero de ajedrez con dos for anidados y colores en una lista.
import lienzo

LADO = 30
colores = ["white", "black"]
filas = int(input("¿Cuántas filas? "))

for fila in range(filas):
    for col in range(8):
        color = colores[(fila + col) % 2]
        lienzo.rect(col * LADO, fila * LADO, LADO, LADO, color, relleno=True)
    lienzo.texto(8 * LADO + 10, fila * LADO + 20, str(fila + 1), tamaño=12)

# Un borde alrededor de todo.
lienzo.rect(0, 0, 8 * LADO, filas * LADO, "gray")
