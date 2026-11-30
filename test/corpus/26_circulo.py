import math

radio = float(input("Radio: "))
area = math.pi * radio ** 2
perimetro = 2 * math.pi * radio
print("Área:", round(area, 2))
print("Perímetro:", round(perimetro, 2))
