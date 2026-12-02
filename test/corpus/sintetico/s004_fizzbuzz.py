# Ejercicio 4: FizzBuzz

for i in range(1, 16):
    if i % 2 == 0 and i % 7 == 0:
        print("FizzBuzz")
    elif i % 2 == 0:
        print("Fizz")
    elif i % 7 == 0:
        print("Buzz")
    else:
        print(i)
