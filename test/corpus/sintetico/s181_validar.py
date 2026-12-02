# Práctica 2 - validar la entrada
# Programación I
def leer_entero(mensaje):
    """Pide un entero hasta que sea válido."""
    while True:
        try:
            return int(input(mensaje))
        except ValueError:
            print("Eso no es un número entero")

edad = leer_entero("Edad: ")
while edad < 0:
    print("La edad no puede ser negativa")
    edad = leer_entero("Edad: ")
categoria = "mayor" if edad >= 18 else "menor"
print("Sos", categoria, "de edad")
