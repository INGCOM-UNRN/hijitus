n = int(input())
factorial = 1
i = 2
while i <= n:
    factorial *= i
    i += 1
print(n, "! =", factorial, sep="")
