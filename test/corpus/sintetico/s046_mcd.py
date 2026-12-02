def mcd(a, b):
    """Algoritmo de Euclides."""
    while b != 0:
        a, b = b, a % b
    return a


def main():
    x = 126
    y = 94
    print(f"MCD: {mcd(x, y)}")


if __name__ == "__main__":
    main()
