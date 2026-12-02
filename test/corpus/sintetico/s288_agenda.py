"""Agenda con diccionario."""

agenda = {
    'Ana': '1234',
    'Luis': '5678',
    'Marta': '9012',
}
for i in range(3):
    nombre = input('Nombre: ')
    if nombre in agenda:
        print('Teléfono: ' + agenda[nombre])
    else:
        print('No está en la agenda')
        agenda[nombre] = 'sin teléfono'
del agenda['Ana']
print('Contactos: ' + str(len(agenda)))
