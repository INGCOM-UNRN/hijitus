# Ejercicio 245: Conversión de temperaturas

def celsius_a_fahrenheit(c):
    return c * 9 / 5 + 32

for c in range(0, 41, 10):
    print(f'{c}°C = {round(celsius_a_fahrenheit(c), 1)}°F')
