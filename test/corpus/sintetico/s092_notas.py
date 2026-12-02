# Ejercicio 92: Notas y aprobados

notas = [7, 8.5, 9.6, 5.6, 10.0, 9]
alumnos = ["Mía", "Ñandú", "Iñaki", "Luis", "Zoe"]
notas = notas[:5]
for i in range(len(alumnos)):
    if notas[i] >= 6:
        print(alumnos[i], ": aprobado con", notas[i])
    else:
        print(alumnos[i], ": recupera")
