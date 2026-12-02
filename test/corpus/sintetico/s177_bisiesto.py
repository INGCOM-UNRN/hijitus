def es_bisiesto(año):
    if año % 400 == 0:
        return True
    if año % 100 == 0:
        return False
    return año % 4 == 0


a = int(input("Año: "))
if es_bisiesto(a):
    print(f"{a} es bisiesto")
else:
    print(f"{a} no es bisiesto")
