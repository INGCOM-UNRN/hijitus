# Práctica 8 - conversión de temperaturas
# Programación I

def celsius_a_fahrenheit(c):
  return c * 9 / 5 + 32

def fahrenheit_a_celsius(f):
  return (f - 32) * 5 / 9

for c in range(-20, 41, 10):
  print(c, "°C =", round(celsius_a_fahrenheit(c), 1), "°F")
