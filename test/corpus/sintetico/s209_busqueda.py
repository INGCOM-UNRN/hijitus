def buscar(lista, x):
	"""Posición de x, o -1 si no está."""
	for i in range(len(lista)):
		if lista[i] == x:
			return i
	return -1


lista = [30, 16, 15, 16, 36, 27, 41, 54, 12, 59]
buscado = int(input("Número a buscar: "))
pos = buscar(lista, buscado)
if pos == -1:
	print("No está")
else:
	print("Está en la posición", pos)
