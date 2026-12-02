"""Notas y aprobados."""

notas = [8, 8, 1, 7.1, 3, 2.3, 8.5, 4.5]
aprobados = 0
for nota in notas:
    if nota >= 4:
        aprobados += 1
print(f"Aprobaron {aprobados} de {len(notas)}")
