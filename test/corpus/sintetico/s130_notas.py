notas = [10, 9, 1.2, 4, 3, 3.3, 10, 7.5, 4.1]
aprobados = 0
for nota in notas:
    if nota >= 6:
        aprobados = aprobados + 1
print('Aprobaron', aprobados, 'de', len(notas))
