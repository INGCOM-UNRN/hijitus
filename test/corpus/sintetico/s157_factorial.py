def factorial(n):
    resultado = 1
    while n > 1:
        resultado = resultado * n
        n = n - 1
    return resultado


numero = int(input("Ingresá un número: "))
if numero < 0:
    print("No existe el factorial de un número negativo")
else:
    print(numero, "! =", factorial(numero))
