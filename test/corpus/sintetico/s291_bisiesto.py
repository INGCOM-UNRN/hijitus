# Ejercicio 291: Años bisiestos

def es_bisiesto(anio):
    return anio % 4 == 0 and (anio % 100 != 0 or anio % 400 == 0)


a = int(input("Año: "))
if es_bisiesto(a):
    print(a, "es bisiesto")
else:
    print(a, "no es bisiesto")
