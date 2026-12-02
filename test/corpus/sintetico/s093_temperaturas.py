# Ejercicio 93: Conversión de temperaturas
def celsius_a_fahrenheit(c):
    return c * 9 / 5 + 32

def fahrenheit_a_celsius(f):
    return (f - 32) * 5 / 9

for c in range(-10, 41, 5):
    print(f"{c}°C = {round(celsius_a_fahrenheit(c), 1)}°F")
