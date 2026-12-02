"""Números binarios."""
n = int(input("Número decimal: "))
binario = ""
if n == 0:
    binario="0"
while n > 0:
    binario=str(n % 2) + binario
    n //= 2
print(f"En binario: {binario}")

tabla = [[i * j for j in range(1, 4)] for i in range(1, 4)]
