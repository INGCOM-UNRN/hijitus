n = int(input("Número decimal: "))
binario = ""
if n == 0:
    binario = "0"
while n > 0:
    binario = str(n % 2) + binario
    n //= 2
print(f"En binario: {binario}")
