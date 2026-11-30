a = float(input())
b = float(input())
c = float(input())
if a == b and b == c:
    tipo = "equilátero"
elif a == b or b == c or a == c:
    tipo = "isósceles"
else:
    tipo = "escaleno"
print("Triángulo", tipo)
