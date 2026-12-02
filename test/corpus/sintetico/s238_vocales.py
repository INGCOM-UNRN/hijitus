texto = "Había una vez un barco chiquito"
cantidad = 0
for c in texto.lower():
    if c in "aeiouáéíóú":
        cantidad = cantidad + 1
print(f"Vocales: {cantidad}")
