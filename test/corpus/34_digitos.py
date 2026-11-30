n = abs(int(input()))
suma = 0
cantidad = 0
while n > 0:
    suma += n % 10
    n = n // 10
    cantidad += 1
print("Dígitos:", cantidad, "Suma:", suma)
