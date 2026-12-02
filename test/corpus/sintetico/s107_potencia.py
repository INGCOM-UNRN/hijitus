# Potencias
def potencia(base, exponente):
    if exponente == 0:
        return 1
    return base * potencia(base, exponente - 1)


def main():
    b = int(input("Base: "))
    e = int(input("Exponente: "))
    print(b, "^", e, "=", potencia(b, e))
    print(potencia(b, e) == b ** e)


if __name__ == "__main__":
    main()
