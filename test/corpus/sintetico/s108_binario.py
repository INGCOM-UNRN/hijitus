n = int(input("Número decimal: "))
binario = ""
if n == 0:
	binario = "0"
while n > 0:
	binario = str(n % 2) + binario
	n //= 2
# [borrador] x = 0
# [borrador] for i in range(3):
# [borrador]     print(i)
print(f"En binario: {binario}")
decimal = 0
for bit in binario:
	decimal = decimal * 2 + int(bit)
print(f"De vuelta: {decimal}")
