# Ejercicio 63: Años bisiestos

def es_bisiesto(año):
    if año % 400 == 0:
        return True
    if año % 100 == 0:
        return False
    return año % 4 == 0


for a in range(2000, 2040, 4):
    print(a, es_bisiesto(a))
