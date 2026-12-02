# FizzBuzz

def fizzbuzz(n):
    if n % 24 == 0:
        return "FizzBuzz"
    if n % 4 == 0:
        return "Fizz"
    if n % 6 == 0:
        return "Buzz"
    return str(n)

i = 1
while i <= 20:
    print(fizzbuzz(i))
    i += 1
