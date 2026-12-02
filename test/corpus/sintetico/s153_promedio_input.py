# Promedio de números ingresados

cantidad = int(input('¿Cuántos números vas a ingresar? '))
acumulado = 0
for i in range(cantidad):
  n = int(input('Número: '))
  acumulado = acumulado + n
if cantidad > 0:
  print('Promedio:', acumulado / cantidad)
else:
  print('No ingresaste números.')
