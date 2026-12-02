agenda = {
    "Ana": "1234",
    "Luis": "5678",
}
for i in range(3):
    nombre = input("Nombre: ")
    if nombre in agenda:
        print("Teléfono: {}".format(agenda[nombre]))
    else:
        print("No está en la agenda")
print("Contactos: {}".format(len(agenda)))
