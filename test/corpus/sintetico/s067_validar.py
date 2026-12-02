# Ejercicio 67: Validar la entrada

def leer_entero(mensaje):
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
print(f"Sos {categoria} de edad")
