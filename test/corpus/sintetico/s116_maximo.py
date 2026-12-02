medidas = [80, 63, 73, 68, 52, -14, 3, 60, -16]
mayor = medidas[0]
menor = medidas[0]
for valor in medidas:
    if valor > mayor:
        mayor = valor
    if valor < menor:
        menor = valor
print(f'Mayor: {mayor}, menor: {menor}')
