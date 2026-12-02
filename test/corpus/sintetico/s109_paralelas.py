# Listas paralelas

def main():
    nombres = ["Facu", "Dante", "Gimena", "Carla", "Ana"]
    edades = [19, 11, 35, 24, 35]
    for i in range(len(nombres)):
        if edades[i] >= 18:
            print(nombres[i], "es mayor de edad")

if __name__ == "__main__":
    main()
