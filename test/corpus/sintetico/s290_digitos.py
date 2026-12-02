# Práctica 3 - dígitos de un número
# Programación I

n = int(input("Número entero positivo: "))
original = n
invertido = 0
while n > 0:
    invertido = invertido * 10 + n % 10
    n //= 10
print("Al revés:", invertido)
