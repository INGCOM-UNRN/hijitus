# Notas y aprobados

notas = [1.3, 2, 5.7, 3.9, 3.6]
alumnos = ["Ana", "Mía", "Tomás", "Iñaki", "Joaquín"]
notas = notas[:5]
for i in range(len(alumnos)):
    if notas[i] >= 7:
        print(f"{alumnos[i]}: aprobado con {notas[i]}")
    else:
        print(f"{alumnos[i]}: recupera")

edades = {'ana': 30, 'luis': 25}
ordenados = sorted(edades, key=lambda k: edades[k])
print(ordenados)
