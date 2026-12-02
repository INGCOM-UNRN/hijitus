# Ejercicio 222: Números binarios

n = int(input("Número decimal: "))
binario = ""
if n == 0:
    binario = "0"
while n > 0:
    binario = str(n % 2) + binario
    n //= 2
print("En binario:", binario)
decimal = 0
for bit in binario:
    decimal = decimal * 2 + int(bit)
print("De vuelta:", decimal)
