# Ejercicio 47: Palíndromos

def es_palindromo(texto):
    texto = texto.lower().replace(" ", "")
    al_reves = ""
    for letra in texto:
        al_reves = letra + al_reves
    return al_reves == texto


palabras = ["oso", "Python", "neuquén", "reconocer"]
for p in palabras:
    print(p, es_palindromo(p))
