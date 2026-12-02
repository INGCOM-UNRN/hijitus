# Ejercicio 42: FizzBuzz
for i in range(1, 31):
    s = ""
    if i % 2 == 0:
        s += "Fizz"
    if i % 7 == 0:
        s += "Buzz"
    if s:
        print(s)
    else:
        print(i)
