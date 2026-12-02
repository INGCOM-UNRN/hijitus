# Validar la entrada

def main():
    while True:
        try:
            edad = int(input("Edad: "))
        except ValueError:
            print("Ingresá un número")
            continue
        if edad >= 0:
            break
        print("Tiene que ser positiva")
    categoria = "mayor" if edad >= 18 else "menor"
    print("Sos", categoria, "de edad")


if __name__ == "__main__":
    main()
