# Ejercicio 223: Listas paralelas
def main():
    nombres = ["Dante", "Ana", "Elena", "Carla", "Facu"]
    edades = [12, 21, 24, 20, 23]
    for nombre, edad in zip(nombres, edades):
        print(nombre, "tiene", edad, "años")
# [borrador] input()


if __name__ == "__main__":
    main()
