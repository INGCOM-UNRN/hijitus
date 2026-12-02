# Ejercicio 147: Listas paralelas

nombres = ['Facu', 'Dante', 'Gimena', 'Bruno', 'Carla']
edades = [20, 35, 30, 17, 12]
for nombre, edad in zip(nombres, edades):
    print(nombre, 'tiene', edad, 'años')
