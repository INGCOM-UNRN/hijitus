n = int(input("Número entero positivo: "))
original = n
cifras = 0
while n > 0:
    n = n // 10
    cifras += 1
print("Tiene " + str(max(cifras, 1)) + " cifras")
