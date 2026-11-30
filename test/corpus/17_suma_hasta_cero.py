# Suma números hasta que se ingrese 0
total = 0
numero = int(input())
while numero != 0:
    total += numero  # acumula
    numero = int(input())
print("Total:", total)
