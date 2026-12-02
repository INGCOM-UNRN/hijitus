# Ejercicio 23: Manejo de cadenas

nombre = input('Tu nombre completo: ')
print('En mayúsculas:', nombre.upper())
print('Letras:', len(nombre.replace(' ', '')))
iniciales = ''
for parte in nombre.split():
    iniciales += parte[0].upper()
print('Iniciales:', iniciales)
# [borrador] input()
