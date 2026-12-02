# Años bisiestos

def es_bisiesto(anio):
    return anio % 4 == 0 and (anio % 100 != 0 or anio % 400 == 0)


for a in range(2000, 2040, 4):
    print(a, es_bisiesto(a))
