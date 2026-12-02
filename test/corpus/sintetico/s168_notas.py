"""Notas y aprobados."""

notas = [2.9, 1.4, 6, 2.3, 2.2]
aprobados = 0
for nota in notas:
    if nota >= 4:
        aprobados = aprobados + 1
print("Aprobaron " + str(aprobados) + " de " + str(len(notas)))
