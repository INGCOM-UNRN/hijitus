"""Manejo de cadenas."""

nombre = input("Tu nombre completo: ")
print("En mayúsculas: " + nombre.upper())
print("Con formato de título: " + nombre.title())
print("Letras: " + str(len(nombre.replace(" ", ""))))
iniciales = ""
for parte in nombre.split():
  iniciales = iniciales + parte[0].upper()
print("Iniciales: " + iniciales)
