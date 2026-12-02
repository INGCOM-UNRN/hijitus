# Menú de opciones
tareas = []
while True:
    print("1) Agregar tarea")
    print("2) Ver tareas")
    print("3) Salir")
    opcion = input("Opción: ")
    if opcion == "1":
        tareas.append("tarea" + str(len(tareas) + 1))
    elif opcion == "2":
        for t in tareas:
            print(f"- {t}")
    elif opcion == "3":
        break
    else:
        print("Opción inválida")
print("¡Chau!")
