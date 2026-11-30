def potencia(base, exponente):
    resultado = 1
    for _ in range(exponente):
        resultado *= base
    return resultado


print(potencia(2, 10), 2 ** 10)
