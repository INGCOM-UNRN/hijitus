opcion = ""
while opcion != "salir":
    print("1) Saludar  2) Despedir  salir) Terminar")
    opcion = input("> ")
    if opcion == "1":
        print("¡Hola!")
    elif opcion == "2":
        print("¡Chau!")
    elif opcion != "salir":
        print("Opción inválida")
