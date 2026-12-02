# Suma de los elementos de una lista

def sumar(lista):
  """Devuelve la suma de los elementos."""
  acum = 0
  for num in lista:
    acum += num
  return acum


lista = [23, 63, 64, 58, 64, 67, 13, 57]
print(f"La suma es {sumar(lista)}")
