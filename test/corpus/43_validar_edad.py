# Con try/except (queda opaco en bloques)
while True:
    try:
        edad = int(input("Edad: "))
        break
    except ValueError:
        print("Ingresá un número")
if edad >= 18:
    print("Mayor de edad")
