# Promedio de notas
notas = []
n = int(input("¿Cuántas notas? "))
for i in range(n):
    nota = float(input(f"Nota {i}: "))
    notas.append(nota)

if len(notas) > 0:
    promedio = sum(notas) / len(notas)
    print("Promedio:", round(promedio, 2))
else:
    print("No hay notas")
