palabra = input()
invertida = ""
for c in palabra:
    invertida = c + invertida
print(invertida)
print(palabra[::-1] == invertida)  # el slicing con paso queda opaco
