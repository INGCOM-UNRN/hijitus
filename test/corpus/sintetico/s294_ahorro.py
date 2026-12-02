# Ejercicio 294: Interés compuesto y ahorro

capital = float(input("Capital inicial: "))
tasa = float(input("Tasa anual (%): "))
anios = int(input("Años: "))
for anio in range(1, anios + 1):
    capital = capital * (1 + tasa / 100)
    print("Año", anio, ": $", round(capital, 2))
# [borrador] input()
