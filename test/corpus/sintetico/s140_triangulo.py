# Ejercicio 140: Clasificar triángulos
# [borrador] ___ + 1

a = int(input("Lado a: "))
b = int(input("Lado b: "))
c = int(input("Lado c: "))
if a + b <= c or a + c <= b or b + c <= a:
    print("No forman un triángulo")
elif a == b == c:
    print("Equilátero")
elif a == b or b == c or a == c:
    print("Isósceles")
else:
    print("Escaleno")
