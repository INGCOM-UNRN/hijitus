# Punto de entrada: las variantes que se dibujan como py_main y las que no.


def main():
    nombre = "mundo"
    print("hola", nombre)


if __name__ == "__main__":  # comentario en la cabecera
    main()

if '__main__' == __name__:
    # comentario adentro
    main()

if __name__ == "__main__":
    ...

# Con else sigue siendo un if común.
if __name__ == "__main__":
    main()
else:
    print("importado")

# Otra comparación tampoco.
if __name__ != "__main__":
    print("importado")
