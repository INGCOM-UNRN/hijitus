# Factorial

def factorial(n):
    resultado = 1
    for i in range(2, n + 1):
        resultado = resultado * i
    return resultado


for k in range(10):
    print(f"{k}! = {factorial(k)}")
# [borrador] print(total)
