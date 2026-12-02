nombre = input("Tu nombre completo: ")
print("En mayúsculas:", nombre.upper())
print("Con formato de título:", nombre.title())
print("Letras:", len(nombre.replace(" ", "")))
iniciales = ""
for parte in nombre.split():
    iniciales += parte[0].upper()
print("Iniciales:", iniciales)

doble = lambda n: n * 2
print(doble(21))
