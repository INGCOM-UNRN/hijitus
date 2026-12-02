# Dígitos de un número
n = int(input("Número entero positivo: "))
original = n
invertido = 0
while n > 0:
    invertido = invertido * 10 + n % 10
    n //= 10
print(f"Al revés: {invertido}")
