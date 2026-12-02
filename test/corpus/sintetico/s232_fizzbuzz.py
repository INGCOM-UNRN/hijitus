# Ejercicio 232: FizzBuzz

def fizzbuzz(n):
    if n % 15 == 0:
        return 'FizzBuzz'
    if n % 3 == 0:
        return 'Fizz'
    if n % 5 == 0:
        return 'Buzz'
    return str(n)

i = 1
while i <= 100:
    print(fizzbuzz(i))
    i += 1

cuadrados = [x ** 2 for x in range(10)]
print(cuadrados)
