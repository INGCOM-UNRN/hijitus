# Tortuga: polígonos regulares con una función y relleno.
import turtle


def poligono(lados, largo):
    for _ in range(lados):
        turtle.forward(largo)
        turtle.left(360 / lados)


turtle.speed(0)
turtle.pensize(2)
colores = ["red", "orange", "green", "blue", "purple"]
for i in range(5):
    turtle.color(colores[i])
    turtle.begin_fill()
    poligono(i + 3, 40)
    turtle.end_fill()
    turtle.penup()
    turtle.forward(70)
    turtle.pendown()

turtle.penup()
turtle.goto(-150, -100)
turtle.write("Polígonos de 3 a 7 lados")
turtle.hideturtle()
