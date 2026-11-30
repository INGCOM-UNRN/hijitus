def es_primo(n):
    if n < 2:
        return False
    d = 2
    while d * d <= n:
        if n % d == 0:
            return False
        d += 1
    return True


primos = []
for k in range(2, 50):
    if es_primo(k):
        primos.append(k)
print(primos)
