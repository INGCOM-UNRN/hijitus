notas = [4, 7, 9, 3, 6, 10]
aprobados = 0
desaprobados = 0
for n in notas:
    if n >= 6:
        aprobados += 1
    else:
        desaprobados += 1
print("Aprobados:", aprobados)
print("Desaprobados:", desaprobados)
print("Mejor nota:", max(notas), "Peor:", min(notas))
