# Ejercicio 138: Dígitos de un número

n = int(input("Número entero positivo: "))
original = n
suma = 0
while n > 0:
    suma += n % 10
    n //= 10
print(f"La suma de los dígitos de {original} es {suma}")
