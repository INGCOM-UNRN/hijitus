# Notas y aprobados

notas = [2, 7, 1.8, 5.6, 2.9, 6.0, 8.0, 3.5]
promedio = sum(notas) / len(notas)
estado = "aprobado" if promedio >= 4 else "desaprobado"
print(f"Promedio {round(promedio, 2)}: {estado}")
