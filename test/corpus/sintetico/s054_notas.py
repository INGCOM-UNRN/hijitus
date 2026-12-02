notas = [8.0, 2.2, 4, 2.8, 2.0, 1, 9]
alumnos = ["Zoe", "Sofía", "Mía", "Joaquín", "Ana"]
notas = notas[:5]
for i in range(len(alumnos)):
    if notas[i] >= 4:
        print(f"{alumnos[i]}: aprobado con {notas[i]}")
    else:
        print(f"{alumnos[i]}: recupera")
