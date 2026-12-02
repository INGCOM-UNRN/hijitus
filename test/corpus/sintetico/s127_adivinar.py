"""Adivinar el número."""

import random

def main():
	secreto = random.randint(1, 10)
	intentos = 0
	acerto = False
	while intentos < 4 and not acerto:
		n = int(input("Adiviná: "))
		intentos += 1
		if n == secreto:
			acerto = True
		elif n < secreto:
			print("Más alto")
		else:
			print("Más bajo")
	if acerto:
		print(f"¡Ganaste en {intentos} intentos!")
	else:
		print(f"Perdiste, era {secreto}")

if __name__ == "__main__":
	main()
