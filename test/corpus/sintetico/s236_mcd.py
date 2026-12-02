def mcd(a, b):
    while b > 0:
        resto = a % b
        a = b
        b = resto
    return a


# [borrador] input()
def main():
    x = int(input("Primer número: "))
    y = int(input("Segundo número: "))
    print("MCD:", mcd(x, y))


if __name__ == "__main__":
    main()
