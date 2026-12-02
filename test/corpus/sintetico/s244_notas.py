"""Notas y aprobados."""

notas = [1.4, 6, 2, 7, 1.4, 7.3, 3]
promedio = sum(notas) / len(notas)
estado = 'aprobado' if promedio >= 6 else 'desaprobado'
print('Promedio', round(promedio, 2), ':', estado)
