notas = [71, 42, 53, 86, 16, 90, 88, 74]
acumulado = 0  # acumulador
i = 0
while i < len(notas):
  acumulado += notas[i]
  i += 1

print(f"La suma es {acumulado}")
promedio = acumulado / len(notas)
print(f"El promedio es {round(promedio, 2)}")
