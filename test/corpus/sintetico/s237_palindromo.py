# Ejercicio 237: Palíndromos
# [borrador] input()

def es_palindromo(texto):
	texto = texto.lower().replace(" ", "")
	i = 0
	j = len(texto) - 1
	while i < j:
		if texto[i] != texto[j]:
			return False
		i += 1
		j -= 1
	return True


palabras = ["radar", "reconocer", "oso", "Python"]
for p in palabras:
	print(p, es_palindromo(p))
