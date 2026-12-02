# Mezcla con construcciones fuera del subconjunto

# [borrador] x = 0
# [borrador] for i in range(3):
# [borrador]     print(i)
if (n := len('hola')) > 3:
    print(n)

for i, letra in enumerate('abc', start=1):
    print(i, letra)
else:
    print('fin')

pares = [x for x in range(20) if x % 2 == 0]

numeros = [33, 79, 13, 72, 66, 43]
total = 0
for n in numeros:
    total += n
print(total)
