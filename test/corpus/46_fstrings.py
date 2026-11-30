nombre = "Ana"
notas = [8, 9]
i = 0
print(f"Hola {nombre}!")
print(f"Nota {i}: {notas[i]}")
print(F'{{literal}} y {nombre}\n')
print(f"{nombre!r} {notas[0]:>4}")  # con conversión y formato: opaca
print(f"{len(notas)} notas")  # con una llamada: opaca
