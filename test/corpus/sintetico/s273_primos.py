# Ejercicio 273: Números primos

def es_primo(n):
    """True si n es primo."""
    if n < 2:
        return False
    for d in range(2, int(n ** 0.5) + 1):
        if n % d == 0:
            return False
    return True


limite = int(input('Primos hasta: '))
encontrados = []
for n in range(2, limite + 1):
    if es_primo(n):
        encontrados.append(n)
print(encontrados)
print(f'Hay {len(encontrados)} primos')
