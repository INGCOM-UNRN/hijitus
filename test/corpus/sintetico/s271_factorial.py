# Ejercicio 271: Factorial

def factorial(n):
	resultado = 1
	for i in range(2, n + 1):
		resultado = resultado * i
	return resultado

for k in range(12):
	print(f"{k}! = {factorial(k)}")

for i, letra in enumerate('abc', start=1):
    print(i, letra)
else:
    print('fin')
