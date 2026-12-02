"""Números primos."""
def es_primo(n):
    if n < 2:
        return False
    for d in range(2, int(n ** 0.5) + 1):
        if n % d == 0:
            return False
    return True

cuantos = 10
n = 2
hallados = 0
while hallados < cuantos:
    if es_primo(n):
        print("{}".format(n), end=" ")
        hallados += 1
    n += 1
print()

pares = [x for x in range(20) if x % 2 == 0]
