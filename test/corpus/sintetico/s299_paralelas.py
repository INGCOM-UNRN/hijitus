# Ejercicio 299: Listas paralelas

nombres = ['Elena', 'Dante', 'Bruno', 'Facu', 'Gimena']
edades = [13, 26, 36, 35, 40]
# [borrador] ___ + 1
for nombre, edad in zip(nombres, edades):
    print(f'{nombre} tiene {edad} años')
