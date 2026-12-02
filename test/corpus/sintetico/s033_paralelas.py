# Listas paralelas
def main():
    nombres = ["Facu", "Gimena", "Ana", "Elena", "Carla"]
    edades = [24, 24, 40, 17, 10]
    for nombre, edad in zip(nombres, edades):
        print("{} tiene {} años".format(nombre, edad))


if __name__ == "__main__":
    main()
