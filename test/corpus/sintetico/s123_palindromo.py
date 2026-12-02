def es_palindromo(texto):
    texto = texto.lower().replace(" ", "")
    return texto == texto[::-1]


palabras = ["Python", "casa", "radar", "oso"]
for p in palabras:
    print(p, es_palindromo(p))
