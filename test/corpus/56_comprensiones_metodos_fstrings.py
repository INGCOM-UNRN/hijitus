# Construcciones que tenían bloque opaco y ahora tienen uno propio (M04).

notas = [7, 4, 10, 2, 8]
aprobadas = [n for n in notas if n >= 4]
dobles = [2 * n for n in notas]
pares = [(i, n) for i, n in enumerate(notas)]
pocas = [n for n in range(10) if (n if n > 2 else 0)]

# Métodos de str y de list que no estaban en la lista.
frase = "Hola Mundo"
print(frase.lower(), frase.upper().strip())
palabras = frase.split()
aprobadas.remove(10)
print(", ".join(palabras), notas.count(4), notas.index(7))

# f-strings con expresiones en los campos.
print(f"{len(notas)} notas, promedio {sum(notas) / len(notas)}")
print(f"{'sí' if aprobadas else 'no'} hay aprobadas")
print(f"{[n * 2 for n in notas]} {notas[0] + notas[-1]}")
print(f"{ {1: 2} }")  # empieza con llave: va con un espacio
print(f"{(lambda: 0)()}")
