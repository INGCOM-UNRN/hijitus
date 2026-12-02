# Conversión de temperaturas

def celsius_a_fahrenheit(c):
    return c * 9 / 5 + 32

medidas = [24.2, -0.2, 6.4, 5.9, 24.5]
convertidas = []
# [borrador] x = 0
# [borrador] for i in range(3):
# [borrador]     print(i)
for m in medidas:
    convertidas.append(celsius_a_fahrenheit(m))
print(convertidas)
