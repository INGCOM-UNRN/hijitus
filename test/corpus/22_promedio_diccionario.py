notas = {"ana": [8, 9], "luis": [6, 7, 10]}
for alumno, lista in notas.items():
    promedio = sum(lista) / len(lista)
    print(alumno, round(promedio, 1), sep=": ")
