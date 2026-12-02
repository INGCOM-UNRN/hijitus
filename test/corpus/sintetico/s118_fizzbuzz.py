# Ejercicio 118: FizzBuzz

for i in range(1, 16):
    s = ''
    if i % 3 == 0:
        s += 'Fizz'
    if i % 5 == 0:
        s += 'Buzz'
    if s:
        print(s)
    else:
        print(i)
