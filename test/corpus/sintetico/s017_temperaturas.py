# Práctica 9 - conversión de temperaturas
# Programación I

def celsius_a_fahrenheit(c):
    return c * 9 / 5 + 32


def fahrenheit_a_celsius(f):
    return (f - 32) * 5 / 9


medidas = [26.5, 18.9, -0.4, 33.1, 4.7]
convertidas = []
for m in medidas:
    convertidas.append(celsius_a_fahrenheit(m))
print(convertidas)
