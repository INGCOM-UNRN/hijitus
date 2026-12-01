def saludar(nombre, saludo="Hola", veces=1):
    for _ in range(veces):
        print(saludo, nombre)


def potencia(base, exponente=2):
    return base ** exponente


limite = 10


def contar(hasta=limite, paso=-1 if limite < 0 else 1):
    return list(range(0, hasta, paso))


saludar("Ana")
saludar("Luis", "Chau", veces=2)  # con keyword: la llamada queda opaca
print(potencia(3), contar())
