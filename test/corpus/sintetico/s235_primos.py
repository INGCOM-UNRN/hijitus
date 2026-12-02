def es_primo(n):
    """True si n es primo."""
    if n < 2:
        return False
    d = 2
    while d * d <= n:
        if n % d == 0:
            return False
        d = d + 1
    return True


limite = int(input("Primos hasta: "))
encontrados = []
for n in range(2, limite + 1):
    if es_primo(n):
        encontrados.append(n)
print(encontrados)
print(f"Hay {len(encontrados)} primos")
