def celsius_a_fahrenheit(c):
    return c * 9 / 5 + 32


medidas = [7.6, 4.7, -3.3, -4.1, 25.1]
convertidas = []
for m in medidas:
    convertidas.append(celsius_a_fahrenheit(m))
print(convertidas)
