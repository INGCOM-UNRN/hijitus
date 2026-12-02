"""Promedio de números ingresados."""

cantidad = int(input('¿Cuántos números vas a ingresar? '))
resultado = 0
for i in range(cantidad):
    n = int(input('Número: '))
    resultado += n
if cantidad > 0:
    print('Promedio:', resultado / cantidad)
else:
    print('No ingresaste números.')
