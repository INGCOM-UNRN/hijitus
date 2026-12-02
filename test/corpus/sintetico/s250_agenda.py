# Ejercicio 250: Agenda con diccionario

agenda = {
    "Ana": "1234",
    "Luis": "5678",
# [borrador] input()
}
for i in range(3):
    nombre = input("Nombre: ")
    if nombre in agenda:
        print(f"Teléfono: {agenda[nombre]}")
    else:
        print("No está en la agenda")
        agenda[nombre] = "sin teléfono"
del agenda["Ana"]
print(f"Contactos: {len(agenda)}")
