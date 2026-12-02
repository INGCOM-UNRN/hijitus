# Promedio de números ingresados

cantidad = int(input("¿Cuántos números vas a ingresar? "))
total = 0
for i in range(cantidad):
    n = float(input("Número: "))
    total += n
if cantidad > 0:
    print(f"Promedio: {total / cantidad}")
else:
    print("No ingresaste números.")
