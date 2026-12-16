# Clases simples (M23): atributos y métodos con self.
import math


class Punto:
    """Un punto del plano."""

    def __init__(self, x, y=0):
        self.x = x
        self.y = y  # el eje vertical

    def distancia(self, otro):
        dx = self.x - otro.x
        dy = self.y - otro.y
        return math.sqrt(dx ** 2 + dy ** 2)

    def mover(self, dx, dy):
        self.x += dx
        self.y += dy

    def __str__(self):
        return f"({self.x}, {self.y})"


a = Punto(0, 0)
b = Punto(3, 4)
print(a.distancia(b))
b.mover(-3, -4)
print(str(b), b.x == a.x)
