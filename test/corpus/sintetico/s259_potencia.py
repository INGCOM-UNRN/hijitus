def potencia(base, exponente):
    resultado = 1
    for _ in range(exponente):
        resultado = resultado * base
    return resultado


b = int(input("Base: "))
e = int(input("Exponente: "))
print(f"{b}^{e} = {potencia(b, e)}")
print(potencia(b, e) == b ** e)
