palabra = "python"
adivinadas = ["p", "o"]
mostrar = ""
for letra in palabra:
    if letra in adivinadas:
        mostrar += letra
    else:
        mostrar += "_"
print(mostrar)
