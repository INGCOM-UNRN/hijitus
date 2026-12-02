# Clasificar triángulos
import math

a = float(input("Lado a: "))
b = int(input("Lado b: "))
c = float(input("Lado c: "))
if a + b <= c or a + c <= b or b + c <= a:
    print("No forman un triángulo")
elif a == b and b == c:
    print("Equilátero")
elif a == b or b == c or a == c:
    print("Isósceles")
else:
    print("Escaleno")
s = (a + b + c) / 2
if s > a and s > b and s > c:
    print("Área:", math.sqrt(s * (s - a) * (s - b) * (s - c)))
