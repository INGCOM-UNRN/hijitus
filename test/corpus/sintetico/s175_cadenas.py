"""Manejo de cadenas."""

def main():
    nombre = input("Tu nombre completo: ")
    print(f"En mayúsculas: {nombre.upper()}")
    print(f"Con formato de título: {nombre.title()}")
    print("Letras:", len(nombre.replace(" ", "")))
    iniciales = ""
    for parte in nombre.split():
        iniciales += parte[0].upper()
    print(f"Iniciales: {iniciales}")


if __name__ == "__main__":
    main()
