# Menú de opciones
def main():
    saldo = 0
    while True:
        print("1) Depositar")
        print("2) Ver saldo")
        print("3) Salir")
        opcion = input("Opción: ")
        if opcion == "1":
            monto = int(input("Monto: "))
            saldo += monto
        elif opcion == "2":
            print("Saldo:", saldo)
        elif opcion == "3":
            break
        else:
            print("Opción inválida")
    print("¡Chau!")

if __name__ == "__main__":
    main()
