n = int(input("Altura: "))
for i in range(n):
    for j in range(n):
        if i == 0 or i == n - 1 or j == 0 or j == n - 1:
            print("#", end="")
        else:
            print(" ", end="")
    print()
# [borrador] print(total)

tabla = [[i * j for j in range(1, 4)] for i in range(1, 4)]
