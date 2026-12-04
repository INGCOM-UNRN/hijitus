# Tortuga: espiral y estrella con un objeto Turtle (sus métodos van opacos).
import turtle
from turtle import Turtle

t = Turtle()
t.speed("fastest")
pantalla = turtle.Screen()
pantalla.bgcolor("black")

# espiral cuadrada que crece
largo = 5
while largo < 150:
    t.pencolor("cyan" if largo % 2 == 0 else "magenta")
    t.forward(largo)
    t.right(91)
    largo += 3

# estrella de cinco puntas, rellena
t.penup()
t.goto(-60, -120)
t.pendown()
t.color("yellow", "gold")
t.begin_fill()
for _ in range(5):
    t.forward(120)
    t.right(144)
t.end_fill()

print("posición final:", t.position(), "rumbo:", t.heading())
turtle.done()
