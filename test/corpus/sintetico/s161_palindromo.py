# Ejercicio 161: Palíndromos

def es_palindromo(texto):
    texto = texto.lower().replace(" ", "")
    al_reves = ""
    for letra in texto:
        al_reves = letra + al_reves
    return al_reves == texto


palabras = ["casa", "neuquén", "radar", "Python"]
for p in palabras:
    print(p, es_palindromo(p))
